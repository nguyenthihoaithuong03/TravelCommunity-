import { getFriendshipFollowIds } from "../services/friendshipFollowing.js";
import Trip from "../models/Trip.js";
import { Readable } from "node:stream";
import type { Response } from "express";

import cloudinary from "../config/cloudinary.js";
import type {
  AuthRequest,
} from "../middlewares/authMiddleware.js";
import User from "../models/User.js";
import mongoose from "mongoose";

interface UpdateProfileBody {
  fullName?: string;
  dateOfBirth?: string;
  gender?: "male" | "female" | "other" | "";
  hometown?: string;
  bio?: string;
  travelInterests?: string[];
  desiredDestinations?: string[];
  travelStyle?:
    | "relaxation"
    | "exploration"
    | "adventure"
    | "";
  budgetLevel?: "low" | "medium" | "high" | "";
  avatarUrl?: string;
}

// Lấy thông tin người dùng đang đăng nhập
export const getCurrentUser = async (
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

    const user = await User.findById(userId).select(
      "-password"
    );

    if (!user) {
      return res.status(404).json({
        success: false,
        message: "Không tìm thấy tài khoản",
      });
    }

    return res.status(200).json({
      success: true,
      user,
    });
  } catch (error) {
    console.error(
      "Lỗi lấy thông tin người dùng:",
      error
    );

    return res.status(500).json({
      success: false,
      message: "Không thể lấy thông tin người dùng",
    });
  }
};

// Cập nhật hồ sơ cá nhân
export const updateCurrentUser = async (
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

    const {
      fullName,
      dateOfBirth,
      gender,
      hometown,
      bio,
      travelInterests,
      desiredDestinations,
      travelStyle,
      budgetLevel,
      avatarUrl,
    } = req.body as UpdateProfileBody;

    if (!fullName?.trim()) {
      return res.status(400).json({
        success: false,
        message: "Họ và tên không được để trống",
      });
    }

    if (fullName.trim().length < 2) {
      return res.status(400).json({
        success: false,
        message: "Họ và tên phải có ít nhất 2 ký tự",
      });
    }

    if (bio && bio.trim().length > 500) {
      return res.status(400).json({
        success: false,
        message:
          "Giới thiệu không được vượt quá 500 ký tự",
      });
    }

    let parsedDateOfBirth: Date | null = null;

    if (dateOfBirth) {
      parsedDateOfBirth = new Date(dateOfBirth);

      if (Number.isNaN(parsedDateOfBirth.getTime())) {
        return res.status(400).json({
          success: false,
          message: "Ngày sinh không hợp lệ",
        });
      }

      if (parsedDateOfBirth > new Date()) {
        return res.status(400).json({
          success: false,
          message:
            "Ngày sinh không được lớn hơn ngày hiện tại",
        });
      }
    }

    if (desiredDestinations !== undefined && (!Array.isArray(desiredDestinations) || desiredDestinations.length > 10 || desiredDestinations.some(value => typeof value !== "string" || !value.trim() || value.trim().length > 200))) {
      return res.status(400).json({ success: false, message: "Provide up to 10 destination names, each 1-200 characters" });
    }
    const user = await User.findByIdAndUpdate(
      userId,
      {
        fullName: fullName.trim(),
        dateOfBirth: parsedDateOfBirth,
        gender: gender || null,
        hometown: hometown?.trim() || "",
        bio: bio?.trim() || "",
        travelInterests: Array.isArray(
          travelInterests
        )
          ? travelInterests
          : [],
        ...(desiredDestinations !== undefined ? { desiredDestinations: [...new Set(desiredDestinations.map(value => value.trim()))] } : {}),
        travelStyle: travelStyle || null,
        budgetLevel: budgetLevel || null,
        avatarUrl: avatarUrl?.trim() || "",
      },
      {
        new: true,
        runValidators: true,
      }
    ).select("-password");

    if (!user) {
      return res.status(404).json({
        success: false,
        message: "Không tìm thấy tài khoản",
      });
    }

    return res.status(200).json({
      success: true,
      message: "Cập nhật hồ sơ thành công",
      user,
    });
  } catch (error) {
    console.error("Lỗi cập nhật hồ sơ:", error);

    return res.status(500).json({
      success: false,
      message: "Không thể cập nhật hồ sơ",
    });
  }
};

// Tải ảnh đại diện từ máy lên Cloudinary
export const uploadAvatar = async (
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

   if (!req.file) {
  return res.status(400).json({
    success: false,
    message: "Bạn chưa chọn ảnh đại diện",
  });
}

const avatarFile = req.file;
    const uploadResult = await new Promise<{
      secureUrl: string;
      publicId: string;
    }>((resolve, reject) => {
      const uploadStream =
        cloudinary.uploader.upload_stream(
          {
            folder: "travel-community/avatars",
            resource_type: "image",
            transformation: [
              {
                width: 500,
                height: 500,
                crop: "fill",
                gravity: "face",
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
                new Error(
                  "Cloudinary không trả về kết quả"
                )
              );
              return;
            }

            resolve({
              secureUrl: result.secure_url,
              publicId: result.public_id,
            });
          }
        );

      Readable.from(avatarFile.buffer).pipe(
        uploadStream
      );
    });

    const user = await User.findByIdAndUpdate(
      userId,
      {
        avatarUrl: uploadResult.secureUrl,
      },
      {
        new: true,
        runValidators: true,
      }
    ).select("-password");

    if (!user) {
      return res.status(404).json({
        success: false,
        message: "Không tìm thấy tài khoản",
      });
    }

    return res.status(200).json({
      success: true,
      message: "Cập nhật ảnh đại diện thành công",
      avatarUrl: uploadResult.secureUrl,
      user,
    });
  } catch (error) {
    console.error(
      "Lỗi tải ảnh đại diện:",
      error
    );

    return res.status(500).json({
      success: false,
      message: "Không thể tải ảnh đại diện",
    });
  }
};
// Lấy hồ sơ công khai của một người dùng
export const getUserProfile = async (
  req: AuthRequest,
  res: Response
) => {
  try {
    const currentUserId = req.user?.userId;

    const userIdParam = req.params.userId;

    const userId = Array.isArray(userIdParam)
      ? userIdParam[0]
      : userIdParam;

    if (!currentUserId) {
      return res.status(401).json({
        success: false,
        message: "Bạn chưa đăng nhập",
      });
    }

    if (
      !userId ||
      !mongoose.isValidObjectId(userId)
    ) {
      return res.status(400).json({
        success: false,
        message: "Mã người dùng không hợp lệ",
      });
    }

    const user = await User.findOne({
      _id: userId,
      isActive: true,
    }).select(
      "fullName avatarUrl bio hometown " +
        "travelInterests travelStyle " +
        "followers following createdAt"
    );

    if (!user) {
      return res.status(404).json({
        success: false,
        message: "Không tìm thấy người dùng",
      });
    }

    const { followers, following, friends } = await getFriendshipFollowIds(userId);
    const isFollowing = followers.includes(currentUserId) || friends.includes(currentUserId);

    return res.status(200).json({
      success: true,
      user: {
        ...user.toObject(),
        followers,
        following,
        friendsCount: friends.length,
        followersCount: followers.length,
        followingCount: following.length,
        isFollowing,
      },
    });
  } catch (error) {
    console.error(
      "Lỗi lấy hồ sơ người dùng:",
      error
    );

    return res.status(500).json({
      success: false,
      message:
        "Không thể lấy hồ sơ người dùng",
    });
  }
};
// Theo dõi hoặc bỏ theo dõi người dùng
// Kept as an explicit compatibility response: old clients cannot create independent follows.
export const toggleFollowUser = async (req: AuthRequest, res: Response) => {
  if (!req.user?.userId) return res.status(401).json({ success: false, message: "Authentication required" });
  return res.status(409).json({ success: false, message: "Follow is now managed through friend requests" });
};

export const getUserConnections = async (
  req: AuthRequest,
  res: Response
) => {
  try {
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

    const user = await User.exists({ _id: userId, isActive: true });

    if (!user) {
      return res.status(404).json({
        success: false,
        message: "Không tìm thấy người dùng",
      });
    }

    const ids = await getFriendshipFollowIds(userId);
    const [followers, following, friends] = await Promise.all([
      User.find({ _id: { $in: ids.followers }, isActive: true }).select("fullName avatarUrl bio hometown"),
      User.find({ _id: { $in: ids.following }, isActive: true }).select("fullName avatarUrl bio hometown"),
      User.find({ _id: { $in: ids.friends }, isActive: true }).select("fullName avatarUrl bio hometown"),
    ]);
    return res.status(200).json({
      success: true,
      followers,
      following,
      friends,
    });
  } catch (error) {
    console.error(
      "Lỗi lấy danh sách theo dõi:",
      error
    );

    return res.status(500).json({
      success: false,
      message:
        "Không thể lấy danh sách theo dõi",
    });
  }
};
// Tìm người dùng để mời tham gia chuyến đi
export const searchUsers = async (
  req: AuthRequest,
  res: Response
) => {
  try {
    const currentUserId = req.user?.userId;

    const keyword = typeof req.query.keyword === "string" ? req.query.keyword.trim().slice(0, 100) : "";

    if (!currentUserId) {
      return res.status(401).json({
        success: false,
        message: "Bạn chưa đăng nhập",
      });
    }

    if (keyword.length < 1) {
      return res.status(200).json({
        success: true,
        users: [],
      });
    }

    const excluded = [new mongoose.Types.ObjectId(currentUserId)];
    let memberIds: mongoose.Types.ObjectId[] = [];
    if (req.query.tripId !== undefined) {
      if (typeof req.query.tripId !== "string" || !mongoose.isValidObjectId(req.query.tripId)) return res.status(400).json({ success: false, users: [] });
      const trip = await Trip.findOne({ _id: req.query.tripId, owner: currentUserId, isActive: true }).select("members");
      if (!trip) return res.status(403).json({ success: false, users: [] });
      memberIds = trip.members;
      if (req.query.includeMembers !== "true") excluded.push(...trip.members);
    }
    const normalize = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[\u0111\u0110]/g, "d").toLowerCase();
    const escape = (value: string) => [...value].map(char => ".*+?^${}()|[]".includes(char) || char.charCodeAt(0) === 92 ? String.fromCharCode(92) + char : char).join("");
    const groups = new Map<string, Set<string>>();
    for (const [from, to] of [[65, 383], [7680, 7935]]) {
      for (let code = from!; code <= to!; code++) {
        const char = String.fromCharCode(code); const base = normalize(char);
        if (/^[a-z]$/.test(base)) { const group = groups.get(base) ?? new Set<string>(); group.add(char); groups.set(base, group); }
      }
    }
    const prefix = [...normalize(keyword)].map(char => groups.has(char) ? `[${[...groups.get(char)!].join("")}]` : /\s/.test(char) ? String.raw`\s+` : escape(char)).join("");
    const fullPrefix = String.raw`^\s*${prefix}`;
    const givenPrefix = String.raw`(?:^|\s)${prefix}[^\s]*\s*$`;
    const emailSearch = keyword.includes("@");
    const users = await User.aggregate([
      { $match: { _id: { $nin: excluded }, isActive: true, ...(emailSearch
        ? { email: { $regex: "^" + escape(keyword), $options: "i" } }
        : { $or: [{ fullName: { $regex: givenPrefix, $options: "i" } }, { fullName: { $regex: fullPrefix, $options: "i" } }] }) } },
      { $addFields: { matchRank: emailSearch ? 0 : { $cond: [{ $regexMatch: { input: "$fullName", regex: givenPrefix, options: "i" } }, 0, 1] } } },
      { $sort: { matchRank: 1, fullName: 1, _id: 1 } },
      { $limit: 10 },
      { $project: { _id: 1, fullName: 1, email: 1, avatarUrl: 1, hometown: 1, isMember: { $in: ["$_id", memberIds] } } },
    ]);

    return res.status(200).json({
      success: true,
      users,
    });
  } catch (error) {
    console.error(
      "Lỗi tìm kiếm người dùng:",
      error
    );

    return res.status(500).json({
      success: false,
      message:
        "Không thể tìm kiếm người dùng",
    });
  }
};
