import { findItineraryPlaces } from './osmPlaces.js';
import { getPlacePhoto } from './placePhoto.js';
import {
  readPlaceCache,
  writePlaceCache,
  usableStalePlaceCache
} from './placePersistentCache.js';

const pending = new Map<string, Promise<void>>();

const catalogKey = (lat: number, lon: number) =>
  `illustrated-catalog-v1:${lat}:${lon}`;

export async function getCachedCatalog(
  lat: number,
  lon: number
) {
  const cached = usableStalePlaceCache(
    await readPlaceCache(catalogKey(lat, lon))
  );

  return cached?.data ?? [];
}

export async function prepareCatalog(
  lat: number,
  lon: number
) {
  const key = catalogKey(lat, lon);

  const existing = pending.get(key);
  if (existing) return existing;

  if (pending.size >= 2) return;

  const task = (async () => {
    const places = await findItineraryPlaces(lat, lon);

    const attractions = places.filter(
      place => place.kind === 'sightseeing'
    );

    const oldItems = await getCachedCatalog(lat, lon);

    const items = new Map<string, unknown>();

    for (const item of oldItems) {
      const entry = item as {
        place?: { id: string }
      };

      if (entry.place?.id) {
        items.set(entry.place.id, item);
      }
    }

    for (const place of attractions) {
      if (items.has(place.id)) continue;

      try {
        const photo = await getPlacePhoto(place.id, {
          name: place.name,
          lat: place.latitude,
          lon: place.longitude
        });

        if (!photo?.imageUrl || !photo.sourceUrl) {
          continue;
        }

        items.set(place.id, { place, photo });

        await writePlaceCache(key, {
          data: [...items.values()],
          checkedAt: new Date().toISOString(),
          expires: Date.now() + 86400000
        });
      } catch {
        continue;
      }
    }
  })();

  pending.set(key, task);

  try {
    await task;
  } finally {
    pending.delete(key);
  }
}