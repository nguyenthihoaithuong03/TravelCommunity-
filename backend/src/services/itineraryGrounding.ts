import { nearbyCatalog } from '../../../shared/groupItinerary.mjs';
import { selectDestinationAnchor, normalizePlaceName, destinationCandidates } from './destinationAnchor.js';
import type { GroupPlan, PlaceEvidence, PriceEvidence } from '../../../shared/groupItinerary.mjs';
import { record, ItineraryError } from './itineraryService.js';
import { searchPlaces } from './placeSearchService.js';
import { findItineraryPlaces } from './osmPlaces.js';
import { readPlaceCache, writePlaceCache, usableStalePlaceCache } from './placePersistentCache.js';
import { PlaceProviderError } from './placeProviderRequest.js';
import { distance } from './overpassPlaces.js';
import { mealPortions } from './mealEstimate.js';

const params = (q: string) => new URLSearchParams({ q, format: 'jsonv2', countrycodes: 'vn', addressdetails: '1', namedetails: '1', limit: '6', 'accept-language': 'vi' });
const kinds: Record<string, PlaceEvidence['kind']> = { resort: 'lodging', hotel: 'lodging', homestay: 'lodging', apartment: 'lodging', chalet: 'lodging', guest_house: 'lodging', hostel: 'lodging', motel: 'lodging', restaurant: 'food', cafe: 'food', fast_food: 'food', attraction: 'sightseeing', museum: 'sightseeing', viewpoint: 'sightseeing', zoo: 'sightseeing', theme_park: 'sightseeing' };
export function placeFromResult(value: unknown, checkedAt: string): PlaceEvidence | null {
  if (!record(value) || !['node','way','relation'].includes(String(value.osm_type)) || !/^\d+$/.test(String(value.osm_id))) return null;
  const kind = kinds[String(value.type)];
  const name = record(value.namedetails) && typeof value.namedetails.name === 'string' ? value.namedetails.name : value.name;
  if (!['string', 'number'].includes(typeof value.lat) || !['string', 'number'].includes(typeof value.lon) || value.lat === '' || value.lon === '') return null;
  const latitude = Number(value.lat), longitude = Number(value.lon);
  if (!kind || typeof name !== 'string' || !name.trim() || name.length > 150 || typeof value.display_name !== 'string' || !Number.isFinite(latitude) || !Number.isFinite(longitude) || Math.abs(latitude) > 90 || Math.abs(longitude) > 180 || !record(value.address) || value.address.country_code !== 'vn') return null;
  return { id: `osm-${value.osm_type}-${value.osm_id}`, name: name.trim(), address: value.display_name.slice(0,500), latitude, longitude, kind, source: 'OpenStreetMap', sourceUrl: `https://www.openstreetmap.org/${value.osm_type}/${value.osm_id}`, checkedAt };
}

// Limited suggestions explicitly requested by the planner, not an exhaustive POI harvest.
// Search, cache and rate limiting are shared with Explore. No API calls on typing.
export async function loadItineraryPlaces(destination: string, selected?: { id:string; latitude:number; longitude:number }): Promise<PlaceEvidence[]> {

let center: {lat:number;lon:number} | undefined;
let cacheKey = '';
let cached: Awaited<ReturnType<typeof readPlaceCache>>;
const getCachedPlaces = (): PlaceEvidence[] => (cached?.data ?? []).map(raw=>placeFromResult(raw,record(raw) && typeof raw.checkedAt==='string'?raw.checkedAt:cached!.checkedAt)).filter((p): p is PlaceEvidence => !!p && !!center && distance(center.lat,center.lon,p.latitude,p.longitude)<=(p.kind==='lodging'?20000:5000));

try {

  
const results = selected ? [] : (await searchPlaces(params(destination))).data;

const anchor = selected ? { osm_type:selected.id.split('-')[1], osm_id:selected.id.split('-')[2], lat:selected.latitude, lon:selected.longitude, display_name:destination } : selectDestinationAnchor(destination, results);

console.info('[DESTINATION_CHECK]', {
  destination,
  results: results.length,
  selected: anchor ? {
    name: anchor.display_name,
    lat: anchor.lat,
    lon: anchor.lon
  } : null
});

if (!anchor) {
  throw new ItineraryError(
    422,
    'Vui lòng chọn địa điểm du lịch cụ thể kèm tỉnh/thành phố, ví dụ: Núi Bà Đen, Tây Ninh.',
    'DESTINATION_AMBIGUOUS',
    destinationCandidates(destination, results).map(p=>({id:`osm-${p.osm_type}-${p.osm_id}`,name:String(p.name ?? ''),address:String(p.display_name ?? ''),latitude:Number(p.lat),longitude:Number(p.lon)}))
  );
}

    const lat = Number(anchor.lat), lon = Number(anchor.lon);
    if (Math.abs(lat)>90 || Math.abs(lon)>180 || anchor.lat == null || anchor.lon == null) return nearbyCatalog(getCachedPlaces(), {latitude:center?.lat ?? 0,longitude:center?.lon ?? 0});
    center = {lat,lon};
    cacheKey = `itinerary-catalog:5km-v3:${anchor.osm_type}:${anchor.osm_id}:${lat}:${lon}`;
    cached = usableStalePlaceCache(await readPlaceCache(cacheKey));
    const places = await findItineraryPlaces(lat, lon, undefined, undefined, getCachedPlaces());

console.info('[ITINERARY_PLACE_RESULTS]', {
  destination,
  total: places.length,
  food: places.filter(p => p.kind === 'food').length,
  lodging: places.filter(p => p.kind === 'lodging').length,
  sightseeing: places.filter(p => p.kind === 'sightseeing').length
});

if (places.length === 0) {
  return nearbyCatalog(getCachedPlaces(), {latitude:center?.lat ?? 0,longitude:center?.lon ?? 0});
}
    if (places.length) await writePlaceCache(cacheKey, { data: places.map(p=>({ osm_type:p.id.split('-')[1], osm_id:p.id.split('-')[2], name:p.name, lat:p.latitude, lon:p.longitude, display_name:p.address, address:{country_code:'vn'}, type:p.kind==='lodging'?'hotel':p.kind==='food'?'restaurant':'attraction', checkedAt:p.checkedAt })), checkedAt: places.map(p=>p.checkedAt).sort()[0]!, expires: Date.now()+86400000 });
    return places;

} catch (error) {
if (error instanceof ItineraryError) throw error;
const fallback = getCachedPlaces();  if (fallback.length) {
    console.info('[ITINERARY_CACHE_FALLBACK]', { count: fallback.length, checkedAt: cached?.checkedAt });
    return nearbyCatalog(fallback, {latitude:center!.lat,longitude:center!.lon});
  }
  console.error(
    "[ITINERARY_GROUNDING_ERROR]",
    error instanceof Error ? error.message : String(error)
  );

  throw new ItineraryError(
    503,
    error instanceof PlaceProviderError
      ? `${error.provider}: ${error.reason==='timeout' ? 'hết thời gian chờ' : error.status===429 ? 'đang giới hạn yêu cầu' : error.status ? `HTTP ${error.status}` : 'không thể kết nối hoặc đọc dữ liệu'}. Chưa có cache phù hợp; lịch trình cũ được giữ nguyên.`
      : 'Nguồn địa điểm không khả dụng và chưa có cache phù hợp. Lịch trình cũ được giữ nguyên.',
    "PLACE_SOURCE_UNAVAILABLE"
  );
}
}

const unknownPrice = (): PriceEvidence => ({ status: 'unknown', basis: 'Chưa có nguồn giá theo ngày, loại dịch vụ và số người. OpenStreetMap không xác minh giá.' });
const manualPrice = (value: unknown): PriceEvidence => typeof value === 'number' && Number.isFinite(value)
  ? { status: 'estimated', basis: 'Ngân sách do chủ chuyến nhập, chưa được đối chiếu nhà cung cấp; không phải giá đặt dịch vụ.' }
  : unknownPrice();
// AI estimates never become supplier quotes. Preserve only bounded numbers with
// explicit assumptions; strip model-supplied verification and source URLs.
export function estimatedPrice(value: unknown, evidence: unknown, calculation?: unknown) {
  let amount=value;
  let basis=record(evidence)&&typeof evidence.basis==='string'?evidence.basis.trim().slice(0,1000):'';
  if(record(calculation) && ['fuel','taxi'].includes(String(calculation.method))){
    const valid=(n:unknown,max:number)=>typeof n==='number'&&Number.isFinite(n)&&n>=0&&n<=max;
    const d=calculation.distanceKm, fees=calculation.fixedFees;
    if(!valid(d,10000)||!valid(fees,1e9))return {amount:null,evidence:unknownPrice()};
    if(calculation.method==='fuel'){
      const litres=calculation.fuelLitresPer100Km, rate=calculation.fuelPricePerLitre;
      if(!valid(litres,100)||!valid(rate,1e6))return {amount:null,evidence:unknownPrice()};
      amount=Math.round((d as number)*(litres as number)/100*(rate as number)+(fees as number));
      basis=`Dự toán mỗi xe: ${d} km × ${litres} lít/100 km × ${rate}đ/lít + ${fees}đ phí. ${basis}`.slice(0,1000);
    }else{
      const rate=calculation.farePerKm;
      if(!valid(rate,1e6))return {amount:null,evidence:unknownPrice()};
      amount=Math.round((d as number)*(rate as number)+(fees as number));
      basis=`Dự toán mỗi xe: ${d} km × ${rate}đ/km + ${fees}đ phí. ${basis}`.slice(0,1000);
    }
    // A formula without an explanation of its input assumptions is not a basis.
    if(!record(evidence)||typeof evidence.basis!=='string'||evidence.basis.trim().length<10)return {amount:null,evidence:unknownPrice()};
  }
  if(typeof amount!=='number'||!Number.isSafeInteger(amount)||amount<=0||amount>1e12||basis.length<10)return {amount:null,evidence:unknownPrice()};
  return {amount,evidence:{status:'estimated',basis:`Ước tính AI, chưa xác minh: ${basis}`.slice(0,1000)} as PriceEvidence};
}
const titles: Record<string, string> = { food: 'Ăn uống', sightseeing: 'Tham quan', transport: 'Di chuyển dự kiến', other: 'Hoạt động dự kiến', checkin: 'Nhận phòng dự kiến', checkout: 'Trả phòng dự kiến', rest: 'Nghỉ ngơi' };

export function requireConcretePlaces(plan: GroupPlan, scope = 'all') {
  const unresolved = plan.activities.filter(a => (scope === 'all' || a.start.startsWith(scope)) && ['food','sightseeing','checkin','checkout'].includes(a.kind) && !a.place);
  if (unresolved.length || (scope === 'all' && plan.accommodations.some(h=>!h.place))) {

console.warn('[DIA_DIEM_CHUA_KHOP]', {
  activities: unresolved.map(a => ({
    id: a.id,
    kind: a.kind,
    location: a.location,
    placeId: a.placeId
  })),
  hotels: plan.accommodations
    .filter(h => !h.place)
    .map(h => ({
      id: h.id,
      name: h.name,
      placeId: h.placeId
    }))
});

    throw new ItineraryError(422, 'Chưa đủ địa điểm thật cho lịch trình. Hãy chọn điểm đến cụ thể hơn hoặc thử lại khi nguồn bản đồ có dữ liệu.', 'PLACE_MATCH_REQUIRED');
  }
}

// Never trust provenance or prices supplied by Gemini/the client. Replace from server catalog.
// AI estimates need explicit assumptions; no provider verification is inferred.
export function groundDraft(value: unknown, catalog: PlaceEvidence[], mode: 'ai' | 'manual', scope = 'all'): unknown {
  if (!record(value) || !Array.isArray(value.activities) || !Array.isArray(value.costs) || !Array.isArray(value.accommodations)) return value;
  const find = (v: Record<string, unknown>, kind?: PlaceEvidence['kind']) => {
    const eligible = catalog.filter(p=>!kind || p.kind===kind);
if (v.placeId) {
  const byId = eligible.find(p => p.id === v.placeId);
  if (byId) return byId;
}    const name = typeof v.name === 'string' ? v.name : typeof v.location === 'string' ? v.location : '';
    const matches=eligible.filter(p=>normalizePlaceName(p.name)===normalizePlaceName(name));
    return matches.length===1 ? matches[0] : undefined;
  };
  const hotels = value.accommodations.map(raw => {
    if (!record(raw) || (scope !== 'all')) return raw;
    const { place: _place, ...h } = raw;
    const match = find(h, 'lodging');
    const p = mode === 'ai' || (match && h.name === match.name && h.address === match.address.slice(0,250)) ? match : undefined;
    return { ...h, placeId: p?.id ?? '', ...(p ? { place: p } : {}),
      name: mode === 'ai' ? p?.name ?? 'Lưu trú chưa chọn' : h.name,
      address: mode === 'ai' ? p?.address.slice(0,250) ?? '' : h.address,
      area: mode === 'ai' ? p?.address.slice(0,200) ?? 'Chưa xác minh khu vực' : h.area,
      breakfastIncluded: false,
      rooms: Array.isArray(h.rooms) ? h.rooms.map(rawRoom => {
        if (!record(rawRoom)) return rawRoom;
        const { priceEvidence: _price, ...r } = rawRoom;
        const estimate=estimatedPrice(r.nightlyPrice,_price);
        return { ...r, ...(mode === 'ai' ? { name: `Phòng dự kiến ${r.capacity} người`, nightlyPrice: estimate.amount } : {}), priceEvidence: mode === 'ai' ? estimate.evidence : record(_price) && _price.status==='estimated' && typeof _price.basis==='string' && _price.basis.startsWith('Ước tính AI') ? {...estimate.evidence,basis:_price.basis} : manualPrice(r.nightlyPrice) };
      }) : h.rooms };
  });
  const selected = new Set<string>();
  const activities = value.activities.map(raw => {
    if (!record(raw) || (scope !== 'all' && (typeof raw.start !== 'string' || !raw.start.startsWith(scope)))) return raw;
    if (typeof raw.id === 'string') selected.add(raw.id);
    const { place: _place, ...a } = raw;
    const hotel = hotels.find(h => record(h) && h.id === a.accommodationId);
    const requiredKind = a.kind === 'food' ? 'food' : a.kind === 'sightseeing' ? 'sightseeing' : a.kind === 'checkin' || a.kind === 'checkout' ? 'lodging' : undefined;
    const match = requiredKind === 'lodging' && record(hotel) ? find(hotel, 'lodging') : requiredKind ? find(a, requiredKind) : undefined;
    const p = mode === 'ai' || (match && a.location === match.name) ? match : undefined;
    return { ...a, placeId: p?.id ?? '', ...(p ? { place: p } : {}), ...(mode === 'ai' ? {
      
title: a.kind === 'transport' && record(value.input) && !value.input.coach && /xe khách|coach|bus/i.test(String(value.input.transport)) ? 'Di chuyển xe khách dự kiến' : p
  ? `${titles[String(a.kind)] ?? "Hoạt động"} tại ${p.name}`.slice(0, 150)
  : ["food", "sightseeing", "checkin", "checkout"].includes(String(a.kind))
    ? `${titles[String(a.kind)] ?? "Hoạt động"} - chưa xác minh địa điểm`
    : typeof a.title === "string" && a.title.trim()
      ? a.title.trim().slice(0, 150)
      : titles[String(a.kind)] ?? "Hoạt động dự kiến",

location: p?.name.slice(0, 200) ??
  (["food", "sightseeing", "checkin", "checkout"].includes(String(a.kind))
    ? "Chưa xác minh địa điểm"
    : typeof a.location === "string" && a.location.trim()
      ? a.location.trim().slice(0, 200)
      : "Địa điểm dự kiến"),

description: a.kind === 'transport' && record(value.input) && !value.input.coach && /xe khách|coach|bus/i.test(String(value.input.transport))
  ? 'Di chuyển xe khách dự kiến; chưa xác minh nhà xe, lịch chạy và điểm đón. Cần xác nhận trước chuyến đi.'
  : p
  ? a.kind === 'food' && record(value.input) && typeof value.input.adults === 'number' && typeof value.input.children === 'number'
    ? mealPortions(value.input.adults, value.input.children).description
    : typeof a.description === "string" && a.description.trim()
    ? a.description.trim().slice(0, 240)
    : `Đề xuất tại ${p.name}.`
  : ["food", "sightseeing", "checkin", "checkout"].includes(String(a.kind))
    ? "Chưa tìm được địa điểm phù hợp từ nguồn bản đồ."
    : typeof a.description === "string"
      ? a.description.trim().slice(0, 1000)
      : "",

details: a.kind === 'transport' ? (record(value.input) && typeof value.input.transport === 'string' ? `Phương tiện dự kiến: ${value.input.transport.slice(0,200)}` : 'Di chuyển dự kiến') : (typeof a.details === 'string' ? a.details.trim().slice(0,240) : '')

    } : {}) };
  });
  
 
  const costs = value.costs.map(raw => {
    if (
      !record(raw) ||
      (scope !== "all" &&
        !selected.has(String(raw.activityId)))
    ) {
      return raw;
    }

    const {
      priceEvidence: originalEvidence,
      estimate: calculation,
      ...c
    } = raw;

    const activity = activities.find(
      a => record(a) && a.id === c.activityId
    );

    const place =
      record(activity) &&
      typeof activity.placeId === "string"
        ? catalog.find(p => p.id === activity.placeId)
        : undefined;

    // Kiểm tra phí tham quan.
    const admissionCost =
      /vé|vào cổng|tham quan|entrance|admission|ticket/i
        .test(String(c.label ?? ""));

    const extraService =
      /cáp treo|thuê|dịch vụ|gửi xe|tour|trò chơi|hướng dẫn viên/i
        .test(String(c.label ?? ""));

    const freeAdmission =
      mode === "ai" &&
      c.category === "sightseeing" &&
      record(activity) &&
      activity.kind === "sightseeing" &&
      place?.entranceFree === true &&
      admissionCost &&
      !extraService;

    // Phương tiện đang sử dụng.
    const transportMode =
      record(value.input) &&
      typeof value.input.transport === "string"
        ? value.input.transport.toLowerCase()
        : "";

    const isTaxi = /taxi/.test(transportMode);

    const isPrivateVehicle =
      /xe máy|motorbike|motorcycle|ô tô cá nhân|private car|xe hơi/i
        .test(transportMode);

    const vehicleCost =
      c.category === "transport" &&
      (
        c.unitType === "vehicle" ||
        isTaxi ||
        isPrivateVehicle
      );

    // Chỉ chấp nhận công thức phù hợp phương tiện.
    const validFormula =
      record(calculation) &&
      (
        (isTaxi && calculation.method === "taxi") ||
        (isPrivateVehicle && calculation.method === "fuel")
      );

    // Dùng hàm tính giá đã có sẵn của Backend.
    const estimated =
      mode === "ai"
        ? vehicleCost
          ? validFormula
            ? estimatedPrice(
                c.unitPrice,
                originalEvidence,
                calculation
              )
            : {
                amount: null,
                evidence: unknownPrice()
              }
          : estimatedPrice(
              c.unitPrice,
              originalEvidence
            )
        : {
            amount: c.unitPrice,
            evidence: manualPrice(c.unitPrice)
          };

    // Khi lưu bản nháp AI bằng thao tác thủ công,
    // giữ nhãn dự toán AI, không biến thành giá xác minh.
    const preserveAiEvidence =
      mode === "manual" &&
      record(originalEvidence) &&
      originalEvidence.status === "estimated" &&
      typeof originalEvidence.basis === "string" &&
      originalEvidence.basis.startsWith("Ước tính AI");

    const priceEvidence: PriceEvidence =
      freeAdmission && place
        ? {
            status: "estimated",
            basis:
              "OSM ghi fee=no: dự kiến miễn phí vào cổng. Cần xác nhận lại.",
            sourceUrl: place.sourceUrl,
            checkedAt: place.checkedAt
          }
        : preserveAiEvidence
          ? {
              status: "estimated",
              basis: String(
                originalEvidence.basis
              ).slice(0, 1000)
            }
          : estimated.evidence;

    return {
      ...c,
      included: false,

      ...(mode === "ai"
        ? {
            unitPrice: freeAdmission
              ? 0
              : estimated.amount,

            label: freeAdmission
              ? "Vé vào cổng (miễn phí)"
              : titles[String(c.category)] ??
                "Khoản chi chưa xác định"
          }
        : {}),

      priceEvidence
    };
  });


  return { ...value, accommodations: hotels, activities, costs };
}

// Legacy snapshots were produced without sources: do not display their AI prices as facts.
export function readablePlan(plan: GroupPlan): GroupPlan {
  return { ...plan, costs: plan.costs.map(c => c.priceEvidence ? c : { ...c, unitPrice: null, included: false, priceEvidence: unknownPrice() }),
    accommodations: plan.accommodations.map(h => ({ ...h, rooms: h.rooms.map(r => r.priceEvidence ? r : { ...r, nightlyPrice: null, priceEvidence: unknownPrice() }) })) };
}

// Keep the owner's budget when AI only changes the headcount/schedule. Never promote it
// to a supplier quote, or reuse a price for a different venue/service/stay period.
export function retainBudgetPrices(before: GroupPlan, after: GroupPlan): GroupPlan {
  return { ...after, costs: after.costs.map(c => {
    const old = before.costs.find(b => b.id === c.id && b.category === c.category && b.unitType === c.unitType);
    const a = after.activities.find(a=>a.id===c.activityId), b = before.activities.find(a=>a.id===old?.activityId);
    return after.input.transport===before.input.transport && (after.input.groupSize===before.input.groupSize || ['person','adult','child'].includes(c.unitType)) && old?.priceEvidence?.basis.startsWith('Ngân sách do chủ chuyến nhập') && old?.priceEvidence?.status === 'estimated' && old.unitPrice !== null && a && b && a.kind===b.kind && a.location===b.location && a.placeId===b.placeId
      ? { ...c, unitPrice: old.unitPrice, priceEvidence: old.priceEvidence } : c;
  }), accommodations: after.accommodations.map(h => {
    const old=before.accommodations.find(b=>b.id===h.id && b.name===h.name && b.placeId===h.placeId && b.checkIn===h.checkIn && b.checkOut===h.checkOut);
    return { ...h, rooms:h.rooms.map(r=> {
      const room=old?.rooms.find(b=>b.name===r.name && b.capacity===r.capacity);
      return after.input.groupSize===before.input.groupSize && room?.priceEvidence?.basis.startsWith('Ngân sách do chủ chuyến nhập') && room?.priceEvidence?.status==='estimated' && room.nightlyPrice!==null ? {...r,nightlyPrice:room.nightlyPrice,priceEvidence:room.priceEvidence} : r;
    }) };
  }) };
}
