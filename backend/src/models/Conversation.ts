import mongoose, {
  type Document,
  Schema,
  type Types,
} from "mongoose";

export interface IConversation extends Document {
  participants: Types.ObjectId[];
  requestedBy: Types.ObjectId;
  status: "pending" | "accepted" | "rejected";
  lastMessageText: string;
  lastMessageAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

const conversationSchema = new Schema<IConversation>(
  {
    participants: {
      type: [Schema.Types.ObjectId],
      ref: "User",
      required: true,
      validate: {
        validator: (participants: Types.ObjectId[]) =>
          participants.length === 2,
        message: "Cuộc trò chuyện phải có đúng 2 người",
      },
    },
    requestedBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    status: {
      type: String,
      enum: ["pending", "accepted", "rejected"],
      default: "pending",
    },
    lastMessageText: {
      type: String,
      trim: true,
      default: "",
    },
    lastMessageAt: {
      type: Date,
      default: Date.now,
    },
  },
  {
    timestamps: true,
  }
);

conversationSchema.index({ participants: 1 });
conversationSchema.index({ lastMessageAt: -1 });

const Conversation = mongoose.model<IConversation>(
  "Conversation",
  conversationSchema
);

export default Conversation;
