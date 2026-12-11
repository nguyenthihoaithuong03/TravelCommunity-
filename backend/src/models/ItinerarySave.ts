import { Schema, model } from "mongoose";
// Persistent idempotency receipt, committed in the same transaction as activities.
const schema = new Schema({
  _id: { type: String, required: true },
  payloadHash: { type: String, required: true },
}, { timestamps: true });
export default model("ItinerarySave", schema);
