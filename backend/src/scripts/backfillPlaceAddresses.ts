// Run from backend: node --import tsx src/scripts/backfillPlaceAddresses.ts
import dotenv from 'dotenv';
import mongoose from 'mongoose';
import { createHash, randomUUID } from 'node:crypto';
import { option, displayAddress, type Row } from '../services/itineraryPlaceSelection.js';
import { administrativeParams, mergeAdministrativeAddress } from '../services/placeAdministrativeAddress.js';
import { reversePlace } from '../services/placeSearchService.js';
import type { PlaceResult } from '../services/placePersistentCache.js';

dotenv.config({ quiet: true });
interface Job { _id: string; lastId?: string; leaseOwner?: string; leaseUntil?: Date; completed?: boolean }
interface Boundary {
  _id: unknown; name: string; adminLevel: number; countryCode: string;
  source: string; checkedAt: Date; geometry: { type: string; coordinates: unknown };
}
const network = process.argv.includes('--network');
if (network) {
  const endpoint = process.env.NOMINATIM_REVERSE_URL;
  if (!endpoint || process.env.PLACE_BATCH_REVERSE_ALLOWED !== 'true' || new URL(endpoint).hostname === 'nominatim.openstreetmap.org') {
    throw new Error('Batch network mode requires an explicitly permitted/self-hosted endpoint; public Nominatim bulk lookup is disabled.');
  }
}
const uri = process.env.MONGODB_URI;
if (!uri) throw new Error('MONGODB_URI is required');
await mongoose.connect(uri, { serverSelectionTimeoutMS: 10000 });
const places = mongoose.connection.collection<Row>('osmplaces');
const trips = mongoose.connection.collection('trips');
const jobs = mongoose.connection.collection<Job>('placeaddressjobs');
const jobId = 'osm-address-v1', owner = randomUUID();
let locked = false, stop = false;
process.on('SIGINT', () => { stop = true; });
process.on('SIGTERM', () => { stop = true; });
async function stats() {
  let total = 0, missingAddress = 0, missingProvince = 0;
  for await (const row of places.find({}).project<Row>({ address: 1, province: 1 })) {
    total++; if (!displayAddress(row.address)) missingAddress++; if (!displayAddress(row.province)) missingProvince++;
  }
  return { total, missingAddress, missingProvince };
}
try {
  console.log('BEFORE', JSON.stringify(await stats()));
  const now = new Date();
  const job = await jobs.findOneAndUpdate({ _id: jobId, $or: [{ leaseUntil: { $lt: now } }, { leaseUntil: { $exists: false } }] },
    { $set: { leaseOwner: owner, leaseUntil: new Date(Date.now() + 300000) } }, { upsert: true, returnDocument: 'after' });
  if (!job) throw new Error('Address job already running');
  locked = true;
  let lastId = process.argv.includes('--restart') ? '' : job.lastId ?? '';
  const cache = new Map<string, PlaceResult>();
  for await (const entry of mongoose.connection.collection<PlaceResult & { _id: string }>('placesearchcaches').find({ 'data.address.country_code': 'vn' })) cache.set(entry._id, entry);
  const boundaryName = process.env.PLACE_BOUNDARY_COLLECTION || 'placeboundaries';
  const hasBoundaries = !!await mongoose.connection.db!.listCollections({ name: boundaryName }, { nameOnly: true }).hasNext();
  const boundaries = mongoose.connection.collection<Boundary>(boundaryName);
  if (hasBoundaries) await boundaries.createIndex({ geometry: '2dsphere' });
  console.log('SOURCES', { cachedResponses: cache.size, boundaryCollection: hasBoundaries ? boundaryName : null, network });
  const tripPlaceIds = new Set(await trips.distinct('destinationPlace.id'));
  let processed = 0, updated = 0, unresolved = 0, tripsUpdated = 0, nextRequest = 0;
  while (!stop) {
    const rows = await places.find({ _id: { $gt: lastId } }).sort({ _id: 1 }).limit(200).toArray();
    if (!rows.length) { await jobs.updateOne({ _id: jobId, leaseOwner: owner }, { $set: { completed: true } }); break; }
    const placeWrites: Array<Parameters<typeof places.bulkWrite>[0][number]> = [];
    const tripWrites: Array<Parameters<typeof trips.bulkWrite>[0][number]> = [];
    const lease = await jobs.updateOne({ _id: jobId, leaseOwner: owner }, { $set: { leaseUntil: new Date(Date.now() + 300000) } });
    if (!lease.matchedCount) throw new Error('Lost address-job lease');
    for (const row of rows) {
      if (stop) break;
      let place = option(row);
      if (place) {
        const sources: string[] = ['osmplaces'];
        const key = 'nominatim:reverse:' + administrativeParams(place).toString();
        const evidence = cache.get(createHash('sha256').update(key).digest('hex'));
        if (hasBoundaries && !place.province) {
          const matches = await boundaries.find({ countryCode: 'vn', source: { $type: 'string', $ne: '' }, checkedAt: { $type: 'date' },
            geometry: { $geoIntersects: { $geometry: { type: 'Point', coordinates: [place.longitude, place.latitude] } } } }).toArray();
          const address: Record<string, string> = { country_code: 'vn' };
          for (const [level, field] of [[4, 'state'], [6, 'county'], [8, 'suburb']] as const) {
            const atLevel = matches.filter(b => b.adminLevel === level && displayAddress(b.name));
            // Overlapping/conflicting boundaries require review, not an arbitrary first match.
            if (atLevel.length === 1) { address[field] = atLevel[0]!.name; sources.push(atLevel[0]!.source); }
          }
          place = mergeAdministrativeAddress(place, { address });
        }
        if (evidence) { place = mergeAdministrativeAddress(place, evidence.data[0]); sources.push(`Nominatim cache checked ${evidence.checkedAt}`); }
        if (network && !place.province) {
          const renewed = await jobs.updateOne({ _id: jobId, leaseOwner: owner }, { $set: { leaseUntil: new Date(Date.now() + 300000) } });
          if (!renewed.matchedCount) throw new Error('Lost address-job lease');
          await new Promise(resolve => setTimeout(resolve, Math.max(0, nextRequest - Date.now())));
          nextRequest = Date.now() + 15000;
          const result = await reversePlace(administrativeParams(place));
          place = mergeAdministrativeAddress(place, result.data[0]);
          sources.push(`Configured reverse provider checked ${result.checkedAt}`);
        }
        const address = place.address || displayAddress(row.address), province = place.province || displayAddress(row.province);
        if (!address || !province) unresolved++;
        const changed = (address && address !== row.address) || (province && province !== row.province);
        if (changed) {
          const set: Record<string, unknown> = { addressEvidence: { sources, checkedAt: new Date(), longitude: place.longitude, latitude: place.latitude } };
          if (address) set.address = address;
          if (province) set.province = province;
          placeWrites.push({ updateOne: { filter: { _id: row._id, location: row.location,
            ...(row.address === undefined ? { address: { $exists: false } } : { address: row.address }),
            ...(row.province === undefined ? { province: { $exists: false } } : { province: row.province }) }, update: { $set: set } } });
        }
        // Sync only metadata for exactly the same OSM ID and coordinates; never change route/history.
        const tripSet: Record<string, string> = {};
        if (address) tripSet['destinationPlace.address'] = address;
        if (province) tripSet['destinationPlace.province'] = province;
        if (tripPlaceIds.has(row._id) && Object.keys(tripSet).length) {
          tripWrites.push({ updateMany: { filter: { 'destinationPlace.id': row._id,
            'destinationPlace.latitude': place.latitude, 'destinationPlace.longitude': place.longitude }, update: { $set: tripSet } } });
        }
      } else unresolved++;
      processed++; lastId = row._id;
    }
    if (placeWrites.length) {
      const result = await places.bulkWrite(placeWrites);
      if (result.matchedCount !== placeWrites.length) throw new Error('Place changed concurrently; rerun to resume this batch');
      updated += result.modifiedCount;
    }
    if (tripWrites.length) tripsUpdated += (await trips.bulkWrite(tripWrites)).modifiedCount;
    await jobs.updateOne({ _id: jobId, leaseOwner: owner }, { $set: { lastId, completed: false } });
    console.log('PROGRESS', { processed, updated, unresolved, tripsUpdated, lastId });
  }
  console.log('AFTER', JSON.stringify(await stats()));
} finally {
  if (locked) await jobs.updateOne({ _id: jobId, leaseOwner: owner }, { $unset: { leaseOwner: '', leaseUntil: '' } });
  await mongoose.disconnect();
}
