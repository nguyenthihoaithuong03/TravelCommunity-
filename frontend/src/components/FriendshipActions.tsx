import { subscribeRealtimeRefresh } from "../hooks/subscribeRealtimeRefresh";
import { useLanguage as useSiteLanguage } from "../contexts/LanguageContext";
import { useEffect, useRef, useState } from "react";

import { requestProfileChat } from "./chat/profileChatEvent";
import axiosClient from "../api/axiosClient";
import "../styles/friendship.css";

type FriendshipState =
  | "none"
  | "outgoing_pending"
  | "incoming_pending"
  | "friends";

interface Props {
  userId: string;
  onMessage?: (message: string, kind: "success" | "error") => void;
}

// PHẦN NÚT KẾT BẠN TRÊN TRANG CÁ NHÂN NGƯỜI KHÁC
function FriendshipActions({ userId, onMessage }: Props) {
  const { ui } = useSiteLanguage();
  const [state, setState] = useState<FriendshipState>("none");
  const [friendshipId, setFriendshipId] = useState("");
  const [isProcessing, setIsProcessing] = useState(false);

  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!isMenuOpen) return;
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && !menuRef.current?.contains(event.target)) setIsMenuOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setIsMenuOpen(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [isMenuOpen]);

  useEffect(() => {
    let active = true;
    let revision = 0;
    const loadStatus = async () => {
      const request = ++revision;
      const response = await axiosClient.get(
        `/users/${userId}/friendship-status`
      );
      if (!active || request !== revision) return;
      setState(response.data.state);
      setFriendshipId(response.data.friendshipId || "");
    };
    void loadStatus().catch(() => undefined);
    const stop = subscribeRealtimeRefresh(["friendship-updated"], loadStatus);
    return () => { active = false; stop(); };
  }, [userId]);

  const processing = useRef(false);
  const run = async (request: () => Promise<any>, nextState: FriendshipState) => {
    if (processing.current) return;
    processing.current = true;
    try {
      setIsProcessing(true);
      const response = await request();
      setState(nextState);
      setIsMenuOpen(false);
      setFriendshipId(response.data.friendship?._id || "");
      onMessage?.(response.data.message || "Thao tác thành công", "success");
    } catch (error: any) {
      onMessage?.(error.response?.data?.message || "Không thể thực hiện thao tác", "error");
    } finally {
      processing.current = false;
      setIsProcessing(false);
    }
  };

  const messageButton = (
          <button type="button" className="profile-action friendship-message-button" onClick={() => requestProfileChat(userId)}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none"
              stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"
              strokeLinejoin="round" aria-hidden="true" focusable="false">
              <path d="M21 11.5a8.5 8.5 0 0 1-8.5 8.5 9.4 9.4 0 0 1-4-.9L3 21l1.9-5.5a9.4 9.4 0 0 1-.9-4A8.5 8.5 0 0 1 12.5 3 8.5 8.5 0 0 1 21 11.5Z" />
              <path d="M8 10h8M8 14h5" />
            </svg> {ui("Nhắn tin")}
          </button>
  );

  if (state === "incoming_pending") {
    return (
      <div className="friendship-actions">
        <button
          className="profile-action friendship-primary"
          type="button"
          disabled={isProcessing}
          onClick={() => void run(
            () => axiosClient.patch(`/users/friend-requests/${friendshipId}`, { action: "accept" }),
            "friends"
          )}
        >{ui("Chấp nhận")}        </button>
        <button
          className="profile-action"
          type="button"
          disabled={isProcessing}
          onClick={() => void run(
            () => axiosClient.patch(`/users/friend-requests/${friendshipId}`, { action: "decline" }),
            "none"
          )}
        >{ui("Từ chối")}        </button>
        {messageButton}
      </div>
    );
  }

  return (
    <div className="friendship-actions">
      {state === "none" && (
        <button
          className="profile-action friendship-primary"
          type="button"
          disabled={isProcessing}
          onClick={() => void run(
            () => axiosClient.post(`/users/${userId}/friend-request`),
            "outgoing_pending"
          )}
        >{ui("＋ Kết bạn")}        </button>
      )}

      {state === "outgoing_pending" && (
        <button
          className="profile-action profile-action-status"
          type="button"
          disabled={isProcessing}
          onClick={() => void run(
            () => axiosClient.delete(`/users/${userId}/friend-request`),
            "none"
          )}
        >{ui("Đã gửi lời mời")}        </button>
      )}

      {state === "friends" && (
        <>
          <div className="friendship-menu-anchor" ref={menuRef}>
            <button className="profile-action profile-action-status" type="button" ref={triggerRef} aria-expanded={isMenuOpen}
              onClick={() => setIsMenuOpen((open) => !open)}>
              <span aria-hidden="true">✓ </span>{ui("Bạn bè")} <span aria-hidden="true">▾</span>
            </button>
            {isMenuOpen && (
              <div className="friendship-menu">
                <div className="friendship-menu-status">✓ {ui("Đang là bạn bè")}</div>
                <button className="friendship-danger" type="button" disabled={isProcessing}
                  onClick={() => void run(() => axiosClient.delete('/users/' + userId + '/friendship'), "none")}>
                  {ui("Hủy kết bạn")}
                </button>
              </div>
            )}
          </div>

        </>
      )}
      {messageButton}
    </div>
  );
}

export default FriendshipActions;
