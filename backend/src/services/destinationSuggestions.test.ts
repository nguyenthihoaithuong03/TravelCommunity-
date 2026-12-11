import {test} from 'node:test';
import assert from 'node:assert/strict';
import {rankDestinations} from './destinationSuggestions.js';
const point=(name:string,id:number,key='natural',lon=107.068,city='Quảng Ninh',type='N')=>({properties:{name,osm_id:id,osm_type:type,osm_key:key,osm_value:key==='natural'?'bay':'trunk',city,country:'Việt Nam',countrycode:'VN'},geometry:{coordinates:[lon,20.908]}});
test('destination relevance ranks bay above roads containing Hạ Long',()=>{
  const result=rankDestinations([point('Đường tránh thành phố Hạ Long',1,'highway'),point('Vịnh Hạ Long',2)],'ha long');
  assert.equal(result[0]?.name,'Vịnh Hạ Long');
  assert.deepEqual(result,rankDestinations([point('Đường tránh thành phố Hạ Long',1,'highway'),point('Vịnh Hạ Long',2)],'HẠ LONG'));
});
test('deduplicates node/way representations, preserves distinct same-name locations',()=>{
  const result=rankDestinations([point('Tam Đảo',1),point('Tam Đảo',2,'natural',107.06801,'Quảng Ninh','W'),point('Tam Đảo',3,'natural',105.6,'Vĩnh Phúc')],'tam dao');
  assert.equal(result.length,2);
  assert.notEqual(result[0]?.longitude,result[1]?.longitude);
});
test('excludes unrelated, missing coordinates and out-of-country results',()=>{
  const invalid=point('Hạ Long',5);invalid.geometry.coordinates=[NaN,20];
  const foreign=point('Hạ Long',6);foreign.properties.countrycode='CN';
  assert.deepEqual(rankDestinations([point('Hà Nội',4),invalid,foreign],'ha long'),[]);
});
