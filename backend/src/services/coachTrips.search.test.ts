import test from 'node:test';
import assert from 'node:assert/strict';
import { filterGroundedCoachSearch, chooseBestCoachPair, parseCoachSelection, applyCoachSelection } from './coachTrips.js';
import type { GroupInput } from '../../../shared/groupItinerary.mjs';

const input: GroupInput = {
  origin: 'TP. Hồ Chí Minh', destination: 'Đà Lạt',
  originPlace: { id: 'origin', name: 'TP. Hồ Chí Minh', latitude: 10.8, longitude: 106.7 },
  destinationPlace: { id: 'destination', name: 'Đà Lạt', latitude: 11.94, longitude: 108.44 },
  start: '2026-12-18T00:00', end: '2026-12-21T23:59',
  groupSize: 2, adults: 2, children: 0, budget: null, transport: 'Xe khách',
  style: 'Tiết kiệm', interests: '', lodging: '', notes: ''
};
const source = 'https://example.com/lich-xe';
const outbound = { operator: 'Nhà xe A', pickupName: 'Bến xe Miền Đông', pickupAddress: 'TP. Hồ Chí Minh', dropoffName: 'Bến xe Đà Lạt', dropoffAddress: 'Đà Lạt', departureAt: '2026-12-18T07:00', arrivalAt: '2026-12-18T14:00', fareVnd: 280000, sourceUrl: source };
const inbound = { operator: 'Nhà xe B', pickupName: 'Bến xe Đà Lạt', pickupAddress: 'Đà Lạt', dropoffName: 'Bến xe Miền Đông', dropoffAddress: 'TP. Hồ Chí Minh', departureAt: '2026-12-21T15:00', arrivalAt: '2026-12-21T22:00', fareVnd: 300000, sourceUrl: source };

test('grounded coach search only accepts URLs present in grounding metadata and dates inside the trip', () => {
  const result = filterGroundedCoachSearch({ outbound: [outbound, { ...outbound, sourceUrl: 'https://fake.example/bus' }, { ...outbound, departureAt: '2026-12-19T07:00' }], inbound: [inbound] }, [source], input);
  assert.equal(result.status, 'candidates_need_access_check');
  assert.equal(result.outbound.length, 1);
  assert.equal(result.inbound.length, 1);
});

test('coach search rejects a return trip arriving after the selected return date', () => {
  const result = filterGroundedCoachSearch({ outbound: [outbound], inbound: [{ ...inbound, arrivalAt: '2026-12-22T05:00' }] }, [source], input);
  assert.equal(result.status, 'no_trip_on_date');
  assert.equal(result.inbound.length, 0);
});

test('best pair keeps outbound arrival before return departure and returns the source-grounded legs', () => {
  const result = filterGroundedCoachSearch({ outbound: [outbound], inbound: [inbound] }, [source], input);
  const selected = chooseBestCoachPair(result, input);
  assert.equal(selected.outbound.operator, 'Nhà xe A');
  assert.equal(selected.inbound.operator, 'Nhà xe B');
  assert.ok(selected.outbound.arrivalAt <= selected.inbound.departureAt);
  assert.equal(selected.outbound.scheduleStatus, 'published_schedule');
});

test('coach selection parser rejects dates outside the chosen start and return days', () => {
  assert.throws(() => parseCoachSelection({
    outbound: { ...outbound, departureAt: '2026-12-17T23:00', arrivalAt: '2026-12-18T06:00' },
    inbound
  }, input));
  assert.throws(() => parseCoachSelection({
    outbound,
    inbound: { ...inbound, departureAt: '2026-12-21T22:00', arrivalAt: '2026-12-22T05:00' }
  }, input));
});

test('applyCoachSelection removes AI-invented extra coach legs but preserves the two selected legs', () => {
  const plan = {
    input,
    activities: [
      { id: 'outbound', start: outbound.departureAt, end: outbound.arrivalAt, kind: 'transport', title: 'Xe đi', location: 'Bến xe', description: '', details: '', accommodationId: '' },
      { id: 'extra', start: '2026-12-19T08:00', end: '2026-12-19T10:00', kind: 'transport', title: 'Chuyến xe thừa', location: 'Bến xe', description: '', details: '', accommodationId: '' },
      { id: 'inbound', start: inbound.departureAt, end: inbound.arrivalAt, kind: 'transport', title: 'Xe về', location: 'Bến xe', description: '', details: '', accommodationId: '' }
    ],
    costs: [
      { id: 'out-cost', activityId: 'outbound', category: 'transport', label: 'vé', unitType: 'person', unitPrice: 1, quantity: 2, capacity: 1, included: false },
      { id: 'extra-cost', activityId: 'extra', category: 'transport', label: 'vé thừa', unitType: 'person', unitPrice: 1, quantity: 2, capacity: 1, included: false },
      { id: 'in-cost', activityId: 'inbound', category: 'transport', label: 'vé', unitType: 'person', unitPrice: 1, quantity: 2, capacity: 1, included: false }
    ],
    accommodations: []
  } as any;
  const result = applyCoachSelection(plan, { outbound, inbound }, { outbound: true, inbound: true });
  assert.deepEqual(result.activities.filter(a => a.kind === 'transport').map(a => a.id), ['outbound', 'inbound']);
  assert.equal(result.costs.some(c => c.activityId === 'extra'), false);
  assert.equal(result.costs.filter(c => c.id.startsWith('coach-fare-')).length, 2);
});
