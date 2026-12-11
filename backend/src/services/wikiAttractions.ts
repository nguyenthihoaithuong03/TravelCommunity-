import { placeDistance, type PlaceEvidence } from '../../../shared/groupItinerary.mjs';
import { suggestDestinations } from './destinationSuggestions.js';
import { placeProviderRequest } from './placeProviderRequest.js';
import { readPlaceCache, writePlaceCache } from './placePersistentCache.js';

const normalize=(name:string)=>name.normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/đ/gi,'d').replace(/\s*\([^)]*\)\s*$/,'').toLowerCase().replace(/\s+/g,'');
const kinds=new Set(['attraction','museum','viewpoint','archaeological_site','monument','castle','ruins','temple','place_of_worship','beach','gallery','theme_park','zoo']);
export function matchArticlePlaces<T extends {name:string;kind:string;latitude:number;longitude:number}>(places:T[],article:{title:string;lat:number;lon:number},center:{latitude:number;longitude:number}):T[]{
  return places.filter(p=>kinds.has(p.kind)&&normalize(p.name)===normalize(article.title)&&placeDistance(p,{latitude:article.lat,longitude:article.lon})<=250&&placeDistance(p,center)<=5000);
}
/** Wikipedia discovers candidates; matching OSM identity and coordinates authorize selection. */
export async function wikiAttractions(latitude:number,longitude:number):Promise<PlaceEvidence[]> {
  const key=`wiki-osm-attractions:v1:${latitude}:${longitude}`;
  const cached=await readPlaceCache(key);
  if(cached&&cached.expires>Date.now())return cached.data as PlaceEvidence[];
  const url=new URL('https://vi.wikipedia.org/w/api.php');
  url.search=new URLSearchParams({action:'query',format:'json',list:'geosearch',gscoord:`${latitude}|${longitude}`,gsradius:'5000',gslimit:'30',gsnamespace:'0'}).toString();
  try {
    const data=await placeProviderRequest('Wikipedia',url,{},8000,!!cached) as {query?:{geosearch?:Array<{title:string;lat:number;lon:number}>}};
    const candidates=(data.query?.geosearch??[]).filter(p=>typeof p.title==='string'&&Number.isFinite(p.lat)&&Number.isFinite(p.lon))
      .sort((a,b)=>Number(/chùa|tháp|bảo tàng|bãi biển|di tích|dinh|hòn/i.test(b.title))-Number(/chùa|tháp|bảo tàng|bãi biển|di tích|dinh|hòn/i.test(a.title))).slice(0,12);
    const places:PlaceEvidence[]=[];
    for(const article of candidates){
      try {
        const matches=matchArticlePlaces(await suggestDestinations(article.title.replace(/\s*\([^)]*\)\s*$/,'')),article,{latitude,longitude});
        if(matches.length!==1)continue;
        const p=matches[0]!;if(places.some(other=>other.id===p.id))continue;
        places.push({id:p.id,name:p.name,address:p.address??'',latitude:p.latitude,longitude:p.longitude,kind:'sightseeing',source:'OpenStreetMap',sourceUrl:`https://www.openstreetmap.org/${p.id.split('-')[1]}/${p.id.split('-')[2]}`,checkedAt:new Date().toISOString()});
      }catch{ /* One source failure must not discard other verified candidates. */ }
    }
    if(places.length)await writePlaceCache(key,{data:places,checkedAt:new Date().toISOString(),expires:Date.now()+86400000});
    return places;
  }catch{return cached&&Date.now()-Date.parse(cached.checkedAt)<7*86400000?cached.data as PlaceEvidence[]:[];}
}
