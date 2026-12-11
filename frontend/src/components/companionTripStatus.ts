import {tripRegistration} from "../../../shared/tripRegistration.mts";
export interface CompanionTripSummaryData {
 _id:string; title:string; destination:string; startDate:string; endDate:string; budget:number;
 members:({_id:string}|string)[]; owner?:{_id:string}|string; maxMembers:number;
 status:string; isLookingForCompanions:boolean;
}
export function companionTripStatus(trip:CompanionTripSummaryData, now=Date.now()) {
 const ids=new Set(trip.members.map(member=>typeof member==='string'?member:member._id));
 const owner=typeof trip.owner==='string'?trip.owner:trip.owner?._id;
 if(owner)ids.add(owner);
 const count=ids.size+(owner?0:1),remaining=Math.max(0,trip.maxMembers-count);

 const registration=tripRegistration(trip,now);
 const state=trip.status==='completed'?'completed':trip.status==='cancelled'?'cancelled':
  registration.ended?'expired':registration.closed?'closed':!trip.isLookingForCompanions?'closed':remaining===0?'full':
  ['planning','ongoing'].includes(trip.status)?'open':'closed';
 return {count,remaining,state};
}
