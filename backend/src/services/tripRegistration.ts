import {tripRegistration,type RegistrationTrip} from '../../../shared/tripRegistration.mts';
export {tripRegistration};
export class TripRegistrationClosed extends Error {code='TRIP_REGISTRATION_CLOSED';constructor(){super('Chuyến đi đã đóng đăng ký và không còn nhận thành viên mới.');}}
export function assertTripRegistration(trip:RegistrationTrip){if(tripRegistration(trip).closed)throw new TripRegistrationClosed();}
// Evaluated by MongoDB at the guarded write, rather than trusting client time.
export const registrationTimeFilter = () => ({isLookingForCompanions:true,$expr:{$gt:[{$dateSubtract:{startDate:{$dateTrunc:{date:'$startDate',unit:'day',timezone:'Asia/Ho_Chi_Minh'}},unit:'hour',amount:12}},'$$NOW']}});
