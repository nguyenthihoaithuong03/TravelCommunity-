import { test } from "node:test";
import assert from "node:assert/strict";
import { generateItinerary, ItineraryError, validateActivities, validateInput, vietnamDate } from "./itineraryService.js";

const input = { destination: "Da Nang", startDate: "2026-12-01", endDate: "2026-12-03", budget: 100000, interests: "Nature", notes: "", style: "economy", language: "en" };
const activities = [1, 2, 3].map(day => ({ activityDate: `2026-12-0${day}`, startTime: "09:00", endTime: "10:00", title: "Walk outside", location: "Da Nang", description: "Verify conditions", estimatedCost: 10000 }));
test("three days, restricted budget and editable preview validate", () => {
  const validated = validateInput(input, "2026-12-01", "2026-12-03");
  assert.equal(validated.budget, 100000);
  assert.equal(validateActivities(activities, validated.startDate, validated.endDate).length, 3);
  assert.equal(validateActivities([{ ...activities[0], title: "Edited title" }], validated.startDate, validated.endDate)[0]?.title, "Edited title");
  assert.equal(validateInput({ ...input, budget: 0 }, validated.startDate, validated.endDate).budget, 0);
});
test("missing input, invalid date, overlap and negative cost rejected", () => {
  assert.throws(() => validateInput({}, input.startDate, input.endDate));
  assert.throws(() => validateInput({ ...input, startDate: "2026-02-30" }, input.startDate, input.endDate));
  assert.throws(() => validateActivities([activities[0], activities[0]], input.startDate, input.endDate));
  assert.throws(() => validateActivities([{ ...activities[0], estimatedCost: -1 }], input.startDate, input.endDate));
  assert.throws(() => validateActivities([{ ...activities[0], activityDate: "2026-12-04" }], input.startDate, input.endDate));
});
test("Vietnam calendar day is independent of server timezone", () => {
  assert.equal(vietnamDate(new Date("2026-11-30T18:00:00Z")), "2026-12-01");
});
test("Gemini: missing configuration, valid JSON, invalid JSON and quota without retry", async () => {
  const originalKey = process.env.GEMINI_API_KEY, originalModel = process.env.GEMINI_ITINERARY_MODEL;
  const originalFetch = globalThis.fetch;
  const validated = validateInput(input, input.startDate, input.endDate);
  let calls = 0;
  try {
    delete process.env.GEMINI_API_KEY;
    await assert.rejects(generateItinerary(validated), (error: unknown) => error instanceof ItineraryError && error.status === 503);
    process.env.GEMINI_API_KEY = "test-only"; process.env.GEMINI_ITINERARY_MODEL = "test-only";
    globalThis.fetch = async () => { calls++; return new Response(JSON.stringify({ candidates: [{ finishReason: "STOP", content: { parts: [{ text: JSON.stringify({ activities }) }] } }] })); };
    assert.equal((await generateItinerary(validated)).length, 3);
    globalThis.fetch = async () => new Response(JSON.stringify({ candidates: [{ finishReason: "STOP", content: { parts: [{ text: "not JSON" }] } }] }));
    await assert.rejects(generateItinerary(validated), (error: unknown) => error instanceof ItineraryError && error.status === 502);
    globalThis.fetch = async () => { calls++; return new Response("", { status: 429 }); };
    await assert.rejects(generateItinerary(validated), (error: unknown) => error instanceof ItineraryError && error.status === 429);
    assert.equal(calls, 2);
  } finally {
    globalThis.fetch = originalFetch;
    if (originalKey === undefined) delete process.env.GEMINI_API_KEY; else process.env.GEMINI_API_KEY = originalKey;
    if (originalModel === undefined) delete process.env.GEMINI_ITINERARY_MODEL; else process.env.GEMINI_ITINERARY_MODEL = originalModel;
  }
});
