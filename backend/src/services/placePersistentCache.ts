import { createHash } from 'node:crypto';
import PlaceSearchCache from '../models/PlaceSearchCache.js';

export interface PlaceResult { data: unknown[]; checkedAt: string; expires: number }
const id = (key: string) => createHash('sha256').update(key).digest('hex');
export async function readPlaceCache(key: string): Promise<PlaceResult | undefined> {
  if (PlaceSearchCache.db.readyState !== 1) return;
  try {
    const entry = await PlaceSearchCache.findById(id(key)).lean().maxTimeMS(2000);
    return entry ?? undefined;
  } catch (error) { console.warn('[PLACE_CACHE_READ]', error instanceof Error ? error.message : 'Unavailable'); }
}
export async function writePlaceCache(key: string, entry: PlaceResult) {
  if (PlaceSearchCache.db.readyState !== 1) return;
  try {
    await PlaceSearchCache.updateOne({ _id: id(key) }, { $set: entry }, { upsert: true, maxTimeMS: 2000 });
  } catch (error) { console.warn('[PLACE_CACHE_WRITE]', error instanceof Error ? error.message : 'Unavailable'); }
}
export const usableStalePlaceCache = (entry: PlaceResult | undefined) =>
  entry && Date.now() - Date.parse(entry.checkedAt) < 30 * 86400000 ? entry : undefined;
