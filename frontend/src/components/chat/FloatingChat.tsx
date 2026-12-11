import TranslatedText from "../TranslatedText";
import { useLanguage as useSiteLanguage } from "../../contexts/LanguageContext";
import { createPortal } from "react-dom";
import { useChatLauncherSlot } from "../layout/ChatLauncherSlotContext";
import { useCallback, useEffect, useRef, useState } from "react";
import socket, { getOnlineUserIds } from "../../socketClient";

import axiosClient from "../../api/axiosClient";
import { PROFILE_CHAT_EVENT } from "./profileChatEvent";
import ChatBox from "./ChatBox";
import ChatContactList from "./ChatContactList";
import type { ChatMessage, ChatUser, Conversation } from "./chatTypes";
import "../../styles/floatingChat.css";

interface RawConversation
  extends Omit<Conversation, "otherUser" | "requestedBy"> {
  otherUser?: ChatUser;
  participants?: ChatUser[];
  requestedBy: string | { _id: string };
}

const normalizeConversation = (
  conversation: RawConversation,
  currentUserId: string
): Conversation | null => {
  const otherUser =
    conversation.otherUser ??
    conversation.participants?.find((user) => user._id !== currentUserId);

  if (!otherUser) return null;

  return {
    ...conversation,
    status: conversation.status ?? "pending",
    otherUser,
    requestedBy:
      typeof conversation.requestedBy === "string"
        ? conversation.requestedBy
        : conversation.requestedBy._id,
    unreadCount: conversation.unreadCount ?? 0,
  };
};

function FloatingChat() {
  const { ui } = useSiteLanguage();
  const { target, panelStyle, activePanel, setActivePanel } = useChatLauncherSlot();
  const token = localStorage.getItem("token") ?? "";
  const [currentUserId, setCurrentUserId] = useState("");
  const [incomingRequestIds, setIncomingRequestIds] = useState<Set<string>>(new Set());
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [openConversations, setOpenConversations] = useState<Conversation[]>([]);
  const [minimizedIds, setMinimizedIds] = useState<Set<string>>(new Set());
  const [onlineUserIds, setOnlineUserIds] = useState<Set<string>>(getOnlineUserIds);
  const isListOpen = activePanel === "chat";
  const closeList = useCallback(() => {
    setActivePanel(current => current === "chat" ? null : current);
  }, [setActivePanel]);
  const [errorMessage, setErrorMessage] = useState("");

  const pendingAutoOpen = useRef(new Set<string>());
  const seenMessages = useRef(new Set<string>());
  const [viewportWidth, setViewportWidth] = useState(window.innerWidth);
  useEffect(() => {
    const resize = () => setViewportWidth(window.innerWidth);
    window.addEventListener("resize", resize);
    return () => window.removeEventListener("resize", resize);
  }, []);
  const visibleIds = new Set(openConversations
    .filter(item => !minimizedIds.has(item._id))
    .slice(-Math.max(1, Math.floor((viewportWidth - 36) / 354)))
    .map(item => item._id));

  const closeConversation = (id: string) => {
    pendingAutoOpen.current.delete(id);
    setOpenConversations(current => current.filter(item => item._id !== id));
    setMinimizedIds(current => {
      const next = new Set(current);
      next.delete(id);
      return next;
    });
  };

  const conversationRequest = useRef(0);

  const loadConversations = useCallback(async () => {
    if (!currentUserId) return;
    const request = ++conversationRequest.current;

    try {
      const response = await axiosClient.get("/messages/conversations");
      if (request !== conversationRequest.current) return;
      const normalized = (response.data.conversations ?? [])
        .map((item: RawConversation) =>
          normalizeConversation(item, currentUserId)
        )
        .filter(Boolean) as Conversation[];

      const requestIds = new Set(normalized
        .filter(item => item.status === "pending" && item.requestedBy !== currentUserId)
        .map(item => item._id));
      setIncomingRequestIds(requestIds);
      const incoming = normalized.filter(item =>
        pendingAutoOpen.current.has(item._id) && item.status === "accepted");
      normalized.forEach(item => pendingAutoOpen.current.delete(item._id));
      setConversations(normalized);
      setOpenConversations(currentOpen => {
        const updated = currentOpen.map(item => normalized.find(next => next._id === item._id) ?? item);
        for (const item of incoming) {
          const index = updated.findIndex(existing => existing._id === item._id);
          if (index >= 0) updated.splice(index, 1);
          updated.push(item);
        }
        return updated.slice(-3);
      });
      if (incoming.length) setMinimizedIds(current => {
        const next = new Set(current);
        incoming.forEach(item => next.delete(item._id));
        return next;
      });
    } catch (error) {
      console.error("Không thể tải danh sách chat:", error);
    }
  }, [currentUserId]);

  useEffect(() => {
    let isActive = true;

    const loadCurrentUser = async () => {
      try {
        const response = await axiosClient.get("/users/me");
        const user = response.data.user ?? response.data;

        if (isActive) setCurrentUserId(user._id);
      } catch (error) {
        console.error("Không thể xác định người dùng hiện tại:", error);
      }
    };

    void loadCurrentUser();

    return () => {
      isActive = false;
    };
  }, []);

  useEffect(() => {
    if (!currentUserId || !token) return;

    setOnlineUserIds(getOnlineUserIds());

    const handleOnlineUsers = (userIds: string[]) => {
      setOnlineUserIds(new Set(userIds));
    };
    const handleUserOnline = (userId: string) => {
      setOnlineUserIds((current) => new Set(current).add(userId));
    };
    const handleUserOffline = (payload: {
      userId: string;
      lastSeen: string;
    }) => {
      setOnlineUserIds((current) => {
        const next = new Set(current);
        next.delete(payload.userId);
        return next;
      });
      setConversations((current) =>
        current.map((conversation) =>
          conversation.otherUser._id === payload.userId
            ? {
                ...conversation,
                otherUser: {
                  ...conversation.otherUser,
                  lastSeen: payload.lastSeen,
                },
              }
            : conversation
        )
      );
    };
    const refreshChatData = () => void loadConversations();
    const handleNewMessage = (payload: { conversationId: string; message: ChatMessage }) => {
      const { message, conversationId } = payload;
      const senderId = typeof message.sender === "string" ? message.sender : message.sender._id;
      if (message.conversation !== conversationId || seenMessages.current.has(message._id)) return;
      seenMessages.current.add(message._id);
      if (senderId !== currentUserId) pendingAutoOpen.current.add(conversationId);
      void loadConversations();
    };
    const handleMessagesRead = (payload: { conversationId: string; userId: string }) => {
      if (payload.userId === currentUserId && payload.conversationId) {
        void loadConversations();
      }
    };

    socket.on("online-users", handleOnlineUsers);
    socket.on("user-online", handleUserOnline);
    socket.on("user-offline", handleUserOffline);
    socket.on("message:new", handleNewMessage);
    socket.on("messages:read", handleMessagesRead);
    socket.on("conversation:accepted", refreshChatData);
    socket.on("conversation:rejected", refreshChatData);
    socket.on("new-notification", refreshChatData);
    socket.on("friendship-updated", refreshChatData);
    socket.on("message:edited", refreshChatData);
    socket.on("message:revoked", refreshChatData);
    const handleConnectError = () => {
      setErrorMessage("Chat đang mất kết nối. Hệ thống sẽ tự kết nối lại.");
    };
    const handleConnect = () => {
      setErrorMessage("");
      void loadConversations();
    };
    socket.on("connect_error", handleConnectError);
    socket.on("connect", handleConnect);

    if (!socket.connected) socket.connect();

    void loadConversations();

    return () => {
      socket.off("online-users", handleOnlineUsers);
      socket.off("user-online", handleUserOnline);
      socket.off("user-offline", handleUserOffline);
      socket.off("message:new", handleNewMessage);
      socket.off("messages:read", handleMessagesRead);
      ++conversationRequest.current;
      socket.off("conversation:accepted", refreshChatData);
      socket.off("conversation:rejected", refreshChatData);
      socket.off("new-notification", refreshChatData);
      socket.off("friendship-updated", refreshChatData);
      socket.off("message:edited", refreshChatData);
      socket.off("message:revoked", refreshChatData);
      socket.off("connect_error", handleConnectError);
      socket.off("connect", handleConnect);
    };
  }, [currentUserId, loadConversations, socket, token]);

  const openConversation = useCallback((conversation: Conversation) => {
    setOpenConversations((current) => {
      const withoutCurrent = current.filter(
        (item) => item._id !== conversation._id
      );
      return [...withoutCurrent, conversation].slice(-3);
    });
    setMinimizedIds((current) => {
      const next = new Set(current);
      next.delete(conversation._id);
      return next;
    });
    closeList();
  }, [closeList]);

  const startConversation = useCallback(async (user: Pick<ChatUser, "_id">) => {
    try {
      setErrorMessage("");
      const response = await axiosClient.post(
        `/messages/conversations/user/${user._id}`
      );
      const normalized = normalizeConversation(
        response.data.conversation,
        currentUserId
      );

      if (normalized) {
        openConversation(normalized);
        await loadConversations();
      }
    } catch (error: unknown) {
      console.error("Không thể mở cuộc trò chuyện:", error);
      setErrorMessage("Không thể nhắn tin cho người dùng này.");
    }
  }, [currentUserId, loadConversations, openConversation]);

  useEffect(() => {
    if (!currentUserId || !token) return;
    const handleProfileChat = (event: Event) => {
      if (event instanceof CustomEvent && typeof event.detail === "string" && event.detail) {
        void startConversation({ _id: event.detail });
      }
    };
    window.addEventListener(PROFILE_CHAT_EVENT, handleProfileChat);
    return () => window.removeEventListener(PROFILE_CHAT_EVENT, handleProfileChat);
  }, [currentUserId, token, startConversation]);

  useEffect(() => {
    if (isListOpen) void loadConversations();
  }, [isListOpen, loadConversations]);

  useEffect(() => {
    if (!currentUserId) return;
    // Observe successful local friendship mutations without changing their handlers.
    const interceptor = axiosClient.interceptors.response.use(response => {
      const url = response.config.url ?? "";
      const method = response.config.method?.toLowerCase();
      if (response.data?.success !== false && (
        (method === "patch" && /\/users\/friend-requests\/[^/?]+(?:\?.*)?$/.test(url)) ||
        (method === "delete" && /\/users\/[^/?]+\/friendship(?:\?.*)?$/.test(url))
      )) void loadConversations();
      return response;
    });
    const refreshOnFocus = () => { if (isListOpen) void loadConversations(); };
    window.addEventListener("focus", refreshOnFocus);
    return () => {
      axiosClient.interceptors.response.eject(interceptor);
      window.removeEventListener("focus", refreshOnFocus);
    };
  }, [currentUserId, isListOpen, loadConversations]);

  const unreadTotal = conversations.reduce(
    (total, conversation) => total + (conversation.status === "rejected" ? 0 : conversation.unreadCount),
    0
  );

  const launcher = (
      <button
        className={target ? "community-header-action community-chat-launcher" : "floating-chat-launcher"}
        type="button"
        aria-label={isListOpen ? ui("Đóng đoạn chat") : ui("Mở đoạn chat")}
        title={ui("Đoạn chat")}
        aria-expanded={isListOpen}
        onClick={() => setActivePanel(current => current === "chat" ? null : "chat")}
      >
        <svg
          aria-hidden="true"
          viewBox="0 0 24 24"
          focusable="false"
        >
          <path d="M12 2C6.48 2 2 6.15 2 11.27c0 2.92 1.46 5.52 3.74 7.22V22l3.42-1.88c.9.25 1.86.38 2.84.38 5.52 0 10-4.15 10-9.23S17.52 2 12 2Zm1 12.47-2.55-2.72-4.98 2.72 5.48-5.82 2.61 2.72 4.92-2.72L13 14.47Z" />
        </svg>

        {unreadTotal > 0 && (
          <span className="floating-chat-launcher-badge">
            {unreadTotal > 99 ? "99+" : unreadTotal}
          </span>
        )}
      </button>
  );

  if (!currentUserId) return null;

  return (
    <div className={"floating-chat-root" + (target ? " floating-chat-anchored" : "")} style={target ? panelStyle : undefined}>
      {errorMessage && (
        <div className="floating-chat-connection-error">
          {<TranslatedText ui text={errorMessage} />}
        </div>
      )}

      <div className="floating-chat-bubbles">
        {openConversations.filter(item => !visibleIds.has(item._id)).map(conversation => (
          <div className="floating-chat-bubble-wrap" key={conversation._id}>
            <button
              className="floating-chat-minimized"
              type="button"
              title={conversation.otherUser.fullName}
              onClick={() => openConversation(conversation)}
            >
              {conversation.otherUser.avatarUrl ? (
                <img
                  src={conversation.otherUser.avatarUrl}
                  alt={conversation.otherUser.fullName}
                />
              ) : (
                conversation.otherUser.fullName.charAt(0).toUpperCase()
              )}
              {onlineUserIds.has(conversation.otherUser._id) && (
                <span className="floating-chat-online-dot" />
              )}
            </button>
            <button type="button" className="floating-chat-bubble-close" aria-label={ui("Đóng")}
              onClick={event => {
                event.stopPropagation();
                closeConversation(conversation._id);
              }}>
              <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
                <path d="m3 3 6 6m0-6-6 6" fill="none" stroke="currentColor" strokeWidth="1.8" />
              </svg>
            </button>
          </div>
        ))}
      </div>
      <div className={"floating-chat-boxes" + (openConversations.some(item => !visibleIds.has(item._id)) ? " has-bubbles" : "")}>
        {openConversations.filter(item => visibleIds.has(item._id)).map(conversation => (
            <ChatBox
              key={conversation._id}
              conversation={conversation}
              currentUserId={currentUserId}
              isOnline={onlineUserIds.has(conversation.otherUser._id)}
              socket={socket}
              onConversationRead={loadConversations}
              onMinimize={() =>
                setMinimizedIds((current) =>
                  new Set(current).add(conversation._id)
                )
              }
              onClose={() => closeConversation(conversation._id)}
              onConversationAccepted={(conversationId) => {
                setOpenConversations((current) =>
                  current.map((item) =>
                    item._id === conversationId
                      ? { ...item, status: "accepted" }
                      : item
                  )
                );
                void loadConversations();
              }}
            />
        ))}
      </div>

      {isListOpen && (
        <ChatContactList
          conversations={conversations}
          incomingRequestIds={incomingRequestIds}
          onlineUserIds={onlineUserIds}
          onClose={closeList}
          onOpenConversation={openConversation}
          onStartConversation={(user) => void startConversation(user)}
        />
      )}

      {target ? createPortal(launcher, target) : launcher}
    </div>
  );
}

export default FloatingChat;
