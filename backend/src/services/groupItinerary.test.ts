import { test } from "node:test";
import assert from "node:assert/strict";
import { calculatePlan, validatePlan, planDiff } from "../../../shared/groupItinerary.mjs";
import { enforceRevisionGoal, enforceRevision, validateGenerated, requestGroupPlan } from "./groupItineraryGemini.js";
import { samplePlan } from "./groupItinerary.fixture.js";
import { inputFromTrip, batchWindows, assertTripDates } from "./itineraryBatches.js";
for (const days of [3, 7, 15, 20]) test(`${days} days: database dates override client and batches cover entire trip`, () => {
  const bounds = { start: "2026-12-01", end: `2026-12-${String(days).padStart(2, '0')}` };
  const input = inputFromTrip({ ...samplePlan().input, start: "2000-01-01T00:00", end: "2000-01-02T00:00", departureTime: "06:30", returnTime: "21:00" }, bounds);
  assert.equal(input.start, `${bounds.start}T00:00`);
  assert.equal(input.end, `${bounds.end}T23:59`);
  const windows = batchWindows(input);
  assert.equal(windows[0]?.start, input.start);
  assert.equal(windows.at(-1)?.end, input.end);
  windows.slice(1).forEach((w, i) => assert.equal(w.start, windows[i]?.end));
});
test("changed Trip dates reject stale plan and refresh generation dates", () => {
  const bounds = { start: "2026-12-02", end: "2026-12-05" };
  assert.throws(() => assertTripDates(samplePlan(), bounds));
  assert.equal(inputFromTrip(samplePlan().input, bounds).start, "2026-12-02T00:00");
  assert.equal(inputFromTrip(samplePlan().input, bounds).end, "2026-12-05T23:59");
});
const valid = (p: unknown) => validatePlan(p, "2026-12-01", "2026-12-03");
test('selected sightseeing IDs survive validation and reject omitted stops', () => {
  const plan = samplePlan();
  const visit = plan.activities.find(activity => activity.kind === 'sightseeing')!;
  visit.placeId = 'osm-node-123';
  plan.input.selectedPlaceIds = ['osm-node-123', 'osm-node-123'];
  const parsed = valid(plan);
  assert.deepEqual(parsed.input.selectedPlaceIds, ['osm-node-123']);
  validateGenerated(parsed);
  parsed.activities.find(activity => activity.id === visit.id)!.placeId = 'osm-node-456';
  assert.throws(() => validateGenerated(parsed), /điểm bạn đã chọn/);
});
test("5 people: 2 rooms, two nights, hotel counted once, exact categories and totals", () => {
  const p = valid(samplePlan()); validateGenerated(p);
  const t = calculatePlan(p);
  assert.equal(t.categories.accommodation, 2800000);
  assert.equal(t.categories.food, 500000); assert.equal(t.categories.sightseeing, 400000);
  assert.equal(t.categories.transport, 3000000); assert.equal(t.total, 6700000);
  assert.equal(t.perPerson, 1340000); assert.equal(t.remaining, 3300000);
  assert.equal(Object.values(t.days).reduce((a,b) => a+b,0), t.total);
  assert.equal(t.activityTotals.checkout, 0);
});
for (const size of [1,2,5,7]) test(`group ${size}: room capacity and per-person quantities`, () => {
  const p = valid(samplePlan(size)), t = calculatePlan(p);
  assert.equal(t.categories.food, size * 100000);
  assert.ok(p.accommodations[0]!.rooms.every(r => r.guests <= r.quantity*r.capacity));
  assert.equal(t.perPerson, t.total/size);
});
test("unknown distinct from zero, shared dishes not multiplied by group", () => {
  const p=samplePlan(); p.costs[0]!.unitPrice=null; p.costs[1]!.unitType='shared'; p.costs[1]!.quantity=2;
  p.costs[2]!.unitPrice=0; p.input.budget=null;
  const t=calculatePlan(valid(p)); assert.equal(t.unknown,1); assert.equal(t.categories.food,200000); assert.equal(t.remaining,null);
});
test("negative/NaN/fractional money, overlapping time, invalid dates and references rejected", () => {
  for (const price of [-1, NaN, .5]) { const p=samplePlan();p.costs[0]!.unitPrice=price; assert.throws(()=>valid(p)); }
  const overlap=samplePlan();overlap.activities[1]!.start='2026-12-01T12:00';assert.throws(()=>valid(overlap));
  const bad=samplePlan();bad.activities[0]!.start='2026-02-30T07:00';assert.throws(()=>valid(bad));
  const ref=samplePlan();ref.costs[0]!.activityId='missing';assert.throws(()=>valid(ref));
});
test("rooms/vehicles never exceed capacity; no double hotel charge", () => {
  const p=samplePlan();p.accommodations[0]!.rooms[0]!.guests=3;assert.throws(()=>valid(p));
  const v=samplePlan(7);v.costs[0]!.unitType='vehicle';v.costs[0]!.capacity=5;v.costs[0]!.quantity=1;assert.throws(()=>valid(v));
  const duplicate=samplePlan();duplicate.costs[0]!.activityId='in';assert.throws(()=>valid(duplicate));
});
test("overnight uses real end date; no overlapping next day", () => {
  const p=samplePlan();p.activities[2]!.end='2026-12-02T06:00';assert.doesNotThrow(()=>valid(p));
  p.activities[3]!.start='2026-12-02T05:00';assert.throws(()=>valid(p));
});
test("revision protects other days and locked edits, diff uses actual data", () => {
  const p=valid(samplePlan()), next=structuredClone(p);next.activities[3]!.title='Bữa trưa mới';
  enforceRevision(p,next,'2026-12-02',[]);assert.deepEqual(planDiff(p,next).changed,['meal']);
  assert.throws(()=>enforceRevision(p,next,'2026-12-01',[]));assert.throws(()=>enforceRevision(p,next,'all',['meal']));
  assert.throws(()=>enforceRevision(p,p,'all',[]));assert.equal(p.activities[3]!.title,'Ăn trưa');
});
const providerCatalog:import('../../../shared/groupItinerary.mjs').PlaceEvidence[]=[{id:'osm-node-123',name:'Fixture hotel',address:'Fixture',kind:'lodging',latitude:11,longitude:108,source:'OpenStreetMap',sourceUrl:'https://www.openstreetmap.org/node/123',checkedAt:new Date().toISOString()}];
test("invalid Gemini output, quota, missing key: no fabricated success or retries", async () => {
  const old=globalThis.fetch, key=process.env.GEMINI_API_KEY;let calls=0;
  try {
    delete process.env.GEMINI_API_KEY;await assert.rejects(requestGroupPlan(samplePlan().input,{start:'2026-12-01',end:'2026-12-03'},undefined,'',providerCatalog));
    process.env.GEMINI_API_KEY='test-only';globalThis.fetch=async()=>{calls++;return new Response('',{status:429});};
    await assert.rejects(requestGroupPlan(samplePlan().input,{start:'2026-12-01',end:'2026-12-03'},undefined,'',providerCatalog));assert.equal(calls,1);
    globalThis.fetch=async()=>new Response(JSON.stringify({candidates:[{finishReason:'STOP',content:{parts:[{text:'{}'}]}}]}));
    await assert.rejects(requestGroupPlan(samplePlan().input,{start:'2026-12-01',end:'2026-12-03'},undefined,'',providerCatalog));
  } finally {globalThis.fetch=old;if(key===undefined)delete process.env.GEMINI_API_KEY;else process.env.GEMINI_API_KEY=key;}
});
test("day revision sends only selected context and merges other days unchanged", async () => {
  const old = globalThis.fetch, key = process.env.GEMINI_API_KEY;
  const original = valid(samplePlan());
  const activities = original.activities.filter(a => a.start.startsWith('2026-12-02')).map(a => ({ ...a, title: a.id === 'meal' ? 'Bữa trưa điều chỉnh' : a.title }));
  const ids = new Set(activities.map(a => a.id));
  const costs = original.costs.filter(c => ids.has(c.activityId));
  try {
    process.env.GEMINI_API_KEY = 'test-only';
    globalThis.fetch = async (_url, options) => {
      const request = JSON.parse(String(options?.body));
      const context = JSON.parse(request.contents[0].parts[0].text);
      assert.equal(context.plan, undefined);
      assert.equal(context.activities.length, activities.length);
      return new Response(JSON.stringify({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: JSON.stringify({ activities, costs }) }] } }] }));
    };
    const revised = await requestGroupPlan(original.input, { start: '2026-12-01', end: '2026-12-03' }, { plan: original, message: 'Change lunch', scope: '2026-12-02', lockedIds: [] }, '', providerCatalog);
    assert.deepEqual(revised.activities.filter(a => !ids.has(a.id)), original.activities.filter(a => !ids.has(a.id)));
    assert.deepEqual(revised.accommodations, original.accommodations);
    assert.equal(revised.activities.find(a => a.id === 'meal')?.place, undefined);
    assert.ok(revised.costs.filter(c => ids.has(c.activityId)).every(c => c.unitPrice === null));
  } finally { globalThis.fetch = old; if (key === undefined) delete process.env.GEMINI_API_KEY; else process.env.GEMINI_API_KEY = key; }
});


test('revision goals reject price-only edits and accept an added real visit',()=>{
 const before=samplePlan(),after=structuredClone(before);
 const place={id:'osm-node-987',name:'Mock visit',address:'Mock address',kind:'sightseeing' as const,latitude:11,longitude:106,source:'OpenStreetMap' as const,sourceUrl:'https://www.openstreetmap.org/node/987',checkedAt:'2026-11-18T00:00:00Z'};
 after.costs[0]!.unitPrice=123;
 assert.throws(()=>enforceRevisionGoal(before,after,'Còn dư tiền, muốn đi chơi nhiều hơn','all',[place]),{code:'AI_REVISION_UNFULFILLED'});
 const visit=after.activities.find(a=>a.kind==='sightseeing')!;
 visit.place=place;visit.placeId=place.id;
 after.activities.push({...visit,id:'new-visit',start:'2026-12-02T16:00',end:'2026-12-02T17:00'});
 assert.doesNotThrow(()=>enforceRevisionGoal(before,after,'Còn dư tiền, muốn đi chơi nhiều hơn','all',[place]));
 const diff=planDiff(before,after);assert.equal(diff.addedVisits,1);
 after.input.budget=999999999;after.costs[0]!.unitPrice=999999999;
 assert.throws(()=>enforceRevisionGoal(before,after,'Thêm tham quan','all',[place]),{code:'AI_REVISION_UNFULFILLED'});
});

test('restaurant variety requires real alternatives and meals across requested days',()=>{
 const before=samplePlan();const meal=before.activities.find(a=>a.kind==='food')!;meal.placeId='osm-node-1';
 for(const day of ['01','03'])before.activities.push({...meal,id:'meal-'+day,start:`2026-12-${day}T12:00`,end:`2026-12-${day}T13:00`});
 const venues=[1,2].map(id=>({id:`osm-node-${id}`,name:`Mock food ${id}`,address:'Mock',kind:'food' as const,latitude:11,longitude:106,source:'OpenStreetMap' as const,sourceUrl:`https://www.openstreetmap.org/node/${id}`,checkedAt:'2026-11-18T00:00:00Z'}));
 const after=structuredClone(before),request='3 ngày muốn ăn nhiều quán, nhiều món khác nhau';
 assert.throws(()=>enforceRevisionGoal(before,after,request,'all',venues.slice(0,1)),{code:'AI_REVISION_UNFULFILLED'});
 assert.throws(()=>enforceRevisionGoal(before,after,request,'all',venues),{code:'AI_REVISION_UNFULFILLED'});
 after.activities.find(a=>a.id===meal.id)!.placeId=venues[1]!.id;
 assert.doesNotThrow(()=>enforceRevisionGoal(before,after,request,'all',venues));
 assert.equal(planDiff(before,after).changedRestaurants,1);
 after.activities=after.activities.filter(a=>a.id!=='meal-03');
 assert.throws(()=>enforceRevisionGoal(before,after,request,'all',venues),{code:'AI_REVISION_UNFULFILLED'});
});

test('time/venue/cost requests cannot pass with unrelated price edits or hidden costs',()=>{
 const before=samplePlan(),after=structuredClone(before);after.costs[0]!.unitPrice=null;
 for(const message of ['Giảm chi phí','Đổi giờ tham quan','Đổi quán ăn'])assert.throws(()=>enforceRevisionGoal(before,after,message,'all',[]),{code:'AI_REVISION_UNFULFILLED'});
 assert.deepEqual(before,samplePlan());
});


import {validateMealVariety} from './groupItineraryGemini.js';
import type {PlaceEvidence} from '../../../shared/groupItinerary.mjs';
for(const days of [3,7,14])test(`meal variety ${days} days: nearby alternatives, sparse catalog and correct per-person costs`,()=>{
 const p=samplePlan(3),template=p.activities.find(a=>a.kind==='food')!,cost=p.costs.find(c=>c.category==='food')!;
 const venues:PlaceEvidence[]=Array.from({length:42},(_,i)=>({id:`osm-node-${900+i}`,name:`Mock restaurant ${i}`,address:'Mock only',kind:'food',latitude:11+i*.00001,longitude:108,source:'OpenStreetMap',sourceUrl:`https://www.openstreetmap.org/node/${900+i}`,checkedAt:'2026-11-23T00:00:00Z'}));
 p.activities=[];p.costs=[];p.accommodations=[];
 for(let day=1;day<=days;day++)for(const [meal,hour,amount] of [['sáng','07',40000],['trưa','12',80000],['tối','18',100000]] as const){
  const index=p.activities.length,id=`meal-${day}-${hour}`,date=`2026-12-${String(day).padStart(2,'0')}`;
  p.activities.push({...template,id,title:`Bữa ${meal}`,start:`${date}T${hour}:00`,end:`${date}T${hour}:45`,placeId:venues[index]!.id});
  p.costs.push({...cost,id:'cost-'+id,activityId:id,unitPrice:amount,quantity:999,priceEvidence:{status:'estimated',basis:'Ngân sách dự kiến mỗi người, không phải thực đơn xác minh'}});
 }
 assert.doesNotThrow(()=>validateMealVariety(p,venues));assert.equal(calculatePlan(p).total,days*220000*3);
 p.input.groupSize=5;assert.equal(calculatePlan(p).total,days*220000*5);
 for(const a of p.activities)a.placeId=venues[0]!.id;
 assert.throws(()=>validateMealVariety(p,venues),{code:'AI_MEAL_VARIETY'});
 assert.doesNotThrow(()=>validateMealVariety(p,venues.slice(0,1)));
 assert.doesNotThrow(()=>validateMealVariety(p,venues.map((v,i)=>i?{...v,latitude:12}:v)));
 p.costs[0]!.unitPrice=null;assert.equal(calculatePlan(p).unknown,1);
});


import {tripParticipants} from '../../../shared/groupItinerary.mjs';
import {searchCoachSchedules} from './coachTrips.js';
test('Trip roster deduplicates owner/members, ignores pending invitations and derives budget once',()=>{
 const trip={owner:{_id:'a'},members:[{_id:'a'},{_id:'b'},{_id:'b'}],budget:500000,pending:['c']};
 assert.deepEqual(tripParticipants(trip),{groupSize:2,adults:2,children:0,budget:1000000});
 const loaded={...samplePlan().input,...tripParticipants(trip)};
 assert.equal(tripParticipants(trip).budget,loaded.budget);
 trip.members.push({_id:'c'});assert.equal(tripParticipants(trip).budget,1500000);
});
test('no licensed coach adapter returns no invented trips or fares',async()=>{
 const result=await searchCoachSchedules(samplePlan().input);
 assert.equal(result.status,'provider_error');assert.deepEqual(result.outbound,[]);assert.deepEqual(result.inbound,[]);
});

test('provisional coach uses existing input schema without a fabricated fixed schedule',()=>{
 const plan=samplePlan();plan.input.transport='Xe khách';delete plan.input.coach;
 assert.doesNotThrow(()=>validatePlan(plan, "2026-12-01", "2026-12-03"));
 assert.equal(validatePlan(plan, "2026-12-01", "2026-12-03").input.transport,'Xe khách');
 assert.equal(validatePlan(plan, "2026-12-01", "2026-12-03").input.coach,undefined);
});

import {validateTransportData} from './transportData.js';
test('transport import rejects unsourced, expired and malformed records',()=>{
 assert.throws(()=>validateTransportData({}));
 assert.throws(()=>validateTransportData([{leg:{}}]));
 assert.deepEqual(validateTransportData([]),[]);
});

test('meal variety catches non-consecutive repeats across the full trip',()=>{
 const p=samplePlan(2),template=p.activities.find(a=>a.kind==='food')!;
 const venues:PlaceEvidence[]=Array.from({length:3},(_,i)=>({id:`osm-node-${990+i}`,name:`Restaurant ${i}`,address:'Mock only',kind:'food',latitude:11+i*.0001,longitude:108,source:'OpenStreetMap',sourceUrl:`https://www.openstreetmap.org/node/${990+i}`,checkedAt:'2026-11-23T00:00:00Z'}));
 p.activities=[
  {...template,id:'meal-a1',start:'2026-12-01T07:00',end:'2026-12-01T07:45',placeId:venues[0]!.id},
  {...template,id:'meal-b',start:'2026-12-01T12:00',end:'2026-12-01T12:45',placeId:venues[1]!.id},
  {...template,id:'meal-a2',start:'2026-12-02T07:00',end:'2026-12-02T07:45',placeId:venues[0]!.id},
 ];
 assert.throws(()=>validateMealVariety(p,venues),{code:'AI_MEAL_VARIETY'});
 assert.doesNotThrow(()=>validateMealVariety(p,venues.slice(0,2)));
});
