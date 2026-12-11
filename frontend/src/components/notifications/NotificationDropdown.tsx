import NotificationMessage from "./NotificationMessage";
import TranslatedText from "../TranslatedText";
import { useLanguage as useSiteLanguage } from "../../contexts/LanguageContext";
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { useChatLauncherSlot } from "../layout/ChatLauncherSlotContext";
import CommunityIcon from "../layout/CommunityIcon";
import { useNotifications } from "./NotificationContext";

export default function NotificationDropdown() {
  const { ui, language } = useSiteLanguage();
  const { notifications, unreadCount, hasMore, isLoadingMore, loadMore, isLoading, message, refresh, openNotification, markAllAsRead, isReadingAll } = useNotifications();
  const { activePanel, setActivePanel } = useChatLauncherSlot();
  const isOpen = activePanel === "notifications";
  const closePanel = useCallback(() => {
    setActivePanel(current => current === "notifications" ? null : current);
  }, [setActivePanel]);
  const [expanded, setExpanded] = useState(false);
  const [optionsOpen, setOptionsOpen] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const optionsRef = useRef<HTMLDivElement>(null);
  const optionsButton = useRef<HTMLButtonElement>(null);
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [openingId, setOpeningId] = useState<string | null>(null);
  const [position, setPosition] = useState({ top: 60, right: 12, maxHeight: 480 });
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const panelId = useId();
  useEffect(() => {
    if (!isOpen) return;
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && !root.current?.contains(event.target)) closePanel();
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") { closePanel(); trigger.current?.focus(); }
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [isOpen, closePanel]);
  useLayoutEffect(() => {
    if (!isOpen) return;
    const update = () => {
      const rect = trigger.current?.getBoundingClientRect();
      if (!rect) return;
      const headerRect = trigger.current?.closest(".community-header")?.getBoundingClientRect();
      const top = (headerRect?.bottom ?? rect.bottom) + 8;
      setPosition({
        top,
        right: 12,
        maxHeight: Math.max(0, Math.min(640, window.innerHeight - top - 12)),
      });
    };
    update();
    window.addEventListener("resize", update);
    window.addEventListener("scroll", update, true);
    return () => {
      window.removeEventListener("resize", update);
      window.removeEventListener("scroll", update, true);
    };
  }, [isOpen]);
  useEffect(() => { if (!isOpen) { setOptionsOpen(false); setExpanded(false); } }, [isOpen]);
  useEffect(() => {
    if (!optionsOpen) return;
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && !optionsRef.current?.contains(event.target)) setOptionsOpen(false);
    };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [optionsOpen]);
  useEffect(() => {
    if (!isOpen || (!expanded && (!unreadOnly || notifications.filter(item => !item.isRead).length >= 4)) || !hasMore || isLoading || isLoadingMore || message || !endRef.current || !listRef.current) return;
    let requested = false;
    const observer = new IntersectionObserver(entries => {
      if (!requested && entries.some(entry => entry.isIntersecting)) { requested = true; void loadMore(); }
    }, { root: listRef.current, rootMargin: "0px 0px 100px 0px" });
    observer.observe(endRef.current);
    return () => observer.disconnect();
  }, [isOpen, hasMore, isLoading, isLoadingMore, message, loadMore, notifications.length, unreadOnly, expanded]);
  const ordered = [...notifications].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  const filtered = unreadOnly ? ordered.filter(item => !item.isRead) : ordered;
  const visible = expanded ? filtered : filtered.slice(0, 4);
  useEffect(() => { if (listRef.current) listRef.current.scrollTop = 0; }, [unreadOnly]);
  return (
    <div className="community-notification" ref={root}>
      <button ref={trigger} className="community-header-action" type="button"
        title={ui("Thông báo")} aria-label={ui("Thông báo: ") + unreadCount + ui(" chưa đọc")}
        aria-expanded={isOpen} aria-controls={isOpen ? panelId : undefined}
        onClick={() => { if (!isOpen) void refresh(); setActivePanel(current => current === "notifications" ? null : "notifications"); }}>
        <CommunityIcon name="bell" />
        {unreadCount > 0 && <span className="community-count-badge">{unreadCount > 99 ? "99+" : unreadCount}</span>}
      </button>
      {isOpen && (
        <section id={panelId} className={"community-notification-panel tc-soft-dropdown" + (expanded ? " is-expanded" : "")} style={position} aria-label={ui("Thông báo")}>
          <div className="community-notification-heading">
            <div className="community-notification-title-row">
            <h2>{ui("Thông báo")}</h2>
              <div className="community-notification-options" ref={optionsRef}>
                <button ref={optionsButton} type="button" className="community-notification-more" aria-expanded={optionsOpen}
                  aria-label={language === "vi" ? "T\u00f9y ch\u1ecdn th\u00f4ng b\u00e1o" : "Notification options"}
                  onClick={() => setOptionsOpen(open => !open)}>
                  <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="19" cy="12" r="2"/></svg>
                </button>
                {optionsOpen && <div className="community-notification-options-menu" onKeyDown={event => {
                  if (event.key === "Escape") { event.stopPropagation(); setOptionsOpen(false); optionsButton.current?.focus(); }
                }}>
                  <button type="button" disabled={isReadingAll || unreadCount === 0} onClick={async () => {
                    await markAllAsRead(); setOptionsOpen(false);
                  }}>{ui("\u0110\u00e1nh d\u1ea5u t\u1ea5t c\u1ea3 \u0111\u00e3 \u0111\u1ecdc")}</button>
                </div>}
              </div>
            </div>
            <div className="community-notification-filters" aria-label={ui("Lọc thông báo")}>
              <button type="button" aria-pressed={!unreadOnly} onClick={() => setUnreadOnly(false)}>{ui("Tất cả")}</button>
              <button type="button" aria-pressed={unreadOnly} onClick={() => setUnreadOnly(true)}>{ui("Chưa đọc")}</button>
            </div>
          </div>
          <div className="community-notification-list" ref={listRef} aria-busy={isLoading || isLoadingMore}>
            {message && <p className="community-notification-message" role="alert">{<TranslatedText ui text={message} />}</p>}
            {isLoading && notifications.length === 0 ? <p className="community-notification-message">{ui("Đang tải thông báo...")}</p>
              : visible.length === 0 ? <p className="community-notification-message">
                {unreadOnly ? ui("Bạn không có thông báo chưa đọc trong danh sách đã tải.") : ui("Bạn chưa có thông báo nào.")}
              </p> : visible.map(item => (
                <button type="button" key={item._id}
                  className={"community-notification-item" + (!item.isRead ? " unread" : "")}
                  disabled={openingId !== null}
                  onClick={async () => {
                    setOpeningId(item._id);
                    try { if (await openNotification(item)) closePanel(); }
                    finally { setOpeningId(null); }
                  }}>
                  <span className="community-notification-avatar">
                    {item.sender?.avatarUrl ? <img src={item.sender.avatarUrl} alt="" /> : (item.sender?.fullName?.charAt(0).toUpperCase() || "?")}
                  </span>
                  <span className="community-notification-copy">
                    <span>{<NotificationMessage notification={item} emphasizeSender />}</span>
                    <time dateTime={item.createdAt}>{new Date(item.createdAt).toLocaleString(language === "vi" ? "vi-VN" : "en-GB")}</time>
                  </span>
                  {!item.isRead && <span className="community-notification-dot" aria-label={ui("Chưa đọc")} />}
                </button>
              ))}
            <div ref={endRef} className="community-notification-sentinel" aria-hidden="true" />
            {isLoadingMore && <p className="community-notification-loading" role="status">{language === "vi" ? "\u0110ang t\u1ea3i..." : "Loading..."}</p>}
          </div>

          {(expanded || filtered.length > 4 || hasMore) && <button type="button" className="community-notification-footer" aria-expanded={expanded} onClick={() => {
            if (expanded && listRef.current) listRef.current.scrollTop = 0;
            setExpanded(value => !value);
          }}>{expanded ? (language === "vi" ? "Thu gọn" : "Show less") : ui("Xem tất cả thông báo")}</button>}
          {expanded && message && hasMore && <button type="button" className="community-notification-retry" disabled={isLoadingMore} onClick={() => void loadMore()}>{language === "vi" ? "Thử lại" : "Retry"}</button>}
        </section>
      )}
    </div>
  );
}
