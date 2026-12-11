import mongoose from "mongoose";

export function parseListCursor(value: unknown) {
  if (value === undefined) return null;
  if (typeof value !== "string") throw new Error("Invalid cursor");
  const [date, id, extra] = value.split("|");
  if (!date || !id || extra !== undefined || !mongoose.isValidObjectId(id) || !Number.isFinite(Date.parse(date))) {
    throw new Error("Invalid cursor");
  }
  return { createdAt: new Date(date), _id: new mongoose.Types.ObjectId(id) };
}

export function listCursor(item: { createdAt: Date; _id: unknown }) {
  return `${item.createdAt.toISOString()}|${String(item._id)}`;
}
