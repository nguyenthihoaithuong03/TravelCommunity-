import { getSocketIO } from "../config/socket.js";
import type { Response } from "express";

import type {
  AuthRequest,
} from "../middlewares/authMiddleware.js";

import User from "../models/User.js";

interface FavoriteDestinationBody {
  placeId?: string;
  saved?: boolean;
  name?: string;
  address?: string;
  imageUrl?: string;
  latitude?: number | null;
  longitude?: number | null;
}

const normalizeText = (
  value: string
): string => {
  return value
    .trim()
    .toLocaleLowerCase("vi")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/\s+/g, " ");
};

// Lấy danh sách địa điểm yêu thích.
export const getFavoriteDestinations = async (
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

    const user = await User.findOne({
      _id: userId,
      isActive: true,
    }).select("favoriteDestinations");

    if (!user) {
      return res.status(404).json({
        success: false,
        message:
          "Không tìm thấy tài khoản người dùng",
      });
    }

    const favoriteDestinations = [
      ...(user.favoriteDestinations || []),
    ].sort((firstDestination, secondDestination) => {
      return (
        new Date(
          secondDestination.savedAt
        ).getTime() -
        new Date(
          firstDestination.savedAt
        ).getTime()
      );
    });

    return res.status(200).json({
      success: true,
      favoriteDestinations,
      total: favoriteDestinations.length,
    });
  } catch (error) {
    console.error(
      "Lỗi lấy danh sách địa điểm yêu thích:",
      error
    );

    return res.status(500).json({
      success: false,
      message:
        "Không thể lấy danh sách địa điểm yêu thích",
    });
  }
};

// Lưu hoặc bỏ lưu một địa điểm.
export const toggleFavoriteDestination = async (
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
      name,
      placeId,
      saved,
      address,
      imageUrl,
      latitude,
      longitude,
    } = req.body as FavoriteDestinationBody;

    if (
      typeof name !== "string" ||
      !name.trim()
    ) {
      return res.status(400).json({
        success: false,
        message:
          "Tên địa điểm không được để trống",
      });
    }

    if ((placeId !== undefined && (typeof placeId !== "string" || !placeId.trim() || placeId.length > 250)) ||
        (saved !== undefined && typeof saved !== "boolean")) {
      return res.status(400).json({ success: false, message: "Invalid favorite destination input" });
    }
    const destinationName = name.trim();

    if (destinationName.length > 200) {
      return res.status(400).json({
        success: false,
        message:
          "Tên địa điểm không được vượt quá 200 ký tự",
      });
    }

    if (
      address !== undefined &&
      typeof address !== "string"
    ) {
      return res.status(400).json({
        success: false,
        message: "Địa chỉ không hợp lệ",
      });
    }

    if (
      typeof address === "string" &&
      address.trim().length > 500
    ) {
      return res.status(400).json({
        success: false,
        message:
          "Địa chỉ không được vượt quá 500 ký tự",
      });
    }

    if (
      imageUrl !== undefined &&
      typeof imageUrl !== "string"
    ) {
      return res.status(400).json({
        success: false,
        message: "Đường dẫn hình ảnh không hợp lệ",
      });
    }

    const hasLatitude =
      latitude !== undefined &&
      latitude !== null;

    const hasLongitude =
      longitude !== undefined &&
      longitude !== null;

    if (
      hasLatitude &&
      (
        typeof latitude !== "number" ||
        !Number.isFinite(latitude) ||
        latitude < -90 ||
        latitude > 90
      )
    ) {
      return res.status(400).json({
        success: false,
        message: "Vĩ độ địa điểm không hợp lệ",
      });
    }

    if (
      hasLongitude &&
      (
        typeof longitude !== "number" ||
        !Number.isFinite(longitude) ||
        longitude < -180 ||
        longitude > 180
      )
    ) {
      return res.status(400).json({
        success: false,
        message:
          "Kinh độ địa điểm không hợp lệ",
      });
    }

    const result = await User.db.transaction(async session => {
      const user = await User.findOne({ _id: userId, isActive: true })
        .select("favoriteDestinations").session(session);
      if (!user) return null;
      const current = user.favoriteDestinations || [];
      const normalizedPlaceId = placeId?.trim();
      const matches = (item: (typeof current)[number]) =>
        normalizedPlaceId && item.placeId ? item.placeId === normalizedPlaceId
          : normalizeText(item.name) === normalizeText(destinationName);
      const existing = current.find(matches);
      const isSaved = saved ?? !existing;
      // Transaction retries concurrent writes using a fresh snapshot, not hydrated-array equality.
      // Only change this destination; never replace the complete favorites array.
      if (isSaved && !existing) {
        await User.updateOne({ _id: userId, isActive: true }, { $push: { favoriteDestinations: {
          placeId: normalizedPlaceId, name: destinationName, address: address?.trim() || "",
          imageUrl: imageUrl?.trim() || "", latitude: latitude ?? null,
          longitude: longitude ?? null, savedAt: new Date(),
        } } }, { session, runValidators: true });
      } else if (!isSaved && existing) {
        const match = existing.placeId ? { placeId: existing.placeId }
          : { name: { $in: current.filter(matches).map(item => item.name) }, placeId: { $in: [null, ""] } };
        await User.updateOne({ _id: userId, isActive: true },
          { $pull: { favoriteDestinations: match } }, { session });
      }
      const updated = await User.findById(userId).select("favoriteDestinations").session(session);
      return { success: true, isSaved, favoriteDestinations: updated?.favoriteDestinations || [] };
    });
    if (!result) return res.status(404).json({ success: false, message: "User not found" });
    getSocketIO()?.to(`user:${userId}`).emit("favorite-places-changed");
    return res.status(200).json(result);
  } catch (error) {
    console.error(
      "Lỗi lưu địa điểm yêu thích:",
      error
    );

    return res.status(500).json({
      success: false,
      message:
        "Không thể cập nhật địa điểm yêu thích",
    });
  }
};