import { subscribeRealtimeRefresh } from "../hooks/subscribeRealtimeRefresh";
import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import axiosClient from "../api/axiosClient";
import { useLanguage } from "../contexts/LanguageContext";
import TranslatedText from "./TranslatedText";

interface SavedPlace {
  placeId?: string; name: string; address: string; imageUrl: string;
  latitude: number | null; longitude: number | null;
}
export default function SavedPlaces() {
  const { language } = useLanguage();
  const navigate = useNavigate();
  const [places, setPlaces] = useState<SavedPlace[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const [revision, setRevision] = useState(0);
  const label = (vi: string, en: string) => language === "vi" ? vi : en;
  useEffect(() => {
    const controller = new AbortController();
    let revision = 0;
    const load = async () => {
      const request = ++revision;
      setLoading(true); setError(false);
      try {
        const { data } = await axiosClient.get<{ favoriteDestinations: SavedPlace[] }>("/favorite-destinations", { signal: controller.signal });
        if (!controller.signal.aborted && request === revision) setPlaces(data.favoriteDestinations);
      } catch { if (!controller.signal.aborted && request === revision) setError(true); }
      finally { if (!controller.signal.aborted && request === revision) setLoading(false); }
    };
    const stop = subscribeRealtimeRefresh(["favorite-places-changed"], load);
    void load();
    window.addEventListener("focus", load);
    window.addEventListener("favorite-places-changed", load);
    return () => { stop(); controller.abort(); window.removeEventListener("focus", load); window.removeEventListener("favorite-places-changed", load); };
  }, [revision]);
  const remove = async (place: SavedPlace) => {
    if (lock.current) return;
    lock.current = true; setBusy(true); setError(false);
    try {
      const { data } = await axiosClient.post<{ favoriteDestinations: SavedPlace[] }>("/favorite-destinations/toggle", { ...place, saved: false });
      setPlaces(data.favoriteDestinations);
      window.dispatchEvent(new Event("favorite-places-changed"));
    } catch { setError(true); }
    finally { lock.current = false; setBusy(false); }
  };
  const open = (place: SavedPlace) => {
    sessionStorage.setItem("explore:selected-place", JSON.stringify({ ...place,
      key: place.placeId || `saved-${place.name}`, posts: [], trips: [], totalLikes: 0 }));
    navigate("/explore");
  };
  return <section className="public-profile-card saved-places" id="profile-saved-places">
    <h2>{label("\u0110\u1ecba \u0111i\u1ec3m \u0111\u00e3 l\u01b0u", "Saved places")}</h2>
    {error && <p role="alert">{label("Kh\u00f4ng th\u1ec3 c\u1eadp nh\u1eadt \u0111\u1ecba \u0111i\u1ec3m \u0111\u00e3 l\u01b0u.", "Unable to update saved places.")} <button type="button" onClick={() => setRevision(v => v + 1)}>{label("Th\u1eed l\u1ea1i", "Retry")}</button></p>}
    {loading && <p role="status">{label("\u0110ang t\u1ea3i...", "Loading...")}</p>}
    {!loading && !error && !places.length && <p>{label("B\u1ea1n ch\u01b0a l\u01b0u \u0111\u1ecba \u0111i\u1ec3m n\u00e0o.", "You have no saved places.")}</p>}
    <div className="saved-places-grid">{places.map(place => <article key={place.placeId || place.name}>
      <button type="button" className="saved-place-open" onClick={() => open(place)}>
        {place.imageUrl && <img src={place.imageUrl} alt="" loading="lazy" />}
        <strong><TranslatedText text={place.name} /></strong>
        {place.address && <span><TranslatedText text={place.address} /></span>}
      </button>
      <button type="button" disabled={busy || loading} onClick={() => void remove(place)}>{label("B\u1ecf l\u01b0u", "Unsave")}</button>
    </article>)}</div>
  </section>;
}
