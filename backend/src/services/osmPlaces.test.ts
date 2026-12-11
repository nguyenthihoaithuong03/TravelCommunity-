import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findItineraryPlaces } from './osmPlaces.js';
import type { PlaceEvidence } from '../../../shared/groupItinerary.mjs';
import { searchFilter, validPlaceName, displayAddress, routeOptions, validOrigin, dedupeRouteRows, originFilter, selectedRoute, type Row } from './itineraryPlaceSelection.js';
import mongoose from 'mongoose';
import PlaceSearchCache from '../models/PlaceSearchCache.js';
const places: PlaceEvidence[] = ['food','lodging','sightseeing'].map((kind,i)=>({id:`osm-node-${i+1}`,name:`Fixture ${i}`,address:'Fixture',kind:kind as PlaceEvidence['kind'],latitude:11,longitude:108,source:'OpenStreetMap',sourceUrl:`https://www.openstreetmap.org/node/${i+1}`,checkedAt:new Date().toISOString()}));
test('complete Mongo catalog never calls Overpass',async()=>{
  assert.deepEqual(await findItineraryPlaces(11,108,async()=>places,async()=>{throw Error('Must not call');}),places);
});
test('partial Mongo catalog survives timeout and only missing types are supplemented',async()=>{
  assert.deepEqual(await findItineraryPlaces(11,108,async()=>places.slice(0,1),async()=>{throw Error('Timeout');}),places.slice(0,1));
  assert.deepEqual(await findItineraryPlaces(11,108,async()=>places.slice(0,1),async()=>places),places);
});
test('search uses indexed accent-insensitive name prefix without province filter',()=>{
  const full=searchFilter('destination','Núi'),prefix=searchFilter('destination','n'),empty=searchFilter('destination','');
  assert.ok('normalizedName' in full && 'normalizedName' in prefix && 'kind' in empty);
  assert.equal(full.normalizedName.$regex,'^nui');assert.equal(prefix.normalizedName.$regex,'^n');assert.deepEqual(empty.kind,{$in:['sightseeing']});
});
test('reject meaningless labels without rejecting foreign names; hide raw coordinates',()=>{
  for(const name of ['0 km','12.23, 105.34','','   ','unknown']) assert.equal(validPlaceName(name),false);
  for(const name of ['Núi Bà Đen','Notre Dame','日本庭園','Núi 1']) assert.equal(validPlaceName(name),true);
  assert.equal(displayAddress('11.2345, 106.1234'),'');
  assert.equal(displayAddress('12 Nguyễn Huệ, Tây Ninh'),'12 Nguyễn Huệ, Tây Ninh');
  const origin=searchFilter('origin','');assert.ok('$or' in origin);assert.deepEqual(origin.$or,originFilter().$or);
});
test('search pagination stays at 20; empty query uses Trip and never selects first result',async(t)=>{
  const descriptor=Object.getOwnPropertyDescriptor(mongoose.connection,'readyState');
  Object.defineProperty(mongoose.connection,'readyState',{configurable:true,value:1});
  t.after(()=>{if(descriptor) Object.defineProperty(mongoose.connection,'readyState',descriptor); else Reflect.deleteProperty(mongoose.connection,'readyState');});
  const rows=Array.from({length:21},(_,i)=>({_id:`osm-node-${i+1}`,name:`Núi ${i}`,address:'11.2, 106.3',kind:'sightseeing',featuredEvidence:true,location:{type:'Point',coordinates:[106,11]}}));
  const filters: Record<string,unknown>[]=[];
  let projection: Record<string,unknown>={};
  t.mock.method(PlaceSearchCache,'findById',()=>({lean:()=>({maxTimeMS:async()=>null})}));
  t.mock.method(mongoose.connection,'collection',(name:string)=>{
    if(name==='placecatalogstate') return {findOne:async()=>({revision:91919})};
    assert.equal(name,'osmplaces');
    return {find:(filter:Record<string,unknown>)=>{
      filters.push(filter);
      const selected = '_id' in filter ? rows.filter(row=>(filter._id as {$in:string[]}).$in.includes(row._id)) : typeof filter.kind==='string' ? rows : [];
      const cursor={project:(fields:Record<string,unknown>)=>{projection=fields;return cursor;},maxTimeMS:()=>cursor,toArray:async()=>selected};
      return cursor;
    }};
  });
  const response=await routeOptions('Núi Bà Đen, Tây Ninh');
  assert.equal(response.items.length,20);assert.equal(response.hasMore,true);assert.equal(response.nextPage,1);assert.equal(response.defaultPlace,null);
  assert.equal(projection.featuredEvidence,1);assert.equal(projection.province,1);
  assert.equal(filters[0]?.kind,'sightseeing');
  assert.equal(response.items[0]?.address,'');
  const second=await routeOptions('Núi Bà Đen, Tây Ninh','destination','',1);
  assert.equal(second.items.length,1);assert.equal(second.hasMore,false);
  assert.ok(!response.items.some(p=>p.id===second.items[0]?.id));
  assert.deepEqual((await routeOptions('Tây Ninh','origin')).items,[]);
});

test('lodging expands to first successful tier; food stays 5km and cache survives timeout',async()=>{
  const hotel={...places[1]!,latitude:11.084};
  const farther={...hotel,id:'osm-node-44',latitude:11.13};
  const farFood={...places[0]!,id:'osm-node-45',latitude:11.084};
  const result=await findItineraryPlaces(11,108,async()=>[...places.filter(p=>p.kind!=='lodging'),hotel,farther,farFood],async()=>{throw Error('timeout');});
  assert.ok(result.some(p=>p.id===hotel.id));assert.ok(!result.some(p=>p.id===farther.id||p.id===farFood.id));
  const cached=await findItineraryPlaces(11,108,async()=>[],async()=>{throw Error('timeout');},[hotel]);
  assert.equal(cached[0]?.id,hotel.id);
});


test('origin allowlist accepts public OSM tags without accepting arbitrary food/lodging',()=>{
 const row={kind:'other',osmTags:{}} as Row;
 for(const [key,value] of [['amenity','bus_station'],['highway','bus_stop'],['railway','station'],['leisure','park'],['place','square'],['amenity','school'],['amenity','university'],['shop','mall'],['amenity','marketplace'],['amenity','cafe']]) assert.equal(validOrigin({...row,osmTags:{[key!]:value}}),true);
 assert.equal(validOrigin({...row,kind:'food',osmTags:{amenity:'cafe'}}),true);
 assert.equal(validOrigin({...row,kind:'food',osmTags:{amenity:'restaurant'}}),false);
 assert.equal(validOrigin({...row,kind:'lodging'}),false);
 const filter=searchFilter('origin','Bến xe Tây Ninh');assert.ok('$and' in filter);assert.equal(filter.$and.length,4);
});

test('bus station and park can be searched by name/area, selected with authoritative coordinates; destination stays restricted',async(t)=>{
 const descriptor=Object.getOwnPropertyDescriptor(mongoose.connection,'readyState');
 Object.defineProperty(mongoose.connection,'readyState',{configurable:true,value:1});
 t.after(()=>{if(descriptor)Object.defineProperty(mongoose.connection,'readyState',descriptor);else Reflect.deleteProperty(mongoose.connection,'readyState');});
 const rows:Row[]=[
  {_id:'osm-node-701',name:'Bến xe thử nghiệm',address:'Phường 1, Tây Ninh',province:'Tây Ninh',normalizedName:'ben xe thu nghiem',kind:'other',osmTags:{amenity:'bus_station'},location:{coordinates:[106.1,11.1]}},
  {_id:'osm-way-702',name:'Công viên thử nghiệm',address:'Phường 2, Tây Ninh',province:'Tây Ninh',normalizedName:'cong vien thu nghiem',kind:'other',osmTags:{leisure:'park'},location:{coordinates:[106.2,11.2]}},
  {_id:'osm-node-703',name:'Điểm tham quan thử nghiệm',address:'Tây Ninh',normalizedName:'diem tham quan thu nghiem',kind:'sightseeing',location:{coordinates:[106.3,11.3]}},
 ];
 rows.push({...rows[0]!,_id:'osm-way-704',province:'',location:{coordinates:[106.1001,11.1]}});
 t.mock.method(globalThis,'fetch',async()=>{throw Error('External lookup forbidden');});
 t.mock.method(PlaceSearchCache,'findById',()=>({lean:()=>({maxTimeMS:async()=>null})}));
 t.mock.method(mongoose.connection,'collection',(name:string)=>{
  if(name==='placecatalogstate')return {findOne:async()=>({revision:92929})};
  assert.equal(name,'osmplaces');
  return {find:(filter:Record<string,unknown>)=>{
   if(!filter._id)assert.deepEqual(filter.$or,originFilter().$or);
   const selected=filter._id?rows.filter(row=>(filter._id as {$in:string[]}).$in.includes(row._id)):rows;
   const cursor={project:()=>cursor,maxTimeMS:()=>cursor,toArray:async()=>selected};return cursor;
  }};
 });
 for(const [query,id] of [['ben xe tay ninh','osm-node-701'],['CÔNG VIÊN TÂY NINH','osm-way-702']]){
  const found=await routeOptions('Tây Ninh','origin',query);assert.equal(found.items[0]?.id,id);assert.equal(found.items.length,1);
  const selected=await selectedRoute({originPlace:{id,latitude:0,longitude:0},destinationPlace:{id:'osm-node-703'}},'');
  assert.equal(selected.origin,found.items[0]!.name);assert.deepEqual(selected.originPlace,found.items[0]);
 }
 await assert.rejects(selectedRoute({originPlace:{id:'osm-node-701'},destinationPlace:{id:'osm-way-702'}},''),{status:422});
});


test('origin dedupe retains most complete record, preserves different addresses/types/distant names',()=>{
 const base:Row={_id:'osm-node-801',name:'Bến xe mẫu',address:'12 Đường A, Phường B, Tây Ninh',province:'Tây Ninh',kind:'other',normalizedName:'ben xe mau',osmTags:{amenity:'bus_station'},location:{coordinates:[106,11]}};
 const complete={...base,_id:'osm-way-802',osmTags:{...base.osmTags,website:'https://example.invalid'},location:{coordinates:[106.0001,11]}};
 const far={...base,_id:'osm-node-803',location:{coordinates:[106.01,11]}};
 const different={...base,_id:'osm-node-804',address:'14 Đường A, Phường B, Tây Ninh'};
 const platform={...base,_id:'osm-node-805',osmTags:{public_transport:'platform'}};
 const result=dedupeRouteRows([base,complete,far,different,platform]);
 assert.equal(result.length,4);assert.ok(result.some(r=>r._id===complete._id));assert.ok(!result.some(r=>r._id===base._id));
 assert.equal(dedupeRouteRows([{...base,address:'Tây Ninh'},{...complete,address:'Tây Ninh'}]).length,2);
});


import {searchOriginAddress} from './itineraryPlaceSelection.js';
import {parseGroupInput} from '../../../shared/groupItinerary.mjs';
import {samplePlan} from './groupItinerary.fixture.js';
test('explicit Vietnam address search filters foreign/invalid data and preserves address metadata',async t=>{
 let calls=0;t.mock.method(globalThis,'fetch',async()=>{calls++;return new Response(JSON.stringify([
 {osm_type:'node',osm_id:987654321,name:'Địa chỉ mock',display_name:'12 Đường mẫu, Phường mẫu, Việt Nam',lat:'10.7',lon:'106.7',address:{country_code:'vn'}},
 {osm_type:'node',osm_id:987654322,display_name:'Foreign',lat:'10',lon:'100',address:{country_code:'th'}},
 {osm_type:'node',osm_id:987654323,display_name:'Invalid',lat:'invalid',lon:'106',address:{country_code:'vn'}}
 ]),{status:200});});
 const result=await searchOriginAddress('địa chỉ mock regression unique');assert.equal(result.items.length,1);
 const again=await searchOriginAddress('địa chỉ mock regression unique');assert.deepEqual(again,result);assert.equal(calls,1);
 const p=samplePlan();p.input.originPlace=result.items[0]!;
 const input=parseGroupInput(p.input,'2026-12-01','2026-12-03');assert.equal(input.originPlace?.address,result.items[0]!.address);assert.equal(input.originPlace?.source,'OpenStreetMap / Nominatim');
 assert.equal((await searchOriginAddress('')).items.length,0);assert.equal(calls,1);
});


import {selectOriginPin} from './itineraryPlaceSelection.js';
test('map pin keeps chosen coordinates and rejects unverified/non-Vietnam reverse results',async t=>{
 let country='vn';t.mock.method(globalThis,'fetch',async()=>new Response(JSON.stringify({display_name:'Địa chỉ gần ghim mock',lat:'10.9',lon:'106.9',address:{country_code:country}})));
 const result=await selectOriginPin(10.701234,106.701234);assert.equal(result.place.latitude,10.701234);assert.equal(result.place.longitude,106.701234);assert.match(result.place.source,/gần ghim/);
 country='th';await assert.rejects(selectOriginPin(15.123456,100.123456),{status:422});await assert.rejects(selectOriginPin(NaN,100),{status:400});
});
