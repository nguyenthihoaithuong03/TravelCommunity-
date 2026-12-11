import { placeProviderRequest } from './placeProviderRequest.js';
import { wikiAttractions } from './wikiAttractions.js';
import type { PlaceEvidence } from '../../../shared/groupItinerary.mjs';
import { readPlaceCache, writePlaceCache, usableStalePlaceCache, type PlaceResult } from './placePersistentCache.js';

const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const kinds: Record<string, PlaceEvidence['kind']> = { resort: 'lodging', hotel: 'lodging', homestay: 'lodging', apartment: 'lodging', chalet: 'lodging', hostel: 'lodging', motel: 'lodging', guest_house: 'lodging', restaurant: 'food', cafe: 'food', fast_food: 'food', attraction: 'sightseeing', museum: 'sightseeing', viewpoint: 'sightseeing', zoo: 'sightseeing', theme_park: 'sightseeing' };
// Name-based priority is editorial, not a claim about visitor numbers. Prefer linked heritage and photo-ready venues.
export function sightseeingPriority(name:string,tags?:Record<string,string>) {
  const n=name.normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/đ/gi,'d').toLowerCase();
  if(/cong vien|\bpark\b/.test(n)&&! /quoc gia|national/.test(n))return 0;
  const named=/ponagar|po nagar|hon chong|long son|bai bien|bao tang|di tich|\bthap\b|\bchua\b|\bvinh\b|\bthac\b|langbiang|danh thang|museum|beach|temple|pagoda|heritage|\bdong\b|\bdeo\b/.test(n);
  return (named?3:1)+(tags&&(tags.wikidata||tags.wikipedia||tags.image||tags.wikimedia_commons)?3:0)+(tags?.historic||tags?.natural==='beach'||tags?.tourism==='museum'?1:0);
}
export function distance(a: number, b: number, c: number, d: number) {
  const rad = Math.PI / 180;
  const h = Math.sin((c-a)*rad/2)**2 + Math.cos(a*rad)*Math.cos(c*rad)*Math.sin((d-b)*rad/2)**2;
  return 6371000 * 2 * Math.asin(Math.sqrt(Math.min(1, h)));
}
export function overpassPlace(raw: unknown, checkedAt: string): PlaceEvidence | null {
  if (!record(raw) || !['node','way','relation'].includes(String(raw.type)) || !Number.isSafeInteger(raw.id) || Number(raw.id) <= 0 || !record(raw.tags)) return null;
  const tags = raw.tags, pos = raw.type === 'node' ? raw : raw.center;
  const name = tags['name:vi'] ?? tags.name;
  const kind = kinds[String(tags.tourism)] ?? kinds[String(tags.amenity)] ?? (tags.natural==='beach'||tags.amenity==='place_of_worship'||['monument','castle','fort','archaeological_site','ruins','temple','religious','building','memorial'].includes(String(tags.historic)) ? 'sightseeing' : undefined);
  if (!kind || typeof name !== 'string' || !name.trim() || name.length > 150 || !record(pos) || typeof pos.lat !== 'number' || typeof pos.lon !== 'number' || !Number.isFinite(pos.lat) || !Number.isFinite(pos.lon) || Math.abs(pos.lat)>90 || Math.abs(pos.lon)>180) return null;
  const address = ['addr:housenumber','addr:street','addr:suburb','addr:city','addr:province'].map(k=>tags[k]).filter((v): v is string=>typeof v==='string' && !!v.trim()).join(', ');

  return {
    id: `osm-${raw.type}-${raw.id}`,
    name: name.trim(),
    address: (
      typeof tags["addr:full"] === "string"
        ? tags["addr:full"]
        : address || `${pos.lat}, ${pos.lon}`
    ).slice(0, 500),
    latitude: pos.lat,
    longitude: pos.lon,
    kind,
    source: "OpenStreetMap",
    sourceUrl: `https://www.openstreetmap.org/${raw.type}/${raw.id}`,
    checkedAt,

    // OSM ghi fee=no nghĩa là không thu phí vào cổng.
    ...(kind === "sightseeing" &&
    typeof tags.fee === "string" &&
    tags.fee.trim().toLowerCase() === "no"
      ? { entranceFree: true }
      : {}),
    ...(kind==='sightseeing'&&typeof tags.opening_hours==='string'?{openingHours:tags.opening_hours.slice(0,160)}:{}),
    ...(kind==='sightseeing'&&typeof tags.charge==='string'?{charge:tags.charge.slice(0,120)}:{})
  };
}
const memory = new Map<string, PlaceResult>();
const pending = new Map<string, Promise<PlaceResult>>();
let queue = Promise.resolve(), nextRequest = 0;
export function fetchOverpass(lat: number, lon: number, radius: number, attractionsOnly = false): Promise<PlaceResult> {
  const key = `${attractionsOnly?'overpass:attractions-v1':'overpass:v3'}:${lat}:${lon}:${radius}`;
  const existing = pending.get(key); if (existing) return existing;
  if (pending.size >= 20) return Promise.reject(new Error('Place search busy'));
  const task = queue.then(async () => {
    const local = memory.get(key), persisted = await readPlaceCache(key);
    const stored = persisted && (!local || persisted.checkedAt > local.checkedAt) ? persisted : local;
    if (stored && stored.expires > Date.now()) return stored;
    try {
      await new Promise(resolve=>setTimeout(resolve, Math.max(0, nextRequest-Date.now())));
      const around = `(around:${radius},${lat},${lon})`;
      const query = attractionsOnly ? `[out:json][timeout:20];(nwr${around}[tourism~"^(attraction|museum|viewpoint|zoo|theme_park|gallery)$"][name];nwr${around}[historic~"^(monument|castle|fort|archaeological_site|ruins|temple|religious|memorial)$"][name];nwr${around}[natural=beach][name];nwr${around}[amenity=place_of_worship][name];);out center tags;` : radius > 5000 ? `[out:json][timeout:20];nwr${around}[tourism~"^(hotel|hostel|motel|guest_house|homestay|apartment|chalet|resort)$"][name];out center tags;` : `[out:json][timeout:20];(nwr${around}[tourism~"^(hotel|hostel|motel|guest_house|homestay|apartment|chalet|resort|attraction|museum|viewpoint|zoo|theme_park)$"][name];nwr${around}[amenity~"^(restaurant|cafe|fast_food)$"][name];nwr${around}[natural=beach][name];nwr${around}[historic~"^(monument|castle|fort|archaeological_site|ruins|temple|religious|memorial)$"][name];nwr${around}[amenity=place_of_worship][name][wikidata];nwr${around}[amenity=place_of_worship][name][wikipedia];);out center tags;`;

const options = {
  method: 'POST',
  body: new URLSearchParams({ data: query }),
  headers: {
'User-Agent': 'TravelCommunity/1.0 (+mailto:2224802010220@student.tdmu.edu.vn)'  }
};

let payload: unknown;

try {
  payload = await placeProviderRequest(
    'Overpass',
    'https://overpass-api.de/api/interpreter',
    options,
    25000,
    !!usableStalePlaceCache(stored)
  );
} catch (error) {
  console.warn(
    '[OVERPASS_PRIMARY_FAILED]',
    error instanceof Error ? error.message : String(error)
  );

  payload = await placeProviderRequest(
    'Overpass',
    'https://overpass.private.coffee/api/interpreter',
    options,
    25000,
    !!usableStalePlaceCache(stored)
  );
}
      if (!record(payload) || !Array.isArray(payload.elements) || payload.remark) throw new Error('Incomplete Overpass response');
      console.info('[PLACE_RESULTS]', { provider: 'Overpass', radius, count: payload.elements.length });
      const result = { data: payload.elements as unknown[], checkedAt: new Date().toISOString(), expires: Date.now()+86400000 };
      if (memory.size >= 100) memory.delete(memory.keys().next().value!);
      memory.set(key, result); await writePlaceCache(key, result); return result;
    } catch (error) {
      const stale = usableStalePlaceCache(stored); if (stale) { console.info('[PLACE_CACHE_FALLBACK]', { provider: 'Overpass', count: stale.data.length, checkedAt: stale.checkedAt }); return stale; }
      throw error;
    } finally { nextRequest = Date.now()+2000; }
  });
  pending.set(key, task); queue=task.then(()=>undefined,()=>undefined);
  void task.finally(()=>pending.delete(key)).catch(()=>undefined);
  return task;
}
export async function nearbyPlaces(lat: number, lon: number, lookup = fetchOverpass): Promise<PlaceEvidence[]> {
  const places: PlaceEvidence[] = [];
  let failure: unknown;
  for (const radius of [5000,10000,15000,20000]) {
    let result: PlaceResult;
    try { result = await lookup(lat,lon,radius); }
    catch (error) { failure = error; continue; }
    for (const raw of result.data) {
      const p = overpassPlace(raw,result.checkedAt);
      if (!p || distance(lat,lon,p.latitude,p.longitude)>(p.kind==='lodging'?radius:5000)) continue;
      if (places.some(q=>q.id===p.id || (q.kind===p.kind && q.name.toLocaleLowerCase('vi')===p.name.toLocaleLowerCase('vi') && distance(q.latitude,q.longitude,p.latitude,p.longitude)<60))) continue;
      places.push(p);
    }
    // One real choice per category is enough; never demand an arbitrary large catalog.
    if (places.some(p=>p.kind==='lodging')) break;
  }
  console.info('[PLACE_CATALOG]', { count: places.length });
  if (!places.length && failure) throw failure;
  return ['food','lodging','sightseeing'].flatMap(kind=>places.filter(p=>p.kind===kind).sort((a,b)=>(kind==='sightseeing'?sightseeingPriority(b.name)-sightseeingPriority(a.name):0)||distance(lat,lon,a.latitude,a.longitude)-distance(lat,lon,b.latitude,b.longitude)).slice(0,kind==='sightseeing'?24:12));
}

// A small, attraction-only request avoids downloading hotels/restaurants again.
export async function nearbyAttractions(lat:number,lon:number):Promise<PlaceEvidence[]> {
  const result=await fetchOverpass(lat,lon,5000,true).catch(()=>null);
  const places=result?.data.flatMap(raw=>{const place=overpassPlace(raw,result.checkedAt);return place?.kind==='sightseeing'&&distance(lat,lon,place.latitude,place.longitude)<=5000?[place]:[];})??[];
  if(places.length<4)places.push(...await wikiAttractions(lat,lon));
  return places.sort((a,b)=>sightseeingPriority(b.name)-sightseeingPriority(a.name)||distance(lat,lon,a.latitude,a.longitude)-distance(lat,lon,b.latitude,b.longitude))
    .filter((place,index,all)=>all.findIndex(other=>other.id===place.id||(other.name.normalize('NFC').toLocaleLowerCase('vi')===place.name.normalize('NFC').toLocaleLowerCase('vi')&&distance(place.latitude,place.longitude,other.latitude,other.longitude)<100))===index).slice(0,60);
}
