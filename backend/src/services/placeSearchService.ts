import { placeProviderRequest } from './placeProviderRequest.js';
import { readPlaceCache, writePlaceCache, usableStalePlaceCache } from './placePersistentCache.js';
// One application-wide queue shared by Explore and itinerary grounding.
export const placeCache = new Map<string, { data: unknown[]; checkedAt: string; expires: number }>();
const pending = new Map<string, Promise<{ data: unknown[]; checkedAt: string }>>();
let queue = Promise.resolve();
let nextRequest = 0;
export class PlaceBusyError extends Error {}
export async function searchPlaces(params: URLSearchParams) {
  return requestPlaces(params, false);
}
export async function reversePlace(params: URLSearchParams) {
  return requestPlaces(params, true);
}
export async function lookupPlaces(params:URLSearchParams){return requestPlaces(params,false,true);}
async function requestPlaces(params: URLSearchParams, reverse: boolean, lookup=false) {
  const key = (lookup?'lookup:':reverse ? 'reverse:' : '') + params.toString(), cached = placeCache.get(key);
  if (cached && cached.expires > Date.now()) return cached;
  let task = pending.get(key);
  if (!task) {
    if (pending.size >= 30) throw new PlaceBusyError('Place search is busy');
    task = queue.then(async () => {
      const persisted = await readPlaceCache(`nominatim:${key}`);
      const stored = persisted && (!cached || persisted.checkedAt > cached.checkedAt) ? persisted : cached;
      if (stored && stored.expires > Date.now()) { placeCache.set(key, stored); return stored; }
      try {
      await new Promise(resolve => setTimeout(resolve, Math.max(0, nextRequest - Date.now())));
      nextRequest = Date.now() + 1100;
      const url = new URL(lookup ? new URL('lookup',process.env.NOMINATIM_SEARCH_URL || 'https://nominatim.openstreetmap.org/search').href : reverse
        ? (process.env.NOMINATIM_REVERSE_URL || new URL('reverse', process.env.NOMINATIM_SEARCH_URL || 'https://nominatim.openstreetmap.org/search').href)
        : (process.env.NOMINATIM_SEARCH_URL || 'https://nominatim.openstreetmap.org/search'));
      url.search = params.toString();
      const response = await placeProviderRequest('Nominatim', url, { headers: { 'User-Agent': 'TravelCommunity/1.0 (place search)', Accept: 'application/json' } }, reverse ? 4000 : 10000, !!usableStalePlaceCache(stored));
      const data = reverse ? [response] : response;
      if (!Array.isArray(data)) throw new Error('Invalid place response');
      console.info('[PLACE_RESULTS]', { provider: 'Nominatim', count: data.length });
      const result = { data: data as unknown[], checkedAt: new Date().toISOString(), expires: Date.now() + 86400000 };
      if (placeCache.size >= 500) placeCache.delete(placeCache.keys().next().value!);
      placeCache.set(key, result);
      await writePlaceCache(`nominatim:${key}`, result);
      return result;
      } catch (error) {
        const fallback = usableStalePlaceCache(stored);
        if (fallback) { console.info('[PLACE_CACHE_FALLBACK]', { provider: 'Nominatim', count: fallback.data.length, checkedAt: fallback.checkedAt }); return fallback; }
        throw error;
      }
    });
    pending.set(key, task);
    queue = task.then(() => undefined, () => undefined);
    void task.finally(() => pending.delete(key)).catch(() => undefined);
  }
  return task;
}

export const normalizeOriginQuery=(value:string)=>value.normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[đĐ]/g,'d').toLowerCase().replace(/\s+/g,' ').trim();
export function canonicalOriginQuery(value:string){
 const q=normalizeOriginQuery(value);
 // Confirmed abbreviation: https://tdmu.edu.vn/About/Index . Alias text only, never POI data.
 if(q==='tdmu')return 'dai hoc thu dau mot';
 return q.replace(/\bthu dau 1\b/g,'thu dau mot').replace(/^dh\s+/,'dai hoc ');
}
// Photon supports search-as-you-type; keep a bounded, serialized provider queue.
export async function searchPhoton(query:string, osmTag?:string|string[], limit=20) {
 const q=canonicalOriginQuery(query).slice(0,200),safeLimit=Math.max(1,Math.min(50,Math.floor(limit))),tags=(Array.isArray(osmTag)?osmTag:osmTag?[osmTag]:[]).filter(Boolean).sort(),key='photon:v6:'+q+(tags.length?':tags='+tags.join('|'):'')+':limit='+safeLimit;
 if(q.length<3)return {data:[],checkedAt:new Date().toISOString()};
 const cached=placeCache.get(key);if(cached&&cached.expires>Date.now())return cached;
 const existing=pending.get(key);if(existing)return existing;
 if(pending.size>=30)throw new PlaceBusyError('Place search is busy');
 const task=queue.then(async()=>{
  const stored=await readPlaceCache(key);
  if(stored&&stored.expires>Date.now())return stored;
  try {
   await new Promise(resolve=>setTimeout(resolve,Math.max(0,nextRequest-Date.now())));nextRequest=Date.now()+1100;
   const url=new URL(process.env.PHOTON_SEARCH_URL || 'https://photon.komoot.io/api/');
   const params=new URLSearchParams({q,limit:String(safeLimit),countrycode:'vn'});for(const tag of tags)params.append('osm_tag',tag);url.search=params.toString();
   const raw=await placeProviderRequest('Photon',url,{headers:{'User-Agent':'TravelCommunity/1.0 (origin search)',Accept:'application/json'}},6000,true) as {features?:unknown[]};
   if(!Array.isArray(raw.features))throw new Error('Invalid Photon response');
   const result={data:raw.features,checkedAt:new Date().toISOString(),expires:Date.now()+86400000};
   if(placeCache.size>=500)placeCache.delete(placeCache.keys().next().value!);
   placeCache.set(key,result);await writePlaceCache(key,result);return result;
  }catch(error){const fallback=usableStalePlaceCache(stored??cached);if(fallback)return fallback;throw error;}
 });
 queue=task.then(()=>undefined,()=>undefined);pending.set(key,task);
 try{return await task;}finally{pending.delete(key);}
}
