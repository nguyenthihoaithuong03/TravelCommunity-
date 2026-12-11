import { useLanguage as useSiteLanguage } from "../../contexts/LanguageContext";
import type { ReactNode } from "react";
import CommunityHeader, { type CommunityHeaderProps } from "./CommunityHeader";
import "../../styles/communityLayout.css";

interface CommunityLayoutProps {
  header: CommunityHeaderProps;
  currentUserId?: string;
  children: ReactNode;
  rightSidebar?: ReactNode;
  beforeContent?: ReactNode;
}
export default function CommunityLayout({
  header, children, rightSidebar, beforeContent,
}: CommunityLayoutProps) {
  const { ui } = useSiteLanguage();
  return (
    <div className="community-layout">
      <CommunityHeader {...header} />
      {beforeContent}
      <main className={"community-content" + (rightSidebar ? " community-content-with-right" : "")}>
        {children}
        {rightSidebar && (
          <aside className="community-right-sidebar" aria-label={ui("Gợi ý du lịch")}>
            {rightSidebar}
          </aside>
        )}
      </main>
    </div>
  );
}
