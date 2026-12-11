import TranslatedText from "../TranslatedText";
import { useLanguage as useSiteLanguage } from "../../contexts/LanguageContext";
import {
  Fragment,
  useEffect,
  useRef,
  useState,
} from "react";
import type { Socket } from "socket.io-client";

import ChatMessageContent from "./ChatMessageContent";
import ChatComposer, { type ChatSendBody } from "./ChatComposer";
import axiosClient from "../../api/axiosClient";
import type {
  ChatMessage,
  Conversation,
} from "./chatTypes";

interface ChatBoxProps {
  conversation: Conversation;
  currentUserId: string;
  isOnline: boolean;
  socket: Socket;
  onClose: () => void;
  onMinimize: () => void;
  onConversationAccepted: (conversationId: string) => void;
  onConversationRead: () => void;
}

interface MessagePayload {
  conversationId: string;
  message: ChatMessage;
}

interface SendMessageResponse extends MessagePayload {
  success: boolean;
  conversationStatus?: Conversation["status"];
}

const mergeMessages = (
  current: ChatMessage[],
  incoming: ChatMessage[],
  conversationId: string
): ChatMessage[] => {
  const byId = new Map(
    current.filter(message => message.conversation === conversationId)
      .map(message => [message._id, message])
  );
  for (const message of incoming) {
    if (message.conversation !== conversationId) continue;
    const existing = byId.get(message._id);
    if (!existing || (message.revision ?? 0) >= (existing.revision ?? 0)) {
      byId.set(message._id, { ...message, readBy: [...new Set([...(existing?.readBy ?? []), ...message.readBy])] });
    }
  }
  return [...byId.values()].sort((first, second) =>
    new Date(first.createdAt).getTime() - new Date(second.createdAt).getTime() ||
    (first._id < second._id ? -1 : first._id > second._id ? 1 : 0)
  );
};

const getSenderId = (message: ChatMessage): string =>
  typeof message.sender === "string"
    ? message.sender
    : message.sender._id;

const formatMessageTime = (date: string): string =>
  new Intl.DateTimeFormat("vi-VN", {
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(date));

const isSameLocalDay = (first: Date, second: Date): boolean =>
  first.getFullYear() === second.getFullYear() &&
  first.getMonth() === second.getMonth() &&
  first.getDate() === second.getDate();

const formatMessageDate = (date: Date, today: Date): string => {
  if (isSameLocalDay(date, today)) return "Hôm nay";

  const yesterday = new Date(today);
  yesterday.setDate(yesterday.getDate() - 1);
  if (isSameLocalDay(date, yesterday)) return "Hôm qua";

  return [
    String(date.getDate()).padStart(2, "0"),
    String(date.getMonth() + 1).padStart(2, "0"),
    date.getFullYear(),
  ].join("/");
};

const formatLastSeen = (lastSeen?: string | null): string => {
  if (!lastSeen) return "Đang ngoại tuyến";

  const difference = Date.now() - new Date(lastSeen).getTime();
  const minutes = Math.max(1, Math.floor(difference / 60000));

  if (minutes < 60) return `Hoạt động ${minutes} phút trước`;

  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `Hoạt động ${hours} giờ trước`;

  return `Hoạt động ${Math.floor(hours / 24)} ngày trước`;
};

function ChatBox({
  conversation,
  currentUserId,
  isOnline,
  socket,
  onClose,
  onMinimize,
  onConversationAccepted,
  onConversationRead,
}: ChatBoxProps) {
  const { ui } = useSiteLanguage();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const sendingRef = useRef(false);
  const [isResolvingRequest, setIsResolvingRequest] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const boxRef = useRef<HTMLElement>(null);
  const readingRef = useRef(false);
  const markReadRef = useRef<() => void>(() => {});
  const interact = () => {
    readingRef.current = true;
    markReadRef.current();
  };
  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const stopReading = () => { readingRef.current = false; };
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && !boxRef.current?.contains(event.target)) stopReading();
    };
    document.addEventListener("pointerdown", outside);
    window.addEventListener("blur", stopReading);
    document.addEventListener("visibilitychange", stopReading);
    return () => {
      document.removeEventListener("pointerdown", outside);
      window.removeEventListener("blur", stopReading);
      document.removeEventListener("visibilitychange", stopReading);
    };
  }, []);

  const isIncomingRequest =
    conversation.status === "pending" &&
    conversation.requestedBy !== currentUserId;

  useEffect(() => {
    let isActive = true;
    let refreshing = false;
    let refreshAgain = false;

    // The event identifies the reader, not the exact messages updated.
    // Reconcile only readBy values confirmed by the server.
    const refreshReadState = async () => {
      refreshAgain = true;
      if (refreshing) return;
      refreshing = true;
      try {
        while (isActive && refreshAgain) {
          refreshAgain = false;
          const response = await axiosClient.get<{ messages: ChatMessage[] }>(
            `/messages/conversations/${conversation._id}/messages`
          );
          if (!isActive) return;
          const confirmed = new Map(response.data.messages
            .filter(message => message.conversation === conversation._id)
            .map(message => [message._id, message.readBy]));
          setMessages(current => {
            let changed = false;
            const next = current.map(message => {
              const readers = confirmed.get(message._id);
              if (!readers) return message;
              const added = readers.filter(reader => !message.readBy.includes(reader));
              if (!added.length) return message;
              changed = true;
              return { ...message, readBy: [...message.readBy, ...added] };
            });
            return changed ? next : current;
          });
        }
      } catch (error) {
        console.error("Could not sync message read state:", error);
      } finally {
        refreshing = false;
      }
    };

    const markAsRead = async () => {
      if (!readingRef.current || document.visibilityState !== "visible" || !document.hasFocus()) return;
      await axiosClient.patch(`/messages/conversations/${conversation._id}/read`);
      if (!isActive) return;
      onConversationRead();
      await refreshReadState();
    };

    const requestRead = () => {
      void markAsRead().catch(error => console.error("Could not mark messages as read:", error));
    };
    markReadRef.current = requestRead;

    const loadMessages = async () => {
      try {
        setIsLoading(true);
        const response = await axiosClient.get<{ messages: ChatMessage[] }>(
          `/messages/conversations/${conversation._id}/messages`
        );
        if (isActive) {
          setMessages(current => mergeMessages(current, response.data.messages ?? [], conversation._id));
          await markAsRead();
        }
      } catch (error) {
        console.error("Could not load messages:", error);
        if (isActive) setErrorMessage("Không thể tải tin nhắn.");
      } finally {
        if (isActive) setIsLoading(false);
      }
    };

    const handleNewMessage = (payload: MessagePayload) => {
      if (payload.conversationId !== conversation._id) return;
      setMessages(current => mergeMessages(current, [payload.message], conversation._id));
      if (getSenderId(payload.message) !== currentUserId) {
        void markAsRead().catch(error => console.error("Could not mark messages as read:", error));
      }
    };
    const handleMessagesRead = (payload: { conversationId: string; userId: string }) => {
      if (payload.conversationId !== conversation._id ||
          (payload.userId !== currentUserId && payload.userId !== conversation.otherUser._id)) return;
      void refreshReadState();
    };

    const handleMessageUpdated = (payload: MessagePayload) => {
      if (payload.conversationId === conversation._id) {
        setMessages(current => mergeMessages(current, [payload.message], conversation._id));
      }
    };
    socket.on("message:edited", handleMessageUpdated);
    socket.on("message:revoked", handleMessageUpdated);
    socket.on("message:reaction", handleMessageUpdated);
    socket.on("message:new", handleNewMessage);
    socket.on("messages:read", handleMessagesRead);
    void loadMessages();
    return () => {
      isActive = false;
      markReadRef.current = () => {};
      socket.off("message:edited", handleMessageUpdated);
      socket.off("message:revoked", handleMessageUpdated);
      socket.off("message:reaction", handleMessageUpdated);
      socket.off("message:new", handleNewMessage);
      socket.off("messages:read", handleMessagesRead);
    };
  }, [conversation._id, conversation.otherUser._id, currentUserId, socket, onConversationRead]);

  const lastMessageId = messages.at(-1)?._id;
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [lastMessageId, isLoading]);

  const sendMessage = async (body: ChatSendBody): Promise<boolean> => {
    if (sendingRef.current || isResolvingRequest || conversation.status === "rejected") return false;
    sendingRef.current = true;
    try {
      setIsSending(true);
      setErrorMessage("");
      const response = await axiosClient.post<SendMessageResponse>(
        '/messages/conversations/' + conversation._id + '/messages', body
      );
      if (response.data.success && response.data.conversationId === conversation._id) {
        setMessages(current => mergeMessages(current, [response.data.message], conversation._id));
        if (response.data.conversationStatus === "accepted") onConversationAccepted(conversation._id);
        return true;
      }
      return false;
    } catch (error) {
      console.error("Could not send message:", error);
      setErrorMessage("Không thể gửi tin nhắn. Vui lòng thử lại.");
      return false;
    } finally { sendingRef.current = false; setIsSending(false); }
  };

  const resolveRequest = async (action: "accept" | "decline") => {
    if (isResolvingRequest || isSending) return;
    setIsResolvingRequest(true);
    try {
      await axiosClient.patch('/messages/conversations/' + conversation._id + '/accept', { action });
      if (action === "accept") onConversationAccepted(conversation._id);
      else { onConversationRead(); onClose(); }
    } catch {
      setErrorMessage("Không thể cập nhật yêu cầu tin nhắn.");
    } finally { setIsResolvingRequest(false); }
  };

  const today = new Date();

  return (
    <section className="floating-chat-box" ref={boxRef}
      onFocusCapture={event => {
        if (!event.target.closest(".floating-chat-box-actions")) interact();
      }}
      onPointerDown={event => {
        if (!(event.target instanceof Element) || !event.target.closest(".floating-chat-box-actions")) interact();
      }}
      onBlurCapture={event => {
        if (!event.currentTarget.contains(event.relatedTarget)) readingRef.current = false;
      }}>
      <header className="floating-chat-box-header">
        <div className="floating-chat-box-user">
          <span className="floating-chat-avatar-wrap">
            {conversation.otherUser.avatarUrl ? (
              <img
                src={conversation.otherUser.avatarUrl}
                alt={conversation.otherUser.fullName}
              />
            ) : (
              <span className="floating-chat-avatar-fallback">
                {conversation.otherUser.fullName.charAt(0).toUpperCase()}
              </span>
            )}

            {isOnline && <span className="floating-chat-online-dot" />}
          </span>

          <span>
            <strong>{conversation.otherUser.fullName}</strong>
            <small>
              {isOnline
                ? ui("Đang hoạt động")
                : ui(formatLastSeen(conversation.otherUser.lastSeen))}
            </small>
          </span>
        </div>

        <div className="floating-chat-box-actions">
          <button type="button" aria-label={ui("Thu nhỏ")} onClick={onMinimize}>
            —
          </button>
          <button type="button" aria-label={ui("Đóng")} onClick={onClose}>{ui("×")}          </button>
        </div>
      </header>

      <div className="floating-chat-messages">
        {isLoading ? (
          <p className="floating-chat-empty">{ui("Đang tải tin nhắn...")}</p>
        ) : messages.length === 0 ? (
          <p className="floating-chat-empty">{ui("Hãy gửi lời chào để bắt đầu cuộc trò chuyện.")}          </p>
        ) : (
          messages.map((message, index) => {
            const isOwnMessage = getSenderId(message) === currentUserId;

            const messageDate = new Date(message.createdAt);
            const showDateSeparator = index === 0 ||
              !isSameLocalDay(messageDate, new Date(messages[index - 1].createdAt));

            return (
              <Fragment key={message._id}>
                {showDateSeparator && (
                  <div className="floating-chat-date-separator">
                    <span>{ui(formatMessageDate(messageDate, today))}</span>
                  </div>
                )}
                <div
                  className={`floating-chat-message chat-message-row ${
                    isOwnMessage ? "own" : "received"
                  }`}
                >
                  <ChatMessageContent message={message} own={isOwnMessage} otherUserName={conversation.otherUser.fullName} currentUserId={currentUserId}
                    onUpdated={updated => setMessages(current => mergeMessages(current, [updated], conversation._id))} />
                  <time dateTime={message.createdAt}>
                    {formatMessageTime(message.createdAt)}
                    {isOwnMessage && message.readBy.includes(conversation.otherUser._id) && ui(" · Đã đọc")}
                  </time>
                </div>
              </Fragment>
            );
          })
        )}

        <div ref={messagesEndRef} />
      </div>

      {errorMessage && (
        <p className="floating-chat-error">{<TranslatedText ui text={errorMessage} />}</p>
      )}

      {isIncomingRequest && (
        <div className="floating-chat-request">
          <p>{ui("Tin nhắn chờ")}</p>
          <button type="button" disabled={isResolvingRequest || isSending} onClick={() => void resolveRequest("accept")}>{ui("Chấp nhận")}</button>
          {" "}
          <button type="button" disabled={isResolvingRequest || isSending} onClick={() => void resolveRequest("decline")}>{ui("Từ chối")}</button>
        </div>
      )}
      {conversation.status === "rejected" ? (
        <p className="floating-chat-empty">{ui("Yêu cầu tin nhắn đã bị từ chối.")}</p>
      ) : <ChatComposer busy={isSending || isResolvingRequest} onSend={sendMessage} />}
    </section>
  );
}

export default ChatBox;
