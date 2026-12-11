import PostPhoto from "../models/PostPhoto.js";
import { hasPostPhoto } from "../services/postPhotos.js";
import { followsThroughFriendship } from "../services/friendshipFollowing.js";
import Post from "../models/Post.js";
import { createPostAccessFilter } from "./postController.js";
import type { Response } from "express";
import mongoose from "mongoose";
import cloudinary from "../config/cloudinary.js";
import type { Server } from "socket.io";

import type { AuthRequest } from "../middlewares/authMiddleware.js";
import Conversation from "../models/Conversation.js";
import Message from "../models/Message.js";
import User from "../models/User.js";
import Friendship, {
  createFriendPairKey,
} from "../models/Friendship.js";

const isValidId = (value: unknown): value is string =>
  typeof value === "string" && mongoose.Types.ObjectId.isValid(value);

const hasParticipant = (
  participants: mongoose.Types.ObjectId[],
  userId: string
): boolean => participants.some((id) => id.toString() === userId);

interface MessagingPermissionError {
  status: 403 | 404;
  message: string;
}

const getMessagingPermissionError = async (
  currentUserId: string,
  targetUserId: string
): Promise<MessagingPermissionError | null> => {
  const [currentUser, targetUser] = await Promise.all([
    User.findById(currentUserId).select("blockedUsers"),
    User.findById(targetUserId).select(
      "isActive allowMessagesFrom blockedUsers"
    ),
  ]);

  if (!currentUser || !targetUser?.isActive) {
    return { status: 404, message: "Không tìm thấy người nhận" };
  }

  const isBlocked =
    currentUser.blockedUsers.some((id) => id.toString() === targetUserId) ||
    targetUser.blockedUsers.some((id) => id.toString() === currentUserId);

  if (isBlocked || targetUser.allowMessagesFrom === "nobody") {
    return { status: 403, message: "Không thể nhắn tin cho người này" };
  }

  const targetFollowsCurrent = targetUser.allowMessagesFrom !== "following" ||
    await followsThroughFriendship(targetUserId, currentUserId);

  if (
    targetUser.allowMessagesFrom === "following" &&
    !targetFollowsCurrent
  ) {
    return {
      status: 403,
      message: "Người này chỉ nhận tin nhắn từ tài khoản họ đang theo dõi",
    };
  }

  return null;
};

const emitToParticipants = (
  req: AuthRequest,
  participants: mongoose.Types.ObjectId[],
  event: string,
  payload: unknown
): void => {
  const io = req.app.get("io") as Server | undefined;

  participants.forEach((participantId) => {
    io?.to(`user:${participantId.toString()}`).emit(event, payload);
  });
};

// Tìm bất kỳ người dùng nào để bắt đầu nhắn tin.
export const searchMessageUsers = async (
  req: AuthRequest,
  res: Response
) => {
  try {
    const currentUserId = req.user?.userId;
    const search = String(req.query.search ?? "").trim();

    if (!currentUserId) {
      return res.status(401).json({ success: false, message: "Bạn chưa đăng nhập" });
    }

    const nameGroups: Record<string, string> = {"a": "[a\u00e0\u00e1\u00e2\u00e3\u00e4\u00e5\u0101\u0103\u0105\u1e01\u1ea1\u1ea3\u1ea5\u1ea7\u1ea9\u1eab\u1ead\u1eaf\u1eb1\u1eb3\u1eb5\u1eb7]", "e": "[e\u00e8\u00e9\u00ea\u00eb\u0113\u0115\u0117\u0119\u011b\u1e15\u1e17\u1e19\u1e1b\u1e1d\u1eb9\u1ebb\u1ebd\u1ebf\u1ec1\u1ec3\u1ec5\u1ec7]", "i": "[i\u00ec\u00ed\u00ee\u00ef\u0129\u012b\u012d\u012f\u1e2d\u1e2f\u1ec9\u1ecb]", "o": "[o\u00f2\u00f3\u00f4\u00f5\u00f6\u014d\u014f\u0151\u1e4d\u1e4f\u1e51\u1e53\u1ecd\u1ecf\u1ed1\u1ed3\u1ed5\u1ed7\u1ed9\u1edb\u1edd\u1edf\u1ee1\u1ee3]", "u": "[u\u00f9\u00fa\u00fb\u00fc\u0169\u016b\u016d\u016f\u0171\u0173\u1e73\u1e75\u1e77\u1e79\u1e7b\u1ee5\u1ee7\u1ee9\u1eeb\u1eed\u1eef\u1ef1]", "y": "[y\u00fd\u00ff\u0177\u1e8f\u1e99\u1ef3\u1ef5\u1ef7\u1ef9]", "d": "[d\u010f\u1e0b\u1e0d\u1e0f\u1e11\u1e13\u0111]"};
    const normalized = search.slice(0, 100).normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\u0111/gi, "d").toLowerCase();
    const namePattern = [...normalized].map(char => nameGroups[char] ?? char.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("");
    const users = await User.find({
      _id: { $ne: currentUserId },
      isActive: true,
      ...(search
        ? { fullName: { $regex: namePattern, $options: "i" } }
        : {}),
    })
      .select("fullName avatarUrl hometown lastSeen")
      .sort({ fullName: 1 })
      .limit(30)
      .lean();

    return res.json({ success: true, users });
  } catch (error) {
    console.error("Lỗi tìm người dùng để nhắn tin:", error);
    return res.status(500).json({
      success: false,
      message: "Không thể tìm người dùng",
    });
  }
};

// Lấy các cuộc trò chuyện và số tin nhắn chưa đọc.
export const getConversations = async (
  req: AuthRequest,
  res: Response
) => {
  try {
    const currentUserId = req.user?.userId;

    if (!currentUserId) {
      return res.status(401).json({ success: false, message: "Bạn chưa đăng nhập" });
    }

    // Persist friendship promotion once; accepted conversations never depend on friendship again.
    const friendships = await Friendship.find({
      status: "accepted", $or: [{ requester: currentUserId }, { recipient: currentUserId }],
    });
    for (const friendship of friendships) {
      const otherId = friendship.requester.toString() === currentUserId ? friendship.recipient : friendship.requester;
      const promoted = await Conversation.findOneAndUpdate({
        participants: { $all: [currentUserId, otherId] },
        $or: [{ status: "pending" }, { status: { $exists: false } }],
      }, { $set: { status: "accepted" } }, { new: true });
      if (promoted) emitToParticipants(req, promoted.participants, "conversation:accepted", { conversationId: promoted._id.toString() });
    }

    const conversations = await Conversation.find({
      participants: currentUserId,
    })
      .populate({ path: "participants", select: "fullName avatarUrl lastSeen", match: { isActive: true } })
      .sort({ lastMessageAt: -1 })
      .lean();

    const result = await Promise.all(
      conversations.map(async (conversation) => {
        const participants = conversation.participants as unknown as Array<{
          _id: mongoose.Types.ObjectId;
          fullName: string;
          avatarUrl: string;
          lastSeen?: Date | null;
        }>;
        const otherUser = participants.find(
          (participant) => participant._id.toString() !== currentUserId
        );
        const unreadCount = await Message.countDocuments({
          conversation: conversation._id,
          sender: { $ne: currentUserId },
          readBy: { $ne: currentUserId },
        });

        return {
          ...conversation,
          status: conversation.status ?? "pending",
          participants: undefined,
          otherUser,
          unreadCount,
        };
      })
    );

    return res.json({ success: true, conversations: result });
  } catch (error) {
    console.error("Lỗi lấy danh sách trò chuyện:", error);
    return res.status(500).json({
      success: false,
      message: "Không thể tải danh sách trò chuyện",
    });
  }
};

// Tạo cuộc trò chuyện mới hoặc trả về cuộc trò chuyện đã tồn tại.
export const createOrGetConversation = async (
  req: AuthRequest,
  res: Response
) => {
  try {
    const currentUserId = req.user?.userId;
    const targetUserId = req.params.userId;

    if (!currentUserId || !isValidId(targetUserId)) {
      return res.status(400).json({ success: false, message: "Người nhận không hợp lệ" });
    }

    if (currentUserId === targetUserId) {
      return res.status(400).json({ success: false, message: "Bạn không thể tự nhắn cho mình" });
    }

    let conversation = await Conversation.findOne({
      participants: { $all: [currentUserId, targetUserId] },
    });

    const permissionError = await getMessagingPermissionError(currentUserId, targetUserId);
    if (permissionError) {
      return res.status(permissionError.status).json({ success: false, message: permissionError.message });
    }

    if (!conversation) {
      // PHẦN PHÂN BIỆT BẠN BÈ VÀ NGƯỜI LẠ:
      // bạn bè được mở chat ngay; người lạ vào tin nhắn chờ.
      const areFriends = Boolean(
        await Friendship.exists({
          pairKey: createFriendPairKey(currentUserId, targetUserId),
          status: "accepted",
        })
      );

      conversation = await Conversation.create({
        participants: [currentUserId, targetUserId],
        requestedBy: currentUserId,
        status: areFriends ? "accepted" : "pending",
      });
    }

    const populated = await conversation.populate(
      "participants",
      "fullName avatarUrl lastSeen"
    );

    return res.status(201).json({ success: true, conversation: populated });
  } catch (error) {
    console.error("Lỗi tạo cuộc trò chuyện:", error);
    return res.status(500).json({ success: false, message: "Không thể tạo cuộc trò chuyện" });
  }
};

export const getConversationMessages = async (
  req: AuthRequest,
  res: Response
) => {
  try {
    const currentUserId = req.user?.userId;
    const conversationId = req.params.conversationId;

    if (!currentUserId || !isValidId(conversationId)) {
      return res.status(400).json({ success: false, message: "Cuộc trò chuyện không hợp lệ" });
    }

    const conversation = await Conversation.findById(conversationId);

    if (!conversation || !hasParticipant(conversation.participants, currentUserId)) {
      return res.status(404).json({ success: false, message: "Không tìm thấy cuộc trò chuyện" });
    }

    const messages = await Message.find({ conversation: conversationId })
      .populate("sender", "fullName avatarUrl")
      .sort({ createdAt: -1, _id: -1 })
      .limit(300)
      .lean();

    messages.reverse();

    return res.json({ success: true, messages });
  } catch (error) {
    console.error("Lỗi lấy tin nhắn:", error);
    return res.status(500).json({ success: false, message: "Không thể tải tin nhắn" });
  }
};

export const sendMessage = async (
  req: AuthRequest,
  res: Response
) => {
  try {
    const currentUserId = req.user?.userId;
    const conversationId = req.params.conversationId;
    const content = typeof req.body.content === "string" ? req.body.content.trim() : "";
    const sharedPost: unknown = req.body.sharedPost;
    const sharedPhoto: unknown = req.body.sharedPhoto;
    const shareRequestId: unknown = req.body.shareRequestId;
    const stickerId: unknown = req.body.stickerId;
    const file = req.file;
    const messageType = file ? (file.mimetype.startsWith("image/") ? "image" : "video") : stickerId ? "sticker" : "text";

    if (!currentUserId || !isValidId(conversationId)) {
      return res.status(400).json({ success: false, message: "Cuộc trò chuyện không hợp lệ" });
    }

    if ((!content && messageType === "text" && !sharedPost) || content.length > 2000) {
      return res.status(400).json({ success: false, message: "Tin nhắn phải có từ 1 đến 2000 ký tự" });
    }

    const conversation = await Conversation.findById(conversationId);

    if (!conversation || !hasParticipant(conversation.participants, currentUserId)) {
      return res.status(404).json({ success: false, message: "Không tìm thấy cuộc trò chuyện" });
    }

    if (conversation.status === "rejected") {
      return res.status(403).json({ success: false, message: "Message request was declined" });
    }

    const recipientId = conversation.participants
      .find(participantId => participantId.toString() !== currentUserId)
      ?.toString();
    if (conversation.participants.length !== 2 || !recipientId) {
      return res.status(404).json({ success: false, message: "Không tìm thấy cuộc trò chuyện" });
    }

    const permissionError = await getMessagingPermissionError(currentUserId, recipientId);
    if (permissionError) {
      return res.status(permissionError.status).json({ success: false, message: permissionError.message });
    }

    if (sharedPost !== undefined) {
      if (!isValidId(sharedPost) || typeof shareRequestId !== "string" ||
          !/^[a-zA-Z0-9-]{16,80}$/.test(shareRequestId) || file || stickerId) {
        return res.status(400).json({ success: false, message: "Invalid shared post" });
      }
      const senderFilter = await createPostAccessFilter(currentUserId);
      const recipientFilter = await createPostAccessFilter(recipientId);
      const visible = await Post.findOne({ _id: sharedPost, $and: [senderFilter, recipientFilter] }).select("imageUrls");
      if(sharedPhoto!==undefined && (typeof sharedPhoto!=="string" || !visible || !hasPostPhoto(visible,sharedPhoto))) return res.status(404).json({message:"Photo unavailable"});
      if (!visible) return res.status(403).json({ success: false, message: "Post is unavailable to this conversation" });
      const result = await mongoose.connection.transaction(async session => {
        // Serialize retries on this conversation, including requests with the same key.
        const locked = await Conversation.findOneAndUpdate({
          _id: conversationId, participants: currentUserId, status: { $ne: "rejected" },
        }, { $inc: { __v: 1 } }, { new: true, session });
        if (!locked) throw new Error("Conversation unavailable");
        const existing = await Message.findOne({ conversation: conversationId, sender: currentUserId, shareRequestId }).session(session);
        if (existing) {
          if (existing.sharedPost?.toString() !== sharedPost || existing.sharedPhoto !== sharedPhoto) throw new Error("Share key already used");
          const post = sharedPhoto ? await PostPhoto.findById(String(sharedPhoto)).select("sharesCount").session(session) : await Post.findById(sharedPost).select("sharesCount").session(session);
          return { message: existing, sharesCount: post?.sharesCount ?? 0, status: locked.status, duplicate: true, autoAccept: false };
        }
        const post = await Post.findOneAndUpdate({ _id: sharedPost, $and: [senderFilter, recipientFilter] },
          { $inc: { sharesCount: sharedPhoto ? 0 : 1 } }, { new: true, session });
        if (!post) throw new Error("Post unavailable");
        if(sharedPhoto && !hasPostPhoto(post,String(sharedPhoto))) throw new Error("Photo unavailable");
        const photo = sharedPhoto ? await PostPhoto.findOneAndUpdate({_id:String(sharedPhoto)},{$setOnInsert:{post:post._id},$inc:{sharesCount:1}},{upsert:true,new:true,session}):null;
        const [message] = await Message.create([{
          conversation: conversationId, sender: currentUserId, content: "", messageType: "text",
          sharedPost, ...(sharedPhoto ? {sharedPhoto}:{}), shareRequestId, readBy: [currentUserId],
        }], { session });
        if (!message) throw new Error("Cannot create shared message");
        const autoAccept = false; // Sharing does not accept an incoming request.
        if (autoAccept) locked.status = "accepted";
        locked.lastMessageText = "Shared a post";
        locked.lastMessageAt = message.createdAt;
        await locked.save({ session });
        return { message, sharesCount: photo?.sharesCount ?? post.sharesCount, status: locked.status, duplicate: false, autoAccept };
      });
      await result.message.populate("sender", "fullName avatarUrl");
      const payload = { conversationId, message: result.message, conversationStatus: result.status ?? "pending" };
      if (!result.duplicate) {
        if (result.autoAccept) emitToParticipants(req, conversation.participants, "conversation:accepted", { conversationId });
        emitToParticipants(req, conversation.participants, "message:new", payload);
      }
      return res.status(result.duplicate ? 200 : 201).json({ success: true, ...payload, sharesCount: result.sharesCount });
    }

    if (stickerId && (typeof stickerId !== "string" || !["travel-wave", "travel-mountain", "travel-heart"].includes(stickerId) || file)) {
      return res.status(400).json({ success: false, message: "Invalid sticker" });
    }
    if (file && !validChatFile(file)) {
      return res.status(400).json({ success: false, message: "Invalid attachment (images up to 5 MB, videos up to 25 MB)" });
    }
    const media = file ? await uploadChatFile(file) : undefined;
    const latestRequest = await Conversation.findById(conversationId);
    if (!latestRequest || latestRequest.status === "rejected") {
      if (media) await cloudinary.uploader.destroy(media.publicId, { resource_type: messageType === "video" ? "video" : "image" }).catch(() => undefined);
      return res.status(409).json({ success: false, message: "Message request is no longer available" });
    }
    conversation.status = latestRequest.status ?? "pending";
    let message;
    try {
      message = await Message.create({
        conversation: conversationId,
        sender: currentUserId,
        content,
        messageType,
        ...(typeof stickerId === "string" ? { stickerId } : {}),
        ...(media ? { mediaUrl: media.url, mediaPublicId: media.publicId } : {}),
        readBy: [currentUserId],
      });
    } catch (error) {
      if (media) await cloudinary.uploader.destroy(media.publicId, { resource_type: messageType === "video" ? "video" : "image" }).catch(() => undefined);
      throw error;
    }
    const autoAccept = (conversation.status ?? "pending") === "pending" &&
      conversation.requestedBy.toString() !== currentUserId;
    if (autoAccept) {
      const accepted = await Conversation.findOneAndUpdate({
        _id: conversationId, $or: [{ status: "pending" }, { status: { $exists: false } }],
      }, { $set: { status: "accepted" } }, { new: true });
      if (!accepted) {
        const latest = await Conversation.findById(conversationId);
        if (latest?.status !== "accepted") {
          await Message.deleteOne({ _id: message._id });
          if (media) await cloudinary.uploader.destroy(media.publicId, { resource_type: messageType === "video" ? "video" : "image" }).catch(() => undefined);
          return res.status(409).json({ success: false, message: "Message request changed; please try again" });
        }
      }
      conversation.status = "accepted";
    }
    conversation.lastMessageText = content || (messageType === "sticker" ? "Sticker" : messageType === "video" ? "Video" : "Image");
    conversation.lastMessageAt = message.createdAt;
    await Conversation.updateOne({ _id: conversationId }, {
      $set: { lastMessageText: conversation.lastMessageText, lastMessageAt: message.createdAt },
    });
    if (autoAccept) emitToParticipants(req, conversation.participants, "conversation:accepted", { conversationId });

    const populated = await message.populate("sender", "fullName avatarUrl");
    const payload = {
      conversationId,
      message: populated,
      conversationStatus: conversation.status ?? "pending",
    };

    emitToParticipants(req, conversation.participants, "message:new", payload);

    return res.status(201).json({ success: true, ...payload });
  } catch (error) {
    console.error("Lỗi gửi tin nhắn:", error);
    return res.status(500).json({ success: false, message: "Không thể gửi tin nhắn" });
  }
};

export const acceptConversation = async (
  req: AuthRequest,
  res: Response
) => {
  try {
    const currentUserId = req.user?.userId;
    const conversationId = req.params.conversationId;
    if (!isValidId(conversationId)) {
      return res.status(404).json({ success: false, message: "Không tìm thấy cuộc trò chuyện" });
    }

    const conversation = await Conversation.findById(conversationId);

    if (!currentUserId || !conversation) {
      return res.status(404).json({ success: false, message: "Không tìm thấy cuộc trò chuyện" });
    }

    if (
      !hasParticipant(conversation.participants, currentUserId) ||
      conversation.requestedBy.toString() === currentUserId
    ) {
      return res.status(403).json({ success: false, message: "Bạn không thể chấp nhận yêu cầu này" });
    }

    if (req.body?.action !== undefined && !["accept", "decline"].includes(req.body.action)) {
      return res.status(400).json({ success: false, message: "Invalid request action" });
    }
    const status = req.body?.action === "decline" ? "rejected" : "accepted";
    const changed = await Conversation.findOneAndUpdate({
      _id: conversationId, $or: [{ status: "pending" }, { status: { $exists: false } }],
    }, { $set: { status } }, { new: true });
    if (!changed) {
      const latest = await Conversation.findById(conversationId);
      if (latest?.status === status) return res.json({ success: true, conversation: latest });
      return res.status(409).json({ success: false, message: "Message request already resolved" });
    }
    emitToParticipants(req, conversation.participants,
      status === "accepted" ? "conversation:accepted" : "conversation:rejected",
      { conversationId });
    return res.json({ success: true, conversation: changed });
  } catch (error) {
    console.error("Lỗi chấp nhận cuộc trò chuyện:", error);
    return res.status(500).json({ success: false, message: "Không thể chấp nhận cuộc trò chuyện" });
  }
};

export const markConversationAsRead = async (
  req: AuthRequest,
  res: Response
) => {
  try {
    const currentUserId = req.user?.userId;
    const conversationId = req.params.conversationId;
    if (!isValidId(conversationId)) {
      return res.status(404).json({ success: false, message: "Không tìm thấy cuộc trò chuyện" });
    }

    const conversation = await Conversation.findById(conversationId);

    if (!currentUserId || !conversation || !hasParticipant(conversation.participants, currentUserId)) {
      return res.status(404).json({ success: false, message: "Không tìm thấy cuộc trò chuyện" });
    }

    await Message.updateMany(
      {
        conversation: conversationId,
        sender: { $ne: currentUserId },
        readBy: { $ne: currentUserId },
      },
      { $addToSet: { readBy: currentUserId } }
    );

    emitToParticipants(req, conversation.participants, "messages:read", {
      conversationId,
      userId: currentUserId,
    });

    return res.json({ success: true });
  } catch (error) {
    console.error("Lỗi đánh dấu đã đọc:", error);
    return res.status(500).json({ success: false, message: "Không thể cập nhật trạng thái tin nhắn" });
  }
};

// Check signatures as well as the declared MIME; Cloudinary must decode the file.
const validChatFile = (file: Express.Multer.File): boolean => {
  const b = file.buffer;
  const image = file.mimetype.startsWith("image/");
  if (file.size > (image ? 5 : 25) * 1024 * 1024 || b.length < 12) return false;
  switch (file.mimetype) {
    case "image/jpeg": return b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
    case "image/png": return b.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10]));
    case "image/webp": return b.toString("ascii",0,4) === "RIFF" && b.toString("ascii",8,12) === "WEBP";
    case "video/mp4": return b.toString("ascii",4,8) === "ftyp";
    case "video/webm": return b.subarray(0,4).equals(Buffer.from([0x1a,0x45,0xdf,0xa3])) && b.subarray(0,4096).includes(Buffer.from("webm"));
    default: return false;
  }
};
const uploadChatFile = (file: Express.Multer.File): Promise<{url: string; publicId: string}> =>
  new Promise((resolve, reject) => {
    cloudinary.uploader.upload_stream({
      folder: "travel-community/messages",
      resource_type: file.mimetype.startsWith("video/") ? "video" : "image",
      allowed_formats: file.mimetype.startsWith("video/") ? ["mp4", "webm"] : ["jpg", "jpeg", "png", "webp"],
    }, (error, result) => {
      if (error || !result) return reject(error ?? new Error("Upload failed"));
      resolve({ url: result.secure_url, publicId: result.public_id });
    }).end(file.buffer);
  });

export const updateMessage = async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.user?.userId;
    const messageId = req.params.messageId;
    const action: unknown = req.body.action;
    if (!userId) return res.status(401).json({ success: false, message: "Authentication required" });
    if (!isValidId(messageId) || !["edit", "revoke", "reaction"].includes(String(action))) {
      return res.status(400).json({ success: false, message: "Invalid message action" });
    }
    for (let attempt = 0; attempt < 4; attempt++) {
      const message = await Message.findById(messageId);
      if (!message) return res.status(404).json({ success: false, message: "Message not found" });
      const conversation = await Conversation.findById(message.conversation);
      if (!conversation || !hasParticipant(conversation.participants, userId)) {
        return res.status(404).json({ success: false, message: "Message not found" });
      }
      if (action !== "reaction" && message.sender.toString() !== userId) {
        return res.status(403).json({ success: false, message: "You cannot change this message" });
      }
      if (message.isRevoked) return res.status(409).json({ success: false, message: "Message was revoked" });
      const changes: Record<string, unknown> = {};
      if (action === "edit") {
        const content: unknown = req.body.content;
        if ((message.messageType ?? "text") !== "text" || typeof content !== "string" || !content.trim() || content.trim().length > 2000) {
          return res.status(400).json({ success: false, message: "Invalid text message" });
        }
        changes.content = content.trim();
        changes.isEdited = true;
        changes.editedAt = new Date();
      } else if (action === "revoke") {
        Object.assign(changes, { isRevoked: true, revokedAt: new Date(), content: "", mediaUrl: "", mediaPublicId: "", stickerId: "", reactions: [] });
      } else {
        const emoji: unknown = req.body.emoji;
        if (typeof emoji !== "string" || !["👍", "❤️", "😂", "😮", "😢", "😡"].includes(emoji)) {
          return res.status(400).json({ success: false, message: "Invalid reaction" });
        }
        const reactions = message.reactions ?? [];
        const previous = reactions.find(item => item.userId.toString() === userId);
        changes.reactions = [
          ...reactions.filter(item => item.userId.toString() !== userId).map(item => ({ userId: item.userId, emoji: item.emoji })),
          ...(previous?.emoji === emoji ? [] : [{ userId: new mongoose.Types.ObjectId(userId), emoji }]),
        ];
      }
      // Compare-and-swap avoids lost reactions and edit/revoke races, including legacy records.
      const revision = message.revision ?? 0;
      const updated = await Message.findOneAndUpdate({
        _id: messageId,
        ...(revision === 0 ? { $or: [{ revision: 0 }, { revision: { $exists: false } }] } : { revision }),
        isRevoked: { $ne: true },
      }, { $set: changes, $inc: { revision: 1 } }, { new: true, runValidators: true })
        .populate("sender", "fullName avatarUrl");
      if (!updated) continue;
      if (action !== "reaction") {
        const latest = await Message.findOne({ conversation: conversation._id }).sort({ createdAt: -1, _id: -1 });
        if (latest?._id.toString() === messageId) {
          await Conversation.updateOne({ _id: conversation._id, lastMessageAt: latest.createdAt }, {
            $set: { lastMessageText: latest.isRevoked ? "Tin nhắn đã được thu hồi" : latest.content },
          });
        }
      }
      const payload = { conversationId: conversation._id.toString(), message: updated };
      emitToParticipants(req, conversation.participants,
        action === "edit" ? "message:edited" : action === "revoke" ? "message:revoked" : "message:reaction", payload);
      return res.json({ success: true, ...payload });
    }
    return res.status(409).json({ success: false, message: "Message changed, please try again" });
  } catch (error) {
    console.error("Could not update message:", error);
    return res.status(500).json({ success: false, message: "Could not update message" });
  }
};
