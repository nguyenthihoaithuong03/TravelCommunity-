import CommunityIcon from "./layout/CommunityIcon";
import axiosClient from "../api/axiosClient";
import PostShareMenu from "./PostShareMenu";
import {photoPreview,photoOpenIndex,photoIndex} from './postPhotos';
import {useEffect,useRef,useState,type ReactNode} from 'react';
import {createPortal} from 'react-dom';
import {useLanguage} from '../contexts/LanguageContext';
import '../styles/postPhotoGallery.css';
interface Photo {id:string;url:string;likesCount:number;isLiked:boolean;commentsCount:number;sharesCount:number}
interface Props {createdAt?:string|undefined;postId:string;initialPhotoId?:string|undefined;images:string[];authorName:string;authorAvatar?:string|undefined;content?:string|undefined;renderComments?:(photoId:string,onCount:(count:number)=>void)=>ReactNode;liked:boolean;liking:boolean;likes:number;comments:number;shares:number;onLike:()=>void;onComment:()=>void;onShare:()=>void;onEditPost?: (()=>void)|undefined;onDeletePost?: (()=>void)|undefined;onManageTrip?: (()=>void)|undefined}
function ViewerImage({src,alt,onReady,vi}:{src:string;alt:string;onReady:()=>void;vi:boolean}) {
 const [status,setStatus]=useState<'loading'|'ready'|'error'>('loading'),[retry,setRetry]=useState(0);
 return <div className={`tc-photo-image tc-photo-image-${status}`} aria-busy={status==='loading'}>
  {status==='loading'&&<span className="tc-photo-loading" role="status">{vi?'Đang tải ảnh…':'Loading photo…'}</span>}
  {status!=='error'&&<img key={retry} src={src} alt={alt} decoding="async" onLoad={()=>{setStatus('ready');requestAnimationFrame(onReady);}} onError={()=>{setStatus('error');requestAnimationFrame(onReady);}}/>}
  {status==='error'&&<div className="tc-photo-error" role="status"><p>{vi?'Không tải được ảnh.':'Unable to load photo.'}</p><button type="button" onClick={()=>{setStatus('loading');setRetry(v=>v+1);}}>{vi?'Thử lại':'Retry'}</button></div>}
 </div>;
}
export default function PostPhotoGallery({postId,createdAt,initialPhotoId,images,authorName,authorAvatar,content,renderComments,onComment,onEditPost,onDeletePost,onManageTrip}:Props) {
 const {language}=useLanguage(),vi=language==='vi',preview=photoPreview(images);
 const [active,setActive]=useState<number|null>(null),[closing,setClosing]=useState(false),[desktop,setDesktop]=useState(false);
 const [photos,setPhotos]=useState<Photo[]>([]),[photoError,setPhotoError]=useState(false),[liking,setLiking]=useState(false),[sharing,setSharing]=useState<string|null>(null);
 const [optionsOpen,setOptionsOpen]=useState(false);
 const [zoomed,setZoomed]=useState(false),[full,setFull]=useState(false),[mediaNotice,setMediaNotice]=useState('');
 useEffect(()=>{setZoomed(false);setMediaNotice('');},[active,postId]);
 useEffect(()=>{const change=()=>setFull(Boolean(document.fullscreenElement));document.addEventListener('fullscreenchange',change);return()=>document.removeEventListener('fullscreenchange',change);},[]);
 const optionsRef=useRef<HTMLDivElement>(null),optionsButton=useRef<HTMLButtonElement>(null);
 const hasOptions=Boolean(onEditPost||onDeletePost||onManageTrip);
 useEffect(()=>{if(!optionsOpen)return;const outside=(e:PointerEvent)=>{if(e.target instanceof Node&&!optionsRef.current?.contains(e.target))setOptionsOpen(false);};document.addEventListener('pointerdown',outside);return()=>document.removeEventListener('pointerdown',outside);},[optionsOpen]);
 const generation=useRef(0), likePending=useRef(false), openedLink=useRef<string|null>(null);
 const selected=photos.find(photo=>photo.url===images[active??0]);
 const liked=selected?.isLiked??false,likes=selected?.likesCount??0,comments=selected?.commentsCount??0,shares=selected?.sharesCount??0;
 useEffect(()=>{
  if(active===null&&!initialPhotoId)return;
  const controller=new AbortController();const revision=++generation.current;setPhotos([]);setPhotoError(false);
  axiosClient.get<{photos:Photo[]}>(`/posts/${postId}/photos`,{signal:controller.signal}).then(({data})=>{
   if(controller.signal.aborted||generation.current!==revision)return;setPhotos(data.photos);
   if(initialPhotoId&&!data.photos.some(p=>p.id===initialPhotoId)){setActive(0);setPhotoError(true);return;}
   if(initialPhotoId&&openedLink.current!==initialPhotoId){openedLink.current=initialPhotoId;const photo=data.photos.find(p=>p.id===initialPhotoId);const index=photo?images.indexOf(photo.url):-1;if(index>=0)setActive(index);else {setActive(0);setPhotoError(true);}}
  }).catch(()=>{if(!controller.signal.aborted)setPhotoError(true);});
  return()=>{controller.abort();generation.current++;};
 },[postId,active!==null,initialPhotoId]);
 const onLike=async()=>{
  if(!selected||likePending.current)return;likePending.current=true;setLiking(true);const revision=generation.current;
  try{const {data}=await axiosClient.put<{photos:Photo[]}>(`/posts/${postId}/photos/${selected.id}/like`,{liked:!selected.isLiked});if(revision===generation.current)setPhotos(data.photos);}
  catch{if(revision===generation.current)setPhotoError(true);}finally{likePending.current=false;setLiking(false);}
 };
 const close=useRef<HTMLButtonElement>(null),panel=useRef<HTMLElement>(null),sidebar=useRef<HTMLElement>(null),scroller=useRef<HTMLDivElement>(null),target=useRef<HTMLElement|null>(null),autoScroll=useRef(true),timer=useRef<ReturnType<typeof setTimeout>|null>(null);
 const scrollToTarget=()=>{const container=window.matchMedia("(min-width: 768px)").matches?scroller.current:panel.current;if(autoScroll.current&&container&&target.current)container.scrollTop+=target.current.getBoundingClientRect().top-container.getBoundingClientRect().top-52;};
 const dismiss=(after?:()=>void)=>{if(timer.current)return;if(document.fullscreenElement===panel.current)void document.exitFullscreen().catch(()=>{});setOptionsOpen(false);setSharing(null);setClosing(true);timer.current=setTimeout(()=>{setActive(null);setClosing(false);timer.current=null;if(after)requestAnimationFrame(after);},window.matchMedia('(prefers-reduced-motion: reduce)').matches?0:160);};
 useEffect(()=>{const media=window.matchMedia('(min-width: 768px)');const update=()=>setDesktop(media.matches);update();media.addEventListener('change',update);return()=>{media.removeEventListener('change',update);if(timer.current)clearTimeout(timer.current);};},[]);
 useEffect(()=>{
  if(active===null)return;
  const previous=document.activeElement as HTMLElement|null,body=document.body,html=document.documentElement;
  const x=window.scrollX,y=window.scrollY,saved={overflow:body.style.overflow,position:body.style.position,top:body.style.top,left:body.style.left,width:body.style.width,htmlOverflow:html.style.overflow};
  Object.assign(body.style,{overflow:'hidden',position:'fixed',top:`-${y}px`,left:`-${x}px`,width:'100%'});html.style.overflow='hidden';
  close.current?.focus({preventScroll:true});autoScroll.current=true;
  const frame=requestAnimationFrame(scrollToTarget);
  const key=(e:KeyboardEvent)=>{
   if(document.querySelector('dialog[open]'))return;
   if(e.key==='Escape'){e.preventDefault();e.stopImmediatePropagation();if(optionsRef.current?.querySelector('[data-photo-menu]')){setOptionsOpen(false);optionsButton.current?.focus();}else dismiss();}
   const editing=e.target instanceof HTMLElement && (e.target.matches('input,textarea,select') || e.target.isContentEditable);
   if(!editing && ['ArrowLeft','ArrowRight'].includes(e.key)){
    e.preventDefault();e.stopImmediatePropagation();setActive(i=>photoIndex(i??0,e.key==='ArrowRight'?1:-1,images.length));
   }
   if(e.key==='Tab'){
    const nodes=Array.from(panel.current?.querySelectorAll<HTMLElement>('button:not(:disabled),a[href],input:not(:disabled),textarea:not(:disabled),select:not(:disabled),[tabindex="0"]')??[]).filter(n=>n.getClientRects().length);
    const first=nodes[0],last=nodes.at(-1);
    if(e.shiftKey&&document.activeElement===first){e.preventDefault();last?.focus();}
    else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first?.focus();}
   }
   if(['ArrowDown','ArrowUp','PageDown','PageUp','Home','End',' '].includes(e.key))autoScroll.current=false;
  };
  document.addEventListener('keydown',key,true);
  return()=>{cancelAnimationFrame(frame);document.removeEventListener('keydown',key,true);Object.assign(body.style,{overflow:saved.overflow,position:saved.position,top:saved.top,left:saved.left,width:saved.width});html.style.overflow=saved.htmlOverflow;window.scrollTo({left:x,top:y,behavior:'instant'});previous?.focus({preventScroll:true});};
 },[active!==null,images.length]);
 useEffect(()=>{if(active!==null&&!desktop){autoScroll.current=true;const frame=requestAnimationFrame(scrollToTarget);return()=>cancelAnimationFrame(frame);}},[desktop]);
 const toggleFull=async()=>{try{if(document.fullscreenElement===panel.current)await document.exitFullscreen();else if(panel.current?.requestFullscreen)await panel.current.requestFullscreen();else setMediaNotice(vi?'Trình duyệt không hỗ trợ toàn màn hình.':'Fullscreen unavailable.');}catch{setMediaNotice(vi?'Không thể mở toàn màn hình.':'Unable to enter fullscreen.');}};
 const download=async()=>{const src=images[active??0];if(!src)return;try{const response=await fetch(src);if(!response.ok)throw new Error('download');const blob=await response.blob();if(!blob.type.startsWith('image/'))throw new Error('image');const url=URL.createObjectURL(blob);const link=document.createElement('a');link.href=url;link.download=`travel-photo-${(active??0)+1}.${blob.type.split('/')[1]?.replace('jpeg','jpg').replace('svg+xml','svg')||'jpg'}`;document.body.appendChild(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);}catch{setMediaNotice(vi?'Không tải được ảnh từ máy chủ.':'Photo download unavailable.');}};
 const comment=()=>{const input=sidebar.current?.querySelector<HTMLTextAreaElement>('textarea');if(input){input.focus();input.scrollIntoView({block:'nearest'});}else dismiss(onComment);};
 const actions=()=> <div className="tc-photo-post-actions"><button title={liked ? (language === "vi" ? "Bỏ yêu thích" : "Remove love") : (language === "vi" ? "Yêu thích" : "Love")} aria-label={liked ? (language === "vi" ? "Bỏ yêu thích" : "Remove love") : (language === "vi" ? "Yêu thích" : "Love")} type="button" disabled={liking||!selected} aria-pressed={liked} className={liked?'liked':''} onClick={onLike}><CommunityIcon name="heart" active={liked}/>{vi?'Yêu thích':'Love'} <span>{likes}</span></button><button type="button" onClick={comment}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21 11.5a8.5 8.5 0 0 1-8.5 8.5H4l-2 2V11.5a9.5 9.5 0 0 1 19 0Z"/></svg>{vi?'Bình luận':'Comment'} <span>{comments}</span></button><button type="button" disabled={!selected} onClick={()=>selected&&setSharing(selected.id)}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m14 3 8 7-8 7v-5C8 12 5 15 2 20c0-9 5-14 12-14V3Z"/></svg>{vi?'Chia sẻ':'Share'} <span>{shares}</span></button></div>;
 const author=()=> <div className="tc-photo-author">{authorAvatar?<img src={authorAvatar} alt=""/>:<span aria-hidden="true">{authorName.slice(0,1)}</span>}<div><strong>{authorName}</strong>{createdAt&&<time dateTime={createdAt}>{new Date(createdAt).toLocaleString(vi?'vi-VN':'en-US',{dateStyle:'medium',timeStyle:'short'})}</time>}</div>{hasOptions&&<div className="tc-photo-options-wrap" ref={optionsRef}><button ref={optionsButton} className="tc-photo-options" type="button" aria-expanded={optionsOpen} aria-label={vi?'Tùy chọn bài viết':'Post options'} onClick={()=>setOptionsOpen(v=>!v)}><svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="19" cy="12" r="2"/></svg></button>{optionsOpen&&<div className="tc-photo-options-menu" data-photo-menu>{onManageTrip&&<button type="button" onClick={()=>dismiss(onManageTrip)}><CommunityIcon name="map"/>{vi?'Quản lý chuyến đi':'Manage trip'}</button>}{onEditPost&&<button type="button" onClick={()=>dismiss(onEditPost)}><CommunityIcon name="pencil"/>{vi?'Chỉnh sửa bài viết':'Edit post'}</button>}{onDeletePost&&<button type="button" className="tc-photo-delete" onClick={()=>dismiss(onDeletePost)}><CommunityIcon name="trash"/>{vi?'Xóa bài viết':'Delete post'}</button>}</div>}</div>}</div>;
 if(!images.length)return null;
 return <><div className={`tc-post-photos tc-post-photos-${Math.min(images.length,4)}`}>
 {preview.images.map((src,index)=><button type="button" key={`${src}-${index}`} aria-label={`${vi?'Xem ảnh':'View photo'} ${photoOpenIndex(index,images.length)+1}`} onClick={e=>{e.stopPropagation();setActive(photoOpenIndex(index,images.length));}}><img src={src} alt={`${vi?'Ảnh bài viết':'Post photo'} ${index+1}`} loading="lazy"/>{index===3&&images.length>4&&<span className="tc-photo-more">+{preview.extra}</span>}</button>)}
 </div>{active!==null&&createPortal(<div className={`tc-photo-viewer${closing?' is-closing':''}`} role="dialog" aria-modal="true" aria-label={vi?'Ảnh bài đăng':'Post photos'} onMouseDown={e=>e.stopPropagation()} onClick={e=>e.stopPropagation()}>
  <section className="tc-photo-panel tc-photo-panel-soft" ref={panel}><header className="tc-photo-controls"><button ref={close} type="button" aria-label={vi?(desktop?'Đóng':'Quay lại'):(desktop?'Close':'Back')} onClick={()=>dismiss()}><svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true"><path d={desktop?"M6 6l12 12M18 6L6 18":"m14 5-7 7 7 7"} fill="none" stroke="currentColor" strokeWidth="2"/></svg></button><span aria-live="polite">{desktop?`${active+1} / ${images.length}`:`${images.length} ${vi?'ảnh':'photos'}`}</span></header>
  <div className="tc-photo-album"><div className={`tc-photo-scroll tc-photo-desktop${zoomed?" is-zoomed":""}`} ref={scroller} tabIndex={0} aria-label={vi?'Album ảnh':'Photo album'} onWheel={()=>{autoScroll.current=false;}} onTouchStart={()=>{autoScroll.current=false;}} onPointerDown={()=>{autoScroll.current=false;}}>
   <div className="tc-photo-tools"><button type="button" aria-pressed={zoomed} aria-label={vi?(zoomed?'Thu nhỏ ảnh':'Phóng to ảnh'):(zoomed?'Zoom out':'Zoom in')} title={vi?(zoomed?'Thu nhỏ ảnh':'Phóng to ảnh'):(zoomed?'Zoom out':'Zoom in')} onClick={()=>setZoomed(v=>!v)}><svg viewBox="0 0 24 24"><circle cx="10" cy="10" r="6"/><path d="m15 15 5 5M7 10h6"/>{!zoomed&&<path d="M10 7v6"/>}</svg></button><button type="button" aria-pressed={full} aria-label={vi?'Toàn màn hình':'Fullscreen'} title={vi?'Toàn màn hình':'Fullscreen'} onClick={()=>void toggleFull()}><svg viewBox="0 0 24 24"><path d="M9 4H4v5m11-5h5v5M4 15v5h5m6 0h5v-5"/></svg></button><button type="button" aria-label={vi?'Tải ảnh':'Download photo'} title={vi?'Tải ảnh':'Download photo'} onClick={()=>void download()}><svg viewBox="0 0 24 24"><path d="M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5"/></svg></button></div>
   {mediaNotice&&<p className="tc-photo-media-notice" role="status">{mediaNotice}</p>}
   {photoError?<p className="tc-photo-error" role="alert">{vi?"Ảnh không khả dụng":"Photo unavailable"}</p>:<>
    <article className="tc-photo-entry" key={`${images[active]}-${active}`}><ViewerImage src={images[active]!} alt={`${vi?'Ảnh bài viết':'Post photo'} ${active+1}`} onReady={()=>{}} vi={vi}/></article>
    {images.length>1&&<><button type="button" className="tc-photo-arrow tc-photo-arrow-prev" aria-label={vi?'Ảnh trước':'Previous photo'} onClick={()=>setActive(photoIndex(active,-1,images.length))}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 5-7 7 7 7"/></svg></button><button type="button" className="tc-photo-arrow tc-photo-arrow-next" aria-label={vi?'Ảnh tiếp theo':'Next photo'} onClick={()=>setActive(photoIndex(active,1,images.length))}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 5 7 7-7 7"/></svg></button></>}
   </>}

  </div><div className="tc-photo-thumbnails" aria-label={vi?'Ảnh trong bài viết':'Post thumbnails'}>{images.map((src,index)=><button type="button" key={`${src}-${index}`} aria-current={active===index?'true':undefined} aria-label={`${vi?'Xem ảnh':'View photo'} ${index+1}`} onClick={()=>setActive(index)}><img src={src} alt="" loading="lazy"/></button>)}</div></div>
  {<aside className="tc-photo-sidebar" ref={sidebar} aria-label={vi?'Nội dung và bình luận bài đăng':'Post details and comments'}>{author()}{content&&<p className="tc-photo-content">{content}</p>}{actions()}<div className="tc-photo-comments">{photoError?<p role="alert">{vi?'Không thể tải dữ liệu ảnh. Hãy đóng và thử lại.':'Unable to load photo data. Close and retry.'}</p>:selected?<div key={selected.id}>{renderComments?.(selected.id,count=>setPhotos(items=>items.map(item=>item.id===selected.id?{...item,commentsCount:count}:item)))}</div>:<p role="status">{vi?'Đang tải...':'Loading...'}</p>}</div></aside>}
  </section>{sharing&&<PostShareMenu postId={postId} photoId={sharing} onClose={()=>setSharing(null)} onShared={count=>setPhotos(items=>items.map(item=>item.id===sharing?{...item,sharesCount:count}:item))}/>}
 </div>,document.body)}</>;
}
