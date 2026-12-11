
import "dotenv/config";
import mongoose from "mongoose";
import fs from "node:fs/promises";
import path from "node:path";

const argumentsList = process.argv.slice(2);
const arg = (name) =>
  argumentsList
    .find((v) => v.startsWith(`--${name}=`))
    ?.slice(name.length + 3);

const APPLY = argumentsList.includes("--apply");
const DB_NAME = arg("db");
const PROVINCE_FILE = arg("province");
const DISTRICT_FILE = arg("district");
const WARD_FILE = arg("ward");

if (!DB_NAME || !PROVINCE_FILE) {
  console.error(
    "Cần --db=test và --province=đường_dẫn_geojson"
  );
  process.exit(1);
}

const normalize = (value) =>
  String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .toLowerCase()
    .trim()
    .replace(/\s+/g, " ");

const missing = (value) =>
  typeof value !== "string" || !value.trim();

const text = (value) =>
  typeof value === "string" ? value.trim() : "";

function polygons(geometry) {
  if (geometry?.type === "Polygon")
    return [geometry.coordinates];

  if (geometry?.type === "MultiPolygon")
    return geometry.coordinates;

  return [];
}

function onSegment(x, y, a, b) {
  const cross =
    (x - a[0]) * (b[1] - a[1]) -
    (y - a[1]) * (b[0] - a[0]);

  return (
    Math.abs(cross) < 1e-10 &&
    x >= Math.min(a[0], b[0]) - 1e-10 &&
    x <= Math.max(a[0], b[0]) + 1e-10 &&
    y >= Math.min(a[1], b[1]) - 1e-10 &&
    y <= Math.max(a[1], b[1]) + 1e-10
  );
}

function insideRing(x, y, ring) {
  let inside = false;

  for (let i = 0, j = ring.length - 1;
    i < ring.length; j = i++) {
    const a = ring[i];
    const b = ring[j];

    if (onSegment(x, y, a, b)) return true;

    if (
      (a[1] > y) !== (b[1] > y) &&
      x <
        ((b[0] - a[0]) * (y - a[1])) /
          (b[1] - a[1]) +
          a[0]
    ) {
      inside = !inside;
    }
  }

  return inside;
}

function insideGeometry(x, y, geometry) {
  return polygons(geometry).some((poly) => {
    if (!poly.length || !insideRing(x, y, poly[0]))
      return false;

    return !poly.slice(1).some(
      (hole) => insideRing(x, y, hole)
    );
  });
}

function featureName(properties, level) {
  const keys = {
    province: [
      "NAME_1", "shapeName", "name",
      "Name", "province", "ten_tinh"
    ],
    district: [
      "NAME_2", "shapeName", "name",
      "Name", "district", "ten_huyen"
    ],
    ward: [
      "NAME_3", "shapeName", "name",
      "Name", "ward", "ten_xa"
    ]
  }[level];

  for (const key of keys) {
    const name = text(properties?.[key]);
    if (name) return name;
  }

  return "";
}

const CELL = 0.25;

function cellKey(x, y) {
  return `${Math.floor(x / CELL)}:${Math.floor(y / CELL)}`;
}

async function loadLayer(file, level) {
  if (!file) return null;

  const geo = JSON.parse(await fs.readFile(file, "utf8"));

  if (
    geo.type !== "FeatureCollection" ||
    !Array.isArray(geo.features)
  ) {
    throw new Error(`${file}: GeoJSON không hợp lệ`);
  }

  const grid = new Map();
  let loaded = 0;

  for (const feature of geo.features) {
    const name = featureName(feature.properties, level);
    const groups = polygons(feature.geometry);

    if (!name || !groups.length) continue;

    let minX = Infinity, maxX = -Infinity;
    let minY = Infinity, maxY = -Infinity;

    for (const poly of groups)
      for (const ring of poly)
        for (const [x, y] of ring) {
          minX = Math.min(minX, x);
          maxX = Math.max(maxX, x);
          minY = Math.min(minY, y);
          maxY = Math.max(maxY, y);
        }

    if (!Number.isFinite(minX)) continue;

    const item = {
      name,
      geometry: feature.geometry,
      minX, maxX, minY, maxY
    };

    for (
      let x = Math.floor(minX / CELL);
      x <= Math.floor(maxX / CELL);
      x++
    ) {
      for (
        let y = Math.floor(minY / CELL);
        y <= Math.floor(maxY / CELL);
        y++
      ) {
        const key = `${x}:${y}`;
        if (!grid.has(key)) grid.set(key, []);
        grid.get(key).push(item);
      }
    }

    loaded++;
  }

  if (!loaded) {
    throw new Error(`Không đọc được ranh giới: ${file}`);
  }

  console.log(`${level}: ${loaded} vùng`);
  return grid;
}

function findRegion(grid, lon, lat) {
  if (!grid) return "";

  const matches = new Set();

  for (const feature of grid.get(cellKey(lon, lat)) || []) {
    if (
      lon < feature.minX ||
      lon > feature.maxX ||
      lat < feature.minY ||
      lat > feature.maxY
    ) continue;

    if (insideGeometry(lon, lat, feature.geometry))
      matches.add(feature.name);
  }

  // Có nhiều tên vùng chồng lấn: không tự chọn.
  return matches.size === 1 ? [...matches][0] : "";
}

function coordinates(place) {
  const c = place.location?.coordinates;
  if (!Array.isArray(c) || c.length < 2) return null;

  const [lon, lat] = c;

  if (
    typeof lon !== "number" ||
    typeof lat !== "number" ||
    !Number.isFinite(lon) ||
    !Number.isFinite(lat) ||
    Math.abs(lon) > 180 ||
    Math.abs(lat) > 90
  ) return null;

  return { lon, lat };
}


function buildAddress(place, ward, district, province) {
  const tags = place.osmTags || {};

  let raw = text(place.address) || text(tags["addr:full"]);

  // Xóa tọa độ được lưu nhầm thành địa chỉ
  raw = raw.replace(
    /^\s*-?\d{1,2}(?:\.\d+)?\s*,\s*-?\d{1,3}(?:\.\d+)?\s*(?:,\s*)?/,
    ""
  ).trim();

  const normalizeAdmin = (value) =>
    normalize(value).replace(
      /^(tinh|thanh pho|phuong|xa|thi tran|quan|huyen|thi xa|dac khu)\s+/,
      ""
    );

  // Bỏ thành phần hành chính cũ để tránh ghép trùng
  const administrativePrefix =
    /^(phuong|xa|thi tran|quan|huyen|thi xa|tinh|thanh pho|dac khu|viet nam)\b/;

  const parts = raw
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean)
    .filter((part) =>
      !administrativePrefix.test(normalize(part))
    )
    .filter((part) =>
      ![ward, district, province].some(
        (admin) =>
          admin &&
          normalizeAdmin(part) === normalizeAdmin(admin)
      )
    );

  // Giữ số nhà và tên đường từ OSM nếu có
  const street = [
    text(tags["addr:housenumber"]),
    text(tags["addr:street"])
  ].filter(Boolean).join(" ");

  if (
    street &&
    !parts.some((part) =>
      normalize(part).includes(normalize(street))
    )
  ) {
    parts.unshift(street);
  }

  // Thêm địa giới hành chính đã xác minh
  for (const admin of [ward, district, province, "Việt Nam"]) {
    if (
      admin &&
      !parts.some(
        (part) =>
          normalizeAdmin(part) === normalizeAdmin(admin)
      )
    ) {
      parts.push(admin);
    }
  }

  return parts.join(", ");
}
function distanceMeters(a, b) {
  const radius = 6371000;
  const r = Math.PI / 180;
  const dLat = (b.lat - a.lat) * r;
  const dLon = (b.lon - a.lon) * r;

  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(a.lat * r) *
      Math.cos(b.lat * r) *
      Math.sin(dLon / 2) ** 2;

  return 2 * radius * Math.asin(
    Math.min(1, Math.sqrt(h))
  );
}

function duplicateCandidates(rows) {
  const buckets = new Map();
  const result = [];
  const size = 0.001;

  for (const place of rows) {
    const c = coordinates(place);
    const name = normalize(place.name);

    if (!c || !name) continue;

    const group = `${place.kind}|${name}`;
    const x = Math.floor(c.lon / size);
    const y = Math.floor(c.lat / size);

    for (let dx = -1; dx <= 1; dx++)
      for (let dy = -1; dy <= 1; dy++) {
        const key = `${group}|${x + dx}:${y + dy}`;

        for (const other of buckets.get(key) || []) {
          const meters = distanceMeters(c, other.c);

          if (meters <= 100) {
            result.push({
              firstId: other.place._id,
              secondId: place._id,
              name: place.name,
              kind: place.kind,
              distanceMeters: Math.round(meters),
              firstAddress: other.place.address || "",
              secondAddress: place.address || "",
              needsReview: true
            });
          }
        }
      }

    const ownKey = `${group}|${x}:${y}`;

    if (!buckets.has(ownKey))
      buckets.set(ownKey, []);

    buckets.get(ownKey).push({ place, c });
  }

  return result;
}

function stats(rows) {
  return {
    total: rows.length,
    missingAddress: rows.filter(
      (p) => missing(p.address)
    ).length,
    missingProvince: rows.filter(
      (p) => missing(p.province)
    ).length
  };
}

const projection = {
  _id: 1,
  name: 1,
  kind: 1,
  address: 1,
  province: 1,
  osmTags: 1,
  location: 1
};

async function main() {
  const uri =
    process.env.MONGODB_URI ||
    process.env.MONGO_URI ||
    process.env.MONGO_DB_URI;

  if (!uri) {
    throw new Error("Không tìm thấy MongoDB URI trong .env");
  }

  const provinces = await loadLayer(
    PROVINCE_FILE, "province"
  );

  const districts = await loadLayer(
    DISTRICT_FILE, "district"
  );

  const wards = await loadLayer(
    WARD_FILE, "ward"
  );

  await mongoose.connect(uri, { dbName: DB_NAME });

  const db = mongoose.connection.db;

  if (db.databaseName !== DB_NAME)
    throw new Error("Sai database. Dừng cập nhật.");

  console.log("Đang xử lý database:", db.databaseName);

  const collection = db.collection("osmplaces");
  const rows = await collection.find(
    {}, { projection }
  ).toArray();

  const before = stats(rows);
  const changes = [];
  const unmatched = [];

  let foundWard = 0;
  let foundDistrict = 0;
  let conflicts = 0;

  for (const place of rows) {
    const c = coordinates(place);

    if (!c) {
      unmatched.push({ id: place._id, reason: "invalid_coordinates" });
      continue;
    }

    const province = findRegion(
      provinces, c.lon, c.lat
    );

    // Không có ranh giới xác minh: giữ nguyên.
    if (!province) {
      unmatched.push({ id: place._id, reason: "no_province_match" });
      continue;
    }

    const oldProvince = text(place.province);

    if (
      oldProvince &&
      normalize(oldProvince) !== normalize(province)
    ) {
      conflicts++;
      unmatched.push({
        id: place._id,
        reason: "province_conflict",
        existing: oldProvince,
        boundary: province
      });
      continue;
    }

    const district = findRegion(
      districts, c.lon, c.lat
    );

    const ward = findRegion(
      wards, c.lon, c.lat
    );

    if (district) foundDistrict++;
    if (ward) foundWard++;

    const nextProvince = oldProvince || province;
    const nextAddress = buildAddress(
      place, ward, district, province
    );

    const set = {};

    if (nextProvince !== (place.province || ""))
      set.province = nextProvince;

    if (nextAddress !== (place.address || ""))
      set.address = nextAddress;

    if (Object.keys(set).length) {
      changes.push({
        id: place._id,
        old: place,
        set
      });
    }
  }

  const directory = path.join(
    process.cwd(),
    "backups",
    `osm-continue-${Date.now()}`
  );

  await fs.mkdir(directory, { recursive: true });

  // Lưu toàn bộ bản ghi sẽ thay đổi trước khi ghi DB.
  await fs.writeFile(
    path.join(directory, "backup.jsonl"),
    changes.map((item) =>
      JSON.stringify(item.old)
    ).join("\n") + "\n"
  );

  await fs.writeFile(
    path.join(directory, "unmatched.json"),
    JSON.stringify(unmatched, null, 2)
  );

  if (APPLY) {
    for (let i = 0; i < changes.length; i += 250) {
      const chunk = changes.slice(i, i + 250);

      await collection.bulkWrite(
        chunk.map(({ id, set }) => ({
          updateOne: {
            filter: { _id: id },
            update: { $set: set }
          }
        })),
        { ordered: true }
      );
    }
  }

  const afterRows = APPLY
    ? await collection.find({}, { projection }).toArray()
    : rows;

  const after = stats(afterRows);
  const duplicates = duplicateCandidates(afterRows);

  await fs.writeFile(
    path.join(directory, "duplicate-review.json"),
    JSON.stringify(duplicates, null, 2)
  );

  const sample = await collection.findOne(
    { _id: "osm-way-449263549" },
    { projection }
  );

  const report = {
    database: db.databaseName,
    mode: APPLY ? "APPLIED" : "DRY_RUN",
    before,
    after,
    plannedUpdates: changes.length,
    remainingDuplicatePairs: duplicates.length,
    matchedDistrict: foundDistrict,
    matchedWard: foundWard,
    conflictingProvince: conflicts,
    unmatched: unmatched.length,
    sampleBaiDinh: sample,
    backupDirectory: directory
  };

  await fs.writeFile(
    path.join(directory, "report.json"),
    JSON.stringify(report, null, 2)
  );

  console.log(JSON.stringify(report, null, 2));

const step = Math.max(1, Math.floor(changes.length / 30));

const preview = changes
  .filter((_, index) => index % step === 0)
  .slice(0, 30)
  .map(({ id, old, set }) => ({
    id,
    name: old.name,
    oldAddress: old.address || "",
    newAddress: set.address ?? old.address ?? "",
    oldProvince: old.province || "",
    newProvince: set.province ?? old.province ?? ""
  }));

await fs.writeFile(
  path.join(directory, "preview.json"),
  JSON.stringify(preview, null, 2),
  "utf8"
);

console.log("Đã xuất 30 địa điểm mẫu:", directory);

  if (!APPLY) {
    console.log(
      "\nDRY-RUN: Chưa cập nhật hoặc xóa dữ liệu."
    );
  }

  console.log(
    "\nCác cặp nghi trùng chỉ được xuất ra để kiểm tra, chưa bị xóa."
  );
}

try {
  await main();
} catch (error) {
  console.error("OSM CLEANUP ERROR:", error);
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
