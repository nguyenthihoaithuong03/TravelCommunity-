import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import axiosClient from "../api/axiosClient";
import { useLanguage } from "../contexts/LanguageContext";
import InviteTripMemberModal from "./InviteTripMemberModal";

interface Suggestion {
  _id: string;
  fullName: string;
  avatarUrl?: string;
  compatibilityScore: number;
  informationCompleteness: number;
  sharedInterests: string[];
  travelStyle: string | null;
  matchingReasons: string[];
  reasonCodes: string[];
  commonInterests: number;
  destinationMatch: boolean;
}
interface Props {
  tripId: string;
  memberIds: string[];
  canInvite: boolean;
  revision: number;
}
export default function TripCompanionSuggestions({ tripId, memberIds, canInvite, revision }: Props) {
  const { language } = useLanguage();
  const label = (vi: string, en: string) => language === "vi" ? vi : en;


  const [retry, setRetry] = useState(0);
  const [recipient, setRecipient] = useState<Suggestion | null>(null);
  const requestKey = `${tripId}:${revision}:${retry}`;
  const [result, setResult] = useState<{ key: string; users: Suggestion[]; error: boolean }>({ key: "", users: [], error: false });
  const loading = result.key !== requestKey;
  const error = !loading && result.error;
  const users = result.users.filter(user => !memberIds.includes(user._id));
  useEffect(() => {
    const controller = new AbortController();

    axiosClient.get<{ users: Suggestion[] }>(`/trips/${tripId}/companion-suggestions`, { signal: controller.signal })
      .then(({ data }) => { if (!controller.signal.aborted) setResult({ key: requestKey, users: data.users, error: false }); })
      .catch(() => { if (!controller.signal.aborted) setResult({ key: requestKey, users: [], error: true }); });
    return () => controller.abort();
  }, [tripId, requestKey]);
  return <section className="trip-detail-card trip-companion-suggestions">
    <h2>{label("G\u1ee3i \u00fd b\u1ea1n \u0111\u1ed3ng h\u00e0nh", "Suggested companions")}</h2>
    <p>{label("\u0110i\u1ec3m theo quy t\u1eafc tham kh\u1ea3o, kh\u00f4ng b\u1ea3o \u0111\u1ea3m s\u1ef1 h\u00f2a h\u1ee3p khi du l\u1ecbch.", "Rule-based estimates do not guarantee travel compatibility.")}</p>
    {loading ? <p role="status">{label("\u0110ang t\u1ea3i...", "Loading...")}</p> : error ? <div role="alert">
      <p>{label("Kh\u00f4ng th\u1ec3 t\u1ea3i g\u1ee3i \u00fd.", "Unable to load suggestions.")}</p>
      <button type="button" className="trip-membership-button" onClick={() => setRetry(value => value + 1)}>{label("Th\u1eed l\u1ea1i", "Retry")}</button>
    </div> : users.length === 0 ? <p>{label("Ch\u01b0a c\u00f3 h\u1ed3 s\u01a1 \u0111\u1ee7 d\u1eef li\u1ec7u ph\u00f9 h\u1ee3p.", "No matching profiles yet.")}</p> :
      <div className="trip-companion-grid">{users.filter(user => !memberIds.includes(user._id)).map(user => <article key={user._id}>
        {user.avatarUrl ? <img src={user.avatarUrl} alt="" /> : <span className="trip-companion-avatar">{user.fullName.charAt(0)}</span>}
        <strong>{user.fullName}</strong>
        <strong>{user.compatibilityScore}% · {user.compatibilityScore >= 80 ? label("R\u1ea5t ph\u00f9 h\u1ee3p", "Very compatible") : user.compatibilityScore >= 60 ? label("Ph\u00f9 h\u1ee3p", "Compatible") : user.compatibilityScore >= 40 ? label("T\u01b0\u01a1ng \u0111\u1ed1i ph\u00f9 h\u1ee3p", "Somewhat compatible") : label("\u00cdt t\u01b0\u01a1ng \u0111\u1ed3ng", "Low similarity")}</strong>
        <progress max={100} value={user.compatibilityScore} aria-label={label("\u0110i\u1ec3m t\u01b0\u01a1ng th\u00edch", "Compatibility score")} />
        <small>{label("\u0110\u1ed9 \u0111\u1ea7y \u0111\u1ee7 th\u00f4ng tin", "Information completeness")}: {user.informationCompleteness}%</small>
        {user.informationCompleteness < 70 && <small>{label("\u00cdt d\u1eef li\u1ec7u: \u0111i\u1ec3m ch\u1ec9 mang t\u00ednh s\u01a1 b\u1ed9.", "Limited data: provisional score.")}</small>}
        <p>{label("S\u1edf th\u00edch chung", "Shared interests")}: {user.sharedInterests.length ? user.sharedInterests.map(interest=><span className="trip-interest-tag" key={interest}>{interest}</span>) : label("Ch\u01b0a c\u00f3", "None")}</p>
        <p>{label("Phong c\u00e1ch", "Style")}: {user.travelStyle === "relaxation" ? label("Ngh\u1ec9 d\u01b0\u1ee1ng", "Relaxation") : user.travelStyle === "exploration" ? label("Kh\u00e1m ph\u00e1", "Exploration") : user.travelStyle === "adventure" ? label("Phi\u00eau l\u01b0u", "Adventure") : label("Ch\u01b0a khai b\u00e1o", "Unspecified")}</p>
        <details><summary>{label("Giải thích kết quả", "Why this match")}</summary><ul>{user.matchingReasons.map((reason, i) => <li key={user.reasonCodes[i]}>{language === "vi" ? reason : ({ interests: "Shared travel interests", style: "Similar travel styles", budget: "Similar budget levels", destination: "Declared interest in this destination" }[user.reasonCodes[i]] || reason)}</li>)}</ul></details>
        <div className="trip-companion-actions">
          <Link className="trip-membership-button" to={`/users/${user._id}`}>{label("Xem h\u1ed3 s\u01a1", "View profile")}</Link>
          {canInvite && <button type="button" className="trip-membership-button" onClick={() => setRecipient(user)}>{label("M\u1eddi tham gia", "Invite")}</button>}
        </div>
      </article>)}</div>}
    {recipient && canInvite && <InviteTripMemberModal tripId={tripId} existingMemberIds={memberIds} initialKeyword={recipient.fullName} onClose={() => setRecipient(null)} />}
  </section>;
}
