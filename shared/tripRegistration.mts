export interface RegistrationTrip {startDate:Date|string;endDate:Date|string;status:string;isActive?:boolean;isLookingForCompanions?:boolean}
const zone='Asia/Ho_Chi_Minh';
export function vietnamDay(value:Date|string):string {
 if(typeof value==='string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
  const parsed=new Date(`${value}T00:00:00Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0,10)===value ? value : '';
 }
 const date=new Date(value);if(!Number.isFinite(date.getTime()))return '';
 const parts=new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(date);
 return ['year','month','day'].map(type=>parts.find(p=>p.type===type)?.value).join('-');
}
export function tripRegistration(trip:RegistrationTrip,now=Date.now()) {
 const day=vietnamDay(trip.startDate),end=vietnamDay(trip.endDate);
 const deadline=day?Date.parse(`${day}T00:00:00+07:00`)-12*60*60*1000:NaN;
 const ended=trip.status==='completed'||(!!end&&vietnamDay(new Date(now))>end);
 const closed=!end||end<day||!Number.isFinite(deadline)||now>=deadline||ended||trip.status==='cancelled'||trip.isActive===false||trip.isLookingForCompanions===false;
 return {closed,ended,deadline:Number.isFinite(deadline)?new Date(deadline).toISOString():null};
}

export type TripPhase='recruiting'|'locked'|'ongoing'|'completed'|'cancelled';
export const tripPhaseLabels:Record<TripPhase,string>={recruiting:'Đang tìm bạn',locked:'Đã chốt chuyến',ongoing:'Đang diễn ra',completed:'Đã hoàn thành',cancelled:'Đã hủy'};
export function tripPhase(trip:RegistrationTrip & {members:readonly unknown[];maxMembers:number},now=Date.now()):TripPhase {
 const registration=tripRegistration(trip,now);
 if(trip.status==='cancelled')return 'cancelled';
 if(registration.ended)return 'completed';
 const day=vietnamDay(trip.startDate);
 if(day && vietnamDay(new Date(now))>=day)return 'ongoing';
 return !registration.closed && trip.isLookingForCompanions===true && trip.members.length+1<trip.maxMembers?'recruiting':'locked';
}
