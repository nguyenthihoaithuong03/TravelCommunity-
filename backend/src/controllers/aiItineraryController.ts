import { createHash } from "node:crypto";
import type { Response } from "express";
import mongoose from "mongoose";
import type { AuthRequest } from "../middlewares/authMiddleware.js";
import Trip, { type TripStatus } from "../models/Trip.js";
import TripActivity from "../models/TripActivity.js";
import ItinerarySave from "../models/ItinerarySave.js";
import { emitTripUpdated } from "../services/tripRealtime.js";
import { generateItinerary, ItineraryError, record, validateActivities, validateInput, vietnamDate } from "../services/itineraryService.js";

const limits = new Map<string, { started: number; last: number; count: number; busy: boolean }>();
const hash = (value: string) => createHash("sha256").update(value).digest("hex");
function identity(req: AuthRequest) {
  const userId = req.user?.userId, tripId = req.params.tripId;
  if (!userId) throw new ItineraryError(401, "Unauthorized");
  if (typeof tripId !== "string" || !mongoose.isValidObjectId(tripId)) throw new ItineraryError(400, "Invalid trip ID");
  return { userId, tripId };
}
const editableStatuses: TripStatus[] = ["planning", "ongoing"];
const owned = (tripId: string, userId: string) => ({ _id: tripId, owner: userId, isActive: true, status: { $in: editableStatuses } });
function fail(res: Response, error: unknown) {
  if (error instanceof ItineraryError) return res.status(error.status).json({ success: false, message: error.message });
  console.error("AI itinerary operation failed", error instanceof Error ? error.name : "Unknown error");
  return res.status(500).json({ success: false, message: "Không thể lưu lịch trình; vui lòng thử lại / Unable to save itinerary; please retry" });
}
export async function generate(req: AuthRequest, res: Response) {
  let slot: { started: number; last: number; count: number; busy: boolean } | undefined;
  try {
    const { userId, tripId } = identity(req);
    const trip = await Trip.findOne(owned(tripId, userId));
    if (!trip) throw new ItineraryError(403, "Chỉ chủ chuyến đang hoạt động được tạo lịch trình / Trip owner only");
    const input = validateInput(req.body, vietnamDate(trip.startDate), vietnamDate(trip.endDate));
    const now = Date.now();
    for (const [id, entry] of limits) if (!entry.busy && now - entry.started >= 3600000) limits.delete(id);
    slot = limits.get(userId);
    if (slot && (slot.busy || slot.count >= 5 || now - slot.last < 30000)) { slot = undefined; throw new ItineraryError(429, "Vui lòng chờ; tối đa 5 lần/giờ / Please wait; maximum 5 requests/hour"); }
    if (!slot) { slot = { started: now, last: 0, count: 0, busy: false }; limits.set(userId, slot); }
    slot.busy = true; slot.last = now; slot.count++;
    const activities = await generateItinerary(input);
    const totalCost = activities.reduce((sum, item) => sum + item.estimatedCost, 0);
    return res.json({ success: true, activities, totalCost, tripBudget: trip.budget, overBudget: trip.budget > 0 && totalCost > trip.budget });
  } catch (error) { return fail(res, error); }
  finally { if (slot) slot.busy = false; }
}
export async function save(req: AuthRequest, res: Response) {
  try {
    const { userId, tripId } = identity(req);
    const body: unknown = req.body;
    if (!record(body) || typeof body.requestId !== "string" || !/^[a-zA-Z0-9-]{16,80}$/.test(body.requestId)) throw new ItineraryError(400, "Invalid request ID");
    const receiptId = hash(`${userId}:${tripId}:${body.requestId}`);
    const session = await mongoose.startSession();
    try {
      await session.withTransaction(async () => {
        // Writing the trip serializes concurrent saves and checks current ownership/status/dates.
        const trip = await Trip.findOneAndUpdate(owned(tripId, userId), { $inc: { __v: 1 } }, { new: true, session });
        if (!trip) throw new ItineraryError(403, "Không có quyền lưu lịch trình / Cannot edit this trip");
        const activities = validateActivities(body.activities, vietnamDate(trip.startDate), vietnamDate(trip.endDate));
        const payloadHash = hash(JSON.stringify(activities));
        const receipt = await ItinerarySave.findById(receiptId).session(session);
        if (receipt) {
          if (receipt.payloadHash !== payloadHash) throw new ItineraryError(409, "Yêu cầu đã lưu có nội dung khác / Request already saved with different content");
          return;
        }
        const existing = await TripActivity.find({ trip: tripId, isActive: true }).session(session);
        if (existing.length && body.confirmAppend !== true) throw new ItineraryError(409, "Xác nhận thêm vào lịch trình hiện có / Confirm appending to existing itinerary");
        for (const item of activities) if (existing.some(old => vietnamDate(old.activityDate) === item.activityDate &&
          item.startTime < (old.endTime || old.startTime) && item.endTime > old.startTime))
          throw new ItineraryError(409, "Trùng giờ lịch trình hiện có; chỉnh sửa trước khi lưu / Overlaps existing itinerary");
        await ItinerarySave.create([{ _id: receiptId, payloadHash }], { session });
        await TripActivity.insertMany(activities.map((item, order) => ({ ...item, trip: tripId, creator: userId,
          activityDate: new Date(`${item.activityDate}T00:00:00.000Z`), order })), { session });
      });
    } finally { await session.endSession(); }
    await emitTripUpdated(tripId, "activities-updated", [userId]);
    return res.json({ success: true });
  } catch (error) { return fail(res, error); }
}
