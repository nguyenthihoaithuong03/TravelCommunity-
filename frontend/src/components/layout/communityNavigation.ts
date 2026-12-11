import type { CommunityIconName } from "./CommunityIcon";

export interface CommunityNavigationProps {
  currentUserId?: string;
  pendingInvitationCount?: number;
  unreadNotificationCount?: number;
}
export interface CommunityNavigationItem {
  label: string; to: string; icon: CommunityIconName; count?: number;
}
export function getCommunityNavigation({
  currentUserId, pendingInvitationCount, unreadNotificationCount,
}: CommunityNavigationProps): CommunityNavigationItem[] {
  return [
    { label: "Trang chủ", to: "/home", icon: "home" },
    { label: "Khám phá", to: "/explore", icon: "compass" },
    { label: "Chuyến đi", to: "/trips", icon: "map" },
    { label: "Tìm bạn", to: "/companions", icon: "users" },
    { label: "Lời mời", to: "/trip-invitations", icon: "ticket", count: pendingInvitationCount },
    { label: "Thông báo", to: "/notifications", icon: "bell", count: unreadNotificationCount },
    { label: "Cá nhân", to: currentUserId ? "/users/" + currentUserId : "/profile", icon: "user" },
  ];
}
