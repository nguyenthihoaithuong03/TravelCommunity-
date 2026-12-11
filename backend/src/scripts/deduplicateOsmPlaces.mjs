import dotenv from 'dotenv';
import mongoose from 'mongoose';
import { mkdir, writeFile, readFile } from 'node:fs/promises';
import { gzipSync, gunzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
dotenv.config({ path: fileURLToPath(new URL('../../.env', import.meta.url)), quiet: true });
const normalize = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\u0111/g, 'd').trim();
const realAddress = s => typeof s === 'string' && s.trim() && !/^[\d\s.,+\-:;()\u00b0]+$/.test(s);
const distance = (a,b) => { const r=Math.PI/180,h=Math.sin((b[1]-a[1])*r/2)**2+Math.cos(a[1]*r)*Math.cos(b[1]*r)*Math.sin((b[0]-a[0])*r/2)**2;return 12742017.6*Math.asin(Math.sqrt(Math.min(1,h))); };
const score = r => (realAddress(r.address)?100+r.address.length:0)+(r.province?100:0)+Object.keys(r.osmTags||{}).length;
function stats(rows) {
  const groups=new Map(); let pairs=0;
  for(const r of rows) { if(typeof r.name!=='string'||!r.kind||!Array.isArray(r.location?.coordinates))continue;const key=JSON.stringify([normalize(r.name),r.kind]);const g=groups.get(key)||[];g.push(r);groups.set(key,g); }
  for(const g of groups.values())for(let i=0;i<g.length;i++)for(let j=i+1;j<g.length;j++)if(distance(g[i].location.coordinates,g[j].location.coordinates)<=100)pairs++;
  return {total:rows.length,candidatePairsWithin100m:pairs,missingAddress:rows.filter(r=>!realAddress(r.address)).length,missingProvince:rows.filter(r=>!realAddress(r.province)).length};
}
function references(value, ids, result=new Set()) {
  if(typeof value==='string') { for(const id of value.match(/osm-(?:node|way|relation)-\d+/g)||[])if(ids.has(id))result.add(id); }
  else if(Array.isArray(value))value.forEach(v=>references(v,ids,result));
  else if(value&&typeof value==='object')Object.values(value).forEach(v=>references(v,ids,result));
  return result;
}
await mongoose.connect(process.env.MONGODB_URI,{serverSelectionTimeoutMS:10000});
try {
  const db=mongoose.connection.db, places=db.collection('osmplaces');
  const rows=await places.find({}).toArray(), groups=new Map();
  for(const r of rows) {
    const c=r.location?.coordinates;
    if(typeof r.name!=='string'||!normalize(r.name)||!r.kind||!Array.isArray(c)||c.length!==2||!c.every(Number.isFinite))continue;
    const key=JSON.stringify([normalize(r.name),r.kind,c]);const g=groups.get(key)||[];g.push(r);groups.set(key,g);
  }
  const exact=[...groups.values()].filter(g=>g.length>1), ids=new Set(exact.flatMap(g=>g.map(r=>r._id)));
  const referenced=new Set(), referenceBackup={};
  // Includes current plans, revision snapshots, saved requests and cached place evidence.
  for(const name of ['trips','aiitineraries','tripactivities','itinerarysaves','placesearchcaches']) {
    referenceBackup[name]=[];
    for await(const doc of db.collection(name).find({})) {
      const hits=references(doc,ids);if(hits.size){referenceBackup[name].push(doc);hits.forEach(id=>referenced.add(id));}
    }
  }
  const plan=[], skipped=[];
  for(const g of exact) {
    g.sort((a,b)=>score(b)-score(a)||a._id.localeCompare(b._id));const keep=g[0];
    const known=g.filter(r=>realAddress(r.address)).map(r=>normalize(r.address));
    const conflict=known.some(a=>known.some(b=>!a.includes(b)&&!b.includes(a)));
    if(conflict||g.some(r=>referenced.has(r._id))){skipped.push({ids:g.map(r=>r._id),reason:conflict?'conflicting addresses':'referenced by Trip/AI/cache'});continue;}
    for(const drop of g.slice(1))plan.push({keep:keep._id,drop:drop._id,reason:'identical normalized name, kind and exact coordinates; compatible address; no references'});
  }
  const before=stats(rows), folder=fileURLToPath(new URL(`../../backups/osm-cleanup-${Date.now()}/`,import.meta.url));
  await mkdir(folder,{recursive:true});
  const snapshot={database:db.databaseName,createdAt:new Date(),osmplaces:rows,references:referenceBackup,
    aliases:await db.collection('osmplacealiases').find({}).toArray(),catalogState:await db.collection('placecatalogstate').find({}).toArray()};
  const json=mongoose.mongo.BSON.EJSON.stringify(snapshot);
  await writeFile(folder+'snapshot.ejson.gz',gzipSync(json),{flag:'wx'});
  if(gunzipSync(await readFile(folder+'snapshot.ejson.gz')).toString()!==json)throw new Error('Backup verification failed');
  await writeFile(folder+'dry-run.json',JSON.stringify({before,plan,skipped},null,2),{flag:'wx'});
  console.log('DRY_RUN',JSON.stringify({database:db.databaseName,before,exactGroups:exact.length,deleteCandidates:plan.length,skipped,backup:folder}));
  if(process.argv.includes('--apply')&&plan.length) {
    const session=await mongoose.startSession();
    try {await session.withTransaction(async()=>{
      // Recheck references and original records inside the transaction. Never rewrite itinerary IDs.
      const drops=new Set(plan.map(p=>p.drop));
      for(const name of ['trips','aiitineraries','tripactivities','itinerarysaves','placesearchcaches'])
        for await(const doc of db.collection(name).find({},{session}))if(references(doc,drops).size)throw new Error('New reference detected; aborting cleanup');
      for(const item of plan) {
        const original=rows.find(r=>r._id===item.drop), current=await places.findOne({_id:item.drop},{session});
        if(mongoose.mongo.BSON.EJSON.stringify(original)!==mongoose.mongo.BSON.EJSON.stringify(current))throw new Error('Place changed after backup');
        await db.collection('osmplacealiases').updateOne({_id:item.drop},{$set:{canonicalId:item.keep,reason:item.reason,verifiedAt:new Date()}},{upsert:true,session});
        if((await places.deleteOne({_id:item.drop},{session})).deletedCount!==1)throw new Error('Deletion mismatch');
      }
      await db.collection('placecatalogstate').updateOne({_id:'osmplaces'},{$inc:{revision:1}},{upsert:true,session});
    });}finally{await session.endSession();}
  }
  console.log('AFTER',JSON.stringify(stats(await places.find({}).toArray())));
} finally {await mongoose.disconnect();}
