import CommunityIcon from "./layout/CommunityIcon";
import "../styles/commentSection.css";
import { subscribeRealtimeRefresh } from "../hooks/subscribeRealtimeRefresh";
import socketClient from "../socketClient";
import TranslatedText from "./TranslatedText";
import { useLanguage as useSiteLanguage } from "../contexts/LanguageContext";
import { useLanguage, type InterfaceMessage } from "../contexts/LanguageContext";
import {
  useCallback,
  useRef,
  useEffect,
  useState,
  type ChangeEvent,
  type FormEvent,
} from "react";

import axiosClient from "../api/axiosClient";
import { Link } from "react-router-dom";

interface CommentAuthor {
  _id: string;
  fullName: string;
  avatarUrl?: string;
}

interface CommentData {
  _id: string;
  post: string;
  author: CommentAuthor;
  parentComment: string | null;
  content: string;
  imageUrl?: string;
  createdAt: string;
  likes?: string[];
}

interface CommentsResponse {
  success: boolean;
  comments: CommentData[];
  nextCursor: string | null;
  hasMore: boolean;
  totalCount: number;
  threadId?: string;
}

interface CreateCommentResponse {
  success: boolean;
  message: string;
  comment: CommentData;
}

interface UpdateCommentResponse {
  success: boolean;
  message: string;
  comment: CommentData;
}

interface LikeCommentResponse {
  success: boolean;
  message: string;
  isLiked: boolean;
  likesCount: number;
  likes: string[];
}
interface CommentSectionProps {
  inputId?: string;
  photoId?: string;
  postId: string;
  currentUserId: string;
  currentUserName: string;
  currentUserAvatar: string | undefined;
  onCommentsCountChange: (count: number) => void;
}


interface ReplyTarget {
  comment: CommentData;
  parentId: string;
}

function CommentSection({
  postId,
  photoId,
  inputId = `comment-${postId}`,
  currentUserId,
  currentUserName,
  currentUserAvatar,
  onCommentsCountChange,
}: CommentSectionProps) {
  const { ui } = useSiteLanguage();
  const { t, language } = useLanguage();
  const locale = language === "vi" ? "vi-VN" : "en-US";
  const [comments, setComments] =
    useState<CommentData[]>([]);

  const [content, setContent] = useState("");
  const composer = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { const el=composer.current;if(el){el.style.height="auto";el.style.height=`${Math.min(el.scrollHeight,120)}px`;} }, [content]);

  const [selectedImage, setSelectedImage] =
    useState<File | null>(null);

  const [previewUrl, setPreviewUrl] =
    useState("");

  const [replyingTo, setReplyingTo] =
    useState<ReplyTarget | null>(null);

  const [isLoading, setIsLoading] =
    useState(true);

  const [isSubmitting, setIsSubmitting] =
    useState(false);

  const [deletingCommentId, setDeletingCommentId] =
    useState<string | null>(null);

  const [message, setMessage] = useState<InterfaceMessage>(null);

  const [likingCommentId, setLikingCommentId] =
    useState<string | null>(null);

  const [openCommentMenuId, setOpenCommentMenuId] =
    useState<string | null>(null);

  const [editingCommentId, setEditingCommentId] =
    useState<string | null>(null);

  const [editContent, setEditContent] =
    useState("");

  const [isUpdatingComment, setIsUpdatingComment] =
    useState(false);

  // Lấy bình luận từ Backend
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [totalCount, setTotalCount] = useState(0);
  const totalRef = useRef(0);
  const requestRef = useRef<AbortController | null>(null);
  const countCallback = useRef(onCommentsCountChange);
  countCallback.current = onCommentsCountChange;
  const loadComments = useCallback(async (cursor: string | null) => {
    if (requestRef.current) return;
    const controller = new AbortController(); requestRef.current = controller;
    setLoadError(false);
    if (cursor) setLoadingMore(true); else setIsLoading(true);
    try {
      const { data } = await axiosClient.get<CommentsResponse>(`/comments/posts/${postId}`, {
        params: { ...(cursor ? { cursor } : {}), photoId }, signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      setComments(current => {
        const seen = new Set(current.map(comment => comment._id));
        return [...current, ...data.comments.filter(comment => {
          if (!comment.author?._id || seen.has(comment._id)) return false;
          seen.add(comment._id); return true;
        })].sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a._id.localeCompare(b._id));
      });
      totalRef.current = data.totalCount; setTotalCount(data.totalCount);
      countCallback.current(data.totalCount);
      setNextCursor(data.nextCursor); setHasMore(data.hasMore);
    } catch { if (!controller.signal.aborted) setLoadError(true); }
    finally {
      if (requestRef.current === controller) {
        requestRef.current = null; setIsLoading(false); setLoadingMore(false);
      }
    }
  }, [postId, photoId]);
  useEffect(() => {
    setComments([]); setNextCursor(null); setHasMore(false); setTotalCount(0); totalRef.current = 0;
    void loadComments(null);
    return () => { requestRef.current?.abort(); requestRef.current = null; };
  }, [loadComments]);

  const commentsRef = useRef(comments);
  commentsRef.current = comments;
  const refreshCommentRef = useRef<(commentId: string) => void>(() => undefined);
  useEffect(() => {
    let active = true;
    let running = false;
    const pending = new Set<string>();
    let revision = 0;
    const controller = new AbortController();
    const refresh = async () => {
      if (running) return;
      running = true;
      try {
        while (active && pending.size) {
          // Let the current pagination request finish before merging a thread.
          if (requestRef.current) {
            await new Promise(resolve => window.setTimeout(resolve, 100));
            continue;
          }
          const commentId = pending.values().next().value!;
          pending.delete(commentId);
          const requestRevision = revision;
          try {
            const { data } = await axiosClient.get<CommentsResponse>(`/comments/posts/${postId}`, {
              params: { commentId, photoId }, signal: controller.signal,
            });
            if (!active || !data.threadId) continue;
            if (requestRevision !== revision) { pending.add(commentId); continue; }
            setComments(current => {
              const freshIds = new Set(data.comments.map(comment => comment._id));
              const kept = current.filter(comment => comment._id !== data.threadId && comment.parentComment !== data.threadId && !freshIds.has(comment._id));
              return [...kept, ...data.comments.filter(comment => comment.author?._id)]
                .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a._id.localeCompare(b._id));
            });
            totalRef.current = data.totalCount; setTotalCount(data.totalCount);
            countCallback.current(data.totalCount);
          } catch (error: unknown) {
            if (!active) return;
            const status = (error as { response?: { status?: number } }).response?.status;
            if (status === 403) setComments([]);
          }
        }
      } finally { running = false; }
    };
    const enqueue = (commentId: string) => { revision++; pending.add(commentId); void refresh(); };
    refreshCommentRef.current = enqueue;
    const onPostUpdated = (event: { postId: string; eventType: string; commentId?: string }) => {
      if (event?.postId !== postId || typeof event.commentId !== "string") return;
      if (event.eventType !== "comment-created" && !commentsRef.current.some(comment => comment._id === event.commentId)) return;
      enqueue(event.commentId);
    };
    const stopReconnect = subscribeRealtimeRefresh([], async () => {
      await loadComments(null);
      commentsRef.current.forEach(comment => enqueue(comment._id));
    });
    socketClient.on("post-updated", onPostUpdated);
    return () => {
      stopReconnect();
      active = false; controller.abort(); pending.clear();
      refreshCommentRef.current = () => undefined;
      socketClient.off("post-updated", onPostUpdated);
    };
  }, [postId, photoId]);

  // Giải phóng ảnh xem trước
  useEffect(() => {
    return () => {
      if (previewUrl) {
        URL.revokeObjectURL(previewUrl);
      }
    };
  }, [previewUrl]);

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

  const handleImageChange = (
    event: ChangeEvent<HTMLInputElement>
  ) => {
    const image = event.target.files?.[0];

    event.target.value = "";

    if (!image) {
      return;
    }

    const allowedTypes = [
      "image/jpeg",
      "image/png",
      "image/webp",
    ];

    if (!allowedTypes.includes(image.type)) {
      setMessage({ key: "imageTypeError" });
      return;
    }

    if (image.size > 5 * 1024 * 1024) {
      setMessage({ key: "imageSizeError" });
      return;
    }

    if (previewUrl) {
      URL.revokeObjectURL(previewUrl);
    }

    setSelectedImage(image);
    setPreviewUrl(
      URL.createObjectURL(image)
    );
    setMessage(null);
  };

  const removeSelectedImage = () => {
    if (previewUrl) {
      URL.revokeObjectURL(previewUrl);
    }

    setPreviewUrl("");
    setSelectedImage(null);
  };

  const handleSubmit = async (
    event: FormEvent<HTMLFormElement>
  ) => {
    event.preventDefault();
    setMessage(null);

    if (!content.trim() && !selectedImage) {
      setMessage({ key: "commentRequired" });
      return;
    }

    const formData = new FormData();
    if (photoId) formData.append("photoId", photoId);

    formData.append(
      "content",
      content.trim()
    );

    if (selectedImage) {
      formData.append(
        "image",
        selectedImage
      );
    }

    if (replyingTo) {
      formData.append(
        "parentCommentId",
        replyingTo.parentId
      );
    }

    try {
      setIsSubmitting(true);

      const response =
        await axiosClient.post<CreateCommentResponse>(
          `/comments/posts/${postId}`,
          formData
        );

      refreshCommentRef.current(response.data.comment._id);
      setComments((currentComments) => {
        if (currentComments.some(comment => comment._id === response.data.comment._id)) return currentComments;
        const updatedComments = [
          ...currentComments,
          response.data.comment,
        ];

        return updatedComments;
      });

      setContent("");
      setReplyingTo(null);
      removeSelectedImage();
    } catch (error: any) {
      setMessage(
        (error.response?.data?.message ? { text: error.response.data.message } : { key: "sendCommentError" })
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleStartReply = (
    comment: CommentData,
    parentId: string
  ) => {
    setReplyingTo({
      comment,
      parentId,
    });

    window.setTimeout(() => {
      document
        .getElementById(
          inputId
        )
        ?.focus();
    }, 50);
  };

  const handleDeleteComment = async (
    comment: CommentData
  ) => {
    const isConfirmed = window.confirm(
      t("confirmDeleteComment")
    );

    if (!isConfirmed) {
      return;
    }

    try {
      setDeletingCommentId(comment._id);

      await axiosClient.delete(
        `/comments/${comment._id}`
      );

      refreshCommentRef.current(comment._id);
      setComments((currentComments) => {
        const updatedComments =
          currentComments.filter(
          (currentComment) =>
            currentComment._id !==
              comment._id &&
            currentComment.parentComment !==
              comment._id
          );

        return updatedComments;
      });

      if (
        replyingTo?.comment._id ===
        comment._id
      ) {
        setReplyingTo(null);
      }
    } catch (error: any) {
      setMessage(
        (error.response?.data?.message ? { text: error.response.data.message } : { key: "deleteCommentError" })
      );
    } finally {
      setDeletingCommentId(null);
    }
  };

  // Thích hoặc bỏ thích bình luận/câu trả lời
  const handleToggleLikeComment = async (
    commentId: string
  ) => {
    try {
      setLikingCommentId(commentId);

      const response =
        await axiosClient.patch<LikeCommentResponse>(
          `/comments/${commentId}/like`
        );

      setComments((currentComments) =>
        currentComments.map((comment) =>
          comment._id === commentId
            ? {
                ...comment,
                likes: response.data.likes,
              }
            : comment
        )
      );
    } catch (error: any) {
      setMessage(
        (error.response?.data?.message ? { text: error.response.data.message } : { key: "likeCommentError" })
      );
    } finally {
      setLikingCommentId(null);
    }
  };

  const handleStartEditComment = (
    comment: CommentData
  ) => {
    setEditingCommentId(comment._id);
    setEditContent(comment.content);
    setOpenCommentMenuId(null);
    setMessage(null);
  };

  const handleCancelEditComment = () => {
    setEditingCommentId(null);
    setEditContent("");
  };

  const handleUpdateComment = async (
    event: FormEvent<HTMLFormElement>,
    commentId: string
  ) => {
    event.preventDefault();

    const trimmedContent = editContent.trim();

    if (!trimmedContent) {
      setMessage({ key: "emptyComment" });
      return;
    }

    try {
      setIsUpdatingComment(true);
      setMessage(null);

      const response =
        await axiosClient.patch<UpdateCommentResponse>(
          `/comments/${commentId}`,
          { content: trimmedContent }
        );

      setComments((currentComments) =>
        currentComments.map((comment) =>
          comment._id === commentId
            ? response.data.comment
            : comment
        )
      );

      setEditingCommentId(null);
      setEditContent("");
    } catch (error: any) {
      setMessage(
        (error.response?.data?.message ? { text: error.response.data.message } : { key: "editCommentError" })
      );
    } finally {
      setIsUpdatingComment(false);
    }
  };

  const rootComments = comments.filter(
    (comment) => comment.author?._id && !comment.parentComment
  );

  const getReplies = (
    rootCommentId: string
  ) => {
    return comments.filter(
      (comment) =>
        comment.author?._id && comment.parentComment ===
        rootCommentId
    );
  };

  const renderComment = (
    comment: CommentData,
    rootCommentId: string,
    isReply: boolean
  ) => {
    if (!comment.author?._id || typeof comment.author.fullName !== "string") return null;
    return (
      <div
        className={
          isReply
            ? "facebook-comment reply-comment"
            : "facebook-comment"
        }
        key={comment._id}
      >
        <Link
  className="comment-avatar comment-avatar-link"
  to={`/users/${comment.author._id}`}
  title={t("profileOf", { name: comment.author.fullName })}
>
  {comment.author.avatarUrl ? (
    <img
      src={comment.author.avatarUrl}
      alt={comment.author.fullName}
    />
  ) : (
    getFirstLetter(
      comment.author.fullName
    )
  )}
</Link>
        <div className="comment-main">
          <div className="comment-content-row">
            <div className="comment-bubble">
              <Link
  className="comment-author-link"
  to={`/users/${comment.author._id}`}
>
  {comment.author.fullName}
</Link>

              {editingCommentId === comment._id ? (
                <form
                  className="edit-comment-form"
                  onSubmit={(event) =>
                    handleUpdateComment(
                      event,
                      comment._id
                    )
                  }
                >
                  <textarea
                    value={editContent}
                    onChange={(event) =>
                      setEditContent(event.target.value)
                    }
                    maxLength={500}
                    autoFocus
                  />

                  <div className="edit-comment-actions">
                    <button
                      type="button"
                      onClick={handleCancelEditComment}
                    >
                      {t("cancel")}
                    </button>

                    <button
                      className="save-comment-button"
                      type="submit"
                      disabled={
                        isUpdatingComment ||
                        !editContent.trim()
                      }
                    >
                      {isUpdatingComment
                        ? t("saving")
                        : t("save")}
                    </button>
                  </div>
                </form>
              ) : (
                comment.content && (
                  <p>{<TranslatedText text={comment.content} preserve={[comment.author.fullName, currentUserName]} />}</p>
                )
              )}
            </div>

            {String(comment.author._id) ===
              String(currentUserId) && (
              <div className="comment-more-wrapper">
                <button
                  className="comment-more-button"
                  type="button"
                  aria-label={t("commentOptions")}
                  onClick={() =>
                    setOpenCommentMenuId(
                      openCommentMenuId === comment._id
                        ? null
                        : comment._id
                    )
                  }
                >
                  ⋯
                </button>

                {openCommentMenuId ===
                  comment._id && (
                  <div className="comment-more-menu">
                    <button
                      type="button"
                      onClick={() =>
                        handleStartEditComment(comment)
                      }
                    >
                      {t("editComment")}
                    </button>

                    <button
                      className="delete-comment-option"
                      type="button"
                      disabled={
                        deletingCommentId === comment._id
                      }
                      onClick={() => {
                        setOpenCommentMenuId(null);
                        handleDeleteComment(comment);
                      }}
                    >
                      🗑️{" "}
                      {deletingCommentId === comment._id
                        ? t("deleting")
                        : t("deleteComment")}
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>

          {comment.imageUrl && (
            <img
              className="comment-attached-image"
              src={comment.imageUrl}
              alt={t("commentImage")}
            />
          )}

          <div className="comment-options">
            <span>
              {new Date(
                comment.createdAt
              ).toLocaleString(locale, {
                dateStyle: "short",
                timeStyle: "short",
              })}
            </span>

            <button title={(comment.likes ?? []).includes(currentUserId) ? (language === "vi" ? "Bỏ yêu thích" : "Remove love") : (language === "vi" ? "Yêu thích" : "Love")} aria-label={(comment.likes ?? []).includes(currentUserId) ? (language === "vi" ? "Bỏ yêu thích" : "Remove love") : (language === "vi" ? "Yêu thích" : "Love")} aria-pressed={(comment.likes ?? []).includes(currentUserId)}
              className={
                (comment.likes ?? []).includes(
                  currentUserId
                )
                  ? "comment-like-button liked"
                  : "comment-like-button"
              }
              type="button"
              disabled={
                likingCommentId === comment._id
              }
              onClick={() =>
                handleToggleLikeComment(
                  comment._id
                )
              }
            >
              <CommunityIcon name="heart" active={(comment.likes ?? []).includes(currentUserId)}/>
              {likingCommentId === comment._id
                ? "..."
                : (comment.likes ?? []).includes(
                      currentUserId
                    )
                  ? t("liked")
                  : t("like")}

              {(comment.likes ?? []).length > 0 &&
                ` (${(comment.likes ?? []).length})`}
            </button>

            <button
              type="button"
              onClick={() =>
                handleStartReply(
                  comment,
                  rootCommentId
                )
              }
            >
              {t("reply")}
            </button>

          </div>
        </div>
      </div>
    );
  };

  return (
    <section className="facebook-comments">
      <div className="comment-sort">
        <strong>
          {t("commentCount", { count: totalCount })}
        </strong>


      </div>

      {isLoading ? (
        <p className="comment-status">
          {t("loadingComments")}
        </p>
      ) : rootComments.length === 0 && !loadError ? (
        <div className="comment-empty" role="status"><svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true"><path d="M21 11.5a8.5 8.5 0 0 1-8.5 8.5H4l-2 2V11.5a9.5 9.5 0 0 1 19 0Z"/></svg><strong>{language === "vi" ? "Chưa có bình luận" : "No comments yet"}</strong><span>{language==='vi'?'Hãy là người đầu tiên chia sẻ cảm nghĩ.':'Be the first to share your thoughts.'}</span></div>
      ) : (
        <div className="comment-threads">
          {rootComments.map((rootComment) => {
            const replies = getReplies(
              rootComment._id
            );

            return (
              <div
                className="comment-thread"
                key={rootComment._id}
              >
                
                {renderComment(
                  rootComment,
                  rootComment._id,
                  false
                )}

                {replies.length > 0 && (
                  <div className="comment-replies">
                    {replies.map((reply) =>
                      renderComment(
                        reply,
                        rootComment._id,
                        true
                      )
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {(loadError || hasMore) && !isLoading && <div className={`comment-status${loadError ? " is-error" : ""}`} role="status">
        {loadError && <p>{t("loadCommentsError")}</p>}
        {(loadError || hasMore) && !isLoading && <button type="button" disabled={loadingMore}
          onClick={() => void loadComments(nextCursor)}>
          {loadingMore ? t("loadingComments") : loadError
            ? (language === "vi" ? "Th\u1eed l\u1ea1i" : "Retry")
            : (language === "vi" ? "Xem th\u00eam b\u00ecnh lu\u1eadn" : "Load more comments")}
        </button>}
      </div>}

      {replyingTo && (
        <div className="replying-notice">
          <span>
            {t("replying")}{" "}
            <strong>
              {
                replyingTo.comment.author
                  .fullName
              }
            </strong>
          </span>

          <button
            type="button"
            onClick={() =>
              setReplyingTo(null)
            }
          >{ui("×")}          </button>
        </div>
      )}

      {previewUrl && (
        <div className="comment-image-preview">
          <img
            src={previewUrl}
            alt={t("selectedCommentImage")}
          />

          <button
            type="button"
            onClick={removeSelectedImage}
          >{ui("×")}          </button>
        </div>
      )}

      <form
        className="facebook-comment-form"
        onSubmit={handleSubmit}
      >
        <div className="comment-avatar">
          {currentUserAvatar ? (
            <img
              src={currentUserAvatar}
              alt={currentUserName}
            />
          ) : (
            getFirstLetter(currentUserName)
          )}
        </div>

        <div className="comment-input-wrapper">
          <textarea
            ref={composer}
            rows={1}
            aria-label={t("commentPlaceholder")}
            id={inputId}
            value={content}
            onChange={(event) =>
              setContent(event.target.value)
            }
            placeholder={
              replyingTo
                ? t("replyPlaceholder", { name: replyingTo.comment.author?.fullName || "" })
                : t("commentPlaceholder")
            }
            maxLength={500}
          />

          <div className="comment-input-tools">
            <label
              htmlFor={`gallery-${inputId}`}
              title={t("chooseImage")}
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="3"/><path d="m3 17 6-6 4 4 3-3 5 5"/><circle cx="16" cy="8" r="1"/></svg>
            </label>

            <input
              id={`gallery-${inputId}`}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              hidden
              onChange={handleImageChange}
            />

            <label
              htmlFor={`camera-${inputId}`}
              title={t("takePhoto")}
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><path d="M3 7h4l2-3h6l2 3h4v14H3Z"/><circle cx="12" cy="13" r="4"/></svg>
            </label>

            <input
              id={`camera-${inputId}`}
              type="file"
              accept="image/*"
              capture="environment"
              hidden
              onChange={handleImageChange}
            />

            <button
              type="submit"
              title={t("sendComment")}
              aria-label={t("sendComment")}
              disabled={
                isSubmitting ||
                (!content.trim() &&
                  !selectedImage)
              }
            >
              {isSubmitting ? "..." : <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><path d="m3 3 19 9-19 9 4-9-4-9Zm4 9h15"/></svg>}
            </button>
          </div>
        </div>
      </form>

      {message && (
        <div className="comment-message">
          {message && ("key" in message ? t(message.key) : <TranslatedText ui text={message.text} />)}
        </div>
      )}
    </section>
  );
}

export default CommentSection;