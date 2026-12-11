export interface ChatUser {
  _id: string;
  fullName: string;
  avatarUrl?: string;
  hometown?: string;
  lastSeen?: string | null;
}

export interface Conversation {
  _id: string;
  otherUser: ChatUser;
  requestedBy: string;
  status: "pending" | "accepted" | "rejected";
  lastMessageText: string;
  lastMessageAt: string;
  unreadCount: number;
}

export interface ChatMessage {
  _id: string;
  conversation: string;
  sender: ChatUser | string;
  content: string;
  sharedPost?: string;
  sharedPhoto?: string;
  messageType?: "text" | "image" | "video" | "sticker";
  mediaUrl?: string;
  stickerId?: string;
  isEdited?: boolean;
  isRevoked?: boolean;
  revision?: number;
  reactions?: { userId: string; emoji: string }[];
  readBy: string[];
  createdAt: string;
}
