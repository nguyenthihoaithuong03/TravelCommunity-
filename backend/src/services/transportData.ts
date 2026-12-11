import {createHash} from 'node:crypto';
import {readCoachSelection,type CoachLeg} from '../../../shared/groupItinerary.mjs';
import PlaceSearchCache from '../models/PlaceSearchCache.js';
import {readPlaceCache,writePlaceCache} from './placePersistentCache.js';
export interface PublishedCoach {leg:CoachLeg;pickup:[number,number];dropoff:[number,number];checkedAt:string;expiresAt:string;licenseUrl:string;status:'published_schedule'|'date_confirmed'}
const key='transport:published:v1';
export function validateTransportData(raw:unknown):PublishedCoach[]{
 if(!Array.isArray(raw)||raw.length>5000)throw new Error('Expected at most 5000 source records');
 const result=new Map<string,PublishedCoach>();
 for(const item of raw){
  if(!item||typeof item!=='object')throw new Error('Invalid transport record');
  const v=item as PublishedCoach;
  const leg=readCoachSelection({outbound:v.leg,inbound:v.leg})!.outbound;
  for(const url of [leg.sourceUrl,v.licenseUrl]){const u=new URL(url);if(u.protocol!=='https:'||u.username||u.password)throw new Error('Public HTTPS source/license required');}
  for(const p of [v.pickup,v.dropoff])if(!Array.isArray(p)||p.length!==2||!p.every(Number.isFinite)||Math.abs(p[0])>90||Math.abs(p[1])>180)throw new Error('Invalid stop coordinates');
  const checked=Date.parse(v.checkedAt),expires=Date.parse(v.expiresAt);
  if(!Number.isFinite(checked)||!Number.isFinite(expires)||checked>Date.now()+60000||expires<=Date.now()||expires<=checked||expires-checked>7*86400000)throw new Error('Source must have a current validity window of at most 7 days');
  if(!['published_schedule','date_confirmed'].includes(v.status))throw new Error('Verification status required');
  const id=createHash('sha256').update(JSON.stringify([leg.operator,leg.departureAt,leg.arrivalAt,v.pickup,v.dropoff])).digest('hex');
  result.set(id,{leg,pickup:v.pickup,dropoff:v.dropoff,checkedAt:v.checkedAt,expiresAt:v.expiresAt,licenseUrl:v.licenseUrl,status:v.status});
 }
 return [...result.values()];
}
export async function importTransportData(raw:unknown){
 const incoming=validateTransportData(raw),old=await readPlaceCache(key);
 const existing=(old?.data??[]).filter((v:any)=>Date.parse(v.expiresAt)>Date.now());
 const data=validateTransportData([...existing,...incoming]);
 await writePlaceCache(key,{data,checkedAt:new Date().toISOString(),expires:Math.max(0,...data.map(v=>Date.parse(v.expiresAt)))});
 const stored=await readPlaceCache(key);if(!stored||JSON.stringify(stored.data)!==JSON.stringify(data))throw new Error('Transport data was not persisted or changed concurrently; verify before retrying');
 return {imported:incoming.length,total:data.length};
}

export async function searchImportedTransport(input:import('../../../shared/groupItinerary.mjs').GroupInput){
 if(PlaceSearchCache.db.readyState!==1)return {status:'provider_error',outbound:[],inbound:[]};
 // Timetable storage errors must not look like an empty route.
 const cached=await PlaceSearchCache.findById(createHash('sha256').update(key).digest('hex')).lean().maxTimeMS(2000);
 if(!cached)return {status:'not_configured',outbound:[],inbound:[]};
 return matchImportedTransport(input,cached.data);
}
export function matchImportedTransport(input:import('../../../shared/groupItinerary.mjs').GroupInput, data:unknown[]) {
 const rows=validateTransportData(data.filter((v:any)=>Date.parse(v?.expiresAt)>Date.now()));
 if(!rows.length)return {status:'expired',outbound:[],inbound:[]};
 if(!input.originPlace||!input.destinationPlace)return {status:'invalid_route',outbound:[],inbound:[]};
 const distance=(a:[number,number],b:[number,number])=>{
  const rad=Math.PI/180,h=Math.sin((a[0]-b[0])*rad/2)**2+Math.cos(a[0]*rad)*Math.cos(b[0]*rad)*Math.sin((a[1]-b[1])*rad/2)**2;
  return 6371*2*Math.asin(Math.min(1,Math.sqrt(h)));
 };
 const origin:[number,number]=[input.originPlace.latitude,input.originPlace.longitude],destination:[number,number]=[input.destinationPlace.latitude,input.destinationPlace.longitude];
 const candidates=(from:[number,number],to:[number,number])=>rows.filter(v=>distance(from,v.pickup)<=5&&distance(to,v.dropoff)<=5)
   .map(v=>({...v,pickupDistanceKm:distance(from,v.pickup),dropoffDistanceKm:distance(to,v.dropoff),accessStatus:'unknown' as const}))
   .sort((a,b)=>a.pickupDistanceKm-b.pickupDistanceKm||a.leg.departureAt.localeCompare(b.leg.departureAt));
 const outward=candidates(origin,destination),returning=candidates(destination,origin);
 // Overnight returns match arrival day, not departure day.
 const outbound=outward.filter(v=>v.leg.departureAt.slice(0,10)===input.start.slice(0,10)&&v.leg.departureAt>=input.start&&v.leg.arrivalAt<input.end);
 const inbound=returning.filter(v=>v.leg.arrivalAt.slice(0,10)===input.end.slice(0,10)&&v.leg.arrivalAt<=input.end&&v.leg.departureAt>input.start);
 const compatibleOut=outbound.filter(a=>inbound.some(b=>a.leg.arrivalAt<=b.leg.departureAt)).slice(0,10);
 const compatibleIn=inbound.filter(b=>compatibleOut.some(a=>a.leg.arrivalAt<=b.leg.departureAt)).slice(0,10);
 return {status:compatibleOut.length&&compatibleIn.length?'candidates_need_access_check':!outward.length||!returning.length?'no_matching_route':'no_trip_on_date',outbound:compatibleOut,inbound:compatibleIn};
}

// Excel can export UTF-8 CSV. Quoted commas/newlines are supported; no executable spreadsheet content.
export function parseTransportFile(text:string,csv=false):unknown {
 if(Buffer.byteLength(text,'utf8')>5*1024*1024)throw new Error('Transport file exceeds 5 MB');
 if(!csv)return JSON.parse(text.replace(/^\uFEFF/,''));
 const rows:string[][]=[];let row:string[]=[],cell='',quoted=false;
 const source=text.replace(/^\uFEFF/,'');
 for(let i=0;i<source.length;i++){
  const c=source[i]!;
  if(c==='"') {if(quoted&&source[i+1]==='"'){cell+='"';i++;}else if(quoted||cell==='')quoted=!quoted;else throw new Error('Invalid CSV quoting');}
  else if(c===','&&!quoted){row.push(cell);cell='';}
  else if((c==='\n'||c==='\r')&&!quoted){if(c==='\r'&&source[i+1]==='\n')i++;row.push(cell);if(row.some(v=>v.trim()))rows.push(row);row=[];cell='';}
  else cell+=c;
 }
 if(quoted)throw new Error('Unclosed CSV quote');
 row.push(cell);if(row.some(v=>v.trim()))rows.push(row);
 const headers=rows.shift()?.map(v=>v.trim())??[];
 const required=['operator','pickupName','pickupAddress','dropoffName','dropoffAddress','departureAt','arrivalAt','fareVnd','sourceUrl','pickupLat','pickupLon','dropoffLat','dropoffLon','checkedAt','expiresAt','licenseUrl','status'];
 if(new Set(headers).size!==headers.length||required.some(v=>!headers.includes(v)))throw new Error('CSV requires columns: '+required.join(','));
 return rows.map(values=>{
  if(values.length!==headers.length)throw new Error('CSV column count mismatch');
  const v=Object.fromEntries(headers.map((h,i)=>[h,values[i]!.trim()]));
  const number=(key:string)=>{if(!v[key])throw new Error('Missing coordinate '+key);return Number(v[key]);};
  return {leg:{operator:v.operator,pickupName:v.pickupName,pickupAddress:v.pickupAddress,dropoffName:v.dropoffName,dropoffAddress:v.dropoffAddress,departureAt:v.departureAt,arrivalAt:v.arrivalAt,fareVnd:v.fareVnd===''?null:Number(v.fareVnd),sourceUrl:v.sourceUrl},pickup:[number('pickupLat'),number('pickupLon')],dropoff:[number('dropoffLat'),number('dropoffLon')],checkedAt:v.checkedAt,expiresAt:v.expiresAt,licenseUrl:v.licenseUrl,status:v.status};
 });
}
