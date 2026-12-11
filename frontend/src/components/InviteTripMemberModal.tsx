import TranslatedText from "./TranslatedText";
import { useLanguage as useSiteLanguage } from "../contexts/LanguageContext";
import {
  useEffect,
  useState,
  useRef,
} from "react";

import axiosClient from "../api/axiosClient";

interface SearchUserData {
  _id: string;
  fullName: string;
  email: string;
  avatarUrl?: string;
  hometown?: string;
  invitationId?: string;
  isMember?: boolean;
}

interface SearchUsersResponse {
  success: boolean;
  users: SearchUserData[];
}

interface InviteTripMemberModalProps {
  tripId: string;
  existingMemberIds: string[];
  initialKeyword?: string;
  onClose: () => void;
}

function InviteTripMemberModal({
  tripId,
  existingMemberIds,
  initialKeyword = "",
  onClose,
}: InviteTripMemberModalProps) {
  const { ui, language } = useSiteLanguage();
  const sending = useRef(new Set<string>());
  const [busyIds, setBusyIds] = useState<Set<string>>(new Set());
  const mutationVersion = useRef(0);
  const localChanges = useRef(new Map<string, { version: number; invitationId?: string }>());
  const memberIdsRef = useRef(existingMemberIds);
  memberIdsRef.current = existingMemberIds;
  const memberKey = [...existingMemberIds].sort().join(",");
  useEffect(() => {
    const members = new Set(memberKey.split(","));
    setUsers(current => current.map(user => members.has(user._id) ? { ...user, isMember: true } : user));
  }, [memberKey]);
  const searchVersion = useRef(0);
  const [keyword, setKeyword] = useState(initialKeyword);
  const [users, setUsers] = useState<
    SearchUserData[]
  >([]);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [openDrafts, setOpenDrafts] = useState<Record<string, boolean>>({});
  const [isSearching, setIsSearching] =
    useState(false);
  const [message, setMessage] = useState("");
  const [errorMessage, setErrorMessage] =
    useState("");

  useEffect(() => {
    const handleEscape = (
      event: KeyboardEvent
    ) => {
      if (event.key === "Escape") {
        onClose();
      }
    };

    document.addEventListener(
      "keydown",
      handleEscape
    );

    document.body.style.overflow = "hidden";

    return () => {
      document.removeEventListener(
        "keydown",
        handleEscape
      );

      document.body.style.overflow = "";
    };
  }, [onClose]);

  const getFirstLetter = (
    fullName: string
  ) => {
    return (
      fullName
        .trim()
        .charAt(0)
        .toUpperCase() || "U"
    );
  };

  useEffect(() => {
    const version = ++searchVersion.current;
    const mutation = mutationVersion.current;
    const controller = new AbortController();
    const text = keyword.trim();
    setUsers([]); setErrorMessage(""); setMessage("");
    setIsSearching(Boolean(text));
    if (!text) return;
    const timer = window.setTimeout(async () => {
      try {
        const [result, sent] = await Promise.all([
          axiosClient.get<SearchUsersResponse>("/users/search", { params: { keyword: text, tripId, includeMembers: true }, signal: controller.signal }),
          axiosClient.get<{ invitations: { _id: string; recipient: { _id: string } | null; status: string }[] }>(`/trip-invitations/trips/${tripId}/sent`, { signal: controller.signal }),
        ]);
        if (controller.signal.aborted || version !== searchVersion.current) return;
        const pending = new Map(sent.data.invitations.filter(item => item.status === "pending").map(item => [item.recipient?._id, item._id]));
        setUsers(result.data.users.slice(0, 10).map(user => ({ ...user, invitationId: (localChanges.current.get(user._id)?.version ?? 0) > mutation ? localChanges.current.get(user._id)?.invitationId : pending.get(user._id), isMember: user.isMember || memberIdsRef.current.includes(user._id) })));

      } catch {
        if (!controller.signal.aborted && version === searchVersion.current) setErrorMessage(language === "vi" ? "Kh\u00f4ng th\u1ec3 t\u00ecm ki\u1ebfm. Vui l\u00f2ng th\u1eed l\u1ea1i." : "Unable to search. Please try again.");
      } finally {
        if (!controller.signal.aborted && version === searchVersion.current) setIsSearching(false);
      }
    }, 300);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [keyword, tripId, language]);

  const handleInvitation = async (user: SearchUserData) => {
    if (user.isMember || memberIdsRef.current.includes(user._id) || sending.current.has(user._id)) return;
    sending.current.add(user._id); setBusyIds(new Set(sending.current));
    setErrorMessage(""); setMessage("");
    try {
      let invitationId: string | undefined;
      if (user.invitationId) {
        await axiosClient.delete(`/trip-invitations/${user.invitationId}`);
      } else {
        const { data } = await axiosClient.post<{ invitation: { _id: string } }>(`/trip-invitations/trips/${tripId}`, {
          recipientId: user._id, message: (drafts[user._id] ?? "").trim(),
        });
        invitationId = data.invitation._id;
      }
      if (!user.invitationId) {
        setOpenDrafts(current => ({ ...current, [user._id]: false }));
        setDrafts(current => ({ ...current, [user._id]: "" }));
      }
      mutationVersion.current++;
      localChanges.current.set(user._id, { version: mutationVersion.current, invitationId });
      setUsers(current => current.map(item => item._id === user._id ? { ...item, invitationId } : item));
    } catch (error: unknown) {
      const detail = (error as { response?: { data?: { message?: string } } }).response?.data?.message;
      setErrorMessage(detail || (language === "vi" ? "Kh\u00f4ng th\u1ec3 c\u1eadp nh\u1eadt l\u1eddi m\u1eddi. Vui l\u00f2ng th\u1eed l\u1ea1i." : "Unable to update invitation. Please try again."));
    } finally {
      sending.current.delete(user._id); setBusyIds(new Set(sending.current));

    }
  };

  return (
    <div
      className="invite-member-overlay"
      onMouseDown={onClose}
    >
      <section
        className="invite-member-modal invite-members-dialog"
        onMouseDown={(event) =>
          event.stopPropagation()
        }
      >
        <header className="invite-member-header">
          <div>
            <h2>{ui("Mời thành viên")}</h2>
            <p>{ui("Tìm kiếm tài khoản bằng tên hoặc email.")}            </p>
          </div>

          <button
            type="button"
            aria-label={ui("Đóng")}
            onClick={onClose}
          >{ui("×")}          </button>
        </header>

        <form
          className="invite-search-form"
          onSubmit={event => event.preventDefault()}
        >
          <input
            value={keyword}
            onChange={(event) => {
              searchVersion.current++;
              setUsers([]); setIsSearching(Boolean(event.target.value.trim()));
              setKeyword(event.target.value);
            }}
            placeholder={ui("Nhập tên hoặc email...")}
          />


        </form>

        {errorMessage && (
          <div className="invite-message error">
            {<TranslatedText ui text={errorMessage} />}
          </div>
        )}

        {message && (
          <div className="invite-message success">
            {<TranslatedText ui text={message} />}
          </div>
        )}

        <p role="status">{isSearching ? (language === "vi" ? "\u0110ang t\u00ecm..." : "Searching...")
          : keyword.trim() && !errorMessage && users.length === 0 ? (language === "vi" ? "Kh\u00f4ng t\u00ecm th\u1ea5y ng\u01b0\u1eddi d\u00f9ng" : "No users found") : ""}</p>
        <div className="invite-user-list">
          {users.map((user) => (
            <div className="invite-user-item" key={user._id}>
              <div className="invite-user-avatar">
                {user.avatarUrl ? (
                  <img
                    src={user.avatarUrl}
                    alt={user.fullName}
                  />
                ) : (
                  getFirstLetter(user.fullName)
                )}
              </div>

              <div className="invite-user-info">
                <strong>{user.fullName}</strong>
                <span>{user.email}</span>

                {user.hometown && (
                  <small>
                    📍 {<TranslatedText text={user.hometown} />}
                  </small>
                )}
              </div>

              <button type="button" className="send-invitation-button" disabled={user.isMember || busyIds.has(user._id)}
                data-invited={Boolean(user.invitationId)}
                onClick={() => user.invitationId ? void handleInvitation(user) : setOpenDrafts(current => ({ ...current, [user._id]: true }))}>
                {busyIds.has(user._id) ? (language === "vi" ? "\u0110ang x\u1eed l\u00fd..." : "Processing...")
                  : user.isMember ? (language === "vi" ? "\u0110\u00e3 tham gia" : "Joined")
                  : user.invitationId ? (language === "vi" ? "H\u1ee7y l\u1eddi m\u1eddi" : "Cancel invitation")
                  : (language === "vi" ? "G\u1eedi l\u1eddi m\u1eddi" : "Send invitation")}
              </button>
              {openDrafts[user._id] && !user.invitationId && !user.isMember && (
                <div className="invitation-message-field">
                  <label htmlFor={`invitation-message-${user._id}`}>{language === "vi" ? "L\u1eddi nh\u1eafn" : "Message"} - {user.fullName}</label>
                  <textarea id={`invitation-message-${user._id}`} rows={3} maxLength={300}
                    disabled={busyIds.has(user._id)} value={drafts[user._id] ?? ""}
                    
                    onChange={event => setDrafts(current => ({ ...current, [user._id]: event.target.value }))}
                    placeholder={language === "vi" ? "L\u1eddi nh\u1eafn (kh\u00f4ng b\u1eaft bu\u1ed9c)" : "Optional invitation message"} />
                  <small>{(drafts[user._id] ?? "").length}/300</small>
                  <div className="invite-member-actions">
                    <button type="button" disabled={busyIds.has(user._id)} onClick={() => setOpenDrafts(current => ({ ...current, [user._id]: false }))}>{language === "vi" ? "H\u1ee7y" : "Cancel"}</button>
                    <button type="button" className="send-invitation-button" disabled={busyIds.has(user._id)} onClick={() => void handleInvitation(user)}>
                      {busyIds.has(user._id) ? (language === "vi" ? "\u0110ang g\u1eedi..." : "Sending...") : (language === "vi" ? "X\u00e1c nh\u1eadn g\u1eedi" : "Confirm send")}
                    </button>
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>

      </section>
    </div>
  );
}

export default InviteTripMemberModal;