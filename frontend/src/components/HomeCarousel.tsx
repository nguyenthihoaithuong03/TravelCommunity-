import {useCallback,useEffect,useRef,useState,type ReactNode} from 'react';

export default function HomeCarousel({children,label,trackClass='',className='',count,hasMore=false,onMore,resetKey}:{children:ReactNode;label:string;trackClass?:string;className?:string;count:number;hasMore?:boolean;onMore?:()=>void;resetKey?:number}) {
  const track=useRef<HTMLDivElement>(null);
  const [edges,setEdges]=useState({left:true,right:true});
  const waiting=useRef(false);
  const update=useCallback(()=>{const el=track.current;if(el)setEdges({left:el.scrollLeft<=3,right:el.scrollLeft+el.clientWidth>=el.scrollWidth-3});},[]);
  const move=useCallback((direction:number)=>{const el=track.current,first=el?.firstElementChild;if(!el||!first)return;const gap=parseFloat(getComputedStyle(el).columnGap)||0;el.scrollBy({left:direction*(first.getBoundingClientRect().width+gap),behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});},[]);
  useEffect(()=>{const el=track.current;if(!el)return;update();el.addEventListener('scroll',update,{passive:true});window.addEventListener('resize',update);const ro=typeof ResizeObserver==='undefined'?undefined:new ResizeObserver(update);ro?.observe(el);return()=>{el.removeEventListener('scroll',update);window.removeEventListener('resize',update);ro?.disconnect();};},[update]);
  useEffect(()=>{update();if(waiting.current){waiting.current=false;move(1);}},[count,update,move]);
  useEffect(()=>{if(resetKey!==undefined)track.current?.scrollTo({left:0,behavior:'auto'});},[resetKey]);
  useEffect(()=>{if(!hasMore)waiting.current=false;},[hasMore]);
  return <div className={`home-carousel ${className}`}><div ref={track} className={`home-carousel-track ${trackClass}`} role="region" aria-label={label} tabIndex={0}>{children}</div>
    {(!edges.left||!edges.right||hasMore)&&<button type="button" disabled={edges.left} className="featured-arrow featured-prev" aria-label={`${label} — ‹`} onClick={()=>move(-1)}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 6-6 6 6 6"/></svg></button>}
    {(!edges.left||!edges.right||hasMore)&&<button type="button" disabled={edges.right&&!hasMore} className="featured-arrow featured-next" aria-label={`${label} — ›`} onClick={()=>{if(edges.right&&hasMore&&onMore){waiting.current=true;onMore();}else move(1);}}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg></button>}
  </div>;
}
