import {createHash} from 'node:crypto';
import {searchPlaces,reversePlace,searchPhoton,lookupPlaces,canonicalOriginQuery,normalizeOriginQuery} from './placeSearchService.js';
import {readPlaceCache,writePlaceCache,usableStalePlaceCache} from './placePersistentCache.js';
import mongoose from 'mongoose';
import { placeDistance } from '../../../shared/groupItinerary.mjs';
import { ItineraryError, record } from './itineraryService.js';
import { normalizePlaceName } from './destinationAnchor.js';
import { administrativeAddress } from './placeAdministrativeAddress.js';
export interface RoutePlace { id: string; name: string; latitude: number; longitude: number; address?: string; province?: string }
export interface Row { _id:string; name:string; address:string; kind:string; normalizedName:string; province?:string; osmTags?:Record<string,unknown>; location:{coordinates:number[]} }
// Keep origin validation separate from destination validation.
const originKinds = ['settlement','sightseeing','bus_station','bus_stop','station','halt','park','square','school','university','college','mall','marketplace','cafe'];
const originTags: Record<string,string[]> = {
  amenity:['bus_station','school','university','college','marketplace','cafe'],
  highway:['bus_stop'], railway:['station','halt'], public_transport:['station','platform','stop_position'],
  leisure:['park'], place:['square'], shop:['mall'],
};
export const originFilter = () => ({$or:[{kind:{$in:originKinds}},...Object.entries(originTags).map(([tag,values])=>({[`osmTags.${tag}`]:{$in:values}}))]});
export const validOrigin = (row: Row) => originKinds.includes(row.kind) || Object.entries(originTags).some(([tag,values])=>typeof row.osmTags?.[tag]==='string' && values.includes(row.osmTags[tag] as string));
// Use the same destination allowlist at search, selection and route validation.
const destinationKinds = ['sightseeing','settlement'];
const destinationTags: Record<string,string[]> = {
  natural: ['beach','peak','waterfall','cave_entrance','bay'],
  waterway: ['waterfall'],
  tourism: ['attraction','museum','viewpoint','theme_park','zoo','gallery'],
  place: ['city','town','village','hamlet','island','islet','state','province','municipality'],
  boundary: ['administrative'],
};
function validDestination(row: Row) {
  return destinationKinds.includes(row.kind) || Object.entries(destinationTags).some(([tag,values])=>values.includes(String(row.osmTags?.[tag] ?? '')));
}
const destinationFilter = () => ({$or:[{kind:{$in:destinationKinds}},...Object.entries(destinationTags).map(([tag,values])=>({[`osmTags.${tag}`]:{$in:values}}))]});
function destinationWords(value:string) {
  return normalizeOriginQuery(value).replace(/\bbai bien\b/g,'bien').replace(/\bbeach\b/g,'bien').split(/[^\p{L}\p{N}]+/u).filter(Boolean);
}
function sameDestinationWords(a:string,b:string) {
  return destinationWords(a).sort().join(' ')===destinationWords(b).sort().join(' ');
}
function isBeachQuery(query:string) {
  // Điện Biên and Biên Hòa are place names, not beach categories.
  if(/^biên(?:\s|$)/iu.test(query.trim()))return false;
  const q=normalizeOriginQuery(query);
  return /^(?:bai bien|bien)(?:\s|$)/.test(q)||/\bbeach\b/.test(q);
}
export function matchesDestinationQuery(row:Row, query:string) {
  const tokens=destinationWords(query);
  if(!tokens.length)return true;
  const name=destinationWords(row.name);
  const area=destinationWords(detailedAddress(row));
  if(isBeachQuery(query)){
    const isBeach=row.osmTags?.natural==='beach' || (row.kind==='sightseeing' && /(^|\s)(bai bien|bien|beach)(\s|$)/.test(normalizeOriginQuery(row.name)));
    if(!isBeach)return !/^bai bien(?:\s|$)/.test(normalizeOriginQuery(query)) && !/\bbeach\b/.test(normalizeOriginQuery(query)) && normalizeOriginQuery(row.name)===normalizeOriginQuery(query);
    const geographic=tokens.filter(t=>t!=='bien');
    return geographic.every(t=>[...name,...area].some(w=>w.startsWith(t)));
  }
  return tokens.every(t=>name.some(w=>w.startsWith(t)));
}
// Provider candidates must carry a real OSM identifier, named feature, coordinates,
// explicit Vietnam country code and an allowed category. Never trust client coordinates.
function remoteDestinationRow(raw:unknown, photon:boolean):Row|null {
  if(!record(raw))return null;
  const props=photon?raw.properties:raw;
  if(!record(props))return null;
  const country=photon?props.countrycode:record(props.address)?props.address.country_code:undefined;
  if(typeof country!=='string'||country.toLowerCase()!=='vn')return null;
  const type=photon?({N:'node',W:'way',R:'relation'} as Record<string,string>)[String(props.osm_type)]:String(props.osm_type);
  const id=String(props.osm_id??'');
  const coords=photon&&record(raw.geometry)?raw.geometry.coordinates:[props.lon,props.lat];
  if(!type||!['node','way','relation'].includes(type)||!/^[1-9]\d*$/.test(id)||!Array.isArray(coords)||coords.length<2||coords[0]==null||coords[1]==null||String(coords[0]).trim()===''||String(coords[1]).trim()==='')return null;
  if(!coords.slice(0,2).every(v=>typeof v==='number'||typeof v==='string'))return null;
  const longitude=Number(coords[0]),latitude=Number(coords[1]);
  const name=typeof props.name==='string'?props.name.trim():'';
  if(!validPlaceName(name)||!Number.isFinite(latitude)||!Number.isFinite(longitude)||Math.abs(latitude)>90||Math.abs(longitude)>180)return null;
  const key=String(photon?props.osm_key:props.category??props.class??'');
  const value=String(photon?props.osm_value:props.type??'');
  if(!destinationTags[key]?.includes(value))return null;
  const address=photon?[props.street,props.district,props.city,props.county,props.state,props.country].filter((v):v is string=>typeof v==='string'&&!!v.trim()).filter((v,i,a)=>a.indexOf(v)===i).join(', '):typeof props.display_name==='string'?props.display_name:'';
  const province=photon?props.state:record(props.address)?props.address.state:undefined;
  const row:Row={_id:`osm-${type}-${id}`,name,address:address.slice(0,500),normalizedName:normalizePlaceName(name),kind:((key==='place'&&value!=='island'&&value!=='islet')||key==='boundary')?'settlement':'sightseeing',osmTags:{[key]:value},location:{coordinates:[longitude,latitude]}};
  if(typeof province==='string')row.province=province;
  return option(row)?row:null;
}
const destinationCacheKey=(id:string)=>`trip-destination:v1:${id}`;
async function searchRemoteDestinations(query:string) {
  const unique=new Map<string,{row:Row;checkedAt:string}>();
  const collect=async (text:string,tag?:string)=>{
    const response=await searchPhoton(text,tag);
    for(const raw of response.data){
      const row=remoteDestinationRow(raw,true);
      if(row&&matchesDestinationQuery(row,query))unique.set(row._id,{row,checkedAt:response.checkedAt});
    }
  };
  await collect(query);
  // A beach may be indexed by name or address. Try the actual OSM beach tag
  // if the first query does not return an exact named match.
  if(isBeachQuery(query)&&![...unique.values()].some(({row})=>sameDestinationWords(row.name,query))){
    const area=destinationWords(query).filter(t=>t!=='bien').join(' ');
    if(area.length>=3){
      try { await collect(area,'natural:beach'); }
      catch(error) { if(!unique.size)throw error; }
    }
  }
  const rows=dedupeRouteRows([...unique.values()].map(v=>v.row),destinationTags).slice(0,20);
  // Store only provider-verified records in the existing cache, not the permanent POI catalog.
  await Promise.all(rows.map(row=>writePlaceCache(destinationCacheKey(row._id),{data:[row],checkedAt:unique.get(row._id)!.checkedAt,expires:Date.now()+86400000})));
  return rows.map(option).filter((p):p is RoutePlace=>!!p);
}
async function cachedDestination(id:string):Promise<RoutePlace|null> {
  const entry=usableStalePlaceCache(await readPlaceCache(destinationCacheKey(id)));
  const row=entry?.data[0];
  if(!record(row)||row._id!==id||typeof row.name!=='string'||typeof row.kind!=='string'||typeof row.address!=='string'||!record(row.location)||!Array.isArray(row.location.coordinates))return null;
  const candidate=row as unknown as Row;
  return validDestination(candidate)?option(candidate):null;
}
async function lookupDestination(id:string):Promise<RoutePlace|null> {
  const match=/^osm-(node|way|relation)-([1-9]\d*)$/.exec(id);
  if(!match)return null;
  const type=match[1]==='node'?'N':match[1]==='way'?'W':'R';
  const result=await lookupPlaces(new URLSearchParams({osm_ids:type+match[2],format:'jsonv2',addressdetails:'1','accept-language':'vi'}));
  for(const raw of result.data){
    const row=remoteDestinationRow(raw,false);
    if(!row||row._id!==id)continue;
    await writePlaceCache(destinationCacheKey(id),{data:[row],checkedAt:result.checkedAt,expires:Date.now()+86400000});
    return option(row);
  }
  return null;
}
async function findDestinationOption(id:string,row?:Row|null):Promise<RoutePlace|null> {
  if(!/^osm-(node|way|relation)-[1-9]\d*$/.test(id))return null;
  if(row&&validDestination(row))return option(row);
  const cached=await cachedDestination(id);
  if(cached)return cached;
  // A known incompatible catalog row is not silently converted into a destination.
  if(row)return null;
  return lookupDestination(id);
}
const escapeRegex = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
function accentPattern(value: string) {
  const letters: Record<string,string>={a:'[aàáảãạăằắẳẵặâầấẩẫậ]',e:'[eèéẻẽẹêềếểễệ]',i:'[iìíỉĩị]',o:'[oòóỏõọôồốổỗộơờớởỡợ]',u:'[uùúủũụưừứửữự]',y:'[yỳýỷỹỵ]',d:'[dđ]'};
  return [...value].map(c=>letters[c]??escapeRegex(c)).join('');
}
// Reject numeric placeholders, distances and coordinate-only labels, not foreign names.
const invalidName = /^\s*(?:[\d\s.,+\-:;()\u00b0]+|[+-]?\d+(?:[.,]\d+)?\s*(?:km|m)|unknown|unnamed|null|undefined|n\/a)\s*$/i;
export const validPlaceName = (name: unknown): name is string => typeof name==='string' && !!name.trim() && !invalidName.test(name);
export const displayAddress = (address: unknown) => typeof address==='string' && address.trim() && !/^[\d\s.,+\-:;()\u00b0]+$/.test(address) ? address.trim() : '';

function detailedAddress(p: Row): string {
  const tags = p.osmTags ?? {};

  const get = (key: string): string =>
    displayAddress(tags[key]);

  const savedAddress = displayAddress(p.address);
  const fullAddress = get('addr:full');

  const base = fullAddress.length > savedAddress.length
    ? fullAddress
    : savedAddress;

  const parts = base
    .split(',')
    .map(part => part.trim())
    .filter(Boolean);

  const streetName = get('addr:street');
  const houseNumber = typeof tags['addr:housenumber'] === 'string' ? tags['addr:housenumber'].trim() : '';
  if (streetName) {
    const streetIndex = parts.findIndex(part => normalizePlaceName(part) === normalizePlaceName(streetName));
    if (streetIndex >= 0 && houseNumber && parts[streetIndex - 1] !== houseNumber) parts[streetIndex] = `${houseNumber} ${streetName}`;
    else if (!normalizePlaceName(parts.join(', ')).includes(normalizePlaceName(streetName))) {
      parts.unshift([houseNumber, streetName].filter(Boolean).join(' '));
    }
  }

  const append = (value: string) => {
    if (!value) return;

    const existing = normalizePlaceName(parts.join(', '));
    const candidate = normalizePlaceName(value);

    if (!existing.includes(candidate)) {
      parts.push(value);
    }
  };

  // Preserve complementary address components instead of discarding the shorter source.
  for (const part of (base === fullAddress ? savedAddress : fullAddress).split(',')) {
    append(part.trim());
  }

  for (const key of [
    'addr:place',
    'addr:hamlet',
    'addr:village',
    'addr:quarter',
    'addr:suburb',
    'addr:ward',
    'addr:subdistrict',
    'addr:district',
    'addr:town',
    'addr:county',
    'addr:city',
    'addr:province',
    'addr:state',
    'is_in:district',
    'is_in:city',
    'is_in:province',
    'is_in:state'
  ]) {
    append(get(key));
  }

  append(displayAddress(p.province));
  for (const part of get('is_in').split(/[;,]/)) append(part.trim());

  if (parts.length >= 2 && /^\d+[A-Za-z]?$/.test(parts[0] ?? '')) {
  parts.splice(0, 2, `${parts[0] ?? ''} ${parts[1] ?? ''}`);
}

  return parts.join(', ');
}

export function option(p: Row): RoutePlace | null {
  const [longitude,latitude]=p.location?.coordinates ?? [];
  if (!/^osm-(node|way|relation)-[1-9]\d*$/.test(p._id) || !validPlaceName(p.name) || p.name.length>200 || typeof latitude!=='number' || typeof longitude!=='number' || !Number.isFinite(latitude) || !Number.isFinite(longitude) || Math.abs(latitude)>90 || Math.abs(longitude)>180) return null;
  const province = displayAddress(p.province) || displayAddress(p.osmTags?.['addr:province']) || displayAddress(p.osmTags?.['addr:state']) || displayAddress(p.osmTags?.['is_in:province']) || displayAddress(p.osmTags?.['is_in:state']);
  return {id:p._id,name:p.name,latitude,longitude,address:detailedAddress(p),province};
}
// Conservative display deduplication only: same name, substantive address and type,
// within 75 m of the retained representative. Never delete or merge DB records.
export function dedupeRouteRows(rows: Row[], categoryTags = originTags): Row[] {
  const score=(r:Row)=>detailedAddress(r).length+Object.keys(r.osmTags??{}).length*4+(r.province?20:0);
  const kept:Row[]=[];const groups=new Map<string,Row[]>();
  for(const row of [...rows].sort((a,b)=>score(b)-score(a)||a._id.localeCompare(b._id))){
    const place=option(row);if(!place)continue;
    const address=normalizePlaceName(place.address??'');
    // Province-only or missing addresses are insufficient evidence of duplicates.
    if(!address || address===normalizePlaceName(place.province??'') || !address.includes(',')){kept.push(row);continue;}
    const category=Object.entries(categoryTags).find(([tag,values])=>values.includes(String(row.osmTags?.[tag])));
    const key=[normalizePlaceName(row.name),address,category?`${category[0]}:${row.osmTags?.[category[0]]}`:row.kind].join('|');
    const candidates=groups.get(key)??[];
    if(candidates.some(other=>placeDistance(place,option(other)!)<=75))continue;
    candidates.push(row);groups.set(key,candidates);kept.push(row);
  }
  return kept;
}
export async function resolveTripPlace(value: unknown) {
  if (!record(value) || typeof value.id!=='string' || !/^osm-(node|way|relation)-[1-9]\d*$/.test(value.id)) throw new ItineraryError(422,'Vui lòng chọn địa điểm du lịch hợp lệ.');
  const row=await mongoose.connection.collection<Row>('osmplaces').findOne({_id:value.id});
  const place=await findDestinationOption(value.id,row);
  if(!place)throw new ItineraryError(422,'Địa điểm không tồn tại hoặc không hợp lệ.');
  const enriched = await administrativeAddress(place, !place.province);
  return {...enriched,address:enriched.address??'',province:enriched.province??'',lat:place.latitude,lon:place.longitude};
}
export async function lockedTripRoute(input: unknown, trip: {destination:string;destinationPlace?:{id:string}|null}, requireSavedDestination = false) {
  if(!trip.destinationPlace)throw new ItineraryError(422,'Hãy chỉnh sửa Trip và chọn địa điểm trước khi tạo lịch trình.','TRIP_DESTINATION_REQUIRED');
  if(!record(input))throw new ItineraryError(400,'Thiếu thông tin lịch trình.');
  if (requireSavedDestination && (!record(input.destinationPlace) || typeof input.destinationPlace.id !== 'string')) {
    throw new ItineraryError(409, 'Lịch trình cũ chưa có địa điểm xác định. Hãy tạo lại; dữ liệu cũ vẫn được giữ.', 'ITINERARY_DESTINATION_REQUIRED');
  }
  const target=await resolveTripPlace(trip.destinationPlace);
  if(record(input.destinationPlace) && input.destinationPlace.id!==target.id)throw new ItineraryError(409,'Điểm đến đã thay đổi. Hãy tạo lịch trình mới; bản cũ vẫn được giữ.');
  return selectedRoute({...input,destination:target.name,destinationPlace:target},trip.destination);
}

export function searchFilter(kind: string, query: string) {
  const normalized = normalizePlaceName(query);
  const escaped = escapeRegex(normalized);

  return {
    ...(kind === 'origin' ? {
      ...originFilter(),
      $and: normalized.split(/\s+/).filter(Boolean).map(token=>({$or:[
        {normalizedName:{$regex:escapeRegex(token)}},
        ...['name','address','province','osmTags.addr:full','osmTags.addr:street','osmTags.addr:district','osmTags.addr:city','osmTags.addr:province','osmTags.addr:state'].map(field=>({[field]:{$regex:accentPattern(token),$options:'i'}})),
      ]})),
    } : {kind:{$in:['sightseeing']},normalizedName:{$regex:`^${escaped}`}}),

    name: {
      $type: 'string' as const,
      $ne: ''
    },

    'location.type': 'Point',
    'location.coordinates.0': { $gte: -180, $lte: 180 },
    'location.coordinates.1': { $gte: -90, $lte: 90 }
  };
}

export function featuredFilter() {
  return {$or:[{featuredEvidence:true},{'curation.approved':true,'curation.reviewedAt':{$type:'date'}}]};
}

const routeOptionsCache = new Map<
  string,
  { expires: number; rows: Row[]; revision: number }
>();

export async function routeOptions(
  destination: string,
  kind = 'destination',
  query = '',
  page = 0
) {
  const type = kind === 'origin' ? 'origin' : 'destination';

  if (mongoose.connection.readyState !== 1) {
    throw new ItineraryError(503, 'MongoDB chưa kết nối');
  }

  // Lấy dữ liệu từ MongoDB và cache 5 phút.
  // Không phụ thuộc normalizedName có sẵn trong database.
  const keyword = normalizePlaceName(query.trim());
  const cacheType = type === 'destination' && keyword ? 'destination-search' : type;
  let cached = routeOptionsCache.get(cacheType);
  const state = await mongoose.connection.collection<{_id:string;revision:number}>('placecatalogstate').findOne({_id:'osmplaces'});
  const revision = state?.revision ?? 0;

  if (!cached || cached.expires <= Date.now() || cached.revision !== revision) {
    const rows = await mongoose.connection
      .collection<Row>('osmplaces')
      .find({
        ...(type === 'origin' ? originFilter() : keyword ? destinationFilter() : {kind:'sightseeing'}),
        name: { $type: 'string', $ne: '' },
        'location.type': 'Point'
      })
      .project<Row>({
        _id: 1,
        name: 1,
        address: 1,
        province: 1,
        kind: 1,
        osmTags: 1,
        location: 1,
        featuredEvidence: 1,
        curation: 1
      })
      .maxTimeMS(15000)
      .toArray();

    cached = {
      expires: Date.now() + 5 * 60 * 1000,
      revision,
      rows
    };

    routeOptionsCache.set(cacheType, cached);
  }

  const province = normalizePlaceName(
    destination.split(',').at(-1)?.trim() ?? ''
  );

  // Danh sách ưu tiên, chỉ sử dụng nếu có trong MongoDB.
  const famousNames = [
    'Núi Bà Đen',
    'Vịnh Hạ Long',
    'Bà Nà Hills',
    'Phố cổ Hội An',
    'Dinh Độc Lập',
    'Hồ Hoàn Kiếm',
    'Thác Datanla',
    'Hồ Xuân Hương',
    'Núi Cấm',
    'Thác Bản Giốc',
    'Động Phong Nha',
    'Tràng An',
    'Chùa Bái Đính',
    'Đại Nội Huế',
    'Chợ Bến Thành'
  ].map(name => normalizePlaceName(name));

  const candidates = type==='origin' ? dedupeRouteRows(cached.rows) : keyword
    ? dedupeRouteRows(cached.rows.filter(row=>validDestination(row)&&matchesDestinationQuery(row,query)),destinationTags)
    : cached.rows;
  const results = candidates
    .map(row => {
      const place = option(row);
      if (!place || (type === 'origin' ? !validOrigin(row) : !validDestination(row))) return null;

      const name = normalizePlaceName(place.name);
      const address = normalizePlaceName(
        [place.address, place.province].filter(Boolean).join(', ')
      );

      // Tìm trên toàn Việt Nam, không phân biệt dấu.
      if (keyword && (type === 'origin' ? !keyword.split(/\s+/).every(token=>`${name} ${address}`.includes(token)) : !matchesDestinationQuery(row,query))) return null;

      const metadata = row as Row & {
        featuredEvidence?: boolean;
        curation?: { approved?: boolean; reviewedAt?: unknown };
      };

      const featured =
        metadata.featuredEvidence === true ||
        (
          metadata.curation?.approved === true &&
          !!metadata.curation.reviewedAt
        );

      const famous = famousNames.some(
        known => name === known || name.includes(known)
      );

      const hasReference =
        typeof row.osmTags?.wikidata === 'string' ||
        typeof row.osmTags?.wikipedia === 'string';

      const scenic = /^(nui|vinh|thac|pho co|ho |bai bien|dao |hang dong|khu du lich|di tich|chua |den |vuon quoc gia)/.test(name);

      const local = Boolean(
        province && address.includes(province)
      );

      let rank: number;

      if (keyword) {
        // Ưu tiên tìm đúng tên, sau đó đến chữ cái đầu.
        rank =
          name === keyword || (type==='destination' && sameDestinationWords(place.name,query)) ? 0 :
          name.startsWith(keyword) ? 1 :
          name.split(/\s+/).some(word => word.startsWith(keyword)) ? 2 :
          3;
      } else {
        // Khi click vào ô: ưu tiên địa điểm nổi bật.
        rank =
          famous ? 0 :
          featured ? 1 :
          hasReference ? 2 :
          scenic ? 3 :
          4;
      }

      return { place, rank, local };
    })
    .filter((item): item is {
      place: RoutePlace;
      rank: number;
      local: boolean;
    } => item !== null)
    .sort((a, b) =>
      a.rank - b.rank ||
      Number(b.local) - Number(a.local) ||
      a.place.name.localeCompare(b.place.name, 'vi')
    );

  const safePage = Math.max(0, Math.min(2000, Math.floor(page)));
  // Photon is a bounded autocomplete fallback; preserve local results during an outage.
  // For a beach query, also try Photon if the catalog contains only related beaches.
  const remoteById=new Map<string,RoutePlace>();
  if(type==='destination' && keyword.length>=3 && (results.length===0 || (isBeachQuery(query)&&!results.some(r=>sameDestinationWords(r.place.name,query))))){
    try {
      const remote=await searchRemoteDestinations(query);
      const existing=new Set(results.map(item=>item.place.id));
      for(const place of remote){
        if(existing.has(place.id))continue;
        remoteById.set(place.id,place);
        results.push({place,rank:sameDestinationWords(place.name,query)?0:3,local:false});
        existing.add(place.id);
      }
      results.sort((a,b)=>a.rank-b.rank || Number(b.local)-Number(a.local) || a.place.name.localeCompare(b.place.name,'vi'));
    } catch(error) {
      if(!results.length)throw error;
      console.warn('[TRIP_DESTINATION_FALLBACK]',error instanceof Error?error.message:'Unavailable');
    }
  }
  const start = safePage * 20;
  // Ranking may be cached, but address backfills must be visible immediately.
  const selected = results.slice(start, start + 20);
  const currentRows = await mongoose.connection.collection<Row>('osmplaces')
    .find({ _id: { $in: selected.map(item => item.place.id).filter(id=>!remoteById.has(id)) } }).toArray();
  const current = new Map(currentRows.map(row => [row._id, option(row)]));
  const items = await Promise.all(selected
    .map(item => remoteById.get(item.place.id) ?? current.get(item.place.id))
    .filter((place): place is RoutePlace => !!place)
    .map(place => administrativeAddress(place)));

  const hasMore = results.length > start + 20;

  return {
    items,
    hasMore,
    nextPage: hasMore ? safePage + 1 : null,
    defaultPlace: null,
    emptyReason: !items.length
      ? 'NO_MATCHING_PLACES'
      : null
  };
}
export async function selectedRoute(input: unknown, _destination: string) {
  if (!record(input)) throw new ItineraryError(400,'Missing route');
  if (!input.originPlace && !input.destinationPlace) return input;
  const originId=record(input.originPlace)?input.originPlace.id:undefined;
  const targetId=record(input.destinationPlace)?input.destinationPlace.id:undefined;
  if(typeof originId!=='string'||typeof targetId!=='string')throw new ItineraryError(422,'Select valid places');
  const rows=await mongoose.connection.collection<Row>('osmplaces').find({_id:{$in:[originId,targetId]}}).toArray();
  const originRow=rows.find(p=>p._id===originId && validOrigin(p));
  const targetRow=rows.find(p=>p._id===targetId);
  let origin=originRow?option(originRow):null;
  const target=await findDestinationOption(targetId,targetRow);
  if(!origin){const cached=usableStalePlaceCache(await readPlaceCache('itinerary-origin:v1:'+originId));const p=cached?.data[0];
    if(record(p)&&p.id===originId&&typeof p.name==='string'&&typeof p.address==='string'&&typeof p.latitude==='number'&&typeof p.longitude==='number')origin=p as unknown as ReturnType<typeof option>;
  }
  if(!origin||!target)throw new ItineraryError(422,'Select valid places');
  const [originPlace, destinationPlace] = await Promise.all([origin.address || origin.id.startsWith('pin-') ? Promise.resolve(origin):administrativeAddress(origin), administrativeAddress(target)]);
  return {...input,origin:origin.name,destination:target.name,originPlace,destinationPlace};
}

export async function searchOriginAddress(query:string) {
 if(query.trim().length<3)return {items:[],hasMore:false,nextPage:null,defaultPlace:null};
 const result=await searchPlaces(new URLSearchParams({q:query.trim().slice(0,200),format:'jsonv2',addressdetails:'1',countrycodes:'vn',limit:'10'}));
 const items: (RoutePlace & {source:string;checkedAt:string})[]=[];
 for(const raw of result.data){
  if(!record(raw)||!record(raw.address)||raw.address.country_code!=='vn'||!['node','way','relation'].includes(String(raw.osm_type))||!/^\d+$/.test(String(raw.osm_id)))continue;
  const latitude=Number(raw.lat),longitude=Number(raw.lon);if(!Number.isFinite(latitude)||!Number.isFinite(longitude)||Math.abs(latitude)>90||Math.abs(longitude)>180||typeof raw.display_name!=='string')continue;
  const place={id:`osm-${raw.osm_type}-${raw.osm_id}`,name:String(raw.name||raw.display_name).slice(0,200),address:raw.display_name.slice(0,500),latitude,longitude,source:'OpenStreetMap / Nominatim',checkedAt:result.checkedAt};
  if(items.some(p=>p.id===place.id))continue;
  items.push(place);await writePlaceCache('itinerary-origin:v1:'+place.id,{data:[place],checkedAt:result.checkedAt,expires:Date.now()+86400000});
 }
 return {items,hasMore:false,nextPage:null,defaultPlace:null};
}

export async function selectOriginPin(latitude:number,longitude:number) {
 if(!Number.isFinite(latitude)||!Number.isFinite(longitude)||Math.abs(latitude)>90||Math.abs(longitude)>180)throw new ItineraryError(400,'Tọa độ không hợp lệ');
 let address='',checkedAt=new Date().toISOString();
 try {
  const result=await reversePlace(new URLSearchParams({lat:String(latitude),lon:String(longitude),format:'jsonv2',addressdetails:'1','accept-language':'vi'}));
  const raw=result.data[0];
  if(record(raw)&&typeof raw.display_name==='string') {address=raw.display_name.slice(0,500);checkedAt=result.checkedAt;}
 } catch { /* A user-selected coordinate does not require a named POI. */ }
 const place={id:'pin-'+createHash('sha256').update(`${latitude},${longitude}`).digest('hex').slice(0,32),name:'Vị trí đã chọn trên bản đồ',address,latitude,longitude,source:address?'OSM/Nominatim: địa chỉ gần ghim do người dùng chọn':'Tọa độ do người dùng chọn; chưa xác minh địa chỉ',checkedAt};
 await writePlaceCache('itinerary-origin:v1:'+place.id,{data:[place],checkedAt,expires:Date.now()+86400000});
 return {place};
}

// Same name is insufficient: require nearby coordinates and compatible source address/type.
export function sameOriginPlace(a:RoutePlace,b:RoutePlace){
 if(a.id===b.id)return true;
 const name=(v:string)=>normalizeOriginQuery(v).replace(/^truong (?=dai hoc)/,'').replace(/[^a-z0-9]+/g,' ').trim();
 if(name(a.name)!==name(b.name))return false;
 const radians=Math.PI/180,dy=(a.latitude-b.latitude)*radians,dx=(a.longitude-b.longitude)*radians;
 const h=Math.sin(dy/2)**2+Math.cos(a.latitude*radians)*Math.cos(b.latitude*radians)*Math.sin(dx/2)**2;
 if(6371000*2*Math.asin(Math.min(1,Math.sqrt(h)))>75)return false;
 const address=(v:string)=>normalizeOriginQuery(v).replace(/[^a-z0-9]+/g,' ').trim();
 const aa=address(a.address??''),bb=address(b.address??'');
 return !aa||!bb||aa===bb||aa.endsWith(' '+bb)||bb.endsWith(' '+aa);
}
export type OriginCategorySearch = { tags: string[]; words: string[] };
const originCategories: Array<{pattern:RegExp;tags:string[];words:string[]}> = [
 // Vietnamese shorthand "ga Thanh Hoa" means railway station in Thanh Hoa.
 {pattern:/^(?:ga(?: tau| xe lua)?|nha ga|railway station|train station)\s+/,tags:['railway:station','railway:halt'],words:['ga','tau','xe','lua','nha','o','tai','gan','railway','train','station','halt']},
 {pattern:/\b(?:ben xe|xe buyt|tram xe buyt|bus station|bus stop)\b/,tags:['amenity:bus_station','highway:bus_stop','public_transport:station','public_transport:platform'],words:['ben','xe','buyt','tram','o','tai','gan','bus','station','stop']},
 {pattern:/\b(?:khach san|hotel|homestay|nha nghi)\b/,tags:['tourism:hotel','tourism:guest_house','tourism:hostel','tourism:motel'],words:['khach','san','hotel','homestay','nha','nghi','o','tai','gan','hostel','motel']},
 {pattern:/\b(?:quan ca phe|ca phe|cafe|coffee shop)\b/,tags:['amenity:cafe'],words:['quan','ca','phe','o','tai','gan','cafe','coffee','shop']},
 {pattern:/\b(?:nha hang|quan an|restaurant)\b/,tags:['amenity:restaurant','amenity:fast_food'],words:['nha','hang','quan','an','o','tai','gan','restaurant','fast','food']},
];
export function originCategorySearch(query:string):OriginCategorySearch|null {
 const q=normalizeOriginQuery(query);
 const found=originCategories.find(item=>item.pattern.test(q));
 if(!found)return null;
 return {tags:found.tags,words:q.split(/\s+/).filter(Boolean).filter(word=>!found.words.includes(word))};
}
function featureText(p:Record<string,unknown>) {
 return normalizeOriginQuery([p.name,p.street,p.district,p.city,p.county,p.state,p.country].filter(v=>typeof v==='string').join(' '));
}
function featureAreaText(p:Record<string,unknown>) {
 return normalizeOriginQuery([p.street,p.district,p.city,p.county,p.state,p.country].filter(v=>typeof v==='string').join(' '));
}
export function originFeatureMatchesQuery(p:Record<string,unknown>,query:string,category=originCategorySearch(query)):boolean {
 if(String(p.countrycode??'').toLowerCase()!=='vn')return false;
 const key=String(p.osm_key??''),value=String(p.osm_value??'');
 const allowed=category
  ? category.tags.includes(`${key}:${value}`)
  : Object.entries(originTags).some(([k,values])=>k===key&&values.includes(value));
 if(!allowed)return false;
 const required=category?.words??normalizeOriginQuery(query).split(/\s+/).filter(Boolean);
 if(category?.words.length) {
  // Require the complete requested area phrase in ONE administrative field.
  // Do not let "thanh" from "Thành phố Đồng Nai" plus "hoa" from
  // "Trung Hòa" accidentally satisfy the requested area "Thanh Hóa".
  const areaPhrase=required.join(' ');
  const administrativeFields=[p.state,p.county,p.city,p.district,p.suburb]
    .filter((value):value is string=>typeof value==='string'&&value.trim().length>0)
    .map(value=>normalizeOriginQuery(value));
  return administrativeFields.some(value=>value===areaPhrase||value.includes(areaPhrase));
 }
 const searchable=featureText(p);
 const words=searchable.split(/[^a-z0-9]+/).filter(Boolean);
 return required.every(token=>words.some(word=>word===token));
}
export async function autocompleteOrigin(query:string) {
 const normalized=normalizeOriginQuery(query);
 if(normalized.length<3)return {items:[],hasMore:false,nextPage:null,defaultPlace:null};
 const category=originCategorySearch(query);
 const areaQuery=category?.words.join(' ').trim()??'';
 // One Photon request per keystroke. Repeated osm_tag parameters ask Photon for the
 // relevant OSM feature classes without firing several serialized requests.
 const searchText=category?(areaQuery.length>=2?areaQuery:query):query;
 const response=await searchPhoton(searchText,category?.tags,50);
 const candidates=new Map<string,{place:RoutePlace;score:number}>();
 for(const feature of response.data){
  if(!record(feature)||!record(feature.properties)||!record(feature.geometry))continue;
  const p=feature.properties,c=feature.geometry.coordinates;
  if(!Array.isArray(c)||c.length<2)continue;
  if(!originFeatureMatchesQuery(p,query,category))continue;
  const longitude=Number(c[0]),latitude=Number(c[1]);
  const type=({N:'node',W:'way',R:'relation'} as Record<string,string>)[String(p.osm_type)];
  if(!type||!/^[1-9]\d*$/.test(String(p.osm_id))||!Number.isFinite(latitude)||!Number.isFinite(longitude)||Math.abs(latitude)>90||Math.abs(longitude)>180)continue;
  // Do not turn unnamed streets into places: require a real OSM name.
  const name=typeof p.name==='string'?p.name.trim():'';
  if(!name||name.length>200)continue;
  const address=[p.housenumber,p.street,p.district,p.city,p.county,p.state,p.country].filter((v):v is string=>typeof v==='string'&&!!v.trim()).filter((v,i,a)=>a.indexOf(v)===i).join(', ');
  const id=`osm-${type}-${p.osm_id}`;
  const place={id,name,address:address.slice(0,500),latitude,longitude,source:'OpenStreetMap / Photon',checkedAt:response.checkedAt} as RoutePlace;
  const normalizedName=normalizeOriginQuery(name),normalizedAddress=normalizeOriginQuery(address);
  const areaTokens=category?.words??normalizeOriginQuery(query).split(/\s+/).filter(Boolean);
  const exactName=normalizedName===normalizeOriginQuery(query);
  const areaCoverage=areaTokens.filter(token=>(normalizedName+' '+normalizedAddress).split(/[^a-z0-9]+/).some(word=>word===token||word.startsWith(token))).length;
  const score=(exactName?100:0)+areaCoverage*20+(address?5:0)+(category?30:0);
  const previous=candidates.get(id);
  if(!previous||score>previous.score)candidates.set(id,{place,score});
 }
 const ranked=[...candidates.values()].sort((a,b)=>b.score-a.score||a.place.name.localeCompare(b.place.name,'vi'));
 const unique:RoutePlace[]=[];
 for(const item of ranked){
  if(!unique.some(existing=>sameOriginPlace(existing,item.place)))unique.push(item.place);
 }
 const selected=unique.slice(0,12);
 await Promise.all(selected.map(place=>writePlaceCache('itinerary-origin:v1:'+place.id,{data:[place],checkedAt:response.checkedAt,expires:Date.now()+86400000})));
 return {items:selected,hasMore:false,nextPage:null,defaultPlace:null};
}
