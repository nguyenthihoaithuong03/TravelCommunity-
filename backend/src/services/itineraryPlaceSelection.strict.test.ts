import test from 'node:test';
import assert from 'node:assert/strict';
import { originCategorySearch, originFeatureMatchesQuery } from './itineraryPlaceSelection.js';

test('ga Thanh Hoa shorthand is parsed as railway search with Thanh Hoa area',()=>{
 const q='ga thanh hóa';
 const c=originCategorySearch(q);
 assert.deepEqual(c?.tags,['railway:station','railway:halt']);
 assert.deepEqual(c?.words,['thanh','hoa']);
 assert.equal(originFeatureMatchesQuery({countrycode:'vn',osm_key:'railway',osm_value:'station',name:'Ga Thanh Hóa',city:'Thanh Hóa'},q,c),true);
 assert.equal(originFeatureMatchesQuery({countrycode:'vn',osm_key:'railway',osm_value:'station',name:'Ga Hòa Hưng',city:'TP. Hồ Chí Minh'},q,c),false);
 assert.equal(originFeatureMatchesQuery({countrycode:'vn',osm_key:'shop',osm_value:'butcher',name:'Cửa hàng thịt gà Thanh Thảo',city:'Hà Nội'},q,c),false);
 assert.equal(originFeatureMatchesQuery({countrycode:'vn',osm_key:'place',osm_value:'city',name:'Thanh Hóa',state:'Thanh Hóa'},q,c),false);
});

test('phrases with Vietnamese connectors extract only the requested area',()=>{
 const q='nhà ga ở thanh hóa';
 const c=originCategorySearch(q);
 assert.deepEqual(c?.words,['thanh','hoa']);
 assert.deepEqual(originCategorySearch('bến xe tại Tây Ninh')?.words,['tay','ninh']);
});

test('railway shorthand variants all resolve to railway tags',()=>{
 for(const q of ['ga Thanh Hóa','ga tàu Thanh Hóa','ga xe lửa Thanh Hóa','nhà ga Thanh Hóa']){
  assert.deepEqual(originCategorySearch(q)?.tags,['railway:station','railway:halt']);
 }
});

test('bus query rejects other categories and other provinces',()=>{
 const q='bến xe Tây Ninh',c=originCategorySearch(q);
 assert.equal(originFeatureMatchesQuery({countrycode:'vn',osm_key:'amenity',osm_value:'bus_station',name:'Bến xe Tây Ninh',city:'Tây Ninh'},q,c),true);
 assert.equal(originFeatureMatchesQuery({countrycode:'vn',osm_key:'amenity',osm_value:'restaurant',name:'Bến xe Tây Ninh',city:'Tây Ninh'},q,c),false);
 assert.equal(originFeatureMatchesQuery({countrycode:'vn',osm_key:'amenity',osm_value:'bus_station',name:'Bến xe Miền Đông',city:'TP. Hồ Chí Minh'},q,c),false);
});
