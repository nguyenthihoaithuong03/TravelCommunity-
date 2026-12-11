
import { createOSMStream } from "osm-pbf-parser-node";
import fs from "node:fs/promises";
import path from "node:path";

// Đường dẫn file OSM Việt Nam
const file = path.resolve(
  "data/osm/vietnam-latest.osm.pbf"
);

// File kết quả
const output = path.resolve(
  "data/osm/lodging-nui-ba-den.json"
);

// Tọa độ Núi Bà Đen
const CENTER = {
  lat: 11.3828837,
  lon: 106.1722873
};


const RADIUS = Number(
  process.argv.find(arg => arg.startsWith("--radius="))
    ?.split("=")[1] ?? 5000
);


// Các loại cơ sở lưu trú
const lodgingTypes = new Set([
  "hotel",
  "motel",
  "hostel",
  "guest_house",
  "apartment",
  "chalet",
  "resort",
  "homestay"
]);

function isLodging(tags = {}) {
  return lodgingTypes.has(tags.tourism);
}

// Tính khoảng cách theo Haversine
function distance(a, b) {
  const r = Math.PI / 180;

  const dLat = (b.lat - a.lat) * r;
  const dLon = (b.lon - a.lon) * r;

  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(a.lat * r) *
      Math.cos(b.lat * r) *
      Math.sin(dLon / 2) ** 2;

  return 12742000 * Math.asin(
    Math.min(1, Math.sqrt(h))
  );
}

// Chuyển đối tượng OSM thành dữ liệu địa điểm
function details(item, point, approximate = false) {
  const tags = item.tags || {};
  const meters = distance(CENTER, point);

  return {
    id: `osm-${item.type}-${item.id}`,
    name: tags.name || tags["name:vi"] || "",
    type: tags.tourism,

    latitude: point.lat,
    longitude: point.lon,

    distanceMeters: Math.round(meters),

    approximateCoordinates: approximate,

    address: [
      tags["addr:housenumber"],
      tags["addr:street"],
      tags["addr:suburb"],
      tags["addr:city"],
      tags["addr:province"]
    ].filter(Boolean).join(", "),

    osmTags: tags
  };
}

async function main() {
  // Kiểm tra file PBF tồn tại
  await fs.access(file);

  const results = [];
  const ways = [];
  const neededNodes = new Set();

  console.log("Đang đọc dữ liệu OSM Việt Nam...");

  // Lần 1: tìm node và way lưu trú
  for await (const item of createOSMStream(file)) {
    if (!isLodging(item.tags)) continue;

    if (item.type === "node") {
      if (
        !Number.isFinite(item.lat) ||
        !Number.isFinite(item.lon)
      ) {
        continue;
      }

      const point = {
        lat: item.lat,
        lon: item.lon
      };

      if (distance(CENTER, point) <= RADIUS) {
        results.push(details(item, point));
      }
    }

    if (
      item.type === "way" &&
      Array.isArray(item.refs) &&
      item.refs.length >= 3
    ) {
      ways.push(item);

      for (const ref of item.refs) {
        neededNodes.add(ref);
      }
    }
  }

  console.log(
    "Số way lưu trú tìm được trên toàn Việt Nam:",
    ways.length
  );

  // Lần 2: lấy tọa độ của các node thuộc way
  const locations = new Map();

  console.log("Đang xác định tọa độ nơi lưu trú...");

  for await (
    const item of createOSMStream(file, {
      withTags: false
    })
  ) {
    if (
      item.type === "node" &&
      neededNodes.has(item.id) &&
      Number.isFinite(item.lat) &&
      Number.isFinite(item.lon)
    ) {
      locations.set(item.id, {
        lat: item.lat,
        lon: item.lon
      });
    }
  }

  // Xử lý các đối tượng way
  for (const way of ways) {
    const refs = [...new Set(way.refs)];

    const points = refs.map(
      (id) => locations.get(id)
    );

    if (
      points.length < 3 ||
      points.some((p) => !p)
    ) {
      continue;
    }

    // Tọa độ trung bình các đỉnh, chỉ dùng để sàng lọc
    const point = {
      lat:
        points.reduce((sum, p) => sum + p.lat, 0) /
        points.length,

      lon:
        points.reduce((sum, p) => sum + p.lon, 0) /
        points.length
    };

    if (distance(CENTER, point) <= RADIUS) {
      results.push(details(way, point, true));
    }
  }

  // Giữ các địa điểm có tên
  const namedResults = results
    .filter((p) => p.name.trim())
    .sort(
      (a, b) => a.distanceMeters - b.distanceMeters
    );

  // Tạo thư mục nếu chưa có
  await fs.mkdir(
    path.dirname(output),
    { recursive: true }
  );

  // Xuất kết quả JSON
  await fs.writeFile(
    output,
    JSON.stringify(namedResults, null, 2),
    "utf8"
  );

  console.log("\n===== KẾT QUẢ =====");

  console.log(
    "Tổng địa điểm lưu trú có tên trong 5 km:",
    namedResults.length
  );

  console.table(
    namedResults.slice(0, 20).map((p) => ({
      name: p.name,
      type: p.type,
      distance: `${p.distanceMeters} m`,
      osmId: p.id
    }))
  );

  console.log("\nFile kết quả:", output);

  console.log(
    "Chưa thay đổi MongoDB. Tọa độ way chỉ là ước lượng."
  );
}

main().catch((error) => {
  console.error("Lỗi đọc OSM:", error);
  process.exitCode = 1;
});
