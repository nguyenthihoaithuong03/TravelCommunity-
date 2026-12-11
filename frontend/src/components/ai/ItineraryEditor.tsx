import type { GroupPlan, PlanActivity, PlanCost, PlanRoom } from "../../../../shared/groupItinerary.mts";
export default function ItineraryEditor({ plan, onChange }: { plan: GroupPlan; onChange: (plan: GroupPlan) => void }) {
  const activity = (id: string, change: Partial<PlanActivity>) => onChange({ ...plan, activities: plan.activities.map(a => a.id === id ? { ...a, ...change } : a) });
  const cost = (id: string, change: Partial<PlanCost>) => onChange({ ...plan, costs: plan.costs.map(c => c.id === id ? { ...c, ...change } : c) });
  const room = (hotel: string, index: number, change: Partial<PlanRoom>) => onChange({ ...plan, accommodations: plan.accommodations.map(h => h.id === hotel ? { ...h, rooms: h.rooms.map((r, i) => i === index ? { ...r, ...change } : r) } : h) });
  return <div className="ai-manual-editor">
    <p>Thay đổi được kiểm tra khi bấm “Áp dụng bản sửa”. Giá trống = chưa xác định; không nhập 0 nếu chưa biết giá. Khi đổi số người, điều chỉnh cả phân bổ phòng và số xe.</p>
    <div className="ai-itinerary-row"><label>Số thành viên<input readOnly value={plan.input.groupSize}/></label><label>Ngân sách nhóm<input readOnly value={plan.input.budget??''}/></label></div>
    {plan.activities.map(a => <article key={a.id}>
      <h4>{a.title}</h4>
      {([['start', 'Bắt đầu'], ['end', 'Kết thúc'], ['title', 'Tên hoạt động'], ['location', 'Địa điểm'], ['description', 'Mô tả'], ['details', 'Món ăn / phương tiện / ghi chú']] as const).map(([key, label]) => <label key={key}>{label}<input type={key === "start" || key === "end" ? "datetime-local" : "text"} value={a[key]} onChange={e => activity(a.id, { [key]: e.target.value })} /></label>)}
      <label>Loại hoạt động<select value={a.kind} onChange={e => activity(a.id, { kind: e.target.value as PlanActivity["kind"] })}>{Object.entries({ food: "Ăn uống", sightseeing: "Tham quan", transport: "Di chuyển", other: "Khác", rest: "Nghỉ ngơi", checkin: "Nhận phòng", checkout: "Trả phòng" }).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
      <label>Lưu trú liên quan<select value={a.accommodationId} onChange={e => activity(a.id, { accommodationId: e.target.value })}><option value="">Không có</option>{plan.accommodations.map(h => <option key={h.id} value={h.id}>{h.name}</option>)}</select></label>
      {plan.costs.filter(c => c.activityId === a.id).map(c => <fieldset key={c.id}><legend>Khoản chi</legend>
        <label>Nội dung<input value={c.label} onChange={e => cost(c.id, { label: e.target.value })} /></label>
        <label>Nhóm chi phí<select value={c.category} onChange={e => cost(c.id, { category: e.target.value as PlanCost["category"] })}>{['food','sightseeing','transport','other'].map(k => <option key={k}>{k}</option>)}</select></label>
        <label>Cách tính<select value={c.unitType} onChange={e => cost(c.id, { unitType: e.target.value as PlanCost["unitType"] })}>{Object.entries({ person: "Theo người (tự cập nhật số người)", adult: "Theo người lớn", child: "Theo trẻ em", shared: "Dùng chung / suất / món", vehicle: "Theo xe" }).map(([k,v]) => <option key={k} value={k}>{v}</option>)}</select></label>
        <div className="ai-itinerary-row"><label>Đơn giá (trống = chưa biết)<input type="number" min={0} value={c.unitPrice ?? ""} onChange={e => cost(c.id, { unitPrice: e.target.value === "" ? null : Number(e.target.value) })} /></label><label>Số lượng (cho khoản chung/xe)<input type="number" min={1} value={c.quantity} onChange={e => cost(c.id, { quantity: Number(e.target.value) })} /></label><label>Sức chứa xe<input type="number" min={0} value={c.capacity} onChange={e => cost(c.id, { capacity: Number(e.target.value) })} /></label></div>
        <label className="ai-itinerary-confirm"><input type="checkbox" checked={c.included} onChange={e => cost(c.id, { included: e.target.checked })} />Bữa ăn đã bao gồm trong lưu trú</label>
        <button type="button" onClick={() => onChange({ ...plan, costs: plan.costs.filter(item => item.id !== c.id) })}>Xóa khoản chi</button>
      </fieldset>)}
      <button type="button" onClick={() => onChange({ ...plan, costs: [...plan.costs, { id: crypto.randomUUID(), activityId: a.id, category: ["food", "sightseeing", "transport", "other"].includes(a.kind) ? a.kind as PlanCost["category"] : "other", label: "Khoản chi", unitType: "shared", unitPrice: null, quantity: 1, capacity: 0, included: false }] })}>Thêm khoản chi</button>
      <button type="button" onClick={() => onChange({ ...plan, activities: plan.activities.filter(item => item.id !== a.id), costs: plan.costs.filter(c => c.activityId !== a.id) })}>Xóa hoạt động</button>
    </article>)}
    <button type="button" onClick={() => onChange({ ...plan, activities: [...plan.activities, { id: crypto.randomUUID(), start: plan.input.start, end: plan.input.end, title: "Hoạt động mới", location: plan.input.destination, kind: "rest", description: "", details: "", accommodationId: "" }] })}>Thêm hoạt động</button>
    <h3>Lưu trú và phòng</h3>
    {plan.accommodations.map(h => <article key={h.id}>
      {([['name','Tên/khu vực lưu trú'],['address','Địa chỉ'],['area','Khu vực'],['checkIn','Nhận phòng'],['checkOut','Trả phòng']] as const).map(([key,label]) => <label key={key}>{label}<input type={key === "checkIn" || key === "checkOut" ? "datetime-local" : "text"} value={h[key]} onChange={e => onChange({ ...plan, accommodations: plan.accommodations.map(item => item.id === h.id ? { ...item, [key]: e.target.value } : item) })} /></label>)}
      <label className="ai-itinerary-confirm"><input type="checkbox" checked={h.breakfastIncluded} onChange={e => onChange({ ...plan, accommodations: plan.accommodations.map(item => item.id === h.id ? { ...item, breakfastIncluded: e.target.checked } : item) })} />Ăn sáng đã bao gồm (cần xác minh)</label>
      {h.rooms.map((r, i) => <fieldset key={i}><legend>Loại phòng {i + 1}</legend>
        <label>Tên phòng<input value={r.name} onChange={e => room(h.id, i, { name: e.target.value })} /></label>
        {([['capacity','Sức chứa/phòng'],['quantity','Số phòng'],['guests','Tổng người phân bổ loại phòng này'],['nightlyPrice','Giá/phòng/đêm (trống = chưa biết)']] as const).map(([key,label]) => <label key={key}>{label}<input type="number" min={0} value={r[key] ?? ""} onChange={e => room(h.id, i, { [key]: key === "nightlyPrice" && e.target.value === "" ? null : Number(e.target.value) })} /></label>)}
        <button type="button" onClick={() => onChange({ ...plan, accommodations: plan.accommodations.map(item => item.id === h.id ? { ...item, rooms: item.rooms.filter((_, index) => index !== i) } : item) })}>Xóa loại phòng</button>
      </fieldset>)}
      <button type="button" onClick={() => onChange({ ...plan, accommodations: plan.accommodations.map(item => item.id === h.id ? { ...item, rooms: [...item.rooms, { name: "Phòng", capacity: 2, quantity: 1, guests: 1, nightlyPrice: null }] } : item) })}>Thêm loại phòng</button>
      <button type="button" onClick={() => onChange({ ...plan, accommodations: plan.accommodations.filter(item => item.id !== h.id), activities: plan.activities.filter(a => a.accommodationId !== h.id) })}>Xóa phương án lưu trú</button>
    </article>)}
    <button type="button" onClick={() => onChange({ ...plan, accommodations: [...plan.accommodations, { id: crypto.randomUUID(), name: "Lưu trú cần xác minh", area: plan.input.destination, address: "", checkIn: plan.input.start, checkOut: plan.input.end, rooms: [{ name: "Phòng", capacity: 2, quantity: Math.ceil(plan.input.groupSize / 2), guests: plan.input.groupSize, nightlyPrice: null }], breakfastIncluded: false }] })}>Thêm lưu trú (cần thêm hoạt động nhận/trả phòng tương ứng)</button>
  </div>;
}
