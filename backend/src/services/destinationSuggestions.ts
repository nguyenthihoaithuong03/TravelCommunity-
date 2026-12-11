import {normalizeOriginQuery,searchPhoton} from './placeSearchService.js';
import {sameOriginPlace,type RoutePlace} from './itineraryPlaceSelection.js';

type Suggestion=RoutePlace & {kind:string;score:number};
const record=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
/** Destination ranking is intentionally independent from meeting-point/AI ranking. */
export function rankDestinations(features:unknown[],query:string):Suggestion[]{
  const q=normalizeOriginQuery(query),tokens=q.split(' ').filter(Boolean);
  if(!tokens.length)return [];
  const candidates:Suggestion[]=[];
  for(const feature of features){
    if(!record(feature)||!record(feature.properties)||!record(feature.geometry))continue;
    const p=feature.properties,c=feature.geometry.coordinates;
    const osmType=({N:'node',W:'way',R:'relation'} as Record<string,string>)[String(p.osm_type)];
    if(String(p.countrycode).toLowerCase()!=='vn'||!osmType||!/^\d+$/.test(String(p.osm_id))||!Array.isArray(c))continue;
    const [longitude,latitude]=c;
    if(typeof latitude!=='number'||typeof longitude!=='number'||!Number.isFinite(latitude)||!Number.isFinite(longitude)||Math.abs(latitude)>90||Math.abs(longitude)>180)continue;
    const name=typeof p.name==='string'?p.name.trim():'';
    if(!name||/^\d+[\s.,]*(?:km|m)?$/i.test(name)||/^(di choi|du lich|tham quan)$/.test(normalizeOriginQuery(name)))continue;
    const address=[p.housenumber,p.street,p.district,p.city,p.county,p.state,p.country].filter((v):v is string=>typeof v==='string'&&!!v.trim()).filter((v,i,a)=>a.indexOf(v)===i).join(', ');
    const n=normalizeOriginQuery(name),words=(n+' '+normalizeOriginQuery(address)).split(/[^a-z0-9]+/);
    if(!tokens.every(token=>words.some(word=>word.startsWith(token))))continue;
    const tourism=['tourism','historic','natural'].includes(String(p.osm_key))||['park','garden','nature_reserve'].includes(String(p.osm_value));
    const road=p.osm_key==='highway';
    const settlement=['city','town','village','municipality'].includes(String(p.osm_value));
    const exactSpelling=name.normalize('NFC').toLocaleLowerCase('vi')===query.normalize('NFC').toLocaleLowerCase('vi').trim();
    const score=(n===q?200:n.startsWith(q)?140:n.includes(q)?100:30)+(settlement?60:tourism?50:0)+(exactSpelling?20:0)-(road?40:0);
    candidates.push({id:`osm-${osmType}-${p.osm_id}`,name,address,latitude,longitude,kind:String(p.osm_value||''),score});
  }
  const unique:Suggestion[]=[];
  for(const p of candidates.sort((a,b)=>b.score-a.score||(b.address?.length||0)-(a.address?.length||0))){
    if(!unique.some(other=>sameOriginPlace(other,p)))unique.push(p);
  }
  return unique;
}
export async function suggestDestinations(query:string){
  const result=await searchPhoton(query);
  return rankDestinations(result.data,query).slice(0,12);
}
