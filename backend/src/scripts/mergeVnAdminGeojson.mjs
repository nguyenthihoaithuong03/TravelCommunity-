
import fs from "node:fs";
import path from "node:path";

const root = path.resolve("data/vn_admin_new/json/geojson");
const output = path.resolve("data/boundaries");

const provinces = [];
const wards = [];

function addFile(file, target) {
  const json = JSON.parse(fs.readFileSync(file, "utf8"));

  if (json.type !== "FeatureCollection" || json.features?.length !== 1) {
    throw new Error(`GeoJSON không hợp lệ: ${file}`);
  }

  const feature = json.features[0];
  const properties = feature.properties || {};
  const name = properties.fullName || properties.name;

  if (!name || !["Polygon", "MultiPolygon"].includes(feature.geometry?.type)) {
    throw new Error(`Thiếu tên hoặc ranh giới: ${file}`);
  }

  target.push({
    ...feature,
    properties: {
      ...properties,
      name
    }
  });
}

for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
  if (!entry.isDirectory()) continue;

  const folder = path.join(root, entry.name);
  const provinceFile = path.join(folder, `${entry.name}.geojson`);

  addFile(provinceFile, provinces);

  const wardFolder = path.join(folder, "wards");

  for (const file of fs.readdirSync(wardFolder)) {
    if (file.endsWith(".geojson")) {
      addFile(path.join(wardFolder, file), wards);
    }
  }
}

console.log("Số tỉnh/thành:", provinces.length);
console.log("Số xã/phường:", wards.length);

if (provinces.length !== 34 || wards.length !== 3321) {
  throw new Error("Số lượng không khớp. Dừng để kiểm tra dữ liệu.");
}

fs.mkdirSync(output, { recursive: true });

fs.writeFileSync(
  path.join(output, "provinces_34.geojson"),
  JSON.stringify({ type: "FeatureCollection", features: provinces })
);

fs.writeFileSync(
  path.join(output, "wards_3321.geojson"),
  JSON.stringify({ type: "FeatureCollection", features: wards })
);

console.log("Đã gộp GeoJSON thành công.");
