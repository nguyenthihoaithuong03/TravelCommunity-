import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeGroupItinerary } from './normalizeGroupItinerary.js';
import { groundDraft } from './itineraryGrounding.js';
import { validateGenerated, requestGroupPlan, requestGeminiJson } from './groupItineraryGemini.js';
import { validatePlan, calculatePlan, type GroupPlan } from '../../../shared/groupItinerary.mjs';
import { batchWindows } from './itineraryBatches.js';
import type { PlaceEvidence } from '../../../shared/groupItinerary.mjs';
import { samplePlan } from './groupItinerary.fixture.js';
function process(p: GroupPlan) {
  const result=validatePlan(groundDraft(normalizeGroupItinerary(p,p.input),[],'ai'),p.input.start.slice(0,10),p.input.end.slice(0,10));
  validateGenerated(result); return result;
}
function oneDay() {
  const p=samplePlan(); p.input.end='2026-12-01T20:00'; p.accommodations=[]; p.costs=[];
  p.activities=p.activities.filter(a=>['out','meal','visit','rest','return'].includes(a.id));
  const times: Record<string,[string,string]>={out:['07:00','09:00'],meal:['12:00','13:00'],visit:['09:00','11:00'],rest:['13:00','14:00'],return:['18:00','20:00']};
  p.activities.forEach(a=>{a.start='2026-12-01T'+times[a.id]![0];a.end='2026-12-01T'+times[a.id]![1];a.accommodationId='';}); return p;
}
test('one day: unordered JSON, no hotel, missing costs -> valid, unknown prices, distinct transport',()=>{
  const p=process(oneDay()); assert.equal(p.accommodations.length,0);assert.equal(p.activities[0]?.id,'out');assert.equal(p.activities.at(-1)?.id,'return');
  assert.equal(calculatePlan(p).unknown,4);assert.ok(p.costs.every(c=>c.unitPrice===null));
});
test('3 days 2 nights: reconcile hotel timestamps from linked activities; never count room cost twice',()=>{
  const p=samplePlan();p.accommodations[0]!.checkOut='2026-12-03T11:30';p.costs.push({...p.costs[0]!,id:'wrong-hotel-cost',activityId:'in'});
  const result=process(p);assert.equal(result.accommodations[0]!.checkOut,'2026-12-03T12:00');assert.ok(!result.costs.some(c=>c.activityId==='in'));
});
test('bounded overlap shifts only flexible visit; transport remains unchanged',()=>{
  const p=oneDay();const visit=p.activities.find(a=>a.id==='visit')!;visit.start='2026-12-01T08:45';visit.end='2026-12-01T10:45';
  const result=process(p);assert.equal(result.activities.find(a=>a.id==='visit')!.start,'2026-12-01T09:00');assert.equal(result.activities[0]!.end,'2026-12-01T09:00');
  visit.start='2026-12-01T08:00';assert.throws(()=>process(p),/an toàn/);
});
test('rest must be explicitly planned; free gaps stay empty',()=>{
  const p=oneDay();
  p.activities=p.activities.filter(a=>a.kind!=='rest');
  const snapshot=JSON.stringify(p);

  const normalized=normalizeGroupItinerary(p,p.input);
  assert.ok(!normalized.activities.some(a=>a.kind==='rest'));
  assert.equal(JSON.stringify(p),snapshot);
  assert.throws(()=>process(p),/rest/);

  const plannedRest=oneDay().activities.find(a=>a.id==='rest')!;
  p.activities.push({
    ...plannedRest,
    start:'2026-12-01T11:00',
    end:'2026-12-01T11:30'
  });

  const result=process(p);
  const rest=result.activities.find(a=>a.kind==='rest')!;
  assert.equal(rest.start,'2026-12-01T11:00');
  assert.equal(rest.end,'2026-12-01T11:30');
});

test('unsafe overlap, out-of-bounds return, ambiguous IDs and missing days rejected',()=>{
  const p=oneDay();p.activities.find(a=>a.id==='return')!.end='2026-12-01T21:00';assert.throws(()=>process(p));
  const duplicate=oneDay();duplicate.activities[1]!.id='out';assert.throws(()=>process(duplicate),/ID/);
  const gap=samplePlan();gap.activities=gap.activities.filter(a=>!a.start.startsWith('2026-12-02'));gap.costs=gap.costs.filter(c=>gap.activities.some(a=>a.id===c.activityId));assert.throws(()=>process(gap),/ngày/);
});
test('text, ISO seconds, ID references and enum aliases normalize; dates and invalid enums do not get invented',()=>{
  const p=oneDay();p.activities[0]!.id='out bound';p.activities[0]!.title='x'.repeat(2000);p.activities[0]!.start='2026-12-01T07:00:00+07:00';
  const raw={...p,activities:p.activities.map(a=>a.id==='meal'?{...a,kind:'MEAL',description:null}:a)};
  const normalized=normalizeGroupItinerary(raw,p.input);const result=validatePlan(groundDraft(normalized,[],'ai'),'2026-12-01','2026-12-01');
  assert.ok(result.activities[0]!.id.includes('activity'));assert.ok(result.activities[0]!.title.length<=150);
  assert.throws(()=>normalizeGroupItinerary({...raw,activities:[{...p.activities[0],kind:'nonsense'}]},p.input));
});
test('single mocked Gemini 200 passes full normalize/ground/validate path; invalid JSON has separate 422 code',async()=>{
  const savedFetch=globalThis.fetch,key=globalThis.process.env.GEMINI_API_KEY;let calls=0;
  try {
    globalThis.process.env.GEMINI_API_KEY='test-only';
    globalThis.fetch=async()=>{calls++;return new Response(JSON.stringify({candidates:[{finishReason:'STOP',content:{parts:[{text:JSON.stringify(oneDay())}]}}]}));};
    const p=oneDay();const result=await requestGroupPlan(p.input,{start:'2026-12-01',end:'2026-12-01'},undefined,'',[]);assert.equal(result.activities.length,5);assert.equal(calls,1);
    globalThis.fetch=async()=>new Response(JSON.stringify({candidates:[{finishReason:'STOP',content:{parts:[{text:'not JSON'}]}}]}));
    await assert.rejects(requestGroupPlan(p.input,{start:'2026-12-01',end:'2026-12-01'},undefined,'',[]),{status:422,code:'AI_JSON_INVALID'});
  } finally {globalThis.fetch=savedFetch;if(key===undefined)delete globalThis.process.env.GEMINI_API_KEY;else globalThis.process.env.GEMINI_API_KEY=key;}
});

test('outbound outside trip window is rejected without auto-shifting',()=>{
  const p=oneDay();
  const a=p.activities.find(a=>a.id==='out')!;
  a.id='act-trans-1';
  a.start='2026-12-01T06:45';
  a.end='2026-12-01T08:45';

  const snapshot=JSON.stringify(p);

  assert.throws(
    ()=>normalizeGroupItinerary(p,p.input),
    /bắt đầu trước giới hạn/
  );

  assert.equal(JSON.stringify(p),snapshot);

  assert.throws(
    ()=>normalizeGroupItinerary(p,p.input,'all',['act-trans-1']),
    /bắt đầu trước giới hạn/
  );

  a.details='Vé đã đặt';
  assert.throws(
    ()=>normalizeGroupItinerary(p,p.input),
    /bắt đầu trước giới hạn/
  );
});

test('return overlap is rejected; valid return times stay unchanged',()=>{
  const p=oneDay();

  const rest=p.activities.find(a=>a.id==='rest')!;
  rest.kind='other';

  const a=p.activities.find(a=>a.id==='return')!;
  a.id='act-trans-1';
  a.start='2026-12-01T13:50';
  a.end='2026-12-01T15:50';

  assert.throws(
    ()=>normalizeGroupItinerary(p,p.input),
    /chồng với rest/
  );

  a.start='2026-12-01T14:00';
  a.end='2026-12-01T16:00';

  const result=normalizeGroupItinerary(p,p.input);
  const returned=result.activities.find(
    a=>a.id==='act-trans-1'
  )!;

  assert.equal(returned.start,'2026-12-01T14:00');
  assert.equal(returned.end,'2026-12-01T16:00');
  assert.equal(rest.end,'2026-12-01T14:00');
});

test('noon batch rejects morning act-trans-1 with exact bounds rather than moving it hours',()=>{
  const p=samplePlan();p.input.end='2026-12-08T20:00';const window=batchWindows(p.input)[1]!;
  assert.equal(window.start,'2026-12-04T12:00');
  const raw={activities:[{...p.activities[0],id:'act-trans-1',start:'2026-12-04T07:00',end:'2026-12-04T10:00'}],accommodations:[],costs:[]};
  assert.throws(()=>normalizeGroupItinerary(raw,{...p.input,...window}),/act-trans-1:.*2026-12-04T12:00.*07:00.*10:00/);
});

test('local hotel transfer is omitted without extending check-in',()=>{
  const p=samplePlan();

  const catalog:PlaceEvidence[]=[
    {
      id:'osm-node-1',
      name:'Fixture landmark',
      address:'',
      latitude:11,
      longitude:108,
      kind:'sightseeing',
      source:'OpenStreetMap',
      sourceUrl:'https://www.openstreetmap.org/node/1',
      checkedAt:new Date().toISOString()
    },
    {
      id:'osm-node-2',
      name:'Fixture hotel',
      address:'',
      latitude:11.084,
      longitude:108,
      kind:'lodging',
      source:'OpenStreetMap',
      sourceUrl:'https://www.openstreetmap.org/node/2',
      checkedAt:new Date().toISOString()
    }
  ];

  p.activities[0]!.placeId=catalog[0]!.id;
  const checkin=p.activities.find(a=>a.id==='in')!;
  checkin.placeId=catalog[1]!.id;

  p.activities.push({
    ...p.activities[0]!,
    id:'act-trans-1',
    start:'2026-12-01T13:00',
    end:'2026-12-01T13:10',
    placeId:'',
    details:''
  });

  const snapshot=JSON.stringify(p);
  const result=normalizeGroupItinerary(p,p.input,'all',[],catalog);

  assert.ok(!result.activities.some(a=>a.id==='act-trans-1'));
  assert.equal(
    result.activities.find(a=>a.id==='in')!.start,
    checkin.start
  );
  assert.equal(JSON.stringify(p),snapshot);

  checkin.start='2026-12-01T13:20';

  const next=normalizeGroupItinerary(p,p.input,'all',[],catalog);
  assert.equal(
    next.activities.find(a=>a.id==='in')!.start,
    '2026-12-01T13:20'
  );
});

for(const [http,status,code] of [[429,429,'AI_QUOTA_EXCEEDED'],[404,503,'AI_MODEL_NOT_FOUND'],[401,503,'AI_AUTH_ERROR'],[403,503,'AI_AUTH_ERROR'],[400,502,'AI_REQUEST_REJECTED'],[503,502,'AI_PROVIDER_HTTP_ERROR']] as const) {
  test(`Gemini HTTP ${http}: classified once, safe diagnostics, no retries`,async(t)=>{
    let calls=0; const logs:unknown[][]=[];const secret='private-test-api-key';
    t.mock.method(console,'warn',(...args:unknown[])=>logs.push(args));
    t.mock.method(globalThis,'fetch',async()=>{calls++;return new Response(JSON.stringify({error:{code:http,status:http===429?'RESOURCE_EXHAUSTED':'INVALID_ARGUMENT',message:secret,details:[{apiKey:secret}]}}),{status:http,headers:{'retry-after':'60'}});});
    await assert.rejects(requestGeminiJson('test-model',secret,'{}'),{status,code});
    assert.equal(calls,1);const text=JSON.stringify(logs);assert.ok(!text.includes(secret));
    assert.ok(text.includes(`"httpStatus":${http}`));assert.ok(text.includes('elapsedMs'));assert.ok(text.includes('providerCode'));assert.ok(text.includes('"retryAfterSeconds":60'));
  });
}
test('Gemini transport distinguishes timeout/network/invalid response JSON without retries',async(t)=>{
  const cases=[{error:new DOMException('secret','TimeoutError'),code:'AI_TIMEOUT',status:504},
    {error:new TypeError('secret',{cause:{code:'ENOTFOUND',message:'secret'}}),code:'AI_NETWORK_ERROR',status:502}];
  const logs:unknown[][]=[];t.mock.method(console,'warn',(...args:unknown[])=>logs.push(args));
  for(const c of cases){let calls=0;const mock=t.mock.method(globalThis,'fetch',async()=>{calls++;throw c.error;});
    await assert.rejects(requestGeminiJson('test','secret','{}'),{status:c.status,code:c.code});assert.equal(calls,1);mock.mock.restore();}
  t.mock.method(globalThis,'fetch',async()=>new Response('not JSON',{status:200}));
  await assert.rejects(requestGeminiJson('test','secret','{}'),{status:502,code:'AI_RESPONSE_INVALID'});
  assert.ok(JSON.stringify(logs).includes('ENOTFOUND'));assert.ok(!JSON.stringify(logs).includes('secret'));
});
test('failed Gemini revision keeps original plan unchanged and does not retry',async(t)=>{
  const prior=globalThis.process.env.GEMINI_API_KEY;globalThis.process.env.GEMINI_API_KEY='test-only';
  t.after(()=>{if(prior===undefined)delete globalThis.process.env.GEMINI_API_KEY;else globalThis.process.env.GEMINI_API_KEY=prior;});
  let calls=0;t.mock.method(globalThis,'fetch',async()=>{calls++;return new Response('{}',{status:403});});
  const p=oneDay(),snapshot=JSON.stringify(p);
  await assert.rejects(requestGroupPlan(p.input,{start:'2026-12-01',end:'2026-12-01'},{plan:p,message:'test',scope:'all',lockedIds:[]},'',[]),{code:'AI_AUTH_ERROR'});
  assert.equal(JSON.stringify(p),snapshot);assert.equal(calls,1);
});

test('Node timeout codes remain AI_TIMEOUT; HTTP 503 retries once',async(t)=>{
  t.mock.method(console,'warn',()=>{});
  for(const code of ['ETIMEDOUT','UND_ERR_CONNECT_TIMEOUT','UND_ERR_HEADERS_TIMEOUT']) {
    let calls=0;const mock=t.mock.method(globalThis,'fetch',async()=>{calls++;throw new TypeError('fetch failed',{cause:{code}});});
    await assert.rejects(requestGeminiJson('test','test-key','{}'),{status:504,code:'AI_TIMEOUT'});
    assert.equal(calls,1);mock.mock.restore();
  }
 
const response = new Response('{}', { status: 503 });

t.mock.method(response, 'json', async () => {
  throw new DOMException('body timeout', 'TimeoutError');
});

let calls = 0;

t.mock.method(globalThis, 'fetch', async () => {
  calls++;
  return response;
});

await assert.rejects(
  requestGeminiJson('test', 'test-key', '{}'),
  { status: 504, code: 'AI_TIMEOUT' }
);

// HTTP 503 được thử lại tối đa một lần.
assert.equal(calls, 2);

});

test('three days two nights: date-only hotel fields and Vietnam offsets use existing activity boundaries',()=>{
  const p=samplePlan();p.accommodations[0]!.checkIn='2026-12-01';p.accommodations[0]!.checkOut='2026-12-03';
  p.activities.find(a=>a.id==='in')!.start='2026-12-01T14:00+07:00';
  const result=process(p);assert.equal(result.accommodations[0]!.checkIn,'2026-12-01T14:00');assert.equal(result.accommodations[0]!.checkOut,'2026-12-03T12:00');
});
test('checkout across midnight uses end date without inventing a timestamp',()=>{
  const p=samplePlan();const checkout=p.activities.find(a=>a.id==='checkout')!;
  checkout.start='2026-12-02T23:50';checkout.end='2026-12-03T00:10';p.accommodations[0]!.checkOut=checkout.start;
  const result=process(p);assert.equal(result.accommodations[0]!.checkOut,checkout.end);
  assert.equal(result.activities.find(a=>a.id==='checkout')!.start,checkout.start);
  p.accommodations[0]!.checkOut='2026-12-01T23:50';assert.throws(()=>process(p),/không tự đổi ngày/);
});
test('hotel validation distinguishes same-day, reversed, out-of-trip and overlapping stays',()=>{
  const p=samplePlan();const h=p.accommodations[0]!;
  h.checkOut='2026-12-01T18:00';assert.throws(()=>validatePlan(p,'2026-12-01','2026-12-03'),/ít nhất một đêm/);
  h.checkOut='2026-11-30T18:00';assert.throws(()=>validatePlan(p,'2026-12-01','2026-12-03'),/nhận phòng phải trước/);
  h.checkOut='2026-12-04T12:00';assert.throws(()=>validatePlan(p,'2026-12-01','2026-12-03'),/trả phòng sau chuyến/);
  h.checkOut='2026-12-03T12:00';p.accommodations.push({...h,id:'second-hotel'});
  assert.throws(()=>validatePlan(p,'2026-12-01','2026-12-03'),/chồng lưu trú/);
});


test('time failures log stage, activity and safe timestamps without guessing overnight dates',t=>{
 const logs:unknown[][]=[];t.mock.method(console,'warn',(...args:unknown[])=>logs.push(args));
 for(const [start,end,stage] of [
  ['2026-02-30T07:00','2026-12-01T09:00','normalize.timestamp'],
  ['2026-12-01T24:00','2026-12-01T09:00','normalize.timestamp'],
  ['2026-12-01T07:00','2026-12-01T07:00','normalize.interval'],
  ['2026-12-01T22:00','2026-12-01T06:00','normalize.interval'],
 ]){
  const p=oneDay(),a=p.activities[0]!;a.id='act-trans-1';a.start=start!;a.end=end!;
  const snapshot=JSON.stringify(p);assert.throws(()=>normalizeGroupItinerary(p,p.input));
  assert.equal(JSON.stringify(p),snapshot);
  const log=logs.at(-1)![1] as {stage:string;activityId:string;start:string;end:string;reason:string};
  assert.equal(log.stage,stage);assert.equal(log.activityId,'act-trans-1');assert.equal(log.start,start);assert.equal(log.end,end);assert.ok(log.reason);
 }
 const invalid=oneDay();invalid.activities[0]!.start='secret-token-do-not-log';assert.throws(()=>normalizeGroupItinerary(invalid,invalid.input));
 assert.ok(!JSON.stringify(logs).includes('secret-token-do-not-log'));
});

test('direct validatePlan time failures are logged too',t=>{
 const logs:unknown[][]=[];t.mock.method(console,'warn',(...args:unknown[])=>logs.push(args));
 const p=oneDay();p.activities[0]!.id='act-trans-1';p.activities[0]!.start='2026-12-01T25:00';
 assert.throws(()=>validatePlan(p,'2026-12-01','2026-12-01'));
 assert.equal((logs.at(-1)![1] as {stage:string}).stage,'validatePlan.timestamp');
 p.activities[0]!.start='2026-12-01T07:00';p.activities[0]!.end=p.activities[0]!.start;
 assert.throws(()=>validatePlan(p,'2026-12-01','2026-12-01'));
 assert.equal((logs.at(-1)![1] as {stage:string}).stage,'validatePlan.interval');
});


test('internal transport and linked cost are omitted; activities keep their times',()=>{
  const p=oneDay();

  p.activities.push({
    ...p.activities[0]!,
    id:'act-4',
    kind:'transport',
    start:'2026-12-01T11:15',
    end:'2026-12-01T11:25',
    title:'Di chuyển nội bộ',
    placeId:''
  });

  const cost=samplePlan().costs[0]!;
  p.costs.push({
    ...cost,
    id:'cost-local',
    activityId:'act-4'
  });

  const snapshot=JSON.stringify(p);
  const result=normalizeGroupItinerary(p,p.input);

  assert.ok(!result.activities.some(a=>a.id==='act-4'));
  assert.ok(!result.costs.some(c=>c.id==='cost-local'));

  assert.equal(
    result.activities.find(a=>a.id==='meal')!.start,
    '2026-12-01T12:00'
  );
  assert.equal(
    result.activities.find(a=>a.id==='visit')!.end,
    '2026-12-01T11:00'
  );

  assert.equal(JSON.stringify(p),snapshot);

  const locked=normalizeGroupItinerary(
    p,p.input,'all',['act-4']
  );

  assert.ok(locked.activities.some(a=>a.id==='act-4'));
});

test('failed hotel revision does not retry and preserves previous draft',async t=>{
  const oldKey=globalThis.process.env.GEMINI_API_KEY;
  globalThis.process.env.GEMINI_API_KEY='mock-only';

  t.after(()=>{
    if(oldKey===undefined)
      delete globalThis.process.env.GEMINI_API_KEY;
    else
      globalThis.process.env.GEMINI_API_KEY=oldKey;
  });

  const p=samplePlan();

  const catalog:PlaceEvidence[]=[
    {
      id:'osm-node-1',
      name:'Fixture landmark',
      address:'',
      latitude:11,
      longitude:108,
      kind:'sightseeing',
      source:'OpenStreetMap',
      sourceUrl:'https://www.openstreetmap.org/node/1',
      checkedAt:new Date().toISOString()
    },
    {
      id:'osm-node-2',
      name:'Fixture hotel',
      address:'',
      latitude:11.084,
      longitude:108,
      kind:'lodging',
      source:'OpenStreetMap',
      sourceUrl:'https://www.openstreetmap.org/node/2',
      checkedAt:new Date().toISOString()
    }
  ];

  p.activities[0]!.placeId=catalog[0]!.id;
  const checkin=p.activities.find(a=>a.id==='in')!;
  checkin.placeId=catalog[1]!.id;
  checkin.start='2026-12-01T13:20';

  p.activities.push({
    ...p.activities[0]!,
    id:'act-trans-1',
    start:'2026-12-01T13:00',
    end:'2026-12-01T13:10',
    placeId:'',
    details:''
  });

  const snapshot=JSON.stringify(p);
  let calls=0;

  t.mock.method(globalThis,'fetch',async()=>{
    calls++;
    return new Response(JSON.stringify({
      candidates:[{
        finishReason:'STOP',
        content:{parts:[{text:JSON.stringify(p)}]}
      }]
    }),{status:200});
  });

  await assert.rejects(
    requestGroupPlan(
      p.input,
      {start:'2026-12-01',end:'2026-12-03'},
      {
        plan:p,
        message:'Điều chỉnh giờ',
        scope:'all',
        lockedIds:['in']
      },
      '',
      catalog
    ),
    error=>{
      assert.equal(
        (error as {code?:string}).code,
        'ITINERARY_ERROR'
      );
      return true;
    }
  );

  assert.equal(calls,1);
  assert.equal(JSON.stringify(p),snapshot);
});

