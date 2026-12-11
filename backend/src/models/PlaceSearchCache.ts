import { model, Schema } from 'mongoose';

interface CachedPlaces { _id: string; data: unknown[]; checkedAt: string; expires: number }
// Keep expired entries for outage fallback; checkedAt always remains the source fetch time.
export default model<CachedPlaces>('PlaceSearchCache', new Schema<CachedPlaces>({
  _id: String, data: { type: [Schema.Types.Mixed], required: true },
  checkedAt: { type: String, required: true }, expires: { type: Number, required: true },
}, { versionKey: false }));
