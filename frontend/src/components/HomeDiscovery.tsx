import {useEffect, useState} from 'react';
import {Link} from 'react-router-dom';
import {useLanguage} from '../contexts/LanguageContext';
import axiosClient from '../api/axiosClient';
import type {TripData} from './CreatePostModal';
import {featuredDestinations, loadFeatured, type FeaturedEntry, type FeaturedPlace} from './featuredDestinations';
import HomeCarousel from './HomeCarousel';
import {tripPhase,tripPhaseLabels} from '../../../shared/tripRegistration.mts';
import {companionTripStatus} from './companionTripStatus';
import CommunityIcon from './layout/CommunityIcon';
import HomeWeather from './HomeWeather';

export function HomeHero() {
  const {language}=useLanguage(), vi=language==='vi';
  return <section className="travel-hero" aria-labelledby="travel-hero-title">
    <div className="travel-hero-inner">
      <div className="travel-hero-copy"><h1 id="travel-hero-title">{vi?<>Cùng nhau<br/>khám phá Việt Nam</>:<>Together, discover<br/>Vietnam</>}</h1>
        <p>{vi?'Chia sẻ hành trình – Tìm bạn đồng hành – Lên kế hoạch dễ dàng':'Share journeys – Find companions – Plan with ease'}</p>
        <Link className="travel-hero-explore" to="/explore"><CommunityIcon name="compass"/>{vi?'Kh\u00e1m ph\u00e1 ngay':'Explore now'}</Link>
      </div>
      <HomeWeather selectedPlace={null}/>
    </div>
    <svg className="travel-hero-wave" viewBox="0 0 1440 48" preserveAspectRatio="none" aria-hidden="true"><path d="M0 38C160-35 320 62 660 24S1150 40 1440 10V48H0Z"/></svg>
  </section>;
}

type ReadyPlace=FeaturedPlace & {photo:NonNullable<FeaturedPlace['photo']>};
function FeaturedCard({entry,place,vi,onFailed}:{entry:FeaturedEntry;place:ReadyPlace;vi:boolean;onFailed:()=>void}) {
  const name=vi?entry[0]:entry[2], photo=place.photo;
  const destination={key:`wiki-${place.qid}`,name:place.name,address:`${place.title}, Việt Nam`,latitude:place.lat,longitude:place.lon,imageUrl:photo.imageUrl,photoCredit:photo,posts:[],trips:[],totalLikes:0,latestDate:'',isMapResult:true};
  return <div className="home-featured-slide">
    <Link className="home-destination-photo has-featured-photo" to="/explore" state={{destination}}><img src={photo.imageUrl} alt={name} onError={onFailed}/><strong><CommunityIcon name="pin"/>{name}</strong></Link>
  </div>;
}
const loadedFeatured=new Map<FeaturedEntry,ReadyPlace>();
const rejectedFeatured=new Set<FeaturedEntry>();
async function checkImage(url:string):Promise<boolean>{return new Promise(resolve=>{const image=new Image();let done=false;const finish=(ok:boolean)=>{if(done)return;done=true;clearTimeout(timer);image.onload=null;image.onerror=null;resolve(ok);};const timer=window.setTimeout(()=>finish(false),12000);image.onload=()=>finish(image.naturalWidth>0&&image.naturalHeight>0);image.onerror=()=>finish(false);image.src=url;});}
export default function HomeDiscovery() {
  const {language}=useLanguage(),vi=language==='vi';
  const [ready,setReady]=useState(()=>new Map(loadedFeatured));
  const [target,setTarget]=useState(5),[busy,setBusy]=useState(true),[finished,setFinished]=useState(false);
  useEffect(()=>{let live=true;setBusy(true);
    const run=async()=>{for(let i=0;i<featuredDestinations.length&&live&&loadedFeatured.size<target;i+=2){await Promise.all(featuredDestinations.slice(i,i+2).map(async entry=>{if(loadedFeatured.has(entry)||rejectedFeatured.has(entry))return;try{const place=await loadFeatured(entry);if(place?.photo&&await checkImage(place.photo.imageUrl)){loadedFeatured.set(entry,{...place,photo:place.photo});}else rejectedFeatured.add(entry);}catch{rejectedFeatured.add(entry);}}));if(live)setReady(new Map(loadedFeatured));}if(live){setFinished(featuredDestinations.every(e=>loadedFeatured.has(e)||rejectedFeatured.has(e)));setBusy(false);}};void run();return()=>{live=false;};
  },[target]);
  const entries=featuredDestinations.filter(e=>ready.has(e));
  return <section className="home-discovery">
    <div className="home-featured"><header className="travel-section-heading"><h2><CommunityIcon name="pin"/>{vi?'Điểm đến nổi bật':'Featured destinations'}</h2><Link to="/explore">{vi?'Xem thêm':'See more'}</Link></header>
      {entries.length>0&&<HomeCarousel label={vi?'Điểm đến nổi bật':'Featured destinations'} className="home-featured-carousel" trackClass="home-featured-track" count={entries.length} hasMore={!finished} onMore={()=>{if(!busy)setTarget(n=>n+4);}}>{entries.map(entry=><FeaturedCard key={entry[1]} entry={entry} place={ready.get(entry)!} vi={vi} onFailed={()=>{loadedFeatured.delete(entry);rejectedFeatured.add(entry);setReady(new Map(loadedFeatured));setTarget(n=>n+1);}}/>)}</HomeCarousel>}
      {!entries.length&&<p className="travel-empty" role="status">{busy?(vi?'Đang tải điểm đến…':'Loading destinations…'):(vi?'Chưa tải được ảnh địa điểm.':'Destination photos unavailable.')}{!busy&&<button type="button" onClick={()=>{rejectedFeatured.clear();setTarget(n=>n+1);}}>{vi?'Thử lại':'Retry'}</button>}</p>}
    </div>
    <Link className="home-ai-inspiration" to="/trips?ai=1"><h2><CommunityIcon name="sparkles"/>{vi?'Lên lịch trình với AI':'Plan with AI'}</h2><p>{vi?'Lên kế hoạch cho chuyến đi, phù hợp với sở thích và chi phí.':'Plan your trip around your interests and budget.'}</p><span className="home-ai-cta">{vi?'Tạo lịch trình':'Plan a trip'} <span aria-hidden="true"></span></span><svg className="home-ai-art" viewBox="0 0 140 110" aria-hidden="true"><path fill="#cfc3ff" d="m4 80 38-22 39 16 45-19 10 29-48 23-39-17L4 104Z"/><path fill="#fff" stroke="#bcb2ed" d="m11 78 33-19 33 16 42-18 8 23-43 22-37-18-36 14Z"/><path stroke="#79c8b4" strokeWidth="8" fill="none" d="m22 87 26-15 34 15 34-17"/><rect x="59" y="22" width="65" height="49" rx="21" fill="white" stroke="#ae9bea" strokeWidth="2"/><rect x="68" y="32" width="47" height="27" rx="12" fill="#2a3262"/><path stroke="#66eee1" strokeWidth="3" fill="none" d="M79 46v-4m24 4v-4m-20 9q9 6 16 0"/><path stroke="#9477dc" strokeWidth="3" d="m93 22 4-12"/><circle cx="98" cy="8" r="5" fill="#8b61ec"/></svg></Link>
  </section>;
}

type PublicTrip=TripData & {createdAt:string;visibility:'public'|'private';status:'planning'|'ongoing'|'completed'|'cancelled'};
export function RecruitingTrips({revision}:{revision:number}) {
  const {language}=useLanguage(),vi=language==='vi';
  const [trips,setTrips]=useState<PublicTrip[]>([]),[status,setStatus]=useState<'loading'|'ready'|'error'>('loading');
  const [retry,setRetry]=useState(0),[page,setPage]=useState(1),[more,setMore]=useState(false),[loadingMore,setLoadingMore]=useState(false);
  useEffect(()=>{setPage(1);setTrips([]);setMore(false);},[revision,retry]);
  useEffect(()=>{const controller=new AbortController();if(page===1){setStatus('loading');setLoadingMore(false);}else setLoadingMore(true);
    axiosClient.get<{trips:PublicTrip[];hasMore:boolean}>('/trips/public',{params:{page},signal:controller.signal}).then(({data})=>{if(!controller.signal.aborted){setTrips(old=>{const all=page===1?data.trips:[...old,...data.trips];return [...new Map(all.filter(t=>t.owner&&t.visibility==='public').map(t=>[t._id,t])).values()].sort((a,b)=>Date.parse(b.createdAt)-Date.parse(a.createdAt));});setMore(data.hasMore);setStatus('ready');}}).catch(()=>{if(!controller.signal.aborted)setStatus('error');}).finally(()=>{if(!controller.signal.aborted)setLoadingMore(false);});
    return()=>controller.abort();
  },[revision,retry,page]);
  const [now,setNow]=useState(Date.now);
  useEffect(()=>{const timer=window.setInterval(()=>setNow(Date.now()),15000);return()=>window.clearInterval(timer);},[]);
  const statusText=(trip:PublicTrip)=>{const phase=tripPhase(trip,now);return vi?tripPhaseLabels[phase]:({recruiting:'Recruiting',locked:'Confirmed',ongoing:'Ongoing',completed:'Completed',cancelled:'Cancelled'}[phase]);};
  return <section className="home-recruiting"><header className="travel-section-heading"><h2><CommunityIcon name="users"/>{vi?'Các chuyến đi':'Trips'}</h2></header>
    {status==='loading'&&<p role="status">{vi?'Đang tải chuyến đi…':'Loading trips…'}</p>}
    {status==='error'&&<p role="alert">{vi?'Không tải được chuyến đi.':'Could not load trips.'} <button onClick={()=>setRetry(n=>n+1)}>{vi?'Thử lại':'Retry'}</button></p>}
    {status==='ready'&&!trips.length&&<p className="travel-empty">{vi?'Chưa có chuyến đi công khai.':'No public trips.'}</p>}
    {trips.length>0&&<HomeCarousel label={vi?'Các chuyến đi':'Trips'} className="home-trips-carousel" trackClass="home-recruit-grid" count={trips.length} hasMore={more} onMore={()=>{if(!loadingMore&&status==='ready')setPage(n=>n+1);}} resetKey={revision}>{trips.map(trip=><article className="home-recruit-card" key={trip._id}><div className="home-recruit-image"><CommunityIcon name="map"/>{trip.coverImageUrl&&<img src={trip.coverImageUrl} alt="" loading="lazy" onError={e=>{e.currentTarget.style.display='none';}}/>}<span className={`home-trip-phase ${tripPhase(trip,now)}`}>{statusText(trip)}</span></div><div className="home-recruit-copy"><h3 title={trip.title}>{trip.title}</h3><p><CommunityIcon name="calendar"/><span>{[trip.startDate,trip.endDate].map(d=>new Date(d).toLocaleDateString(vi?'vi-VN':'en-GB',{day:'numeric',month:'numeric'})).join(' – ')}</span></p><p><CommunityIcon name="users"/><span>{companionTripStatus(trip,now).count}/{trip.maxMembers} {vi?'thành viên':'members'}</span></p><div><strong>{trip.budget>0?new Intl.NumberFormat(vi?'vi-VN':'en-GB',{style:'currency',currency:'VND',maximumFractionDigits:0}).format(trip.budget):vi?'Chưa có dự toán':'Not specified'}{trip.budget>0&&<small>{vi?' / người':' / person'}</small>}</strong><Link to={`/trips/${trip._id}`}>{vi?'Xem chuyến đi':'View trip'}</Link></div></div></article>)}</HomeCarousel>}
  </section>;
}
