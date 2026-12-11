import { Link } from "react-router-dom";
import SharedPostCard from "./SharedPostCard";
import { createPortal } from "react-dom";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import axiosClient from "../../api/axiosClient";
import { useLanguage } from "../../contexts/LanguageContext";
import TranslatedText from "../TranslatedText";
import type { ChatMessage } from "./chatTypes";
import { reactions, stickerUrl } from "./chatMedia";

// Keep URLs out of translation and let React render all text safely.
function MessageText({ text, otherUserName }: { text: string; otherUserName: string }) {
  const parts = text.split(/((?<![\w/:])(?:https?:\/\/|\/home\?post=)[^\s<>"']+)/gi);
  return <>{parts.map((part, index) => {
    if (index % 2 === 0) return <TranslatedText key={index} text={part} preserve={[otherUserName]} />;
    const candidate = part.replace(/[.,!?;:)\]}]+$/, "");
    const suffix = part.slice(candidate.length);
    try {
      const url = new URL(candidate, window.location.origin);
      if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) return part;
      const internalPost = url.origin === window.location.origin && url.pathname === "/home" && url.searchParams.get("post");
      const style = { color: "inherit", textDecoration: "underline", overflowWrap: "anywhere" as const };
      return <span key={index}>{internalPost
        ? <Link to={url.pathname + url.search + url.hash} style={style} onClick={event => event.stopPropagation()}>{candidate}</Link>
        : <a href={url.href} target="_blank" rel="noopener noreferrer" style={style} onClick={event => event.stopPropagation()}>{candidate}</a>
      }{suffix}</span>;
    } catch { return part; }
  })}</>;
}

interface Props {
  message: ChatMessage;
  own: boolean;
  otherUserName: string;
  currentUserId: string;
  onUpdated: (message: ChatMessage) => void;
}
export default function ChatMessageContent({ message, own, currentUserId, onUpdated, otherUserName }: Props) {
  const { ui } = useLanguage();
  const [panel, setPanel] = useState<"menu" | "reaction" | "edit" | "revoke" | null>(null);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const updating = useRef(false);
  const root = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const reactionButton = useRef<HTMLButtonElement>(null);
  const menuButton = useRef<HTMLButtonElement>(null);
  const [menuPosition, setMenuPosition] = useState({ left: 0, top: 0, maxHeight: 200 });
  const togglePanel = (next: "menu" | "reaction") => {
    if (panel === next) { setPanel(null); return; }
    document.dispatchEvent(new Event("travelcommunity:message-menu-open"));
    setPanel(next);
  };
  useEffect(() => {
    const closeOtherMenu = () => setPanel(current => current === "menu" || current === "reaction" ? null : current);
    document.addEventListener("travelcommunity:message-menu-open", closeOtherMenu);
    return () => document.removeEventListener("travelcommunity:message-menu-open", closeOtherMenu);
  }, []);
  useLayoutEffect(() => {
    if ((panel !== "menu" && panel !== "reaction") || message.isRevoked) return;
    const button = panel === "reaction" ? reactionButton.current : menuButton.current;
    const menu = menuRef.current;
    const scrollArea = root.current?.closest(".floating-chat-messages");
    if (!button || !menu || !scrollArea) return;
    const position = () => {
      const anchor = button.getBoundingClientRect();
      const bounds = scrollArea.getBoundingClientRect();
      const topEdge = Math.max(8, bounds.top + 6);
      const bottomEdge = Math.min(window.innerHeight - 8, bounds.bottom - 6);
      if (anchor.bottom < topEdge || anchor.top > bottomEdge) { setPanel(null); return; }
      const width = menu.offsetWidth;
      const available = Math.max(1, bottomEdge - topEdge);
      const height = Math.min(menu.scrollHeight, available);
      const leftEdge = Math.max(8, bounds.left + 6);
      const rightEdge = Math.min(window.innerWidth - 8, bounds.right - 6);
      const left = Math.max(leftEdge, Math.min(anchor.right - width, rightEdge - width));
      const below = anchor.bottom + 6;
      const top = Math.max(topEdge, Math.min(below + height <= bottomEdge ? below : anchor.top - height - 6, bottomEdge - height));
      setMenuPosition({ left, top, maxHeight: available });
    };
    position();
    menu.querySelector<HTMLButtonElement>("button")?.focus({ preventScroll: true });
    const observer = new ResizeObserver(position);
    observer.observe(scrollArea);
    window.addEventListener("resize", position);
    window.addEventListener("scroll", position, true);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", position);
      window.removeEventListener("scroll", position, true);
    };
  }, [panel, message.isRevoked]);
  useEffect(() => {
    if (!panel) return;
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && !root.current?.contains(event.target) && !menuRef.current?.contains(event.target)) setPanel(null);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !busy) {
        setPanel(null);
        (panel === "reaction" ? reactionButton.current : menuButton.current)?.focus({ preventScroll: true });
      }
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [panel, busy]);
  const update = async (action: "edit" | "revoke" | "reaction", emoji?: string) => {
    if (updating.current) return;
    updating.current = true;
    setBusy(true); setError("");
    try {
      const response = await axiosClient.patch<{ message: ChatMessage }>("/messages/messages/" + message._id, {
        action, ...(action === "edit" ? { content: draft.trim() } : {}), ...(emoji ? { emoji } : {}),
      });
      onUpdated(response.data.message);
      setPanel(null);
    } catch {
      setError("Không thể cập nhật tin nhắn.");
    } finally { updating.current = false; setBusy(false); }
  };
  if (message.isRevoked) return <p className="chat-revoked">{ui(own ? "Bạn đã thu hồi một tin nhắn" : "Tin nhắn đã được thu hồi")}</p>;
  const counts = new Map<string, number>();
  message.reactions?.forEach(item => counts.set(item.emoji, (counts.get(item.emoji) ?? 0) + 1));
  return <div className={"chat-message-content" + (panel ? " has-active-panel" : "")} ref={root}>
    <div className={"chat-bubble-anchor" + (counts.size ? " has-reactions" : "")}>
    {panel === "edit" ? <div className="chat-message-editor">
      <textarea autoFocus maxLength={2000} value={draft} disabled={busy}
        aria-label={ui("Sửa tin nhắn")} onChange={event => setDraft(event.target.value)}
        onKeyDown={event => {
          if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
            event.preventDefault(); if (draft.trim()) void update("edit");
          }
        }} />
      <button type="button" disabled={busy || !draft.trim()} onClick={() => void update("edit")}>{ui("Lưu")}</button>
      <button type="button" disabled={busy} onClick={() => setPanel(null)}>{ui("Hủy")}</button>
    </div> : <>
      {message.sharedPost && <SharedPostCard photoId={message.sharedPhoto} postId={message.sharedPost} />}
      {message.messageType === "image" && message.mediaUrl && <a href={message.mediaUrl} target="_blank" rel="noopener noreferrer" aria-label={ui("Xem ảnh")}>
        <img className="chat-message-media" src={message.mediaUrl} alt={ui("Ảnh")} loading="lazy" />
      </a>}
      {message.messageType === "video" && message.mediaUrl && <video className="chat-message-media" src={message.mediaUrl} controls preload="metadata" />}
      {message.messageType === "sticker" && message.stickerId && stickerUrl(message.stickerId) &&
        <img className="chat-message-sticker" src={stickerUrl(message.stickerId)} alt={ui("Nhãn dán")} />}
      {message.content && <p><MessageText text={message.content} otherUserName={otherUserName} /></p>}
    </>}
    {counts.size > 0 && <div className={"chat-reactions" + (counts.size === 1 && message.reactions?.length === 1 ? " is-single" : "")}>
      {[...counts].map(([emoji, count]) => <button type="button" key={emoji} disabled={busy}
        aria-label={emoji + " " + count}
        aria-pressed={message.reactions?.some(item => item.userId === currentUserId && item.emoji === emoji)}
        onClick={() => void update("reaction", emoji)}>{emoji}</button>)}
      {(message.reactions?.length ?? 0) > 1 && <span className="chat-reaction-count">{message.reactions?.length}</span>}
    </div>}
    </div>
    {message.isEdited && <small className="chat-edited">{ui("Đã chỉnh sửa")}</small>}
    <div className="chat-message-tools">
      <button ref={reactionButton} type="button" aria-label={ui("Bày tỏ cảm xúc")} aria-expanded={panel === "reaction"} onClick={() => togglePanel("reaction")}>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M8 14s1 3 4 3 4-3 4-3M8 9h.01M16 9h.01"/></svg>
      </button>
      {own && <button ref={menuButton} type="button" aria-label={ui("Tùy chọn tin nhắn")} aria-haspopup="menu" aria-expanded={panel === "menu"} onClick={() => togglePanel("menu")}>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="19" cy="12" r="1.8"/></svg>
      </button>}
    </div>
    {panel === "menu" && createPortal(
      <div className="chat-message-popover" ref={menuRef} role="menu" aria-label={ui("Tùy chọn tin nhắn")}
        style={menuPosition}
        onKeyDown={event => {
          const items = [...event.currentTarget.querySelectorAll<HTMLButtonElement>("button")];
          const index = items.findIndex(item => item === document.activeElement);
          if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            items[(index + (event.key === "ArrowDown" ? 1 : items.length - 1)) % items.length]?.focus();
          }
          if (event.key === "Tab") setPanel(null);
        }}>
        {!message.sharedPost && (message.messageType ?? "text") === "text" && <button role="menuitem" type="button" onClick={() => { setDraft(message.content); setPanel("edit"); }}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 5 4 4M4 20l4-1L20 7a2.8 2.8 0 0 0-4-4L4 15Z"/></svg>
          {ui("Sửa tin nhắn")}
        </button>}
        <button className="chat-menu-destructive" role="menuitem" type="button" onClick={() => setPanel("revoke")}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m8 4-5 5 5 5M3 9h11a6 6 0 0 1 0 12"/></svg>
          {ui("Thu hồi")}
        </button>
      </div>, document.body)}
    {panel === "revoke" && <div className="chat-inline-panel" role="group" aria-label={ui("Thu hồi tin nhắn?")}>
      <span>{ui("Thu hồi tin nhắn?")}</span>
      <button type="button" disabled={busy} onClick={() => void update("revoke")}>{ui("Thu hồi")}</button>
      <button type="button" disabled={busy} onClick={() => setPanel(null)}>{ui("Hủy")}</button>
    </div>}
    {panel === "reaction" && createPortal(
      <div className="chat-message-popover chat-reaction-popover" ref={menuRef} style={menuPosition}
        role="group" aria-label={ui("Bày tỏ cảm xúc")}>
        {reactions.map(emoji => <button type="button" key={emoji} disabled={busy}
          aria-pressed={message.reactions?.some(item => item.userId === currentUserId && item.emoji === emoji)}
          onClick={() => void update("reaction", emoji)}>{emoji}</button>)}
      </div>, document.body)}
    {error && <small role="alert">{ui(error)}</small>}
  </div>;
}
