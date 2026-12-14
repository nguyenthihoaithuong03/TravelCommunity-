import CommunityIcon from '../layout/CommunityIcon';
import OriginPinPicker from './OriginPinPicker';
import '../../styles/aiItinerary.css';
import { useEffect, useId, useRef, useState } from 'react';
import axiosClient from '../../api/axiosClient';
import type { RoutePlace } from '../../../../shared/groupItinerary.mts';
type Place = RoutePlace & { address?: string; province?: string };
interface Result { items:Place[]; hasMore:boolean; nextPage:number|null; defaultPlace:Place|null; emptyReason?: string | null }
export default function PlaceCombobox({base,kind,value,onChange,label,placeholder,compact=false,mapPicker=true,hideAttribution=false}:{compact?:boolean;mapPicker?:boolean;hideAttribution?:boolean;label?:string;placeholder?:string;base:string;kind:'origin'|'destination';value:RoutePlace|undefined;onChange:(p:RoutePlace|undefined)=>void}) {
  const [query,setQuery]=useState(''), [open,setOpen]=useState(false), [items,setItems]=useState<Place[]>([]), [page,setPage]=useState(0), [more,setMore]=useState(false), [busy,setBusy]=useState(false), [error,setError]=useState(false), [active,setActive]=useState(-1);
  const tripDestination = base === '/trips' && kind === 'destination';
  const shouldSearch = !tripDestination || open;
  const id=useId(), root=useRef<HTMLDivElement>(null), version=useRef(0);
  useEffect(()=>{if(open)root.current?.querySelector('.ai-place-results')?.scrollTo({top:0});},[open,query,items]);
  const addressRequest=useRef<AbortController|null>(null);
  useEffect(()=>()=>addressRequest.current?.abort(),[]);
  const [emptyReason,setEmptyReason]=useState<string|null>(null);
  const [retry,setRetry]=useState(0);
  const [showMap,setShowMap]=useState(false);
  useEffect(()=>{
    const close=(e:PointerEvent)=>{if(!root.current?.contains(e.target as Node))setOpen(false);};
    document.addEventListener('pointerdown',close);return()=>document.removeEventListener('pointerdown',close);
  },[]);
  useEffect(()=>{
    if (!shouldSearch) { setBusy(false); return; }
    const controller=new AbortController(), ticket=++version.current;
    setBusy(true);setError(false);setEmptyReason(null);
    if(page===0){setItems([]);setMore(false);setActive(-1);}
    const timer=setTimeout(()=>{
      axiosClient.get<Result>(`${base}/places`,{params:{kind,q:query,page,...(kind==='origin'&&query.trim().length>=3?{autocomplete:'1'}:{})},signal:controller.signal}).then(({data})=>{
        if(ticket!==version.current||controller.signal.aborted)return;
        setItems(previous=>page===0?data.items:[...new Map([...previous,...data.items].map(p=>[p.id,p])).values()]);setMore(data.hasMore);
        setEmptyReason(data.emptyReason ?? null);
      }).catch(()=>{if(ticket===version.current&&!controller.signal.aborted)setError(true);}).finally(()=>{if(ticket===version.current&&!controller.signal.aborted)setBusy(false);});
    },query.trim()?500:0);
    return()=>{clearTimeout(timer);controller.abort();};
  },[base,kind,query,page,retry,compact,shouldSearch]);
  const searchAddress=async()=>{
    addressRequest.current?.abort();const controller=new AbortController();addressRequest.current=controller;
    const ticket=++version.current;setBusy(true);setError(false);setOpen(true);
    try{const {data}=await axiosClient.get<Result>(`${base}/places`,{params:{kind:'origin',q:query,addressSearch:'1'},signal:controller.signal});
      if(ticket===version.current){setItems(data.items);setMore(false);setActive(-1);}
    }catch{if(ticket===version.current)setError(true);}finally{if(ticket===version.current)setBusy(false);}
  };
  const choose=(p:Place)=>{
    addressRequest.current?.abort();
    onChange(p);setOpen(false);setQuery('');setPage(0);setActive(-1);
    if(kind!=='destination'||base!=='/trips')return;
    const controller=new AbortController();addressRequest.current=controller;
    void axiosClient.get<{place:Place}>(`${base}/places`,{params:{selectedId:p.id},signal:controller.signal}).then(({data})=>{
      if(controller.signal.aborted)return;
      // Only refresh address metadata; retain the user's selected identity and coordinates.
      const enriched={...p,address:data.place.address??p.address??'',province:data.place.province??p.province??''};
      setItems(previous=>previous.map(item=>item.id===p.id?enriched:item));
    }).catch(()=>{/* Keep the known source address when geocoding is unavailable. */});
  };
  return <div ref={root} className="ai-place-combobox">
    {label && <label htmlFor={`${id}-input`}>{label}</label>}
    <div className="ai-place-input-wrap"><input id={`${id}-input`} aria-label={label ?? (kind==='origin'?'Điểm xuất phát':'Điểm đến chính')} role="combobox" aria-expanded={open} aria-controls={id} aria-autocomplete="list" aria-activedescendant={active>=0?`${id}-${active}`:undefined} value={tripDestination ? (open ? query : value?.name ?? query) : (open ? (query || value?.name || '') : value?.name ?? '')} placeholder={placeholder ?? (kind==='origin'?"Tìm địa điểm khởi hành…":"Tìm điểm đến…")} onFocus={()=>{if(tripDestination && !open && value)setQuery(value.name);setOpen(true);}} onClick={()=>{if(tripDestination && !open && value)setQuery(value.name);setOpen(true);}} onChange={e=>{addressRequest.current?.abort();++version.current;setQuery(e.target.value);setPage(0);setItems([]);setMore(false);setActive(-1);setOpen(true);onChange(undefined);}} onKeyDown={e=>{
      if(e.key==='Escape'){setOpen(false);return;}
      if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();setOpen(true);setActive(i=>Math.max(0,Math.min(items.length-1,i+(e.key==='ArrowDown'?1:-1))));}
      if(e.key==='Enter'){e.preventDefault();if(open&&items[active])choose(items[active]);else if(kind==='origin' && query.trim().length>=3)void searchAddress();}
    }}/>
    {mapPicker && compact && kind==='origin' && <button type="button" className="ai-pin-toggle" aria-label="Chọn vị trí trên bản đồ" aria-expanded={showMap} onClick={()=>{setShowMap(v=>!v);setOpen(false);}}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><path d="M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 1 1 16 0Zm-5 0a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z"/></svg></button>}
    </div>
    {kind==='origin' && base!=='/trips' && <>{mapPicker && !compact && <button type="button" disabled={busy||query.trim().length<3} onClick={()=>void searchAddress()}>Tìm địa chỉ</button>}{!hideAttribution && <small><a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">© OpenStreetMap contributors</a></small>}</>}
    {mapPicker && kind==='origin' && base!=='/trips' && <>{!compact && <button type="button" onClick={()=>{setShowMap(v=>!v);setOpen(false);}}>Chọn ghim trên bản đồ</button>}{showMap&&<OriginPinPicker base={base} value={value} onClose={()=>setShowMap(false)} onChange={p=>{choose(p);setShowMap(false);}}/>}</>}
    {!open && value && ((value as Place).address || (value as Place).province) && <small className="ai-origin-address">{(value as Place).address || (value as Place).province}</small>}
    {open&&<div className="ai-place-results"><ul id={id} role="listbox">{items.map((p,i)=><li id={`${id}-${i}`} key={p.id} role="option" aria-selected={value?.id===p.id} className={active===i?'active':''} onMouseDown={e=>e.preventDefault()} onClick={()=>choose(p)}><CommunityIcon name="pin"/><span className="ai-place-name">{p.name}</span>{(p.address || p.province) && <small className="ai-place-address">{p.address || p.province}</small>}</li>)}</ul>
      {busy&&<small role="status">Đang tìm…</small>}{error&&<div role="alert"><small>Không tải được địa điểm.</small><button type="button" disabled={busy} onClick={()=>setRetry(v=>v+1)}>Thử lại</button></div>}{!busy&&!error&&!items.length&&<small>{emptyReason==='NO_VERIFIED_FEATURED_PLACES'?'Chưa có danh mục nổi bật đủ dữ liệu xác minh. Nhập tên để tìm địa điểm.':kind==='origin'?'Chưa có địa điểm khớp trong dữ liệu hiện có. Thử tên khác hoặc thêm khu vực.':tripDestination?'Không tìm thấy điểm đến trong danh mục hiện có. Thử tên đầy đủ hơn.':'Không tìm thấy địa điểm.'}</small>}
      {more&&!error&&<button type="button" disabled={busy} onClick={()=>setPage(p=>p+1)}>Xem thêm</button>}
    </div>}
  </div>;
}
