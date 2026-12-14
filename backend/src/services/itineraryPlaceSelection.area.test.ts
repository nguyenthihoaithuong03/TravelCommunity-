import test from 'node:test';
import assert from 'node:assert/strict';
import { originCategorySearch, originFeatureMatchesQuery } from './itineraryPlaceSelection.js';

test('railway search requires exact contiguous province phrase in one admin field',()=>{
 const q='Nhà ga Thanh Hóa';
 const category=originCategorySearch(q);
 assert.deepEqual(category?.words,['thanh','hoa']);
 assert.equal(originFeatureMatchesQuery({
  countrycode:'vn',osm_key:'railway',osm_value:'station',
  name:'Thanh Hóa',city:'Hạc Thành',state:'Thanh Hóa'
 },q,category),true);
 assert.equal(originFeatureMatchesQuery({
  countrycode:'vn',osm_key:'railway',osm_value:'station',
  name:'Trung Hoà',city:'Trung Hòa',county:'Xã Hưng Thịnh',
  state:'Thành phố Đồng Nai'
 },q,category),false);
 assert.equal(originFeatureMatchesQuery({
  countrycode:'vn',osm_key:'railway',osm_value:'station',
  name:'Ga Hòa Hưng',city:'TP. Hồ Chí Minh',state:'Thành phố Hồ Chí Minh'
 },q,category),false);
});

test('railway category rejects a generic place or a non-railway business',()=>{
 const q='Nhà ga ở Thanh Hóa';
 const category=originCategorySearch(q);
 assert.equal(originFeatureMatchesQuery({
  countrycode:'vn',osm_key:'place',osm_value:'city',name:'Thanh Hóa',state:'Thanh Hóa'
 },q,category),false);
 assert.equal(originFeatureMatchesQuery({
  countrycode:'vn',osm_key:'shop',osm_value:'butcher',name:'Cửa hàng thịt gà Thanh Thảo',state:'Thanh Hóa'
 },q,category),false);
});
