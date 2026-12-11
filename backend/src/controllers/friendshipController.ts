import type { Response } from "express";
import mongoose from "mongoose";

import { getSocketIO } from "../config/socket.js";
import type { AuthRequest } from "../middlewares/authMiddleware.js";
import Friendship, {
  createFriendPairKey,
} from "../models/Friendship.js";
import Notification from "../models/Notification.js";
import User from "../models/User.js";

const getParam = (value: string | string[] | undefined) =>
  Array.isArray(value) ? value[0] : value;

const emitNotification = (recipientId: string) => {
  getSocketIO()
    ?.to(`user:${recipientId}`)
    .emit("new-notification");
};

const emitFriendship = (first: string, second: string) => {
  getSocketIO()?.to([`user:${first}`, `user:${second}`]).emit("friendship-updated");
};

// PHẦN 1: Xem trạng thái kết bạn giữa hai người.
export const getFriendshipStatus = async (
  req: AuthRequest,
  res: Response
) => {
  const currentUserId = req.user?.userId;
  const targetUserId = getParam(req.params.userId);

  if (!currentUserId || !targetUserId) {
    return res.status(400).json({
      success: false,
      message: "Thông tin người dùng không hợp lệ",
    });
  }

  if (currentUserId === targetUserId) {
    return res.json({ success: true, state: "self" });
  }

  const friendship = await Friendship.findOne({
    pairKey: createFriendPairKey(currentUserId, targetUserId),
  });

  if (!friendship || friendship.status === "rejected") {
    return res.json({ success: true, state: "none" });
  }

  const state =
    friendship.status === "accepted"
      ? "friends"
      : friendship.requester.toString() === currentUserId
        ? "outgoing_pending"
        : "incoming_pending";

  return res.json({
    success: true,
    state,
    friendshipId: friendship._id,
  });
};

// PHẦN 2: Gửi lời mời kết bạn.
export const sendFriendRequest = async (
  req: AuthRequest,
  res: Response
) => {
  try {
    const requesterId = req.user?.userId;
    const recipientId = getParam(req.params.userId);

    if (
      !requesterId ||
      !recipientId ||
      !mongoose.isValidObjectId(recipientId) ||
      requesterId === recipientId
    ) {
      return res.status(400).json({
        success: false,
        message: "Không thể gửi lời mời kết bạn",
      });
    }

    const recipientExists = await User.exists({ _id: recipientId });
    if (!recipientExists) {
      return res.status(404).json({
        success: false,
        message: "Không tìm thấy người dùng",
      });
    }

    const friendship = await Friendship.db.transaction(async session => {
      const friendship = await Friendship.findOneAndUpdate({
      pairKey: createFriendPairKey(requesterId, recipientId), status: "rejected",
    }, { $set: {
      requester: requesterId,
      recipient: recipientId,
      pairKey: createFriendPairKey(requesterId, recipientId),
      status: "pending",
    } }, { new: true, upsert: true, runValidators: true, session });

    const requester = await User.findById(requesterId).select("fullName").session(session);
    await Notification.create([{
      recipient: recipientId,
      sender: requesterId,
      type: "friend_request",
      message: `${requester?.fullName || "Một người dùng"} đã gửi cho bạn lời mời kết bạn.`,
    }], { session });
      return friendship;
    });
    emitFriendship(requesterId, recipientId);
    emitNotification(recipientId);

    return res.status(201).json({
      success: true,
      message: "Đã gửi lời mời kết bạn",
      friendship,
    });
  } catch (error: any) {
    if (error?.code === 11000) {
      return res.status(409).json({
        success: false,
        message: "Hai bạn đã là bạn bè hoặc đã có lời mời đang chờ",
      });
    }
    return res.status(500).json({
      success: false,
      message: "Không thể gửi lời mời kết bạn",
    });
  }
};

// PHẦN 3: Chấp nhận hoặc từ chối lời mời.
export const respondFriendRequest = async (
  req: AuthRequest,
  res: Response
) => {
  const currentUserId = req.user?.userId;
  const friendshipId = getParam(req.params.friendshipId);
  const action = req.body?.action as "accept" | "decline";

  if (!currentUserId || !friendshipId || !["accept", "decline"].includes(action)) {
    return res.status(400).json({
      success: false,
      message: "Yêu cầu không hợp lệ",
    });
  }

  const friendship = await Friendship.findOne({
    _id: friendshipId,
    recipient: currentUserId,
    status: "pending",
  });

  if (!friendship) {
    return res.status(404).json({
      success: false,
      message: "Không tìm thấy lời mời kết bạn",
    });
  }

  if (action === "decline") {
    const changed = await Friendship.db.transaction(async session => {
      const rejected = await Friendship.findOneAndUpdate(
        { _id: friendshipId, recipient: currentUserId, status: "pending" },
        { $set: { status: "rejected" } }, { new: true, session });
      if (!rejected) return false;
      const sender = await User.findById(currentUserId).select("fullName").session(session);
      await Notification.create([{
        recipient: rejected.requester, sender: currentUserId, type: "friend_rejected",
        message: `${sender?.fullName || "User"} \u0111\u00e3 t\u1eeb ch\u1ed1i l\u1eddi m\u1eddi k\u1ebft b\u1ea1n c\u1ee7a b\u1ea1n.`,
      }], { session });
      return true;
    });
    if (changed) {
      emitNotification(friendship.requester.toString());
      emitFriendship(friendship.requester.toString(), currentUserId);
    }
    return res.json({ success: true, message: "\u0110\u00e3 t\u1eeb ch\u1ed1i l\u1eddi m\u1eddi" });
  }

  const accepted = await Friendship.db.transaction(async session => {
    const updated = await Friendship.findOneAndUpdate(
      { _id: friendshipId, recipient: currentUserId, status: "pending" },
      { $set: { status: "accepted" } }, { new: true, session });
    if (!updated) return null;
    const recipient = await User.findById(currentUserId).select("fullName").session(session);
    await Notification.create([{
      recipient: updated.requester, sender: currentUserId, type: "friend_accepted",
      message: `${recipient?.fullName || "User"} \u0111\u00e3 ch\u1ea5p nh\u1eadn l\u1eddi m\u1eddi k\u1ebft b\u1ea1n c\u1ee7a b\u1ea1n.`,
    }], { session });
    return updated;
  });
  if (!accepted) return res.status(409).json({ success: false, message: "Friend request already processed" });
  friendship.status = accepted.status;
  emitFriendship(friendship.requester.toString(), currentUserId);
  emitNotification(friendship.requester.toString());

  return res.json({
    success: true,
    message: "Hai bạn đã trở thành bạn bè",
    friendship,
  });
};

// PHẦN 4: Hủy lời mời đã gửi hoặc hủy kết bạn.
export const cancelFriendRequest = async (
  req: AuthRequest,
  res: Response
) => {
  const requesterId = req.user?.userId;
  const recipientId = getParam(req.params.userId);
  if (!requesterId) {
    return res.status(401).json({ success: false, message: "Bạn chưa đăng nhập" });
  }
  if (!recipientId) {
    return res.status(400).json({ success: false, message: "Thông tin người dùng không hợp lệ" });
  }
  const friendship = await Friendship.findOneAndDelete({
    requester: requesterId,
    recipient: recipientId,
    status: "pending",
  });

  if (!friendship) {
    return res.status(404).json({ success: false, message: "Không tìm thấy lời mời" });
  }
  emitFriendship(requesterId, recipientId);
  return res.json({ success: true, message: "Đã hủy lời mời kết bạn" });
};

export const removeFriend = async (
  req: AuthRequest,
  res: Response
) => {
  const currentUserId = req.user?.userId;
  const targetUserId = getParam(req.params.userId);
  const friendship = await Friendship.findOneAndDelete({
    pairKey: createFriendPairKey(currentUserId || "", targetUserId || ""),
    status: "accepted",
  });

  if (!friendship) {
    return res.status(404).json({ success: false, message: "Hai bạn chưa phải bạn bè" });
  }
  emitFriendship(friendship.requester.toString(), friendship.recipient.toString());
  return res.json({ success: true, message: "Đã hủy kết bạn" });
};

// PHẦN 5: Danh sách lời mời và danh sách bạn bè.
export const getFriendRequests = async (
  req: AuthRequest,
  res: Response
) => {
  const currentUserId = req.user?.userId;
  if (!currentUserId) {
    return res.status(401).json({ success: false, message: "Bạn chưa đăng nhập" });
  }
  const requests = await Friendship.find({
    recipient: currentUserId,
    status: "pending",
  })
    .populate("requester", "fullName avatarUrl hometown")
    .sort({ createdAt: -1 });

  return res.json({ success: true, requests });
};

export const getFriends = async (
  req: AuthRequest,
  res: Response
) => {
  const targetUserId = getParam(req.params.userId);
  if (!targetUserId) {
    return res.status(400).json({ success: false, message: "Thông tin người dùng không hợp lệ" });
  }
  const friendships = await Friendship.find({
    status: "accepted",
    $or: [{ requester: targetUserId }, { recipient: targetUserId }],
  }).populate("requester recipient", "fullName avatarUrl hometown lastSeen");

  const friends = friendships.map((friendship: any) => {
    const requester = friendship.requester;
    const recipient = friendship.recipient;
    return requester._id.toString() === targetUserId ? recipient : requester;
  });

  return res.json({ success: true, friends });
};
