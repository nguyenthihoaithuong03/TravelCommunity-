import { model, Schema } from "mongoose";
import type { GroupPlan } from "../../../shared/groupItinerary.mjs";
export interface ChatEntry { role: "user" | "assistant"; text: string; timestamp: string; revisionId: string }
interface StoredPlan { _id: string; ownerId: string; title?: string; archived?: boolean; revision: number; plan: GroupPlan; chat: ChatEntry[]; history: { versionId: string; snapshot: GroupPlan; createdAt: Date }[] }
// Snapshots are always allow-listed and validated by validatePlan before persistence.
const schema = new Schema<StoredPlan>({
  _id: { type: String, required: true }, ownerId: { type: String, required: true }, revision: { type: Number, required: true },
  plan: { type: Schema.Types.Mixed, required: true },
  title: { type: String, maxlength: 120 }, archived: { type: Boolean, default: false },
  chat: [{ _id: false, role: { type: String, enum: ["user", "assistant"] }, text: String, timestamp: String, revisionId: String }],
  history: [{ _id: false, versionId: String, snapshot: Schema.Types.Mixed, createdAt: Date }],
}, { timestamps: true });
export default model<StoredPlan>("AIItinerary", schema);
