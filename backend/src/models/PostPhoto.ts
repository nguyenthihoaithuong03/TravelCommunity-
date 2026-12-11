import mongoose, { Schema } from "mongoose";
const schema = new Schema({
 _id: { type: String, required: true },
 post: { type: Schema.Types.ObjectId, ref: "Post", required: true, index: true },
 likes: [{ type: Schema.Types.ObjectId, ref: "User" }],
 sharesCount: { type: Number, default: 0 },
}, { timestamps: true });
export default mongoose.model("PostPhoto", schema);
