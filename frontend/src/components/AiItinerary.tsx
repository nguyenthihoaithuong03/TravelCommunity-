import CoachSchedulePicker from './ai/CoachSchedulePicker';
import TravelPlanMap from './ai/TravelPlanMap';
import TravelPlacePicker from './ai/TravelPlacePicker';
import CommunityIcon from "./layout/CommunityIcon";
import PlaceCombobox from './ai/PlaceCombobox';
import { useEffect, useMemo, useRef, useState } from "react";
import axios from "axios";
import axiosClient from "../api/axiosClient";
import { calculatePlan, planDiff, validatePlan,  tripParticipants, type RoutePlace, type GroupInput, type GroupPlan } from "../../../shared/groupItinerary.mts";
import ItineraryTable from "./ai/ItineraryTable";
import ItineraryEditor from "./ai/ItineraryEditor";
import "../styles/aiItinerary.css";
const money = (v: number | null) => v === null ? "Ch\u01b0a x\u00e1c \u0111\u1ecbnh" : `${Math.round(v).toLocaleString("vi-VN")}\u0111`;
interface Chat { role: "user" | "assistant"; text: string; timestamp: string; revisionId: string }
interface Saved { plan: GroupPlan | null; revision: number; manualCount: number; chat: Chat[]; history: { versionId: string; snapshot: GroupPlan }[] }
interface Props { trip: { _id: string; destination: string; destinationPlace?: RoutePlace | undefined; startDate: string; endDate: string; budget: number; owner?:unknown; members: unknown[]; maxMembers: number }; onSaved: () => Promise<void>; canEdit?: boolean; hasActivities?: boolean; activitiesLoading?: boolean; standalone?:boolean; mapMode?:boolean; initialView?: "saved" }
const date = (value: string) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Ho_Chi_Minh", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(value));
export default function AiItinerary({ trip, onSaved, canEdit = true, hasActivities = false, activitiesLoading = false, mapMode=false, initialView, standalone=false }: Props) {
  useEffect(() => {
    if(window.location.hash === '#trip-ai') document.getElementById('trip-ai')?.scrollIntoView({block:'start'});
  }, []);
  const chatSection = useRef<HTMLElement>(null);
  const base = standalone ? "/trips/ai-draft" : `/trips/${trip._id}/ai-itinerary`;
  const [form, setForm] = useState<GroupInput>({ origin: "", destination: trip.destination, start: `${standalone?"":date(trip.startDate)}T07:00`, end: `${standalone?"":date(trip.endDate)}T20:00`, groupSize: trip.members.length + 1, adults: trip.members.length + 1, children: 0, budget: trip.budget || null, transport: "", style: "Tiết kiệm", interests: "", lodging: "", notes: "" });

  const [budgetPerPerson,setBudgetPerPerson] = useState(0);
  const destinationPlace=standalone?form.destinationPlace:trip.destinationPlace;
  const [provisionalCoach, setProvisionalCoach] = useState(false);
  const [otherTransport, setOtherTransport] = useState(false);
  const [showForm, setShowForm] = useState(mapMode);
  const [chosenPlaces,setChosenPlaces] = useState<RoutePlace[]>([]);
  const [focusedPlace,setFocusedPlace] = useState<RoutePlace | undefined>(undefined);
  const plannerMapRef = useRef<HTMLDivElement>(null);
  useEffect(()=>setFocusedPlace(undefined),[destinationPlace?.id]);
  const mapPoints = useMemo(() => [form.originPlace,destinationPlace,...chosenPlaces].filter((p):p is RoutePlace=>!!p),[form.originPlace,destinationPlace,chosenPlaces]);
  const [loaded, setLoaded] = useState<Saved | null>(null);
  const [current, setCurrent] = useState<GroupPlan | null>(null);
  const [pending, setPending] = useState<GroupPlan | null>(null);
  const [manual, setManual] = useState<GroupPlan | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [chat, setChat] = useState<Chat[]>([]);
  const [message, setMessage] = useState("");
  const [prompt, setPrompt] = useState("");
  const [scope, setScope] = useState("all");
  const [locked, setLocked] = useState<string[]>([]);
  const [pendingLocks, setPendingLocks] = useState<string[]>([]);
  const [busy, setBusy] = useState("");
  const [mode, setMode] = useState("append");
  const [confirmSave, setConfirmSave] = useState(false);
  const lock = useRef(false), requestId = useRef(crypto.randomUUID());
  const [reload, setReload] = useState(0);
  const [loadingSaved,setLoadingSaved]=useState(true);
  const tripStart = standalone?form.start.slice(0,10).split("T")[0]!:date(trip.startDate), tripEnd = standalone?form.end.slice(0,10).split("T")[0]!:date(trip.endDate);
  const participants=standalone?{groupSize:form.groupSize,adults:form.groupSize,children:0,budget:budgetPerPerson>0?budgetPerPerson*form.groupSize:null}:tripParticipants(trip);
  const effectiveInput = { ...form, ...participants, origin: form.originPlace?.name ?? form.origin, destination:destinationPlace?.name ?? trip.destination, destinationPlace:destinationPlace, start: `${tripStart}T${form.start.split("T")[1]??"07:00"}`, end: `${tripEnd}T${form.end.split("T")[1]??"20:00"}` };
  useEffect(() => {
    if(standalone){setLoaded({plan:null,revision:0,manualCount:0,chat:[],history:[]});setLoadingSaved(false);return;}
    const controller = new AbortController();
    setLoadingSaved(true);
    axiosClient.get<Saved>(base, { signal: controller.signal }).then(({ data }) => {
      if (!controller.signal.aborted) { setLoaded(data); setCurrent(data.plan); const addPlace = new URLSearchParams(window.location.search).get('place');
        setForm(previous => { const input = data.plan?.input ?? previous; return addPlace && /^osm-(node|way|relation)-[0-9]+$/.test(addPlace) ? {...input, selectedPlaceIds:[...new Set([...(input.selectedPlaceIds ?? []),addPlace])]} : input; }); setChat(data.chat); if (initialView === "saved" && data.plan) { setExpanded(true); setShowForm(false); } }
    }).catch(() => { if (!controller.signal.aborted) setMessage("Không thể tải lịch trình AI đã lưu. Bấm tải lại."); }).finally(()=>{if(!controller.signal.aborted)setLoadingSaved(false);});
    return () => controller.abort();
  }, [base, reload]);
  const visible = pending ?? current;
  const staleDates = (!standalone || !!visible) && (!destinationPlace || (!!visible && (visible.input.destinationPlace?.id !== destinationPlace.id)) || !!visible && (visible.input.start.slice(0, 10) !== tripStart || visible.input.end.slice(0, 10) !== tripEnd));
  const staleParticipants=!!visible && (visible.input.groupSize!==participants.groupSize || visible.input.children!==0 || visible.input.budget!==participants.budget);
  const resetSave = () => { requestId.current = crypto.randomUUID(); setConfirmSave(false); };
  const addChat = (role: Chat['role'], text: string, revisionId: string) => setChat(items => [...items, { role, text, revisionId, timestamp: new Date().toISOString() }].slice(-100));
  async function action(kind: "generate" | "revise" | "preview" | "save", priceDraft?: GroupPlan) {
    if (lock.current || !loaded) return;
    lock.current = true; setBusy(kind); setMessage("");
    try {
      if (kind === "save") {
        if (!visible || manual || (mode === 'replace' && !confirmSave)) return;
        await axiosClient.post(`${base}/save`, { plan: visible, chat, mode, confirm: true, baseRevision: loaded.revision, requestId: requestId.current });
        if(standalone){setExpanded(false);setPending(null);setCurrent(null);await onSaved();return;}
        setConfirmSave(false); setMessage("Đã lưu lịch trình. Đang đồng bộ dữ liệu…");
        const { data } = await axiosClient.get<Saved>(base);
        setLoaded(data); setCurrent(data.plan); setPending(null); setPendingLocks([]); setLocked(items => [...new Set([...items, ...pendingLocks])]); setMessage("Đã lưu lịch trình. Tải lại trang vẫn xem được."); resetSave();
        setExpanded(false); setShowForm(false);
        await onSaved();
      } else if (kind === "preview") {
        const { data } = await axiosClient.post<{ plan: GroupPlan }>(`${base}/preview`, { plan: priceDraft ?? manual });
        setPending(data.plan); setManual(null); resetSave(); setExpanded(true);
        setPendingLocks(current ? planDiff(current, data.plan).changed : []);
      } else {
        if (kind === "revise" && !prompt.trim()) return;
        const basis = pending ?? current;
        type Result = { pending?: false; plan: GroupPlan; revisionId: string } | { pending: true; completedBatches: number; totalBatches: number };
        const payload = kind === "generate" ? { input: { ...effectiveInput, departureTime: effectiveInput.start.slice(11), returnTime: effectiveInput.end.slice(11) } } : { plan: basis, message: prompt, scope, lockedIds: locked };
        let data: Result;
        do {
          data = (await axiosClient.post<Result>(`${base}/${kind}`, payload)).data;
          if (data.pending) {
            setMessage(`Đã tạo ${data.completedBatches}/${data.totalBatches} đợt. Đang tạo phần tiếp theo…`);
            await new Promise(resolve => setTimeout(resolve, 5100));
          }
        } while (data.pending);
        setMessage("");
        if (kind === "revise") {
          addChat("user", prompt, data.revisionId);
          const change = basis ? planDiff(basis, data.plan) : null;
          const changes=change ? [change.addedVisits && `Thêm ${change.addedVisits} điểm tham quan`,change.addedMeals && `thêm ${change.addedMeals} bữa ăn`,change.changedRestaurants && `đổi ${change.changedRestaurants} quán ăn`,change.rescheduled.length && `đổi giờ ${change.rescheduled.length} hoạt động`,change.relocated.length>change.changedRestaurants && `đổi ${change.relocated.length-change.changedRestaurants} địa điểm khác`,change.removed.length && `bỏ ${change.removed.length} hoạt động`,change.totalDelta!==0 && `chi phí ${change.totalDelta<0?'giảm':'tăng'} ${money(Math.abs(change.totalDelta))}`].filter(Boolean) : [];
          addChat('assistant',`${changes.length?changes.join('; '):'Đã cập nhật nội dung lịch trình'}. Bản nháp, chưa lưu.`,data.revisionId);
          setPrompt("");
        }
        setPending(data.plan); setPendingLocks([]); setScope('all'); resetSave(); setExpanded(true); setShowForm(false);
      }
    } catch (error) {

      const response = axios.isAxiosError(error)
        ? error.response
        : undefined;

      const data = response?.data as
        | { message?: unknown; code?: unknown }
        | undefined;

      const status = response?.status;

      const code =
        typeof data?.code === "string"
          ? data.code
          : "";

      const detail =
        typeof data?.message === "string"
          ? data.message
          : "Không thể xử lý yêu cầu.";

      setMessage(
        `${kind === "revise"
          ? "Chưa thể áp dụng yêu cầu chỉnh sửa"
          : "Không thể hoàn tất"
        }${status
          ? ` (HTTP ${status}${code ? `, ${code}` : ""})`
          : ""
        }: ${detail}`
      );
    } finally { lock.current = false; setBusy(""); }
  }
  function manualTotals() { if (!manual) return null; try { return calculatePlan(validatePlan(manual, date(trip.startDate), date(trip.endDate))); } catch { return null; } }
  const editedTotals = manualTotals();
  return <div className="ai-itinerary ai-travel-planner" id="trip-ai">
    <div className={`trip-itinerary-heading${mapMode && showForm ? " ai-planner-heading-compact" : ""}`}>
      <h2 hidden={mapMode && showForm}>{showForm ? "Tạo lịch trình bằng AI" : "Lịch trình"}</h2>
      {showForm && !mapMode && <button type="button" aria-label="Đóng form" onClick={() => setShowForm(false)}>×</button>}
      {canEdit && !showForm && <button type="button" className="trip-ai-launch" disabled={!!busy || !loaded} onClick={() => { if (visible && !mapMode) { setExpanded(true); requestAnimationFrame(() => chatSection.current?.scrollIntoView({block:"nearest"})); } else setShowForm(v => !v); }}>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><path d="m12 3 2.5 6.5L21 12l-6.5 2.5L12 21l-2.5-6.5L3 12l6.5-2.5ZM20 2v4m-2-2h4"/></svg>
        {visible && mapMode ? "Chỉnh thông tin hành trình" : visible ? "Điều chỉnh bằng AI" : "Tạo lịch trình bằng AI"}
      </button>}
    </div>
    {loaded && !loadingSaved && !activitiesLoading && !visible && !hasActivities && !showForm && !message && <div className="trip-itinerary-empty">
      <span className="trip-itinerary-empty-icon"><CommunityIcon name="calendar"/></span>
      <strong>Chưa có lịch trình</strong>
      <p>{canEdit ? "Lên kế hoạch cho chuyến đi của bạn cùng AI." : "Lịch trình chưa được cập nhật."}</p>
    </div>}
    {loadingSaved && <p role="status">Đang tải lịch trình…</p>}
    {!loaded && !loadingSaved && <><p role="status">Chưa tải được dữ liệu lịch trình.</p><button type="button" onClick={() => { setMessage(""); setReload(v => v + 1); }}>Tải lại</button></>}
    
    {canEdit && showForm && (!visible || expanded || mapMode) && <>
    <div className="ai-travel-workspace"><form className="ai-create-form" onSubmit={e => { e.preventDefault(); void action("generate"); }}>
      <fieldset disabled={!!busy || !!manual || loadingSaved || !loaded}>
        <div className="ai-field ai-field-origin"><span className="ai-field-symbol" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="m3 11 18-8-8 18-2-8-8-2Z"/></svg></span><PlaceCombobox compact base={base} kind="origin" label="Nơi đi" placeholder="Tìm địa điểm khởi hành..." value={form.originPlace} onChange={selected=>setForm(previous=>({...previous,origin:selected?.name ?? '',originPlace:selected,coach:undefined}))}/></div>
        {standalone?<div className="ai-field ai-field-destination"><span className="ai-field-symbol"><CommunityIcon name="pin"/></span><PlaceCombobox compact base="/trips" kind="destination" label="Nơi đến" placeholder="Chọn điểm đến..." value={destinationPlace} onChange={place=>{setForm(p=>({...p,destination:place?.name??'',destinationPlace:place,selectedPlaceIds:[],coach:undefined}));setChosenPlaces([]);}}/></div>:<label className="ai-field ai-field-destination"><span className="ai-field-symbol"><CommunityIcon name="pin"/></span><span>Nơi đến<input readOnly value={destinationPlace?.name || trip.destination}/></span></label>}
        <div className="ai-create-times"><label className="ai-field ai-field-date"><span className="ai-field-symbol"><CommunityIcon name="calendar"/></span><span>Ngày đi<input type="date" required readOnly={!standalone} value={tripStart} onChange={e=>setForm(p=>({...p,start:`${e.target.value}T${p.start.split("T")[1]||"07:00"}`,coach:undefined}))}/></span></label><label className="ai-field ai-field-date"><span className="ai-field-symbol"><CommunityIcon name="calendar"/></span><span>Ngày về<input type="date" required readOnly={!standalone} min={tripStart} value={tripEnd} onChange={e=>setForm(p=>({...p,end:`${e.target.value}T${p.end.split("T")[1]||"20:00"}`,coach:undefined}))}/></span></label></div>
        <label className="ai-field"><span className="ai-field-symbol" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><circle cx="9" cy="7" r="3"/><path d="M3 21v-3a6 6 0 0 1 12 0v3M16 4a3 3 0 0 1 0 6m2 4a5 5 0 0 1 3 5v2"/></svg></span><span>Số người{standalone?<span className="ai-people-stepper"><button type="button" aria-label="Giảm số người" disabled={form.groupSize<=1} onClick={()=>setForm(p=>({...p,groupSize:Math.max(1,p.groupSize-1),adults:Math.max(1,p.groupSize-1),coach:undefined}))}>−</button><input aria-label="Số người" type="number" min="1" max="100" required value={form.groupSize} onChange={e=>{const n=Math.max(1,Math.min(100,Number(e.target.value)||1));setForm(p=>({...p,groupSize:n,adults:n,children:0,coach:undefined}));}}/><button type="button" aria-label="Tăng số người" disabled={form.groupSize>=100} onClick={()=>setForm(p=>({...p,groupSize:Math.min(100,p.groupSize+1),adults:Math.min(100,p.groupSize+1),coach:undefined}))}>+</button></span>:<input readOnly value={participants.groupSize}/>}</span></label><label className="ai-field"><span className="ai-field-symbol" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><rect x="3" y="5" width="18" height="15" rx="3"/><path d="M3 8h18m0 5h-6v4h6"/></svg></span><span>Chi phí/người{standalone?<input type="text" inputMode="numeric" value={budgetPerPerson?budgetPerPerson.toLocaleString("vi-VN"):""} placeholder="VND / người" onChange={e=>setBudgetPerPerson(Math.min(1000000000000,Number(e.target.value.replace(/[^0-9]/g,""))))}/>:<input readOnly value={money(participants.budget)}/>}</span></label>
        {!standalone && !destinationPlace && <p role="alert">Hãy sửa chuyến đi và chọn điểm đến trước khi tạo lịch trình.</p>}
        <label className="ai-field"><span className="ai-field-symbol" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><rect x="4" y="3" width="16" height="15" rx="3"/><path d="M4 11h16M7 18v3m10-3v3M8 15h1m6 0h1"/></svg></span><span>Phương tiện<select required value={otherTransport || (!!form.transport && !['Xe máy','Ô tô','Xe khách'].includes(form.transport)) ? 'Khác' : form.transport} onChange={e=>{const v=e.target.value;setOtherTransport(v==='Khác');setForm(p=>({...p,transport:v==='Khác'?'':v,coach:undefined}));}}><option value="">Chọn phương tiện</option>{['Xe máy','Ô tô','Xe khách','Khác'].map(v=><option key={v}>{v}</option>)}</select></span></label>
        <label className="ai-field ai-field-interests"><span className="ai-field-symbol"><CommunityIcon name="heart"/></span><span>Sở thích<textarea rows={3} maxLength={500} placeholder="Ví dụ: thích biển, ăn hải sản, chụp ảnh..." value={form.interests} onChange={e=>setForm(p=>({...p,interests:e.target.value}))}/></span></label>
        {(otherTransport || (!!form.transport && !['Xe máy','Ô tô','Xe khách'].includes(form.transport))) && <label>Phương tiện khác<input required maxLength={500} value={form.transport} onChange={e=>setForm({...form,transport:e.target.value})}/></label>}
        {/xe khách|coach|bus/i.test(form.transport) && <>
          <CoachSchedulePicker base={base} input={effectiveInput} onSelect={coach=>setForm(v=>({...v,coach}))}/>
          {!form.coach&&<label className="ai-planner-coach-consent"><input type="checkbox" checked={provisionalCoach} onChange={e=>setProvisionalCoach(e.target.checked)}/>Tạo lịch trình dự kiến, vận tải chưa xác minh</label>}
        </>}
        <details className="ai-extra-options"><summary>Giờ đi/về và yêu cầu thêm</summary><div className="ai-create-times">
          <label>Giờ xuất phát<input type="time" required value={(form.start.split("T")[1]||"07:00")} onChange={e=>setForm({...form,start:`${tripStart}T${e.target.value}`,coach:undefined})}/></label>
          <label>Giờ về dự kiến<input type="time" required value={(form.end.split("T")[1]||"20:00")} onChange={e=>setForm({...form,end:`${tripEnd}T${e.target.value}`,coach:undefined})}/></label>
        </div>
        <label><span>Yêu cầu thêm <small>Không bắt buộc</small></span><textarea rows={3} maxLength={1000} placeholder="Nhập mong muốn của bạn về chuyến đi..." value={form.notes} onChange={e=>setForm({...form,notes:e.target.value})}/></label></details>

        {effectiveInput.end <= effectiveInput.start && <p role="alert">Giờ kết thúc phải sau giờ khởi hành.</p>}
        <button className="ai-create-submit" type="submit" disabled={!tripStart || !tripEnd || !form.originPlace || !destinationPlace || !form.transport.trim() || (/xe khách|coach|bus/i.test(form.transport) && !form.coach && !provisionalCoach) || effectiveInput.end <= effectiveInput.start}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><path d="m12 3 2.5 6.5L21 12l-6.5 2.5L12 21l-2.5-6.5L3 12l6.5-2.5Z"/></svg>
          {busy === 'generate' ? 'Đang tạo lịch trình...' : 'Tạo lịch trình'}
        </button>
      </fieldset>
    </form><div className="ai-planner-map-column" ref={plannerMapRef}><TravelPlanMap points={mapPoints} focus={focusedPlace}/></div>
    {destinationPlace && <TravelPlacePicker key={`${destinationPlace.id}:${destinationPlace.latitude}:${destinationPlace.longitude}`} destination={destinationPlace} selected={form.selectedPlaceIds ?? []} disabled={!!busy || !!manual || loadingSaved || !loaded} onChange={(ids,places)=>{setForm(previous=>({...previous,selectedPlaceIds:ids}));setChosenPlaces(places);}} onFocus={place=>{setFocusedPlace(place);plannerMapRef.current?.scrollIntoView({behavior:"smooth",block:"nearest"});}}/>}</div>
    </>}
    {message && (!visible || expanded || !!busy) && <p role="status">{message}</p>}
    {staleDates && (!visible || expanded) && <p role="alert">Ngày Trip đã thay đổi. Hãy tạo lại lịch trình theo ngày mới trước khi chỉnh sửa hoặc lưu.</p>}
    {staleParticipants && expanded && <p role="status">Thành viên/ngân sách đã thay đổi. Hãy cập nhật toàn bộ lịch trình trước khi lưu.</p>}
    {busy && <p role="status" aria-live="polite">Đang xử lý, vui lòng chờ…</p>}
    {visible && <section className={expanded ? 'ai-preview' : 'ai-preview ai-preview-collapsed'}>
      {!expanded && <p><strong>{visible.input.destination}</strong> · {visible.input.groupSize} người · {visible.input.start.slice(0,10)} – {visible.input.end.slice(0,10)}</p>}
      {!expanded && <button type="button" aria-expanded={false} onClick={() => setExpanded(true)}>Xem lịch trình</button>}
      {expanded && <><button type="button" onClick={()=>setExpanded(false)}>Thu gọn tất cả</button><ItineraryTable plan={visible} /></>}
      {expanded && <TravelPlanMap points={[visible.input.originPlace,visible.input.destinationPlace,...visible.activities.flatMap(activity=>activity.place?[activity.place]:[])].filter((p):p is RoutePlace=>!!p)}/>}
    {expanded && canEdit && <div className="ai-preview-actions" aria-label="Lưu lịch trình">
      {!!loaded?.manualCount && <details className="ai-save-options"><summary>Tùy chọn lưu</summary><p>{loaded.manualCount} hoạt động thủ công hiện có.</p>
      <select disabled={!!busy} value={mode} onChange={e => { setMode(e.target.value); resetSave(); }}><option value="append">Thêm phần AI, giữ lịch trình thủ công</option><option value="replace">Thay thế lịch trình thủ công (ẩn các hoạt động cũ)</option></select>
      {mode === "replace" && <label className="ai-itinerary-confirm"><input type="checkbox" disabled={!!busy} checked={confirmSave} onChange={e => setConfirmSave(e.target.checked)} />{mode === 'replace' ? 'Tôi xác nhận ẩn lịch trình thủ công cũ và lưu phiên bản AI này.' : 'Tôi xác nhận lưu phiên bản AI này và giữ lịch trình thủ công.'}</label>}</details>}
      <button type="button" disabled={!!busy || !!manual || (mode === 'replace' && !confirmSave) || staleDates || staleParticipants} onClick={() => void action('save')}>Lưu lịch trình</button>
      <button type="button" disabled={!!busy} onClick={() => { setPending(null); setManual(null); setPendingLocks([]); setCurrent(loaded?.plan ?? null); setChat(loaded?.chat ?? []); setLocked([]); setScope('all'); setPrompt(''); setMessage(''); setMode('append'); setExpanded(false); setShowForm(!loaded?.plan); if (loaded?.plan) setForm(loaded.plan.input); resetSave(); }}>Xóa thay đổi</button>

    </div>}
      {expanded && canEdit && <div className="ai-toolbar">
        <button type="button" disabled={!!busy || !!manual || staleDates} onClick={() => setManual(structuredClone(visible))}>Chỉnh sửa</button>
      </div>}
      {expanded && canEdit && !!loaded?.history.length && <label>Khôi phục bản đã lưu trước (xem trước, chưa ghi DB)<select defaultValue="" disabled={!!busy} onChange={e => { const h = loaded.history.find(h => h.versionId === e.target.value); if (h) { setPending(h.snapshot); resetSave(); } }}><option value="">Chọn phiên bản</option>{loaded.history.map(h => <option key={h.versionId} value={h.versionId}>Phiên bản {h.versionId}</option>)}</select></label>}
    </section>}
    {expanded && manual && canEdit && <section><h3>Bản sửa thủ công — chưa áp dụng</h3><fieldset disabled={!!busy}><ItineraryEditor plan={manual} onChange={setManual} /></fieldset>
      <p>{editedTotals ? `Tổng mới: ${money(editedTotals.total)} · Bình quân ${money(editedTotals.perPerson)} · Chưa có giá: ${editedTotals.unknown}` : 'Bản sửa chưa hợp lệ; áp dụng để xem lỗi cụ thể.'}</p>
      <button type="button" disabled={!!busy} onClick={() => void action('preview')}>Áp dụng bản sửa</button><button type="button" disabled={!!busy} onClick={() => setManual(null)}>Hủy sửa thủ công</button>
    </section>}
    {expanded && visible && canEdit && <section ref={chatSection}><h3>Trợ lý AI chỉnh sửa lịch trình</h3>
      <div className="ai-chat-log" aria-live="polite">{chat.map((item,index) => <p key={index} className={`ai-chat-${item.role}`}><strong>{item.role === 'user' ? 'Bạn' : 'Gemini / kết quả kiểm tra'}:</strong> {item.text}</p>)}</div>
      <form onSubmit={e => { e.preventDefault(); void action('revise'); }}><fieldset disabled={!!busy || !!manual || staleDates}>
        <label>Phạm vi sửa<select value={scope} onChange={e => setScope(e.target.value)}><option value="all">Toàn chuyến (khách sạn/số người/di chuyển phụ thuộc)</option>{[...new Set(visible.activities.map(a => a.start.slice(0,10)))].map(day => <option key={day}>{day}</option>)}</select></label>
        {!!locked.length && <button type="button" onClick={() => setLocked([])}>Cho phép AI sửa các mục đã khóa</button>}
        <label>Yêu cầu chỉnh sửa<textarea required maxLength={2000} value={prompt} onChange={e => setPrompt(e.target.value)} placeholder="Ví dụ: giảm lịch trình ngày 2, đổi phương án phòng…" /></label>
        <button type="submit">{busy === 'revise' ? 'Gemini đang sửa…' : 'Gửi yêu cầu'}</button>
      </fieldset></form>
    </section>}

  </div>;
}
