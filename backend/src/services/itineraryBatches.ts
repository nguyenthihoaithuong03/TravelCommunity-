import { createHash } from "node:crypto";
import { parseGroupInput, validatePlan, type GroupInput, type GroupPlan, type PlaceEvidence, PlanError } from "../../../shared/groupItinerary.mjs";
import { ItineraryError, record } from "./itineraryService.js";
import { GeminiActivityDateError, requestGroupPlan, validateFeasibility, validateGenerated } from "./groupItineraryGemini.js";
import { requireConcretePlaces } from "./itineraryGrounding.js";
export function inputFromTrip(value: unknown, bounds: { start: string; end: string }) {
  if (!record(value)) throw new PlanError("Thiếu dữ liệu tạo lịch trình");
  // The user supplies dates only. The planner chooses feasible departure/return
  // times inside the full Vietnam-local calendar days; legacy time fields are ignored.
  return parseGroupInput({ ...value, start: `${bounds.start}T00:00`, end: `${bounds.end}T23:59`, coach: undefined }, bounds.start, bounds.end);
}
export function assertTripDates(plan: GroupPlan, bounds: { start: string; end: string }) {
  if (plan.input.start.slice(0,10) !== bounds.start || plan.input.end.slice(0,10) !== bounds.end) throw new PlanError("Ngày chuyến đi đã thay đổi. Tạo lại lịch trình theo ngày Trip hiện tại; không sửa ngày trong form AI.");
}
export function batchWindows(input: GroupInput) {
  const windows: { start: string; end: string }[] = [];
  let start = input.start;
  while (start < input.end) {
    const boundary = new Date(Date.parse(start.slice(0,10)) + 3 * 86400000).toISOString().slice(0,10) + 'T12:00';
    let end = boundary < input.end ? boundary : input.end;
    if (input.coach) {
      // Keep the outbound leg wholly inside the first segment. If it crosses
      // this boundary, extend the segment through its arrival.
      const outbound = input.coach.outbound;
      if (outbound.departureAt < end && outbound.arrivalAt > end) {
        end = outbound.arrivalAt;
      }

      // Keep the complete return day (breakfast, sightseeing, checkout,
      // packing and transfer to the station) inside the FINAL segment.
      // Split at noon on the PREVIOUS day, not midnight on the return date.
      // If we split at return-date 00:00, Gemini's date-only schema still
      // advertises that date as allowed; it may put checkout at 10:00 in the
      // preceding batch, which then fails the exact timestamp window check.
      // The noon split also preserves a continuous boundary between batches.
      const inbound = input.coach.inbound;
      if (end < input.end && inbound.departureAt > start && inbound.departureAt < end) {
        const returnDate = new Date(`${inbound.departureAt.slice(0, 10)}T00:00:00Z`);
        returnDate.setUTCDate(returnDate.getUTCDate() - 1);
        const finalSegmentStart = `${returnDate.toISOString().slice(0, 10)}T12:00`;
        if (finalSegmentStart > start) end = finalSegmentStart;
      }

      // Never split an overnight leg across two generated segments.
      if (inbound.departureAt < end && inbound.arrivalAt > end) {
        end = inbound.arrivalAt;
      }
    }
    windows.push({ start, end }); start = end;
  }
  return windows;
}
export function retainBoundaryTransports(
  plan: GroupPlan,
  rules: { outbound: boolean; inbound: boolean }
): GroupPlan {
  // Select boundary legs from transport activities only. Meals, rest and
  // hygiene may occur before departure or after arrival and must not cause
  // the real outbound/return coach activity to be removed.
  const transports = plan.activities
    .filter(activity => activity.kind === 'transport')
    .sort((a, b) => a.start.localeCompare(b.start));

  const keep = new Set<string>();

  if (rules.outbound && transports[0]) {
    keep.add(transports[0].id);
  }

  const lastTransport = transports.at(-1);
  if (rules.inbound && lastTransport) {
    keep.add(lastTransport.id);
  }

  const removed = new Set(
    plan.activities
      .filter(a => a.kind === 'transport' && !keep.has(a.id))
      .map(a => a.id)
  );

  if (!removed.size) return plan;

  return {
    ...plan,
    activities: plan.activities.filter(a => !removed.has(a.id)),
    costs: plan.costs.filter(c => !removed.has(c.activityId))
  };
}

interface Job { expires: number; plans: GroupPlan[]; busy: boolean }
const jobs = new Map<string, Job>();
export async function generateBatch(userId: string, tripId: string, input: GroupInput, fresh: boolean, suppliedCatalog?: PlaceEvidence[]) {
  const key = createHash('sha256').update(JSON.stringify({ userId, tripId, input })).digest('hex');
  const now = Date.now(); for (const [id, job] of jobs) if (!job.busy && job.expires < now) jobs.delete(id);
  let job = jobs.get(key);
  if (fresh && job && !job.busy) { jobs.delete(key); job = undefined; }
  if (!job) { if (jobs.size >= 100) throw new PlanError("Máy chủ đang bận, vui lòng thử lại sau"); job = { expires: now + 1800000, plans: [], busy: false }; jobs.set(key, job); }
  if (job.busy) throw new PlanError("Đợt tạo này đang xử lý");
  const windows = batchWindows(input);
  if (job.plans.length < windows.length) {
    job.busy = true;
    try {
      const index = job.plans.length, window = windows[index]!;
      const partInput = { ...input, ...window, selectedPlaceIds: (input.selectedPlaceIds ?? []).filter((_, position) => position % windows.length === index) };
      const request = (correction = '') => requestGroupPlan(partInput, { start: window.start.slice(0,10), end: window.end.slice(0,10) }, undefined,
        ` Earlier meal venues (avoid needless repeats): ${JSON.stringify(job.plans.flatMap(p=>p.activities.filter(a=>a.kind==='food').map(a=>({placeId:a.placeId,time:a.start}))))}. ${correction} Segment ${index + 1}/${windows.length} of one continuous trip. Exact window ${window.start} to ${window.end}; no activity may extend outside it. Do not create transport at segment boundaries. Only include the actual outbound or final return journey when required. Full origin ${input.origin}, destination ${input.destination}. ${index === 0 ? 'Outbound travel from origin.' : 'Group is ALREADY at destination; do not repeat outbound journey.'} ${index === windows.length - 1 ? 'End with return travel to original origin.' : 'Do NOT return to original origin; finish local activities/checkout within the segment. Do not invent a transfer just to end this segment.'} Segment boundaries are noon for checkout/checkin continuity. Budget is for full trip, allocate roughly ${(Date.parse(window.end + ':00Z') - Date.parse(window.start + ':00Z')) / (Date.parse(input.end + ':00Z') - Date.parse(input.start + ':00Z'))} of it here. Last accommodation area: ${job.plans.at(-1)?.accommodations.at(-1)?.area ?? 'not selected'}.`, suppliedCatalog, {outbound:index===0,inbound:index===windows.length-1});
      let plan: GroupPlan;
      try { plan=await request(); }
      catch(error) {
        if (!(error instanceof GeminiActivityDateError)) throw error;
        console.warn('[ITINERARY_BATCH_REGENERATE]', {index, start:window.start,end:window.end,attempt:2,limit:2,reason:'invalid activity dates'});

const allowedDays: string[] = [];

for (
  let d = Date.parse(window.start.slice(0, 10));
  d <= Date.parse(window.end.slice(0, 10));
  d += 86400000
) {
  allowedDays.push(new Date(d).toISOString().slice(0, 10));
}

plan = await request(`
The previous Gemini response contained invalid activity dates.

STRICT RETRY RULES:
- Only use these dates: ${allowedDays.join(", ")}.
- Earliest allowed time: ${window.start}.
- Latest allowed time: ${window.end}.
- Every activity must satisfy start < end.
- Meals, sightseeing and local activities must normally
  start and end on the same calendar date.
- Overnight activities must use consecutive valid dates.
- Never reuse the invalid timestamps.
- Check every start/end before returning JSON.
- Regenerate only this rejected batch.
`);
      }
      plan = retainBoundaryTransports(plan, {
        outbound: index === 0,
        inbound: index === windows.length - 1
      });
      requireConcretePlaces(plan);
      const prefix = `batch${index}-`;
      job.plans.push({ ...plan, activities: plan.activities.map(a => ({ ...a, id: prefix+a.id, accommodationId: a.accommodationId ? prefix+a.accommodationId : '' })), costs: plan.costs.map(c => ({ ...c, id: prefix+c.id, activityId: prefix+c.activityId })), accommodations: plan.accommodations.map(h => ({ ...h, id: prefix+h.id })) });
      job.expires = Date.now() + 1800000;
    } finally { job.busy = false; }
  }
  if (job.plans.length < windows.length) return { pending: true as const, completedBatches: job.plans.length, totalBatches: windows.length };
  try {
  const cleanedPlans = job.plans.map((p, i) =>
    retainBoundaryTransports(p, {
      outbound: i === 0,
      inbound: i === windows.length - 1
    })
  );

  const plan = validatePlan({
    input,
    activities: cleanedPlans.flatMap(p => p.activities),
    costs: cleanedPlans.flatMap(p => p.costs),
    accommodations: cleanedPlans.flatMap(p => p.accommodations)
  }, input.start.slice(0,10), input.end.slice(0,10));
  const transportCount = plan.activities.filter(
    a => a.kind === 'transport'
  ).length;

  if (transportCount !== 2) {
    throw new ItineraryError(
      422,
      'Toàn chuyến phải có đúng 2 chặng: xuất phát và trở về.',
      'AI_PLAN_INVALID'
    );
  }

  validateGenerated(plan);
  validateFeasibility(plan);
  requireConcretePlaces(plan);
  return { pending: false as const, plan };
  } catch (error) {
    // A segment can pass locally but fail full-trip coverage/merge validation.
    // Keep completed earlier segments, but let an explicit retry replace the final one.
    // Do not automatically spend another Gemini request or cache an invalid completed job.
    job.plans.pop();
    if (error instanceof PlanError) throw new ItineraryError(422, `Ghép lịch trình chưa hợp lệ: ${error.message}`, 'AI_PLAN_INVALID');
    throw error;
  }
}
