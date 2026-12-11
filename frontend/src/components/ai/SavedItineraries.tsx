import { useEffect, useRef, useState } from 'react';
import axiosClient from '../../api/axiosClient';
import VerifiedPlacePhoto from '../VerifiedPlacePhoto';
import type { GroupInput } from '../../../../shared/groupItinerary.mts';
type Item = { id:string; revision:number; title:string; image?:string; input:GroupInput; perPerson:number|null; incomplete:boolean; canEdit:boolean };
export default function SavedItineraries({onOpen}:{onOpen:(id:string,edit?:boolean)=>void}) {
 const [items,setItems]=useState<Item[]>([]),[more,setMore]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const lock=useRef(false);
 async function load(append=false){if(lock.current)return;lock.current=true;setBusy(true);setError('');try{
  const {data}=await axiosClient.get<{items:Item[];hasMore:boolean}>('/trips/saved-ai-itineraries',{params:{offset:append?items.length:0,limit:append?8:12}});
  setItems(old=>append?[...old,...data.items.filter(i=>!old.some(o=>o.id===i.id))]:data.items);setMore(data.hasMore);
 }catch{setError('Không tải được lịch trình đã lưu.');}finally{lock.current=false;setBusy(false);}}
 useEffect(()=>{void load();},[]);
 async function change(item:Item,archive=false){
  const title=archive?undefined:window.prompt('Tên lịch trình',item.title);
  if(archive?!window.confirm('Xóa lịch trình khỏi danh sách đã lưu?'):!title?.trim())return;
  if(lock.current)return;lock.current=true;setBusy(true);
  try{await axiosClient.patch(`/trips/${item.id}/ai-itinerary/metadata`,{revision:item.revision,...(archive?{archive:true}:{title})});lock.current=false;await load();}
  catch{setError('Không cập nhật được. Lịch trình có thể đã thay đổi; hãy tải lại.');}finally{lock.current=false;setBusy(false);}
 }
 return <section className="ai-saved"><h2>Lịch trình đã lưu</h2>{error&&<p role="alert">{error}<button onClick={()=>void load()}>Tải lại</button></p>}
 <div className="ai-saved-grid">{items.map(item=><article key={item.id}>
 <div className="ai-saved-photo">{item.input.destinationPlace&&<VerifiedPlacePhoto id={item.input.destinationPlace.id} name={item.input.destinationPlace.name} latitude={item.input.destinationPlace.latitude} longitude={item.input.destinationPlace.longitude}/>}</div>
 <h3>{item.title}</h3><p>{item.input.start.slice(0,10)} – {item.input.end.slice(0,10)}</p>
 <p>{item.input.groupSize} người · {Math.round((Date.parse(item.input.end.slice(0,10))-Date.parse(item.input.start.slice(0,10)))/86400000)+1} ngày</p>
 <p>{item.incomplete?'Tạm tính: ':''}{item.perPerson===null?'Chưa xác định':`${Math.round(item.perPerson).toLocaleString('vi-VN')} ₫ / người`}</p>
 <button onClick={()=>onOpen(item.id)}>Xem lịch trình</button>
 {item.canEdit&&<details><summary aria-label="Thao tác lịch trình">⋯</summary><button disabled={busy} onClick={()=>void change(item)}>Đổi tên</button><button onClick={()=>onOpen(item.id,true)}>Chỉnh sửa</button><button disabled={busy} onClick={()=>void change(item,true)}>Xóa</button></details>}
 </article>)}</div>{busy&&<p role="status">Đang tải…</p>}{!busy&&!items.length&&!error&&<p>Chưa có lịch trình đã lưu.</p>}{more&&<button disabled={busy} onClick={()=>void load(true)}>Xem thêm</button>}</section>;
}
