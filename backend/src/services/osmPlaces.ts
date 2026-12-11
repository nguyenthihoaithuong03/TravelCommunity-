import { nearbyCatalog } from '../../../shared/groupItinerary.mjs';
import mongoose from 'mongoose';
import type { PlaceEvidence } from '../../../shared/groupItinerary.mjs';
import { nearbyPlaces, nearbyAttractions, distance, sightseeingPriority } from './overpassPlaces.js';

interface StoredPlace { _id: string; name: string; address: string; kind: string; location: { type: 'Point'; coordinates: [number, number] }; checkedAt: string; osmTags?: Record<string, string> }
const kinds = ['lodging', 'food', 'sightseeing'] as const;
export async function findLocalPlaces(lat: number, lon: number): Promise<PlaceEvidence[]> {

if (mongoose.connection.readyState !== 1) {
  console.error('[OSM_DB_DISCONNECTED]');
  return [];
}
console.info('[OSM_DB_COUNT]', {
  total: await mongoose.connection
    .collection('osmplaces')
    .estimatedDocumentCount()
});
  const places: PlaceEvidence[] = [];
  for (const kind of kinds) {
    const rows = await mongoose.connection.collection<StoredPlace>('osmplaces').find({
      ...(kind === 'lodging' ? { $or: [{ kind: { $in: ['lodging', 'hotel', 'guest_house', 'homestay', 'hostel', 'motel', 'apartment', 'chalet', 'resort'] } }, { 'osmTags.tourism': { $in: ['hotel', 'guest_house', 'homestay', 'hostel', 'motel', 'apartment', 'chalet', 'resort'] } }] } : kind === 'food' ? { $or: [{kind:'food'}, {'osmTags.amenity':{$in:['restaurant','fast_food','food_court']}}] } : { $or: [{kind:'sightseeing'}, {'osmTags.natural':'beach'}, {'osmTags.amenity':'place_of_worship','osmTags.wikidata':{$exists:true}}, {'osmTags.amenity':'place_of_worship','osmTags.wikipedia':{$exists:true}}, {'osmTags.historic':{$in:['monument','castle','fort','archaeological_site','ruins','temple','religious','memorial']}}, {'osmTags.tourism':{$in:['attraction','museum','viewpoint','zoo','theme_park','gallery']}}] }), location: { $near: { $geometry: { type: 'Point', coordinates: [lon, lat] }, $maxDistance: kind === 'lodging' ? 20000 : 5000 } },
    }).maxTimeMS(5000).toArray();
    const rejected: Record<string, number> = {};
    let accepted = 0;
    const acceptedSightseeing: {name:string;latitude:number;longitude:number}[]=[];
    if(kind==='sightseeing') rows.sort((a,b)=>sightseeingPriority(b.name||'',b.osmTags)-sightseeingPriority(a.name||'',a.osmTags));
    for (const row of rows) {
      const match = /^osm-(node|way|relation)-(\d+)$/.exec(row._id);
      const [longitude, latitude] = row.location?.coordinates ?? [];
      const reason = !match ? 'invalid_osm_id' : !row.name?.trim() || row.name.length > 150 ? 'invalid_name'
        : !row.checkedAt || !Number.isFinite(Date.parse(row.checkedAt)) ? 'missing_checked_at'
        : !Number.isFinite(latitude) || !Number.isFinite(longitude) || Math.abs(latitude)>90 || Math.abs(longitude)>180 ? 'invalid_coordinates'
        : distance(lat,lon,latitude,longitude)>(kind === 'lodging' ? 20000 : 5000) ? 'outside_radius' : undefined;
      if (reason) { rejected[reason] = (rejected[reason] || 0) + 1; continue; }
      if (places.some(p=>p.id===row._id)) continue;
      if(kind==='sightseeing'&&acceptedSightseeing.some(p=>p.name.normalize('NFC').toLocaleLowerCase('vi').trim()===row.name.normalize('NFC').toLocaleLowerCase('vi').trim()&&distance(p.latitude,p.longitude,latitude,longitude)<500)) continue;
      if (accepted >= (kind === 'food' ? 42 : kind==='sightseeing'?24:12)) { rejected.catalog_limit = (rejected.catalog_limit || 0) + 1; continue; }
      accepted++;
      if(kind==='sightseeing')acceptedSightseeing.push({name:row.name,latitude,longitude});


places.push({
  id: row._id,
  name: row.name,
  address: (
    row.address || `${latitude}, ${longitude}`
  ).slice(0, 500),
  kind,
  latitude,
  longitude,
  source: "OpenStreetMap",
  sourceUrl: `https://www.openstreetmap.org/${match![1]}/${match![2]}`,
  checkedAt: row.checkedAt,

  // Chỉ xác định miễn phí khi OSM ghi rõ fee=no.
  ...(kind === "sightseeing" &&
  row.osmTags?.fee?.trim().toLowerCase() === "no"
    ? { entranceFree: true }
    : {}),
  ...(kind==='sightseeing'&&typeof row.osmTags?.opening_hours==='string'?{openingHours:row.osmTags.opening_hours.slice(0,160)}:{}),
  ...(kind==='sightseeing'&&typeof row.osmTags?.charge==='string'?{charge:row.osmTags.charge.slice(0,120)}:{})
});

    }
    console.info('[OSM_LOCAL_FILTER]', { kind, radius: kind === 'lodging' ? 20000 : 5000, before: rows.length, after: accepted, rejected });
  }

console.info('[OSM_LOCAL]', {
  latitude: lat,
  longitude: lon,
  total: places.length,
  hotels: places.filter(p => p.kind === 'lodging').length,
  restaurants: places.filter(p => p.kind === 'food').length,
  attractions: places.filter(p => p.kind === 'sightseeing').length
});
  const selected=nearbyCatalog(places, {latitude:lat,longitude:lon});
  console.info('[LODGING_SELECTED]', {count:selected.filter(p=>p.kind==='lodging').length, distancesMeters:selected.filter(p=>p.kind==='lodging').map(p=>Math.round(distance(lat,lon,p.latitude,p.longitude)))});
  return selected;
}
export async function findItineraryPlaces(lat: number, lon: number, local = findLocalPlaces, remote = nearbyPlaces, cached: PlaceEvidence[] = []) {
  let places: PlaceEvidence[] = [];

try {
  places = await local(lat, lon);
} catch (error) {
  console.error(
    '[OSM_LOCAL_UNAVAILABLE]',
    error instanceof Error ? error.message : String(error)
  );
}
  for (const place of cached) {
    if (Number.isFinite(place.latitude) && Number.isFinite(place.longitude) && distance(lat,lon,place.latitude,place.longitude)<=(place.kind==='lodging'?20000:5000) && !places.some(p=>p.id===place.id)) places.push(place);
  }
  places = nearbyCatalog(places, {latitude:lat,longitude:lon});
  const missing = kinds.filter(kind=>!places.some(p=>p.kind===kind));
  const needsSightseeing=places.filter(p=>p.kind==='sightseeing'&&sightseeingPriority(p.name)>=3).length<8;
  if (!missing.length&&!needsSightseeing) return places;
  try {
    const extra = await (remote===nearbyPlaces && !missing.length && needsSightseeing ? nearbyAttractions(lat,lon) : remote(lat,lon));
    return nearbyCatalog([...places,...extra.filter(p=>(missing.includes(p.kind)||(needsSightseeing&&p.kind==='sightseeing')) && Number.isFinite(p.latitude) && Number.isFinite(p.longitude) && distance(lat,lon,p.latitude,p.longitude)<=(p.kind==='lodging'?20000:5000) && !places.some(q=>q.id===p.id))], {latitude:lat,longitude:lon});
  } catch (error) { console.warn('[OSM_REMOTE_FALLBACK]', { reason: error instanceof Error ? error.message : String(error), retained: places.length, lodging: places.filter(p=>p.kind==='lodging').length, radius: 5000 }); if (places.length) return places; throw error; }
}
