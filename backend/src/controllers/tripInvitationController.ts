import {assertTripRegistration,TripRegistrationClosed,registrationTimeFilter} from "../services/tripRegistration.js";
import mongoose from "mongoose";
import { emitTripUpdated } from "../services/tripRealtime.js";
import type { Response } from "express";

import type {
  AuthRequest,
} from "../middlewares/authMiddleware.js";
import Trip from "../models/Trip.js";
import TripInvitation from "../models/TripInvitation.js";
import User from "../models/User.js";
import Notification, {
  type NotificationType,
} from "../models/Notification.js";
import { getSocketIO } from "../config/socket.js";

interface SendInvitationBody {
  recipientId?: string;
  message?: string;
}

interface SendJoinRequestBody {
  message?: string;
}

class PendingInvitationConflict extends Error {}

// Write the trip in the same transaction to serialize against closing/deleting it.
const createPendingInvitation = async (input: {
  trip: string;
  sender: string;
  recipient: string | mongoose.Types.ObjectId;
  requestType: "invite" | "join_request";
  message: string;
}) => mongoose.connection.transaction(async (session) => {
  const eligibleTrip = await Trip.updateOne(
    {
      _id: input.trip,
      ...registrationTimeFilter(),
      isActive: true,
      status: { $in: ["planning", "ongoing"] },
      ...(input.requestType === "join_request"
        ? { visibility: "public", isLookingForCompanions: true }
        : { owner: input.sender }),
    },
    { $inc: { __v: 1 } },
    { session }
  );
  if (eligibleTrip.matchedCount === 0) { const latest=await Trip.findById(input.trip).session(session);if(latest)assertTripRegistration(latest);return null; }

  const memberId = input.requestType === "invite" ? input.recipient : input.sender;
  // The trip write serializes competing invite/join requests before this check.
  const existing = await TripInvitation.exists({
    trip: input.trip, status: "pending",
    $or: [
      { requestType: "invite", recipient: memberId },
      { requestType: "join_request", sender: memberId },
    ],
  }).session(session);
  if (existing) throw new PendingInvitationConflict("A pending invitation or join request already exists");
  const currentTrip = await Trip.findById(input.trip).select("members maxMembers owner").session(session);
  if (!currentTrip || currentTrip.owner.toString() === memberId.toString() ||
      currentTrip.members.some(id => id.toString() === memberId.toString()) ||
      currentTrip.members.length + 1 >= currentTrip.maxMembers) return null;

  const [invitation] = await TripInvitation.create([input], { session });
  if (!invitation) throw new Error("Invitation creation failed");
  return invitation;
});

// Restrict both list and count to existing, active trips, including legacy requests.
const getActiveInvitationTripIds = async (recipient: string) => {
  const tripIds = await TripInvitation.distinct("trip", { recipient });
  return Trip.distinct("_id", { _id: { $in: tripIds }, isActive: true });
};

const getParamValue = (
  value: string | string[] | undefined
): string => {
  if (Array.isArray(value)) {
    return value[0] || "";
  }

  return value || "";
};

const invitationPopulate = [
  {
    path: "trip",
    select:
      "title destination startDate endDate coverImageUrl status visibility isLookingForCompanions maxMembers members owner",
  },
  {
    path: "sender",
    select: "fullName avatarUrl",
  },
  {
    path: "recipient",
    select: "fullName avatarUrl",
  },
];

interface TripNotificationInput {
  recipientId: string;
  senderId: string;
  tripId: string;
  type: NotificationType;
  message: string;
}

const createTripNotification = async ({
  recipientId,
  senderId,
  tripId,
  type,
  message,
}: TripNotificationInput) => {
  if (recipientId === senderId) return;

  const notification = await Notification.create({
    recipient: recipientId,
    sender: senderId,
    type,
    trip: tripId,
    post: null,
    comment: null,
    message,
  });

  await notification.populate(
    "sender",
    "fullName avatarUrl"
  );

  getSocketIO()
    ?.to(`user:${recipientId}`)
    .emit("new-notification", { notification });

  await emitTripUpdated(tripId, type, [senderId, recipientId]);
};

const getUserDisplayName = async (
  userId: string
) => {
  const user = await User.findById(userId).select(
    "fullName"
  );

  return user?.fullName || "Một người dùng";
};

// Chủ chuyến đi gửi lời mời cho người khác.
export const sendTripInvitation = async (
  req: AuthRequest,
  res: Response
) => {
  try {
    const userId = req.user?.userId;
    const tripId = getParamValue(
      req.params.tripId
    );

    const {
      recipientId,
      message,
    } = req.body as SendInvitationBody;

    if (!userId) {
      return res.status(401).json({
        success: false,
        message: "Bạn chưa đăng nhập",
      });
    }

    if (
      !mongoose.isValidObjectId(tripId) ||
      !recipientId ||
      !mongoose.isValidObjectId(recipientId)
    ) {
      return res.status(400).json({
        success: false,
        message:
          "Mã chuyến đi hoặc người nhận không hợp lệ",
      });
    }

    if (recipientId === userId) {
      return res.status(400).json({
        success: false,
        message: "Bạn không thể tự mời chính mình",
      });
    }

    const trip = await Trip.findOne({
      _id: tripId,
      owner: userId,
      isActive: true,
      status: { $in: ["planning", "ongoing"] },
    });

    if (!trip) {
      return res.status(404).json({
        success: false,
        message:
          "Không tìm thấy chuyến đi hoặc bạn không phải chủ chuyến đi",
      });
    }

    assertTripRegistration(trip);
    if (trip.members.length + 1 >= trip.maxMembers) {
      return res.status(400).json({
        success: false,
        message: "Chuyến đi đã đủ thành viên",
      });
    }

    const recipient = await User.findOne({
      _id: recipientId,
      isActive: true,
    });

    if (!recipient) {
      return res.status(404).json({
        success: false,
        message: "Không tìm thấy tài khoản được mời",
      });
    }

    const isAlreadyMember = trip.members.some(
      (memberId) =>
        memberId.toString() === recipientId
    );

    if (isAlreadyMember) {
      return res.status(400).json({
        success: false,
        message:
          "Người này đã là thành viên của chuyến đi",
      });
    }

    const existingInvitation =
      await TripInvitation.findOne({
        trip: tripId,
        recipient: recipientId,
        requestType: "invite",
        status: "pending",
      });

    if (existingInvitation) {
      return res.status(400).json({
        success: false,
        message: "Bạn đã gửi lời mời cho người này",
      });
    }

    const invitation =
      await createPendingInvitation({
        trip: tripId,
        sender: userId,
        recipient: recipientId,
        requestType: "invite",
        message: message?.trim() || "",
      });

    if (!invitation) {
      return res.status(404).json({
        success: false,
        message: "Chuy\u1ebfn \u0111i kh\u00f4ng c\u00f2n nh\u1eadn th\u00e0nh vi\u00ean",
      });
    }

    await invitation.populate(invitationPopulate);

    const senderName = await getUserDisplayName(userId);

    await createTripNotification({
      recipientId,
      senderId: userId,
      tripId,
      type: "trip_invite",
      message: `${senderName} đã mời bạn tham gia chuyến đi ${trip.title}`,
    });

    return res.status(201).json({
      success: true,
      message: "Gửi lời mời thành công",
      invitation,
    });
  } catch (error: any) {
      if(error instanceof TripRegistrationClosed) return res.status(409).json({success:false,code:error.code,message:error.message});
    if (error instanceof PendingInvitationConflict) {
      return res.status(409).json({ success: false,
        message: "\u0110\u00e3 c\u00f3 l\u1eddi m\u1eddi ho\u1eb7c y\u00eau c\u1ea7u tham gia \u0111ang ch\u1edd ph\u1ea3n h\u1ed3i" });
    }
    if (error?.code === 11000) {
      return res.status(400).json({
        success: false,
        message:
          "Lời mời này đang chờ người nhận phản hồi",
      });
    }

    console.error("Lỗi gửi lời mời:", error);

    return res.status(500).json({
      success: false,
      message: "Không thể gửi lời mời",
    });
  }
};

// Người dùng gửi yêu cầu tham gia chuyến đi công khai.
export const sendJoinRequest = async (
  req: AuthRequest,
  res: Response
) => {
  try {
    const userId = req.user?.userId;
    const tripId = getParamValue(
      req.params.tripId
    );
    const { message } =
      req.body as SendJoinRequestBody;

    if (!userId) {
      return res.status(401).json({
        success: false,
        message: "Bạn chưa đăng nhập",
      });
    }

    if (!mongoose.isValidObjectId(tripId)) {
      return res.status(400).json({
        success: false,
        message: "Mã chuyến đi không hợp lệ",
      });
    }

    if (message && message.trim().length > 300) {
      return res.status(400).json({
        success: false,
        message:
          "Lời nhắn không được vượt quá 300 ký tự",
      });
    }

     const trip = await Trip.findOne({
      _id: tripId,
       isActive: true,
       visibility: "public",
       isLookingForCompanions: true,
       status: {
       $in: ["planning", "ongoing"],
       },
        });
    if (!trip) {
      return res.status(404).json({
        success: false,
        message:
          "Chuyến đi không tồn tại hoặc không còn nhận thành viên",
      });
    }

    if (trip.owner.toString() === userId) {
      return res.status(400).json({
        success: false,
        message:
          "Bạn là chủ chuyến đi nên không cần gửi yêu cầu",
      });
    }

    const isAlreadyMember = trip.members.some(
      (memberId) =>
        memberId.toString() === userId
    );

    if (isAlreadyMember) {
      return res.status(400).json({
        success: false,
        message:
          "Bạn đã là thành viên của chuyến đi",
      });
    }

    assertTripRegistration(trip);
    if (trip.members.length + 1 >= trip.maxMembers) {
      return res.status(400).json({
        success: false,
        message: "Chuyến đi đã đủ thành viên",
      });
    }

    const existingRequest =
      await TripInvitation.findOne({
        trip: tripId,
        sender: userId,
        requestType: "join_request",
        status: "pending",
      });

    if (existingRequest) {
      return res.status(400).json({
        success: false,
        message:
          "Yêu cầu tham gia của bạn đang chờ phản hồi",
      });
    }

    const joinRequest =
      await createPendingInvitation({
        trip: tripId,
        sender: userId,
        recipient: trip.owner,
        requestType: "join_request",
        message: message?.trim() || "",
      });

    if (!joinRequest) {
      return res.status(404).json({
        success: false,
        message: "Chuy\u1ebfn \u0111i kh\u00f4ng c\u00f2n nh\u1eadn th\u00e0nh vi\u00ean",
      });
    }

    await joinRequest.populate(invitationPopulate);

    const senderName = await getUserDisplayName(userId);

    await createTripNotification({
      recipientId: trip.owner.toString(),
      senderId: userId,
      tripId,
      type: "trip_join_request",
      message: `${senderName} muốn tham gia chuyến đi ${trip.title}`,
    });

    return res.status(201).json({
      success: true,
      message:
        "Đã gửi yêu cầu tham gia đến chủ chuyến đi",
      invitation: joinRequest,
      requestStatus: "pending",
    });
  } catch (error: any) {
      if(error instanceof TripRegistrationClosed) return res.status(409).json({success:false,code:error.code,message:error.message});
    if (error instanceof PendingInvitationConflict) {
      return res.status(409).json({ success: false,
        message: "\u0110\u00e3 c\u00f3 l\u1eddi m\u1eddi ho\u1eb7c y\u00eau c\u1ea7u tham gia \u0111ang ch\u1edd ph\u1ea3n h\u1ed3i" });
    }
    if (error?.code === 11000) {
      return res.status(400).json({
        success: false,
        message:
          "Yêu cầu tham gia của bạn đang chờ phản hồi",
      });
    }

    console.error(
      "Lỗi gửi yêu cầu tham gia:",
      error
    );

    return res.status(500).json({
      success: false,
      message:
        "Không thể gửi yêu cầu tham gia",
    });
  }
};

// Kiểm tra trạng thái yêu cầu tham gia của người hiện tại.
export const getJoinRequestStatus = async (
  req: AuthRequest,
  res: Response
) => {
  try {
    const userId = req.user?.userId;
    const tripId = getParamValue(
      req.params.tripId
    );

    if (!userId) {
      return res.status(401).json({
        success: false,
        message: "Bạn chưa đăng nhập",
      });
    }

    if (!mongoose.isValidObjectId(tripId)) {
      return res.status(400).json({
        success: false,
        message: "Mã chuyến đi không hợp lệ",
      });
    }

    const trip = await Trip.findOne({
      _id: tripId,
      isActive: true,
    }).select("owner members");

    if (!trip) {
      return res.status(404).json({
        success: false,
        message: "Không tìm thấy chuyến đi",
      });
    }

    if (trip.owner.toString() === userId) {
      return res.status(200).json({
        success: true,
        requestStatus: "owner",
        invitationId: null,
      });
    }

    const isMember = trip.members.some(
      (memberId) =>
        memberId.toString() === userId
    );

    if (isMember) {
      return res.status(200).json({
        success: true,
        requestStatus: "member",
        invitationId: null,
      });
    }

    const incomingInvitation = await TripInvitation.findOne({
      trip: tripId, sender: trip.owner, recipient: userId,
      requestType: "invite", status: "pending",
    }).select("_id");

    const request =
      await TripInvitation.findOne({
        trip: tripId,
        sender: userId,
        requestType: "join_request",
      }).sort({ createdAt: -1, _id: -1 }).select("_id status");

    return res.status(200).json({
      success: true,
      requestStatus: request?.status ?? "none",
      invitationId: request?._id || null,
      incomingInvitationId: incomingInvitation?._id || null,
    });
  } catch (error) {
      if(error instanceof TripRegistrationClosed) return res.status(409).json({success:false,code:error.code,message:error.message});
    console.error(
      "Lỗi kiểm tra yêu cầu tham gia:",
      error
    );

    return res.status(500).json({
      success: false,
      message:
        "Không thể kiểm tra yêu cầu tham gia",
    });
  }
};

// Người gửi tự hủy yêu cầu tham gia đang chờ.
export const cancelJoinRequest = async (
  req: AuthRequest,
  res: Response
) => {
  try {
    const userId = req.user?.userId;
    const tripId = getParamValue(
      req.params.tripId
    );

    if (!userId) {
      return res.status(401).json({
        success: false,
        message: "Bạn chưa đăng nhập",
      });
    }

    if (!mongoose.isValidObjectId(tripId)) {
      return res.status(400).json({
        success: false,
        message: "Mã chuyến đi không hợp lệ",
      });
    }

    const deletedRequest =
      await TripInvitation.findOneAndDelete({
        trip: tripId,
        sender: userId,
        requestType: "join_request",
        status: "pending",
      });

    if (!deletedRequest) {
      return res.status(404).json({
        success: false,
        message:
          "Không tìm thấy yêu cầu đang chờ",
      });
    }

    const trip = await Trip.findById(tripId).select(
      "title"
    );
    const senderName = await getUserDisplayName(userId);

    await createTripNotification({
      recipientId: deletedRequest.recipient.toString(),
      senderId: userId,
      tripId,
      type: "trip_join_cancelled",
      message: `${senderName} đã hủy yêu cầu tham gia chuyến đi ${trip?.title || ""}`.trim(),
    });

    return res.status(200).json({
      success: true,
      message: "Đã hủy yêu cầu tham gia",
      requestStatus: "none",
    });
  } catch (error) {
      if(error instanceof TripRegistrationClosed) return res.status(409).json({success:false,code:error.code,message:error.message});
    console.error(
      "Lỗi hủy yêu cầu tham gia:",
      error
    );

    return res.status(500).json({
      success: false,
      message:
        "Không thể hủy yêu cầu tham gia",
    });
  }
};

// Lấy lời mời/yêu cầu mà tài khoản cần phản hồi.
export const getMyTripInvitations = async (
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

    const activeTripIds = await getActiveInvitationTripIds(userId);
    const invitations =
      await TripInvitation.find({
        recipient: userId,
        trip: { $in: activeTripIds },
      })
        .populate(invitationPopulate)
        .sort({ createdAt: -1 });

    return res.status(200).json({
      success: true,
      invitations,
    });
  } catch (error) {
      if(error instanceof TripRegistrationClosed) return res.status(409).json({success:false,code:error.code,message:error.message});
    console.error(
      "Lỗi lấy lời mời chuyến đi:",
      error
    );

    return res.status(500).json({
      success: false,
      message:
        "Không thể lấy danh sách lời mời",
    });
  }
};

// Người nhận đồng ý hoặc từ chối lời mời/yêu cầu.
export const respondToTripInvitation =
  async (
    req: AuthRequest,
    res: Response
  ) => {
    try {
      const userId = req.user?.userId;
      const invitationId = getParamValue(
        req.params.invitationId
      );
      const action = req.body.action as
        | "accept"
        | "reject"
        | undefined;

      if (!userId) {
        return res.status(401).json({
          success: false,
          message: "Bạn chưa đăng nhập",
        });
      }

      if (
        !mongoose.isValidObjectId(invitationId)
      ) {
        return res.status(400).json({
          success: false,
          message: "Mã lời mời không hợp lệ",
        });
      }

      if (
        action !== "accept" &&
        action !== "reject"
      ) {
        return res.status(400).json({
          success: false,
          message: "Phản hồi không hợp lệ",
        });
      }

      const invitation =
        await TripInvitation.findOne({
          _id: invitationId,
          recipient: userId,
          status: "pending",
        });

      if (!invitation) {
        return res.status(404).json({
          success: false,
          message:
            "Không tìm thấy lời mời hoặc yêu cầu đã được xử lý",
        });
      }

      const isJoinRequest =
        invitation.requestType ===
        "join_request";

      const trip = await Trip.findOne({
        _id: invitation.trip,
        isActive: true,
      });

      if (!trip) {
        const rejected = await TripInvitation.updateOne(
          { _id: invitationId, recipient: userId, status: "pending" },
          { $set: { status: "rejected" } }
        );
        if (rejected.modifiedCount === 0) {
          return res.status(404).json({
            success: false,
            message: "L\u1eddi m\u1eddi ho\u1eb7c y\u00eau c\u1ea7u \u0111\u00e3 \u0111\u01b0\u1ee3c x\u1eed l\u00fd",
          });
        }
        invitation.status = "rejected";

        return res.status(404).json({
          success: false,
          message: "Chuyến đi không còn tồn tại",
        });
      }

      const responderName =
        await getUserDisplayName(userId);

      if (action === "reject") {
        const rejected = await TripInvitation.updateOne(
          { _id: invitationId, recipient: userId, status: "pending" },
          { $set: { status: "rejected" } }
        );
        if (rejected.modifiedCount === 0) {
          return res.status(404).json({
            success: false,
            message: "L\u1eddi m\u1eddi ho\u1eb7c y\u00eau c\u1ea7u \u0111\u00e3 \u0111\u01b0\u1ee3c x\u1eed l\u00fd",
          });
        }
        invitation.status = "rejected";

        await createTripNotification({
          recipientId: invitation.sender.toString(),
          senderId: userId,
          tripId: trip._id.toString(),
          type: isJoinRequest
            ? "trip_join_rejected"
            : "trip_invite_rejected",
          message: isJoinRequest
            ? `${responderName} đã từ chối yêu cầu tham gia chuyến đi ${trip.title}`
            : `${responderName} đã từ chối lời mời tham gia chuyến đi ${trip.title}`,
        });

        await invitation.populate(invitationPopulate);

        return res.status(200).json({
          success: true,
          message: isJoinRequest
            ? "Đã từ chối yêu cầu tham gia"
            : "Bạn đã từ chối lời mời",
          invitation,
        });
      }

      assertTripRegistration(trip);
      const memberId = isJoinRequest
        ? invitation.sender
        : invitation.recipient;

      let accepted: boolean;
      try {
        accepted = await mongoose.connection.transaction(async (session) => {
          // Claim once; concurrent responses/cancellation must not reuse pending state.
          const claimed = await TripInvitation.findOneAndUpdate(
            { _id: invitationId, recipient: userId, status: "pending" },
            { $set: { status: "accepted" } },
            { new: true, session }
          );
          if (!claimed) return false;

          // Capacity includes the owner. Existing members need no additional slot.
          const updatedTrip = await Trip.findOneAndUpdate(
            {
              _id: invitation.trip,
              ...registrationTimeFilter(),
              isActive: true,
              status: { $in: ["planning", "ongoing"] },
              ...(isJoinRequest
                ? { visibility: "public", isLookingForCompanions: true }
                : {}),
              $or: [
                { members: memberId },
                {
                  $expr: {
                    $lt: [
                      { $add: [{ $size: "$members" }, 1] },
                      "$maxMembers",
                    ],
                  },
                },
              ],
            },
            { $addToSet: { members: memberId } },
            { new: true, session }
          );
          if (!updatedTrip) {
            // Abort also rolls back the invitation claim.
            const latest=await Trip.findById(invitation.trip).session(session);
            if(latest)assertTripRegistration(latest);
            throw new Error("TRIP_ACCEPT_UNAVAILABLE");
          }

          // Resolve both directions for this member without deleting history.
          await TripInvitation.updateMany(
            {
              trip: invitation.trip,
              status: "pending",
              $or: [
                { requestType: "invite", recipient: memberId },
                { requestType: "join_request", sender: memberId },
              ],
            },
            { $set: { status: "accepted" } },
            { session }
          );
          return true;
        });
      } catch (error: unknown) {
      if(error instanceof TripRegistrationClosed) return res.status(409).json({success:false,code:error.code,message:error.message});
        if (error instanceof Error && error.message === "TRIP_ACCEPT_UNAVAILABLE") {
          return res.status(400).json({
            success: false,
            message: "Chuy\u1ebfn \u0111i \u0111\u00e3 \u0111\u1ee7 th\u00e0nh vi\u00ean ho\u1eb7c kh\u00f4ng c\u00f2n nh\u1eadn th\u00e0nh vi\u00ean",
          });
        }
        throw error;
      }

      if (!accepted) {
        return res.status(404).json({
          success: false,
          message: "L\u1eddi m\u1eddi ho\u1eb7c y\u00eau c\u1ea7u \u0111\u00e3 \u0111\u01b0\u1ee3c x\u1eed l\u00fd",
        });
      }
      invitation.status = "accepted";

      await createTripNotification({
        recipientId: invitation.sender.toString(),
        senderId: userId,
        tripId: trip._id.toString(),
        type: isJoinRequest
          ? "trip_join_accepted"
          : "trip_invite_accepted",
        message: isJoinRequest
          ? `${responderName} đã chấp nhận yêu cầu tham gia chuyến đi ${trip.title}`
          : `${responderName} đã chấp nhận lời mời tham gia chuyến đi ${trip.title}`,
      });

      await invitation.populate(invitationPopulate);

      return res.status(200).json({
        success: true,
        message: isJoinRequest
          ? "Đã chấp nhận thành viên vào chuyến đi"
          : "Bạn đã tham gia chuyến đi thành công",
        invitation,
        tripId: trip._id,
      });
    } catch (error) {
      if(error instanceof TripRegistrationClosed) return res.status(409).json({success:false,code:error.code,message:error.message});
      console.error(
        "Lỗi phản hồi lời mời/yêu cầu:",
        error
      );

      return res.status(500).json({
        success: false,
        message: "Không thể xử lý phản hồi",
      });
    }
  };

// Chủ chuyến đi hủy lời mời đã gửi.
export const cancelTripInvitation = async (
  req: AuthRequest,
  res: Response
) => {
  try {
    const userId = req.user?.userId;
    const invitationId = getParamValue(
      req.params.invitationId
    );

    if (!userId) {
      return res.status(401).json({
        success: false,
        message: "Bạn chưa đăng nhập",
      });
    }

    if (
      !mongoose.isValidObjectId(invitationId)
    ) {
      return res.status(400).json({
        success: false,
        message: "Mã lời mời không hợp lệ",
      });
    }

    const ownedTripIds = await Trip.distinct("_id", { owner: userId, isActive: true });
    const invitation =
      await TripInvitation.findOneAndDelete({
        _id: invitationId,
        sender: userId,
        trip: { $in: ownedTripIds },
        requestType: "invite",
        status: "pending",
      });

    if (!invitation) {
      return res.status(404).json({
        success: false,
        message:
          "Không tìm thấy lời mời hoặc bạn không có quyền hủy",
      });
    }

    const trip = await Trip.findById(
      invitation.trip
    ).select("title");
    const senderName = await getUserDisplayName(userId);

    await createTripNotification({
      recipientId: invitation.recipient.toString(),
      senderId: userId,
      tripId: invitation.trip.toString(),
      type: "trip_invite_cancelled",
      message: `${senderName} đã hủy lời mời tham gia chuyến đi ${trip?.title || ""}`.trim(),
    });

    return res.status(200).json({
      success: true,
      message: "Đã hủy lời mời",
    });
  } catch (error) {
      if(error instanceof TripRegistrationClosed) return res.status(409).json({success:false,code:error.code,message:error.message});
    console.error("Lỗi hủy lời mời:", error);

    return res.status(500).json({
      success: false,
      message: "Không thể hủy lời mời",
    });
  }
};

// Đếm lời mời/yêu cầu đang chờ tài khoản phản hồi.
export const getPendingInvitationCount =
  async (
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

      const activeTripIds = await getActiveInvitationTripIds(userId);
      const openTripIds=await Trip.distinct("_id",{_id:{$in:activeTripIds},isActive:true,status:{$in:["planning","ongoing"]},...registrationTimeFilter()});
      const pendingCount =
        await TripInvitation.countDocuments({
          recipient: userId,
          trip: { $in: openTripIds },
          status: "pending",
        });

      return res.status(200).json({
        success: true,
        pendingCount,
      });
    } catch (error) {
      if(error instanceof TripRegistrationClosed) return res.status(409).json({success:false,code:error.code,message:error.message});
      console.error(
        "Lỗi đếm lời mời/yêu cầu:",
        error
      );

      return res.status(500).json({
        success: false,
        message:
          "Không thể đếm lời mời chuyến đi",
      });
    }
  };
// Only the owner can view their pending outgoing invitations for this trip.
export const getSentTripInvitations = async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.user?.userId;
    const tripId = req.params.tripId;
    if (!userId) return res.status(401).json({ success: false, message: "Authentication required" });
    if (typeof tripId !== "string" || !mongoose.isValidObjectId(tripId)) {
      return res.status(400).json({ success: false, message: "Invalid trip ID" });
    }
    const trip = await Trip.exists({ _id: tripId, owner: userId, isActive: true });
    if (!trip) return res.status(404).json({ success: false, message: "Trip unavailable or permission denied" });
    const invitations = await TripInvitation.find({
      trip: tripId, sender: userId, requestType: "invite", status: "pending",
    }).populate("recipient", "fullName avatarUrl").sort({ createdAt: -1 });
    return res.status(200).json({ success: true, invitations });
  } catch (error: unknown) {
      if(error instanceof TripRegistrationClosed) return res.status(409).json({success:false,code:error.code,message:error.message});
    console.error("Cannot load sent trip invitations:", error);
    return res.status(500).json({ success: false, message: "Cannot load sent invitations" });
  }
};
