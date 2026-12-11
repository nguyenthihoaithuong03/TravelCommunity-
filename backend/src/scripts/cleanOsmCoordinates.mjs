
import "dotenv/config";
import mongoose from "mongoose";
import fs from "node:fs/promises";
import path from "node:path";

const APPLY = process.argv.includes("--apply");
const DB = "test";

function cleanAddress(address) {
  if (typeof address !== "string") return address;

  // Nhận diện cặp tọa độ thập phân ở mọi vị trí
  const gpsRegex =
    /(?:gps|tọa độ|toa do|coordinates?)?\s*[:：]?\s*\(?\s*([+-]?\d{1,3}\.\d{3,})\s*[,;|/\s]+\s*([+-]?\d{1,3}\.\d{3,})\s*\)?/giu;

  return address
    .replace(gpsRegex, (match, a, b) => {
      const x = Number(a);
      const y = Number(b);

      const valid =
        (Math.abs(x) <= 90 && Math.abs(y) <= 180) ||
        (Math.abs(y) <= 90 && Math.abs(x) <= 180);

      return valid ? "" : match;
    })
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean)
    .join(", ");
}

async function main() {
  const uri =
    process.env.MONGODB_URI ||
    process.env.MONGO_URI ||
    process.env.MONGO_DB_URI;

  if (!uri) throw new Error("Thiếu MongoDB URI");

  await mongoose.connect(uri, { dbName: DB });

  const db = mongoose.connection.db;
  if (db.databaseName !== DB) {
    throw new Error("Sai database");
  }

  const collection = db.collection("osmplaces");
  const changes = [];

  const cursor = collection.find(
    {},
    { projection: { _id: 1, name: 1, address: 1 } }
  );

  for await (const place of cursor) {
    const oldAddress = place.address;
    const newAddress = cleanAddress(oldAddress);

    if (newAddress !== oldAddress) {
      changes.push({
        id: place._id,
        name: place.name,
        oldAddress,
        newAddress
      });
    }
  }

  const backupDir = path.resolve(
    "backups",
    `osm-coordinate-cleanup-${Date.now()}`
  );

  await fs.mkdir(backupDir, { recursive: true });

  await fs.writeFile(
    path.join(backupDir, "changes.json"),
    JSON.stringify(changes, null, 2),
    "utf8"
  );

  console.log("Database:", db.databaseName);
  console.log("Chế độ:", APPLY ? "APPLY" : "DRY_RUN");
  console.log("Số địa chỉ cần sửa:", changes.length);
  console.log("Mẫu thay đổi:", changes.slice(0, 10));
  console.log("Backup:", backupDir);

  if (APPLY) {
    let updated = 0;

    for (let i = 0; i < changes.length; i += 200) {
      const batch = changes.slice(i, i + 200);

      const result = await collection.bulkWrite(
        batch.map((item) => ({
          updateOne: {
            filter: {
              _id: item.id,
              address: item.oldAddress
            },
            update: {
              $set: { address: item.newAddress }
            }
          }
        }))
      );

      updated += result.modifiedCount;
    }

    console.log("Đã cập nhật:", updated);
  } else {
    console.log("Chưa thay đổi MongoDB.");
  }

  await mongoose.disconnect();
}

main().catch(async (error) => {
  console.error(error);
  await mongoose.disconnect();
  process.exitCode = 1;
});
