import { useLanguage, type TranslationKey } from "../../contexts/LanguageContext";
import { Link, useLocation } from "react-router-dom";
import CommunityIcon from "./CommunityIcon";
import { getCommunityNavigation, type CommunityNavigationProps } from "./communityNavigation";

export default function CommunitySidebar(props: CommunityNavigationProps) {
  const { t } = useLanguage();
  const labels: Record<string, TranslationKey> = {
    home: "home", compass: "explore", map: "trips", users: "companions",
    ticket: "invitations", bell: "notifications", user: "profile",
  };
  const { pathname } = useLocation();
  return (
    <aside className="community-left-sidebar" aria-label={t("mainMenu")}>
      <nav className="community-side-navigation">
        {getCommunityNavigation(props).map((item) => {
          const active = item.icon === "user"
            ? pathname === "/profile" || pathname.startsWith("/users/")
            : pathname === item.to || pathname.startsWith(item.to + "/");
          return (
            <Link key={item.to} to={item.to}
              className={"community-nav-item" + (active ? " active" : "")}
              aria-current={active ? "page" : undefined}>
              <CommunityIcon name={item.icon} />
              <span>{labels[item.icon] ? t(labels[item.icon]) : item.label}</span>
              {!!item.count && (
                <span className="community-nav-count">{item.count > 99 ? "99+" : item.count}</span>
              )}
            </Link>
          );
        })}
      </nav>
    </aside>
  );
}
