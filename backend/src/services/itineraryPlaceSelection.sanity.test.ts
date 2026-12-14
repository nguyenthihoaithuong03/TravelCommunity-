import test from 'node:test';
import assert from 'node:assert/strict';
import { originCategorySearch, originFeatureMatchesQuery } from './itineraryPlaceSelection.js';

test('railway search rejects a theatre even if provider returns a railway tag',()=>{
 const query='Nhà ga Hồ Chí Minh';
 const category=originCategorySearch(query);
 assert.equal(originFeatureMatchesQuery({
  countrycode:'vn',osm_key:'railway',osm_value:'station',
  name:'Nhà Hát Thành Phố',city:'Sài Gòn',state:'Thành phố Hồ Chí Minh'
 },query,category),false);
});

test('railway search keeps a correctly tagged station in requested city',()=>{
 const query='Nhà ga Hồ Chí Minh';
 const category=originCategorySearch(query);
 assert.equal(originFeatureMatchesQuery({
  countrycode:'vn',osm_key:'railway',osm_value:'station',
  name:'Ga Sài Gòn',city:'Sài Gòn',state:'Thành phố Hồ Chí Minh'
 },query,category),true);
});

test('railway search rejects unrelated province even when name contains matching token',()=>{
 const query='Nhà ga Thanh Hóa';
 const category=originCategorySearch(query);
 assert.equal(originFeatureMatchesQuery({
  countrycode:'vn',osm_key:'railway',osm_value:'station',
  name:'Trung Hòa',city:'Trung Hòa',state:'Thành phố Đồng Nai'
 },query,category),false);
});
