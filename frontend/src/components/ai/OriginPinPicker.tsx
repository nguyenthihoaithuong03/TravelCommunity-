import {useEffect,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {MapContainer,TileLayer,Marker,useMapEvents,useMap} from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import axiosClient from '../../api/axiosClient';
import type {RoutePlace} from '../../../../shared/groupItinerary.mts';
const icon=L.divIcon({className:'origin-map-pin',html:'<span></span>',iconSize:[24,24],iconAnchor:[12,12]});
function Pick({onPick}:{onPick:(p:[number,number])=>void}){useMapEvents({click:e=>onPick([e.latlng.lat,e.latlng.lng])});return null;}
function Center({point}:{point:[number,number]|null}){const map=useMap();useEffect(()=>{if(point)map.setView(point,Math.max(14,map.getZoom()));},[point,map]);return null;}
export default function OriginPinPicker({base,value,onChange,onClose}:{base:string;value:RoutePlace|undefined;onChange:(p:RoutePlace)=>void;onClose:()=>void}){
 const [point,setPoint]=useState<[number,number]|null>(value?[value.latitude,value.longitude]:null),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const [selectedLabel,setSelectedLabel]=useState(value?.address || value?.name || '');
 const [query,setQuery]=useState(''),[results,setResults]=useState<RoutePlace[]>([]);
 const dialog=useRef<HTMLElement>(null),lock=useRef(false);
 useEffect(()=>{const previous=document.activeElement as HTMLElement|null,overflow=document.body.style.overflow;document.body.style.overflow='hidden';dialog.current?.focus();
 const key=(e:KeyboardEvent)=>{if(e.key==='Escape'&&!lock.current)onClose();if(e.key==='Tab'){const list=dialog.current?.querySelectorAll<HTMLElement>('button:not(:disabled),input,a[href],[tabindex="0"]');if(!list?.length)return;const first=list[0],last=list[list.length-1];if(e.shiftKey&&(document.activeElement===first||document.activeElement===dialog.current)){e.preventDefault();last.focus();}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus();}}};
 document.addEventListener('keydown',key);return()=>{document.body.style.overflow=overflow;document.removeEventListener('keydown',key);previous?.focus();};},[]);
 async function search(){if(lock.current||query.trim().length<3)return;lock.current=true;setBusy(true);setError('');try{const {data}=await axiosClient.get<{items:RoutePlace[]}>(`${base}/places`,{params:{kind:'origin',q:query,addressSearch:'1'}});setResults(data.items);if(!data.items.length)setError('Không tìm thấy địa chỉ. Bạn vẫn có thể chọn ghim.');}catch{setError('Không tải được địa chỉ. Thử lại hoặc chọn trên bản đồ.');}finally{lock.current=false;setBusy(false);}}
 async function confirm(){if(!point||lock.current)return;lock.current=true;setBusy(true);setError('');try{const {data}=await axiosClient.get<{place:RoutePlace}>(`${base}/places`,{params:{kind:'origin',pin:'1',lat:point[0],lon:point[1]}});onChange(data.place);}catch{setError('Không lưu được vị trí. Vui lòng thử lại.');}finally{lock.current=false;setBusy(false);}}
 return createPortal(<div className="origin-map-overlay"><section ref={dialog} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="origin-map-title" className="origin-map-dialog">
 <header><h2 id="origin-map-title">Chọn điểm khởi hành</h2><button type="button" disabled={busy} aria-label="Đóng bản đồ" onClick={onClose}>×</button></header>
 <div className="origin-map-search"><input aria-label="Tìm địa chỉ trên bản đồ" placeholder="Nhập địa điểm hoặc địa chỉ…" value={query} onChange={e=>setQuery(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();void search();}}}/><button type="button" disabled={busy||query.trim().length<3} onClick={()=>void search()}>Tìm kiếm</button></div>
 {!!results.length&&<div className="origin-map-results">{results.map(p=><button type="button" key={p.id} onClick={()=>{setPoint([p.latitude,p.longitude]);setSelectedLabel(p.address || p.name);setResults([]);}}>{p.name}<small>{p.address}</small></button>)}</div>}
 <div className="origin-map-canvas"><MapContainer center={point??[16,107]} zoom={point?14:5} style={{height:'100%',width:'100%'}}><TileLayer url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'/><Pick onPick={p=>{if(!lock.current){setPoint(p);setSelectedLabel('');}}}/><Center point={point}/>{point&&<Marker position={point} icon={icon} draggable={!busy} eventHandlers={{dragend:e=>{const p=e.target.getLatLng();setPoint([p.lat,p.lng]);setSelectedLabel('');}}}/>}</MapContainer></div>
 <p>{selectedLabel && <span>{selectedLabel}<br/></span>}{point?`Vị trí đã chọn: ${point[0].toFixed(6)}, ${point[1].toFixed(6)}`:'Nhấn bản đồ để đặt ghim; kéo ghim để điều chỉnh.'}</p>
 {error&&<p role="alert">{error}</p>}
 <footer><button type="button" disabled={busy} onClick={onClose}>Hủy</button><button type="button" disabled={!point||busy} onClick={()=>void confirm()}>{busy?'Đang xử lý…':'Xác nhận vị trí'}</button></footer>
 </section></div>,document.body);
}
