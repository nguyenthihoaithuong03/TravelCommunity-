import { io } from "socket.io-client";

const socketClient = io(
  "http://localhost:5000",
  {
    autoConnect: false,
    auth: (callback) => {
      callback({ token: localStorage.getItem("token") ?? "" });
    },
  }
);

// Keep the latest presence snapshot for consumers mounting after connection.
// These named listeners belong to the singleton, not to a component lifecycle.
let onlineUserIds = new Set<string>();

function handleOnlineUsers(userIds: string[]) {
  onlineUserIds = new Set(userIds);
}
function handleUserOnline(userId: string) {
  onlineUserIds.add(userId);
}
function handleUserOffline({ userId }: { userId: string }) {
  onlineUserIds.delete(userId);
}
function clearOnlineUsers() {
  onlineUserIds.clear();
}

socketClient.on("online-users", handleOnlineUsers);
socketClient.on("user-online", handleUserOnline);
socketClient.on("user-offline", handleUserOffline);
socketClient.on("disconnect", clearOnlineUsers);

export function getOnlineUserIds(): Set<string> {
  return new Set(onlineUserIds);
}

export default socketClient;