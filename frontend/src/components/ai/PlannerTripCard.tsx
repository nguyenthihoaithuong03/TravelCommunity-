import CommunityIcon from '../layout/CommunityIcon';
type Trip = { title:string; coverImageUrl?:string; startDate:string; endDate:string; budget:number; status:string };
const date=(value:string)=>new Date(value).toLocaleDateString('vi-VN',{timeZone:'Asia/Ho_Chi_Minh'});
const day=(value:string)=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Ho_Chi_Minh',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(value));
export default function PlannerTripCard({trip,people,saved,onOpen}:{trip:Trip;people:number;saved:boolean;onOpen:()=>void}) {
 const days=Math.max(1,Math.round((Date.parse(day(trip.endDate))-Date.parse(day(trip.startDate)))/86400000)+1);
 return <article className="ai-journey-card">
  <div className="ai-journey-image">{trip.coverImageUrl?<img src={trip.coverImageUrl} alt={trip.title} loading="lazy"/>:<CommunityIcon name="map"/>}
   <span className={`ai-journey-badge ${saved?'is-saved':'is-empty'}`}>{saved?'Đã có lịch trình':'Chưa có lịch trình'}</span>
  </div>
  <div className="ai-journey-body"><h3 title={trip.title}>{trip.title}</h3>
   <p>{date(trip.startDate)} – {date(trip.endDate)}</p><p>{people} người · {days} ngày</p>
   <p>{trip.budget>0?`${trip.budget.toLocaleString('vi-VN')} ₫ / người`:'Chưa xác định'}</p>
   <button type="button" className={saved?'is-saved':'is-empty'} disabled={!saved&&!['planning','ongoing'].includes(trip.status)} onClick={onOpen}>{saved?'Xem lịch trình':'Tạo lịch trình'}</button>
  </div>
 </article>;
}
