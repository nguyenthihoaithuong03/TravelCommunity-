import { createHash, randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import type { Response } from 'express';
import type { AuthRequest } from '../middlewares/authMiddleware.js';
import Trip from '../models/Trip.js';
import AIItinerary from '../models/AIItinerary.js';
import ItinerarySave from '../models/ItinerarySave.js';
import { failure, throttle, chatEntries } from './groupItineraryController.js';
import { lockedTripRoute, routeOptions, autocompleteOrigin, searchOriginAddress, selectOriginPin } from '../services/itineraryPlaceSelection.js';
import { record, ItineraryError } from '../services/itineraryService.js';
import { parseGroupInput, validatePlan, calculatePlan, PlanError, type GroupInput } from '../../../shared/groupItinerary.mjs';
import { generateBatch } from '../services/itineraryBatches.js';
import { requestGroupPlan, validateGenerated } from '../services/groupItineraryGemini.js';
import { groundDraft, loadItineraryPlaces, requireConcretePlaces } from '../services/itineraryGrounding.js';
import { searchCoachSchedules, autoSelectCoachSchedule, parseCoachSelection, applyCoachSelection } from '../services/coachTrips.js';
const hash=(value:string)=>createHash('sha256').update(value).digest('hex');
export async function standalonePlaces(req:AuthRequest,res:Response){
 try {
  const q=typeof req.query.q==='string'?req.query.q.slice(0,200):'';
  if(req.query.kind==='origin'){
   if(req.query.pin==='1')return res.json(await selectOriginPin(Number(req.query.lat),Number(req.query.lon)));
   if(req.query.addressSearch==='1')return res.json(await searchOriginAddress(q));
   return res.json(await autocompleteOrigin(q));
  }
  return res.json(await routeOptions('','destination',q,Math.max(0,Math.min(2000,Number(req.query.page)||0))));
 }catch(error){return failure(res,error);}
}
async function input(value:unknown){
 if(!record(value)||!record(value.destinationPlace)||typeof value.destinationPlace.id!=='string')throw new PlanError('Hãy chọn nơi đi và nơi đến hợp lệ.');
 const route=await lockedTripRoute(value,{destination:String(value.destination??''),destinationPlace:{id:value.destinationPlace.id}},true);
 const start=String(route.start??'').slice(0,10),end=String(route.end??'').slice(0,10);
 const parsed=parseGroupInput(route,start,end);
 parsed.coach=/xe khách|coach|bus/i.test(parsed.transport)?parseCoachSelection(parsed.coach,parsed):undefined;
 return parsed;
}
export async function standaloneAction(req:AuthRequest,res:Response){
 let release:(()=>void)|undefined;
 try{
  const userId=req.user?.userId;if(!userId)throw new ItineraryError(401,'Bạn chưa đăng nhập');
  const body:unknown=req.body;if(!record(body))throw new PlanError('Thiếu dữ liệu');
  const action=req.params.action;
  if(!['generate','revise','preview','save','coach-schedules'].includes(String(action)))throw new ItineraryError(404,'Unknown action');
  if(action==='save' && typeof body.requestId==='string' && /^[\w-]{16,80}$/.test(body.requestId)){
   const receiptId=hash(`standalone:${userId}:${body.requestId}`),chat=chatEntries(body.chat??[]);
   const receipt=await ItinerarySave.findById(receiptId);
   if(receipt){if(receipt.payloadHash!==hash(JSON.stringify({plan:body.plan,chat})))throw new ItineraryError(409,'Save request already used');return res.json({success:true,tripId:receiptId.slice(0,24)});}
  }
  const raw=action==='generate'||action==='coach-schedules'?body.input:record(body.plan)?body.plan.input:undefined;
  const parsed=await input(raw),bounds={start:parsed.start.slice(0,10),end:parsed.end.slice(0,10)};
  if(action==='coach-schedules')return res.json(await searchCoachSchedules(parsed));
  if(action==='generate'){
   release=throttle(userId);
   if(/xe khách|coach|bus/i.test(parsed.transport) && !parsed.coach) {
    parsed.coach=await autoSelectCoachSchedule(parsed);
   }
   const result=await generateBatch(userId,`draft:${hash(JSON.stringify(parsed))}`,parsed,body.fresh===true);
   return res.json({...result,revisionId:randomUUID()});
  }
  const catalog=await loadItineraryPlaces(parsed.destination,parsed.destinationPlace);
  let plan=validatePlan(groundDraft({...(record(body.plan)?body.plan:{}),input:parsed},catalog,'manual'),bounds.start,bounds.end);
  if(parsed.coach)plan=applyCoachSelection(plan,parsed.coach,{outbound:true,inbound:true});
  if(action==='revise'){
   if(typeof body.message!=='string'||!body.message.trim()||body.message.length>2000)throw new PlanError('Nhập yêu cầu chỉnh sửa từ 1–2000 ký tự.');
   const scope=typeof body.scope==='string'?body.scope:'all';
   if(scope!=='all'&&!plan.activities.some(a=>a.start.startsWith(scope)))throw new PlanError('Ngày cần sửa không hợp lệ');
   release=throttle(userId);
   plan=await requestGroupPlan(parsed,bounds,{plan,message:body.message,scope,lockedIds:Array.isArray(body.lockedIds)?body.lockedIds.filter((v):v is string=>typeof v==='string').slice(0,140):[]},'',catalog);
  }
  validateGenerated(plan);requireConcretePlaces(plan);
  if(action==='preview'||action==='revise')return res.json({plan,totals:calculatePlan(plan),revisionId:randomUUID()});
  if(action!=='save')throw new ItineraryError(404,'Không tìm thấy thao tác');
  if(typeof body.requestId!=='string'||! /^[\w-]{16,80}$/.test(body.requestId))throw new PlanError('Thiếu mã lưu lịch trình');
  const chat=chatEntries(body.chat??[]),receiptId=hash(`standalone:${userId}:${body.requestId}`);
  const tripId=receiptId.slice(0,24),payloadHash=hash(JSON.stringify({plan:body.plan,chat}));
  const session=await mongoose.startSession();
  try{await session.withTransaction(async()=>{
   const receipt=await ItinerarySave.findById(receiptId).session(session);
   if(receipt){if(receipt.payloadHash!==payloadHash)throw new ItineraryError(409,'Yêu cầu lưu đã dùng cho nội dung khác');return;}
   await privateDraftTrip(tripId,userId,parsed).save({session});
   await AIItinerary.create([{_id:tripId,ownerId:userId,revision:1,plan,chat,history:[],archived:false}],{session});
   await ItinerarySave.create([{_id:receiptId,payloadHash}],{session});
  });}finally{await session.endSession();}
  return res.json({success:true,tripId});
 }catch(error){return failure(res,error);}finally{release?.();}
}

export function privateDraftTrip(tripId:string,userId:string,parsed:GroupInput){
 return new Trip({_id:new mongoose.Types.ObjectId(tripId),owner:new mongoose.Types.ObjectId(userId),title:`Lịch trình ${parsed.destination}`.slice(0,150),destination:parsed.destination,destinationPlace:parsed.destinationPlace ? {...parsed.destinationPlace,address:parsed.destinationPlace.address??'',province:'',lat:parsed.destinationPlace.latitude,lon:parsed.destinationPlace.longitude}:undefined,
    startDate:new Date(`${parsed.start}:00+07:00`),endDate:new Date(`${parsed.end}:00+07:00`),budget:parsed.budget===null?0:parsed.budget/parsed.groupSize,
    aiGroupSize:parsed.groupSize,members:[new mongoose.Types.ObjectId(userId)],maxMembers:Math.max(2,parsed.groupSize),visibility:'private',isLookingForCompanions:false,status:'planning'});
}
