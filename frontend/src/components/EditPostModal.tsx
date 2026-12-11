import TranslatedText from "./TranslatedText";
import { useLanguage as useSiteLanguage } from "../contexts/LanguageContext";
import { useLanguage, type InterfaceMessage } from "../contexts/LanguageContext";
import { useState, type FormEvent } from "react";

import axiosClient from "../api/axiosClient";
import type { PostData, PostVisibility } from "./CreatePostModal";
import "../styles/postPrivacy.css";

interface UpdatePostResponse {
  success: boolean;
  message: string;
  post: PostData;
}

interface EditPostModalProps {
  post: PostData;
  onClose: () => void;
  onPostUpdated: (post: PostData) => void;
}

function EditPostModal({ post, onClose, onPostUpdated }: EditPostModalProps) {
  const { ui } = useSiteLanguage();
  const { t } = useLanguage();
  const [content, setContent] = useState(post.content);
  const [location, setLocation] = useState(post.location || "");

  // PHẦN QUYỀN RIÊNG TƯ BÀI VIẾT
  const [visibility, setVisibility] = useState<PostVisibility>(
    post.visibility || "public"
  );

  const [message, setMessage] = useState<InterfaceMessage>(null);
  const [isSaving, setIsSaving] = useState(false);
  const canSave = Boolean(content.trim() || location.trim() || post.imageUrls.length);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setMessage(null);

    if (!canSave) {
      setMessage({ key: "emptyPostContent" });
      return;
    }

    try {
      setIsSaving(true);
      const response = await axiosClient.put<UpdatePostResponse>(
        `/posts/${post._id}`,
        {
          content: content.trim(),
          location: location.trim(),
          visibility,
        }
      );

      onPostUpdated(response.data.post);
      onClose();
    } catch (error: any) {
      setMessage((error.response?.data?.message ? { text: error.response.data.message } : { key: "updatePostError" }));
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="post-modal-overlay" onMouseDown={onClose}>
      <div className="post-modal" onMouseDown={(event) => event.stopPropagation()}>
        <div className="post-modal-header">
          <h2>{t("editingPost")}</h2>
          <button type="button" onClick={onClose} aria-label={t("close")}>{ui("×")}</button>
        </div>

        <form onSubmit={handleSubmit}>
          <label htmlFor="editPostContent">{t("postContent")}</label>
          <textarea
            id="editPostContent"
            value={content}
            onChange={(event) => setContent(event.target.value)}
            maxLength={2000}
            rows={7}
            autoFocus
          />
          <div className="post-character-count">{content.length}/2000</div>

          <label htmlFor="editPostLocation">{t("place")}</label>
          <input
            id="editPostLocation"
            type="text"
            value={location}
            onChange={(event) => setLocation(event.target.value)}
            placeholder={t("placePlaceholder")}
            maxLength={200}
          />

          {/* PHẦN CHỌN NGƯỜI ĐƯỢC XEM BÀI VIẾT */}
          <label htmlFor="editPostVisibility">{t("postAudience")}</label>
          <select
            id="editPostVisibility"
            className="post-visibility-select"
            value={visibility}
            onChange={(event) => setVisibility(event.target.value as PostVisibility)}
          >
            <option value="public">{t("publicAudience")}</option>
            <option value="friends">{t("friendsAudience")}</option>
            <option value="private">{t("privateAudience")}</option>
          </select>

          {post.imageUrls.length > 0 && (
            <div className="edit-post-images">
              {post.imageUrls.map((imageUrl, index) => (
                <img key={`${imageUrl}-${index}`} src={imageUrl} alt={t("postImage")} />
              ))}
              <small>{t("keepImages")}</small>
            </div>
          )}

          {message && <div className="post-modal-message">{message && ("key" in message ? t(message.key) : <TranslatedText ui text={message.text} />)}</div>}
          <button className="submit-post-button" type="submit" disabled={isSaving || !canSave}>
            {isSaving ? t("saving") : t("saveChanges")}
          </button>
        </form>
      </div>
    </div>
  );
}

export default EditPostModal;
