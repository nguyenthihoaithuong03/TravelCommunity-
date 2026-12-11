import dns from "node:dns";
import placeRoutes from "./routes/placeRoutes.js";
import { createServer } from "node:http";

import cors from "cors";
import dotenv from "dotenv";
import express from "express";
import mongoose from "mongoose";
import multer from "multer";
import { Server } from "socket.io";

import { setSocketIO } from "./config/socket.js";
import authRoutes from "./routes/authRoutes.js";
import commentRoutes from "./routes/commentRoutes.js";
import favoriteDestinationRoutes from "./routes/favoriteDestinationRoutes.js";
import messageRoutes from "./routes/messageRoutes.js";
import notificationRoutes from "./routes/notificationRoutes.js";
import postRoutes from "./routes/postRoutes.js";
import tripInvitationRoutes from "./routes/tripInvitationRoutes.js";
import tripRoutes from "./routes/tripRoutes.js";
import translationRoutes from "./routes/translationRoutes.js";
import userRoutes from "./routes/userRoutes.js";
import { initializeChatSocket } from "./socket/chatSocket.js";
dns.setServers(["8.8.8.8", "8.8.4.4"]);
dotenv.config();

const app = express();
const httpServer = createServer(app);
const PORT = process.env.PORT || 5000;

const io = new Server(httpServer, {
  cors: {
    origin: "http://localhost:5173",
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE"],
  },
});

// Dùng chung Socket.IO cho thông báo và chat.
setSocketIO(io);
app.set("io", io);
initializeChatSocket(io);

// Middleware chung.
app.use(cors());
app.use("/api/trips/:tripId/ai-itinerary", express.json({ limit: "2mb" }));
app.use(express.json());

// Routes.
app.use("/api/auth", authRoutes);
app.use("/api/users", userRoutes);
app.use("/api/posts", postRoutes);
app.use("/api/places", placeRoutes);
app.use("/api/comments", commentRoutes);
app.use("/api/notifications", notificationRoutes);
app.use("/api/trips", tripRoutes);
app.use("/api/trip-invitations", tripInvitationRoutes);
app.use("/api/favorite-destinations", favoriteDestinationRoutes);
app.use("/api/messages", messageRoutes);
app.use("/api/translate", translationRoutes);

// API kiểm tra Backend.
app.get("/", (_req, res) => {
  res.json({
    success: true,
    message: "Travel Community API đang hoạt động",
  });
});

const wait = (milliseconds: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, milliseconds);
  });

// Kết nối lại MongoDB nếu đường truyền tạm thời bị gián đoạn.
const connectMongoDB = async (): Promise<void> => {
  const mongoUri = process.env.MONGODB_URI;

  if (!mongoUri) {
    throw new Error("Chưa khai báo MONGODB_URI trong file .env");
  }

  let attempt = 1;

  while (true) {
    try {
      console.log(`Đang kết nối MongoDB - lần ${attempt}...`);

      await mongoose.connect(mongoUri, {
        serverSelectionTimeoutMS: 10000,
        maxPoolSize: 10,
      });

      console.log("Kết nối MongoDB thành công");
      return;
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Lỗi không xác định";

      console.error(`Kết nối MongoDB thất bại: ${message}`);
      console.log("Hệ thống sẽ thử lại sau 5 giây...");
      attempt += 1;
      await wait(5000);
    }
  }
};

// Middleware xử lý lỗi tải ảnh và các lỗi còn lại.
app.use(
  (
    error: unknown,
    _req: express.Request,
    res: express.Response,
    _next: express.NextFunction
  ) => {
    if (error instanceof multer.MulterError) {
      if (error.code === "LIMIT_FILE_SIZE") {
        return res.status(400).json({
          success: false,
          message: "Ảnh đại diện không được vượt quá 5 MB",
        });
      }

      return res.status(400).json({
        success: false,
        message: error.message,
      });
    }

    if (error instanceof Error) {
      return res.status(400).json({
        success: false,
        message: error.message,
      });
    }

    return res.status(500).json({
      success: false,
      message: "Đã xảy ra lỗi không xác định",
    });
  }
);

const startServer = async (): Promise<void> => {
  try {
    await connectMongoDB();

    httpServer.listen(PORT, () => {
      console.log(`Backend đang chạy tại http://localhost:${PORT}`);
    });
  } catch (error) {
    console.error("Không thể khởi động Backend:", error);
  }
};

void startServer();
