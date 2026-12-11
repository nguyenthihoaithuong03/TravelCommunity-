import { Router } from "express";

import {
  acceptConversation,
  createOrGetConversation,
  getConversationMessages,
  getConversations,
  markConversationAsRead,
  searchMessageUsers,
  sendMessage,
  updateMessage,
} from "../controllers/messageController.js";
import { uploadChatMedia } from "../middlewares/uploadMiddleware.js";
import { protect } from "../middlewares/authMiddleware.js";

const router = Router();

router.use(protect);

router.get("/users", searchMessageUsers);
router.get("/conversations", getConversations);
router.post("/conversations/user/:userId", createOrGetConversation);
router.patch("/conversations/:conversationId/accept", acceptConversation);
router.get("/conversations/:conversationId/messages", getConversationMessages);
router.post("/conversations/:conversationId/messages", (req, res, next) => {
  uploadChatMedia.single("file")(req, res, error => {
    if (error) return res.status(400).json({ success: false, message: "Invalid attachment (images up to 5 MB, videos up to 25 MB)" });
    next();
  });
}, sendMessage);
router.patch("/messages/:messageId", updateMessage);
router.patch("/conversations/:conversationId/read", markConversationAsRead);

export default router;
