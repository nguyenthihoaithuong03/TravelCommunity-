import {useEffect,useRef,useState} from 'react';
import axiosClient from '../../api/axiosClient';
import type {CoachLeg,CoachSelection,GroupInput} from '../../../../shared/groupItinerary.mts';
interface Candidate {leg:CoachLeg;status:'published_schedule'|'date_confirmed';checkedAt:string;pickupDistanceKm:number}
interface Result {status:string;outbound:Candidate[];inbound:Candidate[]}
const messages:Record<string,string>={not_configured:'Chưa có dữ liệu lịch xe được phép sử dụng trong hệ thống.',expired:'Dữ liệu lịch xe đã hết hạn; cần cập nhật từ nguồn.',invalid_route:'Chọn điểm khởi hành và điểm đến cụ thể.',provider_error:'Không thể truy cập nguồn lịch xe. Vui lòng thử lại.',no_matching_route:'Chưa có lịch xe đúng tuyến với điểm đón/trả trong 5 km.',no_trip_on_date:'Không có cặp chuyến phù hợp ngày giờ đã chọn.',candidates_need_access_check:'Kiểm tra thời gian đến điểm đón trước khi chọn chuyến.'};
export default function CoachSchedulePicker({base,input,onSelect}:{base:string;input:GroupInput;onSelect:(value:CoachSelection|undefined)=>void}) {
 const [result,setResult]=useState<Result|null>(null),[loading,setLoading]=useState(false),[error,setError]=useState('');
 const [out,setOut]=useState(''),[back,setBack]=useState(''),[retry,setRetry]=useState(0);
 const select=useRef(onSelect);select.current=onSelect;
 const payload=JSON.stringify({...input,notes:"",interests:"",lodging:"",style:"Tiết kiệm",budget:null,coach:undefined,departureTime:input.start.slice(11),returnTime:input.end.slice(11)});
 const previous=useRef(payload);
 useEffect(()=>{
  const controller=new AbortController();
  setResult(null);setError('');setOut('');setBack('');
  if(previous.current!==payload){select.current(undefined);previous.current=payload;}
  const value=JSON.parse(payload) as GroupInput;
  if(!value.originPlace||!value.destinationPlace||value.end<=value.start){setLoading(false);return ()=>controller.abort();}
  setLoading(true);
  const timer=setTimeout(()=>{axiosClient.post<Result>(`${base}/coach-schedules`,{input:value},{signal:controller.signal,timeout:20000})
    .then(({data})=>{if(!controller.signal.aborted)setResult(data);})
    .catch(()=>{if(!controller.signal.aborted)setError(messages.provider_error!);})
    .finally(()=>{if(!controller.signal.aborted)setLoading(false);});},350);
  return ()=>{clearTimeout(timer);controller.abort();};
 },[base,payload,retry]);
 function choose(direction:'outbound'|'inbound',value:string){
  const a=direction==='outbound'?value:out,b=direction==='inbound'?value:back;
  setOut(a);setBack(b);
  if(direction==='outbound'&&a!==''&&b!==''&&result?.outbound[Number(a)]&&result?.inbound[Number(b)]&&result.outbound[Number(a)]!.leg.arrivalAt>result.inbound[Number(b)]!.leg.departureAt){setBack('');select.current(undefined);return;}
  const outbound=a!==''?result?.outbound[Number(a)]:undefined,inbound=b!==''?result?.inbound[Number(b)]:undefined;
  select.current(outbound&&inbound&&outbound.leg.arrivalAt<=inbound.leg.departureAt?{outbound:outbound.leg,inbound:inbound.leg}:undefined);
 }
 return <div className="ai-coach-search" aria-live="polite">
  {loading?<p>Đang tìm chuyến xe hai chiều…</p>:<p>{error||messages[result?.status??'invalid_route']}</p>}
  {(error||result?.status==='provider_error')&&<button type="button" onClick={()=>setRetry(v=>v+1)}>Thử lại</button>}
  {(['outbound','inbound'] as const).map(direction=>{
   const rows=result?.[direction]??[],value=direction==='outbound'?out:back,chosen=value!==''?rows[Number(value)]:undefined;
   if(!rows.length)return null;
   return <div key={direction}><label>{direction==='outbound'?'Chiều đi':'Chiều về'}<select value={value} onChange={e=>choose(direction,e.target.value)}>
    <option value="">Chọn chuyến xe</option>{rows.map((v,i)=><option key={i} value={i} disabled={direction==='inbound'&&out!==''&&!!result?.outbound[Number(out)]&&result.outbound[Number(out)]!.leg.arrivalAt>v.leg.departureAt}>{v.leg.operator} · {v.leg.departureAt.replace('T',' ')} · {v.leg.fareVnd===null?'Chưa có giá':v.leg.fareVnd.toLocaleString('vi-VN')+' ₫/người'}</option>)}
   </select></label>{chosen&&<div><p>{chosen.leg.pickupName} — {chosen.leg.pickupAddress} → {chosen.leg.dropoffName} — {chosen.leg.dropoffAddress}</p>
    <p>{chosen.leg.departureAt.replace('T',' ')} → {chosen.leg.arrivalAt.replace('T',' ')} · {chosen.leg.fareVnd===null?'Giá chưa xác định':`Tổng nhóm: ${(chosen.leg.fareVnd*input.groupSize).toLocaleString('vi-VN')} ₫`}</p>
    <small>{chosen.status==='date_confirmed'?'Nguồn xác nhận theo ngày':'Lịch công bố, chưa xác nhận chuyến theo ngày'} · <a href={chosen.leg.sourceUrl} target="_blank" rel="noopener noreferrer">Nguồn</a> · Kiểm tra: {new Date(chosen.checkedAt).toLocaleDateString('vi-VN')}</small>
   </div>}</div>;
  })}
  {!loading&&!input.coach&&<a href="https://futabus.vn/lich-trinh" target="_blank" rel="noopener noreferrer">Tra cứu tại nhà xe</a>}
 </div>;
}
