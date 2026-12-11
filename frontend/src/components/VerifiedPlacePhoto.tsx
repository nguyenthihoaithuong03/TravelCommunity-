import './verifiedPlacePhoto.css';
import { useEffect, useRef, useState } from 'react';
import axiosClient from '../api/axiosClient';
import { useLanguage } from '../contexts/LanguageContext';

export type Photo = { imageUrl:string; sourceUrl:string; author:string; license:string; licenseUrl:string; identitySource:string; evidence:"osm-file"|"osm-wikidata"|"exact-wikidata" };
const cache = new Map<string, {photo:Photo|null;expires:number}>();
const pending = new Map<string, Promise<Photo | null>>();
let queue = Promise.resolve();
function requestPhoto(key:string, params:{id?:string;name?:string;lat?:number;lon?:number}) {
  const cached=cache.get(key);
  if(cached&&cached.expires>Date.now())return Promise.resolve(cached.photo);
  const existing = pending.get(key); if(existing) return existing;
  const task = queue.then(async()=>{
    const {data} = await axiosClient.get<{photo:Photo|null}>('/places/photo',{params,timeout:60000});
    const candidate = data.photo;
    const photo = candidate && candidate.identitySource && ["osm-file","osm-wikidata","exact-wikidata"].includes(candidate.evidence) ? candidate : null;
    if (cache.size >= 300) cache.delete(cache.keys().next().value!);
    cache.set(key,{photo,expires:Date.now()+(photo?86400000:300000)}); return photo;
  });
  pending.set(key,task); queue=task.then(()=>undefined,()=>undefined);
  void task.finally(()=>pending.delete(key)).catch(()=>undefined);
  return task;
}
export default function VerifiedPlacePhoto({id,name,latitude,longitude,hero=false,cover=false,showCredit=true,onResolved,onPhoto}:{id?:string;name:string;latitude?:number;longitude?:number;hero?:boolean;cover?:boolean;showCredit?:boolean;onPhoto?:(photo:Photo,name:string)=>void;onResolved?:(available:boolean)=>void}) {
  const {language}=useLanguage(); const vi=language==='vi';
  const ref=useRef<HTMLDivElement>(null);
  const notify=useRef(onResolved);
  const photoNotify=useRef(onPhoto);
  useEffect(()=>{photoNotify.current=onPhoto;},[onPhoto]);
  useEffect(()=>{notify.current=onResolved;},[onResolved]);
  const [photo,setPhoto]=useState<Photo|null>(null);
  const [failed,setFailed]=useState(false);
  const [loading,setLoading]=useState(false);
  useEffect(()=>{
    setPhoto(null);setFailed(false);setLoading(false);
    const osmId = id && /^osm-(node|way|relation)-\d{1,16}$/.test(id) ? id : undefined;
    const hasCoordinates = typeof latitude === 'number' && Number.isFinite(latitude) && typeof longitude === 'number' && Number.isFinite(longitude);
    if(!osmId || !hasCoordinates) return;
    const params = {id:osmId, ...(hasCoordinates ? {name,lat:latitude,lon:longitude} : {})};
    const key = `identity-v5:${osmId || ''}:${name}:${latitude}:${longitude}`;
    let live=true; let observer:IntersectionObserver|undefined;
    const load=()=>{observer?.disconnect();setLoading(true);void requestPhoto(key,params).then(p=>{if(live){setPhoto(p);notify.current?.(!!p);if(p)photoNotify.current?.(p,name);}}).catch(error=>{if(live){setFailed(true);notify.current?.(false);}console.warn("[PLACE_PHOTO]", id, error?.response?.status ?? error?.message);}).finally(()=>{if(live)setLoading(false);});};
    if(hero || !('IntersectionObserver' in window))load();
    else if(ref.current){observer=new IntersectionObserver(entries=>{if(entries.some(e=>e.isIntersecting))load();},{rootMargin:'160px'});observer.observe(ref.current);}
    return()=>{live=false;observer?.disconnect();};
  },[id,name,latitude,longitude,hero,cover]);
  return <div ref={ref} className={`verified-place-photo${hero?' verified-place-hero':cover?' verified-place-cover':''}${photo&&!failed?' has-verified-photo':''}`}>
    {photo&&!failed&&<><img src={photo.imageUrl} alt={name} loading={hero?'eager':'lazy'} onError={()=>{setFailed(true);notify.current?.(false);}}/>{showCredit&&<div className="verified-photo-credit"><a href={photo.sourceUrl} target="_blank" rel="noreferrer" onClick={e=>e.stopPropagation()}>{photo.author || 'Wikimedia Commons'}</a>{' · '}{photo.licenseUrl?<a href={photo.licenseUrl} target="_blank" rel="noreferrer" onClick={e=>e.stopPropagation()}>{photo.license}</a>:photo.license}</div>}</>}
    {loading&&!photo&&<div className="verified-photo-fallback" role="status"><span>{vi?'\u0110ang t\u1ea3i \u1ea3nh\u2026':'Loading photo\u2026'}</span></div>}

  </div>;
}
