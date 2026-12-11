// Internal UI event only; FloatingChat owns conversation requests and state.
export const PROFILE_CHAT_EVENT = "travelcommunity:open-profile-chat";

export function requestProfileChat(userId: string) {
  window.dispatchEvent(new CustomEvent(PROFILE_CHAT_EVENT, { detail: userId }));
}
