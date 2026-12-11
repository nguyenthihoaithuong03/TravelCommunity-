import {tripRegistration,registrationTimeFilter} from "../services/tripRegistration.js";
import { resolveTripPlace } from '../services/itineraryPlaceSelection.js';
import AIItinerary from '../models/AIItinerary.js';
import { rankCompanions } from "../services/companionMatchingService.js";
import { uploadTripImage } from "../middlewares/tripUpload.js";
import Notification from "../models/Notification.js";
import User from "../models/User.js";
import { getSocketIO } from "../config/socket.js";
import type { Response } from "express";
import mongoose from "mongoose";
import { emitTripUpdated } from "../services/tripRealtime.js";

import type {
  AuthRequest,
} from "../middlewares/authMiddleware.js";
import Post from "../models/Post.js";
import TripActivity from "../models/TripActivity.js";
import TripInvitation from "../models/TripInvitation.js";
import Trip, {
  type ITrip,
} from "../models/Trip.js";

type TripStatus =
  | "planning"
  | "ongoing"
  | "completed"
  | "cancelled";

type TripVisibility = "private" | "public";

interface TripBody {
  title?: string;
  destination?: string;
  destinationPlace?: unknown;
  confirmDestinationChange?: boolean;
  description?: string;
  startDate?: string;
  endDate?: string;
  budget?: number | string;
  coverImageUrl?: string;
  retainedImageUrls?: unknown;
  status?: TripStatus;
  visibility?: TripVisibility;
  isLookingForCompanions?: boolean;
  maxMembers?: number | string;
}

const allowedStatuses: TripStatus[] = [
  "planning",
  "ongoing",
  "completed",
  "cancelled",
];

const allowedVisibilities: TripVisibility[] = [
  "private",
  "public",
];

const getRouteParam = (
  value: string | string[] | undefined
): string | undefined => {
  return Array.isArray(value) ? value[0] : value;
};

const parseDate = (
  value: string | undefined
): Date | null => {
  if (!value) {
    return null;
  }

  const date = new Date(value);

  return Number.isNaN(date.getTime())
    ? null
    : date;
};

const parseBudget = (
  value: number | string | undefined
): number | null => {
  if (
    value === undefined ||
    value === ""
  ) {
    return 0;
  }

  const budget = Number(value);

  if (!Number.isFinite(budget) || budget < 0) {
    return null;
  }

  return budget;
};

const parseMaxMembers = (
  value: number | string | undefined
): number | null => {
  if (value === undefined || value === "") {
    return 4;
  }

  const maxMembers = Number(value);

  if (
    !Number.isInteger(maxMembers) ||
    maxMembers < 2 ||
    maxMembers > 100
  ) {
    return null;
  }

  return maxMembers;
};

// Đồng bộ chuyến đi tìm bạn đồng hành với bảng tin chung.
// Mỗi chuyến đi chỉ có một bài viết companion_trip.
const syncCompanionPost = async (
  trip: ITrip,
  ownerId: string
): Promise<void> => {
  const shouldShowOnFeed = trip.isActive && trip.visibility === "public";
  const existingPost=await Post.exists({trip:trip._id,postType:"companion_trip"});
  if(!existingPost && (!trip.isLookingForCompanions || tripRegistration(trip).closed || trip.members.length+1>=trip.maxMembers)) return;

  if (!shouldShowOnFeed) {
    await Post.updateMany(
      {
        trip: trip._id,
        postType: "companion_trip",
      },
      {
        $set: { isActive: false },
      }
    );

    return;
  }

  const postContent =
    trip.description.trim() ||
    `Mình đang tìm bạn đồng hành cho chuyến đi ${trip.title} đến ${trip.destination}.`;

  const identity = { trip: trip._id, postType: "companion_trip" as const };
  const postFields = {
    author: ownerId,
    content: postContent,
    imageUrls: trip.coverImageUrl ? [trip.coverImageUrl] : [],
    location: trip.destination,
    ...identity,
    isActive: true,
  };

  // Match deleted posts too: never insert a replacement to bypass their flag.
  // Existing documents are untouched by $setOnInsert.
  await Post.findOneAndUpdate(identity, { $setOnInsert: postFields }, {
    upsert: true,
    new: true,
    runValidators: true,
    setDefaultsOnInsert: true,
  });
  // Atomic guard also protects against deletion between the two operations.
  await Post.updateOne(
    { ...identity, manuallyDeleted: { $ne: true } },
    { $set: postFields },
    { runValidators: true }
  );
};
// Tạo chuyến đi mới.
export const createTrip = async (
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

    if (!mongoose.isValidObjectId(userId)) {
      return res.status(401).json({
        success: false,
        message: "Thông tin đăng nhập không hợp lệ",
      });
    }

    let destinationPlace;
    try { destinationPlace=await resolveTripPlace(req.body.destinationPlace); }
    catch { return res.status(422).json({success:false,message:'Select a valid destination'}); }
    req.body.destination=destinationPlace.name;
    const {
      title,
      destination,
      description,
      startDate,
      endDate,
      budget,
      coverImageUrl,
      status,
      visibility,
      isLookingForCompanions,
      maxMembers,
    } = req.body as TripBody;

    if (!title?.trim()) {
      return res.status(400).json({
        success: false,
        message: "Tên chuyến đi không được để trống",
      });
    }

    if (!destination?.trim()) {
      return res.status(400).json({
        success: false,
        message: "Điểm đến không được để trống",
      });
    }
    const parsedStartDate = parseDate(startDate);
    const parsedEndDate = parseDate(endDate);

    if (!parsedStartDate || !parsedEndDate) {
      return res.status(400).json({
        success: false,
        message:
          "Ngày bắt đầu hoặc ngày kết thúc không hợp lệ",
      });
    }
    if (parsedEndDate < parsedStartDate) {
      return res.status(400).json({
        success: false,
        message:
          "Ngày kết thúc phải bằng hoặc sau ngày bắt đầu",
      });
    }

    const parsedBudget = parseBudget(budget);

    if (parsedBudget === null) {
      return res.status(400).json({
        success: false,
        message: "Ngân sách không hợp lệ",
      });
    }

    if (
      status &&
      !allowedStatuses.includes(status)
    ) {
      return res.status(400).json({
        success: false,
        message: "Trạng thái chuyến đi không hợp lệ",
      });
    }

    if (
      visibility &&
      !allowedVisibilities.includes(visibility)
    ) {
      return res.status(400).json({
        success: false,
        message:
          "Quyền hiển thị chuyến đi không hợp lệ",
      });
    }

    const parsedMaxMembers =
      parseMaxMembers(maxMembers);

    if (parsedMaxMembers === null) {
      return res.status(400).json({
        success: false,
        message:
          "Số người tối đa phải là số nguyên từ 2 đến 100",
      });
    }

    const nextVisibility =
      visibility || "private";

    const nextLookingForCompanions =
      isLookingForCompanions === true;

    if (
      nextLookingForCompanions &&
      nextVisibility !== "public"
    ) {
      return res.status(400).json({
        success: false,
        message:
          "Chuyến đi phải được công khai khi tìm bạn đồng hành",
      });
    }

    if(nextLookingForCompanions && tripRegistration({startDate:parsedStartDate,endDate:parsedEndDate,status:status||'planning',isLookingForCompanions:true}).closed){
      return res.status(409).json({success:false,message:'Đã hết hạn tuyển thành viên (12:00 ngày trước ngày khởi hành).'});
    }
    const files = Array.isArray(req.files) ? req.files : [];
    const uploadedImages = await Promise.all(files.map(uploadTripImage));
    const trip = await Trip.create({
      owner: userId,
      title: title.trim(),
      destination: destinationPlace.name,
      destinationPlace,
      description: description?.trim() || "",
      startDate: parsedStartDate,
      endDate: parsedEndDate,
      budget: parsedBudget,
      coverImageUrl: uploadedImages[0] || coverImageUrl?.trim() || "",
      imageUrls: uploadedImages.length ? uploadedImages : (coverImageUrl?.trim() ? [coverImageUrl.trim()] : []),
      status: status || "planning",
      members: [],
      visibility: nextVisibility,
      isLookingForCompanions:
        nextLookingForCompanions,
      maxMembers: parsedMaxMembers,
    });
    await syncCompanionPost(trip, userId);
    await emitTripUpdated(String(trip._id), "trip_changed", [userId]);

    await trip.populate(
      "owner",
      "fullName email avatarUrl"
    );

    return res.status(201).json({
      success: true,
      message: "Tạo chuyến đi thành công",
      trip,
    });
  } catch (error) {
    console.error("Lỗi tạo chuyến đi:", error);

    return res.status(500).json({
      success: false,
      message: "Không thể tạo chuyến đi",
    });
  }
};

// Lấy các chuyến đi do mình tạo hoặc đang tham gia.
export const getMyTrips = async (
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

    const trips = await Trip.find({
      isActive: true,
      $or: [
        { owner: userId },
        { members: userId },
      ],
    })
      .populate(
        "owner",
        "fullName email avatarUrl"
      )
      .populate(
        "members",
        "fullName email avatarUrl"
      )
      .sort({ startDate: 1, createdAt: -1 });

    return res.status(200).json({
      success: true,
      trips,
    });
  } catch (error) {
    console.error(
      "Lỗi lấy danh sách chuyến đi:",
      error
    );

    return res.status(500).json({
      success: false,
      message: "Không thể lấy danh sách chuyến đi",
    });
  }
};

// Lấy các chuyến đi công khai đang tìm bạn đồng hành.
export const getCompanionTrips = async (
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

    const destinationValue =
      req.query.destination;

    const destination = Array.isArray(
      destinationValue
    )
      ? String(destinationValue[0] || "").trim()
      : String(destinationValue || "").trim();

    const activeOwnerIds = await User.distinct("_id", { isActive: true });
    const query: Record<string, unknown> = {
      owner: { $in: activeOwnerIds },
      isActive: true,
      visibility: "public",
      isLookingForCompanions: true,
      status: {
        $in: ["planning", "ongoing"],
      },

      // members không chứa chủ chuyến đi,
      // vì vậy cộng thêm 1 khi kiểm tra số chỗ.
      $expr: {
        $and: [registrationTimeFilter().$expr, { $lt: [
          {
            $add: [
              {
                $size: {
                  $ifNull: ["$members", []],
                },
              },
              1,
            ],
          },
          "$maxMembers",
        ] }],
      },
    };

    if (destination) {
      const escapedDestination =
        destination.replace(
          /[.*+?^${}()|[\]\\]/g,
          "\\$&"
        );

      query.destination = {
        $regex: escapedDestination,
        $options: "i",
      };
    }

    const foundTrips = await Trip.find(query)
      .populate({ path: "owner", select: "fullName avatarUrl hometown travelInterests travelStyle budgetLevel", match: { isActive: true } })
      .populate(
        "members",
        "fullName avatarUrl"
      )
      .sort({ startDate: 1, createdAt: -1 })
      .limit(50);

    return res.status(200).json({
      success: true,
      trips: foundTrips.filter(trip => trip.owner != null && !tripRegistration(trip).closed),
    });
  } catch (error) {
    console.error(
      "Lỗi lấy chuyến đi tìm bạn đồng hành:",
      error
    );

    return res.status(500).json({
      success: false,
      message:
        "Không thể lấy danh sách chuyến đi tìm bạn đồng hành",
    });
  }
};

// Xem chi tiết một chuyến đi.
export const getTripById = async (
  req: AuthRequest,
  res: Response
) => {
  try {
    const userId = req.user?.userId;
    const tripId = getRouteParam(req.params.tripId);

    if (!userId) {
      return res.status(401).json({
        success: false,
        message: "Bạn chưa đăng nhập",
      });
    }

    if (
      !tripId ||
      !mongoose.isValidObjectId(tripId)
    ) {
      return res.status(400).json({
        success: false,
        message: "Mã chuyến đi không hợp lệ",
      });
    }

    const trip = await Trip.findOne({
      _id: tripId,
      isActive: true,
      $or: [
        { owner: userId },
        { members: userId },
        { visibility: "public" },
      ],
    })
      .populate(
        "owner",
        "fullName email avatarUrl"
      )
      .populate(
        "members",
        "fullName email avatarUrl"
      );

    if (!trip) {
      // This grants only a limited detail preview, never membership or write access.
      const pendingInvite = await TripInvitation.exists({
        trip: tripId,
        recipient: userId,
        requestType: "invite",
        status: "pending",
      });
      if (pendingInvite) {
        const preview = await Trip.findOne({
          _id: tripId, isActive: true, visibility: "private",
        })
          .select("title destination destinationPlace description startDate endDate budget coverImageUrl imageUrls owner status visibility isLookingForCompanions maxMembers createdAt updatedAt")
          .populate("owner", "fullName avatarUrl");
        if (preview) {
          return res.status(200).json({
            success: true,
            invitationPreview: true,
            trip: { ...preview.toObject(), members: [] },
          });
        }
      }
      return res.status(404).json({
        success: false,
        message:
          "Không tìm thấy chuyến đi hoặc bạn không có quyền xem",
      });
    }

    return res.status(200).json({
      success: true,
      trip,
    });
  } catch (error) {
    console.error(
      "Lỗi lấy chi tiết chuyến đi:",
      error
    );

    return res.status(500).json({
      success: false,
      message: "Không thể lấy chi tiết chuyến đi",
    });
  }
};

// Chỉ chủ chuyến đi được phép chỉnh sửa.
export const updateTrip = async (
  req: AuthRequest,
  res: Response
) => {
  try {
    const userId = req.user?.userId;
    const tripId = getRouteParam(req.params.tripId);

    if (!userId) {
      return res.status(401).json({
        success: false,
        message: "Bạn chưa đăng nhập",
      });
    }

    if (
      !tripId ||
      !mongoose.isValidObjectId(tripId)
    ) {
      return res.status(400).json({
        success: false,
        message: "Mã chuyến đi không hợp lệ",
      });
    }

    const existingTrip = await Trip.findOne({
      _id: tripId,
      owner: userId,
      isActive: true,
    });

    if (!existingTrip) {
      return res.status(404).json({
        success: false,
        message:
          "Không tìm thấy chuyến đi hoặc bạn không có quyền sửa",
      });
    }

    const body = req.body as TripBody;
    const updates: Record<string, unknown> = {};

    if (body.title !== undefined) {
      if (!body.title.trim()) {
        return res.status(400).json({
          success: false,
          message: "Tên chuyến đi không được để trống",
        });
      }

      updates.title = body.title.trim();
    }

    if (body.destinationPlace !== undefined) {
      let place;
      try {place=await resolveTripPlace(body.destinationPlace);} catch {return res.status(422).json({success:false,message:'Select a valid destination'});}
      const changed=existingTrip.destinationPlace?.id!==place.id;
      if(changed && body.confirmDestinationChange!==true && (await AIItinerary.exists({_id:tripId}) || await TripActivity.exists({trip:tripId,isActive:true}))) {
        return res.status(409).json({success:false,code:'DESTINATION_CHANGE_CONFIRM_REQUIRED',message:'Confirm destination change; previous itinerary will be preserved.'});
      }
      updates.destinationPlace=place; updates.destination=place.name;
    } else if(body.destination!==undefined && body.destination.trim()!==existingTrip.destination) {
      return res.status(422).json({success:false,message:'Select a destination from the list'});
    }

    if (body.description !== undefined) {
      updates.description = body.description.trim();
    }

    if (body.coverImageUrl !== undefined) {
      updates.coverImageUrl =
        body.coverImageUrl.trim();
    }

    if (body.budget !== undefined) {
      const budget = parseBudget(body.budget);

      if (budget === null) {
        return res.status(400).json({
          success: false,
          message: "Ngân sách không hợp lệ",
        });
      }

      updates.budget = budget;
    }

    const nextStartDate = body.startDate
      ? parseDate(body.startDate)
      : existingTrip.startDate;

    const nextEndDate = body.endDate
      ? parseDate(body.endDate)
      : existingTrip.endDate;

    if (!nextStartDate || !nextEndDate) {
      return res.status(400).json({
        success: false,
        message:
          "Ngày bắt đầu hoặc ngày kết thúc không hợp lệ",
      });
    }

    if (nextEndDate < nextStartDate) {
      return res.status(400).json({
        success: false,
        message:
          "Ngày kết thúc phải bằng hoặc sau ngày bắt đầu",
      });
    }

    if (body.startDate !== undefined || body.endDate !== undefined) {
      // Match Activity validation: compare calendar days in the server timezone.
      const firstDay = new Date(nextStartDate);
      firstDay.setHours(0, 0, 0, 0);
      const afterLastDay = new Date(nextEndDate);
      afterLastDay.setHours(0, 0, 0, 0);
      afterLastDay.setDate(afterLastDay.getDate() + 1);
      const outsideActivity = await TripActivity.exists({
        trip: tripId,
        isActive: true,
        $or: [
          { activityDate: { $lt: firstDay } },
          { activityDate: { $gte: afterLastDay } },
        ],
      });
      if (outsideActivity) {
        return res.status(400).json({
          success: false,
          message: "Kh\u00f4ng th\u1ec3 \u0111\u1ed5i ng\u00e0y chuy\u1ebfn \u0111i: c\u00f3 ho\u1ea1t \u0111\u1ed9ng n\u1eb1m ngo\u00e0i kho\u1ea3ng ng\u00e0y m\u1edbi. Vui l\u00f2ng \u0111i\u1ec1u ch\u1ec9nh l\u1ecbch tr\u00ecnh tr\u01b0\u1edbc.",
        });
      }
    }

    if (body.startDate !== undefined) {
      updates.startDate = nextStartDate;
    }

    if (body.endDate !== undefined) {
      updates.endDate = nextEndDate;
    }

    if (body.status !== undefined) {
      if (!allowedStatuses.includes(body.status)) {
        return res.status(400).json({
          success: false,
          message: "Trạng thái chuyến đi không hợp lệ",
        });
      }

      updates.status = body.status;
    }

    if (body.visibility !== undefined) {
      if (
        !allowedVisibilities.includes(
          body.visibility
        )
      ) {
        return res.status(400).json({
          success: false,
          message:
            "Quyền hiển thị chuyến đi không hợp lệ",
        });
      }

      updates.visibility = body.visibility;
    }

    if (
      body.isLookingForCompanions !== undefined
    ) {
      if (
        typeof body.isLookingForCompanions !==
        "boolean"
      ) {
        return res.status(400).json({
          success: false,
          message:
            "Trạng thái tìm bạn đồng hành không hợp lệ",
        });
      }

      updates.isLookingForCompanions =
        body.isLookingForCompanions;
    }

    if (body.maxMembers !== undefined) {
      const maxMembers = parseMaxMembers(
        body.maxMembers
      );

      if (maxMembers === null) {
        return res.status(400).json({
          success: false,
          message:
            "Số người tối đa phải là số nguyên từ 2 đến 100",
        });
      }

      const currentMemberCount =
        existingTrip.members.length + 1;

      if (maxMembers < currentMemberCount) {
        return res.status(400).json({
          success: false,
          message:
            "Số người tối đa không được nhỏ hơn số người hiện tại",
        });
      }

      updates.maxMembers = maxMembers;
    }

    const nextVisibility =
      body.visibility ??
      existingTrip.visibility ??
      "private";

    const nextLookingForCompanions =
      body.isLookingForCompanions ??
      existingTrip.isLookingForCompanions ??
      false;

    if (
      nextLookingForCompanions &&
      nextVisibility !== "public"
    ) {
      return res.status(400).json({
        success: false,
        message:
          "Chuyến đi phải được công khai khi tìm bạn đồng hành",
      });
    }

    const nextRegistration=tripRegistration({startDate:nextStartDate,endDate:nextEndDate,status:body.status??existingTrip.status,isLookingForCompanions:true});
    const oldRegistration=tripRegistration({startDate:existingTrip.startDate,endDate:existingTrip.endDate,status:existingTrip.status,isLookingForCompanions:true});
    if(oldRegistration.closed && !nextRegistration.closed && nextStartDate.getTime()!==existingTrip.startDate.getTime()) return res.status(409).json({success:false,message:"Không thể dời ngày khởi hành để mở lại thời hạn tuyển đã đóng."});
    if(nextLookingForCompanions && (nextRegistration.closed || oldRegistration.closed)) {
      if(!existingTrip.isLookingForCompanions || (body.startDate!==undefined && !nextRegistration.closed))return res.status(409).json({success:false,message:'Chuyến đi đã hết hạn tuyển thành viên.'});
      updates.isLookingForCompanions=false;
    }
    const files = Array.isArray(req.files) ? req.files : [];
    if (body.retainedImageUrls !== undefined || files.length) {
      const oldImages = existingTrip.imageUrls?.length ? existingTrip.imageUrls : (existingTrip.coverImageUrl ? [existingTrip.coverImageUrl] : []);
      const retained = body.retainedImageUrls === undefined ? oldImages : body.retainedImageUrls;
      if (!Array.isArray(retained) || !retained.every((url): url is string => typeof url === "string" && oldImages.includes(url)) || new Set(retained).size !== retained.length || retained.length + files.length > 5) {
        return res.status(400).json({ success: false, message: "Invalid trip images or maximum 5 images exceeded" });
      }
      const uploaded = await Promise.all(files.map(uploadTripImage));
      updates.imageUrls = [...retained, ...uploaded];
      updates.coverImageUrl = retained[0] || uploaded[0] || "";
    }
    const trip = await Trip.findOneAndUpdate(
      {
        _id: tripId,
        owner: userId,
        isActive: true,
      },
      updates,
      {
        new: true,
        runValidators: true,
      }
    )
      .populate(
        "owner",
        "fullName email avatarUrl"
      )
      .populate(
        "members",
        "fullName email avatarUrl"
      );

    if (!trip) {
      return res.status(404).json({
        success: false,
        message:
          "Không tìm thấy chuyến đi hoặc bạn không có quyền sửa",
      });
    }

    await syncCompanionPost(trip, userId);
    await emitTripUpdated(String(trip._id), "trip_changed", [userId]);

    return res.status(200).json({
      success: true,
      message: "Cập nhật chuyến đi thành công",
      trip,
    });
  } catch (error) {
    console.error("Lỗi sửa chuyến đi:", error);

    return res.status(500).json({
      success: false,
      message: "Không thể cập nhật chuyến đi",
    });
  }
};

// Xóa mềm chuyến đi; dữ liệu vẫn còn trong MongoDB.
export const deleteTrip = async (
  req: AuthRequest,
  res: Response
) => {
  try {
    const userId = req.user?.userId;
    const tripId = getRouteParam(req.params.tripId);

    if (!userId) {
      return res.status(401).json({
        success: false,
        message: "Bạn chưa đăng nhập",
      });
    }

    if (
      !tripId ||
      !mongoose.isValidObjectId(tripId)
    ) {
      return res.status(400).json({
        success: false,
        message: "Mã chuyến đi không hợp lệ",
      });
    }

    const result = await mongoose.connection.transaction(async (session) => {
      const deletedTrip = await Trip.findOneAndUpdate(
        { _id: tripId, owner: userId, isActive: true },
        { $set: { isActive: false } },
        { new: false, session }
      );
      if (!deletedTrip) return null;

      await TripInvitation.updateMany(
        { trip: deletedTrip._id, status: "pending" },
        { $set: { status: "rejected" } },
        { session }
      );
      const owner = await User.findById(userId).select("fullName").session(session);
      const recipients = [...new Set(deletedTrip.members.map((id) => id.toString()))]
        .filter((id) => id !== userId);
      const notifications = recipients.length ? await Notification.create(
        recipients.map((recipient) => ({
          recipient,
          sender: userId,
          type: "trip_cancelled",
          trip: deletedTrip._id,
          message: `${owner?.fullName || "Ch\u1ee7 chuy\u1ebfn"} \u0111\u00e3 h\u1ee7y chuy\u1ebfn \u0111i ${deletedTrip.title}.`,
        })),
        { session, ordered: true }
      ) : [];
      return { trip: deletedTrip, notificationIds: notifications.map((item) => item._id), recipients };
    });

    if (!result) {
      return res.status(404).json({
        success: false,
        message:
          "Không tìm thấy chuyến đi hoặc bạn không có quyền xóa",
      });
    }

    const { trip, notificationIds, recipients } = result;
    // The transaction returned the pre-update member snapshot; sync uses the new state.
    trip.isActive = false;
    const notifications = await Notification.find({ _id: { $in: notificationIds } })
      .populate("sender", "fullName avatarUrl");
    for (const notification of notifications) {
      getSocketIO()?.to(`user:${notification.recipient.toString()}`)
        .emit("new-notification", { notification });
    }
    await emitTripUpdated(tripId, "trip_cancelled", [userId, ...recipients]);
    await syncCompanionPost(trip, userId);
    await emitTripUpdated(String(trip._id), "trip_changed", [userId]);

    return res.status(200).json({
      success: true,
      message: "Xóa chuyến đi thành công",
    });
  } catch (error) {
    console.error("Lỗi xóa chuyến đi:", error);

    return res.status(500).json({
      success: false,
      message: "Không thể xóa chuyến đi",
    });
  }
};
// Membership changes are conditional atomic writes; no related history is deleted.
const changeTripMembership = async (
  req: AuthRequest,
  res: Response,
  leaving: boolean
) => {
  try {
    const userId = req.user?.userId;
    const tripId = req.params.tripId;
    const memberId = leaving ? userId : req.params.memberId;
    if (!userId) return res.status(401).json({ success: false, message: "Authentication required" });
    if (typeof tripId !== "string" || !mongoose.isValidObjectId(tripId) ||
        typeof memberId !== "string" || !mongoose.isValidObjectId(memberId)) {
      return res.status(400).json({ success: false, message: "Invalid trip or member ID" });
    }
    if (!leaving && memberId === userId) {
      return res.status(403).json({ success: false, message: "The owner cannot remove themselves" });
    }
    const trip = await Trip.findOneAndUpdate(
      {
        _id: tripId,
        isActive: true,
        status: { $in: ["planning", "ongoing"] },
        owner: leaving ? { $ne: userId } : userId,
        members: memberId,
      },
      { $pull: { members: memberId } },
      { new: true }
    );
    if (!trip) {
      return res.status(403).json({ success: false, message: "Trip unavailable, user is not a member, or permission denied" });
    }
    // Only the successful conditional $pull reaches this point; repeated requests cannot notify again.
    const actor = leaving ? await User.findById(userId).select("fullName") : null;
    const recipient = leaving ? trip.owner.toString() : memberId;
    const notification = await Notification.create({
      recipient,
      sender: userId,
      trip: trip._id,
      type: leaving ? "trip_member_left" : "trip_member_removed",
      message: leaving
        ? `${actor?.fullName || "Th\u00e0nh vi\u00ean"} \u0111\u00e3 r\u1eddi chuy\u1ebfn \u0111i ${trip.title}.`
        : `B\u1ea1n \u0111\u00e3 \u0111\u01b0\u1ee3c \u0111\u01b0a ra kh\u1ecfi chuy\u1ebfn \u0111i ${trip.title}.`,
    });
    await notification.populate("sender", "fullName avatarUrl");
    getSocketIO()?.to(`user:${recipient}`).emit("new-notification", { notification });
    await emitTripUpdated(tripId, leaving ? "member_left" : "member_removed", [userId, memberId]);
    await syncCompanionPost(trip, trip.owner.toString());
    return res.status(200).json({ success: true, memberId });
  } catch (error: unknown) {
    console.error("Trip membership update failed:", error);
    return res.status(500).json({ success: false, message: "Cannot update trip membership" });
  }
};

export const leaveTrip = (req: AuthRequest, res: Response) =>
  changeTripMembership(req, res, true);

export const removeTripMember = (req: AuthRequest, res: Response) =>
  changeTripMembership(req, res, false);

// Suggestions use public profile fields only; saved destinations remain private.
export const getTripCompanionSuggestions = async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.user?.userId;
    const tripId = req.params.tripId;
    if (!userId) return res.status(401).json({ success: false });
    if (typeof tripId !== "string" || !mongoose.isValidObjectId(tripId)) return res.status(400).json({ success: false });
    const trip = await Trip.findOne({ _id: tripId, isActive: true,
      $or: [{ owner: userId }, { members: userId }, { visibility: "public" }] });
    if (!trip) return res.status(404).json({ success: false });
    if (trip.owner.toString() !== userId || tripRegistration(trip).closed || trip.members.length + 1 >= trip.maxMembers || !trip.isLookingForCompanions || !["planning", "ongoing"].includes(trip.status)) return res.json({ success: true, users: [] });
    const owner = await User.findOne({ _id: trip.owner, isActive: true }).select("travelInterests travelStyle budgetLevel blockedUsers");
    if (!owner) return res.json({ success: true, users: [] });
    const viewer = await User.findById(userId).select("blockedUsers");
    if (!viewer || owner.blockedUsers.some(id => id.toString() === userId) || viewer.blockedUsers.some(id => id.toString() === trip.owner.toString())) return res.json({ success: true, users: [] });
    const blockedIds = [...owner.blockedUsers, ...viewer.blockedUsers].map(String);
    const users = await User.find({ isActive: true,
      _id: { $nin: [userId, trip.owner, ...trip.members, ...blockedIds] },
      blockedUsers: { $nin: [userId, trip.owner] },
      $or: [{ "travelInterests.0": { $exists: true } }, { travelStyle: { $in: ["relaxation", "exploration", "adventure"] } }, { budgetLevel: { $in: ["low", "medium", "high"] } }],
    }).select("fullName avatarUrl travelInterests travelStyle budgetLevel desiredDestinations isActive")
      .sort({ _id: 1 }).limit(500).lean();
    const suggestions = rankCompanions(owner, trip, users, { ownerId: trip.owner.toString(), viewerId: userId,
      memberIds: trip.members.map(String), blockedIds }).slice(0, 9);
    return res.json({ success: true, users: suggestions });
  } catch (error) {
    console.error("Trip companion suggestions failed", error);
    return res.status(500).json({ success: false });
  }
};
