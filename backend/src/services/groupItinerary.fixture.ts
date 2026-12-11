import type { GroupPlan } from "../../../shared/groupItinerary.mjs";
// Test-only fixture; never persisted by tests or exposed as an AI response.
export function samplePlan(size = 5): GroupPlan {
  return {
    input: { origin: "TP. Hồ Chí Minh", destination: "Đà Lạt", start: "2026-12-01T07:00", end: "2026-12-03T20:00", groupSize: size, adults: size, children: 0, budget: 10000000, transport: "Xe khách", style: "Tiết kiệm", interests: "Thiên nhiên, ẩm thực, check-in", lodging: "Khu trung tâm", notes: "" },
    activities: [
      { id: "out", start: "2026-12-01T07:00", end: "2026-12-01T13:00", kind: "transport", title: "Đi Đà Lạt", location: "TP.HCM - Đà Lạt", description: "Dự kiến", details: "Xe khách", accommodationId: "" },
      { id: "in", start: "2026-12-01T14:00", end: "2026-12-01T14:30", kind: "checkin", title: "Nhận phòng", location: "Trung tâm", description: "Chưa xác minh", details: "", accommodationId: "hotel" },
      { id: "rest", start: "2026-12-01T14:30", end: "2026-12-01T16:30", kind: "rest", title: "Nghỉ ngơi", location: "Trung tâm", description: "", details: "", accommodationId: "hotel" },
      { id: "meal", start: "2026-12-02T12:00", end: "2026-12-02T13:00", kind: "food", title: "Ăn trưa", location: "Trung tâm", description: "", details: "Suất ăn", accommodationId: "" },
      { id: "visit", start: "2026-12-02T14:00", end: "2026-12-02T16:00", kind: "sightseeing", title: "Tham quan", location: "Đà Lạt", description: "", details: "Cần xác minh giá vé", accommodationId: "" },
      { id: "checkout", start: "2026-12-03T11:30", end: "2026-12-03T12:00", kind: "checkout", title: "Trả phòng", location: "Trung tâm", description: "", details: "", accommodationId: "hotel" },
      { id: "return", start: "2026-12-03T13:00", end: "2026-12-03T20:00", kind: "transport", title: "Về TP.HCM", location: "Đà Lạt - TP.HCM", description: "", details: "Xe khách", accommodationId: "" },
    ],
    accommodations: [{ id: "hotel", name: "Lưu trú cần xác minh", address: "", area: "Trung tâm Đà Lạt", checkIn: "2026-12-01T14:00", checkOut: "2026-12-03T12:00", breakfastIncluded: false, rooms: size === 5 ? [
      { name: "Đôi", capacity: 2, quantity: 1, guests: 2, nightlyPrice: 600000 },
      { name: "Ba", capacity: 3, quantity: 1, guests: 3, nightlyPrice: 800000 },
    ] : [{ name: "Đôi", capacity: 2, quantity: Math.ceil(size / 2), guests: size, nightlyPrice: 600000 }] }],
    costs: [
      { id: "bus-out", activityId: "out", category: "transport", label: "Vé xe", unitType: "person", unitPrice: 300000, quantity: size, capacity: 0, included: false },
      { id: "lunch", activityId: "meal", category: "food", label: "Suất trưa", unitType: "person", unitPrice: 100000, quantity: size, capacity: 0, included: false },
      { id: "ticket", activityId: "visit", category: "sightseeing", label: "Vé", unitType: "person", unitPrice: 80000, quantity: size, capacity: 0, included: false },
      { id: "bus-return", activityId: "return", category: "transport", label: "Vé xe về", unitType: "person", unitPrice: 300000, quantity: size, capacity: 0, included: false },
    ],
  };
}
