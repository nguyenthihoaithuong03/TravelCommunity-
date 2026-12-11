import { useEffect, useRef, useState } from "react";
import { useLanguage } from "../contexts/LanguageContext";
import axiosClient from "../api/axiosClient";
import type { Conversation, ChatUser } from "./chat/chatTypes";
import "../styles/postShare.css";
interface Props { photoId?:string; postId: string; onShared: (count: number) => void; onClose: () => void }
export default function PostShareMenu({ postId, photoId, onShared, onClose }: Props) {
  const { language, t } = useLanguage();
  const vi = language === "vi";
  const dialog = useRef<HTMLDialogElement>(null);
  const pending = useRef(false);
  const keys = useRef(new Map<string, string>());
  const [busy, setBusy] = useState(false);
  const [choosing, setChoosing] = useState(false);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [selected, setSelected] = useState<ChatUser | null>(null);
  const [search, setSearch] = useState("");
  const [results, setResults] = useState<ChatUser[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState(false);
  const [sent, setSent] = useState(false);
  const conversationIds = useRef(new Map<string, string>());
  useEffect(() => {
    if (!choosing || !search.trim()) { setSearching(false); setSearchError(false); return; }
    let cancelled = false;
    const controller = new AbortController();
    setSearching(true); setSearchError(false); setResults([]);
    const timer = window.setTimeout(() => {
      axiosClient.get<{ users: ChatUser[] }>("/messages/users", { params: { search: search.trim() }, signal: controller.signal })
        .then(({ data }) => { if (!cancelled) setResults(data.users); })
        .catch(() => { if (!cancelled) setSearchError(true); })
        .finally(() => { if (!cancelled) setSearching(false); });
    }, 300);
    return () => { cancelled = true; controller.abort(); window.clearTimeout(timer); };
  }, [choosing, search]);
  const [message, setMessage] = useState("");
  useEffect(() => { const el = dialog.current; el?.showModal(); return () => el?.close(); }, []);
  const load = async () => {
    if (pending.current) return;
    pending.current = true; setBusy(true); setChoosing(true); setMessage("");
    try { const { data } = await axiosClient.get<{ conversations: Conversation[] }>("/messages/conversations");
      setConversations(data.conversations.filter(c => c.status !== "rejected" && c.otherUser));
    } catch { setMessage(t("sharePostError")); }
    finally { pending.current = false; setBusy(false); }
  };
  const copy = async () => {
    try { await navigator.clipboard.writeText(`${window.location.origin}/home?post=${encodeURIComponent(postId)}${photoId?`&photo=${encodeURIComponent(photoId)}`:""}`); setMessage(t("linkCopied")); }
    catch { setMessage(t("sharePostError")); }
  };
  const send = async () => {
    if (!selected || sent || pending.current) return;
    pending.current = true; setBusy(true); setMessage("");
    const key = keys.current.get(selected._id) || crypto.randomUUID(); keys.current.set(selected._id, key);
    try {
      let conversationId = conversationIds.current.get(selected._id) || conversations.find(c => c.otherUser._id === selected._id)?._id;
      if (!conversationId) {
        const response = await axiosClient.post<{ conversation: { _id: string } }>(`/messages/conversations/user/${selected._id}`);
        conversationId = response.data.conversation._id;
        conversationIds.current.set(selected._id, conversationId);
      }
      const { data } = await axiosClient.post<{ sharesCount: number }>(`/messages/conversations/${conversationId}/messages`, { sharedPost: postId, sharedPhoto: photoId, shareRequestId: key });
      onShared(data.sharesCount); setSent(true);
    } catch { setMessage(t("sharePostError")); }
    finally { pending.current = false; setBusy(false); }
  };
  return <dialog ref={dialog} className="post-share" aria-labelledby="post-share-title" onCancel={e => { e.preventDefault(); if (!pending.current) onClose(); }}>
    <header><h3 id="post-share-title">{t("share")}</h3><button className="post-share-close" disabled={busy} onClick={onClose} aria-label={"\u0110\u00f3ng"} style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", padding: 0 }}><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" style={{ width: 20, height: 20 }} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M6 6l12 12M18 6 6 18" /></svg></button></header>
    {!choosing ? <div className="post-share-options">
      <button onClick={() => void load()}><svg viewBox="0 0 24 24"><path d="M21 11a9 9 0 0 1-9 9H3l2-5a9 9 0 1 1 16-4Z"/></svg>{vi ? "G\u1eedi qua tin nh\u1eafn" : "Send in message"}</button>
      <button onClick={() => void copy()}><svg viewBox="0 0 24 24"><path d="m10 13 4-4m-6 7-2 2a4 4 0 0 1-6-6l5-5a4 4 0 0 1 6 0m2 1 2-2a4 4 0 0 1 6 6l-5 5a4 4 0 0 1-6 0"/></svg>{vi ? "Sao ch\u00e9p li\u00ean k\u1ebft" : "Copy link"}</button>
    </div> : <>
      <label className="post-share-search">
        <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10" cy="10" r="6"/><path d="m15 15 5 5"/></svg>
        <input disabled={busy || sent} value={search} onChange={e => { setSearch(e.target.value); setSelected(null); }}
          placeholder={vi ? "T\u00ecm ki\u1ebfm t\u00ean ng\u01b0\u1eddi nh\u1eadn..." : "Search recipient name..."}
          aria-label={vi ? "T\u00ecm ng\u01b0\u1eddi nh\u1eadn" : "Search recipients"}/>
      </label>
      <div className="post-share-contacts">
        {searching || busy ? <p role="status">{vi ? "\u0110ang t\u1ea3i..." : "Loading..."}</p> : searchError ? <p role="alert">{t("sharePostError")}</p> :
          (search.trim() ? results : conversations.map(c => c.otherUser)).map(person => <button key={person._id} disabled={sent} aria-pressed={selected?._id === person._id} onClick={() => setSelected(person)}>
            {person.avatarUrl ? <img src={person.avatarUrl} alt=""/> : <span className="post-share-avatar">{person.fullName.charAt(0)}</span>}<span>{person.fullName}</span>
          </button>)}
        {!busy && !searching && !searchError && !(search.trim() ? results.length : conversations.length) && <p>{vi ? "Kh\u00f4ng c\u00f3 ng\u01b0\u1eddi nh\u1eadn." : "No recipients found."}</p>}
      </div>
      {sent ? <p role="status">{vi ? "\u0110\u00e3 g\u1eedi b\u00e0i vi\u1ebft th\u00e0nh c\u00f4ng." : "Post sent successfully."}</p> :
        <button className="post-share-send" disabled={busy || !selected} onClick={() => void send()}>{busy ? "..." : vi ? "G\u1eedi" : "Send"}</button>}
    </>}
    {message && <p role="status">{message}</p>}
  </dialog>;
}
