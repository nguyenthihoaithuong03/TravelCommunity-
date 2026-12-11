import { logTimeFailure, localTime, placeDistance, PlanError, type GroupInput, type Kind, type PlaceEvidence } from '../../../shared/groupItinerary.mjs';
import { record } from './itineraryService.js';

const text = (v: unknown, max: number, fallback = '') => typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : fallback;
const rows = (v: unknown, label: string): Record<string, unknown>[] => {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v) || !v.every(record)) throw new PlanError(`${label}: cần danh sách đối tượng`);
  return v;
};
const integer = (v: unknown, fallback: number) => v === undefined || v === null || v === '' ? fallback : typeof v === 'string' && /^\d+$/.test(v) ? Number(v) : v;
const aliases: Record<string, Kind> = { food: 'food', meal: 'food', breakfast: 'food', lunch: 'food', dinner: 'food', sightseeing: 'sightseeing', visit: 'sightseeing', transport: 'transport', travel: 'transport', other: 'other', checkin: 'checkin', check_in: 'checkin', checkout: 'checkout', check_out: 'checkout', rest: 'rest', sleep: 'rest' };
const millis = (s: string) => Date.parse(s + ':00Z');
const stamp = (n: number) => new Date(n).toISOString().slice(0,16);
function time(v: unknown) {
  // Only local Vietnam timestamps; do not silently discard another timezone/seconds.
  if (typeof v !== 'string') return localTime(v);
  const s=v.trim().replace(' ','T');
  const match=/^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2})(?::00)?(?:\+07:00)?$/.exec(s);
  return localTime(match?.[1] ?? s);
}

export function transferEstimate(from: {latitude:number;longitude:number}, to: {latitude:number;longitude:number}, transport: string) {
  const straightLineKm=placeDistance(from,to)/1000;
  const assumedSpeedKmh=/đi bộ|walking|walk/i.test(transport)?4:/xe đạp|cycling|bicycle/i.test(transport)?12:30;
  return {straightLineKm,assumedSpeedKmh,estimatedMinutes:Math.ceil(straightLineKm*1.5/assumedSpeedKmh*60+10)};
}

export class LodgingScheduleConflict extends PlanError {
  constructor(public activityId: string, public nextId: string | undefined, public day: string,
    public minimumMinutes: number, public tripEnd: string, message: string) { super(message); }
}

/** Repair representation/redundancy, never invent missing visits, travel time, places or prices. */
export function normalizeGroupItinerary(value: unknown, input: GroupInput, scope = 'all', lockedIds: string[] = [], _catalog: PlaceEvidence[] = []) {
  if (!record(value)) throw new PlanError('Gemini chưa trả đối tượng lịch trình');
  const activityRefs = new Map<string, string>(), hotelRefs = new Map<string, string>();
  function identifier(v: unknown, index: number, prefix: string, refs: Map<string,string>) {
    const original = typeof v === 'string' || typeof v === 'number' ? String(v).trim() : '';
    if (original && refs.has(original)) throw new PlanError(`${prefix}: ID trùng, không xác định được tham chiếu`);
    const id = /^[\w-]{1,60}$/.test(original) ? original : `${prefix}-${index}`;
    if ([...refs.values()].includes(id)) throw new PlanError(`${prefix}: ID sau chuẩn hóa bị trùng`);
    refs.set(original || `__missing-${index}`, id);
    return id;
  }
  const hotels: (Record<string, unknown> & { id: string })[] = rows(value.accommodations, 'Lưu trú').map((h, i) => ({ ...h, id: identifier(h.id, i, 'hotel', hotelRefs) }));
  const activities = rows(value.activities, 'Hoạt động').map((a, i) => {
    const id = identifier(a.id, i, 'activity', activityRefs);
    const kind = aliases[text(a.kind, 40).toLowerCase().replace(/-/g, '_')];
    if (!kind) throw new PlanError(`Hoạt động ${i+1}: loại không nhận diện được`);
    let start: string, end: string;
    try { start=time(a.start); end=time(a.end); }
    catch (error) { logTimeFailure('normalize.timestamp', id, a.start, a.end, 'invalid Vietnam local timestamp; expected YYYY-MM-DDTHH:mm (optional zero seconds/+07:00)'); throw error; }
    return { ...a, id, kind, start, end, title: text(a.title,150,'Hoạt động dự kiến'), location: text(a.location,200,'Chưa xác minh địa điểm'), description: text(a.description,1000), details: text(a.details,1000), placeId: text(a.placeId,80), accommodationId: hotelRefs.get(text(a.accommodationId,200)) ?? text(a.accommodationId,80) };
  }).sort((a,b) => a.start.localeCompare(b.start));
  const mutable = (a: typeof activities[number]) => !lockedIds.includes(a.id) && (scope === 'all' || a.start.startsWith(scope));

  // Keep the initial outbound and final return legs.
  // Remove unlocked intermediate transport activities
  // for a complete itinerary.
  const discardedTransportIds = new Set<string>();

  if (
    scope === 'all' &&
    activities.length >= 2 &&
    activities[0]?.kind === 'transport' &&
    activities[activities.length - 1]?.kind === 'transport'
  ) {
    for (let i = activities.length - 2; i > 0; i--) {
      const activity = activities[i]!;

      if (
        activity.kind === 'transport' &&
        !lockedIds.includes(activity.id)
      ) {
        discardedTransportIds.add(activity.id);
        activities.splice(i, 1);
      }
    }
  }


  for (let i=0;i<activities.length;i++) {
    const a = activities[i]!, previous = activities[i-1], next = activities[i+1];
    if (a.end <= a.start) logTimeFailure('normalize.interval', a.id, a.start, a.end, 'end <= start; cannot infer overnight date or duration safely');
    if (a.end <= a.start) throw new PlanError(`${a.id}: giờ kết thúc phải sau giờ bắt đầu`);
    const originalStart=a.start, originalEnd=a.end;
    // Only trim rest at an existing boundary.
    if (a.kind === 'rest' && mutable(a)) {
      const start = [a.start, input.start, previous?.end ?? a.start].sort().at(-1)!;
      const end = [a.end, input.end, next?.start ?? a.end].sort()[0]!;
      if (end > start && (start !== a.start || end !== a.end)) {
        a.start = start; a.end = end;
        a.details = text(`${a.details} (Thu gọn thời gian nghỉ theo các hoạt động liền kề.)`,1000);
      }
    }
    if (previous && previous.end > a.start && mutable(a) && ['food','sightseeing','other'].includes(a.kind)) {
      const shift = millis(previous.end)-millis(a.start), end = stamp(millis(a.end)+shift);
      if (shift <= 30*60000 && end <= input.end && (!next || end <= next.start) && end.slice(0,10) === a.end.slice(0,10)) {
        a.start = previous.end; a.end = end;
        a.details = text(`${a.details} (Dời lịch dự kiến ${shift/60000} phút để tránh trùng; cần xác nhận giờ hoạt động.)`,1000);
      }
    }
    if (a.start < input.start || a.end > input.end || (previous && a.start < previous.end)) {
      const reasons=[a.start<input.start?`bắt đầu trước giới hạn ${input.start}`:'',a.end>input.end?`kết thúc sau giới hạn ${input.end}`:'',previous && a.start<previous.end?`chồng với ${previous.id} (${previous.start} → ${previous.end})`:'',!mutable(a)?'hoạt động bị khóa/ngoài phạm vi sửa':''].filter(Boolean);
      console.warn('[ITINERARY_TIME_CONFLICT]',{id:a.id,originalStart,originalEnd,start:a.start,end:a.end,windowStart:input.start,windowEnd:input.end,previousId:previous?.id,nextId:next?.id,reasons});
      throw new PlanError(`${a.id}: ${reasons.join('; ')}; thời gian ${originalStart} → ${originalEnd}; không thể điều chỉnh an toàn (giữ thời lượng, dời tối đa 30 phút, không đổi ngày hoặc lấn hoạt động kế tiếp).`);
    }
  }

  // Tự liên kết nhận/trả phòng nếu chỉ có một khách sạn
  // và mỗi loại hoạt động chỉ có một ứng viên rõ ràng.
  if (hotels.length === 1) {
    const hotel = hotels[0]!;

    for (const kind of ["checkin", "checkout"] as const) {
      const linked = activities.filter(
        a => a.kind === kind && a.accommodationId === hotel.id
      );

      const unlinked = activities.filter(
        a => a.kind === kind && !a.accommodationId
      );

      if (linked.length === 0 && unlinked.length === 1) {
        const candidate = unlinked[0]!;
        const expected = kind === "checkin"
          ? hotel.checkIn
          : hotel.checkOut;
        const actual = kind === "checkin"
          ? candidate.start
          : candidate.end;

        if (
          typeof expected === "string" &&
          expected.slice(0, 10) === actual.slice(0, 10)
        ) {
          candidate.accommodationId = hotel.id;
        }
      }
    }
  }
  const accommodations = hotels.map(h => {
    const checkin = activities.filter(a=>a.kind==='checkin' && a.accommodationId===h.id), checkout = activities.filter(a=>a.kind==='checkout' && a.accommodationId===h.id);

if (checkin.length !== 1 || checkout.length !== 1) {
  console.log('[KIEM_TRA_KHACH_SAN]', {
    hotelId: h.id,
    hotelCheckIn: h.checkIn,
    hotelCheckOut: h.checkOut,
    activities: activities
      .filter(a => a.kind === 'checkin' || a.kind === 'checkout')
      .map(a => ({
        id: a.id,
        kind: a.kind,
        accommodationId: a.accommodationId,
        start: a.start,
        end: a.end
      }))
  });
}

if (checkin.length !== 1 || checkout.length !== 1) {
  console.error("[ACCOMMODATION_LINK_ERROR]", {
    hotelId: h.id,
    checkinCount: checkin.length,
    checkoutCount: checkout.length,
    activities: activities
      .filter(a => a.kind === "checkin" || a.kind === "checkout")
      .map(a => ({
        id: a.id,
        kind: a.kind,
        accommodationId: a.accommodationId,
        start: a.start,
        end: a.end
      }))
  });

  throw new PlanError(
    `${h.id}: cần đúng một hoạt động nhận và trả phòng ` +
    `(hiện có ${checkin.length} nhận phòng, ${checkout.length} trả phòng)`
  );
}
    for (const [raw, activity, edge] of [[h.checkIn,checkin[0]!,'start'],[h.checkOut,checkout[0]!,'end']] as const) {
      if (!raw) continue; // Explicit activity already supplies the timestamp.
      const linked=activity[edge];
      const rawDate=typeof raw==='string' && /^\d{4}-\d{2}-\d{2}$/.test(raw.trim()) ? raw.trim() : time(raw);
      // A checkout spanning midnight may have been summarized using its start.
      // Accept that exact existing endpoint, not arbitrary conflicting dates.
      if (rawDate.slice(0,10)!==linked.slice(0,10) && rawDate!==activity.start && rawDate!==activity.end)
        throw new PlanError(`${h.id}: ngày lưu trú ${rawDate} khác hoạt động ${activity.id} (${activity.start} → ${activity.end}); không tự đổi ngày`);
    }
    return { ...h, name:text(h.name,150,'Lưu trú chưa xác minh'), address:text(h.address,250), area:text(h.area,200,'Chưa xác minh khu vực'), placeId:text(h.placeId,80), checkIn:checkin[0]!.start, checkOut:checkout[0]!.end, breakfastIncluded:false,
      rooms:rows(h.rooms,'Phòng').map(r=>({...r,name:text(r.name,100,'Phòng dự kiến'),capacity:integer(r.capacity,0),quantity:integer(r.quantity,0),guests:integer(r.guests,0),nightlyPrice:r.nightlyPrice ?? null})) };
  });
  const costRefs = new Map<string,string>();
  const costs = rows(value.costs,'Chi phí').flatMap((c,i) => {

    const originalActivityId =
      activityRefs.get(text(c.activityId, 200)) ??
      text(c.activityId, 80);

    const activityId =
      
      originalActivityId;
    const activity = activities.find(a=>a.id===activityId);
    if (!activity) {
      if (discardedTransportIds.has(activityId)) return [];
      throw new PlanError(`Chi phí ${i+1}: không tìm thấy hoạt động cha`);
    }
    if (['checkin','checkout','rest'].includes(activity.kind)) return []; // No duplicate room costs.
    const unit = text(c.unitType,30).toLowerCase();
    const unitType = ['person','adult','child','shared','vehicle'].includes(unit) ? unit : 'shared';
    const category = unitType==='vehicle' ? 'transport' : ['food','sightseeing','transport','other'].includes(text(c.category,30).toLowerCase()) ? text(c.category,30).toLowerCase() : activity.kind;
    return [{ ...c, id:identifier(c.id,i,'cost',costRefs), activityId, category, label:text(c.label,150,'Chi phí chưa xác định'),unitType,unitPrice:c.unitPrice ?? null,quantity:integer(c.quantity,1),capacity:integer(c.capacity,0),included:false }];
  });
  for (const a of activities) if (['food','sightseeing','transport','other'].includes(a.kind) && !costs.some(c=>c.activityId===a.id)) {
    let id = `unknown-${a.id}`; while (costs.some(c=>c.id===id)) id = `u-${id}`;
    costs.push({id,activityId:a.id,category:a.kind,label:'Chi phí chưa xác định',unitType:'shared',unitPrice:null,quantity:1,capacity:0,included:false});
  }
  if (scope !== 'all') {
    const outside = rows(value.activities,'Hoạt động').filter(a => typeof a.start === 'string' && !a.start.startsWith(scope));
    const outsideIds = new Set(outside.map(a=>a.id));
    return { ...value, input, activities: [...outside, ...activities.filter(a=>a.start.startsWith(scope))], accommodations:value.accommodations,
      costs:[...rows(value.costs,'Chi phí').filter(c=>outsideIds.has(c.activityId)), ...costs.filter(c=>!outsideIds.has(c.activityId))] };
  }
  return { ...value, input, activities, accommodations, costs };
}
