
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
    inbound.arrivalAt > input.end ||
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
  if(activities.filter(a=>a.kind==='transport').length !== Number(rules.outbound)+Number(rules.inbound))
    fail('Xe khách chỉ gồm chặng đi và chặng về đã chọn, không thêm chuyến xe khác.');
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

  for (const { leg, isOutbound } of selected) {
    const activity = isOutbound
      ? activities[0]
      : activities.at(-1);

    if (
      !activity ||
      activity.kind !== "transport" ||
      activity.start !== leg.departureAt ||
      activity.end !== leg.arrivalAt
    ) {
      return fail(
        "Gemini tạo sai giờ xe đã chọn. " +
        "Lịch trình cũ được giữ nguyên."
      );
    }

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
          : "estimated",
        basis:
          "Giá tham khảo do người dùng nhập. " +
          "Chưa được xác minh trực tiếp với nhà xe."
      }
    });
  }

  return {
    ...plan,
    activities,
    costs
  };
}

export interface CoachScheduleProvider {
 search(input:GroupInput):Promise<{outbound:CoachLeg[];inbound:CoachLeg[]}>;
}
// No authorized timetable provider configured. OSM is not a timetable source.
export async function searchCoachSchedules(input:GroupInput,provider?:CoachScheduleProvider) {
 if(!provider)return (await import('./transportData.js')).searchImportedTransport(input);
 return {status:'available' as const,...await provider.search(input)};
}
