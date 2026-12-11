import { useLanguage, type TranslationKey } from "../../contexts/LanguageContext";
import TranslatedText from "../TranslatedText";
import type { NotificationData } from "./NotificationContext";

const friendshipMessages: Partial<Record<NotificationData["type"], TranslationKey>> = {
  friend_request: "notificationFriendRequest",
  friend_accepted: "notificationFriendAccepted",
  friend_rejected: "notificationFriendRejected",
  follow: "notificationFollow",
};

export default function NotificationMessage({ notification, emphasizeSender = false }: { notification: NotificationData; emphasizeSender?: boolean }) {
  const { t } = useLanguage();
  const key = friendshipMessages[notification.type];
  // Names are rendered verbatim; action text comes from the recorded type, not AI.
  const name = notification.sender?.fullName || t("notificationUnknownSender");
  if (emphasizeSender && key) {
    const parts = t(key, { name: "__ACTOR__" }).split("__ACTOR__");
    return <>{parts[0]}<strong>{name}</strong>{parts[1]}</>;
  }
  if (emphasizeSender && notification.sender?.fullName && notification.message.startsWith(name)) {
    return <><strong>{name}</strong>{" "}<TranslatedText text={notification.message.slice(name.length).trimStart()} /></>;
  }
  if (key) return <>{t(key, { name: notification.sender?.fullName || t("notificationUnknownSender") })}</>;
  return <TranslatedText text={notification.message} preserve={[notification.sender?.fullName || ""]} />;
}
