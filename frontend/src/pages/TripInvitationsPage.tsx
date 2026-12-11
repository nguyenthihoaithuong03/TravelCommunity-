import CommunityIcon from "../components/layout/CommunityIcon";
import {tripRegistration} from "../../../shared/tripRegistration.mts";
import { useTripUpdates } from "../hooks/useTripUpdates";
import { TranslatedImage } from "../components/TranslatedText";
import TranslatedText from "../components/TranslatedText";
import { useLanguage as useSiteLanguage } from "../contexts/LanguageContext";
import type { ReactNode } from "react";
import CommunityLayout from "../components/layout/CommunityLayout";
import CommunitySidebar from "../components/layout/CommunitySidebar";
import { useEffect, useState } from "react";
import {
  Link,
  useNavigate,
} from "react-router-dom";

import axiosClient from "../api/axiosClient";
import "../styles/tripInvitations.css";

type InvitationStatus =
  | "pending"
  | "accepted"
  | "rejected";

type RequestType =
  | "invite"
  | "join_request";

interface InvitationUser {
  _id: string;
  fullName: string;
  avatarUrl?: string;
}

interface InvitationTrip {
  _id: string;
  title: string;
  destination: string;
  startDate: string;
  endDate: string;
  coverImageUrl?: string;
  status: string;
  isActive: boolean;
  isLookingForCompanions?: boolean;
}

interface TripInvitationData {
  _id: string;
  trip: InvitationTrip | null;
  sender: InvitationUser;
  recipient: InvitationUser;
  requestType?: RequestType;
  status: InvitationStatus;
  message: string;
  createdAt: string;
}

interface InvitationsResponse {
  success: boolean;
  invitations: TripInvitationData[];
}

interface RespondInvitationResponse {
  success: boolean;
  message: string;
  invitation: TripInvitationData;
  tripId?: string;
}

const statusLabels: Record<
  InvitationStatus,
  string
> = {
  pending: "Đang chờ",
  accepted: "Đã đồng ý",
  rejected: "Đã từ chối",
};

// Presentation only: reuse the signed-in account snapshot without new requests.
function TripInvitationsCommunityShell({ children, count }: { children: ReactNode; count: number }) {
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
        pendingInvitationCount: count,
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
              <CommunitySidebar currentUserId={currentUserId} pendingInvitationCount={count} />
            </div>
          </section>
        </div>
      )}>
      {children}
    </CommunityLayout>
  );
}

function TripInvitationsPage() {
  const tripRevision = useTripUpdates();
  const { ui } = useSiteLanguage();
  const navigate = useNavigate();

  const [invitations, setInvitations] =
    useState<TripInvitationData[]>([]);
  const [isLoading, setIsLoading] =
    useState(true);
  const [processingId, setProcessingId] =
    useState<string | null>(null);
  const [message, setMessage] = useState("");
  const [errorMessage, setErrorMessage] =
    useState("");

  useEffect(() => {
    const getInvitations = async () => {
      try {
        setIsLoading(true);

        const response =
          await axiosClient.get<InvitationsResponse>(
            "/trip-invitations/my"
          );

        setInvitations(
          response.data.invitations
        );
      } catch (error: any) {
        setErrorMessage(
          error.response?.data?.message ||
            "Không thể lấy lời mời chuyến đi"
        );

        if (error.response?.status === 401) {
          localStorage.removeItem("token");
          localStorage.removeItem("user");
          navigate("/login");
        }
      } finally {
        setIsLoading(false);
      }
    };

    void getInvitations();
  }, [navigate, tripRevision]);

  const getFirstLetter = (fullName: string) => {
    return (
      fullName.trim().charAt(0).toUpperCase() ||
      "U"
    );
  };

  const formatDate = (dateValue: string) => {
    return new Date(dateValue).toLocaleDateString(
      "vi-VN"
    );
  };

  const handleRespond = async (
    invitation: TripInvitationData,
    action: "accept" | "reject"
  ) => {
    try {
      setProcessingId(invitation._id);
      setMessage("");
      setErrorMessage("");

      const response =
        await axiosClient.patch<RespondInvitationResponse>(
          `/trip-invitations/${invitation._id}/respond`,
          { action }
        );

      setInvitations((currentInvitations) =>
        currentInvitations.map(
          (currentInvitation) =>
            currentInvitation._id ===
            invitation._id
              ? response.data.invitation
              : currentInvitation
        )
      );

      setMessage(response.data.message);
    } catch (error: any) {
      setErrorMessage(
        error.response?.data?.message ||
          "Không thể xử lý lời mời"
      );
    } finally {
      setProcessingId(null);
    }
  };

  const [invitationNow,setInvitationNow]=useState(Date.now);
  useEffect(()=>{const timer=window.setInterval(()=>setInvitationNow(Date.now()),15000);return()=>window.clearInterval(timer);},[]);
  const expired=(invitation:TripInvitationData)=>invitation.status==='pending' && (!invitation.trip || tripRegistration(invitation.trip,invitationNow).closed);
  const pendingCount = invitations.filter(
    (invitation) =>
      invitation.status === "pending" && !expired(invitation)
  ).length;

  return (
    <div className="trip-invitations-page">
      <TripInvitationsCommunityShell count={pendingCount}>
      <section className="trip-invitations-container">
        <section className="trip-invitations-title">
          <div>
            <span>{ui("LỜI MỜI & YÊU CẦU")}</span>
            <h1>{ui("Lời mời chuyến đi")}</h1>
          </div>

        </section>

        {message && (
          <div className="trip-invitations-alert success">
            {<TranslatedText ui text={message} />}
          </div>
        )}

        {errorMessage && (
          <div className="trip-invitations-alert error">
            {<TranslatedText ui text={errorMessage} />}
          </div>
        )}

        {isLoading ? (
          <div className="trip-invitations-empty">{ui("Đang tải dữ liệu...")}          </div>
        ) : invitations.length === 0 ? (
          <div className="trip-invitations-empty">
            <span><CommunityIcon name="ticket"/></span>
            <h2>{ui("Chưa có lời mời hoặc yêu cầu")}</h2>
            <p>{ui("Các lời mời và yêu cầu tham gia mới sẽ xuất hiện tại đây.")}            </p>
          </div>
        ) : (
          <div className="trip-invitations-list">
            {invitations.map((invitation) => {
              const isJoinRequest =
                invitation.requestType ===
                "join_request";

              return (
                <article
                  className={`trip-invitation-card ${invitation.status}`}
                  key={invitation._id}
                >
                  <div className="invitation-user-avatar">
                    {invitation.sender.avatarUrl ? (
                      <img
                        src={invitation.sender.avatarUrl}
                        alt={invitation.sender.fullName}
                      />
                    ) : (
                      getFirstLetter(
                        invitation.sender.fullName
                      )
                    )}
                  </div>

                  <div className="invitation-main-content">
                    <div className="invitation-card-heading">
                      <div>
                        <span className="invitation-kind">
                          {isJoinRequest
                            ? ui("YÊU CẦU THAM GIA")
                            : ui("LỜI MỜI CHUYẾN ĐI")}
                        </span>

                        <h2>
                          {isJoinRequest
                            ? ui("{name} muốn tham gia chuyến đi của bạn", { name: invitation.sender.fullName })
                            : ui("{name} đã mời bạn tham gia", { name: invitation.sender.fullName })}
                        </h2>
                      </div>

                      <span
                        className={`invitation-status ${invitation.status}`}
                      >
                        {<TranslatedText ui text={expired(invitation)?"Đã hết hạn":statusLabels[invitation.status]} />}
                      </span>
                    </div>

                    {invitation.trip ? (
                      <Link
                        className="invitation-trip-information"
                        to={`/trips/${invitation.trip._id}`}
                      >
                        {invitation.trip.coverImageUrl ? (
                          <TranslatedImage
                            src={
                              invitation.trip.coverImageUrl
                            }
                            alt={invitation.trip.title}
                          />
                        ) : (
                          <div><CommunityIcon name="map"/></div>
                        )}

                        <span>
                          <strong>
                            {<TranslatedText text={invitation.trip.title} />}
                          </strong>
                          <small>
                            <CommunityIcon name="pin"/> {<TranslatedText text={invitation.trip.destination} />}
                          </small>
                          <small>
                            📅 {formatDate(
                              invitation.trip.startDate
                            )}{" "}
                            - {formatDate(
                              invitation.trip.endDate
                            )}
                          </small>
                        </span>
                      </Link>
                    ) : (
                      <p className="invitation-trip-missing">{ui("Chuyến đi không còn tồn tại.")}                      </p>
                    )}

                    {invitation.message && (
                      <p className="invitation-message">
                        “{<TranslatedText text={invitation.message} preserve={[invitation.sender.fullName]} />}”
                      </p>
                    )}

                    <time>
                      {new Date(
                        invitation.createdAt
                      ).toLocaleString("vi-VN")}
                    </time>

                    {invitation.status ===
                      "pending" && !expired(invitation) &&
                      invitation.trip && (
                      <div className="invitation-actions">
                        <button
                          className="reject-invitation-button"
                          type="button"
                          disabled={
                            processingId ===
                            invitation._id
                          }
                          onClick={() =>
                            handleRespond(
                              invitation,
                              "reject"
                            )
                          }
                        >{ui("Từ chối")}                        </button>

                        <button
                          className="accept-invitation-button"
                          type="button"
                          disabled={
                            !invitation.trip || tripRegistration(invitation.trip).closed ||
                            processingId ===
                            invitation._id
                          }
                          onClick={() =>
                            handleRespond(
                              invitation,
                              "accept"
                            )
                          }
                        >
                          {processingId ===
                          invitation._id
                            ? ui("Đang xử lý...")
                            : invitation.trip && tripRegistration(invitation.trip).closed ? ui("Đã hết hạn") : isJoinRequest
                              ? ui("Chấp nhận thành viên")
                              : ui("Đồng ý tham gia")}
                        </button>
                      </div>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>
      </TripInvitationsCommunityShell>
    </div>
  );
}

export default TripInvitationsPage;