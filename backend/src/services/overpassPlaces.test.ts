import { test } from 'node:test';
import {matchArticlePlaces} from './wikiAttractions.js';
import assert from 'node:assert/strict';
import { nearbyPlaces, overpassPlace, fetchOverpass } from './overpassPlaces.js';
import PlaceSearchCache from '../models/PlaceSearchCache.js';
import { readPlaceCache, writePlaceCache, usableStalePlaceCache } from './placePersistentCache.js';
const checkedAt = new Date().toISOString();
test('Wikipedia discovery needs matching OSM name, type and coordinates',()=>{
  const point={name:'Chùa kiểm thử',kind:'place_of_worship',latitude:12,longitude:109};
  const article={title:'Chùa kiểm thử (Thành phố)',lat:12,lon:109};
  assert.deepEqual(matchArticlePlaces([point,{...point,kind:'restaurant'},{...point,latitude:13},{...point,name:'Chùa khác'}],article,point),[point]);
  assert.equal(matchArticlePlaces([point],article,{latitude:13,longitude:109}).length,0);
});
const element = (id: number, kind = 'restaurant', type = 'node') => ({ id, type, tags: { name: `Fixture ${id}`, ...(kind==='restaurant' ? { amenity: kind } : { tourism: kind }), 'addr:street': 'Fixture street' }, ...(type==='node' ? { lat: 11, lon: 108 } : { center: { lat: 11, lon: 108 } }) });
const result = (data: unknown[]) => ({ data, checkedAt, expires: Date.now()+86400000 });
test('node/way/relation preserve actual source, coordinates and timestamp; no price',()=>{
  for (const type of ['node','way','relation']) {
    const p=overpassPlace(element(1,'hotel',type),checkedAt)!;
    assert.equal(p.id,`osm-${type}-1`); assert.equal(p.latitude,11); assert.equal(p.checkedAt,checkedAt);
    assert.equal(p.address,'Fixture street'); assert.equal('price' in p,false);
  }
  assert.equal(overpassPlace({...element(2),lat:NaN},checkedAt),null);
});
test('three real venues suffice; duplicates and wrong locations excluded',async()=>{
  let calls=0;
  const places=await nearbyPlaces(11,108,async()=>{ calls++; return result([element(1),element(1),element(2,'hotel'),element(3,'museum'),{...element(4),lat:20}]); });
  assert.equal(calls,1); assert.equal(places.length,3);
});
test('expansion bounded to 20km; partial results survive outage',async()=>{
  const radii:number[]=[];
  await nearbyPlaces(11,108,async(_a,_b,r)=>{radii.push(r);return result([element(1)]);});
  assert.deepEqual(radii,[5000,10000,15000,20000]);
  let calls=0;
  const places=await nearbyPlaces(11,108,async()=>{if(++calls>1)throw Error('outage');return result([element(1)]);});
  assert.equal(places.length,1);
  await assert.rejects(nearbyPlaces(11,108,async()=>{throw Error('outage');}),/outage/);
});
test('failure of small radius does not hide available larger-radius cache',async()=>{
  const places=await nearbyPlaces(11,108,async(_a,_b,r)=>{
    if(r===5000) throw Error('503');
    return result([element(1),element(2,'hotel'),element(3,'museum')]);
  });
  assert.equal(places.length,3);
});
test('identical concurrent lookups and fresh cache make only one provider call',async(t)=>{
  let calls=0;
  t.mock.method(globalThis,'fetch',async()=>{calls++;return new Response(JSON.stringify({elements:[element(1)]}),{status:200});});
  const [a,b]=await Promise.all([fetchOverpass(11,108,3000),fetchOverpass(11,108,3000)]);
  assert.deepEqual(a,b);await fetchOverpass(11,108,3000);assert.equal(calls,1);
});
test('Mongo cache after 429 tries each host once then cooldown avoids repeat requests',async(t)=>{
  const previous=PlaceSearchCache.db.readyState;
  Object.defineProperty(PlaceSearchCache.db,'readyState',{configurable:true,writable:true,value:1});
  t.after(()=>Object.defineProperty(PlaceSearchCache.db,'readyState',{configurable:true,writable:true,value:previous}));
  const stale={...result([element(8)]),expires:0};
  t.mock.method(PlaceSearchCache,'findById',()=>({lean:()=>({maxTimeMS:async()=>stale})}));
  let writes=0; const hosts:string[]=[];
  t.mock.method(PlaceSearchCache,'updateOne',async()=>{writes++;return {};});
  t.mock.method(globalThis,'fetch',async(url: string | URL | Request)=>{hosts.push(new URL(url instanceof Request ? url.url : String(url)).host);return new Response('',{status:429});});
  assert.deepEqual(await readPlaceCache('fixture'),stale);
  await writePlaceCache('fixture',stale);assert.equal(writes,1);
  assert.deepEqual(await fetchOverpass(12,108,3000),stale);
  assert.deepEqual(hosts,['overpass-api.de','overpass.private.coffee']);
  assert.deepEqual(await fetchOverpass(12,108,3000),stale);assert.equal(hosts.length,2);
  assert.equal(usableStalePlaceCache({...stale,checkedAt:'2000-01-01T00:00:00Z'}),undefined);
});
