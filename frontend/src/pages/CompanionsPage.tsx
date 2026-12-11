import {tripPhase} from "../../../shared/tripRegistration.mts";
import PerPerson from "../components/PerPerson";
import { useTripUpdates } from "../hooks/useTripUpdates";
import { TranslatedImage } from "../components/TranslatedText";
import TranslatedText from "../components/TranslatedText";
import { useLanguage as useSiteLanguage } from "../contexts/LanguageContext";
import type { ReactNode } from "react";
import CommunityLayout from "../components/layout/CommunityLayout";
import CommunitySidebar from "../components/layout/CommunitySidebar";
import CommunityIcon from "../components/layout/CommunityIcon";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  Link,
  useNavigate,
} from "react-router-dom";

import axiosClient from "../api/axiosClient";
import "../styles/companions.css";

interface CompanionOwner {
  _id: string;
  fullName: string;
  avatarUrl?: string;
}

interface CompanionMember {
  _id: string;
  fullName: string;
  avatarUrl?: string;
}

interface CompanionTrip {
  _id: string;
  owner: CompanionOwner | null;
  title: string;
  destination: string;
  description: string;
  startDate: string;
  endDate: string;
  budget: number;
  coverImageUrl: string;
  members: CompanionMember[];
  maxMembers: number;
  status:
    | "planning"
    | "ongoing"
    | "completed"
    | "cancelled";
  visibility: "public" | "private";
  isLookingForCompanions: boolean;
  createdAt: string;
}

interface CompanionTripsResponse {
  success: boolean;
  trips: CompanionTrip[];
}

type JoinRequestStatus =
  | "unknown"
  | "accepted"
  | "rejected"
  | "none"
  | "pending"
  | "owner"
  | "member";

interface JoinRequestStatusResponse {
  success: boolean;
  requestStatus: JoinRequestStatus;
  invitationId: string | null;
}

// Presentation only: reuse the signed-in account snapshot without new requests.
function CompanionsCommunityShell({ children }: { children: ReactNode }) {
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

function CompanionsPage() {
  const tripRevision = useTripUpdates();
  const { ui } = useSiteLanguage();
  const navigate = useNavigate();
  const { language } = useSiteLanguage();
  const pendingActions = useRef(new Set<string>());

  const [trips, setTrips] = useState<
    CompanionTrip[]
  >([]);

  const [searchText, setSearchText] =
    useState("");

  const [isLoading, setIsLoading] =
    useState(true);

  const [message, setMessage] =
    useState("");

  const [requestStatuses, setRequestStatuses] =
    useState<Record<string, JoinRequestStatus>>(
      {}
    );

  const [processingTripId, setProcessingTripId] =
    useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const getCompanionTrips = async () => {
      try {
        setIsLoading(true);
        setMessage("");

        const response =
          await axiosClient.get<CompanionTripsResponse>(
            "/trips/companions"
          );
        const loadedTrips = response.data.trips.filter(trip => trip.owner?._id);
        if (!active) return;

        setTrips(loadedTrips);

        const statusResults = await Promise.all(
          loadedTrips.map(async (trip) => {
            try {
              const statusResponse =
                await axiosClient.get<JoinRequestStatusResponse>(
                  `/trip-invitations/trips/${trip._id}/join-request`
                );

              return [
                trip._id,
                statusResponse.data.success ? statusResponse.data.requestStatus : "unknown",
              ] as const;
            } catch {
              return [trip._id, "unknown"] as const;
            }
          })
        );

        if (!active) return;
        setRequestStatuses(
          Object.fromEntries(statusResults)
        );
      } catch (error: any) {
        if (!active) return;
        setMessage(
          error.response?.data?.message ||
            "Không thể lấy danh sách chuyến đi"
        );

        if (error.response?.status === 401) {
          localStorage.removeItem("token");
          localStorage.removeItem("user");
          navigate("/login");
        }
      } finally {
        if (active) setIsLoading(false);
      }
    };

    getCompanionTrips();
    return () => { active = false; };
  }, [navigate, tripRevision]);

  const [recruitmentNow,setRecruitmentNow]=useState(Date.now);
  useEffect(()=>{const timer=window.setInterval(()=>setRecruitmentNow(Date.now()),15000);return()=>window.clearInterval(timer);},[]);
  const filteredTrips = useMemo(() => {
    const openTrips=trips.filter(trip=>tripPhase(trip,recruitmentNow)==="recruiting");
    const keyword = searchText
      .trim()
      .toLocaleLowerCase("vi");

    if (!keyword) {
      return openTrips;
    }

    return openTrips.filter((trip) => {
      return (
        trip.title
          .toLocaleLowerCase("vi")
          .includes(keyword) ||
        trip.destination
          .toLocaleLowerCase("vi")
          .includes(keyword) ||
        trip.description
          .toLocaleLowerCase("vi")
          .includes(keyword)
      );
    });
  }, [searchText, trips,recruitmentNow]);

  const formatDate = (value: string) => {
    return new Date(value).toLocaleDateString(
      "vi-VN"
    );
  };

  const formatMoney = (value: number) => {
    return new Intl.NumberFormat("vi-VN").format(
      value
    );
  };

  const getFirstLetter = (
    fullName: string
  ) => {
    return (
      fullName
        .trim()
        .charAt(0)
        .toUpperCase() || "U"
    );
  };

  const handleSendJoinRequest = async (
    tripId: string
  ) => {
    if (!["none", "rejected"].includes(requestStatuses[tripId] ?? "unknown")) return;
    if (pendingActions.current.has(tripId)) return;
    pendingActions.current.add(tripId);
    try {
      setProcessingTripId(tripId);
      setMessage("");

      await axiosClient.post(
        `/trip-invitations/trips/${tripId}/join-request`,
        {
          message:
            "Tôi muốn tham gia chuyến đi này",
        }
      );

      setRequestStatuses((currentStatuses) => ({
        ...currentStatuses,
        [tripId]: "pending",
      }));

      setMessage(
        "Đã gửi yêu cầu tham gia đến chủ chuyến đi"
      );
    } catch (error: any) {
      setMessage(
        error.response?.data?.message ||
          "Không thể gửi yêu cầu tham gia"
      );
    } finally {
      pendingActions.current.delete(tripId);
      setProcessingTripId(current => current === tripId ? null : current);
    }
  };

  const handleCancelJoinRequest = async (
    tripId: string
  ) => {
    if (pendingActions.current.has(tripId)) return;
    pendingActions.current.add(tripId);
    try {
      setProcessingTripId(tripId);
      setMessage("");

      await axiosClient.delete(
        `/trip-invitations/trips/${tripId}/join-request`
      );

      setRequestStatuses((currentStatuses) => ({
        ...currentStatuses,
        [tripId]: "rejected",
      }));

      setMessage("Đã hủy yêu cầu tham gia");
    } catch (error: any) {
      setMessage(
        error.response?.data?.message ||
          "Không thể hủy yêu cầu tham gia"
      );
    } finally {
      pendingActions.current.delete(tripId);
      setProcessingTripId(current => current === tripId ? null : current);
    }
  };

  return (
    <div className="companions-page">
      <CompanionsCommunityShell>
      <section className="companions-container">
        <section className="companions-hero">
          <div>
            <span className="companions-eyebrow">{ui("KẾT NỐI CỘNG ĐỒNG")}            </span>

            <h1>{ui("Tìm bạn đồng hành")}</h1>
          </div>


        </section>

        <section className="companions-toolbar">
          <div>
            <h2>{ui("Chuyến đi đang tuyển thành viên")}</h2>

            <p>{ui("Có")} {filteredTrips.length} {ui("chuyến đi phù hợp")}            </p>
          </div>

          <input
            type="search"
            aria-label={ui("Tìm chuyến đi đồng hành")}
            value={searchText}
            onChange={(event) =>
              setSearchText(event.target.value)
            }
            placeholder={ui("Tìm theo địa điểm hoặc tên chuyến đi...")}
          />
        </section>

        {message && (
          <div className="companions-message">
            {<TranslatedText ui text={message} />}
          </div>
        )}

        {isLoading ? (
          <div className="companions-status">{ui("Đang tải danh sách chuyến đi...")}          </div>
        ) : filteredTrips.length === 0 ? (
          <div className="companions-empty">
            <span><CommunityIcon name="map" /></span>
            <h2>{ui("Chưa có chuyến đi phù hợp")}</h2>
            <p>{ui("Hãy thử tìm bằng từ khóa khác hoặc tạo một chuyến đi công khai.")}            </p>

            <Link to="/trips">{ui("Tạo chuyến đi")}            </Link>
          </div>
        ) : (
          <section className="companions-list">
            {filteredTrips.map((trip) => (
              <article
                className="companion-trip-card"
                key={trip._id}
              >
                <div className="companion-trip-cover">
                  {trip.coverImageUrl ? (
                    <TranslatedImage
                      src={trip.coverImageUrl}
                      alt={trip.title}
                    />
                  ) : (
                    <span><CommunityIcon name="map" /></span>
                  )}

                  <span className="companion-trip-status">{ui("Đang tìm bạn đồng hành")}                  </span>
                </div>

                <div className="companion-trip-content">
                  <div className="companion-owner">
                    <div className="companion-owner-avatar">
                      {trip.owner?.avatarUrl ? (
                        <img
                          src={trip.owner?.avatarUrl}
                          alt={trip.owner?.fullName ?? ""}
                        />
                      ) : (
                        getFirstLetter(
                          trip.owner?.fullName ?? ""
                        )
                      )}
                    </div>

                    <div>
                      <strong>
                        {trip.owner?.fullName ?? ""}
                      </strong>
                      <span>{ui("Người tổ chức")}</span>
                    </div>
                  </div>

                  <div className="companion-trip-heading">
                    <div>
                      <span>
                        <CommunityIcon name="pin" /> {<TranslatedText text={trip.destination} />}
                      </span>

                      <h2>{<TranslatedText text={trip.title} />}</h2>
                    </div>

                    <span className="companion-capacity">
                      {Math.min(
                        trip.members.length + 1,
                        trip.maxMembers
                      )}
                      /{trip.maxMembers} {ui("người")}                    </span>
                  </div>

                  {trip.description && (
                    <p className="companion-description">
                      {<TranslatedText text={trip.description} />}
                    </p>
                  )}

                  <div className="companion-trip-information">
                    <span>
                      <CommunityIcon name="calendar"/> {formatDate(trip.startDate)}
                      {" – "}
                      {formatDate(trip.endDate)}
                    </span>

                    <span>
                      <CommunityIcon name="wallet"/> {formatMoney(trip.budget)} {ui("đ")}{trip.budget>0&&<PerPerson/>}                    </span>
                  </div>

                  <div className="companion-trip-actions">
                    <Link
                      className="companion-detail-link"
                      to={`/trips/${trip._id}`}
                    >{ui("Xem chi tiết chuyến đi")}                    </Link>

                    {(requestStatuses[trip._id] === "none" || requestStatuses[trip._id] === "rejected") && (
                      <button
                        className="send-join-request-button"
                        type="button"
                        disabled={
                          processingTripId === trip._id
                        }
                        onClick={() =>
                          handleSendJoinRequest(
                            trip._id
                          )
                        }
                      >
                        {processingTripId === trip._id
                          ? ui("Đang gửi...")
                          : ui("Yêu cầu tham gia")}
                      </button>
                    )}

                    {requestStatuses[trip._id] ===
                      "pending" && (
                      <button
                        className="cancel-join-request-button"
                        type="button"
                        disabled={
                          processingTripId === trip._id
                        }
                        onClick={() =>
                          handleCancelJoinRequest(
                            trip._id
                          )
                        }
                      >
                        {processingTripId === trip._id
                          ? ui("Đang hủy...")
                          : ui("Hủy yêu cầu")}
                      </button>
                    )}

                    {requestStatuses[trip._id] === "unknown" && <span className="join-request-label" role="status">
                      {language === "vi" ? "Kh\u00f4ng th\u1ec3 t\u1ea3i tr\u1ea1ng th\u00e1i y\u00eau c\u1ea7u" : "Unable to load request status"}
                    </span>}
                    {requestStatuses[trip._id] === "accepted" && <span className="join-request-label">
                      {language === "vi" ? "Y\u00eau c\u1ea7u \u0111\u00e3 \u0111\u01b0\u1ee3c ch\u1ea5p nh\u1eadn" : "Request accepted"}
                    </span>}
                    {requestStatuses[trip._id] === "rejected" && <span className="join-request-label">
                      {language === "vi" ? "Y\u00eau c\u1ea7u \u0111\u00e3 b\u1ecb t\u1eeb ch\u1ed1i/h\u1ee7y" : "Request rejected/cancelled"}
                    </span>}
                    {requestStatuses[trip._id] ===
                      "member" && (
                      <span className="join-request-label member">{ui("✓ Bạn đã tham gia")}                      </span>
                    )}
                  </div>
                </div>
              </article>
            ))}
          </section>
        )}
      </section>
      </CompanionsCommunityShell>
    </div>
  );
}

export default CompanionsPage;
