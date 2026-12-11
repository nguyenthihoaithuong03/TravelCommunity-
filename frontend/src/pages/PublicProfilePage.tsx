import AvatarMenu from '../components/AvatarMenu';
import CompanionTripSummary from "../components/CompanionTripSummary";
import CommunityIcon from "../components/layout/CommunityIcon";
import CommentSection from '../components/CommentSection';
import PostPhotoGallery from '../components/PostPhotoGallery';
import { subscribeRealtimeRefresh } from "../hooks/subscribeRealtimeRefresh";
import SavedPlaces from "../components/SavedPlaces";
import PostShareMenu from "../components/PostShareMenu";
import TranslatedText from "../components/TranslatedText";
import { useLanguage as useSiteLanguage } from "../contexts/LanguageContext";
import type { ReactNode } from "react";
import CommunityLayout from "../components/layout/CommunityLayout";
import CommunitySidebar from "../components/layout/CommunitySidebar";
import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";

import axiosClient from "../api/axiosClient";
import CreatePostModal, {
  type PostData,
} from "../components/CreatePostModal";
import EditPostModal from "../components/EditPostModal";
import PostDetailModal from "../components/PostDetailModal";
import FriendshipActions from "../components/FriendshipActions";
import "../styles/home.css";
import "../styles/publicProfile.css";
import "../styles/friendship.css";

interface PublicUserData {
  _id: string;
  fullName: string;
  avatarUrl?: string;
  bio?: string;
  hometown?: string;
  travelInterests?: string[];
  travelStyle?: string;
  friendsCount: number;
  followersCount: number;
  followingCount: number;
  isFollowing: boolean;
  createdAt: string;
}

interface UserProfileResponse {
  success: boolean;
  user: PublicUserData;
}

type ProfilePostData = PostData & {
  commentsCount?: number;
  sharesCount?: number;
};

interface UserPostsResponse {
  success: boolean;
  posts: ProfilePostData[];
}

interface ConnectionUser {
  _id: string;
  fullName: string;
  avatarUrl?: string;
  bio?: string;
  hometown?: string;
}

interface ConnectionsResponse {
  friends: ConnectionUser[];
  success: boolean;
  followers: ConnectionUser[];
  following: ConnectionUser[];
}

interface StoredUserData {
  _id?: string;
  fullName?: string;
  avatarUrl?: string;
}

interface LikePostResponse {
  success: boolean;
  likes: string[];
}



// Presentation only: reuse the signed-in account snapshot without new requests.
function PublicProfileCommunityShell({ children }: { children: ReactNode }) {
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

function PublicProfilePage() {
  const { ui, language } = useSiteLanguage();
  const { userId } = useParams<{ userId: string }>();
  const [activeTab, setActiveTab] = useState<"posts" | "about" | "interests" | "saved">("posts");
  useEffect(() => { setActiveTab("posts"); }, [userId]);
  const navigate = useNavigate();

  const [profile, setProfile] =
    useState<PublicUserData | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [message, setMessage] = useState("");
  const [posts, setPosts] =
    useState<ProfilePostData[]>([]);
  const [isLoadingPosts, setIsLoadingPosts] =
    useState(true);
  const [postsMessage, setPostsMessage] =
    useState("");
  const [connectionType, setConnectionType] =
    useState<"friends" | "followers" | "following" | null>(null);
  const [connections, setConnections] =
    useState<ConnectionUser[]>([]);
  const [isLoadingConnections, setIsLoadingConnections] =
    useState(false);
  const [connectionsMessage, setConnectionsMessage] =
    useState("");
  const [likingPostId, setLikingPostId] =
    useState<string | null>(null);
  const [selectedPost, setSelectedPost] =
    useState<ProfilePostData | null>(null);
  const [isCreatePostOpen, setIsCreatePostOpen] =
    useState(false);

  const storedUser = localStorage.getItem("user");
  const currentUser: StoredUserData | null = storedUser
    ? JSON.parse(storedUser)
    : null;

  const [avatarUploading,setAvatarUploading]=useState(false);
  const [avatarMessage,setAvatarMessage]=useState('');
  const changeAvatar: import('react').ChangeEventHandler<HTMLInputElement> = async event => {
    const file=event.target.files?.[0]; event.target.value=''; if(!file)return;
    if(!file.type.startsWith('image/')){setAvatarMessage(ui('Vui lòng chọn một tệp hình ảnh'));return;}
    if(file.size>5*1024*1024){setAvatarMessage(ui('Ảnh đại diện không được vượt quá 5 MB'));return;}
    setAvatarUploading(true);setAvatarMessage('');
    try {
      const data=new FormData();data.append('avatar',file);
      const response=await axiosClient.post<{avatarUrl:string;user:StoredUserData}>('/users/avatar',data);
      setProfile(previous=>previous?{...previous,avatarUrl:response.data.avatarUrl}:previous);
      localStorage.setItem('user',JSON.stringify({...currentUser,...response.data.user,avatarUrl:response.data.avatarUrl}));
    } catch {setAvatarMessage(ui('Không thể tải ảnh đại diện'));}
    finally {setAvatarUploading(false);}
  };
  const isOwnProfile = currentUser?._id === userId;
  const [isProfileMenuOpen, setIsProfileMenuOpen] = useState(false);
  const profileMenuRef = useRef<HTMLDivElement>(null);
  const profileMenuButtonRef = useRef<HTMLButtonElement>(null);
  useEffect(() => { setIsProfileMenuOpen(false); }, [userId]);
  useEffect(() => {
    if (!isProfileMenuOpen || !isOwnProfile) return;
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && !profileMenuRef.current?.contains(event.target)) setIsProfileMenuOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setIsProfileMenuOpen(false);
        profileMenuButtonRef.current?.focus();
      }
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [isProfileMenuOpen, isOwnProfile]);


  const currentSelectedPost = selectedPost
    ? posts.find(
        (post) => post._id === selectedPost._id
      ) || selectedPost
    : null;

  useEffect(() => {
    let active = true;
    let version = 0;
    const getProfile = async () => {
      const request = ++version;
      if (!userId) {
        setMessage("Mã người dùng không hợp lệ");
        setIsLoading(false);
        return;
      }

      try {
        const response =
          await axiosClient.get<UserProfileResponse>(
            `/users/${userId}`
          );

        if (active && request === version) {
          setProfile(response.data.user);
          setMessage("");
        }
      } catch (error: any) {
        console.error("Unable to load user profile:", error);
        if (!active || request !== version) return;
        setMessage(
          error.response?.data?.message ||
            "Không thể lấy hồ sơ người dùng"
        );

        if (error.response?.status === 401) {
          localStorage.removeItem("token");
          localStorage.removeItem("user");
          navigate("/login");
        }
      } finally {
        if (active && request === version) setIsLoading(false);
      }
    };

    void getProfile();
    const stop = subscribeRealtimeRefresh(["friendship-updated"], getProfile);
    return () => { active = false; stop(); };
  }, [navigate, userId]);

  useEffect(() => {
    let active = true;
    let version = 0;
    const getUserPosts = async () => {
      const request = ++version;
      if (!userId) {
        setIsLoadingPosts(false);
        return;
      }

      try {
        const response =
          await axiosClient.get<UserPostsResponse>(
            `/posts/user/${userId}`
          );

        if (!active || request !== version) return;
        setPosts(
          [...response.data.posts].sort(
            (firstPost, secondPost) =>
              new Date(secondPost.createdAt).getTime() -
              new Date(firstPost.createdAt).getTime()
          )
        );
      } catch (error: any) {
        if (!active || request !== version) return;
        setPostsMessage(
          error.response?.data?.message ||
            "Không thể lấy bài viết"
        );
      } finally {
        if (active && request === version) setIsLoadingPosts(false);
      }
    };

    void getUserPosts();
    const stop = subscribeRealtimeRefresh(["post-updated", "friendship-updated"], getUserPosts);
    return () => { active = false; stop(); };
  }, [userId]);

  const handleOpenConnections = (type: "friends" | "followers" | "following") => {
    setConnectionType(type);
  };
  useEffect(() => {
    if (!userId || !connectionType) return;
    let active = true;
    let version = 0;
    setConnections([]);
    setIsLoadingConnections(true);
    const load = async () => {
      const request = ++version;
      try {
        const { data } = await axiosClient.get<ConnectionsResponse>(`/users/${userId}/connections`);
        if (!active || request !== version) return;
        setConnections(data[connectionType]);
        setConnectionsMessage("");
      } catch {
        if (active && request === version) setConnectionsMessage("Unable to load connections");
      } finally {
        if (active && request === version) setIsLoadingConnections(false);
      }
    };
    void load();
    const stop = subscribeRealtimeRefresh(["friendship-updated"], load);
    return () => { active = false; stop(); };
  }, [userId, connectionType]);

  const handleCloseConnections = () => {
    setConnectionType(null);
    setConnections([]);
    setConnectionsMessage("");
  };

  const getFirstLetter = (fullName: string) => {
    return fullName.trim().charAt(0).toUpperCase() || "U";
  };



  const hasLikedPost = (post: ProfilePostData) => {
    if (!currentUser?._id) {
      return false;
    }

    return post.likes.some(
      (likedUserId) => likedUserId === currentUser._id
    );
  };

  const handleToggleLikePost = async (postId: string) => {
    try {
      setLikingPostId(postId);

      const response =
        await axiosClient.patch<LikePostResponse>(
          `/posts/${postId}/like`
        );

      setPosts((currentPosts) =>
        currentPosts.map((post) =>
          post._id === postId
            ? { ...post, likes: response.data.likes }
            : post
        )
      );
    } catch (error: any) {
      setPostsMessage(
        error.response?.data?.message ||
          "Không thể thích bài viết"
      );
    } finally {
      setLikingPostId(null);
    }
  };

  const handleCommentsCountChange = (
    postId: string,
    count: number
  ) => {
    setPosts((currentPosts) =>
      currentPosts.map((post) =>
        post._id === postId
          ? { ...post, commentsCount: count }
          : post
      )
    );
  };

  const [editingPost,setEditingPost]=useState<PostData|null>(null);
  const handleDeleteOwnPost=async(postId:string)=>{
    const target=posts.find(p=>p._id===postId);
    if(!currentUser?._id||target?.author._id!==currentUser._id||target.postType==='companion_trip')return;
    if(!window.confirm(ui('Bạn có chắc chắn muốn xóa bài viết này?')))return;
    try{await axiosClient.delete(`/posts/${postId}`);setPosts(items=>items.filter(p=>p._id!==postId));setSelectedPost(p=>p?._id===postId?null:p);}
    catch{window.alert(ui('Không thể xóa bài viết. Vui lòng thử lại.'));}
  };
  const [shareTarget, setShareTarget] = useState<ProfilePostData | null>(null);
  const handleSharePost = (post: ProfilePostData) => setShareTarget(post);


  if (isLoading) {
    return (
      <div className="public-profile-status">{ui("Đang tải hồ sơ...")}      </div>
    );
  }

  if (!profile) {
    return (
      <div className="public-profile-status">
        <p>{<TranslatedText ui text={message || "Không tìm thấy người dùng"} />}</p>
        <Link to="/home">{ui("Quay lại trang chủ")}</Link>
      </div>
    );
  }

  return (
    <div className="public-profile-page">
      <PublicProfileCommunityShell>
      <section className="public-profile-container">
        <section className="public-profile-cover">
          <img className="profile-cover-image" src="/stickers/travel-mountain.svg" alt="" />
        </section>

        <section className="public-profile-summary">
          {isOwnProfile ? <AvatarMenu className="public-profile-avatar-control" src={profile.avatarUrl} name={profile.fullName} disabled={avatarUploading} onFileChange={changeAvatar}/> : (
          <div className="public-profile-avatar">
            {profile.avatarUrl ? (
              <img
                src={profile.avatarUrl}
                alt={ui("Ảnh đại diện của {name}", { name: profile.fullName })}
              />
            ) : (
              getFirstLetter(profile.fullName)
            )}
          </div>
          )}
          {avatarMessage&&<p role="alert" className="profile-avatar-message">{avatarMessage}</p>}
          <div className="profile-identity">
            <h1>{profile.fullName}</h1>

            <div className="public-profile-counts">
              <button type="button" onClick={() => handleOpenConnections("friends")}><strong>{profile.friendsCount}</strong><span>{ui("B\u1ea1n b\u00e8")}</span></button>
              <button type="button" onClick={() => handleOpenConnections("following")}><strong>{profile.followingCount}</strong><span>{ui("\u0110ang theo d\u00f5i")}</span></button>
              <button type="button" onClick={() => handleOpenConnections("followers")}><strong>{profile.followersCount}</strong><span>{ui("Ng\u01b0\u1eddi theo d\u00f5i")}</span></button>
            </div>
          </div>

          {isOwnProfile && (
            <div className="profile-owner-menu" ref={profileMenuRef}>
              <button type="button" className="profile-owner-menu-trigger" ref={profileMenuButtonRef}
                aria-label={ui("Ch\u1ec9nh s\u1eeda h\u1ed3 s\u01a1")} aria-expanded={isProfileMenuOpen}
                aria-controls={isProfileMenuOpen ? "profile-owner-options" : undefined}
                onClick={() => setIsProfileMenuOpen(open => !open)}>
                <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                  <circle cx="5" cy="12" r="2" /><circle cx="12" cy="12" r="2" /><circle cx="19" cy="12" r="2" />
                </svg>
              </button>
              {isProfileMenuOpen && (
                <div className="profile-owner-dropdown" id="profile-owner-options">
                  <button type="button" onClick={() => { setIsProfileMenuOpen(false); navigate("/profile"); }}>
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="m16 3 5 5L9 20l-6 1 1-6L16 3Z" /><path d="m14 5 5 5" />
                    </svg>
                    <span>{ui("Ch\u1ec9nh s\u1eeda h\u1ed3 s\u01a1")}</span>
                  </button>
                </div>
              )}
            </div>
          )}

          {!isOwnProfile && (
            <div className="public-profile-social-actions">
              {userId && (
                <FriendshipActions
                  key={userId}
                  userId={userId}
                  onMessage={(text, kind) => { if (kind === "error") console.error("Friendship action failed:", text); }}
                />
              )}
            </div>
          )}
        </section>

        <nav
          className="public-profile-tabs"
          aria-label={ui("Các phần của trang cá nhân")}
        >
          <a className={activeTab === "posts" ? "active" : undefined} aria-current={activeTab === "posts" ? "page" : undefined} href="#profile-posts" onClick={(event) => { event.preventDefault(); setActiveTab("posts"); }}>{ui("Bài viết")}          </a>
          <a className={activeTab === "about" ? "active" : undefined} aria-current={activeTab === "about" ? "page" : undefined} href="#profile-about" onClick={(event) => { event.preventDefault(); setActiveTab("about"); }}>{ui("Giới thiệu")}</a>
          <a className={activeTab === "interests" ? "active" : undefined} aria-current={activeTab === "interests" ? "page" : undefined} href="#profile-interests" onClick={(event) => { event.preventDefault(); setActiveTab("interests"); }}>{ui("Sở thích")}</a>
        {isOwnProfile && <a className={activeTab === "saved" ? "active" : undefined} aria-current={activeTab === "saved" ? "page" : undefined} href="#profile-saved-places" onClick={(event) => { event.preventDefault(); setActiveTab("saved"); }}>{language === "vi" ? "\u0110\u1ecba \u0111i\u1ec3m \u0111\u00e3 l\u01b0u" : "Saved places"}</a>}
        </nav>

        {isOwnProfile && activeTab === "saved" && <SavedPlaces key={currentUser?._id} />}
        <div className="public-profile-body">
        {(activeTab === "about" || activeTab === "interests") && <section className="public-profile-grid">
          {activeTab === "about" && <article
            className="public-profile-card"
            id="profile-about"
          >
            <h2>{ui("Giới thiệu")}</h2>

            <p>
              {<TranslatedText ui text={profile.bio ||
                "Người dùng chưa thêm phần giới thiệu."} />}
            </p>

            {profile.hometown && (
              <p>{ui("🏠 Đến từ")} {<TranslatedText text={profile.hometown} />}</p>
            )}

            {profile.travelStyle && (
              <p>{ui("🎒 Phong cách:")} {ui(({ relaxation: "Nghỉ dưỡng", exploration: "Khám phá", adventure: "Phiêu lưu" } as Record<string, string>)[profile.travelStyle] || profile.travelStyle)}</p>
            )}

            <p>{ui("📅 Tham gia từ")}{" "}
              {new Date(profile.createdAt).toLocaleDateString(
                "vi-VN"
              )}
            </p>
          </article>}

          {activeTab === "interests" && <article
            className="public-profile-card"
            id="profile-interests"
          >
            <h2>{ui("Sở thích du lịch")}</h2>

            {profile.travelInterests?.length ? (
              <div className="travel-interest-list">
                {profile.travelInterests.map((interest) => (
                  <span key={interest}>{<TranslatedText ui text={interest} />}</span>
                ))}
              </div>
            ) : (
              <p>{ui("Chưa cập nhật sở thích du lịch.")}</p>
            )}
          </article>}
        </section>}

        {activeTab === "posts" && <section
          className="public-profile-posts"
          id="profile-posts"
        >
          {isOwnProfile && (
            <article className="profile-composer">
              <div className="profile-composer-top">
                <div className="profile-post-avatar">
                  {profile.avatarUrl ? (
                    <img
                      src={profile.avatarUrl}
                      alt={profile.fullName}
                    />
                  ) : (
                    getFirstLetter(profile.fullName)
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => setIsCreatePostOpen(true)}
                >{ui("Bạn đang nghĩ gì?")}                </button>
              </div>

              <div className="profile-composer-actions">
                <button
                  type="button"
                  onClick={() => setIsCreatePostOpen(true)}
                ><CommunityIcon name="image"/>{ui("Ảnh/video")}                </button>
                <button
                  type="button"
                  onClick={() => setIsCreatePostOpen(true)}
                ><CommunityIcon name="pin"/>{ui("Địa điểm")}                </button>
                <button
                  type="button"
                  onClick={() => navigate("/trips")}
                ><CommunityIcon name="map"/>{ui("Chuyến đi")}                </button>
              </div>
            </article>
          )}

          {isLoadingPosts ? (
            <div className="profile-post-status">{ui("Đang tải bài viết...")}            </div>
          ) : postsMessage ? (
            <div className="profile-post-status error">
              {<TranslatedText ui text={postsMessage} />}
            </div>
          ) : posts.length === 0 ? (
            <div className="profile-post-status">{ui("Người dùng chưa có bài viết nào.")}            </div>
          ) : (
            <div className="public-profile-post-list">
              {posts.map((post) => (
                <article
                  className={`public-profile-post-card${post.postType === "companion_trip" ? " companion-post" : ""}`}
                  key={post._id}
                >
                  <div className="profile-post-header">
                    <div className="profile-post-avatar">
                      {profile.avatarUrl ? (
                        <img
                          src={profile.avatarUrl}
                          alt={profile.fullName}
                        />
                      ) : (
                        getFirstLetter(profile.fullName)
                      )}
                    </div>

                    <div>
                      <strong>{profile.fullName}</strong>
                      <p>
                        {new Date(
                          post.createdAt
                        ).toLocaleString(language === "vi" ? "vi-VN" : "en-US", {day:"numeric",month:"short",hour:"2-digit",minute:"2-digit"})}

                        {post.postType !== "companion_trip" && post.location && (
                          <> {" · "}<CommunityIcon name="pin"/> {<TranslatedText text={post.location} />}</>
                        )}
                      </p>

                      
                    </div>
                  </div>

                  {post.content && (
                    <p className="profile-post-content">
                      {<TranslatedText text={post.content} preserve={[post.author.fullName]} />}
                    </p>
                  )}

                  <PostPhotoGallery onEditPost={currentUser?._id === post.author._id && post.postType !== 'companion_trip' ? ()=>setEditingPost(post):undefined} onDeletePost={currentUser?._id === post.author._id && post.postType !== 'companion_trip' ? ()=>{void handleDeleteOwnPost(post._id);}:undefined} onManageTrip={currentUser?._id === post.author._id && post.postType === 'companion_trip' && post.trip ? ()=>navigate(`/trips/${post.trip?._id}`):undefined} createdAt={post.createdAt} postId={post._id} authorAvatar={post.author?.avatarUrl} content={post.content} renderComments={(photoId,onCount)=>currentUser?._id ? <CommentSection key={photoId} photoId={photoId} inputId={`photo-comment-${photoId}`} postId={post._id} currentUserId={currentUser._id} currentUserName={currentUser.fullName || ''} currentUserAvatar={currentUser.avatarUrl} onCommentsCountChange={onCount}/> : null} images={post.imageUrls ?? []} authorName={post.author?.fullName ?? ""} likes={post.likes?.length ?? 0} comments={post.commentsCount ?? 0} shares={post.sharesCount ?? 0} liked={hasLikedPost(post)} liking={likingPostId===post._id} onLike={()=>handleToggleLikePost(post._id)} onComment={()=>setSelectedPost(post)} onShare={()=>handleSharePost(post)} />

{post.postType ===
                    "companion_trip" &&
                    post.trip && (
                    <CompanionTripSummary trip={post.trip}/>
                  )}

                <div className="feed-post-actions compact-actions">
  {/* Thích */}
  <button title={hasLikedPost(post) ? (language === "vi" ? "Bỏ yêu thích" : "Remove love") : (language === "vi" ? "Yêu thích" : "Love")} aria-label={hasLikedPost(post) ? (language === "vi" ? "Bỏ yêu thích" : "Remove love") : (language === "vi" ? "Yêu thích" : "Love")}
    className={
      hasLikedPost(post)
        ? "compact-action liked"
        : "compact-action"
    }
    type="button"
   
    aria-pressed={hasLikedPost(post)}
    disabled={likingPostId === post._id}
    onClick={() =>
      handleToggleLikePost(post._id)
    }
  >
    {likingPostId === post._id ? (
      <span>...</span>
    ) : (
      <>
        <CommunityIcon name="heart" active={hasLikedPost(post)}/>

        <span>{language === "vi" ? "Yêu thích" : "Love"}</span><span>{post.likes?.length ?? 0}</span>
      </>
    )}
  </button>

  {/* Bình luận */}
  <button
    className="compact-action"
    type="button"
    title={ui("Xem bình luận")}
    onClick={() => setSelectedPost(post)}
  >
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M21 11.5a8.4 8.4 0 0 1-9 8.4 9.6 9.6 0 0 1-3.7-.9L3 21l1.7-4.4A8.3 8.3 0 0 1 3 11.5C3 6.8 7 3 12 3s9 3.8 9 8.5Z" />
    </svg>

    <span>{post.commentsCount ?? 0}</span>
  </button>

  {/* Chia sẻ */}
  <button
    className="compact-action"
    type="button"
    title={ui("Chia sẻ")}
    onClick={() => setSelectedPost(post)}
  >
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="m14 5 7 7-7 7v-4c-5 0-8.5 1.4-11 4 1-5 4-9 11-10V5Z" />
    </svg>

    <span>{post.sharesCount ?? 0}</span>
  </button>
</div>

                </article>
              ))}
            </div>
          )}
        </section>}
        </div>
      </section>
      </PublicProfileCommunityShell>

      {connectionType && (
        <div
          className="connections-overlay"
          onMouseDown={handleCloseConnections}
        >
          <section
            className="connections-modal"
            onMouseDown={(event) =>
              event.stopPropagation()
            }
          >
            <header className="connections-header">
              <h2>
                {connectionType === "friends" ? ui("B\u1ea1n b\u00e8") : connectionType === "followers"
                  ? ui("Người theo dõi")
                  : ui("Đang theo dõi")}
              </h2>
              <button
                type="button"
                aria-label={ui("Đóng")}
                onClick={handleCloseConnections}
              >{ui("×")}              </button>
            </header>

            <div className="connections-list">
              {isLoadingConnections ? (
                <p className="connections-status">{ui("Đang tải danh sách...")}                </p>
              ) : connectionsMessage ? (
                <p className="connections-status error">
                  {<TranslatedText ui text={connectionsMessage} />}
                </p>
              ) : connections.length === 0 ? (
                <p className="connections-status">{ui("Chưa có tài khoản nào.")}                </p>
              ) : (
                connections.map((connection) => (
                  <Link
                    className="connection-item"
                    to={`/users/${connection._id}`}
                    key={connection._id}
                    onClick={handleCloseConnections}
                  >
                    <div className="connection-avatar">
                      {connection.avatarUrl ? (
                        <img
                          src={connection.avatarUrl}
                          alt={connection.fullName}
                        />
                      ) : (
                        getFirstLetter(
                          connection.fullName
                        )
                      )}
                    </div>

                    <div>
                      <strong>{connection.fullName}</strong>

                      <p>
                        {<TranslatedText ui text={connection.bio ||
                          (connection.hometown
                            ? `Đến từ ${connection.hometown}`
                            : "Thành viên Travel Community")} />}
                      </p>
                    </div>
                  </Link>
                ))
              )}
            </div>
          </section>
        </div>
      )}

      {shareTarget && <PostShareMenu postId={shareTarget._id}
        onShared={(count) => setPosts(current => current.map(post => post._id === shareTarget._id ? { ...post, sharesCount: count } : post))} onClose={() => setShareTarget(null)} />}
      {currentSelectedPost && currentUser?._id && (
        <PostDetailModal
          post={currentSelectedPost}
          currentUser={{
            _id: currentUser._id,
            fullName:
              currentUser.fullName || "Người dùng",
            ...(currentUser.avatarUrl
              ? { avatarUrl: currentUser.avatarUrl }
              : {}),
          }}
          isLiked={hasLikedPost(currentSelectedPost)}
          isLiking={
            likingPostId === currentSelectedPost._id
          }
          onClose={() => setSelectedPost(null)}
          onToggleLike={handleToggleLikePost}
          onCommentsCountChange={
            handleCommentsCountChange
          }
          onSharePost={handleSharePost}
          onEditPost={post=>{setSelectedPost(null);setEditingPost(post);}}
          onDeletePost={id=>{setSelectedPost(null);void handleDeleteOwnPost(id);}}
          onManageTrip={post=>{setSelectedPost(null);navigate(`/trips/${post.trip?._id}`);}}
        />
      )}

      {editingPost&&<EditPostModal post={editingPost} onClose={()=>setEditingPost(null)} onPostUpdated={updated=>setPosts(items=>items.map(p=>p._id===updated._id?{...p,...updated}:p))}/>}
      {isCreatePostOpen && (
        <CreatePostModal
          onClose={() => setIsCreatePostOpen(false)}
          onPostCreated={(newPost) =>
            setPosts((currentPosts) => [
              {
                ...newPost,
                commentsCount: 0,
              },
              ...currentPosts,
            ])
          }
        />
      )}
    </div>
  );
}

export default PublicProfilePage;
