import { calculatePlan, nightsBetween, quantities, type GroupPlan, type PlaceEvidence, type PriceEvidence } from "../../../../shared/groupItinerary.mts";
const money = (v: number | null) => v === null ? "Chưa xác định" : `${Math.round(v).toLocaleString("vi-VN")}đ`;
const brief = (value: string) => value.length > 140 ? `${value.slice(0,137)}…` : value;
function PlaceSource({ place }: { place: PlaceEvidence | undefined }) {
  if (!place) return null;
  return <div><p>{place.address}</p>
    <a href={place.sourceUrl} title={`Đối chiếu ${new Date(place.checkedAt).toLocaleString('vi-VN')} · ${place.latitude}, ${place.longitude}`} target="_blank" rel="noopener noreferrer">Bản đồ · © OpenStreetMap</a></div>;
}
function PriceSource({ evidence }: { evidence: PriceEvidence | undefined }) {
  return <small title={evidence?.basis}>{evidence ? { verified: 'Đã xác minh', estimated: 'Ước tính', unknown: 'Chưa xác định' }[evidence.status] : 'Chưa xác định'}
    {evidence?.sourceUrl && <a href={evidence.sourceUrl} target="_blank" rel="noopener noreferrer">Nguồn giá</a>}
    {evidence?.checkedAt && ` · ${new Date(evidence.checkedAt).toLocaleString('vi-VN')}`}</small>;
}
export default function ItineraryTable({ plan, onPriceChange }: { plan: GroupPlan; onPriceChange?: (plan: GroupPlan) => void }) {
  const priceInput = (value: number | null, update: (draft: GroupPlan, value: number | null) => void) => onPriceChange && <input key={String(value)} aria-label="Đơn giá dự toán (VND)" placeholder="Nhập đơn giá (VND)" type="number" min="0" max="1000000000000" step="1" defaultValue={value ?? ""} onBlur={e => { if (!e.currentTarget.validity.valid) return; const next = e.target.value === "" ? null : Number(e.target.value); if (next === value) return; const draft = structuredClone(plan); update(draft, next); onPriceChange(draft); }} />;
  const totals = calculatePlan(plan);
  const hasPrices = plan.costs.some(c => c.unitPrice !== null) || plan.accommodations.some(h => h.rooms.some(r => r.nightlyPrice !== null));
  const days = Array.from({ length: nightsBetween(plan.input.start, plan.input.end) + 1 }, (_, index) => new Date(Date.parse(plan.input.start.slice(0, 10)) + index * 86400000).toISOString().slice(0, 10));
  return <>
    {days.map((day, index) => <details key={day} open className="ai-day-accordion">
      <summary>Ngày {index + 1} · {day.split("-").reverse().join("/")}</summary>
      <div className="ai-table-scroll"><table className="ai-plan-table">
        <thead><tr><th>Thời gian</th><th>Địa điểm và hoạt động</th><th>Chi phí dự kiến</th></tr></thead>
        <tbody>{plan.activities.filter(a => a.start.startsWith(day)).map(a => {
          const hotel = plan.accommodations.find(h => h.id === a.accommodationId);
          const costs = plan.costs.filter(c => c.activityId === a.id);
          const unknown = costs.some(c => c.unitPrice === null) || (a.kind === "checkin" && hotel?.rooms.some(r => r.nightlyPrice === null));
          const noPrice = unknown && !costs.some(c => c.unitPrice !== null) && !(a.kind === 'checkin' && hotel?.rooms.some(r => r.nightlyPrice !== null));
          const position=plan.activities.findIndex(item=>item.id===a.id);
          const from=position===0 ? plan.input.origin : plan.activities.slice(0,position).reverse().find(item=>item.place)?.place?.name;
          const to=position===plan.activities.length-1 ? plan.input.origin : plan.activities.slice(position+1).find(item=>item.place)?.place?.name;
          const coach=plan.input.coach?.[position===0?'outbound':'inbound'];
          return <tr key={a.id}>
            <td>{a.start.slice(11)} – {a.end.slice(11)}{a.end.slice(0, 10) !== day && <small>Đến ngày {a.end.slice(0, 10)}</small>}</td>
            <td>{a.kind === 'transport' ? <>
              <strong>{coach ? `Xe khách ${coach.operator}` : plan.input.transport}</strong>
              {coach ? <><p>{coach.pickupName} → {coach.dropoffName}</p><small>Đón: {coach.pickupAddress}<br/>Trả: {coach.dropoffAddress}</small>{coach.sourceUrl && <a href={coach.sourceUrl} target="_blank" rel="noopener noreferrer">Nguồn lịch xe</a>}</> : <p>Điểm đi → đến (dự kiến): {from ?? 'Chưa xác định'} → {position===0 ? plan.input.destination : to ?? 'Chưa xác định'}</p>}
            </> : <>
              <strong>{a.place?.name ?? hotel?.place?.name ?? a.location}</strong>
              <PlaceSource place={a.place ?? hotel?.place} />
              {!a.place && !hotel?.place && hotel?.address && <p>{hotel.address}</p>}
              {a.kind === 'food' ? <><p>{Number(a.start.slice(11,13))<10?'Bữa sáng':Number(a.start.slice(11,13))<16?'Bữa trưa':'Bữa tối'} · {plan.input.groupSize} người.</p><small>Món chuyên bán: chưa có dữ liệu xác minh.</small></> : <p title={a.description}>{brief(a.title || a.description)}</p>}
            </>}
              {hotel && a.kind === 'checkin' && <div><p>Nhận phòng: {hotel.checkIn.replace("T", " ")} · Trả phòng: {hotel.checkOut.replace("T", " ")}</p>
                {hotel.rooms.map((r, i) => <p key={i}>{r.name}: {r.quantity} phòng × tối đa {r.capacity} người/phòng; phân bổ {r.guests} người · {nightsBetween(hotel.checkIn, hotel.checkOut)} đêm</p>)}
                </div>}
            </td>
            <td>{a.kind === 'food' ? <div>
              {costs.filter(c=>c.unitPrice!==null).map(c=><p key={c.id} title={c.priceEvidence?.basis}>{money(c.unitPrice)} × {quantities(c,plan.input)} {{person:'người',adult:'người lớn',child:'trẻ em',shared:'bữa',vehicle:'xe'}[c.unitType]} = <strong>{money(totals.costTotals[c.id]??null)}</strong></p>)}
              <p>{unknown ? 'Tạm tính' : 'Tổng dự kiến'}: <strong>{money(noPrice ? null : totals.activityTotals[a.id] ?? null)}</strong></p>
              <p>Bình quân: {money(noPrice ? null : (totals.activityTotals[a.id] ?? 0) / plan.input.groupSize)}/người</p>
              {unknown && <small>Ngân sách bữa ăn chưa đầy đủ.</small>}
              {costs.some(c=>c.priceEvidence?.status==='estimated') && <small>Ước tính</small>}
              {onPriceChange && <label>Ngân sách cả bữa (VND)
                {priceInput(noPrice ? null : totals.activityTotals[a.id] ?? null, (draft, value) => {
                  const existing = draft.costs.find(c=>c.activityId===a.id);
                  if (!existing) return;
                  draft.costs = draft.costs.filter(c=>c.activityId!==a.id || c.id===existing.id);
                  Object.assign(existing, { category:'food', label:'Ngân sách cả bữa gồm đồ uống', unitType:'shared', quantity:1, capacity:0, unitPrice:value, included:false });
                })}
              </label>}
            </div> : costs.map(c => {
              const unit = {person:'người',adult:'người lớn',child:'trẻ em',vehicle:'xe',shared:'khoản'}[c.unitType];

return (
  <div key={c.id}>
    <p>
      {c.label}:{" "}
      {c.unitPrice === null ? (
        "Chưa xác định"
      ) : a.kind === "sightseeing" && c.unitPrice === 0 ? (
        <strong>Free (Miễn phí)</strong>
      ) : (
        <>
          {money(c.unitPrice)}/{unit}
          {" × "}
          {quantities(c, plan.input)} {unit}
          {" = "}
          <strong>
            {money(totals.costTotals[c.id] ?? null)}
          </strong>
        </>
      )}

      {c.included && " (đã bao gồm)"}
    </p>

    {priceInput(c.unitPrice, (draft, value) => {                          
      draft.costs.find(item => item.id === c.id)!.unitPrice = value;
    })}

    {c.unitPrice !== null && (
      <PriceSource evidence={c.priceEvidence} />
    )}
  </div>
);
            })}
              {hotel && a.kind === "checkin" && hotel.rooms.map((r, i) => <div key={i}><p>{r.nightlyPrice === null ? "Chưa có đơn giá phòng" : <>{money(r.nightlyPrice)}/phòng/đêm × {r.quantity} phòng × {nightsBetween(hotel.checkIn, hotel.checkOut)} đêm = <strong>{money(totals.roomTotals[hotel.id]?.[i] ?? null)}</strong></>}</p>{priceInput(r.nightlyPrice, (draft, value) => { draft.accommodations.find(h => h.id === hotel.id)!.rooms[i]!.nightlyPrice = value; })}{r.nightlyPrice !== null && <PriceSource evidence={r.priceEvidence} />}</div>)}
              {a.kind !== 'food' && a.kind !== 'transport' && (costs.length > 1 || a.kind === 'checkin') && <strong>{unknown ? "Tạm tính: " : "Tổng nhóm: "}{money(noPrice ? null : totals.activityTotals[a.id] ?? 0)}</strong>}
              {a.kind === 'transport' && <>
                <p>Tổng nhóm: <strong>{money(noPrice ? null : totals.activityTotals[a.id] ?? null)}</strong></p>
                <small>Bình quân: {money(noPrice ? null : (totals.activityTotals[a.id] ?? 0) / plan.input.groupSize)}/người{costs.some(c=>c.unitType==='vehicle'||c.unitType==='shared') ? ' (không phải giá vé niêm yết)' : ''}</small>
              </>}
              {a.kind === "checkout" && <small>Tiền phòng đã ghi tại ngày nhận phòng, không cộng lại.</small>}
            </td>
          </tr>;
        })}</tbody>
        <tfoot><tr><td colSpan={2}>Tổng ngày (tạm tính nếu thiếu giá)</td><td>{money(plan.costs.some(c=>c.unitPrice!==null && plan.activities.some(a=>a.id===c.activityId&&a.start.startsWith(day))) || plan.accommodations.some(h=>h.checkIn.startsWith(day)&&h.rooms.some(r=>r.nightlyPrice!==null)) ? totals.days[day] ?? 0 : null)}</td></tr></tfoot>
      </table></div>
    </details>)}
    <div className="ai-budget-summary"><h3>Tổng hợp ngân sách nhóm</h3>
      <p><strong>{totals.unknown ? 'Tạm tính' : 'Tổng nhóm'}: {money(hasPrices ? totals.total : null)}</strong></p><p>Bình quân phần có giá: {money(hasPrices ? totals.perPerson : null)}/người</p><p>Ngân sách nhóm: {money(plan.input.budget)}</p>
      <p>{totals.remaining === null ? "Ngân sách chưa xác định" : totals.remaining < 0 ? `Vượt ngân sách: ${money(-totals.remaining)}` : `Còn lại: ${money(totals.remaining)}`}</p>
      {totals.unknown > 0 && <p role="status">{totals.unknown} khoản chưa có giá — tổng chưa đầy đủ. </p>}
    </div>
  </>;
}
