import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { privateDraftTrip, standaloneAction } from './standaloneItineraryController.js';
import { samplePlan } from '../services/groupItinerary.fixture.js';
import { tripParticipants } from '../../../shared/groupItinerary.mjs';
import type { AuthRequest } from '../middlewares/authMiddleware.js';
import type { Response } from 'express';
import ItinerarySave from '../models/ItinerarySave.js';
import { createHash } from 'node:crypto';
const userId='507f1f77bcf86cd799439011',tripId='507f1f77bcf86cd799439012';
test('standalone private trip preserves planned people, dates and per-person budget after serialization',async()=>{
 const input={...samplePlan().input,groupSize:5,adults:5,children:0,budget:15000000};
 const trip=privateDraftTrip(tripId,userId,input);
 await trip.validate();
 assert.equal(trip.visibility,'private');assert.equal(trip.isLookingForCompanions,false);
 assert.equal(trip.members.length,1);assert.equal(trip.budget,3000000);
 assert.equal(trip.startDate.toISOString(),new Date(`${input.start}:00+07:00`).toISOString());
 const restored=JSON.parse(JSON.stringify(trip));
 assert.deepEqual(tripParticipants(restored),{groupSize:5,adults:5,children:0,budget:15000000});
 assert.equal(tripParticipants({...restored,visibility:'public'}).groupSize,1);
});
test('save retry returns the same trip without generation or another write; conflicting retry rejected',async()=>{
 const plan=samplePlan(),chat:unknown[]=[],requestId='standalone-request-1234';
 const hash=(s:string)=>createHash('sha256').update(s).digest('hex');
 const receipt=mock.method(ItinerarySave,'findById',async()=>({payloadHash:hash(JSON.stringify({plan,chat}))}));
 let status=200,body:unknown;
 const response={status(n:number){status=n;return this;},json(v:unknown){body=v;return this;}} as unknown as Response;
 const req={user:{userId},params:{action:'save'},body:{requestId,plan,chat}} as unknown as AuthRequest;
 try{
  await standaloneAction(req,response);assert.equal(status,200);
  assert.deepEqual(body,{success:true,tripId:hash(`standalone:${userId}:${requestId}`).slice(0,24)});
  req.body={...req.body,plan:{...plan,input:{...plan.input,groupSize:9}}};
  await standaloneAction(req,response);assert.equal(status,409);
 }finally{receipt.mock.restore();}
});
