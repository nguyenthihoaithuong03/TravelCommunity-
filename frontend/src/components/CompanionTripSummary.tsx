import PerPerson from "./PerPerson";
import {Link} from 'react-router-dom';
import {useLanguage} from '../contexts/LanguageContext';
import TranslatedText from './TranslatedText';
import CommunityIcon from './layout/CommunityIcon';
import {companionTripStatus,type CompanionTripSummaryData} from './companionTripStatus';
import '../styles/companionPost.css';
export default function CompanionTripSummary({trip}:{trip:CompanionTripSummaryData}) {
 const {language}=useLanguage(),vi=language==='vi',locale=vi?'vi-VN':'en-US';
 const {count,remaining,state}=companionTripStatus(trip);
 const labels:Record<string,string>={open:vi?`Còn ${remaining} chỗ`:`${remaining} spots left`,full:vi?'Đã đủ thành viên':'Full',expired:vi?'Đã hết hạn':'Expired',completed:vi?'Đã kết thúc':'Completed',cancelled:vi?'Đã hủy':'Cancelled',closed:vi?'Đã đóng đăng ký':'Registration closed'};
 const date=(value:string)=>new Date(value).toLocaleDateString(locale,{day:'numeric',month:'short'});
 return <section className="companion-trip-summary soft-trip-summary">
  <div className="soft-trip-heading"><h3><TranslatedText text={trip.title}/></h3><span className={`soft-trip-status ${state==='open'?'is-open':''}`}>{labels[state]}</span></div>
  <div className="soft-trip-meta">
   <span><CommunityIcon name="pin"/><TranslatedText text={trip.destination}/></span>
   <span><CommunityIcon name="calendar"/>{date(trip.startDate)} – {date(trip.endDate)}</span>
   <span><CommunityIcon name="users"/>{count}/{trip.maxMembers} {vi?'thành viên':'members'}</span>
  </div>
  <div className="soft-trip-footer"><div><span className="soft-trip-budget-label">{vi?'Chi phí dự kiến':'Estimated cost'}</span><strong>{trip.budget>0?new Intl.NumberFormat(locale,{style:'currency',currency:'VND',maximumFractionDigits:0}).format(trip.budget):vi?'Chưa cập nhật':'Not specified'}{trip.budget>0&&<PerPerson/>}</strong></div><Link to={`/trips/${trip._id}`}>{vi?'Xem chuyến đi':'View trip'}</Link></div>
 </section>;
}
