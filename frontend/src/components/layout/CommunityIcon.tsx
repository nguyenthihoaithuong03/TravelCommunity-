import "../../styles/heartReaction.css";
export type CommunityIconName =
  | "trash" | "sparkles" | "wallet" | "message" | "settings" | "logout" | "pencil" | "ellipsis" | "user-minus" | "home" | "compass" | "map" | "users" | "ticket"
  | "clock" | "check-circle" | "calendar" | "heart" | "bell" | "user" | "search" | "image" | "pin" | "menu";

const communityIconPaths: Record<CommunityIconName, string> = {
  trash: "M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7",
  sparkles: "m12 2 3 7 7 3-7 3-3 7-3-7-7-3 7-3Zm7 0v4m-2-2h4",
  wallet: "M20 7H5a2 2 0 0 1 0-4h13v4M3 5v14a2 2 0 0 0 2 2h15V7m0 5h-5v5h5m-3-2.5h.01",
  message: "M21 11.5a8.5 8.5 0 0 1-8.5 8.5H3l2-5a8.5 8.5 0 1 1 16-3.5Z",
  settings: "M9 3h6l1 3 3 1 2 5-2 5-3 1-1 3H9l-1-3-3-1-2-5 2-5 3-1Zm6 9a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z",
  logout: "M9 3H3v18h6m5-14 5 5-5 5m-7-5h12",
  pencil: "m16 3 5 5-13 13H3v-5Zm-2 2 5 5",
  ellipsis: "M5 12h.01M12 12h.01M19 12h.01",
  "user-minus": "M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M13 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0Zm3 4h6",
  clock: "M12 8v4l3 2m6-2a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z",
  "check-circle": "m8 12 3 3 5-6m5 3a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z",
  calendar: "M8 2v4m8-4v4M3 10h18M5 4h14a2 2 0 0 1 2 2v14H3V6a2 2 0 0 1 2-2Zm2 10h2m3 0h2m3 0h1M7 17h2m3 0h2",
  heart: "M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78L12 21.23l8.84-8.84a5.5 5.5 0 0 0 0-7.78Z",
  home: "m3 10 9-7 9 7v10a1 1 0 0 1-1 1h-5v-8H9v8H4a1 1 0 0 1-1-1Z",
  compass: "M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Zm-5-4-2.5 5.5L8 16l2.5-5.5Z",
  map: "m3 5 6-2 6 2 6-2v16l-6 2-6-2-6 2Zm6-2v16m6-14v16",
  users: "M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2m20 0v-2a4 4 0 0 0-3-3.87M13 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0Zm4-3.87a4 4 0 0 1 0 7.75",
  ticket: "M3 5h18v5a2 2 0 0 0 0 4v5H3v-5a2 2 0 0 0 0-4Zm12 0v3m0 3v2m0 3v3",
  bell: "M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9m-8 12a2 2 0 0 0 4 0",
  user: "M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM8 10a4 4 0 1 0 8 0 4 4 0 0 0-8 0Zm-3 8a8 8 0 0 1 14 0",
  search: "M20 20l-5-5m2-6a7 7 0 1 1-14 0 7 7 0 0 1 14 0Z",
  image: "M3 3h18v18H3Zm0 14 6-6 4 4 3-3 5 5M8 7h.01",
  pin: "M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 1 1 16 0Zm-5 0a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z",
  menu: "M4 6h16M4 12h16M4 18h16",
};

export default function CommunityIcon({ name, active = false }: { name: CommunityIconName; active?: boolean }) {
  return (
    <svg className={`community-icon${name === "heart" ? ` tc-heart${active ? " is-loved" : ""}` : ""}`} style={name === "heart" ? {width:20,height:20,strokeWidth:1.8,stroke:active?"#E65070":"#748079",fill:active?"#E65070":"none"}:undefined} viewBox="0 0 24 24" fill="none"
      stroke="currentColor" strokeWidth="1.7" strokeLinecap="round"
      strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d={communityIconPaths[name]} />
    </svg>
  );
}

