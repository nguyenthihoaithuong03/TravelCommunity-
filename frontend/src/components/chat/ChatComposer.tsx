import { useEffect, useRef, useState } from "react";
import { useLanguage } from "../../contexts/LanguageContext";
import { emojis, stickers, stickerUrl } from "./chatMedia";

export type ChatSendBody = FormData | { content: string; stickerId?: string };
interface Props { busy: boolean; onSend: (body: ChatSendBody) => Promise<boolean>; }
export default function ChatComposer({ busy, onSend }: Props) {
  const { ui } = useLanguage();
  const [content, setContent] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState("");
  const [picker, setPicker] = useState<"emoji" | "sticker" | null>(null);
  const [error, setError] = useState("");
  const textarea = useRef<HTMLTextAreaElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const root = useRef<HTMLElement>(null);
  const cursor = useRef({ start: 0, end: 0 });
  useEffect(() => {
    if (!file) { setPreview(""); return; }
    const url = URL.createObjectURL(file); setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);
  useEffect(() => {
    if (!picker) return;
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && !root.current?.contains(event.target)) setPicker(null);
    };
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape") setPicker(null); };
    document.addEventListener("pointerdown", outside); document.addEventListener("keydown", escape);
    return () => { document.removeEventListener("pointerdown", outside); document.removeEventListener("keydown", escape); };
  }, [picker]);
  const send = async (stickerId?: string) => {
    if (busy || (!content.trim() && !file && !stickerId)) return;
    let body: ChatSendBody = { content: stickerId ? "" : content.trim(), ...(stickerId ? { stickerId } : {}) };
    if (file && !stickerId) {
      body = new FormData(); body.append("file", file); body.append("content", content.trim());
    }
    if (await onSend(body)) {
      if (!stickerId) { setContent(""); setFile(null); cursor.current = { start: 0, end: 0 }; }
      setPicker(null);
    }
  };
  const insertEmoji = (emoji: string) => {
    const { start, end } = cursor.current;
    const next = content.slice(0, start) + emoji + content.slice(end);
    if (next.length > 2000) return;
    setContent(next);
    const position = start + emoji.length;
    cursor.current = { start: position, end: position };
    requestAnimationFrame(() => { textarea.current?.focus(); textarea.current?.setSelectionRange(position, position); });
  };
  return <footer className="floating-chat-composer chat-rich-composer" ref={root}>
    {preview && file && <div className="chat-attachment-preview">
      {file.type.startsWith("video/") ? <video src={preview} controls preload="metadata" /> : <img src={preview} alt={ui("Xem ảnh")} />}
      <button type="button" disabled={busy} aria-label={ui("Bỏ tệp")} onClick={() => setFile(null)}>×</button>
    </div>}
    {error && <small role="alert">{ui(error)}</small>}
    {picker && <div className="chat-composer-picker">
      {picker === "emoji" ? emojis.map(emoji => <button type="button" key={emoji} disabled={busy} onClick={() => insertEmoji(emoji)}>{emoji}</button>) :
        stickers.map(id => <button type="button" key={id} disabled={busy} aria-label={ui("Gửi nhãn dán")} onClick={() => void send(id)}><img src={stickerUrl(id)} alt="" /></button>)}
    </div>}
    <div className="chat-composer-toolbar">
      <input ref={input} type="file" hidden accept="image/jpeg,image/png,image/webp,video/mp4,video/webm" disabled={busy} onChange={event => {
        const selected = event.target.files?.[0]; event.target.value = ""; if (!selected) return;
        const allowed = ["image/jpeg", "image/png", "image/webp", "video/mp4", "video/webm"];
        if (!allowed.includes(selected.type) || selected.size > (selected.type.startsWith("image/") ? 5 : 25) * 1024 * 1024) {
          setError("Ảnh tối đa 5 MB; video MP4/WebM tối đa 25 MB."); return;
        }
        setError(""); setFile(selected); setPicker(null);
      }} />
      <button type="button" disabled={busy} title={ui("Gửi ảnh/video")} aria-label={ui("Gửi ảnh/video")} onClick={() => input.current?.click()}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="8" cy="8" r="1"/><path d="m3 17 6-6 4 4 3-3 5 5"/></svg>
      </button>
      <button type="button" disabled={busy} title={ui("Biểu tượng cảm xúc")} aria-label={ui("Biểu tượng cảm xúc")} aria-expanded={picker === "emoji"} onClick={() => setPicker(picker === "emoji" ? null : "emoji")}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M8 14s1 3 4 3 4-3 4-3M8 9h.01M16 9h.01"/></svg>
      </button>
      <button type="button" disabled={busy} title={ui("Nhãn dán")} aria-label={ui("Nhãn dán")} aria-expanded={picker === "sticker"} onClick={() => setPicker(picker === "sticker" ? null : "sticker")}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 3h16v11l-7 7H4ZM13 21v-7h7"/><path d="M8 8h1m5 0h1M8 11h7"/></svg>
      </button>
    </div>
    <div className="chat-composer-entry">
      <textarea ref={textarea} rows={1} maxLength={2000} value={content} disabled={busy} placeholder={ui("Nhập tin nhắn...")}
        onChange={event => setContent(event.target.value)}
        onSelect={event => { cursor.current = { start: event.currentTarget.selectionStart, end: event.currentTarget.selectionEnd }; }}
        onKeyDown={event => {
          if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); void send(); }
        }} />
      <button type="button" aria-label={ui("Gửi tin nhắn")} disabled={busy || (!content.trim() && !file)} onClick={() => void send()}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m3 3 18 9-18 9 4-9Zm4 9h14"/></svg>
      </button>
    </div>
  </footer>;
}
