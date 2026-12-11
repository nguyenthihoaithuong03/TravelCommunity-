// Dry-run: node src/scripts/enrichVietnamBoundaryAddresses.mjs
// Apply reviewed plan: node src/scripts/enrichVietnamBoundaryAddresses.mjs --apply <backup-folder>
import dotenv from 'dotenv';
import mongoose from 'mongoose';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { gzipSync, gunzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
dotenv.config({ path: fileURLToPath(new URL('../../.env', import.meta.url)), quiet: true });
const revision='8b78ba5118715e1fa81769286724db79346abf52';
const publisher='https://sapnhap.bando.com.vn/';
const mirror=`https://raw.githubusercontent.com/thanglequoc/vietnamese-provinces-database/${revision}/mongodb/gis/`;
const root=fileURLToPath(new URL('../../',import.meta.url)), cache=path.join(root,'data/admin-boundaries');
const normalize=s=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/\u0111/g,'d').trim();
const provinceKey=s=>normalize(s).replace(/^(tinh|thanh pho|tp\.?)\s+/,'');
const real=s=>typeof s==='string'&&!!s.trim()&&!/^[\d\s.,+\-:;()\u00b0]+$/.test(s);
const encode=value=>gzipSync(mongoose.mongo.BSON.EJSON.stringify(value));
const decode=bytes=>mongoose.mongo.BSON.EJSON.parse(gunzipSync(bytes).toString());
const counts=rows=>({total:rows.length,missingAddress:rows.filter(p=>!real(p.address)).length,missingProvince:rows.filter(p=>!real(p.province)).length});
const sources=[];
async function dataset(local,remote) {
  await mkdir(cache,{recursive:true});let bytes;
  try {bytes=gunzipSync(await readFile(path.join(cache,local)));}
  catch(e){if(e.code!=='ENOENT')throw e;const response=await fetch(mirror+remote,{signal:AbortSignal.timeout(60000)});if(!response.ok)throw new Error(`Boundary download HTTP ${response.status}`);bytes=Buffer.from(await response.arrayBuffer());await writeFile(path.join(cache,local),gzipSync(bytes),{flag:'wx'});}
  sources.push({url:mirror+remote,sha256:createHash('sha256').update(bytes).digest('hex')});
  return JSON.parse(bytes.toString());
}
// Bounding rectangles are ONLY a fast rejection test; every accepted point passes full polygon rings/holes.
function prepare(feature) {
  const g=feature.GIS?.Geometry;
  if(!['Polygon','MultiPolygon'].includes(g?.type)||!feature.Code||!feature.FullName)throw new Error('Invalid boundary record');
  const polys=(g.type==='Polygon'?[g.coordinates]:g.coordinates).map(rings=>{
    const box=[Infinity,Infinity,-Infinity,-Infinity];
    for(const ring of rings){if(ring.length<4||JSON.stringify(ring[0])!==JSON.stringify(ring.at(-1)))throw new Error('Unclosed boundary');for(const p of ring){if(p.length!==2||!p.every(Number.isFinite)||Math.abs(p[0])>180||Math.abs(p[1])>90)throw new Error('Invalid WGS84 boundary');box[0]=Math.min(box[0],p[0]);box[1]=Math.min(box[1],p[1]);box[2]=Math.max(box[2],p[0]);box[3]=Math.max(box[3],p[1]);}}
    return {rings,box};
  });
  return {code:feature.Code,name:feature.FullName,parent:feature.ProvinceCode,polys};
}
function ringContains(p,ring) {
  let inside=false;const [x,y]=p;
  for(let i=0,j=ring.length-1;i<ring.length;j=i++){
    const [ax,ay]=ring[j],[bx,by]=ring[i], cross=(x-ax)*(by-ay)-(y-ay)*(bx-ax);
    if(Math.abs(cross)<=1e-12&&x>=Math.min(ax,bx)-1e-10&&x<=Math.max(ax,bx)+1e-10&&y>=Math.min(ay,by)-1e-10&&y<=Math.max(ay,by)+1e-10)return 2;
    if((ay>y)!==(by>y)&&x<(bx-ax)*(y-ay)/(by-ay)+ax)inside=!inside;
  }
  return inside?1:0;
}
function contains(p,shape) {
  let found=false;
  for(const {box,rings} of shape.polys){if(p[0]<box[0]||p[1]<box[1]||p[0]>box[2]||p[1]>box[3])continue;const outer=ringContains(p,rings[0]);if(outer===2)return 2;if(!outer)continue;let hole=false;for(const r of rings.slice(1)){const h=ringContains(p,r);if(h===2)return 2;if(h)hole=true;}if(!hole)found=true;}
  return found?1:0;
}
await mongoose.connect(process.env.MONGODB_URI,{serverSelectionTimeoutMS:10000});
try {
  const db=mongoose.connection.db,places=db.collection('osmplaces'),trips=db.collection('trips');
  const applyIndex=process.argv.indexOf('--apply');
  if(applyIndex>=0){
    const folder=path.resolve(process.argv[applyIndex+1]||'');
    if(!folder.startsWith(path.join(root,'backups')+path.sep))throw new Error('Plan must be inside backend/backups');
    const plan=decode(await readFile(path.join(folder,'plan.ejson.gz')));
    const backup=decode(await readFile(path.join(folder,'snapshot.ejson.gz')));
    if(plan.database!==db.databaseName||backup.database!==db.databaseName||plan.revision!==revision)throw new Error('Wrong DB/source revision');
    const originals=new Map(backup.osmplaces.map(p=>[p._id,p]));let changed=0,tripChanges=0,skipped=0;
    const tripIds=new Set(backup.trips.map(t=>t.destinationPlace?.id));
    for(let start=0;start<plan.updates.length;start+=200){
      const session=await mongoose.startSession();let batchChanged=0,batchTrips=0,batchSkipped=0;
      try{await session.withTransaction(async()=>{
        batchChanged=0;batchTrips=0;batchSkipped=0;
        const chunk=plan.updates.slice(start,start+200),placeWrites=[],tripWrites=[];
        const currentRows=new Map((await places.find({_id:{$in:chunk.map(p=>p.id)}},{session}).toArray()).map(p=>[p._id,p]));
        for(const item of chunk){
          const old=originals.get(item.id),current=currentRows.get(item.id);
          if(!old||!current||JSON.stringify(current.location)!==JSON.stringify(old.location)||current.name!==old.name||current.address!==old.address||current.province!==old.province){batchSkipped++;continue;}
          placeWrites.push({updateOne:{filter:{_id:item.id},update:{$set:{address:item.address,province:item.province,addressEvidence:{source:publisher,mirrorRevision:revision,provinceCode:item.provinceCode,wardCode:item.wardCode,checkedAt:new Date(),method:'point-in-polygon'}}}}});
          if(tripIds.has(item.id))tripWrites.push({updateMany:{filter:{'destinationPlace.id':item.id,'destinationPlace.latitude':old.location.coordinates[1],'destinationPlace.longitude':old.location.coordinates[0]},update:{$set:{'destinationPlace.address':item.address,'destinationPlace.province':item.province}}}});
        }
        if(placeWrites.length)batchChanged=(await places.bulkWrite(placeWrites,{session})).modifiedCount;
        if(tripWrites.length)batchTrips=(await trips.bulkWrite(tripWrites,{session})).modifiedCount;
        await db.collection('placecatalogstate').updateOne({_id:'osmplaces'},{$inc:{revision:1}},{upsert:true,session});
      });}finally{await session.endSession();}
      changed+=batchChanged;tripChanges+=batchTrips;skipped+=batchSkipped;
      console.log('APPLY_PROGRESS',JSON.stringify({processed:Math.min(start+200,plan.updates.length),changed,tripChanges,skipped}));
    }
    const after=counts(await places.find({}).project({address:1,province:1}).toArray());
    await writeFile(path.join(folder,'result.json'),JSON.stringify({changed,tripChanges,skipped,after},null,2));console.log('AFTER',JSON.stringify({changed,tripChanges,skipped,...after}));
  }else{
    const rows=await places.find({}).toArray();const folder=path.join(root,'backups',`boundary-address-${Date.now()}`);await mkdir(folder,{recursive:true});
    const snapshot={database:db.databaseName,osmplaces:rows,trips:await trips.find({'destinationPlace.id':{$exists:true}}).project({destinationPlace:1}).toArray()};
    const bytes=encode(snapshot);await writeFile(path.join(folder,'snapshot.ejson.gz'),bytes,{flag:'wx'});if(!(await readFile(path.join(folder,'snapshot.ejson.gz'))).equals(bytes))throw new Error('Backup verification failed');
    const provinces=(await dataset('provinces.json.gz','mongo_data_vn_province_gis.json')).map(prepare),wards=[];
    for(let part=1;part<=8;part++){const n=String(part).padStart(2,'0');wards.push(...(await dataset(`wards-${n}.json.gz`,`mongo_data_vn_ward_gis_part_${n}.json`)).map(prepare));console.log('BOUNDARIES',part,wards.length);}
    if(provinces.length!==34||wards.length!==3321||new Set(wards.map(w=>w.code)).size!==3321)throw new Error('Unexpected boundary coverage');
    const byProvince=new Map(provinces.map(p=>[p.code,wards.filter(w=>w.parent===p.code)]));
    let unmatched=0,ambiguous=0,conflicts=0;const updates=[];
    for(const row of rows){const point=row.location?.coordinates;if(!Array.isArray(point)||point.length!==2||!point.every(Number.isFinite)){unmatched++;continue;}
      const hits=provinces.map(p=>({p,hit:contains(point,p)})).filter(x=>x.hit);
      if(!hits.length){unmatched++;continue;}if(hits.length!==1||hits[0].hit===2){ambiguous++;continue;}const province=hits[0].p;
      if(real(row.province)&&provinceKey(row.province)!==provinceKey(province.name)){conflicts++;continue;}
      const wh=(byProvince.get(province.code)||[]).map(w=>({w,hit:contains(point,w)})).filter(x=>x.hit);
      const ward=wh.length===1&&wh[0].hit===1?wh[0].w:null;
      if(wh.length>1||wh.some(x=>x.hit===2))ambiguous++;
      const parts=real(row.address)?row.address.split(',').map(s=>s.trim()).filter(Boolean):[];
      for(const label of [ward?.name,province.name])if(label&&!normalize(parts.join(', ')).includes(normalize(label)))parts.push(label);
      const address=parts.join(', ');
      if(address!==row.address||province.name!==row.province)updates.push({id:row._id,address,province:province.name,provinceCode:province.code,wardCode:ward?.code??null});
    }
    const plan={database:db.databaseName,revision,publisher,sources,before:counts(rows),unmatched,ambiguous,conflicts,updates};
    await writeFile(path.join(folder,'plan.ejson.gz'),encode(plan),{flag:'wx'});
    console.log('DRY_RUN',JSON.stringify({folder,database:db.databaseName,before:plan.before,updates:updates.length,unmatched,ambiguous,conflicts}));
  }
}finally{await mongoose.disconnect();}
