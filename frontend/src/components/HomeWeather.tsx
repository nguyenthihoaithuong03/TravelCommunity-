import {useEffect,useEffectEvent,useRef,useState} from 'react';
import {useLanguage} from '../contexts/LanguageContext';
import CommunityIcon from './layout/CommunityIcon';

export type WeatherPlace={name:string;lat:number;lon:number};
type Weather={temperature:number;code:number;checked:number};
const cache=new Map<string,Weather>();
export function weatherDescription(code:number,vi:boolean) {
  if(code===0)return vi?'Trời quang':'Clear sky';
  if(code>=1&&code<=3)return vi?'Có mây':'Cloudy';
  if(code===45||code===48)return vi?'Sương mù':'Fog';
  if([95,96,99].includes(code))return vi?'Dông':'Thunderstorm';
  if([71,73,75,77,85,86].includes(code))return vi?'Tuyết':'Snow';
  if([51,53,55,56,57,61,63,65,66,67,80,81,82].includes(code))return vi?'Có mưa':'Rain';
  return vi?'Chưa rõ trạng thái':'Unknown conditions';
}

export default function HomeWeather({selectedPlace}:{selectedPlace:WeatherPlace|null}) {
  const {language}=useLanguage(),vi=language==='vi';
  const [place,setPlace]=useState<WeatherPlace|null>(null),[weather,setWeather]=useState<Weather|null>(null);
  const [busy,setBusy]=useState(false),[error,setError]=useState('');
  const request=useRef<AbortController|null>(null),version=useRef(0);
  const autoLocate=useEffectEvent(()=>locate());
  const selectPlace=useEffectEvent((value:WeatherPlace)=>void choose(value));
  useEffect(()=>{
    let active=true;
    if(selectedPlace)selectPlace(selectedPlace);
    else if(navigator.permissions)void navigator.permissions.query({name:'geolocation'}).then(permission=>{
      if(active&&permission.state==='granted')autoLocate();
    }).catch(()=>{/* Browsers without permission querying require the explicit button. */});
    return()=>{active=false;request.current?.abort();++version.current;};
  },[selectedPlace]);
  async function load(selected:WeatherPlace,ticket:number,controller:AbortController) {
    // Coarse weather grid only; precise browser coordinates are never persisted or rendered.
    const lat=Number(selected.lat.toFixed(2)),lon=Number(selected.lon.toFixed(2));
    const key=`tc-weather-v1:${lat}:${lon}`;
    let saved=cache.get(key);
    try{const stored=JSON.parse(sessionStorage.getItem(key)||'null') as Weather|null;if(stored&&Number.isFinite(stored.temperature)&&Number.isFinite(stored.code)&&Number.isFinite(stored.checked)&&stored.checked<=Date.now())saved=stored;}catch{/* Storage may be unavailable. */}
    if(!saved||Date.now()-saved.checked>15*60*1000){
      const response=await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,weather_code&timezone=auto`,{signal:controller.signal});
      if(!response.ok)throw new Error('Weather unavailable');
      const data=await response.json();
      if(!Number.isFinite(data.current?.temperature_2m)||!Number.isFinite(data.current?.weather_code))throw new Error('Invalid weather');
      saved={temperature:data.current.temperature_2m,code:data.current.weather_code,checked:Date.now()};cache.set(key,saved);
      try{sessionStorage.setItem(key,JSON.stringify(saved));}catch{/* Memory cache remains available. */}
    }
    if(ticket!==version.current||controller.signal.aborted)return;
    setPlace({...selected,lat,lon});setWeather(saved);
  }
  async function choose(selected:WeatherPlace) {
    request.current?.abort();const controller=new AbortController();request.current=controller;const ticket=++version.current;
    setBusy(true);setError('');setWeather(null);setPlace(null);const timer=setTimeout(()=>controller.abort(),10000);
    try{await load(selected,ticket,controller);}catch{if(ticket===version.current)setError(vi?'Chưa tải được thời tiết. Vui lòng thử lại.':'Weather unavailable. Please retry.');}finally{clearTimeout(timer);if(ticket===version.current)setBusy(false);}
  }
  function locate(){
    if(!navigator.geolocation){setError(vi?'Trình duyệt không hỗ trợ vị trí. Hãy chọn địa điểm.':'Location unavailable.');return;}
    request.current?.abort();const ticket=++version.current;setBusy(true);setError('');setWeather(null);setPlace(null);
    navigator.geolocation.getCurrentPosition(async position=>{
      if(ticket!==version.current)return;
      const controller=new AbortController();request.current=controller;const timer=setTimeout(()=>controller.abort(),15000);
      const lat=Number(position.coords.latitude.toFixed(2)),lon=Number(position.coords.longitude.toFixed(2));
      let name=vi?'Khu vực của bạn':'Your area';
      try{
        const key=`tc-weather-area:${lat}:${lon}`;let known='';try{known=sessionStorage.getItem(key)||'';}catch{/* Optional cache. */}
        if(known)name=known;
        else {
          // Explicit geolocation action only, never autocomplete; administrative level, not a house address.
          try{const response=await fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lon}&zoom=10&accept-language=${vi?'vi':'en'}`,{signal:controller.signal});if(response.ok){const data=await response.json();const a=data.address;name=a?.city||a?.town||a?.county||a?.state||name;try{sessionStorage.setItem(key,name);}catch{/* Optional cache. */}}}catch{/* Weather can still load without a resolved area name. */}
        }
        await load({name,lat,lon},ticket,controller);
      }catch{if(ticket===version.current)setError(vi?'Chưa tải được thời tiết. Hãy chọn địa điểm khác.':'Weather unavailable.');}finally{clearTimeout(timer);if(ticket===version.current)setBusy(false);}
    },()=>{if(ticket===version.current){setBusy(false);setError(vi?'Không lấy được vị trí. Bạn có thể chọn địa điểm.':'Location unavailable.');}},{enableHighAccuracy:false,timeout:10000,maximumAge:900000});
  }
  return <div className="home-weather" aria-busy={busy}>
    {place&&<strong><CommunityIcon name="pin"/>{place.name}</strong>}
    {weather&&<><div className="home-weather-temperature"><svg viewBox="0 0 48 48" fill="none" aria-hidden="true">{weather.code<=3&&<><circle cx="22" cy="20" r="10" fill="#ffbf43"/><path d="M22 3v4m0 26v4M5 20h4m26 0h4M10 8l3 3m19-3-3 3" stroke="#ffbf43" strokeWidth="2"/></>}{weather.code>0&&<path d="M13 37c-9-12 9-20 14-11 12-4 18 13 5 14H16Z" fill="white"/>}{weather.code>=51&&<path d="m18 42-2 4m11-4-2 4m11-4-2 4" stroke="#b7e8ff" strokeWidth="2"/>}{weather.code>=95&&<path d="m27 26-5 8h6l-4 8" stroke="#ffbf43" strokeWidth="2"/>}</svg><span>{Math.round(weather.temperature)}°C</span></div><p>{weatherDescription(weather.code,vi)}</p></>}
    {busy&&<p role="status">{vi?'Đang tải…':'Loading…'}</p>}
    {error&&<p className="weather-error" role="alert">{error}</p>}
    {!weather&&!busy&&<div className="weather-actions"><button type="button" onClick={()=>selectedPlace?void choose(selectedPlace):locate()}>{selectedPlace?(vi?'Thử lại':'Retry'):(vi?'Dùng vị trí của tôi':'Use my location')}</button></div>}
    {weather&&<small><a href="https://open-meteo.com/" target="_blank" rel="noreferrer">Open-Meteo</a> · <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OSM</a></small>}
  </div>;
}
