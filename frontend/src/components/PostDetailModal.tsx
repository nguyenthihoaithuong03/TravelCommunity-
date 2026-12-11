import CompanionTripSummary from "./CompanionTripSummary";
import CommunityIcon from "./layout/CommunityIcon";
import PostPhotoGallery from './PostPhotoGallery';
import { useLanguage as useSiteLanguage } from "../contexts/LanguageContext";
import TranslatedText from "./TranslatedText";
import { useLanguage } from "../contexts/LanguageContext";
import { useEffect } from "react";
import { Link } from "react-router-dom";
import CommentSection from "./CommentSection";
import type { PostData } from "./CreatePostModal";

interface CurrentUserData {
  _id: string;
  fullName: string;
  avatarUrl?: string;
}

interface PostDetailModalProps {
  post: PostData;
  currentUser: CurrentUserData;
  isLiked: boolean;
  isLiking: boolean;
  onClose: () => void;
  onToggleLike: (postId: string) => void;
  onSharePost: (post: PostData) => void;
  onEditPost?: ((post: PostData)=>void)|undefined;
  onDeletePost?: ((postId: string)=>void)|undefined;
  onManageTrip?: ((post: PostData)=>void)|undefined;
  onCommentsCountChange: (
    postId: string,
    count: number
  ) => void;
}

function PostDetailModal({
  post,
  currentUser,
  isLiked,
  isLiking,
  onClose,
  onToggleLike,
  onSharePost,
  onEditPost,onDeletePost,onManageTrip,
  onCommentsCountChange,
}: PostDetailModalProps) {
  const { ui } = useSiteLanguage();
  const { t, language } = useLanguage();
  const locale = language === "vi" ? "vi-VN" : "en-US";
  // Khóa cuộn trang Home khi cửa sổ mở
  // và cho phép nhấn Escape để đóng.
  useEffect(() => {
    const handleEscape = (
      event: KeyboardEvent
    ) => {
      if (event.key === "Escape") {
        onClose();
      }
    };

    document.addEventListener(
      "keydown",
      handleEscape
    );

    document.body.style.overflow = "hidden";

    return () => {
      document.removeEventListener(
        "keydown",
        handleEscape
      );

      document.body.style.overflow = "";
    };
  }, [onClose]);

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

  if (!post.author?._id || typeof post.author.fullName !== "string") return null;

  return (
    <div
      className="post-detail-overlay"
      onMouseDown={onClose}
    >
      <section
        className={`post-detail-modal${post.postType === "companion_trip" ? " companion-post" : ""}`}
        onMouseDown={(event) =>
          event.stopPropagation()
        }
      >
        <header className="post-detail-header">
          <h2>
            {t("postOf", { name: post.author.fullName })}
          </h2>

          <button
            className="close-post-detail"
            type="button"
            aria-label={t("close")}
            onClick={onClose}
          >{ui("×")}          </button>
        </header>

        <div className="post-detail-scroll">
          <div className="post-detail-author">
           <Link
             className="feed-post-avatar author-avatar-link"
          to={`/users/${post.author._id}`}
         title={t("profileOf", { name: post.author.fullName })}
             onClick={onClose}
      >
           {post.author.avatarUrl ? (
         <img
         src={post.author.avatarUrl}
          alt={post.author.fullName}
        />
          ) : (
               getFirstLetter(
                 post.author.fullName
               )
            )}
             </Link>

            <div>
              <Link
               className="author-name-link"
            to={`/users/${post.author._id}`}
                  onClick={onClose}
                  >
                 {post.author.fullName}
               </Link>

              <div className="feed-post-meta">
                {new Date(
                  post.createdAt
                ).toLocaleString(locale, post.postType === "companion_trip" ? {day:"numeric",month:"short",hour:"2-digit",minute:"2-digit"} : undefined)}

                {post.postType !== "companion_trip" && post.location && (
                  <>
                    {" · "}📍 <TranslatedText text={post.location} />
                  </>
                )}
              </div>
            </div>
          </div>

          {post.content && (
            <p className="post-detail-content">
              <TranslatedText text={post.content} preserve={[post.author.fullName]} />
            </p>
          )}

          <PostPhotoGallery onEditPost={currentUser._id === post.author._id && post.postType !== 'companion_trip' && onEditPost ? ()=>onEditPost(post):undefined} onDeletePost={currentUser._id === post.author._id && post.postType !== 'companion_trip' && onDeletePost ? ()=>onDeletePost(post._id):undefined} onManageTrip={currentUser._id === post.author._id && post.postType === 'companion_trip' && post.trip && onManageTrip ? ()=>onManageTrip(post):undefined} createdAt={post.createdAt} postId={post._id} initialPhotoId={new URLSearchParams(window.location.search).get("photo") ?? undefined} authorAvatar={post.author?.avatarUrl} content={post.content} renderComments={(photoId,onCount)=>currentUser ? <CommentSection key={photoId} photoId={photoId} inputId={`photo-comment-${photoId}`} postId={post._id} currentUserId={currentUser._id} currentUserName={currentUser.fullName || ''} currentUserAvatar={currentUser.avatarUrl} onCommentsCountChange={onCount}/> : null} images={post.imageUrls ?? []} authorName={post.author?.fullName ?? ""} likes={post.likes?.length ?? 0} comments={post.commentsCount ?? 0} shares={post.sharesCount ?? 0} liked={isLiked} liking={isLiking} onLike={()=>onToggleLike(post._id)} onComment={()=>document.getElementById(`comment-${post._id}`)?.focus()} onShare={()=>onSharePost(post)} />

{post.postType === "companion_trip" && post.trip && <CompanionTripSummary trip={post.trip}/>}
<div className="feed-post-actions compact-actions">
  {/* Thích */}
  <button title={isLiked ? (language === "vi" ? "Bỏ yêu thích" : "Remove love") : (language === "vi" ? "Yêu thích" : "Love")} aria-label={isLiked ? (language === "vi" ? "Bỏ yêu thích" : "Remove love") : (language === "vi" ? "Yêu thích" : "Love")}
    className={
      isLiked
        ? "compact-action liked"
        : "compact-action"
    }
    type="button"
   
    aria-pressed={isLiked}
    disabled={isLiking}
    onClick={() => onToggleLike(post._id)}
  >
    {isLiking ? (
      <span>...</span>
    ) : (
      <>
        <CommunityIcon name="heart" active={isLiked}/>

        <span>{language === "vi" ? "Yêu thích" : "Love"}</span><span>{post.likes.length}</span>
      </>
    )}
  </button>

  {/* Bình luận */}
  <button
    className="compact-action"
    type="button"
    title={t("comments")}
    onClick={() => {
      document
        .getElementById(`comment-${post._id}`)
        ?.focus();
    }}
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
    title={t("share")}
    onClick={() => onSharePost(post)}
  >
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="m14 5 7 7-7 7v-4c-5 0-8.5 1.4-11 4 1-5 4-9 11-10V5Z" />
    </svg>

    <span>{post.sharesCount ?? 0}</span>
  </button>
</div>
          <div className="post-detail-comments">
            <CommentSection
              postId={post._id}
              currentUserId={currentUser._id}
              currentUserName={
                currentUser.fullName
              }
              currentUserAvatar={
                currentUser.avatarUrl
              }
              onCommentsCountChange={(count) =>
                onCommentsCountChange(
                  post._id,
                  count
                )
              }
            />
          </div>
        </div>
      </section>
    </div>
  );
}

export default PostDetailModal;