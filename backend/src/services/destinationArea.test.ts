import {test} from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import {administrativeDestinations} from './destinationArea.js';
test('specific places do not receive guessed administrative boundaries',async()=>{
  assert.equal(await administrativeDestinations('osm-node-123'),null);
});
test('administrative queries use verified GeoJSON, never a center radius or bounding rectangle',async(t)=>{
  const geometry={type:'Polygon',coordinates:[[[105,20],[106,20],[106,21],[105,20]]]};
  t.mock.method(globalThis,'fetch',async()=>new Response(JSON.stringify([{osm_type:'relation',osm_id:999999,type:'administrative',class:'boundary',geojson:geometry}])));
  const queries:unknown[]=[];
  t.mock.method(mongoose.connection,'collection',()=>({find:(query:unknown)=>{queries.push(query);return {limit:()=>({maxTimeMS:()=>({toArray:async()=>[]})})};}}) as never);
  assert.deepEqual(await administrativeDestinations('osm-relation-999999'),[]);
  assert.equal(queries.length,3);
  for(const query of queries){assert.deepEqual((query as {location:unknown}).location,{$geoWithin:{$geometry:geometry}});}
});
