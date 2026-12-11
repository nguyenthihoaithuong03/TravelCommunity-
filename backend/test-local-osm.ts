
import 'dotenv/config';
import mongoose from 'mongoose';
import { findLocalPlaces } from './src/services/osmPlaces.js';
import { loadItineraryPlaces } from './src/services/itineraryGrounding.js';
async function main() {
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error('Thiếu MONGODB_URI');

  try {
    await mongoose.connect(uri);

    const places = await findLocalPlaces(11.30, 106.10);

const catalog = await loadItineraryPlaces('Tây Ninh');

console.log('[GEMINI_PLACE_CATALOG]', {
  total: catalog.length,
  hotels: catalog.filter(p => p.kind === 'lodging').length,
  restaurants: catalog.filter(p => p.kind === 'food').length,
  attractions: catalog.filter(p => p.kind === 'sightseeing').length
});

console.log(
  '[SAMPLE_PLACE_IDS]',
  catalog.slice(0, 5).map(p => ({
    id: p.id,
    name: p.name
  }))
);
    console.log('\nKẾT QUẢ TÂY NINH:');

    for (const kind of ['lodging', 'food', 'sightseeing']) {
      const found = places.filter(p => p.kind === kind);

      console.log(`\n${kind}: ${found.length} địa điểm`);

      found.slice(0, 3).forEach(p => {
        console.log('-', p.name, '|', p.address);
      });
    }
  } finally {
    await mongoose.disconnect();
  }
}

main().catch(error => {
  console.error('LỖI:', error.message);
  process.exitCode = 1;
});
