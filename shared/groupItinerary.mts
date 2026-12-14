// Shared domain rules: all monetary totals are derived, never accepted from AI.
export type Category = "food" | "sightseeing" | "transport" | "other";
export type Kind = Category | "checkin" | "checkout" | "rest";
export interface PlaceEvidence { entranceFree?: boolean;
  id: string; name: string; address: string; latitude: number; longitude: number;
  kind: "lodging" | "food" | "sightseeing"; source: "OpenStreetMap"; sourceUrl: string; checkedAt: string;
}
export interface PriceEvidence {
  status: "verified" | "estimated" | "unknown"; basis: string;
  sourceUrl?: string; checkedAt?: string;
}
export interface RoutePlace { address?:string; source?:string; checkedAt?:string; id: string; name: string; latitude: number; longitude: number }
export interface CoachLeg {
 operator:string; pickupName:string; pickupAddress:string; dropoffName:string; dropoffAddress:string;
 departureAt:string; arrivalAt:string; fareVnd:number|null; sourceUrl:string;
 checkedAt?:string; scheduleStatus?:"published_schedule"|"date_confirmed";
}
export interface CoachSelection { outbound:CoachLeg; inbound:CoachLeg }
export function readCoachSelection(value:unknown):CoachSelection|undefined {
 if(value==null)return undefined;
 const selection=object(value);
 const leg=(raw:unknown):CoachLeg=>{
  const v=object(raw);const departureAt=localTime(v.departureAt),arrivalAt=localTime(v.arrivalAt);
  if(departureAt>=arrivalAt)throw new PlanError('Giờ đến phải sau giờ đi của chuyến xe');
  const sourceUrl=str(v.sourceUrl??'',300);
  if(sourceUrl){let url:URL;try{url=new URL(sourceUrl);}catch{throw new PlanError('URL nguồn xe không hợp lệ');}
   if(url.protocol!=='https:' || url.username || url.password)throw new PlanError('Nguồn xe phải là URL HTTPS công khai');}
  const checkedAt = typeof v.checkedAt === 'string' && Number.isFinite(Date.parse(v.checkedAt)) ? str(v.checkedAt,40) : undefined;
  const scheduleStatus = v.scheduleStatus === 'date_confirmed' ? 'date_confirmed' : v.scheduleStatus === 'published_schedule' ? 'published_schedule' : undefined;
  return {operator:str(v.operator,150,1),pickupName:str(v.pickupName,150,1),pickupAddress:str(v.pickupAddress,300,1),dropoffName:str(v.dropoffName,150,1),dropoffAddress:str(v.dropoffAddress,300,1),departureAt,arrivalAt,fareVnd:price(v.fareVnd),sourceUrl,...(checkedAt?{checkedAt}:{}),...(scheduleStatus?{scheduleStatus}:{})};
 };
 return {outbound:leg(selection.outbound),inbound:leg(selection.inbound)};
}
export function tripParticipants(trip:{owner?:unknown;members:unknown[];budget?:number;aiGroupSize?:number;visibility?:string}) {
 const identity=(v:unknown):string=>{if(v && typeof v==='object' && '_id' in v)return String(v._id);return v==null?'':String(v);};
 const ids=new Set(trip.members.map(identity).filter(Boolean));const owner=identity(trip.owner);
 if(owner)ids.add(owner);
 const rosterSize=ids.size+(owner?0:1);
 const groupSize=trip.visibility==="private" && Number.isInteger(trip.aiGroupSize) && trip.aiGroupSize!>=1 && trip.aiGroupSize!<=100 ? Math.max(rosterSize,trip.aiGroupSize!) : rosterSize;
 return {groupSize,adults:groupSize,children:0,budget:trip.budget && trip.budget>0?trip.budget*groupSize:null};
}
export interface GroupInput {
  selectedPlaceIds?: string[];
  coach?: CoachSelection | undefined;
  originPlace?: RoutePlace | undefined; destinationPlace?: RoutePlace | undefined;
  origin: string; destination: string; start: string; end: string; groupSize: number;
  adults: number; children: number; budget: number | null; transport: string;
  style: string; interests: string; lodging: string; notes: string;
}
export interface PlanActivity {
  id: string; start: string; end: string; kind: Kind; title: string; location: string;
  description: string; details: string; accommodationId: string; placeId?: string; place?: PlaceEvidence;
}
export interface PlanCost {
  id: string; activityId: string; category: Category; label: string;
  unitType: "person" | "adult" | "child" | "shared" | "vehicle";
  unitPrice: number | null; quantity: number; capacity: number; included: boolean; priceEvidence?: PriceEvidence;
}
export interface PlanRoom { name: string; capacity: number; quantity: number; guests: number; nightlyPrice: number | null; priceEvidence?: PriceEvidence }
export interface Accommodation {
  id: string; name: string; address: string; area: string; checkIn: string; checkOut: string;
  rooms: PlanRoom[]; breakfastIncluded: boolean; placeId?: string; place?: PlaceEvidence;
}
export interface GroupPlan { input: GroupInput; activities: PlanActivity[]; costs: PlanCost[]; accommodations: Accommodation[] }
export class PlanError extends Error {}
const object = (v: unknown): Record<string, unknown> => { if (!v || typeof v !== "object" || Array.isArray(v)) throw new PlanError("Dữ liệu không hợp lệ"); return v as Record<string, unknown>; };

const str = (v: unknown, max = 1000, min = 0) => {
  const length =
    typeof v === "string" ? v.trim().length : null;

  if (length === null || length < min || length > max) {
    console.error("[PLAN_TEXT_VALIDATION_ERROR]", {
      type: typeof v,
      length,
      min,
      max,
      caller: new Error().stack
        ?.split("\n")
        .slice(2, 5)
        .join(" | ")
    });

    throw new PlanError(
      `Thông tin chữ không hợp lệ: độ dài ${
        length === null ? "không phải chuỗi" : length
      }, yêu cầu từ ${min} đến ${max} ký tự`
    );
  }

 return (v as string).trim();
};
const num = (v: unknown, max = 1e12, min = 0) => { if (typeof v !== "number" || !Number.isSafeInteger(v) || v < min || v > max) throw new PlanError("Số lượng/giá phải là số nguyên hợp lệ, không âm"); return v; };
const price = (v: unknown) => v === null ? null : num(v);
const bool = (v: unknown) => { if (typeof v !== "boolean") throw new PlanError("Trạng thái không hợp lệ"); return v; };
const list = (v: unknown, max: number) => { if (!Array.isArray(v) || v.length > max) throw new PlanError("Số mục vượt giới hạn"); return v as unknown[]; };
function choice<T extends string>(v: unknown, choices: readonly T[]): T { if (typeof v !== "string" || !choices.includes(v as T)) throw new PlanError("Loại dữ liệu không hợp lệ"); return v as T; }
const id = (v: unknown) => { const s = str(v, 80, 1); if (!/^[\w-]+$/.test(s)) throw new PlanError("ID hoạt động không hợp lệ"); return s; };
function placeFields(v: Record<string, unknown>): { placeId?: string; place?: PlaceEvidence } {
  const fields: { placeId?: string; place?: PlaceEvidence } = {};
  if (typeof v.placeId === 'string') fields.placeId = str(v.placeId, 80);
  if (v.place !== undefined) {
    const p = object(v.place);
    if (typeof p.latitude !== 'number' || !Number.isFinite(p.latitude) || Math.abs(p.latitude) > 90 || typeof p.longitude !== 'number' || !Number.isFinite(p.longitude) || Math.abs(p.longitude) > 180) throw new PlanError('Tọa độ không hợp lệ');
    const sourceUrl = str(p.sourceUrl, 200);
    if (!/^https:\/\/www\.openstreetmap\.org\/(node|way|relation)\/\d+$/.test(sourceUrl)) throw new PlanError('Nguồn bản đồ không hợp lệ');
    const checkedAt = str(p.checkedAt, 40);
    if (!Number.isFinite(Date.parse(checkedAt))) throw new PlanError('Thời điểm kiểm tra không hợp lệ');
    fields.place = { id: id(p.id), name: str(p.name, 200, 1), address: str(p.address, 500), latitude: p.latitude, longitude: p.longitude, kind: choice(p.kind, ['lodging','food','sightseeing'] as const), source: 'OpenStreetMap', sourceUrl, checkedAt };
  }
  return fields;
}
function priceFields(v: Record<string, unknown>): { priceEvidence?: PriceEvidence } {
  if (v.priceEvidence === undefined) return {};
  const p = object(v.priceEvidence);
  const evidence: PriceEvidence = { status: choice(p.status, ['verified','estimated','unknown'] as const), basis: str(p.basis, 500) };
  if (typeof p.sourceUrl === 'string' && /^https?:\/\//.test(p.sourceUrl)) evidence.sourceUrl = str(p.sourceUrl, 500);
  if (typeof p.checkedAt === 'string' && Number.isFinite(Date.parse(p.checkedAt))) evidence.checkedAt = str(p.checkedAt, 40);
  return { priceEvidence: evidence };
}
/** Log only bounded timestamp-shaped values, never arbitrary model text or objects. */
export function logTimeFailure(stage: string, activityId: string, start: unknown, end: unknown, reason: string) {
  const safe = (value: unknown) => typeof value === 'string'
    ? (/^[0-9TtZz:+. /-]{1,48}$/.test(value) ? value : `[invalid string; length=${value.length}]`)
    : value === null ? null : `[${typeof value}]`;
  console.warn('[ITINERARY_TIME_INVALID]', { stage, activityId: /^[\w-]{1,80}$/.test(activityId) ? activityId : '[invalid id]', start: safe(start), end: safe(end), reason });
}
export function localTime(v: unknown): string {
  const s = str(v, 16, 16);
  if (!/^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d$/.test(s) || !Number.isFinite(Date.parse(s + ":00Z")) || new Date(s + ":00Z").toISOString().slice(0, 16) !== s) throw new PlanError("Ngày giờ không hợp lệ (giờ Việt Nam)");
  return s;
}
export const nightsBetween = (a: string, b: string) => (Date.parse(b.slice(0, 10)) - Date.parse(a.slice(0, 10))) / 86400000;
export function parseGroupInput(value: unknown, tripStart: string, tripEnd: string): GroupInput {
  const v = object(value); const start = localTime(v.start), end = localTime(v.end);
const tripStartDay = tripStart.slice(0, 10);
const tripEndDay = tripEnd.slice(0, 10);

if (
  start >= end ||
  start.slice(0, 10) < tripStartDay ||
  end.slice(0, 10) > tripEndDay
) {
  throw new PlanError(
    "Ngày giờ phải nằm trong thời gian chuyến đi"
  );
}  const groupSize = num(v.groupSize, 100, 1), adults = num(v.adults, 100, 1), children = num(v.children, 99);
  if (adults + children !== groupSize) throw new PlanError("Số người lớn + trẻ em phải bằng số người dự kiến");
  const routePlace = (value: unknown): RoutePlace | undefined => {
    if (value === undefined) return undefined;
    const p=object(value);
    if (typeof p.latitude!=='number' || typeof p.longitude!=='number' || !Number.isFinite(p.latitude) || !Number.isFinite(p.longitude) || Math.abs(p.latitude)>90 || Math.abs(p.longitude)>180) throw new PlanError('Invalid route coordinates');
    return {id:id(p.id),name:str(p.name,200,1),latitude:p.latitude,longitude:p.longitude,...(typeof p.address==='string'?{address:str(p.address,500)}:{}),...(typeof p.source==='string'?{source:str(p.source,100)}:{}),...(typeof p.checkedAt==='string'?{checkedAt:str(p.checkedAt,40)}:{})};
  };
  return { selectedPlaceIds: [...new Set(list(v.selectedPlaceIds ?? [], 20).map(id))], coach:readCoachSelection(v.coach), originPlace:routePlace(v.originPlace), destinationPlace:routePlace(v.destinationPlace), origin: str(v.origin, 200, 2), destination: str(v.destination, 200, 2), start, end, groupSize, adults, children,
    budget: v.budget === null || v.budget === 0 ? null : price(v.budget), transport: str(v.transport, 200, 2),
    style: str(v.style, 100, 1), interests: str(v.interests, 500), lodging: str(v.lodging, 500), notes: str(v.notes, 1000) };
}
export function validatePlan(value: unknown, tripStart: string, tripEnd: string): GroupPlan {
  const v = object(value), input = parseGroupInput(v.input, tripStart, tripEnd);
  const activities = list(v.activities, (nightsBetween(input.start, input.end) + 1) * 30).map(raw => {
    const a = object(raw); const activityId = id(a.id);
    let start: string, end: string;
    try { start = localTime(a.start); end = localTime(a.end); }
    catch (error) { logTimeFailure('validatePlan.timestamp', activityId, a.start, a.end, 'invalid Vietnam local timestamp'); throw error; }
    return { id: activityId, start, end,
      kind: choice(a.kind, ["food", "sightseeing", "transport", "other", "checkin", "checkout", "rest"] as const),
      title: str(a.title, 150, 2), location: str(a.location, 200, 1), description: str(a.description), details: str(a.details), accommodationId: str(a.accommodationId, 80), ...placeFields(a) };
  }).sort((a, b) => a.start.localeCompare(b.start));
  if (!activities.length) throw new PlanError("Lịch trình chưa có hoạt động");
  const seen = new Set<string>();
  activities.forEach((a, i) => {
    if (seen.has(a.id)) throw new PlanError("ID hoạt động trùng"); seen.add(a.id);
    if (a.end <= a.start) logTimeFailure('validatePlan.interval', a.id, a.start, a.end, 'end <= start; overnight date must be explicit');
    if (a.start < input.start || a.end > input.end || a.end <= a.start || (i > 0 && activities[i - 1]!.end > a.start)) throw new PlanError("Hoạt động trùng giờ hoặc ngoài thời gian chuyến đi");
  });
  const accommodations = list(v.accommodations, nightsBetween(input.start, input.end) + 1).map(raw => {
    const a = object(raw); const rooms = list(a.rooms, 10).map(rawRoom => {
      const r = object(rawRoom); return { name: str(r.name, 100, 1), capacity: num(r.capacity, 100, 1), quantity: num(r.quantity, 100, 1), guests: num(r.guests, 100, 1), nightlyPrice: price(r.nightlyPrice), ...priceFields(r) };
    });
    return { id: id(a.id), name: str(a.name, 150, 1), address: str(a.address, 250), area: str(a.area, 200, 1),
      checkIn: localTime(a.checkIn), checkOut: localTime(a.checkOut), breakfastIncluded: bool(a.breakfastIncluded), rooms, ...placeFields(a) };
  }).sort((a, b) => a.checkIn.localeCompare(b.checkIn));
  const hotelIds = new Set<string>();
  accommodations.forEach((a, i) => {
    if (hotelIds.has(a.id)) throw new PlanError("Lưu trú trùng ID"); hotelIds.add(a.id);
    const invalidStay = [
      a.checkIn < input.start ? `nhận phòng trước chuyến (${input.start})` : '',
      a.checkOut > input.end ? `trả phòng sau chuyến (${input.end})` : '',
      a.checkOut <= a.checkIn ? 'nhận phòng phải trước trả phòng' : '',
      nightsBetween(a.checkIn, a.checkOut) < 1 ? 'lưu trú phải có ít nhất một đêm, không nhận/trả cùng ngày' : '',
      i > 0 && accommodations[i - 1]!.checkOut > a.checkIn ? `chồng lưu trú với ${accommodations[i - 1]!.id}` : '',
    ].filter(Boolean);
    if (invalidStay.length) throw new PlanError(`${a.id}: Ngày nhận/trả phòng không hợp lệ: ${invalidStay.join('; ')} [${a.checkIn} → ${a.checkOut}]`);
    if (!a.rooms.length || a.rooms.some(r => r.guests > r.capacity * r.quantity) || a.rooms.reduce((n, r) => n + r.guests, 0) !== input.groupSize) throw new PlanError("Phòng phải đủ sức chứa và phân bổ đúng số người");
    const checkin = activities.find(item => item.kind === "checkin" && item.accommodationId === a.id);
    const checkout = activities.find(item => item.kind === "checkout" && item.accommodationId === a.id);
    if (activities.filter(item=>item.kind==='checkin'&&item.accommodationId===a.id).length!==1 || activities.filter(item=>item.kind==='checkout'&&item.accommodationId===a.id).length!==1 || !checkin || !checkout || checkin.start !== a.checkIn || checkout.end !== a.checkOut) throw new PlanError("Hoạt động nhận/trả phòng phải khớp thời gian lưu trú");
  });
  for (const a of activities) if (a.accommodationId && !hotelIds.has(a.accommodationId)) throw new PlanError("Tham chiếu khách sạn không tồn tại");
  const costs = list(v.costs, (nightsBetween(input.start, input.end) + 1) * 60).map(raw => {
    const c = object(raw); return { id: id(c.id), activityId: id(c.activityId), category: choice(c.category, ["food", "sightseeing", "transport", "other"] as const), label: str(c.label, 150, 1),
      unitType: choice(c.unitType, ["person", "adult", "child", "shared", "vehicle"] as const), unitPrice: price(c.unitPrice), quantity: num(c.quantity, 1000, 1), capacity: num(c.capacity, 100), included: bool(c.included), ...priceFields(c) };
  });

  // Bổ sung khoản chi chưa xác định khi Gemini bỏ sót chi phí.
  for (const a of activities) {
    if (
      a.kind !== "food" &&
      a.kind !== "sightseeing" &&
      a.kind !== "transport" &&
      a.kind !== "other"
    ) continue;

    if (costs.some(c => c.activityId === a.id)) continue;

    costs.push({
      id: `unknown-${a.id}`,
      activityId: a.id,
      category: a.kind,
      label: "Chi phí chưa xác định",
      unitType: "shared",
      unitPrice: null,
      quantity: 1,
      capacity: 0,
      included: false,
      priceEvidence: {
        status: "unknown",
        basis: "Chưa có nguồn giá xác minh"
      }
    });
  }
  const costIds = new Set<string>();
  for (const c of costs) {
    const activity = activities.find(a => a.id === c.activityId);
    if (costIds.has(c.id) || !activity) throw new PlanError("Chi phí trùng ID hoặc thiếu hoạt động"); costIds.add(c.id);
    if (["checkin", "checkout", "rest"].includes(activity.kind)) throw new PlanError("Tiền phòng chỉ ghi trong lưu trú; nghỉ ngơi/nhận trả phòng không tính lại");
   if (c.unitType === "vehicle" && c.category !== "transport") {
  throw new PlanError(
    "Chi phí tính theo phương tiện phải thuộc loại transport"
  );
}
    if (c.unitType === "vehicle" && (c.capacity < 1 || c.quantity * c.capacity < input.groupSize)) throw new PlanError("Phương tiện không đủ sức chứa");
    if (c.included && (c.unitPrice !== 0 || c.category !== "food" || !accommodations.some(a => a.breakfastIncluded && activity.start >= a.checkIn && activity.end <= a.checkOut))) throw new PlanError("Chỉ đánh dấu bữa ăn bao gồm khi có lưu trú tương ứng; giá phải bằng 0");
  }
  for (const a of activities) if (["food", "sightseeing", "transport", "other"].includes(a.kind) && !costs.some(c => c.activityId === a.id)) throw new PlanError("Mỗi hoạt động cần khoản chi; chưa biết giá phải để null");
  if (input.destinationPlace) for (const item of [...activities,...accommodations]) {
    if (item.place && placeDistance(input.destinationPlace,item.place) > (item.place.kind==='lodging'?20000:5000)) throw new PlanError('Địa điểm vượt bán kính cho phép: lưu trú 20 km, ăn uống/tham quan 5 km.');
  }
  return { input, activities, accommodations, costs };
}
export function quantities(c: PlanCost, input: GroupInput) { return c.unitType === "person" ? input.groupSize : c.unitType === "adult" ? input.adults : c.unitType === "child" ? input.children : c.quantity; }
export function calculatePlan(plan: GroupPlan) {
  const categories = { food: 0, sightseeing: 0, transport: 0, other: 0, accommodation: 0 };
  const days: Record<string, number> = {}, activityTotals: Record<string, number> = {}, hotelTotals: Record<string, number> = {};
  const costTotals: Record<string, number | null> = {}, roomTotals: Record<string, (number | null)[]> = {};
  let unknown = 0;
  const add = (day: string, total: number) => { days[day] = (days[day] ?? 0) + total; };
  for (const a of plan.activities) { days[a.start.slice(0, 10)] ??= 0; activityTotals[a.id] = 0; }
  for (const c of plan.costs) {
    costTotals[c.id] = c.unitPrice === null ? null : c.unitPrice * quantities(c, plan.input);
    if (c.unitPrice === null) { unknown++; continue; }
    const total = c.unitPrice * quantities(c, plan.input);
    categories[c.category] += total; activityTotals[c.activityId] = (activityTotals[c.activityId] ?? 0) + total;
    add(plan.activities.find(a => a.id === c.activityId)!.start.slice(0, 10), total);
  }
  for (const a of plan.accommodations) {
    roomTotals[a.id] = a.rooms.map(r => r.nightlyPrice === null ? null : r.nightlyPrice * r.quantity * nightsBetween(a.checkIn, a.checkOut));
    let total = 0;
    for (const r of a.rooms) { if (r.nightlyPrice === null) unknown++; else total += r.nightlyPrice * r.quantity * nightsBetween(a.checkIn, a.checkOut); }
    hotelTotals[a.id] = total; categories.accommodation += total; add(a.checkIn.slice(0, 10), total);
    const checkin = plan.activities.find(item => item.kind === "checkin" && item.accommodationId === a.id);
    if (checkin) activityTotals[checkin.id] = total;
  }
  const total = Object.values(categories).reduce((a, b) => a + b, 0);
  if (!Number.isSafeInteger(total)) throw new PlanError("Tổng chi phí quá lớn");
  return { categories, days, activityTotals, hotelTotals, costTotals, roomTotals, total, perPerson: total / plan.input.groupSize, unknown,
    remaining: plan.input.budget === null ? null : plan.input.budget - total };
}
export function planDiff(before: GroupPlan, after: GroupPlan) {
  const changed = after.activities.filter(a => JSON.stringify(a) !== JSON.stringify(before.activities.find(b => b.id === a.id))).map(a => a.id);
  const removed = before.activities.filter(a => !after.activities.some(b => b.id === a.id)).map(a => a.id);
  const added = after.activities.filter(a=>!before.activities.some(b=>b.id===a.id));
  const relocated = after.activities.filter(a=>{const b=before.activities.find(b=>b.id===a.id);return b && a.placeId!==b.placeId;});
  const rescheduled = after.activities.filter(a=>{const b=before.activities.find(b=>b.id===a.id);return b && (a.start!==b.start || a.end!==b.end);});
  return { added:added.map(a=>a.id), addedVisits:added.filter(a=>a.kind==='sightseeing').length, addedMeals:added.filter(a=>a.kind==='food').length, changedRestaurants:relocated.filter(a=>a.kind==='food').length, relocated:relocated.map(a=>a.id), rescheduled:rescheduled.map(a=>a.id), changed, removed, accommodationChanged: JSON.stringify(before.accommodations) !== JSON.stringify(after.accommodations), costsChanged: JSON.stringify(before.costs) !== JSON.stringify(after.costs), inputChanged: JSON.stringify(before.input) !== JSON.stringify(after.input), totalDelta: calculatePlan(after).total - calculatePlan(before).total };
}

// Straight-line distance only; never a claimed road distance or measured travel time.
export function placeDistance(a: {latitude:number;longitude:number}, b: {latitude:number;longitude:number}) {
  const r=Math.PI/180, h=Math.sin((b.latitude-a.latitude)*r/2)**2+Math.cos(a.latitude*r)*Math.cos(b.latitude*r)*Math.sin((b.longitude-a.longitude)*r/2)**2;
  return 12742000*Math.asin(Math.sqrt(Math.min(1,h)));
}
export const lodgingRadii = [5000,10000,15000,20000] as const;
export function nearbyCatalog(places: PlaceEvidence[], center: {latitude:number;longitude:number}) {
  const valid=places.filter(p=>Number.isFinite(p.latitude)&&Number.isFinite(p.longitude)&&placeDistance(center,p)<=(p.kind==='lodging'?20000:5000));
  const radius=lodgingRadii.find(r=>valid.some(p=>p.kind==='lodging'&&placeDistance(center,p)<=r));
  return valid.filter(p=>p.kind!=='lodging'||(radius!==undefined&&placeDistance(center,p)<=radius)).sort((a,b)=>placeDistance(center,a)-placeDistance(center,b)).filter((p,i,all)=>all.findIndex(q=>q.id===p.id)===i);
}
