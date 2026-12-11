import { parseListCursor, listCursor } from "./listCursor.js";
import { createHash } from "node:crypto";
import { Readable } from "node:stream";
import type { Response } from "express";
import mongoose from "mongoose";

import cloudinary from "../config/cloudinary.js";
import type { AuthRequest } from "../middlewares/authMiddleware.js";
import Comment from "../models/Comment.js";
import Post, { type IPost } from "../models/Post.js";
import Notification from "../models/Notification.js";
import Trip from "../models/Trip.js";
import User from "../models/User.js";
import Friendship from "../models/Friendship.js";
import {
  getSocketIO,
} from "../config/socket.js";

interface CreatePostBody {
  content?: string;
  location?: string;
  visibility?: "public" | "friends" | "private";
}

const POST_VISIBILITIES = ["public", "friends", "private"] as const;

// PHẦN QUYỀN XEM: tạo điều kiện MongoDB theo quan hệ bạn bè.
export const createPostAccessFilter = async (
  viewerId: string,
  authorId?: string
): Promise<mongoose.QueryFilter<IPost>> => {
  const activeAuthorIds = await User.distinct("_id", { isActive: true });
  const friendships = await Friendship.find({
    status: "accepted",
    $or: [{ requester: viewerId }, { recipient: viewerId }],
  }).select("requester recipient");

  const friendIds = friendships.map((friendship) =>
    friendship.requester.toString() === viewerId
      ? friendship.recipient
      : friendship.requester
  );

  // Evaluate trip eligibility at read time, including old posts and newly full trips.
  const discoverableTripIds = await Trip.distinct("_id", {isActive:true, visibility:"public"});

  return {
    isActive: true,
    ...(authorId ? { author: authorId } : {}),
    $and: [{ author: { $in: activeAuthorIds } }, {
      $or: [
        { postType: { $ne: "companion_trip" } },
        { postType: "companion_trip", trip: { $in: discoverableTripIds } },
      ],
    }],
    $or: [
      { author: viewerId },
      { visibility: "public" },
      { visibility: { $exists: false } },
      { visibility: "friends", author: { $in: friendIds } },
    ],
  };
};

// Invalidation only: clients must read content through the existing access filter.
export async function emitPostChange(
  postId: string,
  eventType: "post-created" | "post-edited" | "post-deleted" | "post-liked" | "comment-created" | "comment-edited" | "comment-deleted" | "comment-liked",
  commentId?: string,
  previousVisibility?: string,
) {
  try {
    const io = getSocketIO();
    if (!io) return;
    const post = await Post.findById(postId).select("author visibility");
    if (!post) return;
    const payload = { postId, eventType, ...(commentId ? { commentId } : {}) };
    const visibility = post.visibility ?? "public";
    if (visibility === "public" || previousVisibility === "public") {
      io.emit("post-updated", payload);
      return;
    }
    const recipients = new Set([post.author.toString()]);
    if (visibility === "friends" || previousVisibility === "friends") {
      const friendships = await Friendship.find({ status: "accepted", $or: [
        { requester: post.author }, { recipient: post.author },
      ] }).select("requester recipient");
      friendships.forEach(item => recipients.add(
        item.requester.toString() === post.author.toString() ? item.recipient.toString() : item.requester.toString()
      ));
    }
    io.to([...recipients].map(id => `user:${id}`)).emit("post-updated", payload);
  } catch (error) { console.error("Post realtime invalidation failed:", error); }
}

const getRouteParam = (
  value: string | string[] | undefined
): string | undefined => {
  return Array.isArray(value) ? value[0] : value;
};

const uploadPostImage = (
  file: Express.Multer.File
): Promise<string> => {
  return new Promise((resolve, reject) => {
    const uploadStream = cloudinary.uploader.upload_stream(
      {
        folder: "travel-community/posts",
        resource_type: "image",
        transformation: [
          {
            width: 1400,
            height: 1400,
            crop: "limit",
          },
          {
            quality: "auto",
            fetch_format: "auto",
          },
        ],
      },
      (error, result) => {
        if (error) {
          reject(error);
          return;
        }

        if (!result) {
          reject(
            new Error("Cloudinary không trả về kết quả")
          );
          return;
        }

        resolve(result.secure_url);
      }
    );

    Readable.from(file.buffer).pipe(uploadStream);
  });
};

// Tạo bài viết
export const createPost = async (
  req: AuthRequest,
  res: Response
) => {
  try {
    const userId = req.user?.userId;

    if (!userId) {
      return res.status(401).json({
        success: false,
        message: "Bạn chưa đăng nhập",
      });
    }

    const { content, location, visibility = "public" } =
      req.body as CreatePostBody;

    if (!POST_VISIBILITIES.includes(visibility)) {
      return res.status(400).json({
        success: false,
        message: "Quyền riêng tư bài viết không hợp lệ",
      });
    }

    if ((content !== undefined && typeof content !== "string") ||
        (location !== undefined && typeof location !== "string")) {
      return res.status(400).json({ success: false, message: "Invalid post text" });
    }
    const imageFiles = Array.isArray(req.files) ? req.files : [];
    const postContent = content?.trim() || "";
    const postLocation = location?.trim() || "";
    if (!postContent && !postLocation && imageFiles.length === 0) {
      return res.status(400).json({ success: false, message: "Please add content, a location or an image" });
    }
    if (postContent.length > 2000 || postLocation.length > 200) {
      return res.status(400).json({ success: false, message: "Post text exceeds the allowed length" });
    }

    const imageUrls = await Promise.all(
      imageFiles.map((file) => uploadPostImage(file))
    );

    const post = await Post.create({
      author: userId,
      content: postContent,
      location: postLocation,
      imageUrls,
      postType: "normal",
      trip: null,
      visibility,
    });

    await post.populate({ path: "author", select: "fullName email avatarUrl", match: { isActive: true } });

    await emitPostChange(String(post._id), "post-created");

    return res.status(201).json({
      success: true,
      message: "Đăng bài thành công",
      post: {
        ...post.toObject(),
        commentsCount: 0,
      },
    });
  } catch (error) {
    console.error("Lỗi tạo bài viết:", error);

    return res.status(500).json({
      success: false,
      message: "Không thể tạo bài viết",
    });
  }
};

// Lấy danh sách bài viết kèm tổng số bình luận
export const getPosts = async (
  req: AuthRequest,
  res: Response
) => {
  try {
    const viewerId = req.user?.userId;
    if (!viewerId) {
      return res.status(401).json({ success: false, message: "Bạn chưa đăng nhập" });
    }

    let cursor;
    try { cursor = parseListCursor(req.query.cursor); }
    catch { return res.status(400).json({ success: false, message: "Invalid cursor" }); }
    const accessFilter = await createPostAccessFilter(viewerId);
    if (req.query.location !== undefined) {
      if (typeof req.query.location !== "string" || !req.query.location.trim() || req.query.location.length > 200) {
        return res.status(400).json({ success: false, message: "Invalid location" });
      }
      const escaped = req.query.location.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      accessFilter.location = { $regex: escaped, $options: "i" };
    }
    const posts = await Post.find({ $and: [accessFilter, ...(req.query.storiesOnly === "true" ? [{postType:{$ne:"companion_trip"}}] : []), ...(cursor ? [{ $or: [
      { createdAt: { $lt: cursor.createdAt } },
      { createdAt: cursor.createdAt, _id: { $lt: cursor._id } },
    ] }] : [])] })
      .populate({ path: "author", select: "fullName email avatarUrl", match: { isActive: true } })
      .populate({
        path: "trip",
        select:
          "title destination description startDate endDate budget coverImageUrl members status visibility isLookingForCompanions maxMembers",
        populate: [
          {
            path: "owner",
            select: "fullName avatarUrl",
          },
          {
            path: "members",
            select: "fullName avatarUrl",
          },
        ],
      })
      .sort({ createdAt: -1, _id: -1 }).limit(11);
    const hasMore = posts.length > 10;
    const page = posts.slice(0, 10);
    const activeCommentAuthors = await User.distinct("_id", { isActive: true });

    const postsWithCommentsCount = await Promise.all(
      page.filter(post => post.author != null).map(async (post) => {
        const commentsCount = await Comment.countDocuments({ photoId: null,
          author: { $in: activeCommentAuthors },
          post: post._id,
          isActive: true,
        });

        return {
          ...post.toObject(),
          commentsCount,
        };
      })
    );

    return res.status(200).json({
      success: true,
      posts: postsWithCommentsCount,
      hasMore,
      nextCursor: hasMore && page.length ? listCursor(page[page.length - 1]!) : null,
    });
  } catch (error) {
    console.error("Lỗi lấy danh sách bài viết:", error);

    return res.status(500).json({
      success: false,
      message: "Không thể lấy danh sách bài viết",
    });
  }
};

// Sửa bài viết
export const updatePost = async (
  req: AuthRequest,
  res: Response
) => {
  try {
    const userId = req.user?.userId;
    const postId = getRouteParam(req.params.postId);

    if (!userId) {
      return res.status(401).json({
        success: false,
        message: "Bạn chưa đăng nhập",
      });
    }

    if (!postId || !mongoose.isValidObjectId(postId)) {
      return res.status(400).json({
        success: false,
        message: "Mã bài viết không hợp lệ",
      });
    }

    const { content, location, visibility } =
      req.body as CreatePostBody;

    if (visibility !== undefined && !POST_VISIBILITIES.includes(visibility)) {
      return res.status(400).json({
        success: false,
        message: "Quyền riêng tư bài viết không hợp lệ",
      });
    }

    if (typeof content !== "string" || (location !== undefined && typeof location !== "string")) {
      return res.status(400).json({
        success: false,
        message: "Nội dung bài viết không được để trống",
      });
    }

    if (content.trim().length > 2000) {
      return res.status(400).json({
        success: false,
        message: "Nội dung không được vượt quá 2000 ký tự",
      });
    }

    const previousPost = await Post.findOne({ _id: postId, author: userId, isActive: true }).select("visibility content location imageUrls postType trip author isActive");
    if (!previousPost) {
      return res.status(404).json({ success: false, message: "Post not found or access denied" });
    }
    previousPost.content = content.trim();
    previousPost.location = location?.trim() || "";
    // Validate the complete document: location/image-only posts are valid too.
    const validationError = previousPost.validateSync();
    if (validationError) {
      return res.status(400).json({ success: false, message: validationError.message });
    }

    const post = await Post.findOneAndUpdate(
      {
        _id: postId,
        author: userId,
        isActive: true,
      },
      {
        content: content.trim(),
        location: location?.trim() || "",
        ...(visibility !== undefined ? { visibility } : {}),
      },
      {
        new: true,
        // Full document validation above handles conditional content requirements.
      }
    ).populate({ path: "author", select: "fullName email avatarUrl", match: { isActive: true } });

    if (!post) {
      return res.status(404).json({
        success: false,
        message:
          "Không tìm thấy bài viết hoặc bạn không có quyền sửa",
      });
    }

    if (post.postType === "companion_trip") {
      await post.populate({
        path: "trip",
        select:
          "title destination description startDate endDate budget coverImageUrl owner members status visibility isLookingForCompanions maxMembers",
        populate: [
          { path: "owner", select: "fullName avatarUrl" },
          { path: "members", select: "fullName avatarUrl" },
        ],
      });
    }

    const activeCommentAuthors = await User.distinct("_id", { isActive: true });
        const commentsCount = await Comment.countDocuments({ photoId: null,
          author: { $in: activeCommentAuthors },
      post: post._id,
      isActive: true,
    });

    await emitPostChange(String(post._id), "post-edited", undefined, previousPost?.visibility ?? "public");

    return res.status(200).json({
      success: true,
      message: "Cập nhật bài viết thành công",
      post: {
        ...post.toObject(),
        commentsCount,
      },
    });
  } catch (error) {
    console.error("Lỗi sửa bài viết:", error);

    return res.status(500).json({
      success: false,
      message: "Không thể cập nhật bài viết",
    });
  }
};

// Xóa bài viết
export const deletePost = async (
  req: AuthRequest,
  res: Response
) => {
  try {
    const userId = req.user?.userId;
    const postId = getRouteParam(req.params.postId);

    if (!userId) {
      return res.status(401).json({
        success: false,
        message: "Bạn chưa đăng nhập",
      });
    }

    if (!postId || !mongoose.isValidObjectId(postId)) {
      return res.status(400).json({
        success: false,
        message: "Mã bài viết không hợp lệ",
      });
    }

    const existingPost = await Post.findOne({ _id: postId, author: userId }).select("postType");

    const post = await Post.findOneAndUpdate(
      {
        _id: postId,
        author: userId,
        isActive: true,
      },
      { $set: { isActive: false, ...(existingPost?.postType === "companion_trip" ? { manuallyDeleted: true } : {}) } },
      { new: true }
    );

    if (!post) {
      return res.status(404).json({
        success: false,
        message:
          "Không tìm thấy bài viết hoặc bạn không có quyền xóa",
      });
    }

    await emitPostChange(String(post._id), "post-deleted");

    return res.status(200).json({
      success: true,
      message: "Xóa bài viết thành công",
    });
  } catch (error) {
    console.error("Lỗi xóa bài viết:", error);

    return res.status(500).json({
      success: false,
      message: "Không thể xóa bài viết",
    });
  }
};

// Thích hoặc bỏ thích bài viết
export const toggleLikePost = async (
  req: AuthRequest,
  res: Response
) => {
  try {
    const userId = req.user?.userId;
    const postId = getRouteParam(req.params.postId);

    if (!userId) {
      return res.status(401).json({
        success: false,
        message: "Bạn chưa đăng nhập",
      });
    }

    if (!postId || !mongoose.isValidObjectId(postId)) {
      return res.status(400).json({
        success: false,
        message: "Mã bài viết không hợp lệ",
      });
    }

    const post = await Post.findOne({
      _id: postId,
      ...(await createPostAccessFilter(userId)),
    });

    if (!post) {
      return res.status(403).json({
        success: false,
        message: "B\u1ea1n kh\u00f4ng c\u00f3 quy\u1ec1n truy c\u1eadp b\u00e0i vi\u1ebft n\u00e0y",
      });
    }

    const hasLiked = post.likes.some(
      (likedUserId) => likedUserId.toString() === userId
    );

    const objectUserId = new mongoose.Types.ObjectId(userId);
    const updatedPost = await Post.findOneAndUpdate(
      {
        _id: post._id,
        ...(await createPostAccessFilter(userId)),
        likes: hasLiked ? objectUserId : { $ne: objectUserId },
      },
      hasLiked
        ? { $pull: { likes: objectUserId } }
        : { $addToSet: { likes: objectUserId } },
      { new: true }
    );
    // A concurrent request may already have applied this same transition.
    const result = updatedPost ?? await Post.findOne({
      _id: post._id,
      ...(await createPostAccessFilter(userId)),
    });
    if (!result) {
      return res.status(403).json({ success: false, message: "B\u1ea1n kh\u00f4ng c\u00f3 quy\u1ec1n truy c\u1eadp b\u00e0i vi\u1ebft n\u00e0y" });
    }
    const isLiked = result.likes.some(id => id.toString() === userId);

    if (updatedPost && post.author.toString() !== userId) {
      try {
        const notificationFilter = {
          recipient: post.author,
          sender: objectUserId,
          type: "like_post" as const,
          post: post._id,
        };
        if (hasLiked) {
          await Notification.deleteMany(notificationFilter);
        } else {
          const currentUser = await User.findById(userId).select("fullName");
          // The existing _id unique index also protects concurrent upserts.
          // Matching by the original fields keeps existing notifications reusable.
          const notificationId = new mongoose.Types.ObjectId(
            createHash("sha256").update(`like_post:${post._id}:${userId}`).digest("hex").slice(0, 24)
          );
          const inserted = await Notification.updateOne(notificationFilter, {
            $setOnInsert: {
              _id: notificationId,
              ...notificationFilter,
              message: `${currentUser?.fullName || "M\u1ed9t ng\u01b0\u1eddi d\u00f9ng"} \u0111\u00e3 th\u00edch b\u00e0i vi\u1ebft c\u1ee7a b\u1ea1n`,
            },
          }, { upsert: true });
          if (inserted.upsertedCount > 0) {
            const notification = await Notification.findById(inserted.upsertedId);
            if (notification) getSocketIO()?.to(`user:${post.author.toString()}`)
              .emit("new-notification", { notification });
          }
        }
      } catch (notificationError) {
        console.error("Post like notification failed:", notificationError);
      }
    }

    if (updatedPost) await emitPostChange(String(post._id), "post-liked");

    return res.status(200).json({
      success: true,
      message: !isLiked
        ? "Đã bỏ thích bài viết"
        : "Đã thích bài viết",
      isLiked,
      likesCount: result.likes.length,
      likes: result.likes,
    });
  } catch (error) {
    console.error("Lỗi thích bài viết:", error);

    return res.status(500).json({
      success: false,
      message: "Không thể thích bài viết",
    });
  }
};
// Tăng số lượt chia sẻ bài viết
export const sharePost = async (_req: AuthRequest, res: Response) => {
  return res.status(409).json({ success: false, message: "Share a post by sending it through messages" });
};

export const getSharedPostPreview = async (req: AuthRequest, res: Response) => {
  const userId = req.user?.userId;
  const postId = req.params.postId;
  if (!userId || typeof postId !== "string" || !mongoose.isValidObjectId(postId)) return res.status(400).json({ success: false });
  try {
    const post = await Post.findOne({ ...(await createPostAccessFilter(userId)), _id: postId })
      .select("content imageUrls author").populate("author", "fullName avatarUrl");
    if (!post) return res.status(404).json({ success: false });
    return res.json({ success: true, post });
  } catch {
    return res.status(500).json({ success: false });
  }
};// Lấy các bài viết của một người dùng
export const getUserPosts = async (
  req: AuthRequest,
  res: Response
) => {
  try {
    const viewerId = req.user?.userId;
    const userIdParam = req.params.userId;

    const userId = Array.isArray(userIdParam)
      ? userIdParam[0]
      : userIdParam;

    if (
      !userId ||
      !mongoose.isValidObjectId(userId)
    ) {
      return res.status(400).json({
        success: false,
        message: "Mã người dùng không hợp lệ",
      });
    }

    if (!viewerId) {
      return res.status(401).json({ success: false, message: "Bạn chưa đăng nhập" });
    }

    const accessFilter = await createPostAccessFilter(viewerId, userId);
    const posts = await Post.find(accessFilter)
      .populate({ path: "author", select: "fullName email avatarUrl", match: { isActive: true } })
      .populate({
        path: "trip",
        select:
          "title destination description startDate endDate budget coverImageUrl members status visibility isLookingForCompanions maxMembers",
        populate: [
          {
            path: "owner",
            select: "fullName avatarUrl",
          },
          {
            path: "members",
            select: "fullName avatarUrl",
          },
        ],
      })
      .sort({ createdAt: -1 });

    const postsWithCommentsCount =
      await Promise.all(
        posts.filter(post => post.author != null).map(async (post) => {
          const activeCommentAuthors = await User.distinct("_id", { isActive: true });
        const commentsCount =
            await Comment.countDocuments({ photoId: null,
          author: { $in: activeCommentAuthors },
              post: post._id,
              isActive: true,
            });

          return {
            ...post.toObject(),
            commentsCount,
          };
        })
      );

    return res.status(200).json({
      success: true,
      posts: postsWithCommentsCount,
    });
  } catch (error) {
    console.error(
      "Lỗi lấy bài viết người dùng:",
      error
    );

    return res.status(500).json({
      success: false,
      message:
        "Không thể lấy bài viết của người dùng",
    });
  }
};

export const getPostById = async (req: AuthRequest, res: Response) => {
  const userId = req.user?.userId;
  const postId = req.params.postId;
  if (!userId) return res.status(401).json({ success: false, message: "Authentication required" });
  if (typeof postId !== "string" || !mongoose.isValidObjectId(postId)) return res.status(404).json({ success: false, message: "Post unavailable" });
  try {
    const post = await Post.findOne({ ...(await createPostAccessFilter(userId)), _id: postId })
      .populate({ path: "author", select: "fullName email avatarUrl", match: { isActive: true } })
      .populate({ path: "trip", select: "title destination description startDate endDate budget coverImageUrl owner members status visibility isLookingForCompanions maxMembers",
        populate: [{ path: "owner", select: "fullName avatarUrl" }, { path: "members", select: "fullName avatarUrl" }] });
    // Do not reveal whether an inaccessible private post exists.
    if (!post?.author) return res.status(404).json({ success: false, message: "Post unavailable" });
    const activeAuthors = await User.distinct("_id", { isActive: true });
    const commentsCount = await Comment.countDocuments({ photoId: null, post: post._id, isActive: true, author: { $in: activeAuthors } });
    return res.json({ success: true, post: { ...post.toObject(), commentsCount } });
  } catch (error: unknown) {
    console.error("Cannot load post:", error);
    return res.status(500).json({ success: false, message: "Cannot load post" });
  }
};
