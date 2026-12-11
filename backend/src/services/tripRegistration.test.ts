import {test,mock} from 'node:test';
import assert from 'node:assert/strict';
import {tripRegistration,vietnamDay} from '../../../shared/tripRegistration.mts';
import {registrationTimeFilter} from './tripRegistration.js';
import {sendJoinRequest,sendTripInvitation,respondToTripInvitation} from '../controllers/tripInvitationController.js';
import Trip from '../models/Trip.js';
import TripInvitation from '../models/TripInvitation.js';
import User from '../models/User.js';
import mongoose from 'mongoose';
import type {AuthRequest} from '../middlewares/authMiddleware.js';
import type {Response} from 'express';
const trip={startDate:'2026-11-20',endDate:'2026-11-22',status:'planning',isLookingForCompanions:true};
for(const [time,closed] of [['2026-11-19T11:59:59+07:00',false],['2026-11-19T12:00:00+07:00',true],['2026-11-21T12:00:00+07:00',true],['2026-11-23T00:00:00+07:00',true]] as const){test(time,()=>assert.equal(tripRegistration(trip,Date.parse(time)).closed,closed));}
test('UTC and calendar dates use Vietnam midnight; cancelled/closed recruitment and invalid dates fail closed',()=>{
 assert.equal(vietnamDay('2026-11-19T18:00:00Z'),'2026-11-20');
 assert.equal(tripRegistration({...trip,startDate:new Date('2026-11-20T00:00:00Z')},0).deadline,'2026-11-19T05:00:00.000Z');
 for(const change of [{status:'cancelled'},{status:'completed'},{isLookingForCompanions:false},{startDate:'invalid'}])assert.equal(tripRegistration({...trip,...change},Date.parse('2026-11-18')).closed,true);
 assert.equal(registrationTimeFilter().$expr.$gt[1],'$$NOW');
});
for(const kind of ['join','invite','accept-join','accept-invite'] as const)test(`API ${kind} rejects late membership without writes`,async()=>{
 const id='111111111111111111111111',user='222222222222222222222222',other='333333333333333333333333';let writes=0,status=200,body:any;
 mock.method(Date,'now',()=>Date.parse('2026-11-19T05:00:00Z'));
 mock.method(Trip,'findOne',async()=>({...trip,_id:id,owner:new mongoose.Types.ObjectId(kind==='join'?other:user),members:[],maxMembers:5,title:'Trip'}));
 mock.method(TripInvitation,'findOne',async()=>({_id:id,trip:id,requestType:kind==='accept-join'?'join_request':'invite',sender:new mongoose.Types.ObjectId(other),recipient:new mongoose.Types.ObjectId(user)}));
 mock.method(User,'findById',()=>({select:async()=>({fullName:'User'})}));
 mock.method(mongoose.connection,'transaction',async()=>{writes++;throw new Error('must not write');});
 const res={status:(v:number)=>{status=v;return res;},json:(v:any)=>{body=v;return res;}};
 try{await (kind==='join'?sendJoinRequest:kind==='invite'?sendTripInvitation:respondToTripInvitation)({user:{userId:user},params:{tripId:id,invitationId:id},body:{recipientId:other,action:'accept'}} as unknown as AuthRequest,res as unknown as Response);
 assert.equal(status,409);assert.equal(body.code,'TRIP_REGISTRATION_CLOSED');assert.equal(writes,0);
 }finally{mock.restoreAll();}
});

test('invalid calendar dates fail closed instead of rolling into the next month',()=>{
 for(const startDate of ['2026-02-30','2026-13-01','2026-00-10']) {
  assert.equal(vietnamDay(startDate),'');
  assert.equal(tripRegistration({...trip,startDate},Date.parse('2026-01-01')).closed,true);
 }
 assert.equal(vietnamDay('2028-02-29'),'2028-02-29');
});
test('legacy dates and end-of-trip status respect Vietnam calendar boundaries',()=>{
 assert.equal(tripRegistration(trip,Date.parse('2026-11-22T23:59:59+07:00')).ended,false);
 assert.equal(tripRegistration(trip,Date.parse('2026-11-23T00:00:00+07:00')).ended,true);
 assert.equal(tripRegistration({...trip,isLookingForCompanions:false},Date.parse('2026-11-01')).closed,true);
 assert.equal(tripRegistration({...trip,isActive:false},Date.parse('2026-11-01')).closed,true);
});
