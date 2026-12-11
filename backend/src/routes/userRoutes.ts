import { Router } from "express";

import {
  getCurrentUser,
  getUserProfile,
  getUserConnections,
  searchUsers,
  toggleFollowUser,
  updateCurrentUser,
  uploadAvatar,
} from "../controllers/userController.js";
import {
  cancelFriendRequest,
  getFriendRequests,
  getFriends,
  getFriendshipStatus,
  removeFriend,
  respondFriendRequest,
  sendFriendRequest,
} from "../controllers/friendshipController.js";
import { protect } from "../middlewares/authMiddleware.js";
import uploadImage from "../middlewares/uploadMiddleware.js";

const router = Router();

// PHẦN TÀI KHOẢN
router.get("/me", protect, getCurrentUser);
router.get("/search", protect, searchUsers);
router.put("/m                   e", protect, updateCurrentUser);
router.post("/avatar", protect, uploadImage.single("avatar"), uploadAvatar);

// PHẦN LỜI MỜI KẾT BẠN
// Các route cố định phải đặt trước route /:userId.
router.get("/friend-requests", protect, getFriendRequests);
router.patch("/friend-requests/:friendshipId", protect, respondFriendRequest);
router.get("/:userId/friendship-status", protect, getFriendshipStatus);
router.post("/:userId/friend-request", protect, sendFriendRequest);
router.delete("/:userId/friend-request", protect, cancelFriendRequest);
router.delete("/:userId/friendship", protect, removeFriend);
router.get("/:userId/friends", protect, getFriends);

// PHẦN THEO DÕI
router.patch("/:userId/follow", protect, toggleFollowUser);
router.get("/:userId/connections", protect, getUserConnections);

// PHẦN HỒ SƠ CÔNG KHAI - luôn đặt cuối.
router.get("/:userId", protect, getUserProfile);

export default router;
