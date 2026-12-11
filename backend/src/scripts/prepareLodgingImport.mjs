// Read-only MongoDB dry-run. Deliberately no apply operation.
import mongoose from 'mongoose';
import dotenv from 'dotenv';
import {readFile,writeFile,mkdir,stat} from 'node:fs/promises';
import path from 'node:path';
dotenv.config({quiet:true});
if(process.argv.includes('--apply')) throw new Error('Apply is not authorized; review the dry-run first.');
const center={lat:11.3828837,lon:106.1722873};
const distance=(a,b)=>{const r=Math.PI/180,h=Math.sin((b.lat-a.lat)*r/2)**2+Math.cos(a.lat*r)*Math.cos(b.lat*r)*Math.sin((b.lon-a.lon)*r/2)**2;return 12742000*Math.asin(Math.sqrt(Math.min(1,h)));};
const normalize=s=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/đ/g,'d').trim();
const source=path.resolve('data/osm/vietnam-latest.osm.pbf');
const candidates=JSON.parse(await readFile('data/osm/lodging-nui-ba-den.json','utf8'));
const checkedAt=(await stat(source)).mtime.toISOString();
const types=new Set(['hotel','motel','hostel','guest_house','homestay','chalet','apartment','resort']);
try {
 await mongoose.connect(process.env.MONGODB_URI,{serverSelectionTimeoutMS:8000});
 const collection=mongoose.connection.collection('osmplaces');
 const existing=await collection.find({$or:[{_id:{$in:candidates.map(p=>p.id)}},{location:{$geoWithin:{$centerSphere:[[center.lon,center.lat],20100/6371000]}}}]}).toArray();
 const directory=path.resolve('data/backups/lodging-'+new Date().toISOString().replace(/[:.]/g,'-'));await mkdir(directory,{recursive:true});
 await writeFile(path.join(directory,'before.json'),JSON.stringify({database:mongoose.connection.name,createdAt:new Date().toISOString(),records:existing},null,2));
 const inserts=[],skipped=[];
 for(const p of candidates){
  const point={lat:p.latitude,lon:p.longitude};
  const reason=!/^osm-node-\d+$/.test(p.id)||p.approximateCoordinates?'coordinates_require_review':!p.name?.trim()||p.name!==(p.osmTags?.name||p.osmTags?.['name:vi'])||!types.has(p.osmTags?.tourism)?'invalid_source_tags':!Number.isFinite(point.lat)||!Number.isFinite(point.lon)||Math.abs(point.lat)>90||Math.abs(point.lon)>180||distance(center,point)>20000?'outside_or_invalid_coordinates':null;
  if(reason){skipped.push({id:p.id,reason});continue;}
  const duplicate=[...existing,...inserts].find(q=>q._id===p.id || (q.kind==='lodging'&&normalize(q.name)===normalize(p.name)&&distance(point,{lat:q.location.coordinates[1],lon:q.location.coordinates[0]})<=100));
  if(duplicate){skipped.push({id:p.id,reason:'duplicate',existingId:duplicate._id});continue;}
  inserts.push({_id:p.id,name:p.name.trim(),normalizedName:normalize(p.name),kind:'lodging',address:p.address||'',province:p.osmTags['addr:province']||'',location:{type:'Point',coordinates:[point.lon,point.lat]},osmTags:p.osmTags,source:'OpenStreetMap',sourceUrl:'https://www.openstreetmap.org/node/'+p.id.split('-')[2],checkedAt,updatedAt:new Date().toISOString()});
 }
 const plan={database:mongoose.connection.name,source,sourceFileModifiedAt:checkedAt,center,radius:20000,candidates:candidates.length,inserts,skipped};
 await writeFile(path.join(directory,'dry-run.json'),JSON.stringify(plan,null,2));
 console.log(JSON.stringify({directory,database:mongoose.connection.name,candidates:candidates.length,wouldInsert:inserts.length,skipped,beforeLodging:existing.filter(p=>p.kind==='lodging'&&distance(center,{lat:p.location.coordinates[1],lon:p.location.coordinates[0]})<=20000).length,applied:0}));
}finally{await mongoose.disconnect();}
