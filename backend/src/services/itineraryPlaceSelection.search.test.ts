import test from 'node:test';
import assert from 'node:assert/strict';
import { originCategorySearch, originFeatureMatchesQuery } from './itineraryPlaceSelection.js';

test('ga Thanh Hoa shorthand is treated as railway search and area is matched from address',()=>{
 const query='ga thanh hóa';
 const category=originCategorySearch(query);
 assert.deepEqual(category?.tags,['railway:station','railway:halt']);
 assert.deepEqual(category?.words,['thanh','hoa']);
 assert.equal(originFeatureMatchesQuery({countrycode:'vn',osm_key:'railway',osm_value:'station',name:'Ga Thanh Hóa',city:'Thanh Hóa'},query,category),true);
 assert.equal(originFeatureMatchesQuery({countrycode:'vn',osm_key:'railway',osm_value:'station',name:'Ga Hòa Hưng',city:'TP. Hồ Chí Minh'},query,category),false);
 assert.equal(originFeatureMatchesQuery({countrycode:'vn',osm_key:'place',osm_value:'city',name:'Biên Hòa',state:'Đồng Nai'},query,category),false);
 assert.equal(originFeatureMatchesQuery({countrycode:'vn',osm_key:'shop',osm_value:'butcher',name:'Cửa hàng thịt gà Thanh Thảo',city:'Hà Nội'},query,category),false);
});

test('ga tau Thanh Hoa and ga xe lua Thanh Hoa use railway tags',()=>{
 for(const query of ['ga tàu Thanh Hóa','ga xe lửa Thanh Hóa','nhà ga Thanh Hóa']){
  assert.deepEqual(originCategorySearch(query)?.tags,['railway:station','railway:halt']);
 }
});

test('bus station query remains category and area constrained',()=>{
 const query='bến xe Tây Ninh';
 const category=originCategorySearch(query);
 assert.deepEqual(category?.words,['tay','ninh']);
 assert.equal(originFeatureMatchesQuery({countrycode:'vn',osm_key:'amenity',osm_value:'bus_station',name:'Bến xe Tây Ninh',city:'Tây Ninh'},query,category),true);
 assert.equal(originFeatureMatchesQuery({countrycode:'vn',osm_key:'amenity',osm_value:'restaurant',name:'Bến xe Tây Ninh',city:'Tây Ninh'},query,category),false);
 assert.equal(originFeatureMatchesQuery({countrycode:'vn',osm_key:'amenity',osm_value:'bus_station',name:'Bến xe Miền Đông',city:'TP. Hồ Chí Minh'},query,category),false);
});
