import mongoose from 'mongoose';
import dotenv from 'dotenv';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import { retainBoundaryTransports,generateBatch, inputFromTrip, batchWindows} from './itineraryBatches.js';
import {samplePlan} from './groupItinerary.fixture.js';
import {requestGroupPlan, validateGenerated} from './groupItineraryGemini.js';
import AIItinerary from '../models/AIItinerary.js';
import {groundDraft, requireConcretePlaces} from './itineraryGrounding.js';
import {findItineraryPlaces} from './osmPlaces.js';
import {validatePlan,calculatePlan,type GroupInput,type GroupPlan,type PlaceEvidence} from '../../../shared/groupItinerary.mjs';
const catalog:PlaceEvidence[]=['food','sightseeing','lodging'].map((kind,i)=>({id:`osm-node-${i+1}`,name:`Fixture ${kind}`,address:'Fixture only',kind:kind as PlaceEvidence['kind'],latitude:11+(kind==='lodging'?.084:0),longitude:108,source:'OpenStreetMap',sourceUrl:`https://www.openstreetmap.org/node/${i+1}`,checkedAt:new Date().toISOString()}));
function proposal(input:GroupInput,outbound:boolean,inbound:boolean):GroupPlan {
 const p:GroupPlan={input,activities:[],accommodations:[],costs:[]};
 const start=input.start.slice(0,10),end=input.end.slice(0,10);
 const add=(id:string,kind:GroupPlan['activities'][number]['kind'],a:string,b:string,placeId='',accommodationId='')=>p.activities.push({id,kind,start:a,end:b,placeId,accommodationId,title:id,location:'Fixture only',description:'Mock activity',details:'',});
 if(outbound)add('out','transport',input.start,start+'T08:00');
 if(start!==end){
  const checkIn=start+(input.start.endsWith('T12:00')?'T12:30':'T09:00'),checkOut=end+'T10:30';
  p.accommodations.push({id:'hotel',name:catalog[2]!.name,address:catalog[2]!.address,placeId:catalog[2]!.id,area:'Fixture',checkIn,checkOut,breakfastIncluded:false,rooms:[{name:'Proposed room',capacity:3,quantity:1,guests:3,nightlyPrice:null}]});
  add('in','checkin',checkIn,checkIn.slice(0,14)+'45',catalog[2]!.id,'hotel');
  add('checkout','checkout',end+'T10:00',checkOut,catalog[2]!.id,'hotel');
 }
 for(let day=Date.parse(start);day<=Date.parse(end);day+=86400000){
  const d=new Date(day).toISOString().slice(0,10),morning=d===end&&input.end.endsWith('T12:00');
  add('meal-'+d,'food',d+(morning?'T08:00':'T13:00'),d+(morning?'T08:30':'T13:30'),catalog[0]!.id);
  add('visit-'+d,'sightseeing',d+(morning?'T09:00':'T14:00'),d+(morning?'T09:30':'T14:30'),catalog[1]!.id);
  add('rest-'+d,'rest',d+(morning?'T09:30':'T15:00'),d+(morning?'T09:45':'T15:30'));
 }
 if(inbound)add('return','transport',end+'T18:00',input.end);
 return p;
}

for(const days of Array.from({length:14},(_,i)=>i+1))test(`mock pipeline ${days} days: Trip dates -> Gemini -> batches -> grounding -> validation -> returned plan`,async(t)=>{
 const prior=process.env.GEMINI_API_KEY;process.env.GEMINI_API_KEY='mock';t.after(()=>{if(prior===undefined)delete process.env.GEMINI_API_KEY;else process.env.GEMINI_API_KEY=prior;});
 const bounds={start:'2026-12-01',end:`2026-12-${String(days).padStart(2,'0')}`};
 const input=inputFromTrip({...samplePlan(3).input,origin:'Bến xe thử nghiệm',originPlace:{id:'osm-node-701',name:'Bến xe thử nghiệm',latitude:11,longitude:107.9},destinationPlace:{id:'osm-node-99',name:'Fixture',latitude:11,longitude:108}},bounds);
 const windows=batchWindows(input);let calls=0;
 const selected=await findItineraryPlaces(11,108,async()=>catalog,async()=>{throw Error('No external provider permitted');});
 t.mock.method(globalThis,'fetch',async(_url: string | URL | Request,options?: RequestInit)=>{const request=JSON.parse(String(options?.body)),context=JSON.parse(request.contents[0].parts[0].text);const i=calls++;
  assert.equal(context.input.origin,input.origin);assert.equal(context.input.start,windows[i]!.start);
  return new Response(JSON.stringify({candidates:[{finishReason:'STOP',content:{parts:[{text:JSON.stringify(proposal(context.input,i===0,i===windows.length-1))}]}}]}));});
 let result=await generateBatch('fixture-'+days,'fixture-trip',input,true,selected);
 while(result.pending) result=await generateBatch('fixture-'+days,'fixture-trip',input,false,selected);
 const p=validatePlan(result.plan,bounds.start,bounds.end);validateGenerated(p);requireConcretePlaces(p);
 assert.equal(calls,windows.length);assert.equal(p.input.start,input.start);assert.equal(p.input.end,input.end);assert.deepEqual(p.input.originPlace,input.originPlace);assert.equal(p.input.origin,input.origin);
 assert.equal(p.activities.filter(a=>a.id.endsWith('-out')).length,1);assert.equal(p.activities.filter(a=>a.id.endsWith('-return')).length,1);
 assert.ok(calculatePlan(p).unknown>0);assert.ok(p.costs.every(c=>c.unitPrice===null));
 const beforeSave=validatePlan(groundDraft(p,selected,'manual'),bounds.start,bounds.end);
 validateGenerated(beforeSave);requireConcretePlaces(beforeSave);
 assert.deepEqual(calculatePlan(beforeSave),calculatePlan(p));
 // Validate the persistence schema and serialization offline, never call save/DB.
 const document=new AIItinerary({_id:'fixture-trip',ownerId:'fixture-user',revision:1,plan:beforeSave,chat:[],history:[]});
 await document.validate();assert.deepEqual(JSON.parse(JSON.stringify(document.toObject().plan)),JSON.parse(JSON.stringify(beforeSave)));
});

test('mock failures: no lodging, no return, missing day, duplicate ID, overlap and quota never produce a plan',async(t)=>{
 const prior=process.env.GEMINI_API_KEY;process.env.GEMINI_API_KEY='mock';t.after(()=>{if(prior===undefined)delete process.env.GEMINI_API_KEY;else process.env.GEMINI_API_KEY=prior;});
 const input=samplePlan(3).input,bounds={start:'2026-12-01',end:'2026-12-03'};let calls=0;
 let draft=proposal(input,true,true);let status=200;
 t.mock.method(globalThis,'fetch',async()=>{calls++;return new Response(status===200?JSON.stringify({candidates:[{finishReason:'STOP',content:{parts:[{text:JSON.stringify(draft)}]}}]}):'{}',{status});});
 await assert.rejects(requestGroupPlan(input,bounds,undefined,'',catalog.filter(p=>p.kind!=='lodging')),{code:'LODGING_NOT_FOUND'});assert.equal(calls,0);
 for(const mutate of [
  (p:GroupPlan)=>{p.activities=p.activities.filter(a=>a.id!=='return');},
  (p:GroupPlan)=>{p.activities=p.activities.filter(a=>!a.start.startsWith('2026-12-02'));},
  (p:GroupPlan)=>{p.activities[1]!.id=p.activities[0]!.id;},
  (p:GroupPlan)=>{p.activities[0]!.end='2026-12-01T14:00';},
  (p:GroupPlan)=>{p.activities=p.activities.filter(a=>a.kind!=='food');},
 ]){draft=proposal(input,true,true);mutate(draft);await assert.rejects(requestGroupPlan(input,bounds,undefined,'',catalog));}
 status=429;await assert.rejects(requestGroupPlan(input,bounds,undefined,'',catalog),{code:'AI_QUOTA_EXCEEDED'});assert.equal(calls,6);
});

test('failed middle batch retains completed segments; retry does not regenerate the outbound batch',async(t)=>{
 const prior=process.env.GEMINI_API_KEY;process.env.GEMINI_API_KEY='mock';t.after(()=>{if(prior===undefined)delete process.env.GEMINI_API_KEY;else process.env.GEMINI_API_KEY=prior;});
 const input=inputFromTrip(samplePlan(3).input,{start:'2026-12-01',end:'2026-12-07'}),windows=batchWindows(input);
const seen:string[]=[];let remaining503=2;
 t.mock.method(globalThis,'fetch',async(_url:string|URL|Request,options?:RequestInit)=>{
  const context=JSON.parse(JSON.parse(String(options?.body)).contents[0].parts[0].text),i=windows.findIndex(w=>w.start===context.input.start);seen.push(context.input.start);
if(i===1 && remaining503>0){
  remaining503--;
  return new Response('{}',{status:503});
}  return new Response(JSON.stringify({candidates:[{finishReason:'STOP',content:{parts:[{text:JSON.stringify(proposal(context.input,i===0,i===windows.length-1))}]}}]}));
 });
 const first=await generateBatch('retry-user','retry-trip',input,true,catalog);assert.equal(first.pending,true);
 await assert.rejects(generateBatch('retry-user','retry-trip',input,false,catalog),{code:'AI_PROVIDER_HTTP_ERROR'});
 let result=await generateBatch('retry-user','retry-trip',input,false,catalog);
 while(result.pending)result=await generateBatch('retry-user','retry-trip',input,false,catalog);
 assert.equal(seen.filter(s=>s===windows[0]!.start).length,1);validateGenerated(result.plan);requireConcretePlaces(result.plan);
});


test('missing cost array is safely completed with unknown prices',async(t)=>{
 const prior=process.env.GEMINI_API_KEY;process.env.GEMINI_API_KEY='mock';t.after(()=>{if(prior===undefined)delete process.env.GEMINI_API_KEY;else process.env.GEMINI_API_KEY=prior;});
 const input=inputFromTrip(samplePlan(3).input,{start:'2026-12-01',end:'2026-12-01'});
 const draft:Partial<GroupPlan>=proposal(input,true,true);delete draft.costs;
 t.mock.method(globalThis,'fetch',async()=>new Response(JSON.stringify({candidates:[{finishReason:'STOP',content:{parts:[{text:JSON.stringify(draft)}]}}]})));
 const plan=await requestGroupPlan(input,{start:'2026-12-01',end:'2026-12-01'},undefined,'',catalog);
 assert.ok(plan.costs.length>0);assert.ok(plan.costs.every(c=>c.unitPrice===null));validateGenerated(plan);
});

test('failed final merge is not cached as a completed job',async(t)=>{
 const prior=process.env.GEMINI_API_KEY;process.env.GEMINI_API_KEY='mock';t.after(()=>{if(prior===undefined)delete process.env.GEMINI_API_KEY;else process.env.GEMINI_API_KEY=prior;});
 const input=inputFromTrip(samplePlan(3).input,{start:'2026-12-01',end:'2026-12-04'}),windows=batchWindows(input);let calls=0;
 t.mock.method(globalThis,'fetch',async(_url:string|URL|Request,options?:RequestInit)=>{
  const context=JSON.parse(JSON.parse(String(options?.body)).contents[0].parts[0].text),i=windows.findIndex(w=>w.start===context.input.start);
  const draft=proposal(context.input,i===0,i===windows.length-1);
  if(++calls<=2)draft.activities=draft.activities.filter(a=>a.kind!=='food');
  return new Response(JSON.stringify({candidates:[{finishReason:'STOP',content:{parts:[{text:JSON.stringify(draft)}]}}]}));
 });
 assert.equal((await generateBatch('final-retry','trip',input,true,catalog)).pending,true);
 await assert.rejects(generateBatch('final-retry','trip',input,false,catalog),{code:'AI_PLAN_INCOMPLETE'});
 const result=await generateBatch('final-retry','trip',input,false,catalog);
 assert.equal(result.pending,false);assert.equal(calls,3);validateGenerated(result.plan);
});


for(const [label,mutate,code] of [
 ['invalid JSON',()=>'{','AI_JSON_INVALID'],
 ['null payload',()=> 'null','AI_PLAN_INVALID'],
 ['missing activities',(p:GroupPlan)=>{delete (p as Partial<GroupPlan>).activities;return JSON.stringify(p);},'AI_PLAN_INVALID'],
 ['invalid kind',(p:GroupPlan)=>{(p.activities[0] as unknown as {kind:string}).kind='invented';return JSON.stringify(p);},'AI_PLAN_INVALID'],
 ['unknown place',(p:GroupPlan)=>{const a=p.activities.find(a=>a.kind==='food')!;a.placeId='osm-node-999';a.location='Not in catalog';return JSON.stringify(p);},'PLACE_MATCH_REQUIRED'],
 ['bad room allocation',(p:GroupPlan)=>{p.accommodations[0]!.rooms[0]!.guests=2;return JSON.stringify(p);},'AI_PLAN_INVALID'],
 ['invalid timezone',(p:GroupPlan)=>{p.activities[0]!.start+='-05:00';return JSON.stringify(p);},'AI_PLAN_INVALID'],
] as const)test(`pipeline rejection: ${label}`,async(t)=>{
 const prior=process.env.GEMINI_API_KEY;process.env.GEMINI_API_KEY='mock';t.after(()=>{if(prior===undefined)delete process.env.GEMINI_API_KEY;else process.env.GEMINI_API_KEY=prior;});
 const input=samplePlan(3).input;
 t.mock.method(globalThis,'fetch',async()=>new Response(JSON.stringify({candidates:[{finishReason:'STOP',content:{parts:[{text:mutate(proposal(input,true,true))}]}}]})));
 // Concrete-place checking is also performed by batching and before persistence.
 await assert.rejects(async()=>requireConcretePlaces(await requestGroupPlan(input,{start:'2026-12-01',end:'2026-12-03'},undefined,'',catalog)),{code});
});

test('overnight outbound keeps Vietnam dates and duration through the pipeline',async(t)=>{
 const prior=process.env.GEMINI_API_KEY;process.env.GEMINI_API_KEY='mock';t.after(()=>{if(prior===undefined)delete process.env.GEMINI_API_KEY;else process.env.GEMINI_API_KEY=prior;});
 const input={...samplePlan(3).input,start:'2026-12-01T22:00'},draft=proposal(input,true,true);
 draft.activities=draft.activities.filter(a=>!a.start.startsWith('2026-12-01')||a.id==='out');
 draft.activities.find(a=>a.id==='out')!.end='2026-12-02T07:00';
 draft.accommodations[0]!.checkIn='2026-12-02T09:00';
 draft.activities.push({id:'in',kind:'checkin',start:'2026-12-02T09:00',end:'2026-12-02T09:45',title:'Check in',description:'Mock',details:'',location:catalog[2]!.address,placeId:catalog[2]!.id,accommodationId:'hotel'});
 for(const a of draft.activities){a.start+=':00+07:00';a.end+=':00+07:00';}
 t.mock.method(globalThis,'fetch',async()=>new Response(JSON.stringify({candidates:[{finishReason:'STOP',content:{parts:[{text:JSON.stringify(draft)}]}}]})));
 const plan=await requestGroupPlan(input,{start:'2026-12-01',end:'2026-12-03'},undefined,'',catalog);
 assert.equal(plan.activities[0]!.start,'2026-12-01T22:00');assert.equal(plan.activities[0]!.end,'2026-12-02T07:00');validateGenerated(plan);requireConcretePlaces(plan);
});


for (const [id,start,end] of [
 ['act-trans-1','2026-11-19T07:00','2026-11-30T00:00'],
 ['act-fo-01','2026-11-19T13:00','2026-11-12T14:00'],
]) test(`raw Gemini wrong date ${id}: regenerate only rejected batch once`,async(t)=>{
 const prior=process.env.GEMINI_API_KEY;process.env.GEMINI_API_KEY='mock';t.after(()=>{if(prior===undefined)delete process.env.GEMINI_API_KEY;else process.env.GEMINI_API_KEY=prior;});
 const input=inputFromTrip(samplePlan(3).input,{start:'2026-11-19',end:'2026-11-25'}),windows=batchWindows(input);let calls=0;let alwaysInvalid=false;
 t.mock.method(globalThis,'fetch',async(_url:string|URL|Request,options?:RequestInit)=>{
  const request=JSON.parse(String(options?.body)),context=JSON.parse(request.contents[0].parts[0].text);
  const index=windows.findIndex(w=>w.start===context.input.start);
 
const endSchema =
  request.generationConfig.responseJsonSchema
    .properties.activities.items.properties.end;

assert.equal(endSchema.type, "string");
assert.match(endSchema.description, /YYYY-MM-DDTHH:mm/);

  const draft=proposal(context.input,index===0,index===windows.length-1);
  calls++;
  if(calls===1||alwaysInvalid){const a=draft.activities.find(a=>a.kind===(id==='act-trans-1'?'transport':'food'))??draft.activities[0]!;a.id=id!;a.start=start!;a.end=end!;}
  return new Response(JSON.stringify({candidates:[{finishReason:'STOP',content:{parts:[{text:JSON.stringify(draft)}]}}]}));
 });
 const first=await generateBatch('dates-'+id,'trip',input,true,catalog);
 assert.equal(first.pending,true);assert.equal(first.completedBatches,1);assert.equal(calls,2);
 // Existing first batch remains; failure in the second batch makes only two attempts.
 alwaysInvalid=true;
 await assert.rejects(generateBatch('dates-'+id,'trip',input,false,catalog),{code:'AI_PLAN_INVALID'});assert.equal(calls,4);
 alwaysInvalid=false;
 let result=await generateBatch('dates-'+id,'trip',input,false,catalog);
 while(result.pending)result=await generateBatch('dates-'+id,'trip',input,false,catalog);
 validateGenerated(result.plan);assert.equal(result.plan!.activities.filter(a=>a.id.endsWith('-out')).length,1);
});


import {applyCoachSelection,parseCoachSelection} from './coachTrips.js';
import {readablePlan} from './itineraryGrounding.js';
for(const days of [3,7])test(`coach ${days} days: overnight round trip, batches and offline Mongo roundtrip`,async t=>{
 const prior=process.env.GEMINI_API_KEY;process.env.GEMINI_API_KEY='mock';t.after(()=>{if(prior===undefined)delete process.env.GEMINI_API_KEY;else process.env.GEMINI_API_KEY=prior;});
 const end=`2026-12-${String(days).padStart(2,'0')}`,previous=`2026-12-${String(days-1).padStart(2,'0')}`;
 const bounds={start:'2026-12-01',end};
 const input=inputFromTrip({...samplePlan(3).input,transport:'Xe khách',departureTime:'22:00',returnTime:'06:00'},bounds);
 const leg={operator:'Nhà xe mock',pickupName:'Bến thử nghiệm A',pickupAddress:'Địa chỉ thử nghiệm A',dropoffName:'Bến thử nghiệm B',dropoffAddress:'Địa chỉ thử nghiệm B',departureAt:'2026-12-01T22:00',arrivalAt:'2026-12-02T06:00',fareVnd:180000,sourceUrl:'https://example.com/coach'};
 input.coach=parseCoachSelection({outbound:leg,inbound:{...leg,pickupName:leg.dropoffName,pickupAddress:leg.dropoffAddress,dropoffName:leg.pickupName,dropoffAddress:leg.pickupAddress,departureAt:previous+'T22:00',arrivalAt:end+'T06:00'}},input);
 const windows=batchWindows(input);let calls=0;
 const nearby=catalog.map(p=>({...p,latitude:11}));
 t.mock.method(globalThis,'fetch',async(_url:unknown,options?:RequestInit)=>{
  const request=JSON.parse(String(options?.body)),context=JSON.parse(request.contents[0].parts[0].text),i=calls++;
  assert.deepEqual(context.input.coach,input.coach);
  const local={...context.input,start:i===0?'2026-12-02T07:00':context.input.start,end:i===windows.length-1?previous+'T22:00':context.input.end};
  const p=proposal(local,false,false);p.input=context.input;
  for(const [enabled,id,leg] of [[i===0,'out',input.coach!.outbound],[i===windows.length-1,'return',input.coach!.inbound]] as const)if(enabled)p.activities.push({id,kind:'transport',start:leg.departureAt,end:leg.arrivalAt,title:'AI invented operator',location:'AI location',description:'AI description',details:'AI fare verified',accommodationId:''});
  return new Response(JSON.stringify({candidates:[{finishReason:'STOP',content:{parts:[{text:JSON.stringify(p)}]}}]}));
 });
 let result=await generateBatch('coach-'+days,'coach-trip',input,true,nearby);
 while(result.pending)result=await generateBatch('coach-'+days,'coach-trip',input,false,nearby);
 const plan=result.plan;assert.equal(calls,windows.length);assert.equal(plan.activities.filter(a=>a.kind==='transport').length,2);
 for(let i=1;i<plan.activities.length;i++)assert.ok(plan.activities[i]!.start>=plan.activities[i-1]!.end);
 const saved=applyCoachSelection(validatePlan(groundDraft(plan,nearby,'manual'),bounds.start,bounds.end),input.coach!,{outbound:true,inbound:true});
 const doc=new AIItinerary({_id:'coach-trip',ownerId:'coach-user',revision:1,plan:saved,chat:[],history:[]});await doc.validate();
 const loaded=readablePlan(AIItinerary.hydrate(JSON.parse(JSON.stringify(doc.toObject()))).plan);
 assert.deepEqual(loaded.input.coach,input.coach);
 const transports=loaded.activities.filter(a=>a.kind==='transport');assert.ok(transports.every(a=>a.title.includes(leg.operator)&&!a.title.includes('invented')));
 const fares=loaded.costs.filter(c=>c.category==='transport');assert.equal(fares.length,2);
 for(const fare of fares){assert.equal(fare.unitPrice,180000);assert.equal(fare.priceEvidence?.status,'estimated');assert.equal(calculatePlan(loaded).costTotals[fare.id],180000*input.groupSize);}
 assert.deepEqual(calculatePlan(loaded),calculatePlan(plan));
 if(process.env.COACH_TEST_REAL_DB==='1') {
  dotenv.config({quiet:true});
  const connection=mongoose.createConnection(process.env.MONGODB_URI!,{autoIndex:false,autoCreate:false,serverSelectionTimeoutMS:10000});
  const temporaryId='coach-integration-'+randomUUID(),ownerId='coach-integration-test';
  let model:typeof AIItinerary|undefined;
  try {
   await connection.asPromise();
   assert.equal(connection.db!.databaseName,'test','Refuse any database other than test');
   await connection.db!.command({ping:1});
   model=connection.model('CoachIntegration',AIItinerary.schema,'aiitineraries');
   await model.create({_id:temporaryId,ownerId,revision:1,plan:saved,chat:[],history:[]});
   const first=await model.findOne({_id:temporaryId,ownerId}).lean() as unknown as {plan:GroupPlan};
   assert.deepEqual(first.plan.input.coach,input.coach);assert.deepEqual(calculatePlan(first.plan),calculatePlan(saved));
   const revised=structuredClone(first.plan);
   revised.input.groupSize=4;revised.input.adults=4;revised.input.children=0;
   for(const hotel of revised.accommodations)for(const room of hotel.rooms){room.capacity=4;room.guests=4;}
   const edited=applyCoachSelection(validatePlan(revised,bounds.start,bounds.end),input.coach!,{outbound:true,inbound:true});
   const write=await model.updateOne({_id:temporaryId,ownerId,revision:1},{$set:{plan:edited,revision:2},$push:{history:{versionId:'1',snapshot:first.plan,createdAt:new Date()}}});
   assert.equal(write.modifiedCount,1);
   const second=await model.findOne({_id:temporaryId,ownerId}).lean() as unknown as {plan:GroupPlan;revision:number;history:{snapshot:GroupPlan}[]};
   assert.equal(second.revision,2);assert.deepEqual(second.plan.input.coach,input.coach);
   assert.deepEqual(second.history[0]!.snapshot,first.plan);
   assert.equal(second.plan.activities.filter(a=>a.kind==='transport').length,2);
   assert.equal(calculatePlan(second.plan).categories.transport,180000*4*2);
  } finally {
   if(model){await model.deleteOne({_id:temporaryId,ownerId});assert.equal(await model.countDocuments({_id:temporaryId,ownerId}),0);}
   await connection.close();
  }
 }
});


test('coach boundary legs are retained even when meals/rest are first or last activities',()=>{
 const base=samplePlan(3);
 const outbound={id:'coach-out',kind:'transport' as const,start:'2026-12-01T22:00',end:'2026-12-02T06:00',title:'Xe đi',location:'Bến A',description:'',details:'',accommodationId:''};
 const inbound={id:'coach-in',kind:'transport' as const,start:'2026-12-03T20:00',end:'2026-12-04T05:00',title:'Xe về',location:'Bến B',description:'',details:'',accommodationId:''};
 const mealBefore={id:'meal-before',kind:'food' as const,start:'2026-12-01T18:00',end:'2026-12-01T19:00',title:'Ăn tối trước giờ xe',location:'Nhà hàng',description:'',details:'',accommodationId:''};
 const restAfter={id:'rest-after',kind:'rest' as const,start:'2026-12-04T06:00',end:'2026-12-04T07:00',title:'Nghỉ ngơi sau khi về',location:'Nhà',description:'',details:'',accommodationId:''};
 const plan={...base,activities:[mealBefore,outbound,inbound,restAfter]};
 const retained=retainBoundaryTransports(plan,{outbound:true,inbound:true});
 assert.deepEqual(retained.activities.filter(a=>a.kind==='transport').map(a=>a.id),['coach-out','coach-in']);
 assert.ok(retained.activities.some(a=>a.id==='meal-before'));
 assert.ok(retained.activities.some(a=>a.id==='rest-after'));
});
