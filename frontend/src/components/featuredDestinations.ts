// Editorial selection, not a ranking by visitor counts. No community posts or random image search.
// References: https://vietnam.travel/vi/place-to-go/
// https://vietnam.travel/vi/things-to-do/viet-nam-asia-premiere-nature-destination/
export const featuredDestinations = [
  ['Vịnh Hạ Long','Vịnh Hạ Long','Ha Long Bay'],
  ['Phố cổ Hội An','Phố cổ Hội An','Hoi An Ancient Town'],
  ['Tràng An','Quần thể danh thắng Tràng An','Trang An Landscape Complex'],
  ['Fansipan','Fansipan','Fansipan'],
  ['Bà Nà Hills','Bà Nà Hills','Ba Na Hills'],
  ['Thác Bản Giốc','Thác Bản Giốc','Ban Gioc Waterfall'],
  ['Phong Nha – Kẻ Bàng','Vườn quốc gia Phong Nha – Kẻ Bàng','Phong Nha–Ke Bang National Park'],
  ['Đèo Mã Pí Lèng','Đèo Mã Pí Lèng','Ma Pi Leng Pass'],
  ['Hồ Xuân Hương','Hồ Xuân Hương (Đà Lạt)','Xuan Huong Lake'],
  ['Vịnh Lan Hạ','Vịnh Lan Hạ','Lan Ha Bay'],
  ['Đại Nội Huế','Hoàng thành Huế','Imperial City of Hue'],
  ['Thánh địa Mỹ Sơn','Thánh địa Mỹ Sơn','My Son Sanctuary'],
  ['Động Phong Nha','Động Phong Nha','Phong Nha Cave'],
  ['Động Thiên Đường','Động Thiên Đường','Paradise Cave'],
  ['Vườn quốc gia Cúc Phương','Vườn quốc gia Cúc Phương','Cuc Phuong National Park'],
  ['Hồ Ba Bể','Hồ Ba Bể','Ba Be Lake'],
  ['Hồ Hoàn Kiếm','Hồ Hoàn Kiếm','Hoan Kiem Lake'],
  ['Văn Miếu – Quốc Tử Giám','Văn Miếu – Quốc Tử Giám','Temple of Literature'],
  ['Chùa Một Cột','Chùa Một Cột','One Pillar Pagoda'],
  ['Chùa Bái Đính','Chùa Bái Đính','Bai Dinh Pagoda'],
  ['Cố đô Hoa Lư','Cố đô Hoa Lư','Hoa Lu Ancient Capital'],
  ['Tam Cốc – Bích Động','Tam Cốc – Bích Động','Tam Coc – Bich Dong'],
  ['Vườn quốc gia Cát Bà','Vườn quốc gia Cát Bà','Cat Ba National Park'],
  ['Đèo Hải Vân','Đèo Hải Vân','Hai Van Pass'],
  ['Ngũ Hành Sơn','Ngũ Hành Sơn','Marble Mountains'],
  ['Bán đảo Sơn Trà','Bán đảo Sơn Trà','Son Tra Peninsula'],
  ['Ghềnh Đá Đĩa','Gành Đá Đĩa','Ganh Da Dia'],
  ['Vịnh Nha Trang','Vịnh Nha Trang','Nha Trang Bay'],
  ['Tháp Bà Ponagar','Tháp Bà Ponagar','Po Nagar Towers'],
  ['Núi Langbiang','Langbiang','Langbiang Mountain'],
  ['Núi Bà Đen','Núi Bà Đen','Ba Den Mountain'],
  ['Vườn quốc gia Tràm Chim','Vườn quốc gia Tràm Chim','Tram Chim National Park'],
  ['Vườn quốc gia Côn Đảo','Vườn quốc gia Côn Đảo','Con Dao National Park'],
  ['Vườn quốc gia Phú Quốc','Vườn quốc gia Phú Quốc','Phu Quoc National Park'],
  ['Địa đạo Củ Chi','Địa đạo Củ Chi','Cu Chi Tunnels'],
  ['Dinh Độc Lập','Dinh Độc Lập','Independence Palace'],
] as const;

export type FeaturedEntry = readonly [string, string, string];
type Metadata = { value?: string };
type WikiPage = { extract?:string; title?:string; pageid?:number; missing?:boolean; pageprops?:{wikibase_item?:string;disambiguation?:string}; coordinates?:Array<{lat:number;lon:number;primary?:boolean;globe?:string}> };
type Claim = {rank?:string;mainsnak?:{datavalue?:{value?:unknown}}};
type WikiEntity = {id?:string;claims?:Record<string,Claim[]>};
type CommonsInfo = {thumburl?:string;url?:string;descriptionurl?:string;mime?:string;extmetadata?:Record<string,Metadata>};
export type FeaturedPhoto = {imageUrl:string;sourceUrl:string;author:string;license:string;licenseUrl:string};
export type FeaturedPlace = {name:string; title:string; qid:string; lat:number; lon:number; articleUrl:string; photo?:FeaturedPhoto; gallery?:FeaturedPhoto[]; description?:string | undefined};
const cache = new Map<string, FeaturedPlace>();
const pending = new Map<string, Promise<FeaturedPlace|null>>();
const lanes: [Promise<void>, Promise<void>] = [Promise.resolve(), Promise.resolve()];
let nextLane = 0;
const normalize = (value:string) => value.normalize('NFC').trim().toLocaleLowerCase('vi').replace(/_/g,' ');
const text = (value?:string) => {const doc=new DOMParser().parseFromString(value||'', 'text/html');return (doc.body.textContent||'').trim();};
const claims = (entity:WikiEntity, key:string) => (entity.claims?.[key]||[]).filter(c=>c.rank!=='deprecated').sort((a,b)=>Number(b.rank==='preferred')-Number(a.rank==='preferred')).map(c=>c.mainsnak?.datavalue?.value);
const isHttpsHost = (value:string, hosts:string[]) => {try {const u=new URL(value);return u.protocol==='https:'&&hosts.includes(u.hostname);}catch{return false;}};
async function api<T>(host:string,params:Record<string,string>):Promise<T>{
  const url=new URL(`https://${host}/w/api.php`);
  url.search=new URLSearchParams({format:'json',formatversion:'2',origin:'*',...params}).toString();
  const controller=new AbortController(); const timer=window.setTimeout(()=>controller.abort(),10000);
  try{const response=await fetch(url,{signal:controller.signal,credentials:'omit'});if(!response.ok)throw new Error(`Wikimedia HTTP ${response.status}`);return await response.json() as T;}finally{window.clearTimeout(timer);}
}
function distanceKm(a:{lat:number;lon:number},b:{lat:number;lon:number}){const r=Math.PI/180;const h=Math.sin((a.lat-b.lat)*r/2)**2+Math.cos(a.lat*r)*Math.cos(b.lat*r)*Math.sin((a.lon-b.lon)*r/2)**2;return 12742*Math.asin(Math.sqrt(Math.min(1,Math.max(0,h))));}
async function resolve(entry:FeaturedEntry,details=false):Promise<FeaturedPlace|null>{
  const [name,viTitle,enTitle]=entry;
  const lookup=async(host:string,title:string)=>api<{query?:{pages?:WikiPage[];redirects?:Array<{from:string;to:string}>}}>(host,{action:'query',titles:title,redirects:'1',prop:details?'pageprops|coordinates|extracts':'pageprops|coordinates',...(details?{exintro:'1',explaintext:'1',exsentences:'2'}:{}),ppprop:'wikibase_item|disambiguation',coprimary:'primary'});
  let host='vi.wikipedia.org',title=viTitle;
  let result=await lookup(host,title).catch(()=>null);
  if(!result?.query?.pages?.[0]?.pageprops?.wikibase_item && enTitle!==viTitle){host='en.wikipedia.org';title=enTitle;result=await lookup(host,title).catch(()=>null);}
  if(!result)return null;
  // Only the explicitly selected article; no free-text search or nearest-page fallback.

  const page=result.query?.pages?.[0];const qid=page?.pageprops?.wikibase_item;
  if(!page?.title||page.missing||page.pageprops?.disambiguation!==undefined||!qid||!/^Q\d+$/.test(qid))return null;
  const redirect=result.query?.redirects?.some(r=>normalize(r.from)===normalize(title)&&normalize(r.to)===normalize(page.title||''));
  if(normalize(page.title)!==normalize(title)&&!redirect)return null;
  const entityResult=await api<{entities?:Record<string,WikiEntity>}>('www.wikidata.org',{action:'wbgetentities',ids:qid,props:'claims'});
  const entity=entityResult.entities?.[qid];if(entity?.id!==qid)return null;
  const coord=claims(entity,'P625').flatMap(v=>{if(!v||typeof v!=='object')return [];const c=v as {latitude?:unknown;longitude?:unknown;globe?:string};return typeof c.latitude==='number'&&typeof c.longitude==='number'&&Number.isFinite(c.latitude)&&Number.isFinite(c.longitude)&&Math.abs(c.latitude)<=90&&Math.abs(c.longitude)<=180&&(!c.globe||/\/Q2$/.test(c.globe))?[{lat:c.latitude,lon:c.longitude}]:[];});
  const articleCoord=page.coordinates?.find(c=>Number.isFinite(c.lat)&&Number.isFinite(c.lon)&&Math.abs(c.lat)<=90&&Math.abs(c.lon)<=180&&(!c.globe||c.globe==='earth'));
  const point=articleCoord?coord.find(c=>distanceKm(c,articleCoord)<=2):coord[0];if(!point)return null;
  const place:FeaturedPlace={name,title:page.title,qid,lat:point.lat,lon:point.lon,description:host==='vi.wikipedia.org'?page.extract?.trim().slice(0,380):undefined,gallery:[],articleUrl:`https://${host}/wiki/${encodeURIComponent(page.title.replace(/ /g,'_'))}`};
  for(const file of claims(entity,'P18').slice(0,details?4:2)){
    if(typeof file!=='string'||!/\.(jpe?g|png|webp)$/i.test(file)||/\b(map|logo|flag|coat of arms|locator|collage)\b/i.test(file.replace(/_/g,' ')))continue;
    const response=await api<{query?:{pages?:Array<{imageinfo?:CommonsInfo[]}>}}> ('commons.wikimedia.org',{action:'query',titles:`File:${file}`,prop:'imageinfo',iiprop:'url|mime|extmetadata',iiurlwidth:'640',iiextmetadatafilter:'Artist|LicenseShortName|LicenseUrl',redirects:'1'}).catch(()=>null);
    if(!response)continue;
    const info=response.query?.pages?.[0]?.imageinfo?.[0];if(!info)continue;
    const imageUrl=info.thumburl||info.url||'',sourceUrl=info.descriptionurl||'';const meta=info.extmetadata||{};
    const author=text(meta.Artist?.value),license=text(meta.LicenseShortName?.value),licenseUrl=text(meta.LicenseUrl?.value);
    if(!isHttpsHost(imageUrl,['upload.wikimedia.org','thumb.wikimedia.org'])||!isHttpsHost(sourceUrl,['commons.wikimedia.org'])||!/^image\/(jpeg|png|webp)$/i.test(info.mime||'')||!/^(CC BY(?:-SA)?(?: \d(?:\.\d)?)?|CC0(?: \d(?:\.\d)?)?|Public domain|PDM)$/i.test(license))continue;
    if(/^CC BY/i.test(license)&&(!author||!isHttpsHost(licenseUrl,['creativecommons.org','www.creativecommons.org'])))continue;
    const photo={imageUrl,sourceUrl,author,license,licenseUrl:isHttpsHost(licenseUrl,['creativecommons.org','www.creativecommons.org'])?licenseUrl:''}; if(!place.photo)place.photo=photo; if(!place.gallery!.some(p=>p.sourceUrl===sourceUrl))place.gallery!.push(photo);if(!details)break;
  }
  return place;
}
export function loadFeatured(entry:FeaturedEntry,details=false):Promise<FeaturedPlace|null>{
  const key=entry[1]+(details?':details':'');const saved=cache.get(key);if(saved)return Promise.resolve(saved);
  const existing=pending.get(key);if(existing)return existing;
  // At most two request chains at once; only visible cards request data.
  const lane=nextLane===0?0:1;nextLane=1-lane;
  const task=lanes[lane].then(()=>resolve(entry,details)).then(place=>{if(place?.photo)cache.set(key,place);return place;});
  pending.set(key,task);lanes[lane]=task.then(()=>undefined,()=>undefined);
  void task.finally(()=>pending.delete(key)).catch(()=>undefined);return task;
}
