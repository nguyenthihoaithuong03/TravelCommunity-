import { validateFeasibility } from './groupItineraryGemini.js';
import { normalizeGroupItinerary } from './normalizeGroupItinerary.js';
import { estimatedPrice } from './itineraryGrounding.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { groundDraft, placeFromResult, readablePlan, retainBudgetPrices, requireConcretePlaces } from './itineraryGrounding.js';
import AIItinerary from '../models/AIItinerary.js';
import { validatePlan, calculatePlan, type PlaceEvidence } from '../../../shared/groupItinerary.mjs';
import { samplePlan } from './groupItinerary.fixture.js';

// Synthetic provider fixtures, never saved as real places or sent to Gemini.
const checkedAt = '2026-11-10T00:00:00.000Z';
const hotel: PlaceEvidence = { id: 'osm-node-1', name: 'Hotel test fixture', address: 'Address test fixture', latitude: 11.94, longitude: 108.44, kind: 'lodging', source: 'OpenStreetMap', sourceUrl: 'https://www.openstreetmap.org/node/1', checkedAt };
const food: PlaceEvidence = { ...hotel, id: 'osm-node-2', name: 'Food test fixture', kind: 'food', sourceUrl: 'https://www.openstreetmap.org/node/2' };
const validate = (v: unknown) => validatePlan(v, '2026-12-01', '2026-12-03');
test('AI API refuses generic unresolved venues and accepts only catalog-backed venues',()=>{
  const draft=samplePlan();
  assert.throws(()=>requireConcretePlaces(validate(groundDraft(draft,[],'ai'))), {code:'PLACE_MATCH_REQUIRED'});
  const sight:PlaceEvidence={...hotel,id:'osm-node-3',name:'Sight fixture',kind:'sightseeing',sourceUrl:'https://www.openstreetmap.org/node/3'};
  draft.accommodations[0]!.placeId=hotel.id;
  draft.activities.find(a=>a.kind==='food')!.placeId=food.id;
  draft.activities.find(a=>a.kind==='sightseeing')!.placeId=sight.id;
  const grounded=validate(groundDraft(draft,[hotel,food,sight],'ai'));
  assert.doesNotThrow(()=>requireConcretePlaces(grounded));
  assert.equal(grounded.activities.find(a=>a.kind==='food')!.place?.name,food.name);
  delete grounded.activities.find(a=>a.kind==='food')!.place;
  assert.throws(()=>requireConcretePlaces(grounded,'2026-12-02'));
});
test('name, coordinates, address, category and checked time originate from SAME OSM result', () => {
  const result = placeFromResult({ osm_type: 'node', osm_id: 1, name: 'Hotel test fixture', display_name: 'Address test fixture', lat: '11.94', lon: '108.44', type: 'hotel', address: { country_code: 'vn' }, extratags: { charge: '500000' } }, checkedAt);
  assert.deepEqual(result, hotel);
  assert.equal(placeFromResult({ name: 'Invented hotel' }, checkedAt), null);
  assert.equal(placeFromResult({ osm_type: 'node', osm_id: 1, name: 'Hotel', display_name: 'Address', lat: 'NaN', lon: '108', type: 'hotel', address: { country_code: 'vn' } }, checkedAt), null);
});
test('AI prices, fake menu, address, distance, room offers and provider URLs are not trusted', () => {
  const draft = samplePlan();
  draft.accommodations[0]!.placeId = hotel.id;
  draft.activities.find(a => a.id === 'meal')!.placeId = food.id;
  draft.activities[0]!.details = 'Distance 5km, fare 100, free booking';
  const p = validate(groundDraft(draft, [hotel, food], 'ai'));
  assert.equal(p.accommodations[0]!.name, hotel.name);
  assert.equal(p.accommodations[0]!.address, hotel.address);
  assert.deepEqual(p.accommodations[0]!.place, hotel);
  assert.equal(p.activities.find(a => a.id === 'meal')!.location, food.name);
  assert.ok(!p.activities[0]!.details.includes('5km'));
  assert.ok(p.costs.every(c => c.unitPrice === null && !c.included && c.priceEvidence?.status === 'unknown'));
  assert.ok(p.accommodations[0]!.rooms.every(r => r.nightlyPrice === null && r.priceEvidence?.status === 'unknown'));
  assert.equal(calculatePlan(p).unknown, p.costs.length + p.accommodations[0]!.rooms.length);
});
test('unknown and wrong-category IDs cannot claim a verified location, including revisions', () => {
  const draft = samplePlan();
  draft.accommodations[0]!.placeId = food.id;
  draft.activities.find(a => a.id === 'meal')!.placeId = 'osm-node-999';
  const p = validate(groundDraft(draft, [hotel, food], 'ai'));
  assert.equal(p.accommodations[0]!.place, undefined);
  assert.equal(p.activities.find(a => a.id === 'meal')!.place, undefined);
  const revised = structuredClone(p); revised.activities.find(a => a.id === 'meal')!.placeId = food.id;
  const next = validate(groundDraft(revised, [hotel, food], 'ai', '2026-12-02'));
  assert.deepEqual(next.activities.find(a => a.id === 'meal')!.place, food);
  assert.deepEqual(next.activities.filter(a => !a.start.startsWith('2026-12-02')), p.activities.filter(a => !a.start.startsWith('2026-12-02')));
});
test('manual estimates cannot forge price verification; group/hotel totals still exact', () => {
  const draft = samplePlan();
  draft.costs[0]!.priceEvidence = { status: 'verified', basis: 'fake', sourceUrl: 'https://example.com' };
  const p = validate(groundDraft(draft, [hotel], 'manual'));
  assert.equal(p.costs[0]!.priceEvidence?.status, 'estimated');
  assert.equal(p.costs[0]!.priceEvidence?.sourceUrl, undefined);
  assert.equal(calculatePlan(p).total, 6700000);
  assert.equal(calculatePlan(p).categories.accommodation, 2800000);
  assert.equal(calculatePlan(p).activityTotals.checkout, 0);
});
test('legacy unsourced prices display unknown without changing stored original', () => {
  const old = samplePlan(), displayed = readablePlan(old);
  assert.equal(displayed.costs[0]!.unitPrice, null);
  assert.notEqual(old.costs[0]!.unitPrice, null);
  assert.ok(calculatePlan(displayed).unknown > 0);
});
for (const size of [3,5]) test(`3 days, ${size} guests: explicit line equations, day/group sums and model serialization`, () => {
  const p=validate(groundDraft(samplePlan(size), [], 'manual'));
  const totals=calculatePlan(p);
  assert.equal(totals.costTotals.lunch, 100000*size);
  assert.equal(Object.values(totals.costTotals).reduce<number>((sum,n)=>sum+(n??0),0)+Object.values(totals.hotelTotals).reduce((sum,n)=>sum+n,0),totals.total);
  assert.equal(Object.values(totals.days).reduce((sum,n)=>sum+n,0),totals.total);
  assert.equal(totals.perPerson,totals.total/size);
  const document=new AIItinerary({_id:'test-only-not-saved',ownerId:'test-owner',revision:1,plan:p,chat:[],history:[]});
  assert.equal(document.validateSync(),undefined);
  const reloaded=validate(JSON.parse(JSON.stringify(document.toObject().plan)));
  assert.deepEqual(calculatePlan(reloaded),totals);
});
test('chat headcount changes keep owner estimates; changed venues discard old prices',()=>{
  const before=validate(groundDraft(samplePlan(3),[],'manual'));
  const after=validate(groundDraft(samplePlan(5),[],'ai'));
  // Keep the same service/venue identity as a headcount-only revision.
  after.activities=after.activities.map(a=>({...a,location:before.activities.find(b=>b.id===a.id)!.location}));
  const revised=retainBudgetPrices(before,after);
  assert.equal(revised.costs.find(c=>c.id==='lunch')!.unitPrice,100000);
  assert.equal(calculatePlan(revised).costTotals.lunch,500000);
  after.activities.find(a=>a.id==='meal')!.location='Another restaurant';
  assert.equal(retainBudgetPrices(before,after).costs.find(c=>c.id==='lunch')!.unitPrice,null);
});
test('unique exact catalog names recover missing IDs without inventing a place',()=>{
  const draft=samplePlan();draft.accommodations[0]!.name=hotel.name;
  draft.activities.find(a=>a.id==='meal')!.location=food.name;
  const result=validate(groundDraft(draft,[hotel,food],'ai'));
  assert.equal(result.accommodations[0]!.name,hotel.name);
  assert.equal(result.activities.find(a=>a.id==='meal')!.placeId,food.id);
});


for(const size of [3,5])test(`AI estimates survive normalize/ground/save boundary and calculate for ${size} people`,()=>{
 const raw=samplePlan(size);
 for(const c of raw.costs)c.priceEvidence={status:'estimated',basis:'Giả định ngân sách cho loại dịch vụ phổ thông, không phải giá niêm yết.'};
 for(const h of raw.accommodations)for(const r of h.rooms)r.priceEvidence={status:'estimated',basis:'Giả định phòng phổ thông cho số người phân bổ; chưa xác minh còn phòng.'};
 const normalized=normalizeGroupItinerary(raw,raw.input);
 const plan=validate(groundDraft(normalized,[hotel,food],'ai'));
 assert.equal(plan.costs.find(c=>c.id==='lunch')!.unitPrice,100000);
 assert.equal(calculatePlan(plan).costTotals.lunch,100000*size);
 assert.equal(calculatePlan(plan).total,calculatePlan(raw).total);
 assert.ok(plan.costs.every(c=>c.priceEvidence?.status==='estimated'&&!c.priceEvidence.sourceUrl));
 const saved=validate(groundDraft(plan,[hotel,food],'manual'));
 assert.deepEqual(calculatePlan(saved),calculatePlan(plan));
 assert.ok(saved.costs.every(c=>c.priceEvidence?.basis.startsWith('Ước tính AI')));
 assert.equal(calculatePlan(plan).activityTotals.checkout,0);
});

test('fuel/taxi are calculated from explicit assumptions; unsupported or invalid prices stay unknown',()=>{
 const evidence={status:'verified',basis:'Giả định 100 km, 7 lít/100 km, 25000đ/lít; cần kiểm tra tuyến và giá thực tế.',sourceUrl:'https://untrusted.invalid'};
 const fuel=estimatedPrice(999999,evidence,{method:'fuel',distanceKm:100,fuelLitresPer100Km:7,fuelPricePerLitre:25000,fixedFees:20000});
 assert.equal(fuel.amount,195000);assert.equal(fuel.evidence.status,'estimated');assert.equal(fuel.evidence.sourceUrl,undefined);
 assert.equal(estimatedPrice(null,evidence,{method:'taxi',distanceKm:20,farePerKm:12000,fixedFees:10000}).amount,250000);
 for(const value of [-1,NaN,Infinity,0,1.2,1e15])assert.equal(estimatedPrice(value,evidence).amount,null);
 assert.equal(estimatedPrice(100000,undefined).amount,null);
 assert.equal(estimatedPrice(100000,evidence,{method:'fuel',distanceKm:null,fuelLitresPer100Km:7,fuelPricePerLitre:25000,fixedFees:0}).amount,null);
});

test('AI revision estimates replace old AI prices; transport change does not restore old owner budget',()=>{
 const before=validate(groundDraft(samplePlan(),[],'manual'));
 const after=structuredClone(before);after.input.transport='Taxi';after.costs.forEach(c=>{c.unitPrice=123000;c.priceEvidence={status:'estimated',basis:'Ước tính AI, chưa xác minh: giả định taxi phổ thông'};});
 assert.equal(retainBudgetPrices(before,after).costs[0]!.unitPrice,123000);
 before.costs.forEach(c=>{c.priceEvidence={status:'estimated',basis:'Ước tính AI, chưa xác minh: dự toán cũ'};});
 after.input.transport=before.input.transport;
 assert.equal(retainBudgetPrices(before,after).costs[0]!.unitPrice,123000);
});


test('feasibility checks venue gaps, return leg, meal duration and wrong vehicle tickets',()=>{
 const p=samplePlan(3);p.input.transport='Xe máy';
 const meal=p.activities.find(a=>a.kind==='food')!, visit=p.activities.find(a=>a.kind==='sightseeing')!;
 meal.place={...food,latitude:11,longitude:106};visit.place={...food,kind:'sightseeing',id:'osm-node-999',name:'Mock visit',latitude:12,longitude:106};
 // Explicitly chronological test: lunch then distant visit with no travel gap.
 meal.start='2026-12-02T12:00';meal.end='2026-12-02T13:00';visit.start='2026-12-02T13:00';visit.end='2026-12-02T14:00';
 
p.activities.sort((a,b)=>a.start.localeCompare(b.start));

// Không bắt buộc có khoảng trống di chuyển nội bộ.
assert.doesNotThrow(()=>validateFeasibility(p));

visit.place={...visit.place,latitude:11};
assert.doesNotThrow(()=>validateFeasibility(p));

 meal.end='2026-12-02T12:05';assert.throws(()=>validateFeasibility(p),{code:'AI_PLAN_INFEASIBLE'});meal.end='2026-12-02T13:00';
 p.costs[0]!.category='transport';p.costs[0]!.label='Vé xe khách';assert.throws(()=>validateFeasibility(p),{code:'AI_PLAN_INFEASIBLE'});
 p.costs[0]!.label='Dự toán nhiên liệu';p.input.originPlace={id:'osm-node-888',name:'Mock origin',latitude:20,longitude:106};
 assert.throws(()=>validateFeasibility(p,{outbound:false,inbound:true}),{code:'AI_PLAN_INFEASIBLE'});
});

test('motorbike and taxi cannot keep arbitrary ticket prices; vehicle formula totals scale with vehicles',()=>{
 const p=samplePlan(3);p.input.transport='Xe máy';const c=p.costs.find(c=>p.activities.find(a=>a.id===c.activityId)?.kind==='transport')!;
 c.unitType='vehicle';c.capacity=2;c.quantity=2;c.unitPrice=999999;c.priceEvidence={status:'estimated',basis:'Giả định tuyến dài 100 km, xăng 25000đ/lít, tiêu hao 3 lít/100 km.'};
 let result=validate(groundDraft(p,[],'ai'));assert.equal(result.costs.find(x=>x.id===c.id)!.unitPrice,null);
 const raw=structuredClone(p) as typeof p & {costs:unknown[]};
 Object.assign(raw.costs.find(x=>x.id===c.id)!,{estimate:{method:'fuel',distanceKm:100,fuelLitresPer100Km:3,fuelPricePerLitre:25000,fixedFees:0}});
 result=validate(groundDraft(raw,[],'ai'));assert.equal(calculatePlan(result).costTotals[c.id],150000);
 raw.input.transport='Taxi';result=validate(groundDraft(raw,[],'ai'));assert.equal(result.costs.find(x=>x.id===c.id)!.unitPrice,null);
});


test('rest cannot be counted as travel; outbound leg duration checked independently of idle hours',()=>{
 const p=samplePlan(3);p.input.transport='Đi bộ';
 const meal=p.activities.find(a=>a.kind==='food')!,visit=p.activities.find(a=>a.kind==='sightseeing')!,rest=p.activities.find(a=>a.kind==='rest')!;
 meal.start='2026-12-02T12:00';meal.end='2026-12-02T13:00';meal.place={...food,latitude:11,longitude:106};
 rest.start='2026-12-02T13:00';rest.end='2026-12-02T14:00';
 visit.start='2026-12-02T14:00';visit.end='2026-12-02T15:00';visit.place={...food,id:'osm-node-999',kind:'sightseeing',latitude:11.01,longitude:106};

p.activities.sort((a,b)=>a.start.localeCompare(b.start));

// Không yêu cầu khoảng trống di chuyển giữa nghỉ ngơi và tham quan.
assert.doesNotThrow(()=>validateFeasibility(p));

rest.end='2026-12-02T13:30';
assert.doesNotThrow(()=>validateFeasibility(p));

 p.input.originPlace={id:'osm-node-800',name:'Mock origin',latitude:10,longitude:106};p.input.destinationPlace={id:'osm-node-801',name:'Mock destination',latitude:11,longitude:106};
 assert.throws(()=>validateFeasibility(p,{outbound:true,inbound:false}),{code:'AI_PLAN_INFEASIBLE'});
});
