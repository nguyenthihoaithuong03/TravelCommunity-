import mongoose, {
  type Document,
  Schema,
  type Types,
} from "mongoose";

export interface IMessage extends Document {
  conversation: Types.ObjectId;
  sender: Types.ObjectId;
  content: string;
  sharedPost?: Types.ObjectId;
  sharedPhoto?: string;
  shareRequestId?: string;
  messageType: "text" | "image" | "video" | "sticker";
  mediaUrl?: string;
  mediaPublicId?: string;
  stickerId?: string;
  isEdited: boolean;
  editedAt?: Date;
  isRevoked: boolean;
  revokedAt?: Date;
  revision: number;
  reactions: { userId: Types.ObjectId; emoji: string }[];
  readBy: Types.ObjectId[];
  createdAt: Date;
  updatedAt: Date;
}

const messageSchema = new Schema<IMessage>(
  {
    conversation: {
      type: Schema.Types.ObjectId,
      ref: "Conversation",
      required: true,
      index: true,
    },
    sender: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    content: {
      type: String,
      default: "",
      trim: true,
      maxlength: [2000, "Tin nhắn không được vượt quá 2000 ký tự"],
    },
    messageType: { type: String, enum: ["text", "image", "video", "sticker"], default: "text" },
    sharedPost: { type: Schema.Types.ObjectId, ref: "Post" },
    sharedPhoto: String,
    shareRequestId: String,
    mediaUrl: String,
    mediaPublicId: String,
    stickerId: String,
    isEdited: { type: Boolean, default: false },
    editedAt: Date,
    isRevoked: { type: Boolean, default: false },
    revokedAt: Date,
    revision: { type: Number, default: 0 },
    reactions: [{
      _id: false,
      userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
      emoji: { type: String, required: true },
    }],
    readBy: [
      {
        type: Schema.Types.ObjectId,
        ref: "User",
      },
    ],
  },
  {
    timestamps: true,
  }
);

messageSchema.index({ conversation: 1, createdAt: 1 });

const Message = mongoose.model<IMessage>("Message", messageSchema);

export default Message;
