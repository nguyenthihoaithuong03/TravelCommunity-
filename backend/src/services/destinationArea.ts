import mongoose from 'mongoose';
import {lookupPlaces} from './placeSearchService.js';

const record=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
type Polygon={type:'Polygon'|'MultiPolygon';coordinates:unknown[]};
type Stored={_id:string;name?:string;address?:string;kind?:string;location?:{coordinates?:number[]}};
/** Only an exact OSM administrative relation can authorize a region-wide query. */
export async function administrativeDestinations(id:string):Promise<Stored[]|null>{
  const match=/^osm-relation-(\d+)$/.exec(id);if(!match)return null;
  const result=await lookupPlaces(new URLSearchParams({osm_ids:`R${match[1]}`,format:'jsonv2',polygon_geojson:'1'}));
  const area=result.data.find(v=>record(v)&&v.osm_type==='relation'&&String(v.osm_id)===match[1]);
  if(!record(area)||(area.class!=='boundary'&&area.category!=='boundary')||area.type!=='administrative')return null;
  const geometry=area.geojson;
  if(!record(geometry)||!['Polygon','MultiPolygon'].includes(String(geometry.type))||!Array.isArray(geometry.coordinates))throw new Error('Administrative boundary unavailable');
  const polygon=geometry as Polygon;
  const groups=await Promise.all(['sightseeing','food','lodging'].map(kind=>mongoose.connection.collection<Stored>('osmplaces').find({kind,location:{$geoWithin:{$geometry:polygon}}},{projection:{name:1,address:1,kind:1,location:1}}).limit(24).maxTimeMS(5000).toArray()));
  return groups.flat().filter(p=>/^osm-(node|way|relation)-\d+$/.test(p._id)&&p.name?.trim()&&p.location?.coordinates?.length===2&&p.location.coordinates.every(Number.isFinite));
}
