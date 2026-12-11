// Rule-based design weights, not empirically trained or validated.
export const weights = { interests: 40, travelStyle: 25, budget: 20, destination: 15 };
export interface MatchingProfile {
  travelInterests?: string[]; travelStyle?: string | null; budgetLevel?: string | null; desiredDestinations?: string[];
}
export interface Candidate extends MatchingProfile {
  _id: { toString(): string }; fullName: string; avatarUrl?: string; isActive: boolean;
  blockedUsers?: { toString(): string }[];
}
export const normalize = (text: string) => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/gi, "d").toLowerCase().replace(/\s+/g, " ").trim();
const unique = (values: string[] = []) => new Map(values.filter(value => typeof value === "string" && normalize(value)).map(value => [normalize(value), value.trim()]));
const styles = ["relaxation", "exploration", "adventure"];
// Rows/columns follow styles above: same=1, relaxation/exploration=.5,
// relaxation/adventure=.25, exploration/adventure=.75.
const styleScores = [[1, .5, .25], [.5, 1, .75], [.25, .75, 1]];
export function matchCompanion(owner: MatchingProfile, trip: { destination: string }, candidate: MatchingProfile) {
  const a = unique(owner.travelInterests), b = unique(candidate.travelInterests);
  const sharedInterests = [...b].filter(([key]) => a.has(key)).map(([, value]) => value);
  const oi = styles.indexOf(owner.travelStyle ?? ""), ci = styles.indexOf(candidate.travelStyle ?? "");
  const levels = ["low", "medium", "high"];
  const ob = levels.indexOf(owner.budgetLevel ?? ""), cb = levels.indexOf(candidate.budgetLevel ?? "");
  const desired = unique(candidate.desiredDestinations);
  const destination = normalize(trip.destination);
  const destinationMatch = desired.has(destination);
  const scoreBreakdown = {
    interests: a.size && b.size ? 100 * sharedInterests.length / new Set([...a.keys(), ...b.keys()]).size : null,
    travelStyle: oi >= 0 && ci >= 0 ? 100 * (styleScores[oi]?.[ci] ?? 0) : null,
    budget: ob >= 0 && cb >= 0 ? 100 * (1 - Math.abs(ob - cb) / 2) : null,
    destination: desired.size && destination ? (destinationMatch ? 100 : 0) : null,
  };
  let availableWeight = 0, sum = 0, criteriaCount = 0;
  for (const key of Object.keys(weights) as (keyof typeof weights)[]) {
    const score = scoreBreakdown[key];
    if (score !== null) { availableWeight += weights[key]; sum += score * weights[key]; criteriaCount++; }
  }
  const matchingReasons: string[] = [], reasonCodes: string[] = [];
  if (sharedInterests.length) { matchingReasons.push("Có sở thích du lịch chung"); reasonCodes.push("interests"); }
  if ((scoreBreakdown.travelStyle ?? 0) >= 50) { matchingReasons.push("Phong cách du lịch tương đồng"); reasonCodes.push("style"); }
  if ((scoreBreakdown.budget ?? 0) >= 50) { matchingReasons.push("Mức ngân sách tương đồng"); reasonCodes.push("budget"); }
  if (destinationMatch) { matchingReasons.push("Điểm đến nằm trong mong muốn đã khai báo"); reasonCodes.push("destination"); }
  return { compatibilityScore: availableWeight ? Math.round(sum / availableWeight) : 0,
    scoreBreakdown, informationCompleteness: availableWeight, criteriaCount,
    eligible: criteriaCount >= 2 && availableWeight >= 40,
    matchingReasons, reasonCodes, sharedInterests, commonInterests: sharedInterests.length, destinationMatch };
}
export function rankCompanions(owner: MatchingProfile, trip: { destination: string }, candidates: Candidate[], context: {
  ownerId: string; viewerId: string; memberIds: string[]; blockedIds: string[];
}) {
  const excluded = new Set([context.ownerId, context.viewerId, ...context.memberIds, ...context.blockedIds]);
  return candidates.filter(user => user.isActive && !excluded.has(user._id.toString()) &&
    !user.blockedUsers?.some(id => [context.ownerId, context.viewerId].includes(id.toString())))
    .map(user => {
      const result = matchCompanion(owner, trip, user);
      // Explicit allow-list: never return email, block lists, saved places, or raw budgets.
      return { _id: user._id.toString(), fullName: user.fullName, avatarUrl: user.avatarUrl,
        travelStyle: styles.includes(user.travelStyle ?? "") ? user.travelStyle : null, ...result };
    }).filter(user => user.eligible)
    .sort((a, b) => b.compatibilityScore - a.compatibilityScore || b.informationCompleteness - a.informationCompleteness || a._id.localeCompare(b._id));
}
