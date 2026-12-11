import { useLanguage } from "../../contexts/LanguageContext";
import NotificationDropdown from "../notifications/NotificationDropdown";
import { useChatLauncherSlot } from "./ChatLauncherSlotContext";
import {
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  Link,
  useLocation,
  useNavigate,
} from "react-router-dom";
import socketClient from "../../socketClient";
import CommunityIcon from "./CommunityIcon";

export interface CommunityHeaderProps {
  fullName?: string;
  avatar: ReactNode;
  pendingInvitationCount: number;
  unreadNotificationCount: number;
  isSideMenuOpen: boolean;
  onOpenMenu: () => void;
}

export default function CommunityHeader({
  fullName,
  avatar,
  pendingInvitationCount,
}: CommunityHeaderProps) {
  const { language, setLanguage, t } = useLanguage();

  const { registerSlot, setActivePanel } = useChatLauncherSlot();

  const navigate = useNavigate();
  const location = useLocation();

  const [languageOpen, setLanguageOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);

  const languageRef = useRef<HTMLDivElement>(null);
  const languageButton = useRef<HTMLButtonElement>(null);

  const accountRef = useRef<HTMLDivElement>(null);
  const avatarRef = useRef<HTMLButtonElement>(null);

  const logoutDialog = useRef<HTMLDialogElement>(null);

  /*
   * Lấy ID của người dùng đang đăng nhập
   * từ localStorage.
   */
  let currentUserId: string | null = null;

  try {
    const account: unknown = JSON.parse(
      localStorage.getItem("user") || "null"
    );

    if (account && typeof account === "object") {
      let id: unknown;

      if ("_id" in account) {
        id = account._id;
      } else if ("id" in account) {
        id = account.id;
      }

      if (
        typeof id === "string" &&
        /^[a-fA-F0-9]{24}$/.test(id)
      ) {
        currentUserId = id;
      }
    }
  } catch {
    currentUserId = null;
  }

  /*
   * Khi chuyển trang thì đóng dropdown.
   */
  useEffect(() => {
    setAccountOpen(false);
    setLanguageOpen(false);
  }, [location.key]);

  /*
   * Đóng dropdown khi click ra ngoài
   * hoặc nhấn phím Escape.
   */
  useEffect(() => {
    if (!accountOpen && !languageOpen) {
      return;
    }

    const handleOutside = (event: PointerEvent) => {
      if (!(event.target instanceof Node)) {
        return;
      }

      if (
        languageRef.current &&
        !languageRef.current.contains(event.target)
      ) {
        setLanguageOpen(false);
      }

      if (
        accountRef.current &&
        !accountRef.current.contains(event.target)
      ) {
        setAccountOpen(false);
      }
    };

    const handleEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") {
        return;
      }

      if (languageOpen) {
        setLanguageOpen(false);
        languageButton.current?.focus();
      }

      if (accountOpen) {
        setAccountOpen(false);
        avatarRef.current?.focus();
      }
    };

    document.addEventListener(
      "pointerdown",
      handleOutside
    );

    document.addEventListener(
      "keydown",
      handleEscape
    );

    return () => {
      document.removeEventListener(
        "pointerdown",
        handleOutside
      );

      document.removeEventListener(
        "keydown",
        handleEscape
      );
    };
  }, [accountOpen, languageOpen]);

  /*
   * Mở trang cá nhân.
   */
  const handleOpenProfile = () => {
    setAccountOpen(false);

    if (currentUserId) {
      navigate(`/users/${currentUserId}`);
    } else {
      navigate("/profile");
    }
  };

  /*
   * Xác nhận đăng xuất.
   */
  const confirmLogout = () => {
    logoutDialog.current?.close();

    socketClient.disconnect();

    localStorage.removeItem("token");
    localStorage.removeItem("user");

    navigate("/login");
  };

  return (
    <header className="community-header">
      <div className="community-header-inner">

        {/* Logo + menu mobile */}
        <div className="community-header-brand-group">
          <Link
            className="community-brand"
            to="/home"
          >
            <span
              className="community-brand-mark"
              aria-hidden="true"
            >
              <svg viewBox="0 0 64 36" fill="none" stroke="currentColor" strokeWidth="3" aria-hidden="true"><path d="M2 32 18 10l9 12L36 3l26 29H2Z"/><path d="m20 32 15-12 8 5 7-7M9 32l13-9"/></svg>
            </span>

            <span>
              TravelCommunity
            </span>
          </Link>
        </div>

        {/* Thanh tìm kiếm */}
        <nav className="community-top-navigation" aria-label={t("mainMenu")}>
          {([
            ["/home", "home", t("home")], ["/explore", "compass", t("explore")],
            ["/trips", "calendar", t("trips")], ["/companions", "users", t("companions")],
            ["/trips?ai=1", "sparkles", language === "vi" ? "L\u1ecbch tr\u00ecnh AI" : "AI itinerary"],
          ] as const).map(([to, icon, label]) => <Link key={to} to={to}
            className={"community-top-link" + ((to.includes('?') ? location.search.includes('ai=1') : location.pathname === to && !location.search.includes('ai=1')) ? " active" : "")}
            aria-current={(to.includes('?') ? location.search.includes('ai=1') : location.pathname === to && !location.search.includes('ai=1')) ? "page" : undefined}>
            <CommunityIcon name={icon}/><span>{label}</span></Link>)}
        </nav>
        <div className="community-header-actions">

          {location.pathname !== '/home' && location.pathname !== '/explore' && <Link className="community-header-action" to="/explore" aria-label={t("search")} title={t("search")}><CommunityIcon name="search"/></Link>}
          {/* Chat */}
          <div
            className="community-chat-slot"
            ref={registerSlot}
          />

          {/* Lời mời chuyến đi */}
          <Link
            className="community-header-action"
            to="/trip-invitations"
            onClick={() => setActivePanel(null)}
            aria-label={`${t("invitations")}: ${pendingInvitationCount} ${t("pending")}`}
            title={t("invitations")}
          >
            <CommunityIcon name="ticket" />

            {pendingInvitationCount > 0 && (
              <span className="community-count-badge">
                {pendingInvitationCount > 99
                  ? "99+"
                  : pendingInvitationCount}
              </span>
            )}
          </Link>

          {/* Thông báo */}
          <NotificationDropdown />

          {/* Chọn ngôn ngữ */}
          <div
            className="community-account-menu"
            ref={languageRef}
          >
            <button
              ref={languageButton}
              type="button"
              className="community-header-action community-language-button"
              aria-label={t("language")}
              title={t("language")}
              aria-expanded={languageOpen}
              onClick={() => {
                setAccountOpen(false);

                setLanguageOpen(
                  (open) => !open
                );
              }}
            >
              {language.toUpperCase()}
            </button>

            {languageOpen && (
              <div className="community-account-dropdown">

                <button
                  type="button"
                  lang="vi"
                  aria-pressed={language === "vi"}
                  onClick={() => {
                    setLanguage("vi");
                    setLanguageOpen(false);
                    languageButton.current?.focus();
                  }}
                >
                  Tiếng Việt
                </button>

                <button
                  type="button"
                  lang="en"
                  aria-pressed={language === "en"}
                  onClick={() => {
                    setLanguage("en");
                    setLanguageOpen(false);
                    languageButton.current?.focus();
                  }}
                >
                  English
                </button>

              </div>
            )}
          </div>

          {/* Avatar + menu tài khoản */}
          <div
            className="community-account-menu"
            ref={accountRef}
          >
            <button
              ref={avatarRef}
              className="community-account-button"
              type="button"
              aria-label={t("accountMenu")}
              aria-expanded={accountOpen}
              title={fullName || t("account")}
              onClick={() => {
                setLanguageOpen(false);

                setAccountOpen(
                  (open) => !open
                );
              }}
            >
              <span className="community-avatar">
                {avatar}
              </span>
            </button>

            {accountOpen && (
              <div className="community-account-dropdown">

                {/* Trang cá nhân */}
                <button
                  type="button"
                  onClick={handleOpenProfile}
                >
                  {t("profile")}
                </button>

                {/* Đăng xuất */}
                <button
                  type="button"
                  onClick={() => {
                    setAccountOpen(false);
                    logoutDialog.current?.showModal();
                  }}
                >
                  {t("logout")}
                </button>

              </div>
            )}
          </div>

          {/* Popup xác nhận đăng xuất */}
          <dialog
            ref={logoutDialog}
            className="community-logout-dialog"
            aria-labelledby="community-logout-title"
            onClose={() => {
              avatarRef.current?.focus();
            }}
          >
            <p id="community-logout-title">
              {t("confirmLogout")}
            </p>

            <div className="community-logout-actions">

              <button
                type="button"
                autoFocus
                onClick={() => {
                  logoutDialog.current?.close();
                }}
              >
                {t("cancel")}
              </button>

              <button
                type="button"
                onClick={confirmLogout}
              >
                {t("logout")}
              </button>

            </div>
          </dialog>

        </div>
      </div>
    </header>
  );
}