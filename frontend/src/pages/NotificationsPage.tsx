import CommunityIcon from "../components/layout/CommunityIcon";
import NotificationMessage from "../components/notifications/NotificationMessage";
import TranslatedText from "../components/TranslatedText";
import { useLanguage as useSiteLanguage } from "../contexts/LanguageContext";
import { useNotifications, type NotificationType } from "../components/notifications/NotificationContext";
import type { ReactNode } from "react";
import CommunityLayout from "../components/layout/CommunityLayout";
import CommunitySidebar from "../components/layout/CommunitySidebar";
import { useState } from "react";
import "../styles/notifications.css";

// Presentation only: reuse the signed-in account snapshot without new requests.
function NotificationsCommunityShell({ children, count }: { children: ReactNode; count: number }) {
  const { ui } = useSiteLanguage();
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  let account: { id?: string; _id?: string; fullName?: string; avatarUrl?: string } = {};
  try {
    const stored: unknown = JSON.parse(localStorage.getItem("user") || "null");
    if (stored && typeof stored === "object") account = stored;
  } catch {
    // Missing display data does not change authentication.
  }
  const currentUserId = typeof account._id === "string" ? account._id
    : typeof account.id === "string" ? account.id : undefined;
  const fullName = typeof account.fullName === "string" ? account.fullName : "";
  const avatarUrl = typeof account.avatarUrl === "string" ? account.avatarUrl : "";
  return (
    <CommunityLayout currentUserId={currentUserId}
      header={{
        fullName,
        avatar: avatarUrl ? <img src={avatarUrl} alt={fullName} /> : (fullName.charAt(0).toUpperCase() || "U"),
        pendingInvitationCount: 0,
        unreadNotificationCount: count,
        isSideMenuOpen: isMenuOpen,
        onOpenMenu: () => setIsMenuOpen(true),
      }}
      beforeContent={isMenuOpen && (
        <div className="community-menu-overlay" onClick={() => setIsMenuOpen(false)}
          onKeyDown={(event) => { if (event.key === "Escape") setIsMenuOpen(false); }}>
          <section className="community-menu-panel" role="dialog" aria-modal="true"
            aria-label={ui("Menu")} onClick={(event) => event.stopPropagation()}>
            <div className="community-menu-heading">
              <strong>Travel Community</strong>
              <button type="button" autoFocus aria-label={ui("Đóng menu")} onClick={() => setIsMenuOpen(false)}>{ui("×")}</button>
            </div>
            <div onClick={(event) => {
              if ((event.target as HTMLElement).closest("a")) setIsMenuOpen(false);
            }}>
              <CommunitySidebar currentUserId={currentUserId} unreadNotificationCount={count} />
            </div>
          </section>
        </div>
      )}>
      {children}
    </CommunityLayout>
  );
}

function NotificationsPage() {
  const { ui, language } = useSiteLanguage();
  const {
    notifications, unreadCount, hasMore, isLoadingMore, loadMore, isLoading, isReadingAll, message,
    openNotification: handleOpenNotification,
    markAllAsRead: handleMarkAllAsRead,
  } = useNotifications();

  const getFirstLetter = (fullName: string) => {
    return fullName.trim().charAt(0).toUpperCase() || "U";
  };

  const getNotificationIcon = (
    type: NotificationType
  ) => {
    switch (type) {
      case "follow":
        return <CommunityIcon name="user"/>;
      case "friend_request":
        return <CommunityIcon name="users"/>;
      case "friend_accepted":
        return <CommunityIcon name="check-circle"/>;
      case "like_post":
        return <CommunityIcon name="heart" active/>;
      case "comment":
        return <CommunityIcon name="message"/>;
      case "reply":
        return <CommunityIcon name="message"/>;
      default:
        return <CommunityIcon name="bell"/>;
    }
  };

  return (
    <div className="notifications-page">
      <NotificationsCommunityShell count={unreadCount}>
      <section className="notifications-container">
        <div className="notifications-title-row">
          <div>
            <h1>{ui("Thông báo")}</h1>
          </div>

          {unreadCount > 0 && (
            <button
              type="button"
              disabled={isReadingAll}
              onClick={handleMarkAllAsRead}
            >
              {isReadingAll
                ? ui("Đang xử lý...")
                : ui("Đánh dấu tất cả đã đọc")}
            </button>
          )}
        </div>

        {message && (
          <div className="notifications-message">
            {<TranslatedText ui text={message} />}
          </div>
        )}

        {isLoading && notifications.length === 0 ? (
          <div className="notifications-status">{ui("Đang tải thông báo...")}          </div>
        ) : notifications.length === 0 ? (
          <div className="notifications-empty">
            <span><CommunityIcon name="bell"/></span>
            <h2>{ui("Chưa có thông báo")}</h2>
            <p>{ui("Các hoạt động mới sẽ xuất hiện tại đây.")}            </p>
          </div>
        ) : (
          <section className="notifications-list">
            {notifications.map((notification) => (
              <button
                className={
                  notification.isRead
                    ? "notification-item"
                    : "notification-item unread"
                }
                type="button"
                key={notification._id}
                onClick={() =>
                  handleOpenNotification(notification)
                }
              >
                <div className="notification-avatar">
                  {notification.sender?.avatarUrl ? (
                    <img
                      src={notification.sender.avatarUrl}
                      alt={notification.sender.fullName}
                    />
                  ) : (
                    getFirstLetter(
                      notification.sender?.fullName || "?"
                    )
                  )}

                  <span className="notification-type-icon">
                    {getNotificationIcon(notification.type)}
                  </span>
                </div>

                <div className="notification-content">
                  <p>{<NotificationMessage notification={notification} />}</p>
                  <time>
                    {new Date(
                      notification.createdAt
                    ).toLocaleString("vi-VN")}
                  </time>
                </div>

                {!notification.isRead && (
                  <span className="unread-dot" />
                )}
              </button>
            ))}
          </section>
        )}
        {hasMore && <button type="button" disabled={isLoadingMore || isLoading} onClick={() => void loadMore()} className="notifications-load-more">{isLoadingMore ? (language === "vi" ? "\u0110ang t\u1ea3i..." : "Loading...") : (language === "vi" ? "T\u1ea3i th\u00eam" : "Load more")}</button>}
      </section>
      </NotificationsCommunityShell>
    </div>
  );
}

export default NotificationsPage;
