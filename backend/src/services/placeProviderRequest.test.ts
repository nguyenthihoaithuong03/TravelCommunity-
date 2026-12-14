import { test } from 'node:test';
import assert from 'node:assert/strict';
import { placeProviderRequest, PlaceProviderError } from './placeProviderRequest.js';
const wait = async () => {};
test('200 returns source JSON',async(t)=>{
  t.mock.method(globalThis,'fetch',async()=>new Response('[{"id":1}]'));
  assert.deepEqual(await placeProviderRequest('test200','https://example.test',{},100,false,wait),[{id:1}]);
});
test('429 is not retried; cooldown prevents additional requests',async(t)=>{
  let calls=0;
  t.mock.method(globalThis,'fetch',async()=>{calls++;return new Response('',{status:429});});
  for(let i=0;i<2;i++) await assert.rejects(placeProviderRequest('test429','https://example.test',{},100,false,wait),(e:unknown)=>e instanceof PlaceProviderError && e.status===429);
  assert.equal(calls,1);
});
test('503 retries once then succeeds; cached fallback skips retry',async(t)=>{
  let calls=0;
  t.mock.method(globalThis,'fetch',async()=>++calls===1 ? new Response('',{status:503}) : new Response('[]'));
  assert.deepEqual(await placeProviderRequest('test503','https://example.test',{},100,false,wait),[]);
  assert.equal(calls,2);
  calls=0;
  await assert.rejects(placeProviderRequest('test503cache','https://example.test',{},100,true,wait));
  assert.equal(calls,1);
});
test('timeout has a specific cause and at most two attempts',async(t)=>{
  let calls=0;
  t.mock.method(globalThis,'fetch',async()=>{calls++;throw new DOMException('timed out','TimeoutError');});
  await assert.rejects(placeProviderRequest('testTimeout','https://example.test',{},100,false,wait),(e:unknown)=>e instanceof PlaceProviderError && e.reason==='timeout');
  assert.equal(calls,2);
});

import {autocompleteOrigin} from './itineraryPlaceSelection.js';
import {placeCache} from './placeSearchService.js';
test('Photon origins filter country, preserve coordinates, deduplicate and cache',async(t)=>{
 placeCache.clear();let calls=0;
 const f=(countrycode:string,id:number)=>({geometry:{coordinates:[106.7,10.8]},properties:{countrycode,osm_type:'N',osm_id:id,name:'Mock school',street:'Mock street',city:'Mock city'}});
 t.mock.method(globalThis,'fetch',async()=>{calls++;return new Response(JSON.stringify({features:[f('VN',1),f('VN',1),f('FR',2)]}));});
 const result=await autocompleteOrigin('mock school');
 assert.equal(result.items.length,1);assert.equal(result.items[0]?.longitude,106.7);assert.equal(result.items[0]?.id,'osm-node-1');
 assert.match(result.items[0]?.address??'',/Mock street/);
 await autocompleteOrigin('mock school');assert.equal(calls,1);
 placeCache.clear();
});

import {canonicalOriginQuery} from './placeSearchService.js';
test('origin aliases normalize Vietnamese but preserve house numbers',()=>{
 for(const q of ['đại học thủ dầu 1','ĐẠI HỌC  THỦ DẦU MỘT','dai hoc thu dau mot','TDMU'])assert.equal(canonicalOriginQuery(q),'dai hoc thu dau mot');
 assert.equal(canonicalOriginQuery('12/1 Đường số 1'),'12/1 duong so 1');
});
test('university search excludes unrelated road and station results',async(t)=>{
 placeCache.clear();
 t.mock.method(globalThis,'fetch',async()=>new Response(JSON.stringify({features:['Đại lộ Bình Dương','Ga Gò Đậu','Đại học Thủ Dầu Một'].map((name,i)=>({geometry:{coordinates:[106.6,11]},properties:{name,countrycode:'VN',osm_type:'N',osm_id:90+i,city:'Thủ Dầu Một',osm_value:i===2?'university':'station'}}))})));
 const result=await autocompleteOrigin('đại học thủ dầu 1');assert.equal(result.items.length,1);assert.equal(result.items[0]?.name,'Đại học Thủ Dầu Một');placeCache.clear();
});

import {sameOriginPlace} from './itineraryPlaceSelection.js';
test('node/way duplicates merge nearby; branches and separate addresses remain distinct',()=>{
 const a={id:'osm-node-1',name:'Đại học Thủ Dầu Một',address:'Thủ Dầu Một',latitude:11,longitude:106};
 assert.equal(sameOriginPlace(a,{...a,id:'osm-way-2',name:'Trường Đại học Thủ Dầu Một',address:'6 Trần Văn Ơn, Thủ Dầu Một',latitude:11.0001}),true);
 assert.equal(sameOriginPlace(a,{...a,id:'osm-way-3',latitude:12}),false);
 assert.equal(sameOriginPlace(a,{...a,id:'osm-way-4',name:'Đại học Thủ Dầu Một CS2'}),false);
 assert.equal(sameOriginPlace({...a,address:'12 Lê Lợi'},{...a,id:'osm-way-5',address:'14 Lê Lợi'}),false);
});


import { originCategorySearch } from './itineraryPlaceSelection.js';
test('origin category search expands bus station terms into OSM tags and removes category words for area matching',()=>{
 const bus=originCategorySearch('Bến xe Tây Ninh');
 assert.deepEqual(bus?.tags,['amenity:bus_station','highway:bus_stop','public_transport:station']);
 assert.deepEqual(bus?.words,['tay','ninh']);
 const cafe=originCategorySearch('Quán cà phê Đà Lạt');
 assert.deepEqual(cafe?.tags,['amenity:cafe']);
 assert.deepEqual(cafe?.words,['da','lat']);
 assert.equal(originCategorySearch('Đại học Thủ Dầu Một'),null);
});
