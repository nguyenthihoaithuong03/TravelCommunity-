import PerPerson from "../components/PerPerson";
import {tripRegistration,tripPhase,tripPhaseLabels} from "../../../shared/tripRegistration.mts";
import CommunityIcon from "../components/layout/CommunityIcon";
import PlaceCombobox from '../components/ai/PlaceCombobox';
import type { RoutePlace } from '../../../shared/groupItinerary.mts';
import AiItinerary from "../components/AiItinerary";
import TripCompanionSuggestions from "../components/TripCompanionSuggestions";
import CommunityHeader from "../components/layout/CommunityHeader";
import CommunitySidebar from "../components/layout/CommunitySidebar";
import "../styles/communityLayout.css";
import TripImagePicker, { tripUploadBody } from "../components/TripImagePicker";
import { useTripUpdates } from "../hooks/useTripUpdates";
import { TranslatedImage } from "../components/TranslatedText";
import TranslatedText from "../components/TranslatedText";
import { useLanguage as useSiteLanguage } from "../contexts/LanguageContext";
import {
  type FormEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useState,
  useRef,
} from "react";
import {
  Link,
  useNavigate,
  useParams,
} from "react-router-dom";

import axiosClient from "../api/axiosClient";
import "../styles/tripDetail.css";
import InviteTripMemberModal from "../components/InviteTripMemberModal";

type TripStatus =
  | "planning"
  | "ongoing"
  | "completed"
  | "cancelled";

interface TripUser {
  _id: string;
  fullName: string;
  email?: string;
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
  imageUrls?: string[];
  members: TripUser[];
  status: TripStatus;
  visibility: "private" | "public";
  isLookingForCompanions: boolean;
  maxMembers: number;
  createdAt: string;
  updatedAt: string;
}

interface SentTripInvitation {
  _id: string;
  recipient: { _id: string; fullName: string; avatarUrl?: string } | null;
  status: "pending";
}

interface TripResponse {
  invitationPreview?: boolean;
  success: boolean;
  message?: string;
  trip: TripData;
}

interface EditTripForm {
  title: string;
  destination: string;
  destinationPlace?: RoutePlace | undefined;
  confirmDestinationChange?: boolean;
  description: string;
  startDate: string;
  endDate: string;
  budget: string;
  status: TripStatus;
  visibility: "private" | "public";
  isLookingForCompanions: boolean;
  maxMembers: string;
}

interface TripActivityData {
  _id: string;
  trip: string;
  creator: TripUser;
  activityDate: string;
  startTime: string;
  endTime: string;
  title: string;
  location: string;
  description: string;
  estimatedCost: number;
  order: number;
  createdAt: string;
  updatedAt: string;
}

interface ActivitiesResponse {
  success: boolean;
  activities: TripActivityData[];
}

interface ActivityResponse {
  success: boolean;
  message: string;
  activity: TripActivityData;
}

interface ActivityFormData {
  activityDate: string;
  startTime: string;
  endTime: string;
  title: string;
  location: string;
  description: string;
  estimatedCost: string;
}

type JoinRequestStatus =
  | "none"
  | "pending"
  | "member"
  | "owner"
  | "accepted"
  | "rejected";

interface JoinRequestStatusResponse {
  incomingInvitationId?: string | null;
  success: boolean;
  requestStatus: JoinRequestStatus;
  invitationId: string | null;
}

interface JoinRequestResponse {
  success: boolean;
  message: string;
  requestStatus: JoinRequestStatus;
}

const emptyActivityForm: ActivityFormData = {
  activityDate: "",
  startTime: "08:00",
  endTime: "",
  title: "",
  location: "",
  description: "",
  estimatedCost: "",
};

const statusLabels: Record<TripStatus, string> = {
  planning: "Đang lên kế hoạch",
  ongoing: "Đang diễn ra",
  completed: "Đã hoàn thành",
  cancelled: "Đã hủy",
};

const toDateInputValue = (value: string) => {
  return new Date(value).toISOString().slice(0, 10);
};

const getCurrentUserId = () => {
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

// Shared navigation only; trip data and actions remain owned by TripDetailPage.
function TripDetailShell({ children }: { children: ReactNode }) {
  const { ui } = useSiteLanguage();
  const [menuOpen, setMenuOpen] = useState(false);
  let account: { fullName?: string; avatarUrl?: string } = {};
  try {
    const stored: unknown = JSON.parse(localStorage.getItem("user") || "null");
    if (stored && typeof stored === "object") account = stored;
  } catch { /* Keep the existing account fallback. */ }
  const fullName = typeof account.fullName === "string" ? account.fullName : "";
  const avatarUrl = typeof account.avatarUrl === "string" ? account.avatarUrl : "";
  return (
    <div className="community-layout trip-detail-page">
      <CommunityHeader fullName={fullName}
        avatar={avatarUrl ? <img src={avatarUrl} alt={fullName} /> : (fullName.charAt(0).toUpperCase() || "U")}
        pendingInvitationCount={0} unreadNotificationCount={0}
        isSideMenuOpen={menuOpen} onOpenMenu={() => setMenuOpen(true)} />
      {menuOpen && (
        <div className="community-menu-overlay" onClick={() => setMenuOpen(false)}
          onKeyDown={event => { if (event.key === "Escape") setMenuOpen(false); }}>
          <section className="community-menu-panel" role="dialog" aria-modal="true"
            aria-label={ui("Menu")} onClick={event => event.stopPropagation()}>
            <div className="community-menu-heading">
              <strong>Travel Community</strong>
              <button type="button" autoFocus aria-label={ui("\u0110\u00f3ng menu")}
                onClick={() => setMenuOpen(false)}><span aria-hidden="true">{"\u00d7"}</span></button>
            </div>
            <div onClick={event => {
              if (event.target instanceof Element && event.target.closest("a")) setMenuOpen(false);
            }}>
              <CommunitySidebar currentUserId={getCurrentUserId()} />
            </div>
          </section>
        </div>
      )}
      {children}
    </div>
  );
}

function TripDetailPage() {
  const { ui, t, language } = useSiteLanguage();
  const { tripId } = useParams<{
    tripId: string;
  }>();
  const tripRevision = useTripUpdates(tripId);
  const navigate = useNavigate();
  const currentUserId = getCurrentUserId();

  const [incomingInvitationId, setIncomingInvitationId] = useState<string | null>(null);
  const invitationResponseBusy = useRef(false);
  const [invitationPreview, setInvitationPreview] = useState(false);
  const [registrationNow,setRegistrationNow]=useState(Date.now());
  useEffect(()=>{const timer=window.setInterval(()=>setRegistrationNow(Date.now()),1000);return()=>window.clearInterval(timer);},[]);
  const [trip, setTrip] =
    useState<TripData | null>(null);
  const [editForm, setEditForm] =
    useState<EditTripForm | null>(null);
  const [isLoading, setIsLoading] =
    useState(true);
  const [isEditing, setIsEditing] =
    useState(false);
  const [tripImages, setTripImages] = useState<File[]>([]);
  const [retainedImages, setRetainedImages] = useState<string[]>([]);
  const [isSaving, setIsSaving] =
    useState(false);
  const [isDeleting, setIsDeleting] =
    useState(false);
  const [message, setMessage] = useState("");
  const [errorMessage, setErrorMessage] =
    useState("");
  const [activities, setActivities] =
    useState<TripActivityData[]>([]);
  const [activityForm, setActivityForm] =
    useState<ActivityFormData>(emptyActivityForm);
  const [isLoadingActivities, setIsLoadingActivities] =
    useState(true);
  const [isActivityFormOpen, setIsActivityFormOpen] =
    useState(false);
  const [editingActivityId, setEditingActivityId] =
    useState<string | null>(null);
  const [isSavingActivity, setIsSavingActivity] =
    useState(false);
  const [deletingActivityId, setDeletingActivityId] =
    useState<string | null>(null);
  const [
    isInviteMemberOpen,
    setIsInviteMemberOpen,
  ] = useState(false);
  const [
    joinRequestStatus,
    setJoinRequestStatus,
  ] = useState<JoinRequestStatus>("none");
  const [
    isLoadingJoinRequest,
    setIsLoadingJoinRequest,
  ] = useState(true);
  const [
    isProcessingJoinRequest,
    setIsProcessingJoinRequest,
  ] = useState(false);

  const [memberAction, setMemberAction] = useState<{ memberId: string; leaving: boolean; invitationId?: string } | null>(null);
  const [isChangingMember, setIsChangingMember] = useState(false);
  const [memberError, setMemberError] = useState("");
  const [sentInvitations, setSentInvitations] = useState<SentTripInvitation[]>([]);
  const [sentLoading, setSentLoading] = useState(false);
  const [sentError, setSentError] = useState(false);
  const [sentRefresh, setSentRefresh] = useState(0);
  useEffect(() => {
    if (!trip || trip.owner._id !== currentUserId || isInviteMemberOpen) return;
    let cancelled = false;
    setSentLoading(true);
    setSentError(false);
    axiosClient.get<{ invitations: SentTripInvitation[] }>(`/trip-invitations/trips/${trip._id}/sent`)
      .then(({ data }) => { if (!cancelled) setSentInvitations(data.invitations); })
      .catch(() => { if (!cancelled) setSentError(true); })
      .finally(() => { if (!cancelled) setSentLoading(false); });
    return () => { cancelled = true; };
  }, [trip?._id, trip?.owner._id, currentUserId, isInviteMemberOpen, sentRefresh, tripRevision]);

  const [memberMenuId, setMemberMenuId] = useState<string | null>(null);
  const memberMenuRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!memberMenuId) return;
    const outside = (event: PointerEvent) => {
      if (!memberMenuRef.current?.contains(event.target as Node)) setMemberMenuId(null);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        memberMenuRef.current?.querySelector<HTMLButtonElement>("button")?.focus();
        setMemberMenuId(null);
      }
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [memberMenuId]);
  const memberDialogRef = useRef<HTMLElement>(null);
  const memberRequestRef = useRef(false);

  useEffect(() => {
    if (!memberAction) return;
    const previousFocus = document.activeElement;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    memberDialogRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !memberRequestRef.current) setMemberAction(null);
      if (event.key === "Tab") {
        const buttons = memberDialogRef.current?.querySelectorAll<HTMLButtonElement>("button:not(:disabled)");
        if (!buttons?.length) { event.preventDefault(); return; }
        const first = buttons[0];
        const last = buttons[buttons.length - 1];
        if (event.shiftKey && (document.activeElement === first || document.activeElement === memberDialogRef.current)) {
          event.preventDefault(); last?.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault(); first?.focus();
        }
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", onKeyDown);
      if (previousFocus instanceof HTMLElement) previousFocus.focus();
    };
  }, [memberAction]);

  const confirmMemberAction = async () => {
    if (!trip || !memberAction || memberRequestRef.current) return;
    memberRequestRef.current = true;
    setIsChangingMember(true);
    setMemberError("");
    try {
      if (memberAction.invitationId) {
        await axiosClient.delete(`/trip-invitations/${memberAction.invitationId}`);
        setSentInvitations((current) => current.filter((item) => item._id !== memberAction.invitationId));
        setMemberAction(null);
        return;
      }
      await axiosClient.delete(`/trips/${trip._id}/members/${memberAction.leaving ? "me" : memberAction.memberId}`);
      setTrip((current) => current ? {
        ...current,
        members: current.members.filter((member) => member._id !== memberAction.memberId),
      } : current);
      if (memberAction.leaving) {
        setJoinRequestStatus("none");
        if (trip.visibility === "private") navigate("/trips", { replace: true });
      }
      setMemberAction(null);
    } catch {
      if (memberAction.invitationId) {
        setMemberError(t("tripCancelError"));
        setSentRefresh((value) => value + 1);
      } else setMemberError(ui("Kh\u00f4ng th\u1ec3 c\u1eadp nh\u1eadt th\u00e0nh vi\u00ean. Vui l\u00f2ng t\u1ea3i l\u1ea1i chuy\u1ebfn \u0111i v\u00e0 th\u1eed l\u1ea1i."));
    } finally {
      memberRequestRef.current = false;
      setIsChangingMember(false);
    }
  };

  const loadedTripId = useRef<string | null>(null);
  const getTrip = useCallback(async () => {
    if (!tripId) {
      setErrorMessage("Mã chuyến đi không hợp lệ");
      setIsLoading(false);
      return;
    }

    try {
      if (loadedTripId.current !== tripId) {
        setIsLoading(true);
        setTrip(null);
        setInvitationPreview(false);
      }

      const response =
        await axiosClient.get<TripResponse>(
          `/trips/${tripId}`
        );

      loadedTripId.current = tripId;
      setInvitationPreview(response.data.invitationPreview === true);
      setTrip(response.data.trip);
      setErrorMessage("");
    } catch (error: any) {
      if ([403, 404].includes(error.response?.status)) { loadedTripId.current = null; setTrip(null); }
      setErrorMessage(
        error.response?.data?.message ||
          "Không thể lấy thông tin chuyến đi"
      );

      if (error.response?.status === 401) {
        localStorage.removeItem("token");
        localStorage.removeItem("user");
        navigate("/login");
      }
    } finally {
      setIsLoading(false);
    }
  }, [navigate, tripId]);

  useEffect(() => {
    void getTrip();
  }, [getTrip, tripRevision]);

  const getActivities = useCallback(async () => {
    if (!tripId || trip?._id !== tripId || invitationPreview) {
      setActivities([]);
      setIsLoadingActivities(false);
      return;
    }

    try {
      setIsLoadingActivities(true);

      const response =
        await axiosClient.get<ActivitiesResponse>(
          `/trips/${tripId}/activities`
        );

      setActivities(response.data.activities);
    } catch (error: any) {
      setErrorMessage(
        error.response?.data?.message ||
          "Không thể lấy lịch trình"
      );
    } finally {
      setIsLoadingActivities(false);
    }
  }, [tripId, trip?._id, invitationPreview]);

  useEffect(() => {
    void getActivities();
  }, [getActivities]);

  const getJoinRequestStatus =
    useCallback(async () => {
      if (!tripId || !currentUserId) {
        setIsLoadingJoinRequest(false);
        return;
      }

      try {
        setIsLoadingJoinRequest(true);

        const response =
          await axiosClient.get<JoinRequestStatusResponse>(
            `/trip-invitations/trips/${tripId}/join-request`
          );

        setJoinRequestStatus(response.data.requestStatus);
        setIncomingInvitationId(response.data.incomingInvitationId ?? null);
      } catch (error: any) {
        if (error.response?.status !== 404) {
          setErrorMessage(
            error.response?.data?.message ||
              "Không thể kiểm tra yêu cầu tham gia"
          );
        }
      } finally {
        setIsLoadingJoinRequest(false);
      }
    }, [currentUserId, tripId]);

  useEffect(() => {
    void getJoinRequestStatus();
  }, [getJoinRequestStatus, tripRevision]);

  const handleRespondToInvitation = async (action: "accept" | "reject") => {
    if (!incomingInvitationId || invitationResponseBusy.current) return;
    invitationResponseBusy.current = true;
    setIsProcessingJoinRequest(true);
    setErrorMessage("");
    try {
      await axiosClient.patch(`/trip-invitations/${incomingInvitationId}/respond`, { action });
      setIncomingInvitationId(null);
      if (action === "accept") setJoinRequestStatus("member");
      await Promise.all([getTrip(), getJoinRequestStatus()]);
    } catch {
      setErrorMessage(language === "vi" ? "Kh\u00f4ng th\u1ec3 ph\u1ea3n h\u1ed3i l\u1eddi m\u1eddi. Vui l\u00f2ng th\u1eed l\u1ea1i." : "Unable to respond to the invitation. Please try again.");
    } finally {
      invitationResponseBusy.current = false;
      setIsProcessingJoinRequest(false);
    }
  };

  const invitationActions = incomingInvitationId && (
    <div className="trip-membership-confirm-actions trip-invitation-response-actions">
      <button type="button" className="trip-membership-button trip-membership-confirm-submit"
        disabled={isProcessingJoinRequest || !trip || tripRegistration(trip,registrationNow).closed} onClick={() => void handleRespondToInvitation("accept")}>
        {language === "vi" ? "Ch\u1ea5p nh\u1eadn l\u1eddi m\u1eddi" : "Accept invitation"}
      </button>
      <button type="button" className="trip-membership-button"
        disabled={isProcessingJoinRequest} onClick={() => void handleRespondToInvitation("reject")}>
        {language === "vi" ? "T\u1eeb ch\u1ed1i l\u1eddi m\u1eddi" : "Decline invitation"}
      </button>
    </div>
  );

  const handleSendJoinRequest = async () => {
    if (!trip) {
      return;
    }

    try {
      setIsProcessingJoinRequest(true);
      setErrorMessage("");

      const response =
        await axiosClient.post<JoinRequestResponse>(
          `/trip-invitations/trips/${trip._id}/join-request`,
          {}
        );

      setJoinRequestStatus("pending");
      setMessage(response.data.message);

      window.setTimeout(() => {
        setMessage("");
      }, 2500);
    } catch (error: any) {
      setErrorMessage(
        error.response?.data?.message ||
          "Không thể gửi yêu cầu tham gia"
      );
    } finally {
      setIsProcessingJoinRequest(false);
    }
  };

  const handleCancelJoinRequest = async () => {
    if (!trip) {
      return;
    }

    const isConfirmed = window.confirm(
      ui("Bạn có chắc muốn hủy yêu cầu tham gia không?")
    );

    if (!isConfirmed) {
      return;
    }

    try {
      setIsProcessingJoinRequest(true);
      setErrorMessage("");

      const response =
        await axiosClient.delete<JoinRequestResponse>(
          `/trip-invitations/trips/${trip._id}/join-request`
        );

      setJoinRequestStatus("none");
      setMessage(response.data.message);

      window.setTimeout(() => {
        setMessage("");
      }, 2500);
    } catch (error: any) {
      setErrorMessage(
        error.response?.data?.message ||
          "Không thể hủy yêu cầu tham gia"
      );
    } finally {
      setIsProcessingJoinRequest(false);
    }
  };

  const beginEditing = () => {
    if (!trip) {
      return;
    }

    setTripImages([]);
    setRetainedImages(trip.imageUrls?.length ? trip.imageUrls : (trip.coverImageUrl ? [trip.coverImageUrl] : []));
    setEditForm({
      title: trip.title,
      destination: trip.destination,
      destinationPlace: trip.destinationPlace,
      confirmDestinationChange:false,
      description: trip.description,
      startDate: toDateInputValue(trip.startDate),
      endDate: toDateInputValue(trip.endDate),
      budget: String(trip.budget),
      status: trip.status,
      visibility: trip.visibility,
      isLookingForCompanions:
        trip.isLookingForCompanions,
      maxMembers: String(trip.maxMembers),
    });

    setErrorMessage("");
    setIsEditing(true);
  };

  const updateFormField = <
    Field extends keyof EditTripForm,
  >(
    field: Field,
    value: EditTripForm[Field]
  ) => {
    setEditForm((currentForm) =>
      currentForm
        ? {
            ...currentForm,
            [field]: value,
          }
        : currentForm
    );
  };

  const handleSaveTrip = async (
    event: FormEvent<HTMLFormElement>
  ) => {
    event.preventDefault();

    if (!trip || !editForm) {
      return;
    }

    if (
      !editForm.title.trim() ||
      !editForm.destinationPlace
    ) {
      setErrorMessage(
        "Tên chuyến đi và điểm đến không được để trống"
      );
      return;
    }

    if (editForm.endDate < editForm.startDate) {
      setErrorMessage(
        "Ngày kết thúc phải bằng hoặc sau ngày bắt đầu"
      );
      return;
    }

    const parsedMaxMembers = Number(
      editForm.maxMembers
    );

    if (
      !Number.isInteger(parsedMaxMembers) ||
      parsedMaxMembers < 2 ||
      parsedMaxMembers > 100
    ) {
      setErrorMessage(
        "Số người tối đa phải là số nguyên từ 2 đến 100"
      );
      return;
    }

    if (
      parsedMaxMembers <
      trip.members.length + 1
    ) {
      setErrorMessage(
        "Số người tối đa không được nhỏ hơn số thành viên hiện tại"
      );
      return;
    }

    if (
      editForm.isLookingForCompanions &&
      editForm.visibility !== "public"
    ) {
      setErrorMessage(
        "Chuyến đi phải được công khai khi tìm bạn đồng hành"
      );
      return;
    }

    try {
      setIsSaving(true);
      setErrorMessage("");

      const response =
        await axiosClient.put<TripResponse>(
          `/trips/${trip._id}`,
          tripUploadBody({
            title: editForm.title.trim(),
            destination:
              editForm.destination.trim(),
            destinationPlace: editForm.destinationPlace,
            confirmDestinationChange: editForm.confirmDestinationChange,
            description:
              editForm.description.trim(),
            startDate: editForm.startDate,
            endDate: editForm.endDate,
            budget: editForm.budget
              ? Number(editForm.budget)
              : 0,
            status: editForm.status,
            visibility: editForm.visibility,
            isLookingForCompanions:
              editForm.isLookingForCompanions,
            maxMembers: parsedMaxMembers,
          }, tripImages, retainedImages)
        );

      setTrip(response.data.trip);
      setIsEditing(false);
      setMessage("Cập nhật chuyến đi thành công");

      window.setTimeout(() => {
        setMessage("");
      }, 2500);
    } catch (error: any) {
      setErrorMessage(
        error.response?.data?.message ||
          "Không thể cập nhật chuyến đi"
      );
    } finally {
      setIsSaving(false);
    }
  };

  const handleDeleteTrip = async () => {
    if (!trip) {
      return;
    }

    const isConfirmed = window.confirm(t("cancelTripConfirm"));

    if (!isConfirmed) {
      return;
    }

    try {
      setIsDeleting(true);

      await axiosClient.delete(
        `/trips/${trip._id}`
      );

      navigate("/trips", {
        replace: true,
      });
    } catch (error: any) {
      setErrorMessage(
        error.response?.data?.message ||
          t("cancelTripError")
      );
      setIsDeleting(false);
    }
  };

  const openEditActivityForm = (
    activity: TripActivityData
  ) => {
    setEditingActivityId(activity._id);
    setActivityForm({
      activityDate: toDateInputValue(
        activity.activityDate
      ),
      startTime: activity.startTime,
      endTime: activity.endTime,
      title: activity.title,
      location: activity.location,
      description: activity.description,
      estimatedCost:
        activity.estimatedCost > 0
          ? String(activity.estimatedCost)
          : "",
    });
    setErrorMessage("");
    setIsActivityFormOpen(true);
  };

  const closeActivityForm = () => {
    setIsActivityFormOpen(false);
    setEditingActivityId(null);
    setActivityForm(emptyActivityForm);
  };

  const updateActivityFormField = (
    field: keyof ActivityFormData,
    value: string
  ) => {
    setActivityForm((currentForm) => ({
      ...currentForm,
      [field]: value,
    }));
  };

  const handleSaveActivity = async (
    event: FormEvent<HTMLFormElement>
  ) => {
    event.preventDefault();

    if (!trip) return;

    if (
      !activityForm.title.trim() ||
      !activityForm.activityDate ||
      !activityForm.startTime
    ) {
      setErrorMessage(
        "Hãy nhập tên, ngày và giờ bắt đầu của hoạt động"
      );
      return;
    }

    if (
      activityForm.endTime &&
      activityForm.endTime < activityForm.startTime
    ) {
      setErrorMessage(
        "Giờ kết thúc không được trước giờ bắt đầu"
      );
      return;
    }

    const payload = {
      activityDate: activityForm.activityDate,
      startTime: activityForm.startTime,
      endTime: activityForm.endTime,
      title: activityForm.title.trim(),
      location: activityForm.location.trim(),
      description: activityForm.description.trim(),
      estimatedCost: activityForm.estimatedCost
        ? Number(activityForm.estimatedCost)
        : 0,
    };

    try {
      setIsSavingActivity(true);
      setErrorMessage("");

      const response = editingActivityId
        ? await axiosClient.put<ActivityResponse>(
            `/trips/activities/${editingActivityId}`,
            payload
          )
        : await axiosClient.post<ActivityResponse>(
            `/trips/${trip._id}/activities`,
            payload
          );

      setActivities((currentActivities) => {
        const nextActivities = editingActivityId
          ? currentActivities.map((activity) =>
              activity._id === editingActivityId
                ? response.data.activity
                : activity
            )
          : [...currentActivities, response.data.activity];

        return nextActivities.sort((first, second) => {
          const firstTime = `${first.activityDate}-${first.startTime}`;
          const secondTime = `${second.activityDate}-${second.startTime}`;
          return firstTime.localeCompare(secondTime);
        });
      });

      setMessage(
        editingActivityId
          ? "Cập nhật hoạt động thành công"
          : "Thêm hoạt động thành công"
      );
      closeActivityForm();
      window.setTimeout(() => setMessage(""), 2500);
    } catch (error: any) {
      setErrorMessage(
        error.response?.data?.message ||
          "Không thể lưu hoạt động"
      );
    } finally {
      setIsSavingActivity(false);
    }
  };

  const handleDeleteActivity = async (
    activityId: string
  ) => {
    if (!window.confirm(ui("Bạn muốn xóa hoạt động này?"))) {
      return;
    }

    try {
      setDeletingActivityId(activityId);
      await axiosClient.delete(
        `/trips/activities/${activityId}`
      );
      setActivities((currentActivities) =>
        currentActivities.filter(
          (activity) => activity._id !== activityId
        )
      );
      setMessage("Xóa hoạt động thành công");
      window.setTimeout(() => setMessage(""), 2500);
    } catch (error: any) {
      setErrorMessage(
        error.response?.data?.message ||
          "Không thể xóa hoạt động"
      );
    } finally {
      setDeletingActivityId(null);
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

  const getFirstLetter = (name: string) => {
    return name.trim().charAt(0).toUpperCase() || "U";
  };

  if (isLoading) {
    return (
      <TripDetailShell>
        <div className="trip-detail-status">{ui("Đang tải chuyến đi...")}        </div>
      </TripDetailShell>
    );
  }

  if (!trip) {
    return (
      <TripDetailShell>
        <div className="trip-detail-status error">
          <h2>{ui("Không thể mở chuyến đi")}</h2>
          <p>{<TranslatedText ui text={errorMessage} />}</p>
          <Link to="/trips">{ui("← Quay lại danh sách")}          </Link>
          
        </div>
        
      </TripDetailShell>
    );
  }

  if (invitationPreview) {
    return (
      <TripDetailShell>
        <main className="trip-detail-container">
          <section className="trip-detail-card">
            <h1><TranslatedText text={trip.title} /></h1>
            {(trip.imageUrls?.length ? trip.imageUrls : (trip.coverImageUrl ? [trip.coverImageUrl] : [])).map(url => <img key={url} src={url} alt={trip.title} style={{ maxWidth: "100%", maxHeight: 280, objectFit: "cover" }} />)}
            <p><TranslatedText text={trip.destination} /></p>
            <p>{formatDate(trip.startDate)} ? {formatDate(trip.endDate)}</p>
            <p>{formatBudget(trip.budget)}{trip.budget>0&&<PerPerson/>}</p>
            <p><TranslatedText text={trip.description} /></p>
            <p>{trip.owner.fullName}</p>
            {errorMessage && <p role="alert">{errorMessage}</p>}
            {invitationActions}
            <Link className="trip-membership-button" to="/trip-invitations">{t("invitations")}</Link>
          </section>
        </main>
      </TripDetailShell>
    );
  }

  const isOwner = trip.owner._id === currentUserId;
  const registration=tripRegistration(trip,registrationNow);
  const memberCount=new Set([trip.owner._id,...trip.members.map(member=>member._id)]).size;
  const full=memberCount>=trip.maxMembers;
  const canRecruit=!registration.closed && !full && trip.isLookingForCompanions;
  const phaseKey=tripPhase(trip,registrationNow);
  const phase=tripPhaseLabels[phaseKey];
  const canChangeMembers = trip.status === "planning" || trip.status === "ongoing";
  const canManageActivities = isOwner && canChangeMembers;

  const totalActivityCost = activities.reduce(
    (total, activity) =>
      total + (Number.isFinite(activity.estimatedCost) ? activity.estimatedCost : 0),
    0
  );

  const groupBudget = trip.budget * memberCount;
  const remainingBudget =
    groupBudget - totalActivityCost;

  const budgetProgress =
    trip.budget > 0
      ? Math.min(
          (totalActivityCost / groupBudget) * 100,
          100
        )
      : 0;

  const groupedActivities = activities.reduce<
    Record<string, TripActivityData[]>
  >((groups, activity) => {
    const dateKey = toDateInputValue(
      activity.activityDate
    );
    groups[dateKey] = groups[dateKey] || [];
    groups[dateKey].push(activity);
    return groups;
  }, {});

  return (
    <TripDetailShell>


      <main className="trip-detail-container">
        {message && (
          <div className="trip-detail-alert success">
            {<TranslatedText ui text={message} />}
          </div>
        )}

        {errorMessage && (
          <div className="trip-detail-alert error">
            {<TranslatedText ui text={errorMessage} />}
          </div>
        )}

        <section className="trip-detail-hero">
          {trip.coverImageUrl ? (
            <TranslatedImage
              src={trip.coverImageUrl}
              alt={trip.title}
            />
          ) : (
            <div className="trip-detail-cover-placeholder">
              <CommunityIcon name="map"/>
            </div>
          )}

          <div className="trip-detail-hero-overlay" />

          <div className="trip-detail-hero-content">
            <span className={`detail-status ${phaseKey}`}>
              {<TranslatedText ui text={phase} />}
            </span>
            <h1><TranslatedText text={trip.title} /></h1>
            <div className="trip-hero-metadata">
              <span><CommunityIcon name="pin"/><span><TranslatedText text={trip.destination} /></span></span>
              <span><CommunityIcon name="calendar"/><span>{formatDate(trip.startDate)} – {formatDate(trip.endDate)}</span></span>
            </div>
          </div>
        </section>

          {trip.imageUrls && trip.imageUrls.length > 1 && <div className="trip-detail-gallery">
            {trip.imageUrls.map(url => <a key={url} href={url} target="_blank" rel="noopener noreferrer"><img src={url} alt={trip.title} loading="lazy" style={{ width: 140, height: 100, maxWidth: "100%", objectFit: "cover", borderRadius: 8 }} /></a>)}
          </div>}

        <div className="trip-detail-layout">
          <section className="trip-detail-main">
            <article className="trip-detail-card">
              <div className="trip-detail-card-heading">
                <h2>{ui("Tổng quan chuyến đi")}</h2>

                {isOwner && !isEditing && (
                  <button
                    type="button"
                    className="trip-overview-edit" onClick={beginEditing}
                  ><CommunityIcon name="pencil"/>{ui("Chỉnh sửa")}</button>
                )}
              </div>

              {isEditing && editForm ? (
                <form
                  className="trip-edit-form"
                  onSubmit={handleSaveTrip}
                >
                  <TripImagePicker files={tripImages} onFiles={setTripImages} existing={retainedImages} onExisting={setRetainedImages} disabled={isSaving} />
                  <label>{ui("Tên chuyến đi")}                    <input
                      value={editForm.title}
                      onChange={(event) =>
                        updateFormField(
                          "title",
                          event.target.value
                        )
                      }
                    />
                  </label>

                  <label>{ui("Điểm đến")}                    <PlaceCombobox base="/trips" kind="destination" value={editForm.destinationPlace} onChange={place=>setEditForm(previous=>previous ? ({...previous,destination:place?.name ?? '',destinationPlace:place,confirmDestinationChange:false}) : previous)}/>
                  </label>

                  {editForm.destinationPlace?.id !== trip.destinationPlace?.id && <label><input type="checkbox" checked={editForm.confirmDestinationChange ?? false} onChange={e=>setEditForm(previous=>previous?{...previous,confirmDestinationChange:e.target.checked}:previous)}/>Tôi xác nhận đổi điểm đến. Lịch trình cũ được giữ lại, cần tạo lại AI theo điểm đến mới.</label>}
                  <div className="trip-edit-row">
                    <label>{ui("Ngày bắt đầu")}                      <input
                        type="date"
                        value={editForm.startDate}
                        onChange={(event) =>
                          updateFormField(
                            "startDate",
                            event.target.value
                          )
                        }
                      />
                    </label>

                    <label>{ui("Ngày kết thúc")}                      <input
                        type="date"
                        min={editForm.startDate}
                        value={editForm.endDate}
                        onChange={(event) =>
                          updateFormField(
                            "endDate",
                            event.target.value
                          )
                        }
                      />
                    </label>
                  </div>

                  <div className="trip-edit-row">
                    <label>{ui("Chi phí dự kiến mỗi người")}                      <input
                        type="number"
                        min="0"
                        step="1000"
                        value={editForm.budget}
                        onChange={(event) =>
                          updateFormField(
                            "budget",
                            event.target.value
                          )
                        }
                      />
                    </label>

                    <label>{ui("Trạng thái")}                      <select
                        value={editForm.status}
                        onChange={(event) =>
                          updateFormField(
                            "status",
                            event.target.value as TripStatus
                          )
                        }
                      >
                        {Object.entries(statusLabels).map(
                          ([value, label]) => (
                            <option key={value} value={value}>
                              {<TranslatedText ui text={label} />}
                            </option>
                          )
                        )}
                      </select>
                    </label>
                  </div>

                  <div className="trip-edit-row">
                    <label>{ui("Quyền hiển thị")}                      <select
                        value={editForm.visibility}
                        onChange={(event) => {
                          const nextVisibility =
                            event.target.value as
                              | "private"
                              | "public";

                          setEditForm(
                            (currentForm) =>
                              currentForm
                                ? {
                                    ...currentForm,
                                    visibility:
                                      nextVisibility,
                                    isLookingForCompanions:
                                      nextVisibility ===
                                      "private"
                                        ? false
                                        : currentForm.isLookingForCompanions,
                                  }
                                : currentForm
                          );
                        }}
                      >
                        <option value="private">{ui("Riêng tư")}                        </option>
                        <option value="public">{ui("Công khai")}                        </option>
                      </select>
                    </label>

                    <label>{ui("Số người tối đa")}                      <input
                        type="number"
                        min="2"
                        max="100"
                        value={editForm.maxMembers}
                        onChange={(event) =>
                          updateFormField(
                            "maxMembers",
                            event.target.value
                          )
                        }
                      />
                    </label>
                  </div>

                  <label className="trip-looking-toggle">
                    <input
                      type="checkbox"
                      checked={
                        editForm.isLookingForCompanions
                      }
                      disabled={
                        editForm.visibility !== "public"
                      }
                      onChange={(event) =>
                        updateFormField(
                          "isLookingForCompanions",
                          event.target.checked
                        )
                      }
                    />

                    <span>{ui("Đang tìm thêm bạn đồng hành")}                    </span>
                  </label>

                  {editForm.visibility ===
                    "private" && (
                    <small className="trip-edit-help">{ui("Chọn Công khai để bật chức năng tìm bạn đồng hành.")}                    </small>
                  )}

                  <label>{ui("Mô tả")}                    <textarea
                      rows={5}
                      maxLength={1000}
                      value={editForm.description}
                      onChange={(event) =>
                        updateFormField(
                          "description",
                          event.target.value
                        )
                      }
                    />
                  </label>

                  <div className="trip-edit-actions">
                    <button
                      type="button"
                      disabled={isSaving}
                      onClick={() => {
                        setIsEditing(false);
                        setErrorMessage("");
                      }}
                    >{ui("Hủy")}                    </button>

                    <button
                      className="save-trip-button"
                      type="submit"
                      disabled={isSaving}
                    >
                      {isSaving
                        ? ui("Đang lưu...")
                        : ui("Lưu thay đổi")}
                    </button>
                  </div>
                </form>
              ) : (
                <>
                  <p className="trip-detail-description">
                    {<TranslatedText ui text={trip.description ||
                      "Chuyến đi này chưa có mô tả."} />}
                  </p>
                  <div className="trip-detail-facts">
                    <div>
                      <span>{ui("Ngày bắt đầu")}</span>
                      <strong>
                        {formatDate(trip.startDate)}
                      </strong>
                    </div>
                    <div>
                      <span>{ui("Ngày kết thúc")}</span>
                      <strong>
                        {formatDate(trip.endDate)}
                      </strong>
                    </div>
                    <div>
                      <span>{ui("Chi phí dự kiến")}</span>
                      <strong>
                        {formatBudget(trip.budget)}{trip.budget>0&&<PerPerson/>}
                      </strong>
                    </div>
                    <div>
                      <span>{ui("Số thành viên")}</span>
                      <strong>
                        {memberCount}/
                        {trip.maxMembers} {ui("người")}                      </strong>
                    </div>
                    <div>
                      <span>{ui("Quyền hiển thị")}</span>
                      <strong>
                        {trip.visibility === "public"
                          ? ui("Công khai")
                          : ui("Riêng tư")}
                      </strong>
                    </div>
                    <div>
                      <span>{ui("Tìm bạn đồng hành")}</span>
                      <strong>
                        {canRecruit
                          ? ui("Đang tìm thành viên")
                          : ui(full ? "Đã đủ thành viên" : registration.closed ? "Đã đóng đăng ký" : "Đã tắt")}
                      </strong>
                    </div>
                  </div>
                </>
              )}
            </article>

            <article className="trip-detail-card trip-budget-card">
              <div className="trip-detail-card-heading">
                <div>
                  <h2>{ui("Chi phí chuyến đi")}</h2>
                  <p>{ui("Tổng hợp từ các hoạt động trong lịch trình.")}                  </p>
                </div>
              </div>

              <div className="trip-budget-summary">
                <div>
                  <span>{ui("Ngân sách nhóm")}</span>
                  <strong>
                    {formatBudget(groupBudget)}
                  </strong>
                </div>

                <div>
                  <span>{ui("Đã dự kiến chi")}</span>
                  <strong>
                    {formatBudget(totalActivityCost)}
                  </strong>
                </div>

                <div>
                  <span>{ui("Còn lại")}</span>
                  <strong
                    className={
                      remainingBudget < 0
                        ? "budget-over"
                        : "budget-remaining"
                    }
                  >
                    {formatBudget(remainingBudget)}
                  </strong>
                </div>
              </div>

              {groupBudget > 0 && (
                <>
                  <div className="budget-progress">
                    <div
                      style={{
                        width: `${budgetProgress}%`,
                      }}
                    />
                  </div>

                  <p className="budget-progress-text">{ui("Đã sử dụng")}{" "}
                    {Math.round(
                      (totalActivityCost /
                        groupBudget) *
                        100
                    )}{ui("% ngân sách")}                  </p>
                </>
              )}

              {remainingBudget < 0 && (
                <div className="budget-warning">{ui("Lịch trình đang vượt ngân sách")}{" "}
                  {formatBudget(
                    Math.abs(remainingBudget)
                  )}
                </div>
              )}
            </article>

            <article className="trip-detail-card trip-itinerary-card">
              <AiItinerary key={trip._id} trip={trip} onSaved={getActivities} canEdit={canManageActivities} hasActivities={activities.length > 0} activitiesLoading={isLoadingActivities} />

              {canManageActivities && isActivityFormOpen && (
                <form
                  className="trip-edit-form activity-form"
                  onSubmit={handleSaveActivity}
                >
                  <h3>
                    {editingActivityId
                      ? ui("Sửa hoạt động")
                      : ui("Thêm hoạt động mới")}
                  </h3>

                  <label>{ui("Tên hoạt động")}                    <input
                      value={activityForm.title}
                      onChange={(event) =>
                        updateActivityFormField(
                          "title",
                          event.target.value
                        )
                      }
                      placeholder={ui("Ví dụ: Tham quan Hồ Xuân Hương")}
                      maxLength={200}
                      required
                    />
                  </label>

                  <div className="trip-edit-row">
                    <label>{ui("Ngày")}                      <input
                        type="date"
                        min={toDateInputValue(
                          trip.startDate
                        )}
                        max={toDateInputValue(
                          trip.endDate
                        )}
                        value={activityForm.activityDate}
                        onChange={(event) =>
                          updateActivityFormField(
                            "activityDate",
                            event.target.value
                          )
                        }
                        required
                      />
                    </label>

                    <label>{ui("Giờ bắt đầu")}                      <input
                        type="time"
                        value={activityForm.startTime}
                        onChange={(event) =>
                          updateActivityFormField(
                            "startTime",
                            event.target.value
                          )
                        }
                        required
                      />
                    </label>

                    <label>{ui("Giờ kết thúc")}                      <input
                        type="time"
                        value={activityForm.endTime}
                        onChange={(event) =>
                          updateActivityFormField(
                            "endTime",
                            event.target.value
                          )
                        }
                      />
                    </label>
                  </div>

                  <label>{ui("Địa điểm")}                    <input
                      value={activityForm.location}
                      onChange={(event) =>
                        updateActivityFormField(
                          "location",
                          event.target.value
                        )
                      }
                      placeholder={ui("Địa chỉ hoặc địa điểm")}
                      maxLength={200}
                    />
                  </label>

                  <label>{ui("Mô tả")}                    <textarea
                      value={activityForm.description}
                      onChange={(event) =>
                        updateActivityFormField(
                          "description",
                          event.target.value
                        )
                      }
                      placeholder={ui("Ghi chú cho hoạt động...")}
                      rows={3}
                      maxLength={1000}
                    />
                  </label>

                  <label>{ui("Chi phí dự kiến (VNĐ)")}                    <input
                      type="number"
                      min="0"
                      value={activityForm.estimatedCost}
                      onChange={(event) =>
                        updateActivityFormField(
                          "estimatedCost",
                          event.target.value
                        )
                      }
                      placeholder="0"
                    />
                  </label>

                  <div className="trip-edit-actions">
                    <button
                      type="button"
                      onClick={closeActivityForm}
                    >{ui("Hủy")}                    </button>
                    <button
                      type="submit"
                      disabled={isSavingActivity}
                    >
                      {isSavingActivity
                        ? ui("Đang lưu...")
                        : editingActivityId
                          ? ui("Lưu thay đổi")
                          : ui("Thêm hoạt động")}
                    </button>
                  </div>
                </form>
              )}

              {isLoadingActivities || activities.length === 0 ? null : (
                <div className="trip-timeline">
                  {Object.entries(groupedActivities).map(
                    ([date, dateActivities]) => (
                      <section
                        className="trip-timeline-day"
                        key={date}
                      >
                        <h3>🗓️ {formatDate(date)}</h3>

                        <div className="trip-activities-list">
                          {dateActivities.map((activity) => {
                            const canManageActivity = canManageActivities;

                            return (
                              <article
                                className="trip-activity-item"
                                key={activity._id}
                              >
                                <div className="activity-time">
                                  <strong>
                                    {activity.startTime}
                                  </strong>
                                  {activity.endTime && (
                                    <span>
                                      – {activity.endTime}
                                    </span>
                                  )}
                                </div>

                                <div className="activity-content">
                                  <h4>{<TranslatedText text={activity.title} />}</h4>
                                  {activity.location && (
                                    <p>
                                      <CommunityIcon name="pin"/> {<TranslatedText text={activity.location} />}
                                    </p>
                                  )}
                                  {activity.description && (
                                    <p>{<TranslatedText text={activity.description} />}</p>
                                  )}
                                  {activity.estimatedCost > 0 && (
                                    <small>{ui("Chi phí:")} {formatBudget(
                                        activity.estimatedCost
                                      )}
                                    </small>
                                  )}
                                </div>

                                {canManageActivity && (
                                  <div className="activity-actions">
                                    <button
                                      type="button"
                                      onClick={() =>
                                        openEditActivityForm(
                                          activity
                                        )
                                      }
                                    >{ui("Sửa")}                                    </button>
                                    <button
                                      type="button"
                                      disabled={
                                        deletingActivityId ===
                                        activity._id
                                      }
                                      onClick={() =>
                                        handleDeleteActivity(
                                          activity._id
                                        )
                                      }
                                    >
                                      {deletingActivityId ===
                                      activity._id
                                        ? ui("Đang xóa...")
                                        : ui("Xóa")}
                                    </button>
                                  </div>
                                )}
                              </article>
                            );
                          })}
                        </div>
                      </section>
                    )
                  )}
                </div>
              )}
            </article>
          </section>

          <aside className="trip-detail-sidebar">
            {!isOwner && (
              <section className="trip-detail-card join-trip-card">
                <h2>{ui("Tham gia chuyến đi")}</h2>

                {isLoadingJoinRequest ? (
                  <p>{ui("Đang kiểm tra trạng thái...")}</p>
                ) : (joinRequestStatus === "member" || trip.members.some(member => member._id === currentUserId)) ? (
                  <div className="join-request-result success"><CommunityIcon name="check-circle"/><h3>{ui("Đã tham gia")}</h3>{ui("Bạn đã là thành viên của chuyến đi.")}                  </div>
                ) : registration.closed ? (
                  <div className="join-request-result closed"><CommunityIcon name="calendar"/><h3>{ui(trip.status==='cancelled'?'Đã hủy':registration.ended?'Đã kết thúc':'Đã đóng đăng ký')}</h3><p>{ui(registration.ended?'Chuyến đi đã kết thúc và không còn nhận thành viên mới.':'Chuyến đi đã đóng đăng ký và không còn nhận thành viên mới.')}</p>{joinRequestStatus==='pending'&&<button type="button" className="cancel-join-request-button" disabled={isProcessingJoinRequest} onClick={handleCancelJoinRequest}>{ui('Hủy yêu cầu')}</button>}</div>
                ) : full ? (<p>{ui('Chuyến đi đã đủ thành viên')}</p>) : incomingInvitationId ? (
                  invitationActions
                ) : joinRequestStatus === "pending" ? (
                  <>
                    <div className="join-request-result pending"><CommunityIcon name="clock"/><h3>{ui("Đang chờ phản hồi")}</h3>{ui("Yêu cầu của bạn đã được gửi đến chủ chuyến đi.")}                    </div>

                    <button
                      className="cancel-join-request-button"
                      type="button"
                      disabled={isProcessingJoinRequest}
                      onClick={handleCancelJoinRequest}
                    >
                      {isProcessingJoinRequest
                        ? ui("Đang xử lý...")
                        : ui("Hủy yêu cầu")}
                    </button>
                  </>
                ) : trip.visibility === "public" &&
                  trip.isLookingForCompanions ? (
                  <>
                    <p>{ui("Chuyến đi đang tìm thêm bạn đồng hành. Gửi yêu cầu để chủ chuyến đi xem xét.")}                    </p>

                    <button
                      className="send-join-request-button"
                      type="button"
                      disabled={
                        isProcessingJoinRequest ||
                        full
                      }
                      onClick={handleSendJoinRequest}
                    >
                      {isProcessingJoinRequest
                        ? ui("Đang gửi...")
                        : full
                          ? ui("Chuyến đi đã đủ người")
                          : ui("Gửi yêu cầu tham gia")}
                    </button>
                  </>
                ) : (
                  <div className="join-request-result closed">{ui("Chuyến đi hiện không nhận thêm thành viên.")}                  </div>
                )}
              </section>
            )}

            <section className="trip-detail-card">
              <h2>{ui("Chủ chuyến đi")}</h2>
              <Link
                className="trip-member"
                to={`/users/${trip.owner._id}`}
              >
                <div>
                  {trip.owner.avatarUrl ? (
                    <img
                      src={trip.owner.avatarUrl}
                      alt={trip.owner.fullName}
                    />
                  ) : (
                    getFirstLetter(trip.owner.fullName)
                  )}
                </div>
                <span>
                  <strong>{trip.owner.fullName}</strong>
                  <small>{ui("Người tổ chức")}</small>
                </span>
              </Link>
            </section>

            <section className="trip-detail-card">
              <div className="trip-detail-card-heading">
                <div>
                  <h2>{ui("Thành viên")}</h2>
                  <span>
                    {trip.members.length} {ui("người")}                  </span>
                </div>

                {isOwner && canRecruit && (
                  <button
                    type="button"
                    onClick={() =>
                      setIsInviteMemberOpen(true)
                    }
                  >{ui("+ Mời")}                  </button>
                )}
              </div>

              {trip.members.length === 0 ? (
                <p className="members-empty">{ui("Chưa có thành viên tham gia.")}                </p>
              ) : (
                <div className="trip-members-list">
                  {trip.members.map((member) => (
                    <div className="trip-member-action-row" key={member._id}>
                    <Link
                      className="trip-member"
                      to={`/users/${member._id}`}
                    >
                      <div>
                        {member.avatarUrl ? (
                          <img
                            src={member.avatarUrl}
                            alt={member.fullName}
                          />
                        ) : (
                          getFirstLetter(member.fullName)
                        )}
                      </div>
                      <span>
                        <strong>{member.fullName}</strong>
                        <small>{ui("Thành viên")}</small>
                      </span>
                    </Link>
                    {isOwner && canChangeMembers && member._id !== trip.owner._id && (
                      <div className="trip-member-menu" ref={memberMenuId === member._id ? memberMenuRef : undefined}>
                        <button type="button" className="trip-member-menu-trigger" aria-label={ui("Quản lý thành viên")}
                          aria-expanded={memberMenuId === member._id} onClick={() => setMemberMenuId(current => current === member._id ? null : member._id)}>
                          <CommunityIcon name="ellipsis"/>
                        </button>
                        {memberMenuId === member._id && <div className="trip-member-dropdown">
                          <Link to={`/users/${member._id}`} onClick={() => setMemberMenuId(null)}><CommunityIcon name="user"/>{ui("Xem hồ sơ")}</Link>
                          <button type="button" className="trip-member-remove" onClick={() => {
                            setMemberMenuId(null); setMemberError(""); setMemberAction({ memberId: member._id, leaving: false });
                          }}><CommunityIcon name="user-minus"/>{ui("Loại khỏi chuyến đi")}</button>
                        </div>}
                      </div>
                    )}
                    </div>
                  ))}
                </div>
              )}
            </section>

            {isOwner && (
              <section className="trip-detail-card">
                <h2>{t("tripSentInvitations")}</h2>
                {sentLoading ? <p>{t("tripSentLoading")}</p> : sentError ? (
                  <div role="alert"><p>{t("tripSentError")}</p><button type="button" className="trip-membership-button" onClick={() => setSentRefresh((value) => value + 1)}>{t("tripSentRetry")}</button></div>
                ) : sentInvitations.length === 0 ? <p>{t("tripNoSentInvitations")}</p> : (
                  <div className="trip-members-list">
                    {sentInvitations.map((invitation) => (
                      <div className="trip-member-action-row" key={invitation._id}>
                        <div className="trip-member">
                          <div>{invitation.recipient?.avatarUrl ? <img src={invitation.recipient.avatarUrl} alt={invitation.recipient.fullName} /> : getFirstLetter(invitation.recipient?.fullName || "?")}</div>
                          <span><strong>{invitation.recipient?.fullName || t("tripUnavailableRecipient")}</strong><small>{registration.closed ? ui("Đã hết hạn") : t("pending")}</small></span>
                        </div>
                        <button type="button" className="trip-membership-button" onClick={() => {
                          setMemberError(""); setMemberAction({ memberId: "", leaving: false, invitationId: invitation._id });
                        }}>{t("tripCancelInvitation")}</button>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            )}

            {!isOwner && canChangeMembers && trip.members.some((member) => member._id === currentUserId) && (
              <button type="button" className="trip-membership-button" onClick={() => {
                setMemberError(""); setMemberAction({ memberId: currentUserId, leaving: true });
              }}>{ui("R\u1eddi chuy\u1ebfn")}</button>
            )}

            {isOwner && (
              <button
                className="delete-trip-detail-button"
                type="button"
                disabled={isDeleting}
                onClick={handleDeleteTrip}
              >
                {isDeleting
                  ? t("cancelTripBusy")
                  : t("cancelTripAction")}
              </button>
            )}
          </aside>
        </div>
        {isOwner && canRecruit && <TripCompanionSuggestions tripId={trip._id}
          memberIds={[trip.owner._id, ...trip.members.map(member => member._id)]}
          canInvite={isOwner && canChangeMembers && canRecruit}
          revision={tripRevision} />}
      </main>

      {memberAction && (
        <div className="invite-member-overlay" onMouseDown={() => { if (!memberRequestRef.current) setMemberAction(null); }}>
          <section className="invite-member-modal trip-membership-confirm" ref={memberDialogRef}
            role="dialog" aria-modal="true" aria-labelledby="trip-membership-title" tabIndex={-1}
            onMouseDown={(event) => event.stopPropagation()}>
            <h2 id="trip-membership-title">{memberAction.invitationId ? t("tripCancelInvitation") : ui(memberAction.leaving ? "R\u1eddi chuy\u1ebfn" : "Loại thành viên?")}</h2>
            <p>{memberAction.invitationId ? t("tripConfirmCancelInvitation") : ui(memberAction.leaving ? "B\u1ea1n c\u00f3 ch\u1eafc ch\u1eafn mu\u1ed1n r\u1eddi chuy\u1ebfn \u0111i n\u00e0y?" : "B\u1ea1n c\u00f3 ch\u1eafc ch\u1eafn mu\u1ed1n lo\u1ea1i th\u00e0nh vi\u00ean n\u00e0y kh\u1ecfi chuy\u1ebfn \u0111i?")}</p>
            {memberError && <p role="alert">{memberError}</p>}
            <div className="trip-membership-confirm-actions">
              <button type="button" className="trip-membership-button" disabled={isChangingMember} onClick={() => setMemberAction(null)}>{ui("H\u1ee7y")}</button>
              <button type="button" className="trip-membership-button trip-membership-confirm-submit" disabled={isChangingMember} onClick={() => void confirmMemberAction()}>
                {memberAction.invitationId && !isChangingMember ? t("tripCancelInvitation") : ui(isChangingMember ? "\u0110ang x\u1eed l\u00fd..." : memberAction.leaving ? "R\u1eddi chuy\u1ebfn" : "Loại thành viên")}
              </button>
            </div>
          </section>
        </div>
      )}

      {isInviteMemberOpen && canRecruit && (
        <InviteTripMemberModal
          tripId={trip._id}
          existingMemberIds={[
            trip.owner._id,
            ...trip.members.map(
              (member) => member._id
            ),
          ]}
          onClose={() =>
            setIsInviteMemberOpen(false)
          }
        />
      )}
    </TripDetailShell>
  );
}

export default TripDetailPage;
