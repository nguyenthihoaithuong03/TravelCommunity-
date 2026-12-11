import { test } from 'node:test';
import assert from 'node:assert/strict';
import { selectDestinationAnchor } from './destinationAnchor.js';
import { nearbyPlaces } from './overpassPlaces.js';
const point={name:'Núi Bà Đen',osm_type:'node',osm_id:1,lat:'11.37',lon:'106.16',address:{country_code:'vn',state:'Tay Ninh'}};
test('landmark matches accents but never falls back to province or ambiguous result',()=>{
  assert.equal(selectDestinationAnchor('Nui Ba Den, Tay Ninh',[point]),point);
  assert.equal(selectDestinationAnchor('Núi Bà Đen',[{...point,name:'Tây Ninh'}]),undefined);
  assert.equal(selectDestinationAnchor('Núi Bà Đen',[point,{...point,osm_id:2}]),undefined);
});
test('remote lodging expansion never admits restaurants outside 5km',async()=>{
  const radii:number[]=[];
  const found=await nearbyPlaces(11,108,async(_lat,_lon,radius)=>{
    radii.push(radius);
    return {data:[{type:'node',id:1,lat:11.1,lon:108,tags:{name:'Far fixture',amenity:'restaurant'}}],checkedAt:new Date().toISOString(),expires:Date.now()+10000};
  });
  assert.deepEqual(radii,[5000,10000,15000,20000]);assert.equal(found.length,0);
});
