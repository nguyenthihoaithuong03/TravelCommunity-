import mongoose, {
  type Document,
  Schema,
  type Types,
} from "mongoose";

export type FriendshipStatus =
  | "pending"
  | "accepted"
  | "rejected";

export interface IFriendship extends Document {
  requester: Types.ObjectId;
  recipient: Types.ObjectId;
  pairKey: string;
  status: FriendshipStatus;
  createdAt: Date;
  updatedAt: Date;
}

// PHẦN 1: Tạo khóa chung để một cặp người dùng
// không thể gửi hai lời mời ngược chiều nhau.
export const createFriendPairKey = (
  firstUserId: string,
  secondUserId: string
) => {
  return [firstUserId, secondUserId].sort().join(":");
};

const friendshipSchema = new Schema<IFriendship>(
  {
    requester: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    recipient: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    pairKey: {
      type: String,
      required: true,
      unique: true,
      index: true,
    },
    status: {
      type: String,
      enum: ["pending", "accepted", "rejected"],
      default: "pending",
      index: true,
    },
  },
  { timestamps: true }
);

const Friendship = mongoose.model<IFriendship>(
  "Friendship",
  friendshipSchema
);

export default Friendship;
