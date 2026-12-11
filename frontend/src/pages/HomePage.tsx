import HomeCarousel from "../components/HomeCarousel";
import HomeDiscovery, {HomeHero, RecruitingTrips} from "../components/HomeDiscovery";
import "../styles/travelHome.css";
import CommentSection from '../components/CommentSection';
import PostPhotoGallery from '../components/PostPhotoGallery';
import { subscribeRealtimeRefresh } from "../hooks/subscribeRealtimeRefresh";
import PostShareMenu from "../components/PostShareMenu";
import { useTripUpdates } from "../hooks/useTripUpdates";
import TranslatedText from "../components/TranslatedText";
import { useLanguage, type InterfaceMessage } from "../contexts/LanguageContext";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  Link,
  useNavigate,
  useLocation,
} from "react-router-dom";

import axiosClient from "../api/axiosClient";
import CreatePostModal, {
  type PostData,
} from "../components/CreatePostModal";
import EditPostModal from "../components/EditPostModal";
import PostDetailModal from "../components/PostDetailModal";
import "../styles/home.css";
import "../styles/homeStoryCards.css";
import CommunityLayout from "../components/layout/CommunityLayout";
import CommunityIcon from "../components/layout/CommunityIcon";
import socketClient from "../socketClient";

interface UserData {
  _id: string;
  fullName: string;
  email: string;
  role: string;
  avatarUrl?: string;
}

interface CurrentUserResponse {
  success: boolean;
  user: UserData;
}

type FeedPostData = PostData & {
  commentsCount?: number;
};

interface PostsResponse {
  success: boolean;
  posts: FeedPostData[];
  nextCursor: string | null;
  hasMore: boolean;
}

interface LikePostResponse {
  success: boolean;
  message: string;
  isLiked: boolean;
  likesCount: number;
  likes: string[];
}


interface UnreadNotificationResponse {
  success: boolean;
  unreadCount: number;
}
interface PendingInvitationCountResponse {
  success: boolean;
  pendingCount: number;
}

const isStory=(post:FeedPostData):boolean=>post.postType!=="companion_trip";
function HomePage() {
  const tripRevision = useTripUpdates();
  const { t, language } = useLanguage();
  const locale = language === "vi" ? "vi-VN" : "en-US";
  const navigate = useNavigate();
  const location = useLocation();

  const [user, setUser] =
    useState<UserData | null>(null);

  const [posts, setPosts] =
    useState<FeedPostData[]>([]);

  const [isLoading, setIsLoading] =
    useState(true);

  const [isLoadingPosts, setIsLoadingPosts] =
    useState(true);

  const [isCreatePostOpen, setIsCreatePostOpen] =
    useState(false);

  const [editingPost, setEditingPost] =
    useState<PostData | null>(null);

  const [deletingPostId, setDeletingPostId] =
    useState<string | null>(null);

  const [message, setMessage] = useState<InterfaceMessage>(null);

  const [likingPostId, setLikingPostId] =
    useState<string | null>(null);

  const [isSideMenuOpen, setIsSideMenuOpen] =
    useState(false);

  const [openPostMenuId, setOpenPostMenuId] =
    useState<string | null>(null);

  const [
    unreadNotificationCount,
    setUnreadNotificationCount,
  ] = useState(0);

  const [
    pendingInvitationCount,
    setPendingInvitationCount,
  ] = useState(0);

  // Bài viết đang được mở trong cửa sổ chi tiết
  const [selectedPost, setSelectedPost] =
    useState<PostData | null>(null);

  // Lấy thông tin người đang đăng nhập
  useEffect(() => {
    const getCurrentUser = async () => {
      try {
        const response =
          await axiosClient.get<CurrentUserResponse>(
            "/users/me"
          );

        setUser(response.data.user);

        localStorage.setItem(
          "user",
          JSON.stringify(response.data.user)
        );
      } catch (error: any) {
        setMessage(
          (error.response?.data?.message ? { text: error.response.data.message } : { key: "loadUserError" })
        );

        if (error.response?.status === 401) {
          localStorage.removeItem("token");
          localStorage.removeItem("user");
          const returnTo = window.location.pathname + window.location.search + window.location.hash;
          navigate(`/login?returnTo=${encodeURIComponent(returnTo)}`, { replace: true });
        }
      } finally {
        setIsLoading(false);
      }
    };

    getCurrentUser();
  }, [navigate]);

  // Lấy danh sách bài viết
  const unavailablePostIds = useRef(new Set<string>());
  const [feedCursor, setFeedCursor] = useState<string | null>(null);
  const [hasMorePosts, setHasMorePosts] = useState(true);
  const [feedError, setFeedError] = useState(false);
  const [loadingMorePosts, setLoadingMorePosts] = useState(false);
  const feedRequest = useRef<AbortController | null>(null);
  const [feedReset, setFeedReset] = useState(0);
  const loadFeed = useCallback(async (cursor: string | null) => {
    if (feedRequest.current) return;
    const controller = new AbortController();
    feedRequest.current = controller;
    setFeedError(false);
    if (cursor) setLoadingMorePosts(true); else setIsLoadingPosts(true);
    try {
      const { data } = await axiosClient.get<PostsResponse>("/posts", {
        params: cursor ? { cursor, storiesOnly: true } : { storiesOnly: true }, signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      setPosts(current => {
        const seen = new Set(current.map(post => post._id));
        return [...current, ...data.posts.filter(post => {
          if (post.postType === "companion_trip" || !post.author?._id || seen.has(post._id) || unavailablePostIds.current.has(post._id)) return false;
          seen.add(post._id); return true;
        })];
      });
      setFeedCursor(data.nextCursor);
      setHasMorePosts(data.hasMore);
    } catch {
      if (!controller.signal.aborted) setFeedError(true);
    } finally {
      if (feedRequest.current === controller) {
        feedRequest.current = null;
        setIsLoadingPosts(false); setLoadingMorePosts(false);
      }
    }
  }, []);
  useEffect(() => {
    void loadFeed(null);
    return () => { feedRequest.current?.abort(); feedRequest.current = null; };
  }, [loadFeed]);
  const requestedPostId = new URLSearchParams(location.search).get("post");
  const postsRef = useRef(posts);
  postsRef.current = posts;
  const [postLoadState, setPostLoadState] = useState<"idle" | "loading" | "unavailable" | "error">("idle");
  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();
    setSelectedPost(null);
    setPostLoadState("idle");
    if (!requestedPostId) return;
    const cached = postsRef.current.find(post => post._id === requestedPostId && post.author?._id);
    if (cached) { setSelectedPost(cached); return; }
    setPostLoadState("loading");
    axiosClient.get<{ post: PostData }>(`/posts/${encodeURIComponent(requestedPostId)}`, { signal: controller.signal })
      .then(({ data }) => {
        if (cancelled) return;
        if (!data.post?.author?._id) { setPostLoadState("unavailable"); return; }
        setSelectedPost(data.post);
        setPostLoadState("idle");
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        const status = (error as { response?: { status?: number } }).response?.status;
        setPostLoadState(status === 403 || status === 404 ? "unavailable" : "error");
      });
    return () => { cancelled = true; controller.abort(); };
  }, [requestedPostId, location.key]);

  const selectedPostRef = useRef(selectedPost);
  selectedPostRef.current = selectedPost;
  useEffect(() => {
    let active = true;
    const pending = new Map<string, boolean>();
    let running = false;
    const controller = new AbortController();
    const refresh = async () => {
      if (running) return;
      running = true;
      try {
        while (active && pending.size) {
          const [postId, insert] = pending.entries().next().value!;
          pending.delete(postId);
          try {
            const { data } = await axiosClient.get<{ post: FeedPostData }>(`/posts/${encodeURIComponent(postId)}`, { signal: controller.signal });
            if (!active) return;
            if (!data.post?.author?._id) continue;
            unavailablePostIds.current.delete(postId);
            setPosts(current => current.some(post => post._id === postId)
              ? current.map(post => post._id === postId ? data.post : post)
              : insert && data.post.postType !== "companion_trip" ? [data.post, ...current].sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b._id.localeCompare(a._id)) : current);
            setSelectedPost(current => current?._id === postId ? data.post : current);
          } catch (error: unknown) {
            if (!active) return;
            const status = (error as { response?: { status?: number } }).response?.status;
            if (status === 403 || status === 404) {
              unavailablePostIds.current.add(postId);
              setPosts(current => current.filter(post => post._id !== postId));
              if (selectedPostRef.current?._id === postId) {
                setSelectedPost(null);
                setPostLoadState("unavailable");
              }
            }
          }
        }
      } finally { running = false; }
    };
    const onPostUpdated = (event: { postId: string; eventType: string }) => {
      if (!event || typeof event.postId !== "string") return;
      const insert = event.eventType === "post-created";
      if (!insert && !postsRef.current.some(post => post._id === event.postId) && selectedPostRef.current?._id !== event.postId) return;
      pending.set(event.postId, insert || pending.get(event.postId) === true);
      void refresh();
    };
    const stopReconnect = subscribeRealtimeRefresh(["friendship-updated"], async () => {
      const boundary = postsRef.current.at(-1)?._id;
      let cursor: string | null = null;
      do {
        const response: { data: PostsResponse } = await axiosClient.get<PostsResponse>("/posts", {
          params: cursor ? { cursor, storiesOnly: true } : { storiesOnly: true }, signal: controller.signal,
        });
        if (!active) return;
        response.data.posts.forEach(post => pending.set(post._id, true));
        if (!boundary || response.data.posts.some(post => post._id === boundary)) break;
        cursor = response.data.nextCursor;
      } while (cursor && active);
      postsRef.current.forEach(post => { if (!pending.has(post._id)) pending.set(post._id, false); });
      if (selectedPostRef.current) pending.set(selectedPostRef.current._id, false);
      await refresh();
    });
    socketClient.on("post-updated", onPostUpdated);
    return () => {
      stopReconnect();
      active = false; controller.abort(); pending.clear();
      socketClient.off("post-updated", onPostUpdated);
    };
  }, []);

  // Lấy số thông báo chưa đọc và kiểm tra
  // thông báo mới sau mỗi 15 giây.
  useEffect(() => {
    const getUnreadNotificationCount = async () => {
      try {
        const response =
          await axiosClient.get<UnreadNotificationResponse>(
            "/notifications/unread-count"
          );

        setUnreadNotificationCount(
          response.data.unreadCount
        );
      } catch (error) {
        console.error(
          "Không thể đếm thông báo:",
          error
        );
      }
    };

    getUnreadNotificationCount();

    const intervalId = window.setInterval(
      getUnreadNotificationCount,
      15000
    );

    return () => {
      window.clearInterval(intervalId);
    };
  }, []);

  // Lấy số lời mời chuyến đi đang chờ và cập nhật
  // lại sau mỗi 15 giây.
  useEffect(() => {
    const getPendingInvitationCount = async () => {
      try {
        const response =
          await axiosClient.get<PendingInvitationCountResponse>(
            "/trip-invitations/pending-count"
          );

        setPendingInvitationCount(
          response.data.pendingCount
        );
      } catch (error) {
        console.error(
          "Không thể đếm lời mời chuyến đi:",
          error
        );
      }
    };

    void getPendingInvitationCount();

    const invitationIntervalId =
      window.setInterval(
        getPendingInvitationCount,
        15000
      );

    return () => {
      window.clearInterval(
        invitationIntervalId
      );
    };
  }, [tripRevision]);

  // Kết nối Socket.IO để nhận thông báo ngay lập tức.
  useEffect(() => {
    if (!user?._id) {
      return;
    }

    const handleNewNotification = () => {
      setUnreadNotificationCount(
        (currentCount) => currentCount + 1
      );
    };

    socketClient.on(
      "new-notification",
      handleNewNotification
    );

    if (!socketClient.connected) {
      socketClient.connect();
    }

    return () => {
      socketClient.off(
        "new-notification",
        handleNewNotification
      );
    };
  }, [user?._id]);



  // Thêm bài mới lên đầu danh sách
  const handlePostCreated = (
    newPost: PostData
  ) => {
    setFeedReset(n=>n+1);
    setPosts((currentPosts) => [
      { ...newPost, commentsCount: 0 },
      ...currentPosts.filter(post => post._id !== newPost._id),
    ]);
  };

  // Cập nhật bài viết vừa sửa trong danh sách hiện tại
  const handlePostUpdated = (
    updatedPost: PostData
  ) => {
    setPosts((currentPosts) =>
      currentPosts.map((post) =>
        post._id === updatedPost._id
          ? updatedPost
          : post
      )
    );

    setMessage({ key: "postUpdated" });

    window.setTimeout(() => {
      setMessage(null);
    }, 2000);
  };

  // Xóa bài viết của chính người đang đăng nhập
  const handleDeletePost = async (
    postId: string
  ) => {
    const isConfirmed = window.confirm(
      t("confirmDeletePost")
    );

    if (!isConfirmed) {
      return;
    }

    try {
      setDeletingPostId(postId);

      await axiosClient.delete(`/posts/${postId}`);

      setPosts((currentPosts) =>
        currentPosts.filter(
          (post) => post._id !== postId
        )
      );

      if (selectedPost?._id === postId) {
        setSelectedPost(null);
      }

      setMessage({ key: "postDeleted" });

      window.setTimeout(() => {
        setMessage(null);
      }, 2000);
    } catch (error: any) {
      setMessage(
        (error.response?.data?.message ? { text: error.response.data.message } : { key: "deletePostError" })
      );
    } finally {
      setDeletingPostId(null);
    }
  };

  // Thích hoặc bỏ thích bài viết
  const handleToggleLike = async (
    postId: string
  ) => {
    try {
      setLikingPostId(postId);

      const response =
        await axiosClient.patch<LikePostResponse>(
          `/posts/${postId}/like`
        );

      setSelectedPost(current => current?._id === postId ? { ...current, likes: response.data.likes } : current);
      setPosts((currentPosts) =>
        currentPosts.map((post) =>
          post._id === postId
            ? {
                ...post,
                likes: response.data.likes,
              }
            : post
        )
      );
    } catch (error: any) {
      setMessage(
        (error.response?.data?.message ? { text: error.response.data.message } : { key: "likePostError" })
      );
    } finally {
      setLikingPostId(null);
    }
  };

  const getFirstLetter = () => {
    if (!user?.fullName) {
      return "";
    }

    return user.fullName
      .trim()
      .charAt(0)
      .toUpperCase();
  };

  const renderAvatar = () => {
    if (user?.avatarUrl) {
      return (
        <img
          src={user.avatarUrl}
          alt={t("avatarOf", { name: user.fullName })}
        />
      );
    }

    return getFirstLetter();
  };




  // Kiểm tra tài khoản hiện tại đã thích bài viết chưa
  const hasUserLikedPost = (
    post: PostData
  ) => {
    if (!user) {
      return false;
    }

    return post.likes.some(
      (likedUserId) => likedUserId === user._id
    );
  };

  // Luôn lấy dữ liệu mới nhất của bài đang mở
  // để số lượt thích trong cửa sổ cập nhật ngay.
  const currentSelectedPost = selectedPost && (!requestedPostId || selectedPost._id === requestedPostId)
    ? posts.find(
        (post) =>
          post._id === selectedPost._id
      ) || selectedPost
    : null;

  // Cập nhật ngay tổng số bình luận của bài viết
  // mà không cần tải lại trang Home.
  const handleCommentsCountChange = (
    postId: string,
    count: number
  ) => {
    setSelectedPost(current => current?._id === postId ? { ...current, commentsCount: count } : current);
    setPosts((currentPosts) =>
      currentPosts.map((post) =>
        post._id === postId
          ? {
              ...post,
              commentsCount: count,
            }
          : post
      )
    );
  };
 const [shareTarget, setShareTarget] = useState<PostData | null>(null);
  const handleSharePost = (post: PostData) => setShareTarget(post);

  // Đóng chi tiết và xóa mã bài viết khỏi URL.
  const handleClosePostDetail = () => {
    setSelectedPost(null);
    setPostLoadState("idle");

    const searchParams = new URLSearchParams(location.search);
    searchParams.delete("post");
    searchParams.delete("photo");
    const search = searchParams.toString();
    navigate({
      pathname: location.pathname,
      search: search ? "?" + search : "",
      hash: location.hash,
    }, { replace: true });
  };


  if (isLoading) {
    return (
      <div className="home-page">
        <p
          style={{
            padding: "40px",
            textAlign: "center",
          }}
        >
          {t("loadingInfo")}
        </p>
      </div>
    );
  }

  return (
    <div className="home-page">
      <CommunityLayout
        currentUserId={user?._id}
        header={{
          fullName: user?.fullName,
          avatar: renderAvatar(),
          pendingInvitationCount,
          unreadNotificationCount,
          isSideMenuOpen,
          onOpenMenu: () => setIsSideMenuOpen(true),
        }}
        beforeContent={<HomeHero/>}
      >
        <HomeDiscovery/>
        <div className="home-journal-layout">
        <RecruitingTrips revision={tripRevision}/>
        <section className="main-feed">

          <header className="home-feed-heading">
            <h2><CommunityIcon name="image"/>{language === 'vi' ? 'C\u00e2u chuy\u1ec7n du l\u1ecbch' : 'Travel stories'}</h2>
          </header>

          <div className="home-story-composer">
            <span className="home-story-camera" aria-hidden="true"><svg viewBox="0 0 32 32" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M5 9h6l2-4h6l2 4h6a3 3 0 0 1 3 3v13a3 3 0 0 1-3 3H5a3 3 0 0 1-3-3V12a3 3 0 0 1 3-3Z"/><circle cx="16" cy="18" r="6"/><path d="M16 20.5l-2.8-2.6a1.7 1.7 0 0 1 2.8-1.8 1.7 1.7 0 0 1 2.8 1.8L16 20.5Z" fill="currentColor" stroke="none"/></svg></span>
            <div className="home-story-copy"><strong>{language==='vi'?'Chia sẻ hành trình của bạn':'Share your journey'}</strong><p>{language==='vi'?'Lưu giữ những khoảnh khắc đáng nhớ.':'Keep your memorable moments.'}</p></div>
            <button type="button" onClick={()=>setIsCreatePostOpen(true)}><CommunityIcon name="pencil"/>{language==='vi'?'Đăng bài':'Write a story'}</button>
          </div>
          {message && (
            <div className="home-card home-message">
              <p>{message && ("key" in message ? t(message.key) : <TranslatedText text={message.text} />)}</p>
            </div>
          )}

          {isLoadingPosts ? (
            <div className="home-card empty-feed">
              <p>{t("loadingPosts")}</p>
            </div>
          ) : posts.filter(post=>post.postType!=="companion_trip").length === 0 && !feedError ? (
            <div className="home-card empty-feed">
              <div className="empty-feed-icon">
                🌏
              </div>

              <h3>{t("noPosts")}</h3>

              <p>
                {t("firstPostIntro")}
              </p>
            </div>
          ) : (
            <HomeCarousel label={language==='vi'?'Câu chuyện du lịch':'Travel stories'} className="home-post-carousel" trackClass="post-list" count={posts.filter(post=>post.postType!=="companion_trip").length} hasMore={hasMorePosts} onMore={()=>{if(!loadingMorePosts&&!isLoadingPosts&&!feedError)void loadFeed(feedCursor);}} resetKey={feedReset}>
              {[...posts].filter(post => isStory(post) && post.author?._id && typeof post.author.fullName === "string").sort((a,b)=>Date.parse(b.createdAt)-Date.parse(a.createdAt)).map((post) => (
                <article
                  className={`home-card feed-post${post.postType === "companion_trip" ? " companion-post" : ""}`}
                  key={post._id}
                >
                  <div className="feed-post-header">
                  <Link
              className="feed-post-avatar author-avatar-link"
               to={`/users/${post.author._id}`}
                  title={t("profileOf", { name: post.author.fullName })}
            >
               {post.author.avatarUrl ? (
            <img
               src={post.author.avatarUrl}
                  alt={t("photoOf", { name: post.author.fullName })}
             />
             ) : (
                  post.author.fullName
                  .trim()
                  .charAt(0)
                 .toUpperCase()
                )}
            </Link>

                    <div className="feed-post-author">
                      <Link
                      className="author-name-link"
                        to={`/users/${post.author._id}`}
                  >
                        {post.author.fullName}
                        </Link>

                      <div className="feed-post-meta">
                        <time dateTime={post.createdAt}>{new Date(post.createdAt).toLocaleString(locale, {day:"2-digit", month:"2-digit", year:"numeric", hour:"2-digit", minute:"2-digit", hour12:false})}</time>
                      </div>


                    </div>

                    {user?._id ===
                      post.author._id && (
                      <div className="post-options">
                        <button
                          className="post-options-button"
                          type="button"
                          aria-label={t("postOptions")}
                          onClick={(event) => {
                            event.stopPropagation();

                            setOpenPostMenuId(
                              (currentId) =>
                                currentId === post._id
                                  ? null
                                  : post._id
                            );
                          }}
                        >
                          <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                            <circle cx="5" cy="12" r="2" /><circle cx="12" cy="12" r="2" /><circle cx="19" cy="12" r="2" />
                          </svg>
                        </button>

                        {openPostMenuId ===
                          post._id && (
                          <div className="post-options-menu">
                            {post.postType ===
                              "companion_trip" &&
                            post.trip ? (
                              <button
                                type="button"
                                onClick={() => {
                                  setOpenPostMenuId(null);
                                  navigate(
                                    `/trips/${post.trip?._id}`
                                  );
                                }}
                              >
                                <CommunityIcon name="map"/>
                                {t("manageTrip")}
                              </button>
                            ) : (
                              <>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setOpenPostMenuId(null);
                                    setEditingPost(post);
                                  }}
                                >
                                  <CommunityIcon name="pencil"/>
                                  {t("editPost")}
                                </button>

                                <button
                                  className="delete-option"
                                  type="button"
                                  disabled={
                                    deletingPostId ===
                                    post._id
                                  }
                                  onClick={() => {
                                    setOpenPostMenuId(null);
                                    handleDeletePost(
                                      post._id
                                    );
                                  }}
                                >
                                  <CommunityIcon name="trash"/>

                                  {deletingPostId ===
                                  post._id
                                    ? t("deleting")
                                    : t("deletePost")}
                                </button>
                              </>
                            )}
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  <button type="button" className="feed-post-content journal-story-text" onClick={()=>setSelectedPost(post)} aria-label={language === 'vi' ? 'Xem câu chuyện' : 'Read story'}>
                    <TranslatedText text={post.content} preserve={[post.author.fullName]} />
                  </button>

                  <div className="story-card-media">
                  {!post.imageUrls?.length&&<button type="button" className="home-story-no-image" aria-label={language==='vi'?'Xem câu chuyện':'Read story'} onClick={()=>setSelectedPost(post)}><CommunityIcon name="image"/></button>}
                  <PostPhotoGallery onEditPost={user?._id === post.author._id && post.postType !== 'companion_trip' ? ()=>setEditingPost(post):undefined} onDeletePost={user?._id === post.author._id && post.postType !== 'companion_trip' ? ()=>{void handleDeletePost(post._id);}:undefined} onManageTrip={user?._id === post.author._id && post.postType === 'companion_trip' && post.trip ? ()=>navigate(`/trips/${post.trip?._id}`):undefined} createdAt={post.createdAt} postId={post._id} authorAvatar={post.author?.avatarUrl} content={post.content} renderComments={(photoId,onCount)=>user ? <CommentSection key={photoId} photoId={photoId} inputId={`photo-comment-${photoId}`} postId={post._id} currentUserId={user._id} currentUserName={user.fullName || ''} currentUserAvatar={user.avatarUrl} onCommentsCountChange={onCount}/> : null} images={post.imageUrls ?? []} authorName={post.author?.fullName ?? ""} likes={post.likes?.length ?? 0} comments={post.commentsCount ?? 0} shares={post.sharesCount ?? 0} liked={hasUserLikedPost(post)} liking={likingPostId===post._id} onLike={()=>handleToggleLike(post._id)} onComment={()=>setSelectedPost(post)} onShare={()=>handleSharePost(post)} />
                    {post.location && <span className="story-card-location"><CommunityIcon name="pin"/><span><TranslatedText text={post.location}/></span></span>}
                    <button type="button" className={`story-card-heart${hasUserLikedPost(post)?' is-liked':''}`} aria-pressed={hasUserLikedPost(post)} aria-label={hasUserLikedPost(post)?(language==='vi'?'Bỏ yêu thích':'Remove love'):(language==='vi'?'Yêu thích':'Love')} disabled={likingPostId===post._id} onClick={()=>handleToggleLike(post._id)}><CommunityIcon name="heart" active={hasUserLikedPost(post)}/></button>
                  </div>



                  <div className="feed-post-actions compact-actions">
                    <button aria-pressed={hasUserLikedPost(post)} title={hasUserLikedPost(post) ? (language === "vi" ? "Bỏ yêu thích" : "Remove love") : (language === "vi" ? "Yêu thích" : "Love")} aria-label={hasUserLikedPost(post) ? (language === "vi" ? "Bỏ yêu thích" : "Remove love") : (language === "vi" ? "Yêu thích" : "Love")}
                      className={
                        hasUserLikedPost(post)
                          ? "compact-action liked"
                          : "compact-action"
                      }
                      type="button"
                      disabled={
                        likingPostId === post._id
                      }
                      onClick={() =>
                        handleToggleLike(post._id)
                      }
                    >
                      {likingPostId === post._id
                        ? "..."
                        : (
                          <>
                            <CommunityIcon name="heart" active={hasUserLikedPost(post)}/>
                            <span>{post.likes?.length ?? 0}</span>
                          </>
                        )}
                    </button>

                    <button
                      className="compact-action"
                      type="button"
                      title={t("viewComments")}
                      onClick={() =>
                        setSelectedPost(post)
                      }
                    >
                      <svg viewBox="0 0 24 24" aria-hidden="true">
                        <path d="M21 11.5a8.4 8.4 0 0 1-9 8.4 9.6 9.6 0 0 1-3.7-.9L3 21l1.7-4.4A8.3 8.3 0 0 1 3 11.5C3 6.8 7 3 12 3s9 3.8 9 8.5Z" />
                      </svg>
                      <span>{post.commentsCount ?? 0}</span>
                    </button>

                  <button
  className="compact-action"
  type="button"
  title={t("share")}
  onClick={() => handleSharePost(post)}
>
  <svg
    viewBox="0 0 24 24"
    aria-hidden="true"
  >
    <path d="m14 5 7 7-7 7v-4c-5 0-8.5 1.4-11 4 1-5 4-9 11-10V5Z" />
  </svg>

  <span>{post.sharesCount ?? 0}</span>
</button>
                  </div>
                </article>
              ))}
            </HomeCarousel>
          )}
          <div className="comment-status" role="status">
            {loadingMorePosts && (language === "vi" ? "\u0110ang t\u1ea3i th\u00eam..." : "Loading more...")}
            {feedError && <><p>{t("loadPostsError")}</p><button type="button" onClick={() => void loadFeed(feedCursor)}>{language === "vi" ? "Th\u1eed l\u1ea1i" : "Retry"}</button></>}
          </div>
        </section>
        </div>
      </CommunityLayout>

      {isCreatePostOpen && (
        <CreatePostModal
          onClose={() =>
            setIsCreatePostOpen(false)
          }
          onPostCreated={handlePostCreated}
        />
      )}

      {editingPost && (
        <EditPostModal
          post={editingPost}
          onClose={() => setEditingPost(null)}
          onPostUpdated={handlePostUpdated}
        />
      )}

      {shareTarget && <PostShareMenu postId={shareTarget._id}
        onShared={(count) => { setPosts(current => current.map(post => post._id === shareTarget._id ? { ...post, sharesCount: count } : post)); setSelectedPost(current => current?._id === shareTarget._id ? { ...current, sharesCount: count } : current); }} onClose={() => setShareTarget(null)} />}
      {(requestedPostId || postLoadState === "unavailable") && postLoadState !== "idle" && (
        <div className="post-detail-overlay" onMouseDown={handleClosePostDetail}>
          <section className="post-detail-modal" role="dialog" aria-modal="true" aria-label={t("share")} onMouseDown={event => event.stopPropagation()}>
            <header className="post-detail-header">
              <p role="status">{postLoadState === "loading"
                ? (language === "vi" ? "\u0110ang t\u1ea3i b\u00e0i vi\u1ebft..." : "Loading post...")
                : postLoadState === "unavailable"
                  ? (language === "vi" ? "B\u00e0i vi\u1ebft kh\u00f4ng c\u00f2n t\u1ed3n t\u1ea1i ho\u1eb7c b\u1ea1n kh\u00f4ng c\u00f3 quy\u1ec1n xem." : "This post is unavailable or you do not have permission to view it.")
                  : (language === "vi" ? "Kh\u00f4ng th\u1ec3 t\u1ea3i b\u00e0i vi\u1ebft. Vui l\u00f2ng th\u1eed l\u1ea1i." : "Unable to load the post. Please try again.")}</p>
              <button type="button" onClick={handleClosePostDetail}>{t("cancel")}</button>
            </header>
          </section>
        </div>
      )}
      {currentSelectedPost && user && (
        <PostDetailModal
          post={currentSelectedPost}
          currentUser={user}
          isLiked={hasUserLikedPost(
            currentSelectedPost
          )}
          isLiking={
            likingPostId ===
            currentSelectedPost._id
          }
          onClose={handleClosePostDetail}
          onToggleLike={handleToggleLike}
          onCommentsCountChange={
            handleCommentsCountChange
          }
          onSharePost={handleSharePost}
          onEditPost={post=>{handleClosePostDetail();setEditingPost(post);}}
          onDeletePost={id=>{handleClosePostDetail();void handleDeletePost(id);}}
          onManageTrip={post=>{handleClosePostDetail();navigate(`/trips/${post.trip?._id}`);}}
        />
      )}
    </div>
  );
}

export default HomePage;
