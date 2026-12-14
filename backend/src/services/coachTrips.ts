
import { createHash } from "node:crypto";
import type {
  GroupInput,
  GroupPlan
} from "../../../shared/groupItinerary.mjs";
import { ItineraryError } from "./itineraryService.js";

export type { CoachLeg, CoachSelection } from '../../../shared/groupItinerary.mjs';
import { readCoachSelection, type CoachLeg, type CoachSelection } from '../../../shared/groupItinerary.mjs';
function fail(message:string):never { throw new ItineraryError(422,message,'COACH_SCHEDULE_INVALID'); }
export function parseCoachSelection(
  value: unknown,
  input: GroupInput
): CoachSelection | undefined {
  if (value == null) {
    return undefined;
  }

  const {outbound,inbound}=readCoachSelection(value)!;

  if (
    outbound.departureAt < input.start ||
    outbound.departureAt.slice(0, 10) !== input.start.slice(0, 10) ||
    inbound.arrivalAt > input.end ||
    inbound.arrivalAt.slice(0, 10) !== input.end.slice(0, 10) ||
    outbound.arrivalAt > inbound.departureAt
  ) {
    return fail(
      "Hai chuyến xe không phù hợp ngày giờ du lịch"
    );
  }

  return { outbound, inbound };
}

export function applyCoachSelection(
  plan: GroupPlan,
  selection: CoachSelection,
  rules: { outbound: boolean; inbound: boolean }
): GroupPlan {
  let activities = [...plan.activities].sort((a,b)=>a.start.localeCompare(b.start));
  let costs = [...plan.costs];

  const selected: Array<{
    leg: CoachLeg;
    isOutbound: boolean;
  }> = [];

  if (rules.outbound) {
    selected.push({
      leg: selection.outbound,
      isOutbound: true
    });
  }

  if (rules.inbound) {
    selected.push({
      leg: selection.inbound,
      isOutbound: false
    });
  }

  const selectedActivities = new Map<string, string>();
  for (const { leg, isOutbound } of selected) {
    const matches = activities.filter(a => a.kind === 'transport' && a.start === leg.departureAt && a.end === leg.arrivalAt);
    if (matches.length !== 1) {
      return fail(
        `Gemini chưa tạo đúng chuyến xe ${isOutbound ? 'chiều đi' : 'chiều về'} đã tìm được. ` +
        "Không thay bằng giờ xe tự đoán; hãy tạo lại lịch trình."
      );
    }
    const activity = matches[0]!;
    selectedActivities.set(activity.id, isOutbound ? 'outbound' : 'inbound');
  }

  // Gemini đôi khi thêm chuyến xe trung gian dù người dùng chỉ chọn xe khách
  // liên tỉnh hai chiều. Giữ đúng các chặng đã được tìm và loại chuyến thừa,
  // cùng khoản chi gắn với chúng; không làm thay đổi hoạt động khác.
  const discardedTransportIds = new Set(
    activities.filter(a => a.kind === 'transport' && !selectedActivities.has(a.id)).map(a => a.id)
  );
  if (discardedTransportIds.size) {
    activities = activities.filter(a => !discardedTransportIds.has(a.id));
    costs = costs.filter(c => !discardedTransportIds.has(c.activityId));
  }

  for (const { leg, isOutbound } of selected) {
    const activity = activities.find(a => a.kind === 'transport' && a.start === leg.departureAt && a.end === leg.arrivalAt);
    if (!activity) return fail('Không tìm thấy hoạt động tương ứng với chuyến xe đã chọn.');

    const activityId = activity.id;
    const direction = isOutbound ? "chiều đi" : "chiều về";

    const details = [
      `Nhà xe: ${leg.operator}`,
      `Điểm đón: ${leg.pickupName}`,
      `Địa chỉ đón: ${leg.pickupAddress}`,
      `Khởi hành: ${leg.departureAt}`,
      `Điểm trả: ${leg.dropoffName}`,
      `Địa chỉ trả: ${leg.dropoffAddress}`,
      `Giờ đến dự kiến: ${leg.arrivalAt}`,
      `Nguồn: ${leg.sourceUrl}`,
      "Lịch xe và chỗ trống cần xác nhận với nhà xe."
    ].join("\n").slice(0, 1000);

    activities = activities.map(a =>
      a.id === activityId
        ? {
            ...a,
            title: `Xe khách ${leg.operator} - ${direction}`
              .slice(0, 150),
            location: leg.pickupName.slice(0, 200),
            description:
              `Từ ${leg.pickupName} đến ${leg.dropoffName}`
                .slice(0, 1000),
            details
          }
        : a
    );

    const existingFare = costs.find(c=>c.activityId===activityId && c.id.includes('coach-fare-'));
    costs = costs.filter(
      c => c.activityId !== activityId
    );

    costs.push({
      id: existingFare?.id ?? `coach-fare-${activityId}`,
      activityId,
      category: "transport",
      label: `Vé xe khách ${leg.operator}`.slice(0, 150),
      unitType: "person",
      unitPrice: leg.fareVnd,
      quantity: plan.input.groupSize,
      capacity: 1,
      included: false,
      priceEvidence: {
        status: leg.fareVnd === null
          ? "unknown"
          : leg.checkedAt && leg.sourceUrl
            ? "verified"
            : "estimated",
        basis: leg.checkedAt && leg.sourceUrl
          ? `Giá được tìm thấy trên nguồn công khai ${leg.sourceUrl}; kiểm tra lúc ${leg.checkedAt}. Lịch công bố không đồng nghĩa còn chỗ, cần xác nhận với nhà xe.`
          : "Giá tham khảo do người dùng/nguồn nhập cung cấp; chưa xác minh trực tiếp với nhà xe." ,
        ...(leg.checkedAt ? { checkedAt: leg.checkedAt } : {}),
        ...(leg.sourceUrl ? { sourceUrl: leg.sourceUrl } : {})
      }
    });
  }

  return {
    ...plan,
    activities,
    costs
  };
}

export interface CoachCandidate {
  leg: CoachLeg;
  status: 'published_schedule' | 'date_confirmed';
  checkedAt: string;
  pickupDistanceKm?: number;
}
export interface CoachScheduleResult {
  status: string;
  outbound: CoachCandidate[];
  inbound: CoachCandidate[];
  provider?: string;
  checkedAt?: string;
}
export interface CoachScheduleProvider {
  search(input: GroupInput): Promise<{ outbound: CoachCandidate[]; inbound: CoachCandidate[] }>;
}

const searchCache = new Map<string, { expiresAt: number; value: CoachScheduleResult }>();
const SEARCH_CACHE_MS = 10 * 60 * 1000;
const safeUrl = (value: unknown): string | null => {
  if (typeof value !== 'string' || value.length > 300) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password) return null;
    url.hash = '';
    return url.toString();
  } catch { return null; }
};
const canonicalUrl = (value: string) => {
  try { const url = new URL(value); url.hash = ''; return url.toString(); } catch { return ''; }
};
const textValue = (value: unknown, max: number): string | null =>
  typeof value === 'string' && value.trim().length > 0 && value.trim().length <= max ? value.trim() : null;

function groundedWebUrls(candidate: Record<string, unknown>): Set<string> {
  const metadata = candidate.groundingMetadata;
  if (!metadata || typeof metadata !== 'object') return new Set();
  const chunks = (metadata as Record<string, unknown>).groundingChunks;
  if (!Array.isArray(chunks)) return new Set();
  const urls = new Set<string>();
  for (const chunk of chunks) {
    if (!chunk || typeof chunk !== 'object') continue;
    const web = (chunk as Record<string, unknown>).web;
    if (!web || typeof web !== 'object') continue;
    const uri = safeUrl((web as Record<string, unknown>).uri);
    if (uri) urls.add(canonicalUrl(uri));
  }
  return urls;
}

function parseSearchJson(text: string): Record<string, unknown> {
  const cleaned = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  const first = cleaned.indexOf('{'), last = cleaned.lastIndexOf('}');
  if (first < 0 || last <= first) throw new ItineraryError(502, 'Google Search không trả dữ liệu chuyến xe có cấu trúc.', 'COACH_SEARCH_INVALID');
  let parsed: unknown;
  try { parsed = JSON.parse(cleaned.slice(first, last + 1)); }
  catch { throw new ItineraryError(502, 'Không đọc được kết quả tìm kiếm chuyến xe.', 'COACH_SEARCH_INVALID'); }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new ItineraryError(502, 'Kết quả tìm kiếm chuyến xe không hợp lệ.', 'COACH_SEARCH_INVALID');
  return parsed as Record<string, unknown>;
}

function validGroundedLeg(raw: unknown, urls: Set<string>, direction: 'outbound' | 'inbound', input: GroupInput, checkedAt: string): CoachCandidate | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const v = raw as Record<string, unknown>;
  const operator = textValue(v.operator, 150);
  const pickupName = textValue(v.pickupName, 150);
  const pickupAddress = textValue(v.pickupAddress, 300);
  const dropoffName = textValue(v.dropoffName, 150);
  const dropoffAddress = textValue(v.dropoffAddress, 300);
  const departureAt = textValue(v.departureAt, 16);
  const arrivalAt = textValue(v.arrivalAt, 16);
  const sourceUrlRaw = safeUrl(v.sourceUrl);
  if (!operator || !pickupName || !pickupAddress || !dropoffName || !dropoffAddress || !departureAt || !arrivalAt || !sourceUrlRaw) return null;
  if (!urls.has(canonicalUrl(sourceUrlRaw))) return null;
  const dateTime = /^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d$/;
  if (!dateTime.test(departureAt) || !dateTime.test(arrivalAt) || departureAt >= arrivalAt) return null;
  const validLocalDate = (value: string) => { const parsed = Date.parse(`${value}:00Z`); return Number.isFinite(parsed) && new Date(parsed).toISOString().slice(0, 16) === value; };
  if (!validLocalDate(departureAt) || !validLocalDate(arrivalAt)) return null;
  const durationMs = Date.parse(`${arrivalAt}:00Z`) - Date.parse(`${departureAt}:00Z`);
  if (!Number.isFinite(durationMs) || durationMs <= 0 || durationMs > 48 * 60 * 60 * 1000) return null;
  const startDay = input.start.slice(0, 10), endDay = input.end.slice(0, 10);
  // The first leg must leave on the user's selected start date. The return leg
  // must bring the traveller home on or before the selected end date.
  if (direction === 'outbound' && departureAt.slice(0, 10) !== startDay) return null;
  if (direction === 'inbound' && arrivalAt.slice(0, 10) !== endDay) return null;
  if (departureAt < input.start || arrivalAt > input.end) return null;
  const fareRaw = v.fareVnd;
  const fareVnd = fareRaw === null || fareRaw === undefined || fareRaw === ''
    ? null
    : typeof fareRaw === 'number' && Number.isSafeInteger(fareRaw) && fareRaw > 0 && fareRaw <= 5_000_000
      ? fareRaw
      : typeof fareRaw === 'string' && /^[0-9., ]+$/.test(fareRaw)
        ? Number(fareRaw.replace(/[., ]/g, ''))
        : NaN;
  if (fareVnd !== null && (!Number.isSafeInteger(fareVnd) || fareVnd <= 0 || fareVnd > 5_000_000)) return null;
  const leg: CoachLeg = {
    operator, pickupName, pickupAddress, dropoffName, dropoffAddress,
    departureAt, arrivalAt, fareVnd, sourceUrl: sourceUrlRaw,
    checkedAt, scheduleStatus: 'published_schedule'
  };
  return { leg, status: 'published_schedule', checkedAt };
}

export function filterGroundedCoachSearch(
  raw: unknown,
  groundedUrls: Iterable<string>,
  input: GroupInput,
  checkedAt = new Date().toISOString()
): CoachScheduleResult {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new ItineraryError(502, 'Kết quả tìm kiếm chuyến xe không hợp lệ.', 'COACH_SEARCH_INVALID');
  const data = raw as Record<string, unknown>;
  const urls = new Set([...groundedUrls].map(canonicalUrl).filter(Boolean));
  const outboundRaw = Array.isArray(data.outbound) ? data.outbound : [];
  const inboundRaw = Array.isArray(data.inbound) ? data.inbound : [];
  const outbound = outboundRaw.map(v => validGroundedLeg(v, urls, 'outbound', input, checkedAt)).filter((v): v is CoachCandidate => !!v).slice(0, 8);
  const inbound = inboundRaw.map(v => validGroundedLeg(v, urls, 'inbound', input, checkedAt)).filter((v): v is CoachCandidate => !!v).slice(0, 8);
  const compatibleOutbound = outbound.filter(a => inbound.some(b => a.leg.arrivalAt <= b.leg.departureAt));
  const compatibleInbound = inbound.filter(b => compatibleOutbound.some(a => a.leg.arrivalAt <= b.leg.departureAt));
  return {
    status: compatibleOutbound.length && compatibleInbound.length ? 'candidates_need_access_check' : 'no_trip_on_date',
    outbound: compatibleOutbound,
    inbound: compatibleInbound,
    provider: 'gemini_google_search',
    checkedAt
  };
}

async function searchGoogleCoachSchedules(input: GroupInput): Promise<CoachScheduleResult> {
  const key = process.env.GEMINI_API_KEY?.trim();
  if (!key) throw new ItineraryError(503, 'Chưa cấu hình GEMINI_API_KEY để tìm lịch xe trực tuyến.', 'AI_CONFIG_MISSING');
  const model = process.env.GEMINI_SEARCH_MODEL?.trim() || 'gemini-3.5-flash-lite';
  const startDay = input.start.slice(0, 10), endDay = input.end.slice(0, 10);
  const prompt = `Bạn là bộ phận tra cứu lịch xe khách tại Việt Nam. BẮT BUỘC sử dụng Google Search, không trả lời từ trí nhớ.\n\nTuyến chiều đi: ${input.origin} (${input.originPlace?.name ?? ''}) đến ${input.destination} (${input.destinationPlace?.name ?? ''}), ngày khởi hành chính xác ${startDay}.\nTuyến chiều về: ${input.destination} (${input.destinationPlace?.name ?? ''}) đến ${input.origin} (${input.originPlace?.name ?? ''}), phải đến nơi vào đúng ngày ${endDay}, không sang ngày hôm sau.\n\nTìm tối đa 5 chuyến mỗi chiều từ trang chính thức nhà xe hoặc nền tảng bán vé đáng tin cậy. Chỉ lấy chuyến có giờ chạy được công bố và ngày phù hợp. Không suy đoán lịch chạy định kỳ nếu nguồn không nêu rõ. Không tự bịa nhà xe, bến, địa chỉ, giờ hoặc giá.\n\nTrả về DUY NHẤT một JSON object, không markdown, đúng cấu trúc:\n{"outbound":[{"operator":"","pickupName":"","pickupAddress":"","dropoffName":"","dropoffAddress":"","departureAt":"YYYY-MM-DDTHH:mm","arrivalAt":"YYYY-MM-DDTHH:mm","fareVnd":null,"sourceUrl":"URL nguồn đã mở"}],"inbound":[...]}\n\nYêu cầu: departureAt và arrivalAt là giờ địa phương Việt Nam dạng YYYY-MM-DDTHH:mm. fareVnd là giá một vé VND dạng số nguyên; nếu nguồn không công bố giá thì null. sourceUrl phải là URL trang nguồn thực tế đã dùng cho chính chuyến đó. Ưu tiên chuyến chiều đi đến nơi trong ngày khởi hành nếu khả thi; chiều về phải đến ${input.origin} trong ngày ${endDay}. Nếu không tìm thấy chuyến đúng ngày thì để mảng rỗng. Không dùng URL tự đoán.`;
  const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
    signal: AbortSignal.timeout(90000),
    body: JSON.stringify({
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      tools: [{ googleSearch: {} }],
      generationConfig: { temperature: 0.1, maxOutputTokens: 5000 }
    })
  });
  if (!response.ok) {
    const status = response.status;
    if (status === 429) throw new ItineraryError(503, 'Google Search của Gemini đang hết quota hoặc chưa được bật cho gói API hiện tại. Kiểm tra billing/Paid Tier và hạn mức Search Grounding.', 'COACH_SEARCH_QUOTA');
    if (status === 403) throw new ItineraryError(503, 'API key hiện tại không có quyền dùng Google Search Grounding. Kiểm tra quyền dự án Gemini và billing.', 'COACH_SEARCH_FORBIDDEN');
    if (status === 400 || status === 404) throw new ItineraryError(503, `Model ${model} không hỗ trợ hoặc không chấp nhận Google Search Grounding (HTTP ${status}). Hãy cấu hình GEMINI_SEARCH_MODEL phù hợp.`, 'COACH_SEARCH_UNSUPPORTED');
    throw new ItineraryError(502, `Không tra cứu được chuyến xe từ Google Search (HTTP ${status}).`, 'COACH_SEARCH_PROVIDER_ERROR');
  }
  const payload: unknown = await response.json();
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) throw new ItineraryError(502, 'Gemini trả phản hồi tìm kiếm không hợp lệ.', 'COACH_SEARCH_INVALID');
  const root = payload as Record<string, unknown>;
  const candidates = Array.isArray(root.candidates) ? root.candidates : [];
  const candidate = candidates[0];
  if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) throw new ItineraryError(502, 'Google Search không trả kết quả chuyến xe.', 'COACH_SEARCH_NO_RESULTS');
  const c = candidate as Record<string, unknown>;
  if (c.finishReason !== 'STOP') throw new ItineraryError(502, 'Kết quả tìm kiếm chuyến xe chưa hoàn tất.', 'COACH_SEARCH_INCOMPLETE');
  const content = c.content;
  const parts = content && typeof content === 'object' && !Array.isArray(content) ? (content as Record<string, unknown>).parts : null;
  const text = Array.isArray(parts) ? parts.map(part => part && typeof part === 'object' && typeof (part as Record<string, unknown>).text === 'string' ? (part as Record<string, unknown>).text as string : '').join('') : '';
  if (!text) throw new ItineraryError(502, 'Google Search không trả nội dung chuyến xe.', 'COACH_SEARCH_NO_RESULTS');
  const parsed = parseSearchJson(text);
  const groundedUrls = groundedWebUrls(c);
  if (!groundedUrls.size) throw new ItineraryError(502, 'Gemini không trả nguồn web đã grounding; từ chối dùng lịch xe chưa có nguồn kiểm chứng.', 'COACH_SEARCH_NO_GROUNDING');
  const result = filterGroundedCoachSearch(parsed, groundedUrls, input);
  if (result.status !== 'candidates_need_access_check') throw new ItineraryError(422, `Không tìm thấy cặp chuyến xe có nguồn web phù hợp từ ${startDay} đến ${endDay}. Hãy thử ngày khác hoặc chọn phương tiện khác.`, 'COACH_TRIPS_NOT_FOUND');
  return result;
}

export async function searchCoachSchedules(input: GroupInput, provider?: CoachScheduleProvider): Promise<CoachScheduleResult> {
  const cacheKey = createHash('sha256').update(JSON.stringify({ origin: input.origin, destination: input.destination, originPlaceId: input.originPlace?.id, destinationPlaceId: input.destinationPlace?.id, start: input.start, end: input.end })).digest('hex');
  const cached = searchCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) return cached.value;
  let imported: any;
  try { imported = provider ? { status: 'available', ...(await provider.search(input)) } : await (await import('./transportData.js')).searchImportedTransport(input); }
  catch (error) {
    console.warn('[COACH_IMPORTED_SEARCH_FAILED]', { reason: error instanceof Error ? error.name : 'unknown' });
    imported = { status: 'provider_error', outbound: [], inbound: [] };
  }
  if (imported?.status === 'candidates_need_access_check' && imported.outbound?.length && imported.inbound?.length) {
    const normalize = (rows: any[]) => rows.map(row => ({ ...row, leg: { ...row.leg, checkedAt: row.checkedAt, scheduleStatus: row.status } }));
    const value: CoachScheduleResult = { ...imported, outbound: normalize(imported.outbound), inbound: normalize(imported.inbound), provider: 'imported_timetable' };
    searchCache.set(cacheKey, { expiresAt: Date.now() + SEARCH_CACHE_MS, value });
    return value;
  }
  const live = await searchGoogleCoachSchedules(input);
  searchCache.set(cacheKey, { expiresAt: Date.now() + SEARCH_CACHE_MS, value: live });
  return live;
}

export function chooseBestCoachPair(result: CoachScheduleResult, input: GroupInput): CoachSelection {
  const pairs: Array<{ selection: CoachSelection; score: number }> = [];
  for (const outbound of result.outbound) for (const inbound of result.inbound) {
    const a = outbound.leg, b = inbound.leg;
    if (a.departureAt < input.start || a.arrivalAt > b.departureAt || b.arrivalAt > input.end) continue;
    const outHour = Number(a.departureAt.slice(11, 13));
    const returnHour = Number(b.departureAt.slice(11, 13));
    const outArrivalDayPenalty = a.arrivalAt.slice(0, 10) === input.start.slice(0, 10) ? 0 : 8;
    const unknownFarePenalty = (a.fareVnd === null ? 10 : 0) + (b.fareVnd === null ? 10 : 0);
    const score = Math.abs(outHour - 8) * 2 + Math.abs(returnHour - 16) + outArrivalDayPenalty + unknownFarePenalty;
    pairs.push({ selection: { outbound: a, inbound: b }, score });
  }
  pairs.sort((a, b) => a.score - b.score);
  if (!pairs.length) throw new ItineraryError(422, 'Có kết quả tìm kiếm nhưng chưa có cặp chuyến đi/về phù hợp thời gian. Không tự tạo giờ xe thay thế.', 'COACH_NO_COMPATIBLE_PAIR');
  return pairs[0]!.selection;
}

export async function autoSelectCoachSchedule(input: GroupInput): Promise<CoachSelection> {
  if (!input.origin || !input.destination || !input.start || !input.end) throw new ItineraryError(422, 'Thiếu tuyến hoặc ngày đi/ngày về để tìm chuyến xe.', 'COACH_SEARCH_INPUT_INVALID');
  const result = await searchCoachSchedules(input);
  const selected = chooseBestCoachPair(result, input);
  return parseCoachSelection(selected, input)!;
}
