import jwt from "jsonwebtoken";
import { Types } from "mongoose";
import type { Server, Socket } from "socket.io";

import User from "../models/User.js";

interface AuthenticatedSocket extends Socket {
  data: {
    userId: string;
  };
}

// Lưu nhiều socket cho một tài khoản để xử lý trường hợp mở nhiều tab.
const onlineSockets = new Map<string, Set<string>>();

export const initializeChatSocket = (io: Server): void => {
  io.use((socket, next) => {
    try {
      const token: unknown = socket.handshake.auth?.token;
      const jwtSecret = process.env.JWT_SECRET;

      if (typeof token !== "string" || !token.trim()) {
        next(new Error("Authentication required"));
        return;
      }

      if (!jwtSecret) {
        next(new Error("Socket authentication is unavailable"));
        return;
      }

      const decoded = jwt.verify(token, jwtSecret, {
        algorithms: ["HS256"],
      });

      if (
        typeof decoded === "string" ||
        typeof decoded.userId !== "string" ||
        !/^[a-fA-F0-9]{24}$/.test(decoded.userId)
      ) {
        next(new Error("Invalid authentication token"));
        return;
      }

      socket.data.userId = new Types.ObjectId(decoded.userId).toHexString();
      next();
    } catch {
      next(new Error("Invalid or expired authentication token"));
    }
  });

  io.on("connection", (rawSocket) => {
    const socket = rawSocket as AuthenticatedSocket;
    const userId = socket.data.userId;

    const userRoom = `user:${userId}`;

    socket.join(userRoom);

    const sockets = onlineSockets.get(userId) ?? new Set<string>();
    const wasOffline = sockets.size === 0;
    sockets.add(socket.id);
    onlineSockets.set(userId, sockets);

    socket.emit("online-users", [...onlineSockets.keys()]);

    if (wasOffline) {
      io.emit("user-online", userId);
    }

    socket.on("disconnect", async () => {
      const currentSockets = onlineSockets.get(userId);
      currentSockets?.delete(socket.id);

      if (currentSockets && currentSockets.size > 0) {
        return;
      }

      onlineSockets.delete(userId);
      const lastSeen = new Date();

      await User.findByIdAndUpdate(userId, { lastSeen }).catch(() => undefined);
      io.emit("user-offline", { userId, lastSeen: lastSeen.toISOString() });
    });
  });
};
