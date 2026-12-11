import mongoose from 'mongoose';
import { readPlaceCache, writePlaceCache } from './placePersistentCache.js';
import { placeProviderRequest } from './placeProviderRequest.js';
import {lookupPlaces} from './placeSearchService.js';

type Tags = Record<string, string>;
export type PhotoLocation = { name: string; lat: number; lon: number };
export type PlacePhoto = { imageUrl: string; sourceUrl: string; author: string; license: string; licenseUrl: string; identitySource: string; evidence: 'osm-file' | 'osm-wikidata' | 'exact-wikidata' };
const pending = new Map<string, Promise<PlacePhoto | null>>();
let queue = Promise.resolve();
const headers = { 'User-Agent': 'TravelCommunity/1.0 (destination photo lookup)', Accept: 'application/json' };
export class PhotoBusyError extends Error {}
export class PhotoIdentityError extends Error {}
async function request<T>(provider: string, base: string, params: Record<string,string>): Promise<T> {
  if (provider === 'NominatimLookup') {
    return (await lookupPlaces(new URLSearchParams(params))).data as T;
  }
  const url = new URL(base); url.search = new URLSearchParams(params).toString();
  return await placeProviderRequest(provider, url, {headers}, 6000, true) as T;
}
const clean = (value?: string) => (value || '').replace(/<[^>]*>/g, '').trim();
const normalize = (value: string) => value.normalize('NFC').toLocaleLowerCase('vi').trim().replace(/\s+/g, ' ');
const placeName = (value: string) => normalize(value).replace(/^(tỉnh|thành phố|province|city of)\s+/, '').replace(/\s*\([^)]*\)\s*$/, '').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/đ/g,'d');
const validId = (id: string) => /^osm-(node|way|relation)-\d{1,16}$/.test(id);
function validLocation(p?: PhotoLocation): p is PhotoLocation {
  return !!p && !!p.name.trim() && p.name.length <= 200 && Number.isFinite(p.lat) && Number.isFinite(p.lon) && Math.abs(p.lat)<=90 && Math.abs(p.lon)<=180;
}
function distanceMeters(a: PhotoLocation, b: {lat:number;lon:number}) {
  const r = Math.PI / 180, dlat = (b.lat-a.lat)*r, dlon = (b.lon-a.lon)*r;
  const h = Math.sin(dlat/2)**2 + Math.cos(a.lat*r)*Math.cos(b.lat*r)*Math.sin(dlon/2)**2;
  return 12742000*Math.asin(Math.sqrt(Math.min(1, Math.max(0,h))));
}
function fileTag(tags: Tags): string {
  for (const value of [tags.wikimedia_commons, tags.image]) {
    if (!value) continue;
    if (/^File:/i.test(value)) return value;
    try { const url = new URL(value); if (url.hostname === 'commons.wikimedia.org' && url.pathname.startsWith('/wiki/File:')) return decodeURIComponent(url.pathname.slice(6)); } catch { /* not a Commons file */ }
  }
  return '';
}
function matchesName(tags: Tags, name: string) {
  return [tags.name, tags['name:vi'], tags['name:en'], tags.official_name, tags.alt_name].filter((s):s is string=>typeof s==='string'&&!!s).flatMap(s=>s.split(';')).some(s=>placeName(s)===placeName(name));
}
type Claim = {rank?:string;mainsnak?:{datavalue?:{value?:unknown}}};
type Entity = {id?:string;labels?:Record<string,{value?:string}>;aliases?:Record<string,Array<{value?:string}>>;claims?:Record<string,Claim[]>;sitelinks?:Record<string,{title?:string}>};
const claimValues=(entity:Entity,property:string)=> (entity.claims?.[property] || []).filter(c=>c.rank!=='deprecated').sort((a,b)=>Number(b.rank==='preferred')-Number(a.rank==='preferred')).map(c=>c.mainsnak?.datavalue?.value);
async function getEntity(qid:string):Promise<Entity|undefined> {
  if (!/^Q\d+$/.test(qid)) return;
  const data=await request<{entities?:Record<string,Entity>}>('Wikidata','https://www.wikidata.org/w/api.php',{action:'wbgetentities',ids:qid,props:'labels|aliases|claims|sitelinks',languages:'vi|en',format:'json'});
  const entity=data.entities?.[qid]; return entity?.id===qid?entity:undefined;
}
function entityMatchesLocation(entity:Entity,place:PhotoLocation,maxMeters:number,bounds?:number[]) {
  const names=[...Object.values(entity.labels||{}),...Object.values(entity.aliases||{}).flat()].map(n=>n.value||'');
  if (!names.some(n=>placeName(n)===placeName(place.name))) return false;
  return claimValues(entity,'P625').some(value=>{
    if(!value || typeof value!=='object')return false;
    const c=value as {latitude?:number;longitude?:number;globe?:string};
    return typeof c.latitude==='number' && typeof c.longitude==='number' && Number.isFinite(c.latitude) && Number.isFinite(c.longitude) && (!c.globe || /\/Q2$/.test(c.globe)) && (distanceMeters(place,{lat:c.latitude,lon:c.longitude})<=maxMeters || (!!bounds && bounds.length===4 && c.latitude>=bounds[0]! && c.latitude<=bounds[1]! && c.longitude>=bounds[2]! && c.longitude<=bounds[3]!));
  });
}
type WikiPage={title?:string;pageprops?:{disambiguation?:string;wikibase_item?:string}};
async function articleEntity(language:string,title:string,exactName?:string) {
  const data=await request<{query?:{pages?:WikiPage[]}}>('Wikipedia',`https://${language}.wikipedia.org/w/api.php`,{action:'query',format:'json',formatversion:'2',prop:'pageprops',ppprop:'wikibase_item|disambiguation',titles:title,redirects:'1'});
  const pages=(data.query?.pages||[]).filter(p=>p.title && p.pageprops?.disambiguation===undefined && (!exactName || normalize(p.title)===normalize(exactName)) && /^Q\d+$/.test(p.pageprops?.wikibase_item||''));
  return pages.length===1?pages[0]!.pageprops!.wikibase_item!:'';
}
// Resolve spelling/diacritic variants and disambiguation pages without choosing
// a similarly named attraction in another city. Both name and location must match.
async function matchingEntity(location:PhotoLocation,bounds?:number[]):Promise<Entity|undefined> {
  const exact = await articleEntity('vi',location.name,location.name);
  if(exact){const entity=await getEntity(exact);if(entity&&entityMatchesLocation(entity,location,250,bounds))return entity;}
  const results=await request<{search?:Array<{id?:string}>}>('Wikidata','https://www.wikidata.org/w/api.php',{
    action:'wbsearchentities',search:location.name,language:'vi',uselang:'vi',type:'item',limit:'3',format:'json'
  });
  const matches:Entity[]=[];
  for(const candidate of results.search??[]){
    if(!candidate.id||candidate.id===exact)continue;
    const entity=await getEntity(candidate.id);
    if(entity&&entityMatchesLocation(entity,location,250,bounds))matches.push(entity);
  }
  return matches.length===1?matches[0]:undefined;
}
type Info={thumburl?:string;url?:string;descriptionurl?:string;mime?:string;extmetadata?:Record<string,{value?:string}>};
async function readCommons(file:string,identitySource:string,evidence:PlacePhoto['evidence']):Promise<PlacePhoto|null> {
  const data=await request<{query?:{pages?:Array<{imageinfo?:Info[]}>}}>('Commons','https://commons.wikimedia.org/w/api.php',{action:'query',format:'json',formatversion:'2',titles:file,prop:'imageinfo',iiprop:'url|mime|extmetadata',iiurlwidth:'1200',redirects:'1'});
  const info=data.query?.pages?.[0]?.imageinfo?.[0]; const meta=info?.extmetadata||{};
  const license=clean(meta.LicenseShortName?.value),author=clean(meta.Artist?.value),licenseUrl=clean(meta.LicenseUrl?.value);
  const imageUrl=info?.thumburl||info?.url||'',sourceUrl=info?.descriptionurl||'';
  // Reject SVG maps, icons and other non-raster media. Raster alone is not proof of a photograph.
  if (!/^(image\/(jpeg|png|webp|tiff))$/i.test(info?.mime||'') || !/^https:\/\/(upload|thumb)\.wikimedia\.org\//.test(imageUrl) || !/^https:\/\/commons\.wikimedia\.org\//.test(sourceUrl)) return null;
  if (/\b(map|logo|coat of arms|flag|locator map)\b/i.test(file.replace(/_/g,' '))) return null;
  if (!/^(CC BY(?:-SA)?(?: \d(?:\.\d)?)?|CC0(?: \d(?:\.\d)?)?|Public domain)$/i.test(license)) return null;
  if (/^CC BY/i.test(license) && (!author || !/^https?:\/\/creativecommons\.org\//.test(licenseUrl))) return null;
  return {imageUrl,sourceUrl,author,license,licenseUrl,identitySource,evidence};
}
async function articlePhoto(entity:Entity,evidence:PlacePhoto['evidence']):Promise<PlacePhoto|null>{
  const title=entity.sitelinks?.viwiki?.title;
  if(!title||!entity.id)return null;
  const result=await request<{query?:{pages?:Array<{pageimage?:string;pageprops?:{wikibase_item?:string;disambiguation?:string}}>}}>('Wikipedia','https://vi.wikipedia.org/w/api.php',{action:'query',format:'json',formatversion:'2',titles:title,redirects:'1',prop:'pageimages|pageprops',piprop:'name',ppprop:'wikibase_item|disambiguation'});
  const page=result.query?.pages?.find(p=>p.pageprops?.wikibase_item===entity.id&&p.pageprops?.disambiguation===undefined);
  return page?.pageimage?readCommons(`File:${page.pageimage}`,`https://www.wikidata.org/wiki/${entity.id}`,evidence):null;
}
async function resolve(id:string,location?:PhotoLocation):Promise<PlacePhoto|null> {
  const match=/^osm-(node|way|relation)-(\d{1,16})$/.exec(id);
  let tags:Tags={}; let linked=false; let source=''; let lookupError:unknown; let bounds:number[]|undefined;
  if (match) {
    const row=await mongoose.connection.collection<{_id:string;osmTags?:Tags;name?:string;location?:{coordinates?:number[]}}>('osmplaces').findOne({_id:id},{projection:{osmTags:1,name:1,location:1},maxTimeMS:2000});
    const coordinates=row?.location?.coordinates;
    const stored=row?.name && coordinates?.length===2 ? {name:row.name,lat:Number(coordinates[1]),lon:Number(coordinates[0])}:undefined;
    source=`https://www.openstreetmap.org/${match[1]}/${match[2]}`;
    if(validLocation(stored)) {
      if(location && (distanceMeters(stored,location)>100 || (normalize(stored.name)!==normalize(location.name) && !matchesName(row?.osmTags||{},location.name)))) return null;
      location=stored; tags=row?.osmTags||{}; linked=true;
    }
    // Lookup the exact OSM object, including the representative point of ways/relations.
    if (!linked || (!fileTag(tags) && !tags.wikidata && !tags.wikipedia)) {
      try {
        const osmType = match[1] === 'node' ? 'N' : match[1] === 'way' ? 'W' : 'R';
        const rows = await request<Array<{osm_type:string;osm_id:number;category?:string;class?:string;type?:string;name?:string;display_name?:string;lat:string;lon:string;extratags?:Tags;namedetails?:Tags;boundingbox?:string[]}>>('NominatimLookup','https://nominatim.openstreetmap.org/lookup',{osm_ids:osmType+match[2],format:'jsonv2',extratags:'1',namedetails:'1','accept-language':'vi'});
        const found=rows.find(p=>p.osm_type===match[1]&&String(p.osm_id)===match[2]);
        if(found){
          const candidate={name:found.name||found.namedetails?.name||'',lat:Number(found.lat),lon:Number(found.lon)};
          const extra={...found.extratags,...found.namedetails,name:candidate.name};
          if(!validLocation(candidate)||location&&(distanceMeters(candidate,location)>100||!matchesName(extra,location.name)))throw new PhotoIdentityError('OSM identity has changed; the image cannot be attributed to this place');
          location=candidate;tags=extra;linked=true;
          const box=found.boundingbox?.map(Number);
          if(box?.length===4&&box.every(Number.isFinite))bounds=box;
        }
      }catch(error){if(error instanceof PhotoIdentityError)throw error;lookupError=error;}
    }
  }
  if(linked){
    const file=fileTag(tags);
    if(file){const photo=await readCommons(file,source,'osm-file');if(photo)return photo;}
    let qid=/^Q\d+$/.test(tags.wikidata||'')?tags.wikidata:'';
    const wiki=/^([a-z]{2,3}):(.+)$/.exec(tags.wikipedia||'');
    if(!qid&&wiki)qid=await articleEntity(wiki[1]!,wiki[2]!);
    if(qid){
      const entity=await getEntity(qid);
      if(entity)for(const value of claimValues(entity,'P18')){
        if(typeof value!=='string')continue;
        const photo=await readCommons(`File:${value}`,`https://www.wikidata.org/wiki/${qid}`,'osm-wikidata');
        if(photo)return photo;
      }
      if(entity){const photo=await articlePhoto(entity,'osm-wikidata');if(photo)return photo;}
    }
  }
  // A title match alone is insufficient: require the same named geographic entity.
  if(validLocation(location)){
    const entity=await matchingEntity(location,bounds);
    const qid=entity?.id;
    if(entity&&entityMatchesLocation(entity,location,250,bounds)){
      for(const value of claimValues(entity,'P18')){
        if(typeof value!=='string')continue;
        const photo=await readCommons(`File:${value}`,`https://www.wikidata.org/wiki/${qid}`,'exact-wikidata');
        if(photo)return photo;
      }
      const photo=await articlePhoto(entity,'exact-wikidata');if(photo)return photo;
    }
  }
  if(lookupError&&!linked)throw lookupError;
  return null;
}
export async function getPlacePhoto(id:string,location?:PhotoLocation):Promise<PlacePhoto|null>{
  if(!validId(id)||location&&!validLocation(location))return null;
  const key=`place-photo:identity-v10:${id}:${location?`${normalize(location.name)}:${location.lat}:${location.lon}`:''}`;
  const cached=await readPlaceCache(key);
  if(cached&&cached.expires>Date.now())return (cached.data[0] as PlacePhoto|undefined)??null;
  const existing=pending.get(key);if(existing)return existing;
  if(pending.size>=20)throw new PhotoBusyError('Photo lookup busy');
  const task=queue.then(async()=>{
    const photo=await resolve(id,location);
    await writePlaceCache(key,{data:photo?[photo]:[],checkedAt:new Date().toISOString(),expires:Date.now()+(photo?86400000:3600000)});
    return photo;
  });
  pending.set(key,task);queue=task.then(()=>undefined,()=>undefined);
  try{return await task;}finally{pending.delete(key);}
}
