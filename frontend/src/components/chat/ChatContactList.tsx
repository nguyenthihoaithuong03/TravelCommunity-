import TranslatedText from "../TranslatedText";
import { useLanguage as useSiteLanguage } from "../../contexts/LanguageContext";
import { useEffect, useRef, useState } from "react";

import axiosClient from "../../api/axiosClient";
import type { ChatUser, Conversation } from "./chatTypes";

interface ChatContactListProps {
  conversations: Conversation[];
  incomingRequestIds: Set<string>;
  onlineUserIds: Set<string>;
  onClose: () => void;
  onOpenConversation: (conversation: Conversation) => void;
  onStartConversation: (user: ChatUser) => void;
}

const getInitials = (fullName: string): string =>
  fullName
    .trim()
    .split(/\s+/)
    .slice(-2)
    .map((word) => word[0]?.toUpperCase())
    .join("");

function ChatContactList({
  conversations,
  incomingRequestIds,
  onlineUserIds,
  onClose,
  onOpenConversation,
  onStartConversation,
}: ChatContactListProps) {
  const { ui, language } = useSiteLanguage();
  const [expanded, setExpanded] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);
  const [search, setSearch] = useState("");
  const [searchResults, setSearchResults] = useState<ChatUser[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [activeTab, setActiveTab] = useState<
    "all" | "unread" | "requests"
  >("all");

  useEffect(() => {
    const controller = new AbortController();
    const timeoutId = window.setTimeout(async () => {
      try {
        setIsSearching(true);
        const response = await axiosClient.get("/messages/users", {
          params: { search: search.trim() },
          signal: controller.signal,
        });

        setSearchResults(response.data.users ?? []);
      } catch (error) {
        if (!controller.signal.aborted) {
          console.error("Không thể tìm người dùng:", error);
        }
      } finally {
        if (!controller.signal.aborted) {
          setIsSearching(false);
        }
      }
    }, 300);

    return () => {
      window.clearTimeout(timeoutId);
      controller.abort();
    };
  }, [search]);

  const unreadCounts = conversations.reduce((counts, conversation) => {
    if (conversation.status !== "rejected" && conversation.unreadCount > 0) {
      if (incomingRequestIds.has(conversation._id)) counts.requests += 1;
      else if (conversation.status === "accepted") counts.main += 1;
    }
    return counts;
  }, { main: 0, requests: 0 });
  const tabBadge = (count: number) => count > 0 ? (
    <span className="floating-chat-tab-badge">{count > 99 ? "99+" : count}</span>
  ) : null;

  const showSearchResults = search.trim().length > 0;
  const displayedConversations = conversations.filter((conversation) => {
    if (conversation.status === "rejected") return false;
    const isIncomingRequest = incomingRequestIds.has(conversation._id);
    if (activeTab === "requests") return isIncomingRequest;
    if (conversation.status !== "accepted") return false;
    return activeTab !== "unread" || conversation.unreadCount > 0;
  }).sort((a, b) => (Date.parse(b.lastMessageAt) || 0) - (Date.parse(a.lastMessageAt) || 0));
  const visibleConversations = expanded ? displayedConversations : displayedConversations.slice(0, 4);
  useEffect(() => { if (listRef.current) listRef.current.scrollTop = 0; }, [activeTab, showSearchResults]);
  const formatTime = (value: string) => {
    const date = new Date(value);
    if (!Number.isFinite(date.getTime())) return "";
    const locale = language === "vi" ? "vi-VN" : "en-GB";
    return date.toDateString() === new Date().toDateString()
      ? date.toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" })
      : date.toLocaleDateString(locale, { day: "2-digit", month: "2-digit", ...(date.getFullYear() !== new Date().getFullYear() ? { year: "numeric" } : {}) });
  };

  return (
    <aside className={"floating-chat-list tc-soft-dropdown" + (expanded || showSearchResults ? " is-expanded" : "")}>
      <header className="floating-chat-list-header">
        <div>
          <h2>{language === "vi" ? "Tin nhắn" : "Messages"}</h2>
        </div>

        <button type="button" aria-label={ui("Đóng danh sách chat")} onClick={onClose}>{ui("×")}        </button>
      </header>

      <div className="floating-chat-search">
        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4 4" strokeLinecap="round"/></svg>
        <input
          type="search"
          value={search}
          placeholder={ui("Tìm người để nhắn tin")}
          onChange={(event) => setSearch(event.target.value)}
        />
      </div>

      {!showSearchResults && (
        <div className="floating-chat-tabs" role="tablist">
          <button
            className={activeTab === "all" ? "active" : ""}
            type="button"
            role="tab"
            aria-selected={activeTab === "all"}
            onClick={() => setActiveTab("all")}
          >{ui("Tất cả")}
            {tabBadge(unreadCounts.main)}
          </button>

          <button
            className={activeTab === "unread" ? "active" : ""}
            type="button"
            role="tab"
            aria-selected={activeTab === "unread"}
            onClick={() => setActiveTab("unread")}
          >{ui("Chưa đọc")}
            {tabBadge(unreadCounts.main)}
          </button>

          <button
            className={activeTab === "requests" ? "active" : ""}
            type="button"
            role="tab"
            aria-selected={activeTab === "requests"}
            onClick={() => setActiveTab("requests")}
          >{ui("Tin nhắn chờ")}
            {tabBadge(unreadCounts.requests)}
          </button>
        </div>
      )}

      <div className="floating-chat-contact-scroll" ref={listRef}>
        {showSearchResults ? (
          <section>
            <h3>{ui("Kết quả tìm kiếm")}</h3>

            {isSearching ? (
              <p className="floating-chat-empty">{ui("Đang tìm...")}</p>
            ) : searchResults.length === 0 ? (
              <p className="floating-chat-empty">{ui("Không tìm thấy người dùng.")}</p>
            ) : (
              searchResults.map((user) => (
                <button
                  className="floating-chat-contact"
                  type="button"
                  key={user._id}
                  onClick={() => onStartConversation(user)}
                >
                  <span className="floating-chat-avatar-wrap">
                    {user.avatarUrl ? (
                      <img src={user.avatarUrl} alt={user.fullName} />
                    ) : (
                      <span className="floating-chat-avatar-fallback">
                        {getInitials(user.fullName)}
                      </span>
                    )}

                    {onlineUserIds.has(user._id) && (
                      <span className="floating-chat-online-dot" />
                    )}
                  </span>

                  <span className="floating-chat-contact-main">
                    <strong>{user.fullName}</strong>
                    <small>{<TranslatedText ui text={user.hometown || "Bắt đầu cuộc trò chuyện"} />}</small>
                  </span>
                </button>
              ))
            )}
          </section>
        ) : (
          <section>


            {displayedConversations.length === 0 ? (
              <p className="floating-chat-empty">
                {activeTab === "unread"
                  ? ui("Không có tin nhắn chưa đọc.")
                  : activeTab === "requests"
                    ? ui("Không có tin nhắn đang chờ.")
                    : ui("Chưa có cuộc trò chuyện. Hãy tìm một người để bắt đầu.")}
              </p>
            ) : (
              visibleConversations.map((conversation) => {
                const user = conversation.otherUser;

                return (
                  <button
                    className={"floating-chat-contact" + (conversation.unreadCount > 0 ? " unread" : "")}
                    type="button"
                    key={conversation._id}
                    onClick={() => onOpenConversation(conversation)}
                  >
                    <span className="floating-chat-avatar-wrap">
                      {user.avatarUrl ? (
                        <img src={user.avatarUrl} alt={user.fullName} />
                      ) : (
                        <span className="floating-chat-avatar-fallback">
                          {getInitials(user.fullName)}
                        </span>
                      )}

                      {onlineUserIds.has(user._id) && (
                        <span className="floating-chat-online-dot" />
                      )}
                    </span>

                    <span className="floating-chat-contact-main">
                      <span className="floating-chat-contact-title"><strong>{user.fullName}</strong><time dateTime={conversation.lastMessageAt}>{formatTime(conversation.lastMessageAt)}</time></span>
                      <small>
                        {conversation.status === "pending"
                          ? ui("Tin nhắn đang chờ")
                          : <TranslatedText ui text={conversation.lastMessageText || "Bắt đầu trò chuyện"} />}
                      </small>
                    </span>

                    {conversation.unreadCount > 0 && (
                      <span className="floating-chat-unread">
                        {conversation.unreadCount > 99
                          ? "99+"
                          : conversation.unreadCount}
                      </span>
                    )}
                  </button>
                );
              })
            )}
          </section>
        )}
      </div>
      {!showSearchResults && (expanded || displayedConversations.length > 4) && (
        <button type="button" className="floating-chat-list-footer" aria-expanded={expanded} onClick={() => {
          if (expanded && listRef.current) listRef.current.scrollTop = 0;
          setExpanded(value => !value);
        }}>{expanded ? (language === "vi" ? "Thu gọn" : "Show less") : (language === "vi" ? "Xem tất cả tin nhắn" : "See all messages")}</button>
      )}
    </aside>
  );
}

export default ChatContactList;
