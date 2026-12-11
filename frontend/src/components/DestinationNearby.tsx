import VerifiedPlacePhoto, { type Photo } from "./VerifiedPlacePhoto";
import { useEffect, useState } from "react";
import axiosClient from "../api/axiosClient";
import { useLanguage } from "../contexts/LanguageContext";

type Nearby = { id: string; name: string; address?: string; kind: string; latitude: number; longitude: number; source?: string };
const cache = new Map<string, { items: Nearby[]; checked: number }>();
export default function DestinationNearby({ lat, lon, id, active="all", onPhoto }: { lat: number; lon: number; id?:string|undefined; active?:string; onPhoto?:(photo:Photo,name:string)=>void }) {
  const { language } = useLanguage();
  const vi = language === "vi";
  const [photos,setPhotos]=useState<Record<string,boolean>>({});
  const [items, setItems] = useState<Nearby[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    const key = `${id||""}:${lat}:${lon}`;
    const cached = cache.get(key);
    setItems([]); setError(false);
    if (retry === 0 && cached && Date.now() - cached.checked < 600000) { setItems(cached.items); setLoading(false); return; }
    setLoading(true);
    void axiosClient.get<Nearby[]>("/places/nearby", { params: { lat, lon, id }, signal: controller.signal, timeout: 75000 })
      .then(({ data }) => {
        if (controller.signal.aborted) return;
        if (!Array.isArray(data)) throw new Error("Invalid nearby response");
        const unique = new Map<string, Nearby>();
        for (const p of data) if (p?.id != null && typeof p.name === "string" && p.name.trim() && !/^\d+(?:[.,]\d+)?\s*(?:km|m)$/i.test(p.name.trim()) && !/^(di choi|du lich|tham quan)$/.test(p.name.normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/\u0111/g,"d").toLowerCase().trim()) && Number.isFinite(p.latitude) && Number.isFinite(p.longitude) && Math.abs(p.latitude) <= 90 && Math.abs(p.longitude) <= 180 && ["sightseeing", "food", "lodging"].includes(p.kind)) unique.set(`${p.kind}:${p.id}`, p);
        const results = [...unique.values()];
        if (results.length) cache.set(key, { items: results, checked: Date.now() }); setItems(results);
      }).catch(() => { if (!controller.signal.aborted) setError(true); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [lat, lon, id, retry]);
  const groups = [
    { key: "sightseeing", label: vi ? "Tham quan" : "Attractions", title: vi ? "Điểm tham quan gần đây" : "Nearby attractions" },
    { key: "food", label: vi ? "Ăn uống" : "Dining", title: vi ? "Địa điểm ăn uống" : "Dining nearby" },
    { key: "lodging", label: vi ? "Lưu trú" : "Stays", title: vi ? "Địa điểm lưu trú" : "Stays nearby" },
  ].filter(g => items.some(p => p.kind === g.key));
  if(active==="posts")return null;
  if (loading) return <section className="destination-guide-notice" role="status"><h3>{vi ? "Khám phá xung quanh" : "Explore nearby"}</h3><div className="nearby-skeleton-grid">{[1,2,3].map(n => <div className="nearby-skeleton" key={n}/>)}</div></section>;
  if (error) return <section className="destination-guide-notice" role="alert"><p>{vi ? "Chưa tải được địa điểm xung quanh." : "Nearby places unavailable."}</p><button type="button" onClick={() => setRetry(n => n + 1)}>{vi ? "Thử lại" : "Retry"}</button></section>;
  if (!items.length) return null;
  return <section className="destination-nearby guide-nearby">
    {groups.filter(g => active === "all" || active === g.key).map(g => {
      const places = items.filter(p => p.kind === g.key).sort((a,b)=>Number(photos[b.id]===true)-Number(photos[a.id]===true));

      return <section className="nearby-category" key={g.key}><div className="nearby-heading"><h3>{g.title}</h3></div><div className="nearby-card-grid">{places.slice(0, active === "all" ? 3 : places.length).map(p => <article className={"nearby-place-card photo-nearby-card"+(photos[p.id]?"":" compact-nearby-place")} key={`${p.id}:${p.latitude}:${p.longitude}`}><VerifiedPlacePhoto showCredit={false} onPhoto={onPhoto} onResolved={available=>setPhotos(current=>current[p.id]===available?current:{...current,[p.id]:available})} id={p.id} name={p.name} latitude={p.latitude} longitude={p.longitude}/><div className="photo-nearby-content"><strong>{p.name}</strong>{p.address && <small>{p.address}</small>}<a className="nearby-map-link" href={`https://www.openstreetmap.org/?mlat=${p.latitude}&mlon=${p.longitude}#map=17/${p.latitude}/${p.longitude}`} target="_blank" rel="noreferrer">{vi ? "Xem vị trí" : "View location"}</a></div></article>)}</div></section>;
    })}
    <small className="nearby-attribution"><a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap contributors</a></small>
  </section>;
}
