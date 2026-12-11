import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import axiosClient from "../../api/axiosClient";
import socketClient from "../../socketClient";

export type NotificationType = "follow" | "friend_request" | "friend_accepted" | "friend_rejected" | "like_post" | "comment" | "reply"
  | "trip_invite" | "trip_join_request" | "trip_invite_accepted"
  | "trip_invite_rejected" | "trip_join_accepted" | "trip_join_rejected"
  | "trip_invite_cancelled" | "trip_join_cancelled" | "trip_cancelled" | "trip_member_left" | "trip_member_removed";
export interface NotificationData {
  _id: string;
  recipient: string;
  sender: { _id: string; fullName: string; avatarUrl?: string } | null;
  type: NotificationType;
  post: string | null;
  comment: string | null;
  trip: string | null;
  message: string;
  isRead: boolean;
  createdAt: string;
}
interface NotificationValue {
  notifications: NotificationData[];
  unreadCount: number;
  isLoading: boolean;
  isReadingAll: boolean;
  message: string;
  refresh: () => Promise<void>;
  loadMore: () => Promise<void>;
  hasMore: boolean;
  isLoadingMore: boolean;
  openNotification: (notification: NotificationData) => Promise<boolean>;
  markAllAsRead: () => Promise<void>;
}
const NotificationContext = createContext<NotificationValue | null>(null);
function errorMessage(error: unknown, fallback: string) {
  return (error as { response?: { data?: { message?: string } } }).response?.data?.message || fallback;
}
export function NotificationProvider({ children }: { children: ReactNode }) {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const token = localStorage.getItem("token") || "";
  const [notifications, setNotifications] = useState<NotificationData[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [isLoading, setIsLoading] = useState(false);
  const [isReadingAll, setIsReadingAll] = useState(false);
  const [message, setMessage] = useState("");
  const version = useRef(0);
  const pendingReads = useRef(new Map<string, Promise<void>>());

  const [hasMore, setHasMore] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const paging = useRef<{ cursor: string | null; oldest: string | null }>({ cursor: null, oldest: null });
  const running = useRef<Promise<void> | null>(null);
  const refreshQueued = useRef(false);
  const fetchNotifications = useCallback(async (append: boolean) => {
    if (!token || localStorage.getItem("token") !== token) return;
    if (running.current) {
      if (!append) refreshQueued.current = true;
      return running.current;
    }
    if (append && !paging.current.cursor) return;
    const generation = version.current;
    const task = async () => {
      let adding = append;
      do {
        refreshQueued.current = false;
        adding ? setIsLoadingMore(true) : setIsLoading(true);
        try {
          const boundary = adding ? null : paging.current.oldest;
          let cursor = adding ? paging.current.cursor : null;
          const collected: NotificationData[] = [];
          let more = false;
          do {
            const response = await axiosClient.get<{ notifications: NotificationData[]; nextCursor: string | null; hasMore: boolean }>(
              "/notifications", { params: { limit: 20, ...(cursor ? { cursor } : {}) } });
            collected.push(...response.data.notifications);
            cursor = response.data.nextCursor;
            more = response.data.hasMore;
          } while (!adding && boundary && !collected.some(item => item._id === boundary) && more && cursor);
          const count = await axiosClient.get<{ unreadCount: number }>("/notifications/unread-count");
          if (generation !== version.current || localStorage.getItem("token") !== token) return;
          setNotifications(current => Array.from(new Map(
            [...(adding ? current : []), ...collected].map(item => [item._id, item])
          ).values()));
          paging.current = { cursor, oldest: collected.at(-1)?._id ?? paging.current.oldest };
          setHasMore(more);
          setUnreadCount(count.data.unreadCount);
          setMessage("");
        } catch (error: unknown) {
          if (generation !== version.current || localStorage.getItem("token") !== token) return;
          setMessage(errorMessage(error, "Unable to load notifications"));
          if ((error as { response?: { status?: number } }).response?.status === 401) {
            socketClient.disconnect();
            localStorage.removeItem("token");
            localStorage.removeItem("user");
            setNotifications([]);
            setUnreadCount(0);
            navigate("/login");
          }
        } finally {
          if (generation === version.current) { setIsLoading(false); setIsLoadingMore(false); }
        }
        adding = false;
      } while (refreshQueued.current && generation === version.current && localStorage.getItem("token") === token);
    };
    const promise = task();
    running.current = promise;
    try { await promise; } finally { if (running.current === promise) running.current = null; }
  }, [token, navigate]);
  const refresh = useCallback(() => fetchNotifications(false), [fetchNotifications]);
  const loadMore = useCallback(() => fetchNotifications(true), [fetchNotifications]);

  useEffect(() => {
    ++version.current;
    running.current = null;
    paging.current = { cursor: null, oldest: null };
    setHasMore(false);
    setIsLoadingMore(false);
    setNotifications([]);
    setUnreadCount(0);
    setMessage("");
    if (!token) { setIsLoading(false); return; }
    const handleNewNotification = () => { void refresh(); };
    let connectedBefore = socketClient.connected;
    const handleConnect = () => {
      if (connectedBefore || !running.current) void refresh();
      connectedBefore = true;
    };
    socketClient.on("connect", handleConnect);
    socketClient.on("new-notification", handleNewNotification);
    socketClient.on("notifications-read", handleNewNotification);
    // Reuse the authenticated singleton. Never create a second socket.
    if (!socketClient.connected) socketClient.connect();
    void refresh();
    return () => {
      ++version.current;
      socketClient.off("connect", handleConnect);
      socketClient.off("new-notification", handleNewNotification);
      socketClient.off("notifications-read", handleNewNotification);
    };
  }, [token, refresh]);

  // Reconcile changes after navigation without registering another Socket listener.
  const previousPath = useRef(pathname);
  useEffect(() => {
    if (previousPath.current !== pathname) {
      previousPath.current = pathname;
      void refresh();
    }
  }, [pathname, refresh]);

  const openNotification = async (notification: NotificationData) => {
    try {
      if (!notification.isRead) {
        let pending = pendingReads.current.get(notification._id);
        if (!pending) {
          pending = (async () => {
            const response = await axiosClient.patch<{ notification: NotificationData }>(
              "/notifications/" + notification._id + "/read"
            );
            if (localStorage.getItem("token") !== token) return;

            setNotifications(current => current.map(item => item._id === notification._id ? response.data.notification : item));
            await refresh();
          })();
          pendingReads.current.set(notification._id, pending);
        }
        try { await pending; } finally { pendingReads.current.delete(notification._id); }
      }
      if (localStorage.getItem("token") !== token) return false;
      const validId = (value: unknown): value is string =>
        typeof value === "string" && /^[a-fA-F0-9]{24}$/.test(value);
      let target: string | null = null;
      switch (notification.type) {
        case "trip_member_left":
        case "trip_member_removed":
        case "trip_cancelled":
          setMessage("");
          return true;
        case "follow":
        case "friend_request":
        case "friend_accepted":
        case "friend_rejected":
          if (validId(notification.sender?._id)) target = "/users/" + notification.sender._id;
          break;
        case "like_post":
        case "comment":
        case "reply":
          if (validId(notification.post)) target = "/home?post=" + notification.post;
          break;
        case "trip_invite":
        case "trip_join_request":
        case "trip_invite_cancelled":
        case "trip_join_rejected":
          target = "/trip-invitations";
          break;
        case "trip_invite_accepted":
        case "trip_invite_rejected":
        case "trip_join_accepted":
        case "trip_join_cancelled":
          if (validId(notification.trip)) target = "/trips/" + notification.trip;
          break;
      }
      if (!target) {
        setMessage("Thông báo không còn đủ thông tin để mở nội dung.");
        return false;
      }
      // Reuse the protected detail endpoints; never bypass their access filters.
      if (target.startsWith("/home?post=")) await axiosClient.get(`/posts/${notification.post}`);
      if (target.startsWith("/trips/")) await axiosClient.get(`/trips/${notification.trip}`);
      if (localStorage.getItem("token") !== token) return false;
      setMessage("");
      navigate(target);
      return true;
    } catch (error: unknown) {
      setMessage(errorMessage(error, "Không thể mở thông báo"));
      return false;
    }
  };
  const markAllAsRead = async () => {
    setIsReadingAll(true);
    try {
      await axiosClient.patch("/notifications/read-all");
      await refresh();
    } catch (error: unknown) {
      setMessage(errorMessage(error, "Không thể đánh dấu thông báo"));
    } finally { setIsReadingAll(false); }
  };
  return <NotificationContext.Provider value={{
    notifications, unreadCount, isLoading, isReadingAll, message,
    refresh, loadMore, hasMore, isLoadingMore, openNotification, markAllAsRead,
  }}>{children}</NotificationContext.Provider>;
}
export function useNotifications() {
  const value = useContext(NotificationContext);
  if (!value) throw new Error("NotificationProvider is required");
  return value;
}
