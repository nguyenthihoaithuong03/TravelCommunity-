import {test} from 'node:test';
import assert from 'node:assert/strict';
import {companionTripStatus} from '../src/components/companionTripStatus';
const trip={_id:'trip',title:'Trip',destination:'Destination',startDate:'2027-01-01',endDate:'2027-01-03',budget:100000,members:[{_id:'guest'}],maxMembers:4,status:'planning',isLookingForCompanions:true};
const now=Date.parse('2026-11-27');
test('capacity retains existing owner-inclusive count and deduplicates populated owner',()=>{
 assert.deepEqual(companionTripStatus(trip,now),{count:2,remaining:2,state:'open'});
 assert.equal(companionTripStatus({...trip,owner:{_id:'owner'},members:[{_id:'owner'},{_id:'guest'},{_id:'guest'}]},now).count,2);
});
for(const [state,change] of [['full',{maxMembers:2}],['expired',{endDate:'2026-01-01'}],['completed',{status:'completed'}],['cancelled',{status:'cancelled'}],['closed',{isLookingForCompanions:false}]] as const){
 test(`badge ${state} does not advertise vacancies`,()=>assert.equal(companionTripStatus({...trip,...change},now).state,state));
}
