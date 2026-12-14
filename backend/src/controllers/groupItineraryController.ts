import {autocompleteOrigin} from '../services/itineraryPlaceSelection.js';
import { applyCoachSelection, autoSelectCoachSchedule, parseCoachSelection, searchCoachSchedules } from '../services/coachTrips.js';
import { selectOriginPin, searchOriginAddress, routeOptions, lockedTripRoute, resolveTripPlace } from '../services/itineraryPlaceSelection.js';
import { assertTripDates, generateBatch, inputFromTrip } from "../services/itineraryBatches.js";
import { createHash, randomUUID } from "node:crypto";
import type { Response } from "express";
import mongoose from "mongoose";
import type { AuthRequest } from "../middlewares/authMiddleware.js";
import Trip, { type TripStatus } from "../models/Trip.js";
import TripActivity from "../models/TripActivity.js";
import AIItinerary, { type ChatEntry } from "../models/AIItinerary.js";
import ItinerarySave from "../models/ItinerarySave.js";
import { ItineraryError, record, vietnamDate } from "../services/itineraryService.js";
import { calculatePlan, tripParticipants, planDiff, PlanError, validatePlan, type GroupPlan } from "../../../shared/groupItinerary.mjs";
import { requestGroupPlan, validateGenerated } from "../services/groupItineraryGemini.js";
import { emitTripUpdated } from "../services/tripRealtime.js";
import { save as legacySave } from "./aiItineraryController.js";
import { groundDraft, loadItineraryPlaces, readablePlan, requireConcretePlaces } from "../services/itineraryGrounding.js";

const statuses: TripStatus[] = ["planning", "ongoing"];
const rates = new Map<string, { until: number; last: number; count: number; busy: boolean }>();
const hash = (s: string) => createHash("sha256").update(s).digest("hex");
function identity(req: AuthRequest) {
  if (!req.user?.userId) throw new ItineraryError(401, "Bạn chưa đăng nhập");
  if (typeof req.params.tripId !== "string" || !mongoose.isValidObjectId(req.params.tripId)) throw new ItineraryError(400, "Mã chuyến đi không hợp lệ");
  return { tripId: req.params.tripId, userId: req.user.userId };
}
const editFilter = (tripId: string, userId: string) => ({ _id: tripId, owner: userId, isActive: true, status: { $in: statuses } });
export function failure(res: Response, error: unknown) {
  if (error instanceof ItineraryError || error instanceof PlanError) return res.status(error instanceof ItineraryError ? error.status : 400).json({ success: false, message: error.message, code: error instanceof ItineraryError ? error.code : 'PLAN_INPUT_INVALID', ...(error instanceof ItineraryError && error.candidates ? { candidates: error.candidates } : {}) });
console.error("[GROUP_ITINERARY_ERROR]", error);  return res.status(500).json({ success: false, message: "Không thể hoàn tất; dữ liệu cũ được giữ nguyên. Vui lòng thử lại." });
}
export function throttle(userId: string) {
  const now = Date.now();
  for (const [key, value] of rates) if (!value.busy && value.until < now) rates.delete(key);
  const slot = rates.get(userId) ?? { until: now + 3600000, last: 0, count: 0, busy: false };

if (slot.busy) {
  throw new ItineraryError(
    429,
    "Một yêu cầu AI đang được xử lý."
  );
}

if (slot.count >= 20) {
  throw new ItineraryError(
    429,
    "Bạn đã đạt giới hạn 20 yêu cầu AI/giờ."
  );
}

if (now - slot.last < 5000) {
  throw new ItineraryError(
    429,
    "Vui lòng chờ 5 giây trước khi thử lại."
  );
}
  slot.busy = true; slot.count++; slot.last = now; rates.set(userId, slot);
  return () => { slot.busy = false; };
}
export async function generate(req: AuthRequest, res: Response) { return ai(req, res, false); }
export async function revise(req: AuthRequest, res: Response) { return ai(req, res, true); }
async function ai(req: AuthRequest, res: Response, revising: boolean) {
  let release: (() => void) | undefined;
  try {
    const { tripId, userId } = identity(req);
    const trip = await Trip.findOne(editFilter(tripId, userId));
    if (!trip) throw new ItineraryError(403, "Chỉ chủ chuyến đang hoạt động được chỉnh lịch trình");
    const body: unknown = req.body; if (!record(body)) throw new PlanError("Thiếu dữ liệu");
    const bounds = { start: vietnamDate(trip.startDate), end: vietnamDate(trip.endDate) };
    const route = await lockedTripRoute(revising && record(body.plan) ? body.plan.input : body.input, trip, revising);
    if (revising && record(body.plan)) body.plan.input = route;
    const catalog = revising ? await loadItineraryPlaces(String(route.destination), route.destinationPlace as import("../services/itineraryPlaceSelection.js").RoutePlace | undefined) : undefined;
    let current = revising ? validatePlan(groundDraft(body.plan, catalog ?? [], 'manual'), bounds.start, bounds.end) : null;
    if(current?.input.coach)current=applyCoachSelection(current,parseCoachSelection(current.input.coach,current.input)!,{outbound:true,inbound:true});
    if (current) assertTripDates(current, bounds);
    const input = current?.input ?? inputFromTrip({ ...route, ...tripParticipants(trip), destination: route.destinationPlace ? route.destination : trip.destination }, bounds);
    if(current)Object.assign(input,tripParticipants(trip));
    if (/xe khách|coach|bus/i.test(input.transport)) {
      input.coach=parseCoachSelection(input.coach,input);
    } else input.coach=undefined;
    const message = revising && typeof body.message === "string" ? body.message.trim() : "";
    if (revising && (!message || message.length > 2000)) throw new PlanError("Nhập yêu cầu sửa từ 1–2000 ký tự");
    const scope = typeof body.scope === "string" ? body.scope : "all";
    if (current && scope !== "all" && !current.activities.some(a => a.start.slice(0, 10) === scope)) throw new PlanError("Ngày cần sửa không hợp lệ");
    const lockedIds = Array.isArray(body.lockedIds) ? body.lockedIds.filter((v): v is string => typeof v === "string").slice(0, 140) : [];
    release = throttle(userId);
    if (!current) {
      if (/xe khách|coach|bus/i.test(input.transport) && !input.coach) {
        input.coach = await autoSelectCoachSchedule(input);
      }
      const batch = await generateBatch(userId, tripId, input, body.fresh === true);
      if (batch.pending) return res.json({ success: true, ...batch });
      return res.json({ success: true, pending: false, plan: batch.plan, totals: calculatePlan(batch.plan), revisionId: randomUUID(), diff: null });
    }
    const plan = await requestGroupPlan(input, bounds, { plan: current, message, scope, lockedIds }, '', catalog);
    requireConcretePlaces(plan, scope);
    return res.json({ success: true, plan, totals: calculatePlan(plan), revisionId: randomUUID(), diff: current ? planDiff(current, plan) : null });
  } catch (error) { return failure(res, error); } finally { release?.(); }
}
export async function preview(req: AuthRequest, res: Response) {
  try {
    const { tripId, userId } = identity(req); const trip = await Trip.findOne(editFilter(tripId, userId));
    if (!trip) throw new ItineraryError(403, "Không có quyền chỉnh lịch trình");
    const route = await lockedTripRoute(req.body?.plan?.input, trip, true);
    req.body.plan.input = route;
    let plan = validatePlan(groundDraft(req.body?.plan, await loadItineraryPlaces(String(route.destination), route.destinationPlace as import("../services/itineraryPlaceSelection.js").RoutePlace | undefined), 'manual'), vietnamDate(trip.startDate), vietnamDate(trip.endDate));
    if(plan.input.coach)plan=applyCoachSelection(plan,parseCoachSelection(plan.input.coach,plan.input)!,{outbound:true,inbound:true});
    assertTripDates(plan, { start: vietnamDate(trip.startDate), end: vietnamDate(trip.endDate) });
    return res.json({ success: true, plan, totals: calculatePlan(plan) });
  } catch (error) { return failure(res, error); }
}
export async function get(req: AuthRequest, res: Response) {
  try {
    const { tripId, userId } = identity(req);
    const trip = await Trip.findOne({ _id: tripId, isActive: true, $or: [{ owner: userId }, { members: userId }, { visibility: "public" }] });
    if (!trip) throw new ItineraryError(404, "Không tìm thấy chuyến đi hoặc không có quyền xem");
    const stored = await AIItinerary.findById(tripId);
    const manualCount = await TripActivity.countDocuments({ trip: tripId, isActive: true });
    const canEdit = trip.owner.toString() === userId && statuses.includes(trip.status);
    const plan = stored && !stored.archived ? readablePlan(stored.plan) : null;
    return res.json({ success: true, plan, revision: stored?.revision ?? 0,
      totals: plan ? calculatePlan(plan) : null, manualCount,
      chat: canEdit ? stored?.chat ?? [] : [], history: canEdit ? stored?.history.map(h => ({ ...h, snapshot: readablePlan(h.snapshot) })) ?? [] : [] });
  } catch (error) { return failure(res, error); }
}
export async function listSaved(req: AuthRequest, res: Response) {
  try {
    const userId = req.user?.userId;
    if (!userId) throw new ItineraryError(401, 'Bạn chưa đăng nhập');
    const trips = await Trip.find({ owner: userId, isActive: true }).select('title status coverImageUrl').lean();
    const byId = new Map(trips.map(t => [String(t._id), t]));
    const offset = Math.max(0, Math.min(10000, Number(req.query.offset) || 0));
    const limit = Math.min(20, Math.max(1, Number(req.query.limit) || 12));
    const rows = await AIItinerary.find({ _id: { $in: [...byId.keys()] }, ownerId: userId, archived: { $ne: true } }).sort({ updatedAt: -1, _id: 1 }).skip(offset).limit(limit + 1).lean();
    return res.json({ hasMore: rows.length > limit, items: rows.slice(0, limit).map(row => {
      const trip = byId.get(row._id)!;
      const plan = readablePlan(row.plan), totals = calculatePlan(plan);
      return { id: row._id, revision: row.revision, title: row.title || trip.title, image: trip.coverImageUrl,
        input: plan.input, perPerson: totals.unknown && totals.total === 0 ? null : totals.perPerson,
        incomplete: totals.unknown > 0, canEdit: statuses.includes(trip.status) };
    }) });
  } catch (error) { return failure(res, error); }
}
export async function manageSaved(req: AuthRequest, res: Response) {
  try {
    const { tripId, userId } = identity(req);
    if (!await Trip.exists(editFilter(tripId, userId))) throw new ItineraryError(403, 'Không có quyền chỉnh sửa lịch trình');
    const body: unknown = req.body;
    if (!record(body) || typeof body.revision !== 'number' || !Number.isInteger(body.revision)) throw new PlanError('Thiếu phiên bản lịch trình');
    const title = typeof body.title === 'string' ? body.title.trim() : '';
    if (body.archive !== true && (!title || title.length > 120)) throw new PlanError('Tên lịch trình phải có 1–120 ký tự');
    const result = await AIItinerary.updateOne({ _id: tripId, ownerId: userId, revision: body.revision, archived: { $ne: true } },
      { $set: body.archive === true ? { archived: true } : { title }, $inc: { revision: 1 } });
    if (!result.modifiedCount) throw new ItineraryError(409, 'Lịch trình đã thay đổi. Hãy tải lại.');
    return res.json({ success: true });
  } catch (error) { return failure(res, error); }
}
export function chatEntries(value: unknown): ChatEntry[] {
  if (!Array.isArray(value) || value.length > 100) throw new PlanError("Lịch sử chat vượt 100 tin");
  return value.map(raw => {
    if (!record(raw) || !["user", "assistant"].includes(String(raw.role)) || typeof raw.text !== "string" || raw.text.length > 3000 || typeof raw.timestamp !== "string" || !Number.isFinite(Date.parse(raw.timestamp)) || typeof raw.revisionId !== "string" || raw.revisionId.length > 80) throw new PlanError("Lịch sử chat không hợp lệ");
    return { role: raw.role === "user" ? "user" : "assistant", text: raw.text, timestamp: raw.timestamp, revisionId: raw.revisionId };
  });
}
export async function save(req: AuthRequest, res: Response) {
  // Keep old saved activity contract working for older clients.
  if (record(req.body) && !req.body.plan && req.body.activities) return legacySave(req, res);
  try {
    const { tripId, userId } = identity(req), body: unknown = req.body;
    if (!record(body) || typeof body.requestId !== "string" || !/^[\w-]{16,80}$/.test(body.requestId) || !Number.isInteger(body.baseRevision)) throw new PlanError("Thiếu mã yêu cầu/phiên bản");
    if (!['append', 'replace'].includes(String(body.mode)) || body.confirm !== true) throw new PlanError("Cần xác nhận thêm hoặc thay thế lịch trình");
    const chat = chatEntries(body.chat ?? []);
    const receiptId = hash(`${userId}:${tripId}:group:${body.requestId}`);
    const payloadHash = hash(JSON.stringify({ plan: body.plan, mode: body.mode, base: body.baseRevision, chat }));
    const permittedTrip = await Trip.findOne(editFilter(tripId, userId));
    if (!permittedTrip) throw new ItineraryError(403, "Không có quyền lưu lịch trình");
    const route = await lockedTripRoute(record(body.plan) ? body.plan.input : undefined, permittedTrip, true);
    if (record(body.plan)) body.plan.input = route;
    const catalog = await loadItineraryPlaces(String(route.destination), route.destinationPlace as import("../services/itineraryPlaceSelection.js").RoutePlace | undefined);
    const session = await mongoose.startSession();
    try {
      await session.withTransaction(async () => {
        const trip = await Trip.findOneAndUpdate(editFilter(tripId, userId), { $inc: { __v: 1 } }, { new: true, session });
        if (!trip) throw new ItineraryError(403, "Không có quyền lưu lịch trình");
        const receipt = await ItinerarySave.findById(receiptId).session(session);
        if (receipt) { if (receipt.payloadHash !== payloadHash) throw new ItineraryError(409, "Mã yêu cầu đã được dùng cho nội dung khác"); return; }
        const stored = await AIItinerary.findById(tripId).session(session);
        if ((stored?.revision ?? 0) !== body.baseRevision) throw new ItineraryError(409, "Lịch trình đã thay đổi ở phiên khác. Tải lại trước khi lưu.");
        if ((trip.destination !== permittedTrip.destination || trip.destinationPlace?.id !== permittedTrip.destinationPlace?.id)) throw new ItineraryError(409, "Điểm đến đã thay đổi, vui lòng tạo lại lịch trình");
        let plan: GroupPlan = validatePlan(groundDraft(body.plan, catalog, 'manual'), vietnamDate(trip.startDate), vietnamDate(trip.endDate));
        if(plan.input.coach)plan=applyCoachSelection(plan,parseCoachSelection(plan.input.coach,plan.input)!,{outbound:true,inbound:true});
        calculatePlan(plan);
        const expected=tripParticipants(trip);
        if(plan.input.groupSize!==expected.groupSize||plan.input.adults!==expected.adults||plan.input.children!==0||plan.input.budget!==expected.budget)
          throw new ItineraryError(409,'Số thành viên hoặc ngân sách Trip đã thay đổi. Hãy cập nhật lịch trình trước khi lưu.','TRIP_PARTICIPANTS_CHANGED');
        assertTripDates(plan, { start: vietnamDate(trip.startDate), end: vietnamDate(trip.endDate) });
        validateGenerated(plan);
        requireConcretePlaces(plan);
        if (body.mode === "replace") await TripActivity.updateMany({ trip: tripId, isActive: true }, { $set: { isActive: false } }, { session });
        else {
          const manual = await TripActivity.find({ trip: tripId, isActive: true }).session(session);
          if (manual.some(m => plan.activities.some(a => {
            const start = `${vietnamDate(m.activityDate)}T${m.startTime}`, end = `${vietnamDate(m.activityDate)}T${m.endTime || m.startTime}`;
            return a.start < end && a.end > start;
          }))) throw new ItineraryError(409, "Hoạt động AI trùng giờ lịch trình thủ công. Chỉnh giờ hoặc chọn thay thế.");
        }
        const history = stored ? [...stored.history, { versionId: String(stored.revision), snapshot: stored.plan, createdAt: new Date() }].slice(-10) : [];
        await AIItinerary.findOneAndUpdate({ _id: tripId }, { archived: false, ownerId: userId, revision: (stored?.revision ?? 0) + 1, plan, chat, history }, { upsert: true, session, runValidators: true });
        await ItinerarySave.create([{ _id: receiptId, payloadHash }], { session });
      });
    } finally { await session.endSession(); }
    await emitTripUpdated(tripId, "activities-updated", [userId]);
    return res.json({ success: true });
  } catch (error) { return failure(res, error); }
}

export async function placeOptions(req: AuthRequest, res: Response) {
  try {
    const {tripId,userId}=identity(req);
    const trip=await Trip.findOne(editFilter(tripId,userId));
    if(!trip) throw new ItineraryError(403,'Forbidden');
    const kind=req.query.kind==='origin'?'origin':'destination';
    const query=typeof req.query.q==='string'?req.query.q.trim().slice(0,200):'';
    const page=typeof req.query.page==='string' && /^\d+$/.test(req.query.page)?Math.min(Number(req.query.page),2000):0;
    if(kind==='origin' && req.query.pin==='1')return res.json(await selectOriginPin(Number(req.query.lat),Number(req.query.lon)));
    if(kind==='origin' && req.query.addressSearch==='1')return res.json(await searchOriginAddress(query));
    // Every typed origin search must use the strict Photon/OSM autocomplete pipeline.
    // Never fall back to the broad MongoDB origin catalog when autocomplete=1 is omitted.
    if(kind==='origin' && query.length>=3) {
      console.info('[ORIGIN_AUTOCOMPLETE_ROUTE]', { query, endpoint: 'trip-place-options' });
      return res.json(await autocompleteOrigin(query));
    }
    return res.json(await routeOptions(trip.destination,kind,query,page));

} catch (error) {
  console.error('[PLACE_OPTIONS_ERROR]', error);

  if (process.env.NODE_ENV !== 'production') {
    return res.status(500).json({
      success: false,
      message: error instanceof Error ? error.message : String(error)
    });
  }

  return failure(res, error);
}
}
export async function publicPlaceOptions(req: AuthRequest, res: Response) {
  try {
    if(!req.user?.userId)throw new ItineraryError(401,'Unauthorized');
    // Explicit selection only; typing/list requests never trigger reverse geocoding.
    if (typeof req.query.selectedId === 'string') {
      return res.json({ place: await resolveTripPlace({ id: req.query.selectedId }) });
    }
    const q=typeof req.query.q==='string'?req.query.q.slice(0,200):'';
    const kind=req.query.kind==='origin'?'origin':'destination';
    // The origin autocomplete must use the dedicated Photon + OSM-tag search.
    // Previously this endpoint ignored kind/autocomplete and always returned destination catalog rows.
    if(kind==='origin' && req.query.addressSearch==='1') {
      return res.json(await searchOriginAddress(q));
    }
    if(kind==='origin' && q.length>=3) {
      console.info('[ORIGIN_AUTOCOMPLETE_ROUTE]', { query: q, endpoint: 'public-place-options' });
      return res.json(await autocompleteOrigin(q));
    }
    const page=typeof req.query.page==='string'&&/^\\d+$/.test(req.query.page)?Math.min(Number(req.query.page),2000):0;
    return res.json(await routeOptions('',kind,q,page));
  }catch(error){return failure(res,error);}
}

export async function coachSchedules(req: AuthRequest, res: Response) {
  try {
    const {tripId,userId}=identity(req);
    const trip=await Trip.findOne(editFilter(tripId,userId));
    if(!trip)throw new ItineraryError(403,'Bạn không có quyền tra cứu cho chuyến đi này.');
    const route=await lockedTripRoute(req.body?.input,trip,true);
    const input=inputFromTrip({...route,...tripParticipants(trip),coach:undefined},
      {start:vietnamDate(trip.startDate),end:vietnamDate(trip.endDate)});
    try { return res.json(await searchCoachSchedules(input)); }
    catch(error) {
      console.warn('[COACH_SCHEDULE_LOOKUP]', {provider:'imported',error:error instanceof Error?error.name:'Unknown'});
      return res.status(503).json({status:'provider_error',outbound:[],inbound:[]});
    }
  } catch(error) { return failure(res,error); }
}
