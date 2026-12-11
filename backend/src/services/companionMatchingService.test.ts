import { test } from "node:test";
import assert from "node:assert/strict";
import { matchCompanion, rankCompanions, type Candidate } from "./companionMatchingService.js";
const trip = { destination: "Đà Nẵng" };
const owner = { travelInterests: ["Biển", "Ẩm thực"], travelStyle: "exploration", budgetLevel: "medium" };
const profile = { ...owner, desiredDestinations: ["Da Nang"] };
test("normalization, duplicates and Jaccard", () => {
  const result = matchCompanion(owner, trip, { ...profile, travelInterests: ["bien", " BIEN ", "am thuc", "Núi"] });
  assert.equal(result.commonInterests, 2);
  assert.equal(result.scoreBreakdown.interests, 200 / 3);
  assert.equal(result.compatibilityScore, 87);
});
test("disjoint interests, style matrix and budget distance", () => {
  const result = matchCompanion(owner, trip, { travelInterests: ["Núi"], travelStyle: "adventure", budgetLevel: "high" });
  assert.equal(result.scoreBreakdown.interests, 0);
  assert.equal(result.scoreBreakdown.travelStyle, 75);
  assert.equal(result.scoreBreakdown.budget, 50);
  assert.equal(matchCompanion({ ...owner, budgetLevel: "low" }, trip, { ...profile, budgetLevel: "high" }).scoreBreakdown.budget, 0);
  assert.equal(matchCompanion(owner, trip, profile).scoreBreakdown.travelStyle, 100);
});
test("missing data renormalizes weights; empty profiles not eligible", () => {
  const result = matchCompanion(owner, trip, { travelStyle: "exploration", budgetLevel: "medium" });
  assert.equal(result.compatibilityScore, 100);
  assert.equal(result.informationCompleteness, 45);
  assert.equal(result.scoreBreakdown.interests, null);
  assert.equal(matchCompanion({}, trip, {}).eligible, false);
  assert.equal(matchCompanion({}, trip, {}).compatibilityScore, 0);
  assert.equal(matchCompanion(owner, trip, { travelStyle: "exploration" }).eligible, false);
});
test("destination uses voluntary data only, not hometown or private favorites", () => {
  const privateProfile = { ...owner, hometown: "Đà Nẵng", favoriteDestinations: [{ name: "Đà Nẵng" }] };
  assert.equal(matchCompanion(owner, trip, privateProfile).scoreBreakdown.destination, null);
  assert.equal(matchCompanion(owner, trip, profile).scoreBreakdown.destination, 100);
});
const candidate = (id: string, extras: Partial<Candidate> = {}): Candidate => ({ _id: id, fullName: id, isActive: true, ...profile, ...extras });
const context = { ownerId: "owner", viewerId: "viewer", memberIds: ["member"], blockedIds: ["blocked"] };
test("excludes self, owner, members, inactive and both block directions", () => {
  const list = [candidate("owner"), candidate("viewer"), candidate("member"), candidate("blocked"), candidate("inactive", { isActive: false }), candidate("blocksOwner", { blockedUsers: ["owner"] }), candidate("blocksViewer", { blockedUsers: ["viewer"] }), candidate("allowed")];
  assert.deepEqual(rankCompanions(owner, trip, list, context).map(user => user._id), ["allowed"]);
});
test("ranking, score bounds and explicit response privacy", () => {
  const privateUser = { ...candidate("best"), email: "secret", favoriteDestinations: ["secret"], blockedUsers: [] };
  const result = rankCompanions(owner, trip, [candidate("less", { travelInterests: ["Other"], budgetLevel: "low" }), privateUser], context);
  assert.equal(result[0]?._id, "best");
  assert.ok(result.every(user => user.compatibilityScore >= 0 && user.compatibilityScore <= 100));
  for (const user of result) for (const field of ["email", "favoriteDestinations", "blockedUsers", "budgetLevel", "desiredDestinations"]) assert.ok(!(field in user));
});
