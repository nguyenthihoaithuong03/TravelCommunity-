import AvatarMenu from "../components/AvatarMenu";
import { VIETNAM_PROVINCES } from "../data/vietnamProvinces";
import TranslatedText from "../components/TranslatedText";
import { useLanguage as useSiteLanguage } from "../contexts/LanguageContext";
import type { ReactNode } from "react";
import CommunityLayout from "../components/layout/CommunityLayout";
import CommunitySidebar from "../components/layout/CommunitySidebar";
import {
  type ChangeEvent,
  type FormEvent,
  useEffect,
  useState,
} from "react";
import { Link, useNavigate } from "react-router-dom";

import axiosClient from "../api/axiosClient";
import "../styles/profile.css";

type Gender = "male" | "female" | "other" | "";
type TravelStyle = "relaxation" | "exploration" | "adventure" | "";
type BudgetLevel = "low" | "medium" | "high" | "";

interface UserData {
  _id: string;
  fullName: string;
  email: string;
  avatarUrl?: string;
  dateOfBirth?: string | null;
  gender?: Gender | null;
  hometown?: string;
  bio?: string;
  travelInterests?: string[];
  desiredDestinations?: string[];
  travelStyle?: TravelStyle | null;
  budgetLevel?: BudgetLevel | null;
}

interface UserResponse {
  success: boolean;
  message?: string;
  user: UserData;
}

interface AvatarResponse extends UserResponse {
  avatarUrl: string;
}

interface ProfileForm {
  fullName: string;
  dateOfBirth: string;
  gender: Gender;
  hometown: string;
  bio: string;
  travelInterests: string[];
  desiredDestinations: string;
  travelStyle: TravelStyle;
  budgetLevel: BudgetLevel;
  avatarUrl: string;
}

const emptyForm: ProfileForm = {
  fullName: "",
  dateOfBirth: "",
  gender: "",
  hometown: "",
  bio: "",
  travelInterests: [],
  desiredDestinations: "",
  travelStyle: "",
  budgetLevel: "",
  avatarUrl: "",
};

const INTEREST_OPTIONS = [
  "Biển",
  "Núi",
  "Ẩm thực",
  "Chụp ảnh",
  "Phượt",
  "Cắm trại",
  "Văn hóa",
  "Nghỉ dưỡng",
] as const;

function getErrorMessage(error: unknown, fallback: string) {
  if (
    typeof error === "object" &&
    error !== null &&
    "response" in error
  ) {
    const response = (error as {
      response?: { data?: { message?: string }; status?: number };
    }).response;

    return response?.data?.message || fallback;
  }

  return fallback;
}

function toDateInputValue(value?: string | null) {
  if (!value) return "";

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";

  return date.toISOString().slice(0, 10);
}

// Presentation only: reuse the signed-in account snapshot without new requests.
function ProfileCommunityShell({ children }: { children: ReactNode }) {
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

function ProfilePage() {
  const { ui } = useSiteLanguage();
  const navigate = useNavigate();
  const [form, setForm] = useState<ProfileForm>(emptyForm);
  const [email, setEmail] = useState("");
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [message, setMessage] = useState("");
  const [isError, setIsError] = useState(false);

  const updateStoredUser = (user: UserData) => {
    const storedUser = localStorage.getItem("user");
    let previousUser: Record<string, unknown> = {};

    try {
      previousUser = storedUser ? JSON.parse(storedUser) : {};
    } catch {
      previousUser = {};
    }

    localStorage.setItem(
      "user",
      JSON.stringify({
        ...previousUser,
        _id: user._id,
        fullName: user.fullName,
        email: user.email,
        avatarUrl: user.avatarUrl || "",
      })
    );
  };

  const putUserInForm = (user: UserData) => {
    setEmail(user.email || "");
    setForm({
      fullName: user.fullName || "",
      dateOfBirth: toDateInputValue(user.dateOfBirth),
      gender: user.gender || "",
      hometown: user.hometown || "",
      bio: user.bio || "",
      travelInterests: user.travelInterests || [],
      desiredDestinations: (user.desiredDestinations || []).join("; "),
      travelStyle: user.travelStyle || "",
      budgetLevel: user.budgetLevel || "",
      avatarUrl: user.avatarUrl || "",
    });
  };

  useEffect(() => {
    const loadProfile = async () => {
      try {
        const response =
          await axiosClient.get<UserResponse>("/users/me");

        putUserInForm(response.data.user);
      } catch (error: unknown) {
        const status = (error as { response?: { status?: number } })
          ?.response?.status;

        if (status === 401) {
          localStorage.removeItem("token");
          localStorage.removeItem("user");
          navigate("/login", { replace: true });
          return;
        }

        setIsError(true);
        setMessage(
          getErrorMessage(error, "Không thể tải hồ sơ cá nhân")
        );
      } finally {
        setIsLoading(false);
      }
    };

    loadProfile();
  }, [navigate]);

  const handleChange = (
    event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>
  ) => {
    const { name, value } = event.target;
    setForm((current) => ({ ...current, [name]: value }));
    setMessage("");
  };

  const handleAvatarChange = async (
    event: ChangeEvent<HTMLInputElement>
  ) => {
    const file = event.target.files?.[0];
    event.target.value = "";

    if (!file) return;

    if (!file.type.startsWith("image/")) {
      setIsError(true);
      setMessage("Vui lòng chọn một tệp hình ảnh");
      return;
    }

    if (file.size > 5 * 1024 * 1024) {
      setIsError(true);
      setMessage("Ảnh đại diện không được vượt quá 5 MB");
      return;
    }

    try {
      setIsUploading(true);
      setIsError(false);
      setMessage("");

      const data = new FormData();
      data.append("avatar", file);

      const response = await axiosClient.post<AvatarResponse>(
        "/users/avatar",
        data
      );

      setForm((current) => ({
        ...current,
        avatarUrl: response.data.avatarUrl,
      }));
      updateStoredUser(response.data.user);
      setMessage(response.data.message || "Cập nhật ảnh đại diện thành công");
    } catch (error: unknown) {
      setIsError(true);
      setMessage(getErrorMessage(error, "Không thể tải ảnh đại diện"));
    } finally {
      setIsUploading(false);
    }
  };

  const handleToggleInterest = (interest: string) => {
    setForm((current) => ({
      ...current,
      travelInterests: current.travelInterests.includes(interest)
        ? current.travelInterests.filter((item) => item !== interest)
        : [...current.travelInterests, interest],
    }));
    setMessage("");
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    if (form.fullName.trim().length < 2) {
      setIsError(true);
      setMessage("Họ và tên phải có ít nhất 2 ký tự");
      return;
    }

    if (form.bio.trim().length > 500) {
      setIsError(true);
      setMessage("Giới thiệu không được vượt quá 500 ký tự");
      return;
    }

    try {
      setIsSaving(true);
      setIsError(false);
      setMessage("");

      const response = await axiosClient.put<UserResponse>(
        "/users/me",
        {
          fullName: form.fullName.trim(),
          dateOfBirth: form.dateOfBirth,
          gender: form.gender,
          hometown: form.hometown.trim(),
          bio: form.bio.trim(),
          travelInterests: form.travelInterests,
          desiredDestinations: form.desiredDestinations.split(";").map(value => value.trim()).filter(Boolean),
          travelStyle: form.travelStyle,
          budgetLevel: form.budgetLevel,
          avatarUrl: form.avatarUrl,
        }
      );

      putUserInForm(response.data.user);
      updateStoredUser(response.data.user);
      setMessage(response.data.message || "Cập nhật hồ sơ thành công");

      window.setTimeout(() => {
        navigate(`/users/${response.data.user._id}`);
      }, 1200);
    } catch (error: unknown) {
      setIsError(true);
      setMessage(getErrorMessage(error, "Không thể cập nhật hồ sơ"));
    } finally {
      setIsSaving(false);
    }
  };

  if (isLoading) {
    return <div className="edit-profile-status">{ui("Đang tải hồ sơ...")}</div>;
  }

  return (
    <div className="edit-profile-page">
      <ProfileCommunityShell>
      <section className="edit-profile-container">
        <section className="edit-profile-card">
          <div className="edit-profile-title-block">
            <AvatarMenu src={form.avatarUrl} name={form.fullName} disabled={isUploading} onFileChange={handleAvatarChange}/>
            <h1 className="edit-profile-title">{form.fullName}</h1>
          </div>


          {message && (
            <div className={`edit-profile-message ${isError ? "error" : "success"}`}>
              {<TranslatedText ui text={message} />}
            </div>
          )}

          <form onSubmit={handleSubmit} className="edit-profile-form">
            <div className="edit-profile-section-heading">
              <div>
                <h2 className="edit-profile-section-title">{ui("Thông tin cá nhân")}</h2>
              </div>
            </div>
            <div className="edit-profile-fields-grid">
              <label className="edit-profile-field">
                <span>{ui("Họ và tên *")}</span>
                <input
                  className="edit-profile-input"
                  name="fullName"
                  value={form.fullName}
                  maxLength={100}
                  required
                  onChange={handleChange}
                />
              </label>

              <label className="edit-profile-field">
                <span>{ui("Email")}</span>
                <input className="edit-profile-input disabled" value={email} readOnly />
              </label>

              <label className="edit-profile-field">
                <span>{ui("Ngày sinh")}</span>
                <input
                  className="edit-profile-input"
                  type="date"
                  name="dateOfBirth"
                  value={form.dateOfBirth}
                  max={new Date().toISOString().slice(0, 10)}
                  onChange={handleChange}
                />
              </label>

              <label className="edit-profile-field">
                <span>{ui("Giới tính")}</span>
                <select className="edit-profile-input" name="gender" value={form.gender} onChange={handleChange}>
                  <option value="">{ui("Chưa chọn")}</option>
                  <option value="female">{ui("Nữ")}</option>
                  <option value="male">{ui("Nam")}</option>
                  <option value="other">{ui("Khác")}</option>
                </select>
              </label>

              <label className="edit-profile-field">
                <span>{ui("Quê quán")}</span>
                <select
                  className="edit-profile-input"
                  name="hometown"
                  value={form.hometown}
                  onChange={handleChange}
                >
                  <option value="">{ui("Chọn tỉnh/thành phố")}</option>
                  {form.hometown && !VIETNAM_PROVINCES.includes(form.hometown) && (
                    <option value={form.hometown} translate="no">{form.hometown}</option>
                  )}
                  {VIETNAM_PROVINCES.map(province => (
                    <option key={province} value={province} translate="no">{province}</option>
                  ))}
                </select>
              </label>

              <label className="edit-profile-field">
                <span>{ui("Phong cách du lịch")}</span>
                <select className="edit-profile-input" name="travelStyle" value={form.travelStyle} onChange={handleChange}>
                  <option value="">{ui("Chưa chọn")}</option>
                  <option value="relaxation">{ui("Nghỉ dưỡng")}</option>
                  <option value="exploration">{ui("Khám phá")}</option>
                  <option value="adventure">{ui("Phiêu lưu")}</option>
                </select>
              </label>

              <label className="edit-profile-field">
                <span>{ui("Mức ngân sách")}</span>
                <select className="edit-profile-input" name="budgetLevel" value={form.budgetLevel} onChange={handleChange}>
                  <option value="">{ui("Chưa chọn")}</option>
                  <option value="low">{ui("Tiết kiệm")}</option>
                  <option value="medium">{ui("Trung bình")}</option>
                  <option value="high">{ui("Thoải mái")}</option>
                </select>
              </label>

            </div>


            <div className="edit-profile-section-heading">
              <div>
                <h2 className="edit-profile-section-title">{ui("Sở thích du lịch")}</h2>
              </div>
            </div>

            <div className="edit-profile-interest-list">
              {INTEREST_OPTIONS.map((interest) => {
                const isSelected = form.travelInterests.includes(interest);

                return (
                  <button
                    key={interest}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => handleToggleInterest(interest)}
                    className={`edit-profile-interest-chip ${isSelected ? "selected" : ""}`}
                  >
                    <span>{<TranslatedText ui text={interest} />}</span>
                    {isSelected && <svg className="edit-profile-check-mark" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="m5 12 4 4L19 6"/></svg>}
                  </button>
                );
              })}
            </div>


            <label className="edit-profile-field">
              <span>{ui("\u0110i\u1ec3m \u0111\u1ebfn mong mu\u1ed1n (t\u00f9y ch\u1ecdn)")}</span>
              <input className="edit-profile-input" name="desiredDestinations" value={form.desiredDestinations} onChange={handleChange} maxLength={2009} />
              <small>{ui("Tối đa 10 điểm, cách nhau bằng dấu ;. Có thể để trống hoặc xóa bất cứ lúc nào.")}</small>
            </label>


            <div className="edit-profile-section-heading">
              <div>
                <h2 className="edit-profile-section-title">{ui("Giới thiệu về bạn")}</h2>
              </div>
            </div>

            <label className="edit-profile-field">
              <textarea
                className="edit-profile-textarea"
                name="bio"
                value={form.bio}
                maxLength={500}
                rows={4}
                aria-label={ui("Giới thiệu về bạn")}
                placeholder={ui("Chia sẻ đôi chút về bạn...")}
                onChange={handleChange}
              />
              <small className="edit-profile-hint">{form.bio.length}{ui("/500 ký tự")}</small>
            </label>

            <div className="edit-profile-actions">
              <Link to="/home" className="edit-profile-cancel-button">{ui("Hủy")}</Link>
              <button
                type="submit"
                disabled={isSaving || isUploading}
                className="edit-profile-save-button"
              >
                {isSaving ? ui("Đang lưu...") : ui("Lưu thay đổi")}
              </button>
            </div>
          </form>
        </section>
      </section>
      </ProfileCommunityShell>
    </div>
  );
}

export default ProfilePage;
