import PlannerTripCard from "../components/ai/PlannerTripCard";
import AiItinerary from "../components/AiItinerary";
import { tripParticipants } from "../../../shared/groupItinerary.mts";
import {tripPhase,tripPhaseLabels,type TripPhase} from "../../../shared/tripRegistration.mts";
import PerPerson from "../components/PerPerson";
import PlaceCombobox from '../components/ai/PlaceCombobox';
import type { RoutePlace } from '../../../shared/groupItinerary.mts';
import { tripUploadBody } from "../components/TripImagePicker";
import { useTripUpdates } from "../hooks/useTripUpdates";
import { TranslatedImage } from "../components/TranslatedText";
import TranslatedText from "../components/TranslatedText";
import { useLanguage as useSiteLanguage } from "../contexts/LanguageContext";
import type { ReactNode } from "react";
import CommunityLayout from "../components/layout/CommunityLayout";
import CommunitySidebar from "../components/layout/CommunitySidebar";
import CommunityIcon from "../components/layout/CommunityIcon";
import {
  type FormEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { useNavigate, useLocation } from "react-router-dom";

import axiosClient from "../api/axiosClient";
import "../styles/trips.css";

type TripStatus =
  | "planning"
  | "ongoing"
  | "completed"
  | "cancelled";

interface TripUser {
  _id: string;
  fullName: string;
  email: string;
  avatarUrl?: string;
}

interface TripData {
  _id: string;
  owner: TripUser;
  title: string;
  destination: string;
  destinationPlace?: RoutePlace | undefined;
  confirmDestinationChange?: boolean;
  description: string;
  startDate: string;
  endDate: string;
  budget: number;
  coverImageUrl: string;
  members: TripUser[];
  status: TripStatus;
  visibility: "private" | "public";
  isLookingForCompanions: boolean;
  maxMembers: number;
  createdAt: string;
  updatedAt: string;
}

interface TripsResponse {
  success: boolean;
  trips: TripData[];
}

interface CreateTripResponse {
  success: boolean;
  message: string;
  trip: TripData;
}

interface TripFormData {
  title: string;
  destination: string;
  destinationPlace?: RoutePlace | undefined;
  confirmDestinationChange?: boolean;
  description: string;
  startDate: string;
  endDate: string;
  budget: string;
  visibility: "private" | "public";
  isLookingForCompanions: boolean;
  maxMembers: string;
}

const emptyForm: TripFormData = {
  title: "",
  destination: "",
  description: "",
  startDate: "",
  endDate: "",
  budget: "",
  visibility: "private",
  isLookingForCompanions: false,
  maxMembers: "4",
};

const statusLabels = tripPhaseLabels;

const getCurrentUserId = (): string => {
  try {
    const storedUser = localStorage.getItem("user");

    if (!storedUser) {
      return "";
    }

    const user = JSON.parse(storedUser) as {
      _id?: string;
    };

    return user._id || "";
  } catch {
    return "";
  }
};

// Presentation only: reuse the signed-in account snapshot without new requests.
function TripsCommunityShell({ children }: { children: ReactNode }) {
  const { ui } = useSiteLanguage();
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  let account: { id?: string; _id?: string; fullName?: string; avatarUrl?: string } = {};
  try {
    const stored: unknown = JSON.parse(localStorage.getItem("user") || "null");
    if (stored && typeof stored === "object") account = stored;
  } catch {
    // Missing display data does not change authentication.
  }
  const currentUserId = typeof account._id === "string" ? account._id
    : typeof account.id === "string" ? account.id : undefined;
  const fullName = typeof account.fullName === "string" ? account.fullName : "";
  const avatarUrl = typeof account.avatarUrl === "string" ? account.avatarUrl : "";
  return (
    <CommunityLayout currentUserId={currentUserId}
      header={{
        fullName,
        avatar: avatarUrl ? <img src={avatarUrl} alt={fullName} /> : (fullName.charAt(0).toUpperCase() || "U"),
        pendingInvitationCount: 0,
        unreadNotificationCount: 0,
        isSideMenuOpen: isMenuOpen,
        onOpenMenu: () => setIsMenuOpen(true),
      }}
      beforeContent={isMenuOpen && (
        <div className="community-menu-overlay" onClick={() => setIsMenuOpen(false)}
          onKeyDown={(event) => { if (event.key === "Escape") setIsMenuOpen(false); }}>
          <section className="community-menu-panel" role="dialog" aria-modal="true"
            aria-label={ui("Menu")} onClick={(event) => event.stopPropagation()}>
            <div className="community-menu-heading">
              <strong>Travel Community</strong>
              <button type="button" autoFocus aria-label={ui("Đóng menu")} onClick={() => setIsMenuOpen(false)}>{ui("×")}</button>
            </div>
            <div onClick={(event) => {
              if ((event.target as HTMLElement).closest("a")) setIsMenuOpen(false);
            }}>
              <CommunitySidebar currentUserId={currentUserId} />
            </div>
          </section>
        </div>
      )}>
      {children}
    </CommunityLayout>
  );
}

// Scoped to the create-trip modal; the shared upload serializer is unchanged.
function CreateTripPhotoPreview({ file, index, onRemove, disabled }: {
  file: File; index: number; onRemove: () => void; disabled: boolean;
}) {
  const { ui } = useSiteLanguage();
  const [url, setUrl] = useState("");
  useEffect(() => {
    const objectUrl = URL.createObjectURL(file);
    setUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [file]);
  return (
    <div className="trip-photo-preview">
      {url && <img src={url} alt={file.name} />}
      {index === 0 && <span className="trip-photo-cover-label">{ui("Ảnh bìa")}</span>}
      <button type="button" disabled={disabled} aria-label={`${ui("Xóa ảnh")} ${index + 1}`} onClick={onRemove}>×</button>
    </div>
  );
}

function CreateTripPhotos({ files, onFiles, disabled }: {
  files: File[]; onFiles: (files: File[]) => void; disabled: boolean;
}) {
  const { ui } = useSiteLanguage();
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState("");
  const addFiles = (incoming: FileList | File[]) => {
    if (disabled) return;
    const next = [...files];
    let warning = "";
    for (const file of Array.from(incoming)) {
      if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
        warning = ui("Chỉ hỗ trợ ảnh JPG, PNG và WebP.");
        continue;
      }
      if (file.size > 5 * 1024 * 1024 || file.size === 0) {
        warning = ui("Mỗi ảnh phải có dung lượng hợp lệ và không quá 5MB.");
        continue;
      }
      if (next.some(item => item.name === file.name && item.size === file.size && item.lastModified === file.lastModified)) continue;
      if (next.length >= 5) {
        warning = ui("Chỉ được chọn tối đa 5 ảnh.");
        break;
      }
      next.push(file);
    }
    onFiles(next);
    setError(warning);
  };
  return (
    <div className="trip-photos-panel" onDragOver={event => {
      event.preventDefault();
      if (!disabled) setDragging(true);
    }} onDragLeave={event => {
      if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false);
    }} onDrop={event => {
      event.preventDefault();
      setDragging(false);
      addFiles(event.dataTransfer.files);
    }}>
      <input ref={inputRef} type="file" accept="image/jpeg,image/png,image/webp" multiple hidden disabled={disabled} onChange={event => {
        if (event.currentTarget.files) addFiles(event.currentTarget.files);
        event.currentTarget.value = "";
      }} />
      {files.length > 0 && <div className="trip-photo-grid">
        {files.map((file, index) => <CreateTripPhotoPreview key={`${file.name}-${file.lastModified}-${file.size}`} file={file} index={index} disabled={disabled} onRemove={() => {
          onFiles(files.filter((_, i) => i !== index));
          setError("");
        }} />)}
      </div>}
      {files.length < 5 && <button type="button" className={`trip-photo-drop ${files.length ? "has-files" : ""} ${dragging ? "is-dragging" : ""}`} disabled={disabled} onClick={() => inputRef.current?.click()}>
        {!files.length && <svg className="trip-photo-art" viewBox="0 0 160 112" fill="none" aria-hidden="true">
          <circle cx="80" cy="56" r="48" fill="#d9f0ee" />
          <g transform="rotate(-12 64 60)"><rect x="24" y="29" width="80" height="67" rx="9" fill="#9ed3cf" stroke="white" strokeWidth="5" /></g>
          <g transform="rotate(8 92 53)"><rect x="48" y="17" width="87" height="73" rx="8" fill="white" /><rect x="55" y="24" width="73" height="57" rx="4" fill="#c7e9ee" /><circle cx="105" cy="38" r="8" fill="#ffd36d"/><path d="M55 69L76 42L96 62L107 49L128 70V81H55Z" fill="#57b6ad"/><path d="M55 76L81 57L104 81H55Z" fill="#008d8c"/></g>
          <circle cx="130" cy="20" r="16" fill="#008d8c" stroke="white" strokeWidth="3"/><path d="M122 20H138M130 12V28" stroke="white" strokeWidth="3" strokeLinecap="round"/>
        </svg>}
        <span className="trip-photo-drop-title">{ui(files.length ? "Thêm ảnh" : "Thêm ảnh chuyến đi")}</span>
        {!files.length && <><span className="trip-photo-instruction">{ui("Nhấn để chọn hoặc kéo thả ảnh")}</span><span className="trip-photo-limits">{ui("Tối đa 5 ảnh · 5 MB/ảnh")}<br />JPG, PNG, WebP</span></>}
      </button>}
      <p className="trip-photo-note">{files.length > 0 ? `${files.length}/5 · ` : ""}{ui("Ảnh đầu tiên là ảnh bìa.")}</p>
      {error && <p className="trip-photo-error" role="alert">{error}</p>}
    </div>
  );
}

function TripsPage() {
  const tripRevision = useTripUpdates();
  const { ui, t } = useSiteLanguage();
  const navigate = useNavigate();
  const aiSelection = new URLSearchParams(useLocation().search).get('ai') === '1';
  const currentUserId = getCurrentUserId();
  const [plannerTripId,setPlannerTripId] = useState("");
  const [plannerMode,setPlannerMode] = useState<"existing"|"new">("existing");
  const [savedIds,setSavedIds] = useState<string[] | null>(null);
  const [savedError,setSavedError] = useState(false);
  const [savedRefresh,setSavedRefresh] = useState(0);
  const [plannerFilter,setPlannerFilter] = useState<"all"|"saved"|"empty">("all");
  const [viewSaved,setViewSaved] = useState(false);
  const switchPlannerTab = (mode: "existing"|"new") => { setPlannerTripId(""); setViewSaved(false); setPlannerMode(mode); };
  useEffect(()=>{
    if(!aiSelection)return;
    const controller=new AbortController();setSavedError(false);setSavedIds(null);
    void (async()=>{try{const ids:string[]=[];let more=true;
      while(more){const {data}=await axiosClient.get<{items:{id:string}[];hasMore:boolean}>('/trips/saved-ai-itineraries',{params:{offset:ids.length,limit:20},signal:controller.signal});ids.push(...data.items.map(item=>item.id));more=data.hasMore&&data.items.length>0;}
      if(!controller.signal.aborted)setSavedIds(ids);
    }catch{if(!controller.signal.aborted)setSavedError(true);}})();return()=>controller.abort();
  },[aiSelection,currentUserId,savedRefresh,plannerMode]);

  const [trips, setTrips] =
    useState<TripData[]>([]);
  const [formData, setFormData] =
    useState<TripFormData>(emptyForm);
  const [isLoading, setIsLoading] =
    useState(true);
  const [tripImages, setTripImages] = useState<File[]>([]);
  const [isCreating, setIsCreating] =
    useState(false);
  const [isCreateOpen, setIsCreateOpen] =
    useState(false);
  const [deletingTripId, setDeletingTripId] =
    useState<string | null>(null);
  const [phaseNow,setPhaseNow]=useState(Date.now);
  useEffect(()=>{const timer=window.setInterval(()=>setPhaseNow(Date.now()),15000);return()=>window.clearInterval(timer);},[]);
  const [statusFilter, setStatusFilter] = useState<TripPhase | "all">("all");
  const [message, setMessage] = useState("");
  const [errorMessage, setErrorMessage] =
    useState("");

  const getMyTrips = useCallback(async () => {
    try {
      setIsLoading(true);

      const response =
        await axiosClient.get<TripsResponse>(
          "/trips/my"
        );

      const newestTripsFirst = [
        ...response.data.trips,
      ].sort((firstTrip, secondTrip) => {
        return (
          new Date(secondTrip.createdAt).getTime() -
          new Date(firstTrip.createdAt).getTime()
        );
      });

      setTrips(newestTripsFirst);
      setErrorMessage("");
    } catch (error: any) {
      setErrorMessage(
        error.response?.data?.message ||
          "Không thể lấy danh sách chuyến đi"
      );

      if (error.response?.status === 401) {
        localStorage.removeItem("token");
        localStorage.removeItem("user");
        navigate("/login");
      }
    } finally {
      setIsLoading(false);
    }
  }, [navigate]);

  useEffect(() => {
    void getMyTrips();
  }, [getMyTrips, tripRevision]);

  useEffect(() => {
    if (!isCreateOpen) {
      return;
    }

    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !isCreating) {
        setIsCreateOpen(false);
      }
    };

    const previousOverflow = document.body.style.overflow;
    document.addEventListener("keydown", handleEscape);
    document.body.style.overflow = "hidden";

    return () => {
      document.removeEventListener(
        "keydown",
        handleEscape
      );
      document.body.style.overflow = previousOverflow;
    };
  }, [isCreateOpen, isCreating]);

  const handleInputChange = (
    field: keyof TripFormData,
    value: string
  ) => {
    setFormData((currentForm) => ({
      ...currentForm,
      [field]: value,
    }));
  };

  const closeCreateModal = () => {
    if (isCreating) {
      return;
    }

    setIsCreateOpen(false);
    setErrorMessage("");
  };

  const handleCreateTrip = async (
    event: FormEvent<HTMLFormElement>
  ) => {
    event.preventDefault();

    if (!formData.title.trim()) {
      setErrorMessage(
        "Tên chuyến đi không được để trống"
      );
      return;
    }

    if (!formData.destinationPlace) {
      setErrorMessage(
        "Vui lòng chọn điểm đến từ danh sách gợi ý"
      );
      return;
    }

    if (!formData.startDate || !formData.endDate) {
      setErrorMessage(
        "Bạn cần chọn ngày bắt đầu và ngày kết thúc"
      );
      return;
    }

    if (formData.endDate < formData.startDate) {
      setErrorMessage(
        "Ngày kết thúc phải bằng hoặc sau ngày bắt đầu"
      );
      return;
    }

    const parsedMaxMembers = Number(
      formData.maxMembers
    );

    if (
      !Number.isInteger(parsedMaxMembers) ||
      parsedMaxMembers < 2 ||
      parsedMaxMembers > 100
    ) {
      setErrorMessage(
        "Số người tối đa phải từ 2 đến 100"
      );
      return;
    }

    if (
      formData.isLookingForCompanions &&
      formData.visibility !== "public"
    ) {
      setErrorMessage(
        "Chuyến đi phải công khai khi tìm bạn đồng hành"
      );
      return;
    }

    try {
      setIsCreating(true);
      setErrorMessage("");

      const response =
        await axiosClient.post<CreateTripResponse>(
          "/trips",
          tripUploadBody({
            title: formData.title.trim(),
            destination:
              formData.destination.trim(),
            destinationPlace: formData.destinationPlace,
            confirmDestinationChange: formData.confirmDestinationChange,
            description:
              formData.description.trim(),
            startDate: formData.startDate,
            endDate: formData.endDate,
            budget: formData.budget
              ? Number(formData.budget)
              : 0,
            visibility: formData.visibility,
            isLookingForCompanions:
              formData.isLookingForCompanions,
            maxMembers: parsedMaxMembers,
          }, tripImages)
        );

      setTrips((currentTrips) => [
        response.data.trip,
        ...currentTrips,
      ]);

      if (aiSelection) { switchPlannerTab("existing"); setSavedRefresh(n=>n+1); }
      setStatusFilter("all");
      setFormData(emptyForm);
      setTripImages([]);
      setIsCreateOpen(false);
      setMessage("Tạo chuyến đi thành công");

      window.setTimeout(() => {
        setMessage("");
      }, 2500);
    } catch (error: any) {
      setErrorMessage(
        error.response?.data?.message ||
          "Không thể tạo chuyến đi"
      );
    } finally {
      setIsCreating(false);
    }
  };

  const handleDeleteTrip = async (
    tripId: string
  ) => {
    const isConfirmed = window.confirm(t("cancelTripConfirm"));

    if (!isConfirmed) {
      return;
    }

    try {
      setDeletingTripId(tripId);

      await axiosClient.delete(
        `/trips/${tripId}`
      );

      setTrips((currentTrips) =>
        currentTrips.filter(
          (trip) => trip._id !== tripId
        )
      );

      setMessage(t("cancelTripSuccess"));

      window.setTimeout(() => {
        setMessage("");
      }, 2500);
    } catch (error: any) {
      setErrorMessage(
        error.response?.data?.message ||
          t("cancelTripError")
      );
    } finally {
      setDeletingTripId(null);
    }
  };

  const formatDate = (value: string) => {
    return new Date(value).toLocaleDateString(
      "vi-VN"
    );
  };

  const formatBudget = (value: number) => {
    return new Intl.NumberFormat("vi-VN", {
      style: "currency",
      currency: "VND",
      maximumFractionDigits: 0,
    }).format(value);
  };

  const filters: Array<TripPhase | "all"> = ["all", "recruiting", "locked", "ongoing", "completed", "cancelled"];
  const plannerTrips = trips.filter(trip => trip.owner?._id === currentUserId).sort((a,b)=>Date.parse(b.createdAt)-Date.parse(a.createdAt));
  const filteredPlannerTrips = plannerTrips.filter(trip=>plannerFilter==="all" || (savedIds !== null && savedIds.includes(trip._id)===(plannerFilter==="saved")));
  const plannerTrip = plannerTrips.find(trip => trip._id === plannerTripId);
  const visibleTrips = statusFilter === "all" ? trips : trips.filter(trip => tripPhase(trip,phaseNow) === statusFilter);

  return (
    <div className={`trips-page${aiSelection ? " ai-planner-page-shell" : ""}`}>
      <TripsCommunityShell>
      <section className="trips-container">
        {aiSelection ? <section className="ai-travel-page">
          <header className="ai-planner-banner"><h1><span aria-hidden="true">✧</span> Lịch trình AI <svg className="ai-banner-flight" viewBox="0 0 150 45" fill="none" aria-hidden="true"><path d="M2 38C30 2 60 44 84 23S115 7 129 16" stroke="white" strokeWidth="1.4" strokeDasharray="5 4"/><path d="m115 12 32-10-17 30-3-15-12-5Z" fill="white"/></svg></h1><p>Lên kế hoạch du lịch nhanh và phù hợp cho bạn</p></header>
          <nav className="ai-planner-tabs" aria-label="Chế độ lập lịch trình">
            <button type="button" aria-pressed={plannerMode==='new'} onClick={()=>switchPlannerTab('new')}>＋ Tạo lịch trình mới</button>
            <button type="button" aria-pressed={plannerMode==='existing'} onClick={()=>switchPlannerTab('existing')}><CommunityIcon name="calendar"/> Chuyến đi của bạn</button>
          </nav>
          {errorMessage && <p role="alert">{errorMessage} <button type="button" onClick={()=>void getMyTrips()}>Thử lại</button></p>}
          {plannerMode==='new' ? <AiItinerary key="standalone" standalone mapMode trip={{_id:'',destination:'',startDate:'',endDate:'',budget:0,members:[],maxMembers:100}} onSaved={async()=>{switchPlannerTab('existing');setPlannerFilter('all');setSavedRefresh(n=>n+1);await getMyTrips();}}/> : <>
            <section className="ai-planner-trip-panel"><header><h2><CommunityIcon name="calendar"/> Chuyến đi của bạn</h2><button type="button" onClick={()=>navigate('/trips')}>Quản lý chuyến đi</button></header>
            <div className="ai-planner-filters">{(['all','saved','empty'] as const).map(filter=><button type="button" key={filter} aria-pressed={plannerFilter===filter} onClick={()=>setPlannerFilter(filter)}>{filter==='all'?'Tất cả':filter==='saved'?'Đã có lịch trình':'Chưa có lịch trình'}</button>)}</div>
            {isLoading || savedIds===null ? <p role="status">{savedError?'Không tải được trạng thái lịch trình.':'Đang tải chuyến đi…'}</p> : <div className="ai-planner-trip-grid">{filteredPlannerTrips.map(trip=><PlannerTripCard key={trip._id} trip={trip} people={tripParticipants(trip).groupSize} saved={savedIds.includes(trip._id)} onOpen={()=>{setViewSaved(savedIds.includes(trip._id));setPlannerTripId(trip._id);}}/>)}</div>}
            {!isLoading&&savedIds!==null&&!filteredPlannerTrips.length&&<p>Không có chuyến đi phù hợp.</p>}
            {savedError&&<button type="button" onClick={()=>setSavedRefresh(n=>n+1)}>Tải lại</button>}
            </section>
            {plannerTrip && <section className="ai-planner-detail"><button type="button" onClick={()=>setPlannerTripId("")}>Đóng lịch trình</button><AiItinerary key={`${viewSaved?'saved':'new'}-${plannerTrip._id}`} trip={plannerTrip} mapMode={!viewSaved} initialView={viewSaved?'saved':undefined} canEdit={plannerTrip.status === "planning" || plannerTrip.status === "ongoing"} onSaved={async()=>{setPlannerTripId("");setPlannerMode('existing');setPlannerFilter('all');setSavedRefresh(n=>n+1);await getMyTrips();}}/></section>}
          </>}
        </section> : <>        <section className="trips-introduction">
          <div className="trips-hero-copy">
            <h1>{ui(aiSelection ? "Chọn chuyến đi để lên lịch trình AI" : "Chuyến đi của bạn")}</h1>
            <p>{ui("Lưu giữ và lên kế hoạch cho những hành trình đáng nhớ.")}</p>
            <button className="create-trip-button" type="button" onClick={() => setIsCreateOpen(true)}>
              {ui("+ Tạo chuyến đi")}
            </button>
          </div>
        </section>

        <nav className="trips-filters" aria-label={ui("Trạng thái chuyến đi")}>
          {filters.map(filter => {
            const count = filter === "all" ? trips.length : trips.filter(trip => tripPhase(trip,phaseNow) === filter).length;
            return (
              <button key={filter} type="button" aria-pressed={statusFilter === filter}
                className={statusFilter === filter ? "active" : ""}
                onClick={() => setStatusFilter(filter)}>
                {filter !== "all" && <CommunityIcon name="calendar" />}
                {ui(filter === "all" ? "Tất cả" : statusLabels[filter])} ({count})
              </button>
            );
          })}
        </nav>

        {message && (
          <div className="trips-alert success">
            {<TranslatedText ui text={message} />}
          </div>
        )}

        {errorMessage && !isCreateOpen && (
          <div className="trips-alert error">
            {<TranslatedText ui text={errorMessage} />}
          </div>
        )}

        {isLoading ? (
          <div className="trips-status">{ui("Đang tải chuyến đi...")}          </div>
        ) : trips.length === 0 ? (
          <section className="trips-empty">
            <div><CommunityIcon name="map" /></div>
            <h2>{ui("Bạn chưa có chuyến đi nào")}</h2>
            <p>{ui("Hãy tạo chuyến đi đầu tiên và bắt đầu lên kế hoạch cho hành trình của mình.")}            </p>
          </section>
        ) : visibleTrips.length === 0 ? (
          <section className="trips-empty">
            <h2>{ui("Không có chuyến đi ở trạng thái này")}</h2>
            <button type="button" onClick={() => setStatusFilter("all")}>{ui("Xem tất cả chuyến đi")}</button>
          </section>
        ) : (
          <section
            className="trips-grid"
          >
            {visibleTrips.map((trip) => (
              <article className="trip-card" key={trip._id}>
                <div className="trip-cover">
                  {trip.coverImageUrl ? (
                    <TranslatedImage
                      src={trip.coverImageUrl}
                      alt={trip.title}
                    />
                  ) : (
                    <div className="trip-cover-placeholder">
                      <CommunityIcon name="map" />
                    </div>
                  )}

                  <span
                    className={`trip-status ${tripPhase(trip,phaseNow)}`}
                  >
                    {<TranslatedText ui text={statusLabels[tripPhase(trip,phaseNow)]} />}
                  </span>
                </div>

                <div className="trip-card-content">
                  <h2><TranslatedText text={trip.title} /></h2>
                  <p className="trip-destination">
                    <CommunityIcon name="pin" /> <TranslatedText text={trip.destination} />
                  </p>
                  {trip.description?.trim() && (
                    <p className="trip-description"><TranslatedText text={trip.description} /></p>
                  )}

                  <div className="trip-information">
                    <span>
                      <CommunityIcon name="calendar" /> {formatDate(trip.startDate)} –{" "}
                      {formatDate(trip.endDate)}
                    </span>
                    <span>
                      <CommunityIcon name="wallet" /> {formatBudget(trip.budget)}{trip.budget>0&&<PerPerson/>}
                    </span>
                    <span>
                      <CommunityIcon name="users" /> {trip.members.length + 1}/
                      {trip.maxMembers} {ui("người")}                    </span>
                  </div>

                  <div className="trip-visibility-info">
                    <span>
                      {trip.visibility === "public"
                        ? ui("Công khai")
                        : ui("Riêng tư")}
                    </span>

                    {trip.isLookingForCompanions && (
                      <span className="looking-companion-badge">
                        <CommunityIcon name="users" /> {ui("Đang tìm bạn đồng hành")}                      </span>
                    )}
                  </div>

                  <div className="trip-card-actions">
                    <button
                      type="button"
                      onClick={() =>
                        navigate(`/trips/${trip._id}${aiSelection ? '#trip-ai' : ''}`)
                      }
                    >{ui(aiSelection ? "Lên lịch trình AI" : "Xem chi tiết")}                    </button>

                    {trip.owner._id === currentUserId && (
                      <button
                        className="trip-delete-button"
                        type="button"
                        disabled={
                          deletingTripId === trip._id
                        }
                        onClick={() =>
                          handleDeleteTrip(trip._id)
                        }
                      >
                        {deletingTripId === trip._id
                          ? t("cancelTripBusy")
                          : t("cancelTripAction")}
                      </button>
                    )}
                  </div>
                </div>
              </article>
            ))}
          </section>
        )}
</>}
      </section>
      </TripsCommunityShell>

      {isCreateOpen && (
        <div
          className="trip-modal-overlay"
          onMouseDown={closeCreateModal}
        >
          <section
            className="trip-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="trip-create-heading"
            onMouseDown={(event) =>
              event.stopPropagation()
            }
          >
            <header>
              <div className="trip-create-heading">
                <div className="trip-heading-icon"><CommunityIcon name="map" /></div>
                <div><h2 id="trip-create-heading">{ui("Tạo chuyến đi mới")}</h2>
                <p>{ui("Nhập thông tin cơ bản cho hành trình.")}</p></div>
              </div>

              <button
                type="button"
                aria-label={ui("Đóng")}
                onClick={closeCreateModal}
              >{ui("×")}              </button>
            </header>

            <form onSubmit={handleCreateTrip} className="trip-create-form">
              {errorMessage && (
                <div className="trips-alert error" role="alert">
                  <TranslatedText ui text={errorMessage} />
                </div>
              )}
              <div className="trip-create-top">
                <div className="trip-create-photos">
                  <CreateTripPhotos files={tripImages} onFiles={setTripImages} disabled={isCreating} />
                </div>
                <div className="trip-create-fields">
                  <label><span className="trip-field-caption"><CommunityIcon name="map" />{ui("Tên chuyến đi")} <strong>*</strong></span>
                    <input type="text" maxLength={150} placeholder={ui("Ví dụ: Đà Lạt 3 ngày 2 đêm")} value={formData.title} onChange={event => handleInputChange("title", event.target.value)} />
                  </label>
                  <div className="trip-destination-field"><span className="trip-field-caption"><CommunityIcon name="pin" />{ui("Điểm đến")} <strong>*</strong></span>
                    <PlaceCombobox base="/trips" kind="destination" value={formData.destinationPlace} onChange={place => { setFormData(previous => ({...previous, destination: place?.name ?? '', destinationPlace: place, confirmDestinationChange: false})); if (place) setErrorMessage(""); }} />
                  </div>
                  <div className="trip-form-row">
                    <label><span className="trip-field-caption"><CommunityIcon name="calendar" />{ui("Ngày bắt đầu")} <strong>*</strong></span>
                      <input type="date" value={formData.startDate} onChange={event => handleInputChange("startDate", event.target.value)} />
                    </label>
                    <label><span className="trip-field-caption"><CommunityIcon name="calendar" />{ui("Ngày kết thúc")} <strong>*</strong></span>
                      <input type="date" min={formData.startDate || undefined} value={formData.endDate} onChange={event => handleInputChange("endDate", event.target.value)} />
                    </label>
                  </div>
                  <div className="trip-form-row">
                    <label><span className="trip-field-caption"><CommunityIcon name="wallet" />{ui("Chi phí dự kiến mỗi người")}</span>
                      <span className="trip-budget-field">
                        <input type="text" inputMode="numeric" placeholder="3.000.000" value={formData.budget ? formData.budget.replace(/\B(?=(\d{3})+(?!\d))/g, ".") : ""} onChange={event => handleInputChange("budget", event.target.value.replace(/[^0-9]/g, "").replace(/^0+(?=\d)/, "").slice(0, 12))} />
                        <span>{ui("đ/người")}</span>
                      </span>
                    </label>
                    <label><span className="trip-field-caption"><CommunityIcon name="users" />{ui("Số người tối đa")}</span>
                      <span className="trip-member-field">
                        <button type="button" aria-label={ui("Giảm số người")} disabled={isCreating || Number(formData.maxMembers) <= 2} onClick={() => setFormData(current => ({...current, maxMembers: String(Math.max(2, Math.min(100, (Number(current.maxMembers) || 2) - 1)))}))}>−</button>
                        <input type="number" min="2" max="100" step="1" value={formData.maxMembers} onChange={event => handleInputChange("maxMembers", event.target.value)} />
                        <button type="button" aria-label={ui("Tăng số người")} disabled={isCreating || Number(formData.maxMembers) >= 100} onClick={() => setFormData(current => ({...current, maxMembers: String(Math.max(2, Math.min(100, (Number(current.maxMembers) || 1) + 1)))}))}>+</button>
                      </span>
                    </label>
                  </div>
                </div>
              </div>
              <label className="trip-privacy-field">
                <span className="trip-field-caption"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><rect x="5" y="10" width="14" height="11" rx="3"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/><path d="M12 14v3"/></svg>{ui("Quyền hiển thị")}</span>
                <select value={formData.visibility === "private" ? "private" : formData.isLookingForCompanions ? "recruiting" : "public"} onChange={event => {
                  const choice = event.target.value;
                  setFormData(current => ({...current, visibility: choice === "private" ? "private" : "public", isLookingForCompanions: choice === "recruiting"}));
                }}>
                  <option value="private">{ui("Riêng tư")}</option>
                  <option value="public">{ui("Công khai")}</option>
                  <option value="recruiting">{ui("Công khai · Tìm bạn đồng hành")}</option>
                </select>
                <small>{ui(formData.visibility === "private" ? "Chuyến đi chỉ dành cho người được cấp quyền." : formData.isLookingForCompanions ? "Người khác có thể xem và gửi yêu cầu tham gia." : "Công khai chuyến đi, không đăng tuyển bạn đồng hành.")}</small>
              </label>
              <label className="trip-create-description"><span className="trip-field-caption"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><rect x="4" y="3" width="16" height="18" rx="3"/><path d="M8 8h8M8 12h8M8 16h5"/></svg>{ui("Mô tả")}</span>
                <textarea rows={2} maxLength={1000} placeholder={ui("Mô tả ngắn về chuyến đi...")} value={formData.description} onChange={event => handleInputChange("description", event.target.value)} />
                <small className="trip-description-count">{formData.description.length}/1000</small>
              </label>
              <div className="trip-form-actions">
                <button type="button" disabled={isCreating} onClick={closeCreateModal}>{ui("Hủy")}</button>
                <button className="trip-submit-button" type="submit" disabled={isCreating}>{isCreating ? ui("Đang đăng...") : ui("Đăng")}</button>
              </div>
            </form>
          </section>
        </div>
      )}
    </div>
  );
}

export default TripsPage;
