
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { retainBoundaryTransports } from './itineraryBatches.js';
import { samplePlan } from './groupItinerary.fixture.js';

test('only main outbound and return transports remain', () => {
  const p = samplePlan();

  const outbound = p.activities.find(a => a.id === 'out')!;
  const inbound = p.activities.find(a => a.id === 'return')!;

  const local = {
    ...outbound,
    id: 'local-transfer',
    start: '2026-12-02T11:00',
    end: '2026-12-02T11:20'
  };

  const plan = {
    ...p,
    activities: [outbound, local, inbound],
    costs: [{
      ...p.costs[0]!,
      id: 'cost-local',
      activityId: local.id
    }]
  };

  const snapshot = JSON.stringify(plan);

  const cases: Array<[
    { outbound: boolean; inbound: boolean },
    string[]
  ]> = [
    [{ outbound: true, inbound: true }, ['out', 'return']],
    [{ outbound: true, inbound: false }, ['out']],
    [{ outbound: false, inbound: false }, []],
    [{ outbound: false, inbound: true }, ['return']]
  ];

  for (const [rules, expected] of cases) {
    const result = retainBoundaryTransports(plan, rules);

    assert.deepEqual(
      result.activities.map(a => a.id),
      expected
    );

    assert.ok(
      !result.costs.some(c => c.activityId === 'local-transfer')
    );
  }

  assert.equal(JSON.stringify(plan), snapshot);
});

import { applyCoachSelection, parseCoachSelection } from './coachTrips.js';
import { batchWindows } from './itineraryBatches.js';
import { calculatePlan, parseGroupInput, type CoachSelection } from '../../../shared/groupItinerary.mjs';
const leg={operator:'Nhà xe mock',pickupName:'Bến A',pickupAddress:'Địa chỉ A',dropoffName:'Bến B',dropoffAddress:'Địa chỉ B',departureAt:'2026-12-01T07:00',arrivalAt:'2026-12-01T09:00',fareVnd:150000,sourceUrl:''};
test('coach manual selection survives parsing, replaces fares once and scales with passengers',()=>{
 const p=samplePlan();const out=p.activities.find(a=>a.id==='out')!,back=p.activities.find(a=>a.id==='return')!;
 const selection:CoachSelection={outbound:{...leg,departureAt:out.start,arrivalAt:out.end},inbound:{...leg,departureAt:back.start,arrivalAt:back.end}};
 p.input.coach=selection;p.input.transport='Xe khách';
 assert.deepEqual(parseGroupInput(p.input,'2026-12-01','2026-12-03').coach,selection);
 assert.deepEqual(parseCoachSelection(selection,p.input),selection);
 const result=applyCoachSelection(applyCoachSelection(p,selection,{outbound:true,inbound:true}),selection,{outbound:true,inbound:true});
 const fares=result.costs.filter(c=>c.category==='transport');assert.equal(fares.length,2);
 assert.ok(fares.every(c=>c.priceEvidence?.status==='estimated' && !('estimate' in c)));
 result.input.groupSize=5;result.input.adults=5;result.input.children=0;
 const total=calculatePlan(result);for(const fare of fares)assert.equal(total.costTotals[fare.id],750000);
 const wrong=structuredClone(selection);wrong.outbound.arrivalAt=out.start;assert.throws(()=>parseCoachSelection(wrong,p.input));
});
test('batch boundary never splits overnight coach journey',()=>{
 const p=samplePlan();p.input.end='2026-12-08T20:00';
 p.input.coach={outbound:{...leg,departureAt:'2026-12-01T07:00',arrivalAt:'2026-12-04T13:00'},inbound:{...leg,departureAt:'2026-12-07T22:00',arrivalAt:'2026-12-08T08:00'}};
 const windows=batchWindows(p.input);assert.equal(windows[0]!.end,'2026-12-04T13:00');
 for(const window of windows)for(const leg of Object.values(p.input.coach))assert.ok(!(leg.departureAt<window.end && leg.arrivalAt>window.end));
});

test('coach rejects invented times/additional trips; missing fare remains unknown',()=>{
 const p=samplePlan();const out=p.activities.find(a=>a.id==='out')!,back=p.activities.find(a=>a.id==='return')!;
 const selection:CoachSelection={outbound:{...leg,fareVnd:null,departureAt:out.start,arrivalAt:out.end},inbound:{...leg,departureAt:back.start,arrivalAt:back.end}};
 const snapshot=JSON.stringify(p);
 const result=applyCoachSelection(p,selection,{outbound:true,inbound:true});
 assert.equal(result.costs.find(c=>c.activityId===out.id)!.unitPrice,null);
 assert.equal(result.costs.find(c=>c.activityId===out.id)!.priceEvidence?.status,'unknown');
 const changed=structuredClone(selection);changed.outbound.arrivalAt='2026-12-01T10:59';assert.throws(()=>applyCoachSelection(p,changed,{outbound:true,inbound:true}));
 assert.throws(()=>applyCoachSelection({...p,activities:[...p.activities,{...out,id:'fake'}]},selection,{outbound:true,inbound:true}));
 assert.equal(JSON.stringify(p),snapshot);
 assert.throws(()=>parseCoachSelection({...selection,outbound:{...selection.outbound,sourceUrl:'javascript:alert(1)'}},p.input));
});

import {matchImportedTransport,parseTransportFile,validateTransportData,type PublishedCoach} from './transportData.js';
function publishedPair(){
 const checkedAt=new Date(Date.now()-60000).toISOString(),expiresAt=new Date(Date.now()+86400000).toISOString();
 const out:PublishedCoach={leg:{...leg,sourceUrl:'https://example.org/timetable',departureAt:'2026-12-01T22:00',arrivalAt:'2026-12-02T06:00'},pickup:[10.8,106.7],dropoff:[11.9,108.4],checkedAt,expiresAt,licenseUrl:'https://example.org/license',status:'published_schedule'};
 const back:PublishedCoach={...out,leg:{...out.leg,departureAt:'2026-12-02T22:00',arrivalAt:'2026-12-03T06:00'},pickup:out.dropoff,dropoff:out.pickup};
 const input={...samplePlan().input,originPlace:{id:'origin',name:'Test origin',latitude:10.8,longitude:106.7},destinationPlace:{id:'destination',name:'Test destination',latitude:11.9,longitude:108.4}};
 return {input,out,back};
}
test('import lookup matches overnight return, deduplicates and retains source status',()=>{
 const {input,out,back}=publishedPair();const r=matchImportedTransport(input,[out,out,back]);
 assert.equal(r.status,'candidates_need_access_check');assert.equal(r.outbound.length,1);assert.equal(r.inbound.length,1);
 assert.deepEqual(r.inbound[0]!.leg,back.leg);assert.equal(r.outbound[0]!.status,'published_schedule');
 assert.equal(r.outbound[0]!.accessStatus,'unknown');
 assert.deepEqual(parseCoachSelection({outbound:r.outbound[0]!.leg,inbound:r.inbound[0]!.leg},input),{outbound:out.leg,inbound:back.leg});
});
test('import lookup distinguishes missing route, date and expired data',()=>{
 const {input,out,back}=publishedPair();
 assert.equal(matchImportedTransport(input,[out]).status,'no_matching_route');
 assert.equal(matchImportedTransport({...input,end:'2026-12-04T20:00'},[out,back]).status,'no_trip_on_date');
 assert.equal(matchImportedTransport(input,[{...out,expiresAt:'2000-01-01'}]).status,'expired');
 assert.equal(matchImportedTransport({...input,originPlace:{...input.originPlace,latitude:12}},[out,back]).status,'no_matching_route');
});
test('CSV from Excel preserves quoted addresses, null price and source fields',()=>{
 const {out}=publishedPair();
 const flat={...out.leg,pickupAddress:'123 Road, ward',fareVnd:'',pickupLat:out.pickup[0],pickupLon:out.pickup[1],dropoffLat:out.dropoff[0],dropoffLon:out.dropoff[1],checkedAt:out.checkedAt,expiresAt:out.expiresAt,licenseUrl:out.licenseUrl,status:out.status};
 const csv=Object.keys(flat).join(',')+'\r\n'+Object.values(flat).map(v=>'"'+String(v).replaceAll('"','""')+'"').join(',');
 const result=validateTransportData(parseTransportFile('\uFEFF'+csv,true));
 assert.equal(result[0]!.leg.pickupAddress,'123 Road, ward');assert.equal(result[0]!.leg.fareVnd,null);
 assert.deepEqual(result[0]!.pickup,out.pickup);assert.equal(result[0]!.status,'published_schedule');
 assert.throws(()=>parseTransportFile('operator\n"unfinished',true));
 assert.throws(()=>parseTransportFile('operator\nFoo',true));
});


test('7-day evening coach return keeps the whole return day in the final batch',()=>{
 const p=samplePlan();
 p.input.start='2026-12-01T00:00';
 p.input.end='2026-12-07T23:59';
 p.input.coach={
  outbound:{...leg,departureAt:'2026-12-01T22:00',arrivalAt:'2026-12-02T06:00'},
  inbound:{...leg,departureAt:'2026-12-06T22:00',arrivalAt:'2026-12-07T06:00'}
 };
 const windows=batchWindows(p.input);
 assert.ok(windows.length>1);
 // The final batch must include the morning/afternoon before the 22:00 bus.
 assert.equal(windows.at(-1)!.start,'2026-12-05T12:00');
 assert.equal(windows.at(-2)!.end,'2026-12-05T12:00');
 assert.ok(windows.slice(0,-1).every(w=>w.end<=p.input.coach!.inbound.departureAt));
 assert.ok(windows.at(-1)!.start<=p.input.coach.inbound.departureAt);
 assert.ok(windows.at(-1)!.end>=p.input.coach.inbound.arrivalAt);
});

test('return-day morning activities are within final batch before an overnight return coach',()=>{
 const p=samplePlan();
 p.input.start='2026-12-01T00:00';
 p.input.end='2026-12-07T23:59';
 p.input.coach={
  outbound:{...leg,departureAt:'2026-12-01T22:00',arrivalAt:'2026-12-02T06:00'},
  inbound:{...leg,departureAt:'2026-12-06T22:00',arrivalAt:'2026-12-07T06:00'}
 };
 const windows=batchWindows(p.input);
 const finalWindow=windows.at(-1)!;
 assert.equal(finalWindow.start,'2026-12-05T12:00');
 assert.ok('2026-12-06T07:00'>=finalWindow.start);
 assert.ok('2026-12-06T13:00'<p.input.coach.inbound.departureAt);
 assert.ok(p.input.coach.inbound.departureAt>=finalWindow.start);
 assert.ok(p.input.coach.inbound.arrivalAt<=finalWindow.end);
});


test('return-day checkout belongs to final batch, not the preceding midnight-ended batch',()=>{
 const p=samplePlan();
 p.input.start='2026-12-01T00:00';
 p.input.end='2026-12-07T23:59';
 p.input.coach={
  outbound:{...leg,departureAt:'2026-12-01T22:00',arrivalAt:'2026-12-02T06:00'},
  inbound:{...leg,departureAt:'2026-12-06T22:00',arrivalAt:'2026-12-07T06:00'}
 };
 const windows=batchWindows(p.input);
 const finalWindow=windows.at(-1)!;
 const previousWindow=windows.at(-2)!;
 assert.equal(previousWindow.end,'2026-12-05T12:00');
 assert.equal(finalWindow.start,'2026-12-05T12:00');
 assert.ok('2026-12-06T10:00'>=finalWindow.start);
 assert.ok('2026-12-06T10:30'<=p.input.coach.inbound.departureAt);
 assert.ok(p.input.coach.inbound.arrivalAt<=finalWindow.end);
});


test('retainBoundaryTransports keeps first/last transport even when meal and rest bookend the day', () => {
  const plan = {
    input: {} as any,
    activities: [
      { id: 'meal-before', kind: 'food', start: '2026-12-15T18:00', end: '2026-12-15T19:00' },
      { id: 'outbound', kind: 'transport', start: '2026-12-15T22:00', end: '2026-12-16T06:00' },
      { id: 'local', kind: 'sightseeing', start: '2026-12-16T10:00', end: '2026-12-16T11:00' },
      { id: 'inbound', kind: 'transport', start: '2026-12-18T20:00', end: '2026-12-19T05:00' },
      { id: 'rest-after', kind: 'rest', start: '2026-12-19T05:00', end: '2026-12-19T06:00' }
    ],
    costs: []
  } as any;
  const result = retainBoundaryTransports(plan, { outbound: true, inbound: true });
  assert.deepEqual(result.activities.filter((a: any) => a.kind === 'transport').map((a: any) => a.id), ['outbound', 'inbound']);
  assert.ok(result.activities.some((a: any) => a.id === 'meal-before'));
  assert.ok(result.activities.some((a: any) => a.id === 'rest-after'));
});
