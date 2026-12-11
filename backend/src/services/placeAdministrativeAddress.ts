import { readPlaceCache, usableStalePlaceCache } from './placePersistentCache.js';
import { placeCache, reversePlace } from './placeSearchService.js';
import { record } from './itineraryService.js';

export interface AddressPlace { latitude: number; longitude: number; address?: string; province?: string }
export const administrativeParams = (place: AddressPlace) => new URLSearchParams({ lat: String(place.latitude), lon: String(place.longitude), format: 'jsonv2', zoom: '14', addressdetails: '1', 'accept-language': 'vi' });
const failures = new Map<string, number>();
const normalize = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').toLowerCase().trim();

// Query exact original coordinates, requesting administrative detail only.
// Never use the nearest OSM feature's street/house number as this place's address.
export async function administrativeAddress<T extends AddressPlace>(place: T, fetchMissing = false): Promise<T> {
  const params = administrativeParams(place);
  const key = `reverse:${params.toString()}`;
  let cached = usableStalePlaceCache(placeCache.get(key)) ?? usableStalePlaceCache(await readPlaceCache(`nominatim:${key}`));
  if (!cached && fetchMissing && (failures.get(key) ?? 0) < Date.now()) {
    try {
      const result = await reversePlace(params);
      cached = { ...result, expires: Date.now() + 86400000 };
    } catch {
      if (failures.size >= 500) failures.delete(failures.keys().next().value!);
      failures.set(key, Date.now() + 60000);
    }
  }
  return mergeAdministrativeAddress(place, cached?.data[0]);
}

export function mergeAdministrativeAddress<T extends AddressPlace>(place: T, result: unknown): T {
  if (!record(result) || !record(result.address) || result.address.country_code !== 'vn') return place;
  const address = result.address;
  const text = (key: string) => typeof address[key] === 'string' ? address[key].trim() : '';
  const parts = (place.address ?? '').split(',').map(s => s.trim()).filter(Boolean);
  // Some VN boundary responses expose the level-4 name under a nonstandard "yes" key.
  // Accept only an explicit province/municipality label with level-4 ISO evidence.
  const province = text('state') || (/^(Tỉnh|Thành phố)\s+/u.test(text('yes')) && text('ISO3166-2-lvl4') ? text('yes') : '');
  for (const key of ['neighbourhood', 'quarter', 'hamlet', 'village', 'town', 'suburb', 'city_district', 'county', 'city']) {
    const value = text(key);
    if (value && !normalize(parts.join(', ')).includes(normalize(value))) parts.push(value);
  }
  for (const value of [province, text('country')]) {
    if (value && !normalize(parts.join(', ')).includes(normalize(value))) parts.push(value);
  }
  return { ...place, address: parts.join(', '), province: place.province || province };
}
