import { standaloneAction, standalonePlaces } from '../controllers/standaloneItineraryController.js';
import { getPublicHomeTrips } from "../controllers/publicHomeTripsController.js";
import { generate as generateAiItinerary, save as saveAiItinerary, revise, get as getAiItinerary, preview, listSaved, manageSaved, coachSchedules, placeOptions, publicPlaceOptions } from "../controllers/groupItineraryController.js";
import uploadImage from "../middlewares/uploadMiddleware.js";
import { parseTripPayload } from "../middlewares/tripUpload.js";
import { Router } from "express";

import {
  createTripActivity,
  deleteTripActivity,
  getTripActivities,
  updateTripActivity,
} from "../controllers/tripActivityController.js";

import {
  createTrip,
  leaveTrip,
  removeTripMember,
  deleteTrip,
  getCompanionTrips,
  getTripCompanionSuggestions,
  getMyTrips,
  getTripById,
  updateTrip,
} from "../controllers/tripController.js";

import {
  protect,
} from "../middlewares/authMiddleware.js";

const router = Router();
router.get("/ai-draft/places", protect, standalonePlaces);
router.post("/ai-draft/:action", protect, standaloneAction);
router.get("/saved-ai-itineraries", protect, listSaved);
router.patch("/:tripId/ai-itinerary/metadata", protect, manageSaved);
router.get("/places", protect, publicPlaceOptions);
router.get("/public", protect, getPublicHomeTrips);
router.get("/:tripId/ai-itinerary/places", protect, placeOptions);
router.post("/:tripId/ai-itinerary/coach-schedules", protect, coachSchedules);
router.post("/:tripId/ai-itinerary/generate", protect, generateAiItinerary);
router.post("/:tripId/ai-itinerary/save", protect, saveAiItinerary);
router.post("/:tripId/ai-itinerary/revise", protect, revise);
router.post("/:tripId/ai-itinerary/preview", protect, preview);
router.get("/:tripId/ai-itinerary", protect, getAiItinerary);

router.get("/:tripId/companion-suggestions", protect, getTripCompanionSuggestions);

// Tạo chuyến đi mới
router.post(
  "/",
  protect,
  uploadImage.array("images", 5),
  parseTripPayload,
  createTrip
);

// Lấy các chuyến đi người dùng tạo
// hoặc đang tham gia
router.get(
  "/my",
  protect,
  getMyTrips
);

// Lấy các chuyến đi công khai
// đang tìm bạn đồng hành
// Phải đặt trước route "/:tripId"
router.get(
  "/companions",
  protect,
  getCompanionTrips
);

// Lấy lịch trình của chuyến đi
router.get(
  "/:tripId/activities",
  protect,
  getTripActivities
);

// Thêm hoạt động vào chuyến đi
router.post(
  "/:tripId/activities",
  protect,
  createTripActivity
);

// Sửa một hoạt động
router.put(
  "/activities/:activityId",
  protect,
  updateTripActivity
);

// Xóa một hoạt động
router.delete(
  "/activities/:activityId",
  protect,
  deleteTripActivity
);

// Xem chi tiết chuyến đi
router.get(
  "/:tripId",
  protect,
  getTripById
);

// Sửa thông tin chuyến đi
router.put(
  "/:tripId",
  protect,
  uploadImage.array("images", 5),
  parseTripPayload,
  updateTrip
);

// Xóa chuyến đi
router.delete(
  "/:tripId",
  protect,
  deleteTrip
);

router.delete("/:tripId/members/me", protect, leaveTrip);
router.delete("/:tripId/members/:memberId", protect, removeTripMember);

export default router;