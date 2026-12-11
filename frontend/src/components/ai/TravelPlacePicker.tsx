import CommunityIcon from '../layout/CommunityIcon';
import axios from 'axios';
import { Fragment, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import axiosClient from '../../api/axiosClient';
import { featuredDestinations, loadFeatured } from '../featuredDestinations';
import type { Photo } from '../VerifiedPlacePhoto';
import type { RoutePlace } from '../../../../shared/groupItinerary.mts';

type ImageCredit = Pick<Photo,'imageUrl'|'sourceUrl'|'author'|'license'|'licenseUrl'>;
type IllustratedPlace = { place:RoutePlace & {entranceFree?:boolean;openingHours?:string;charge?:string}; photo:ImageCredit; articleUrl?:string | undefined; description?:string | undefined; gallery?:ImageCredit[] | undefined; qid?:string | undefined };
const normalized=(name:string)=>name.normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/đ/gi,'d').toLowerCase().trim().replace(/\s+/g,' ');
function distance(a:RoutePlace,b:RoutePlace){const r=Math.PI/180;const h=Math.sin((a.latitude-b.latitude)*r/2)**2+Math.cos(a.latitude*r)*Math.cos(b.latitude*r)*Math.sin((a.longitude-b.longitude)*r/2)**2;return 12742000*Math.asin(Math.sqrt(Math.min(1,Math.max(0,h))));}
function rank(p:RoutePlace){return featuredDestinations.some(entry=>entry.some(name=>normalized(name)===normalized(p.name)))?0:/bao tang|museum|chua|pagoda|di tich|beach|bai bien|thac|waterfall|thap|temple|danh thang/.test(normalized(p.name))?1:2;}
function uniquePlaces(data:Array<RoutePlace & {kind:string}>){const result:RoutePlace[]=[];for(const p of data.filter(p=>p.kind==='sightseeing'&&/^osm-(node|way|relation)-[0-9]+$/.test(p.id)&&p.name?.trim()&&Number.isFinite(p.latitude)&&Number.isFinite(p.longitude)&&Math.abs(p.latitude)<=90&&Math.abs(p.longitude)<=180).sort((a,b)=>rank(a)-rank(b))){if(!result.some(q=>q.id===p.id||(normalized(q.name)===normalized(p.name)&&distance(q,p)<100)))result.push(p);}return result;}
const illustratedCache = new Map<string, {item:IllustratedPlace;expires:number}>();
// Small bounded browser cache: only previously verified cards, never fake images.
const browserCacheKey='travelcommunity:planner-illustrated:v1';
type SavedCatalog={key:string;expires:number;items:IllustratedPlace[]};
const destinationKey=(p:RoutePlace)=>`${p.id}:${p.latitude}:${p.longitude}`;
function cachedCatalog(p:RoutePlace):IllustratedPlace[]{
  try{const entries=JSON.parse(localStorage.getItem(browserCacheKey)||'[]') as SavedCatalog[];
    const entry=entries.find(e=>e.key===destinationKey(p)&&e.expires>Date.now());
    return (entry?.items||[]).filter(i=>i.place?.id&&i.photo?.imageUrl&&i.photo?.sourceUrl);
  }catch{return [];}
}
function saveCatalog(p:RoutePlace,items:IllustratedPlace[]){
  try{const key=destinationKey(p);const entries=JSON.parse(localStorage.getItem(browserCacheKey)||'[]') as SavedCatalog[];
    localStorage.setItem(browserCacheKey,JSON.stringify([{key,expires:Date.now()+24*3600000,items:items.slice(0,60)},...entries.filter(e=>e.key!==key&&e.expires>Date.now())].slice(0,6)));
  }catch{/* Storage disabled or full: normal network flow still works. */}
}
const photoKey=(place:RoutePlace)=>`${place.id}:${place.latitude}:${place.longitude}`;
async function wikiDetails(place:RoutePlace, destination:RoutePlace, signal:AbortSignal,details=false):Promise<IllustratedPlace|null>{
  const matching=featuredDestinations.find(entry=>entry.some(name=>normalized(name)===normalized(place.name)));
  const entries=matching?[matching]:[[place.name,place.name,place.name],[place.name,`${place.name} (${destination.name})`,`${place.name} (${destination.name})`]] as const;
  for(const entry of entries){
    if(signal.aborted)return null;
    const result=await loadFeatured(entry,details).catch(()=>null);
    if(!result?.photo||signal.aborted)continue;
    if(distance(place,{...place,latitude:result.lat,longitude:result.lon})>250)continue;
    return {place,photo:result.photo,articleUrl:result.articleUrl,description:result.description,gallery:result.gallery,qid:result.qid};
  }
  return null;
}
async function resolvePhoto(place:RoutePlace,destination:RoutePlace,signal:AbortSignal,fallback=true):Promise<IllustratedPlace|null>{
  const cached=illustratedCache.get(photoKey(place));if(cached&&cached.expires>Date.now())return cached.item;
  let item:IllustratedPlace|null=null;
  try{
    const {data}=await axiosClient.get<{photo:Photo|null}>('/places/photo',{params:{id:place.id,name:place.name,lat:place.latitude,lon:place.longitude},signal,timeout:60000});
    const photo=data.photo;
    if(photo?.identitySource&&['osm-file','osm-wikidata','exact-wikidata'].includes(photo.evidence)&&photo.imageUrl&&photo.sourceUrl)item={place,photo,qid:/^https:\/\/www\.wikidata\.org\/wiki\/(Q\d+)$/.exec(photo.identitySource)?.[1]};
  }catch(error){if(signal.aborted)return null;if(axios.isAxiosError(error)&&error.response?.status===409)throw error;}
  if(!item&&fallback)item=await wikiDetails(place,destination,signal);
  if(item&&!signal.aborted){if(illustratedCache.size>=200)illustratedCache.delete(illustratedCache.keys().next().value!);illustratedCache.set(photoKey(place),{item,expires:Date.now()+3600000});}
  return item;
}
function Credit({photo}:{photo:ImageCredit}){return <small className="ai-sight-credit">Ảnh: <a href={photo.sourceUrl} target="_blank" rel="noreferrer">{photo.author||'Wikimedia Commons'}</a> · {photo.licenseUrl?<a href={photo.licenseUrl} target="_blank" rel="noreferrer">{photo.license}</a>:photo.license}</small>;}
const category=(name:string)=>{const n=normalized(name);return /chua|tu vien|pagoda/.test(n)?'Tâm linh':/thap|di tich|bao tang|museum|dinh /.test(n)?'Văn hóa – Di sản':/bien|beach|vinh |hon /.test(n)?'Biển – Thiên nhiên':/cong vien|park/.test(n)?'Công viên':'Danh lam thắng cảnh';};
type Favorite={placeId?:string;name:string};
export default function TravelPlacePicker({destination,selected,disabled=false,onChange,onFocus}:{destination:RoutePlace;selected:string[];disabled?:boolean;onChange:(ids:string[],places:RoutePlace[])=>void;onFocus?:(place:RoutePlace)=>void}){
 const [places,setPlaces]=useState<RoutePlace[]>(()=>cachedCatalog(destination).map(i=>i.place)),[photos,setPhotos]=useState<IllustratedPlace[]>(()=>cachedCatalog(destination)),[status,setStatus]=useState(''),[retry,setRetry]=useState(0),[loading,setLoading]=useState(false),[visibleCount,setVisibleCount]=useState(12),[detailId,setDetailId]=useState<string|null>(null),[broken,setBroken]=useState<string[]>([]),[imageIndex,setImageIndex]=useState(0),[favorites,setFavorites]=useState<Favorite[]>([]),[saving,setSaving]=useState(false),[favoriteError,setFavoriteError]=useState('');
 const [columns,setColumns]=useState(()=>window.innerWidth<=600?1:window.innerWidth<=1023?2:4);
 useEffect(()=>{const update=()=>setColumns(window.innerWidth<=600?1:window.innerWidth<=1023?2:4);window.addEventListener('resize',update);return()=>window.removeEventListener('resize',update);},[]);
 const favoriteLock=useRef(false);
 const [zoom,setZoom]=useState(false);
 useEffect(()=>{let live=true;const refresh=()=>{void axiosClient.get<{favoriteDestinations:Favorite[]}>('/favorite-destinations').then(r=>{if(live)setFavorites(r.data.favoriteDestinations||[]);}).catch(()=>{});};refresh();window.addEventListener('favorite-places-changed',refresh);return()=>{live=false;window.removeEventListener('favorite-places-changed',refresh);};},[]);
 useEffect(()=>{const controller=new AbortController();const previous=cachedCatalog(destination);setBroken([]);setLoading(true);setStatus(previous.length?'':'Đang tìm địa điểm thực tế…');
 const known=new Map(previous.map(item=>[item.place.id,item]));
 const order=new Map<string,number>();
 const publish=(item:IllustratedPlace)=>{if(controller.signal.aborted)return;known.set(item.place.id,item);const all=[...known.values()].sort((a,b)=>(order.get(a.place.id)??999)-(order.get(b.place.id)??999));setPhotos(all);saveCatalog(destination,all);};
 void (async()=>{try{
   const {data}=await axiosClient.get<Array<RoutePlace & {kind:string}>>('/places/nearby',{params:{lat:destination.latitude,lon:destination.longitude,id:destination.id,planner:'1'},signal:controller.signal,timeout:45000});
   if(controller.signal.aborted)return;
   const candidates=uniquePlaces(data);candidates.forEach((p,i)=>order.set(p.id,i));
   // Retain verified cards during a partial local response; keep selections available.
   setPlaces([...candidates,...previous.map(i=>i.place).filter(p=>!candidates.some(c=>c.id===p.id))]);
   setStatus(candidates.length||previous.length?'':'Chưa có địa điểm tham quan trong nguồn dữ liệu.');
   const queue=candidates.filter(p=>!known.has(p.id)||photoKey(known.get(p.id)!.place)!==photoKey(p));
   let cursor=0;
   await Promise.all(Array.from({length:2},async()=>{while(!controller.signal.aborted){const p=queue[cursor++];if(!p)return;try{
     // Try the exact, coordinate-checked editorial entry first for known landmarks.
     const featured=featuredDestinations.some(entry=>entry.some(name=>normalized(name)===normalized(p.name)));
     const item=(featured?await wikiDetails(p,destination,controller.signal).catch(()=>null):null)||await resolvePhoto(p,destination,controller.signal,true);
     if(item)publish(item);
   }catch(error){if(axios.isAxiosError(error)&&error.response?.status===409){known.delete(p.id);if(!controller.signal.aborted){const all=[...known.values()];setPhotos(all);saveCatalog(destination,all);}}}}}));
 }catch{if(!controller.signal.aborted&&!known.size)setStatus('Không tải được địa điểm. Vui lòng thử lại.');}finally{if(!controller.signal.aborted)setLoading(false);}})();return()=>controller.abort();},[destination.id,destination.latitude,destination.longitude,retry]);
 const selectedKey=selected.join(',');useEffect(()=>{onChange(selected,places.filter(p=>selected.includes(p.id)));},[places,selectedKey]);
 const toggle=(id:string)=>{if(disabled||(!selected.includes(id)&&selected.length>=20))return;const ids=selected.includes(id)?selected.filter(x=>x!==id):[...selected,id];onChange(ids,places.filter(p=>ids.includes(p.id)));};
 const visible=photos.filter(p=>!broken.includes(p.place.id));const items=visible.slice(0,visibleCount);const openId=detailId??'';const detail=visible.find(p=>p.place.id===openId);const gallery=detail?[detail.photo,...(detail.gallery||[]).filter(p=>p.sourceUrl!==detail.photo.sourceUrl)]:[];const currentPhoto=gallery[imageIndex]||gallery[0];
 useEffect(()=>{
   if(!detail || detail.articleUrl)return;
   const controller=new AbortController();
   void wikiDetails(detail.place,destination,controller.signal,true).then(result=>{
     if(!result||controller.signal.aborted||(detail.qid&&detail.qid!==result.qid))return;
     setPhotos(previous=>previous.map(item=>item.place.id===detail.place.id?{...item,description:result.description,articleUrl:result.articleUrl,gallery:[result.photo,...(result.gallery??[])]}:item));
   });
   return()=>controller.abort();
 },[openId,destination.id]);
 useEffect(()=>{
   if(!zoom)return;
   const previous=document.body.style.overflow;document.body.style.overflow='hidden';
   const escape=(event:KeyboardEvent)=>{if(event.key==='Escape')setZoom(false);};
   window.addEventListener('keydown',escape);
   return()=>{document.body.style.overflow=previous;window.removeEventListener('keydown',escape);};
 },[zoom]);
 const open=(id:string)=>{setDetailId(id);setImageIndex(0);setZoom(false);};
 const favoriteId=(item:IllustratedPlace)=>item.qid?`wiki-${item.qid}`:`map-${item.place.id}`;
 const saved=(item:IllustratedPlace)=>favorites.some(f=>f.placeId===favoriteId(item)||f.placeId===item.place.id||(!f.placeId&&normalized(f.name)===normalized(item.place.name)));
 const favorite=async(item:IllustratedPlace)=>{if(favoriteLock.current)return;favoriteLock.current=true;setSaving(true);setFavoriteError('');try{const existing=favorites.find(f=>f.placeId===favoriteId(item)||f.placeId===item.place.id||(!f.placeId&&normalized(f.name)===normalized(item.place.name)));const response=await axiosClient.post<{favoriteDestinations:Favorite[]}>('/favorite-destinations/toggle',{name:item.place.name,placeId:existing?.placeId||favoriteId(item),saved:!existing,address:item.place.address||'',imageUrl:item.photo.imageUrl,latitude:item.place.latitude,longitude:item.place.longitude});setFavorites(response.data.favoriteDestinations||[]);window.dispatchEvent(new Event('favorite-places-changed'));}catch{setFavoriteError('Chưa cập nhật được yêu thích. Hãy thử lại.');}finally{favoriteLock.current=false;setSaving(false);}};
 const missing=selected.filter(id=>!visible.some(p=>p.place.id===id));
 const detailIndex=items.findIndex(item=>item.place.id===openId);
 const detailAfter=detailIndex<0?-1:Math.min(items.length-1,Math.ceil((detailIndex+1)/columns)*columns-1);
 const detailPanel=(detail&&currentPhoto&&<div className="ai-discover-detail"><div className="ai-discover-gallery" data-multiple={gallery.length>1}><button type="button" className="ai-discover-main-photo" onClick={()=>setZoom(true)} aria-label="Phóng to ảnh"><img src={currentPhoto.imageUrl} alt={detail.place.name}/></button>{gallery.length>1&&<div className="ai-discover-thumbs">{gallery.map((p,i)=><button type="button" key={p.sourceUrl} aria-label={`Ảnh ${i+1}`} aria-pressed={i===imageIndex} onClick={()=>setImageIndex(i)}><img src={p.imageUrl} alt={`${detail.place.name} – ảnh ${i+1}`}/></button>)}</div>}<Credit photo={currentPhoto}/></div><div className="ai-discover-info"><button type="button" className="ai-discover-close" aria-label="Thu gọn chi tiết" onClick={()=>setDetailId('')}>×</button><div className="ai-discover-plane" aria-hidden="true">✈</div><h4>{detail.place.name}</h4><p className="ai-discover-address">⌖ {detail.place.address&&!/^[-\d.,\s]+$/.test(detail.place.address)?detail.place.address:destination.name}</p>{detail.description&&<p className="ai-discover-description">{detail.description}</p>}{detail.articleUrl&&<a className="ai-discover-link" href={detail.articleUrl} target="_blank" rel="noreferrer">Nguồn giới thiệu · Wikipedia ↗</a>}<div className="ai-discover-facts">{(detail.place.entranceFree===true||detail.place.charge)&&<div><span>Giá vé tham khảo (OSM)</span><strong>{detail.place.entranceFree===true?'Miễn phí':detail.place.charge}</strong></div>}{detail.place.openingHours&&<div><span>Giờ mở cửa (OSM)</span><strong>{detail.place.openingHours}</strong></div>}</div>{(detail.place.entranceFree||detail.place.charge||detail.place.openingHours)&&<a className="ai-discover-link" href={`https://www.openstreetmap.org/${detail.place.id.split('-')[1]}/${detail.place.id.split('-')[2]}`} target="_blank" rel="noreferrer">Thông tin tham khảo từ OpenStreetMap ↗</a>}<div className="ai-discover-actions"><button type="button" className="ai-discover-primary" aria-pressed={selected.includes(detail.place.id)} disabled={disabled||(!selected.includes(detail.place.id)&&selected.length>=20)} onClick={()=>toggle(detail.place.id)}><CommunityIcon name="check-circle"/>{selected.includes(detail.place.id)?"Đã chọn / Bỏ chọn":"Chọn tham quan"}</button><button type="button" onClick={()=>onFocus?.(detail.place)}><CommunityIcon name="map"/>Xem trên bản đồ</button><button type="button" aria-pressed={saved(detail)} disabled={saving} onClick={()=>void favorite(detail)}><CommunityIcon name="heart"/>{saved(detail)?"Đã yêu thích":"Yêu thích"}</button></div></div></div>);
 return <section className="ai-travel-places ai-discover-panel"><header className="ai-discover-heading"><div className="ai-discover-title"><span aria-hidden="true">⌖</span><div><h3>Điểm tham quan gợi ý</h3><p>Khám phá {destination.name} và chọn những nơi bạn muốn ghé thăm.</p></div></div><span className="ai-discover-count">▱ {selected.length}/20 địa điểm</span></header>
 {status&&<p role="status" className="ai-discover-status">{status} {!loading&&<button type="button" onClick={()=>setRetry(n=>n+1)}>Thử lại</button>}</p>}
 {missing.length>0&&<div className="ai-map-selected">{missing.map(id=><button type="button" key={id} disabled={disabled} onClick={()=>toggle(id)}>{places.find(p=>p.id===id)?.name||'Điểm đã chọn ngoài danh sách'} ×</button>)}</div>}
 {items.length>0&&<div className="ai-discover-grid">{items.map((item,index)=><Fragment key={item.place.id}><article key={item.place.id} className={`ai-discover-card${openId===item.place.id?' is-open':''}`}><div className="ai-discover-image"><button className="ai-discover-photo" type="button" onClick={()=>open(item.place.id)} aria-label={`Xem chi tiết ${item.place.name}`}><img src={item.photo.imageUrl} alt={item.place.name} loading={index<4?"eager":"lazy"} decoding="async" onError={()=>setBroken(prev=>[...prev,item.place.id])}/></button><button type="button" className="ai-discover-heart" aria-label={saved(item)?'Bỏ yêu thích':'Yêu thích'} aria-pressed={saved(item)} disabled={saving} onClick={()=>void favorite(item)}><CommunityIcon name="heart"/></button></div><div className="ai-discover-card-body"><span className="ai-discover-category">{category(item.place.name)}</span><button type="button" className="ai-discover-name" onClick={()=>open(item.place.id)}>{item.place.name}</button><small><CommunityIcon name="pin"/> {item.place.address&&!/^[-\d.,\s]+$/.test(item.place.address)?item.place.address:destination.name}</small><button type="button" className="ai-discover-select" aria-pressed={selected.includes(item.place.id)} disabled={disabled||(!selected.includes(item.place.id)&&selected.length>=20)} onClick={()=>toggle(item.place.id)}>{selected.includes(item.place.id)?'✓ Đã chọn':'＋ Chọn tham quan'}</button></div></article>{index===detailAfter&&detailPanel}</Fragment>)}</div>}
 {loading&&<p role="status" className="ai-discover-status">{items.length?"Đang bổ sung địa điểm…":"Đang tìm ảnh thật từ nguồn địa điểm…"}</p>}{!loading&&!status&&!visible.length&&<p role="status" className="ai-discover-status">Chưa tìm được ảnh phù hợp. <button type="button" onClick={()=>setRetry(n=>n+1)}>Thử lại</button></p>}

 {favoriteError&&<p role="alert">{favoriteError}</p>}
 {visibleCount<visible.length&&<button className="ai-discover-more" type="button" onClick={()=>setVisibleCount(count=>count+8)}>Xem thêm địa điểm</button>}
 {zoom&&detail&&currentPhoto&&createPortal(<div className="ai-discover-lightbox" role="dialog" aria-modal="true" aria-label="Ảnh địa điểm" onClick={()=>setZoom(false)} onKeyDown={e=>{if(e.key==='Escape')setZoom(false);}}><button type="button" autoFocus onClick={()=>setZoom(false)} aria-label="Đóng ảnh">×</button><img src={currentPhoto.imageUrl} alt={detail.place.name} onClick={e=>e.stopPropagation()}/><Credit photo={currentPhoto}/></div>,document.body)}
 </section>;
}
