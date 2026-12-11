import { Router } from "express";
import { protect } from "../middlewares/authMiddleware.js";
import { suggestDestinations } from "../services/destinationSuggestions.js";
import { findLocalPlaces, findItineraryPlaces } from "../services/osmPlaces.js";
import { fetchOverpass, overpassPlace, distance } from "../services/overpassPlaces.js";
import mongoose from "mongoose";
import {administrativeDestinations} from '../services/destinationArea.js';

import { readPlaceCache, writePlaceCache, usableStalePlaceCache } from '../services/placePersistentCache.js';
import type { PlaceEvidence } from '../../../shared/groupItinerary.mjs';
import { getPlacePhoto, PhotoBusyError, PhotoIdentityError } from "../services/placePhoto.js";
const router = Router();
// Cache the same catalog used by the itinerary generator. Never cache empty results.
const plannerPending = new Map<string, Promise<PlaceEvidence[]>>();
function refreshPlanner(key:string, lat:number, lon:number, local?:PlaceEvidence[]) {
  const existing=plannerPending.get(key); if(existing)return existing;
  if(plannerPending.size>=3)return Promise.reject(new Error('Planner refresh busy'));
  const job=(async()=>{
    const catalog=await findItineraryPlaces(lat,lon,local ? async()=>local : undefined);
    const items=catalog.filter(p=>p.kind==='sightseeing');
    if(items.length)await writePlaceCache(key,{data:items,checkedAt:new Date().toISOString(),expires:Date.now()+ (items.length>=12?6*3600000:10*60000)});
    return items;
  })();
  plannerPending.set(key,job);
  void job.finally(()=>plannerPending.delete(key)).catch(()=>undefined);
  return job;
}
async function plannerPlaces(lat:number,lon:number){
  const key=`planner-sights-v1:${lat}:${lon}`;
  const saved=usableStalePlaceCache(await readPlaceCache(key));
  if(saved?.data.length){
    if(saved.expires<=Date.now())void refreshPlanner(key,lat,lon).catch(()=>undefined);
    return saved.data;
  }
  // Local MongoDB results can be shown without waiting for a remote catalog refresh.
  const local=await findLocalPlaces(lat,lon).catch(()=>[]);
  const sights=local.filter(p=>p.kind==='sightseeing');
  if(sights.length){void refreshPlanner(key,lat,lon,local).catch(()=>undefined);return sights;}
  return refreshPlanner(key,lat,lon,local);
}
router.get('/photo', protect, async (req,res)=>{
  const id = typeof req.query.id === 'string' ? req.query.id : '';
  const name = typeof req.query.name === 'string' ? req.query.name.trim() : '';
  const lat = typeof req.query.lat === 'string' && req.query.lat.trim() ? Number(req.query.lat) : NaN;
  const lon = typeof req.query.lon === 'string' && req.query.lon.trim() ? Number(req.query.lon) : NaN;
  const location = name && name.length <= 200 && Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat)<=90 && Math.abs(lon)<=180 ? {name,lat,lon} : undefined;
  if (!/^osm-(node|way|relation)-\d{1,16}$/.test(id) || !location) return res.status(400).json({message:'Invalid place identity'});
  if(mongoose.connection.readyState!==1) return res.status(503).json({message:'Place database unavailable'});
  try { return res.json({photo:await getPlacePhoto(id,location)}); }
  catch(error){console.warn('[PLACE_PHOTO_ERROR]', {id, reason:error instanceof Error?error.message:'Unknown'});return res.status(error instanceof PhotoIdentityError?409:error instanceof PhotoBusyError?429:503).json({message:'Place photo unavailable',code:error instanceof PhotoIdentityError?'PLACE_IDENTITY_CHANGED':'PLACE_PHOTO_UNAVAILABLE'});}
});
router.get('/nearby',protect,async(req,res)=>{
  const lat=Number(req.query.lat),lon=Number(req.query.lon);
  if(!req.query.lat||!req.query.lon||!Number.isFinite(lat)||!Number.isFinite(lon)||Math.abs(lat)>90||Math.abs(lon)>180)return res.status(400).json({message:'Invalid coordinates'});
  if(mongoose.connection.readyState!==1)return res.status(503).json({message:'Place database unavailable'});
  try {
    const id=typeof req.query.id==='string'?req.query.id:'';
    // Planner suggestions must use the same geographic catalog as Gemini, not the wider administrative catalog.
    if(req.query.planner==='1')return res.json(await plannerPlaces(lat,lon));
    const regional=await administrativeDestinations(id);
    if(regional)return res.json(regional.map(p=>({id:p._id,name:p.name,address:p.address||'',kind:p.kind,longitude:p.location!.coordinates![0],latitude:p.location!.coordinates![1],source:'OpenStreetMap'})));
    let places = await findLocalPlaces(lat,lon).catch(() => []);
    if (!places.length) {
      const result = await fetchOverpass(lat,lon,5000);
      places = result.data.flatMap(raw => {
        const place = overpassPlace(raw,result.checkedAt);
        return place ? [place] : [];
      });
    }
    return res.json(places.filter(p=>distance(lat,lon,p.latitude,p.longitude)<=(p.kind === 'lodging' ? 20000 : 5000)).sort((a,b)=>distance(lat,lon,a.latitude,a.longitude)-distance(lat,lon,b.latitude,b.longitude)));
  }catch{return res.status(503).json({message:'Nearby places unavailable'});}
});
// Photon supports autocomplete; reuse its ranking, OSM identity and persistent cache.
router.get("/autocomplete", protect, async (req, res) => {
  const q=req.query.q;
  if(typeof q!=="string"||q.trim().length<3||q.length>200)return res.status(400).json({message:"Invalid place query"});
  try {
    const result=await suggestDestinations(q);
    return res.json(result.map(p=>({place_id:p.id,osm_type:p.id.split('-')[1],osm_id:Number(p.id.split('-')[2]),name:p.name,display_name:p.address||p.name,lat:String(p.latitude),lon:String(p.longitude),type:p.kind})));
  } catch(error) {
    return res.status(error instanceof PlaceBusyError?429:503).json({message:"Place suggestions unavailable"});
  }
});
import { placeCache as cache, searchPlaces, PlaceBusyError } from "../services/placeSearchService.js";
// Suggestions only inspect already cached provider results; never call public geocoding on typing.
router.get("/suggest", protect, (req, res) => {
  if (typeof req.query.q !== "string" || req.query.q.length > 200) return res.status(400).json([]);
  const normalize = (text: string) => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[\u0111\u0110]/g, "d").toLowerCase().trim();
  const query = normalize(req.query.q);
  const results = new Map<string, unknown>();
  if (!query) return res.json([]);
  for (const entry of cache.values()) {
    if (entry.expires <= Date.now() || !Array.isArray(entry.data)) continue;
    for (const value of entry.data) {
      if (!value || typeof value !== "object" || !("display_name" in value) || typeof value.display_name !== "string") continue;
      if (normalize(value.display_name).includes(query)) results.set(String('place_id' in value ? value.place_id : value.display_name), value);
      if (results.size >= 8) return res.json([...results.values()]);
    }
  }
  return res.json([...results.values()]);
});
router.get("/search", protect, async (req, res) => {
  const q = req.query.q;
  if (typeof q !== "string" || q.trim().length < 2 || q.length > 300) {
    return res.status(400).json({ message: "Invalid place query" });
  }
  const params = new URLSearchParams({ format: "jsonv2", q: q.trim(), countrycodes: "vn", addressdetails: "1", namedetails: "1", extratags: "1", limit: "20", "accept-language": "vi" });
  for (const key of ["viewbox", "bounded", "featuretype"]) {
    const value = req.query[key];
    if (typeof value === "string" && value.length < 150) params.set(key, value);
  }
  try {
    const result = await searchPlaces(params);
    return res.json(result.data);
  } catch (error) {
    return res.status(error instanceof PlaceBusyError ? 429 : 503).json({ message: "Unable to search places. Please try again." });
  }
});
export default router;
