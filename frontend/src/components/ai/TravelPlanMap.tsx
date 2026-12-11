import { useEffect } from 'react';
import { MapContainer, TileLayer, CircleMarker, Popup, Tooltip, useMap } from 'react-leaflet';
import type { RoutePlace } from '../../../../shared/groupItinerary.mts';
import 'leaflet/dist/leaflet.css';

function FitPoints({ points, focus }: { points: RoutePlace[]; focus?:RoutePlace | undefined }) {
  const map = useMap();
  useEffect(() => {
    map.invalidateSize();
    const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(()=>map.invalidateSize()) : undefined;
    observer?.observe(map.getContainer());
    if (focus) map.setView([focus.latitude,focus.longitude],15);
    else if (points.length) map.fitBounds(points.map(p => [p.latitude, p.longitude]), { padding: [35, 35], maxZoom: 13 });
    else map.setView([16,106],5);
    return ()=>observer?.disconnect();
  }, [map, points, focus]);
  return null;
}
export default function TravelPlanMap({ points,focus }: { points: RoutePlace[];focus?:RoutePlace | undefined }) {
  return <div className="ai-travel-map"><MapContainer center={[16, 106]} zoom={5} scrollWheelZoom={false}>
    <TileLayer url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' />
    <FitPoints points={points} focus={focus}/>
    {(focus&&!points.some(p=>p.id===focus.id)?[...points,focus]:points).map((place, index) => <CircleMarker key={`${place.id}:${index}`} center={[place.latitude, place.longitude]} radius={9} pathOptions={{color:index===0?'#008d8c':'#8855cf',fillOpacity:.8}}>
      <Tooltip permanent direction="right" offset={[12,0]} className="ai-planner-map-label">{place.name}</Tooltip><Popup><strong>{place.name}</strong><br/>{place.address}</Popup>
    </CircleMarker>)}
  </MapContainer></div>;
}
