
import dotenv from 'dotenv';
import { fileURLToPath } from 'node:url';
dotenv.config({ path: fileURLToPath(new URL('./.env', import.meta.url)), quiet: true });
import mongoose from 'mongoose';
import { createReadStream, existsSync } from 'node:fs';
import { createInterface } from 'node:readline';

const uri = process.env.MONGODB_URI;
const file = process.argv[2] || fileURLToPath(new URL('./data/osm-places.ndjson', import.meta.url));

if (!uri) throw new Error('Thiếu MONGODB_URI trong .env');
if (!existsSync(file)) throw new Error('Không tìm thấy file dữ liệu OSM');

let processed = 0;
let added = 0;
let updated = 0;
let skipped = 0;
let batch = [];

async function main() {
  await mongoose.connect(uri, {
    serverSelectionTimeoutMS: 10000,
    maxPoolSize: 5
  });

  console.log('Đã kết nối MongoDB');

  const collection = mongoose.connection.collection('osmplaces');
  const retiredIds = new Set(await mongoose.connection.collection('osmplacealiases').distinct('_id'));

  await collection.createIndex({ location: '2dsphere' });
  await collection.createIndex({ kind: 1, normalizedName: 1, _id: 1 });
  await collection.createIndex({ kind: 1, featuredEvidence: 1, normalizedProvince: 1, normalizedName: 1 });

  async function saveBatch() {
    if (!batch.length) return;

    const result = await collection.bulkWrite(batch, {
      ordered: false
    });

    added += result.upsertedCount;
    updated += result.matchedCount;
    batch = [];
    console.log('Batch saved', { processed, added, updated, skipped });
  }

  const reader = createInterface({
    input: createReadStream(file, { encoding: 'utf8' }),
    crlfDelay: Infinity
  });

  for await (const line of reader) {
    if (!line.trim()) continue;

    let p;
    try {
      p = JSON.parse(line);
    } catch {
      skipped++;
      continue;
    }

    if (
      !p || typeof p !== 'object' ||
      typeof p.id !== 'string' ||
      !/^osm-(node|way|relation)-\d+$/.test(p.id) ||
      typeof p.name !== 'string' ||
      !p.name.trim() ||
      !['food', 'lodging', 'sightseeing'].includes(p.kind) ||
      !Number.isFinite(p.latitude) ||
      !Number.isFinite(p.longitude) ||
      Math.abs(p.latitude) > 90 ||
      Math.abs(p.longitude) > 180
    ) {
      skipped++;
      continue;
    }

    if (retiredIds.has(p.id)) { skipped++; continue; }
    const tags = p.osmTags && typeof p.osmTags === 'object' ? Object.fromEntries(Object.entries(p.osmTags).filter(([key,value])=>(['tourism','historic','natural','leisure','wikidata','wikipedia','is_in'].includes(key) || key.startsWith('addr:') || key.startsWith('is_in:')) && typeof value==='string')) : {};
    const referenced = /^Q[1-9]\d*$/.test(tags.wikidata || '') || /^[a-z-]{2,12}:.+/.test(tags.wikipedia || '');
    const attraction = ['attraction','museum','gallery','zoo','theme_park','viewpoint'].includes(tags.tourism) || ['monument','memorial','archaeological_site','castle'].includes(tags.historic) || ['peak','beach','cave_entrance','water'].includes(tags.natural) || tags.leisure==='park';
    const province = typeof p.province==='string' ? p.province.trim() : '';
    batch.push({
      updateOne: {
        filter: { _id: p.id },
        update: {
          $set: {
            name: p.name.trim(),
            normalizedName: p.name.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/\u0111/g,'d').trim(),
            address: typeof p.address === 'string' ? p.address : '',
            kind: p.kind,
            ...(p.osmTags ? { osmTags: tags, featuredEvidence: p.kind==='sightseeing' && referenced && attraction, province, normalizedProvince: province.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/\u0111/g,'d').replace(/^(tinh|thanh pho|tp)\s+/,'').trim() } : {}),
            latitude: p.latitude,
            longitude: p.longitude,
            location: {
              type: 'Point',
              coordinates: [p.longitude, p.latitude]
            },
            source: 'OpenStreetMap',
            sourceUrl: `https://www.openstreetmap.org/${p.id.split('-')[1]}/${p.id.split('-')[2]}`,
            checkedAt: typeof p.checkedAt === 'string' && Number.isFinite(Date.parse(p.checkedAt)) ? p.checkedAt : null,
            updatedAt: new Date()
          }
        },
        upsert: true
      }
    });

    processed++;

    if (batch.length >= 500) {
      await saveBatch();

      if (processed % 5000 === 0) {
        console.log(`Đã xử lý ${processed} địa điểm`);
      }
    }
  }

  await saveBatch();

  console.log('NHẬP THÀNH CÔNG', {
    processed,
    added,
    updated,
    skipped
  });

  console.log('Collection: osmplaces');
}

try {
  await main();
} catch (error) {
  console.error('LỖI:', error.message);
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
