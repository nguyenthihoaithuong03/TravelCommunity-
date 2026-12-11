import mongoose, {
  type Document,
  Schema,
  type Types,
} from "mongoose";

export type PostType = "normal" | "companion_trip";
export type PostVisibility = "public" | "friends" | "private";

export interface IPost extends Document {
  author: Types.ObjectId;
  content: string;
  imageUrls: string[];
  location: string;
  likes: Types.ObjectId[];
  postType: PostType;
  trip: Types.ObjectId | null;

  // PHẦN QUYỀN RIÊNG TƯ BÀI VIẾT
  visibility: PostVisibility;

  isActive: boolean;
  manuallyDeleted: boolean;
  sharesCount: number;
  createdAt: Date;
  updatedAt: Date;
}

const postSchema = new Schema<IPost>(
  {
    author: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    content: {
      type: String,
      required: function (this: IPost) {
        return this.postType === "companion_trip" || (!this.location?.trim() && !this.imageUrls?.length);
      },
      default: "",
      trim: true,
      maxlength: [2000, "Nội dung không được vượt quá 2000 ký tự"],
    },
    imageUrls: { type: [String], default: [] },
    location: {
      type: String,
      trim: true,
      maxlength: [200, "Địa điểm không được vượt quá 200 ký tự"],
      default: "",
    },
    likes: [{ type: Schema.Types.ObjectId, ref: "User" }],
    postType: {
      type: String,
      enum: ["normal", "companion_trip"],
      default: "normal",
      index: true,
    },
    trip: {
      type: Schema.Types.ObjectId,
      ref: "Trip",
      default: null,
      index: true,
    },

    // PHẦN QUYỀN RIÊNG TƯ: bài cũ chưa có trường này
    // vẫn được hiểu là công khai nhờ giá trị mặc định.
    visibility: {
      type: String,
      enum: ["public", "friends", "private"],
      default: "public",
      index: true,
    },
    isActive: { type: Boolean, default: true, index: true },
    manuallyDeleted: { type: Boolean, default: false },
    sharesCount: {
      type: Number,
      default: 0,
      min: [0, "Số lượt chia sẻ không được nhỏ hơn 0"],
    },
  },
  { timestamps: true }
);

// PHẦN KIỂM TRA LIÊN KẾT CHUYẾN ĐI
postSchema.pre("validate", function () {
  if (this.postType === "companion_trip" && !this.trip) {
    this.invalidate("trip", "Bài tìm bạn đồng hành phải liên kết với chuyến đi");
  }
  if (this.postType === "normal" && this.trip) {
    this.invalidate("trip", "Bài viết bình thường không được liên kết với chuyến đi");
  }
});

postSchema.index(
  { trip: 1 },
  {
    unique: true,
    partialFilterExpression: {
      postType: "companion_trip",
      trip: { $type: "objectId" },
    },
  }
);

const Post = mongoose.model<IPost>("Post", postSchema);
export default Post;
