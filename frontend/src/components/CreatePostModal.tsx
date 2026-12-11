import { createPortal } from "react-dom";
import { suggestedDestinations } from "../api/suggestedDestinations";
import TranslatedText from "./TranslatedText";
import { useLanguage as useSiteLanguage } from "../contexts/LanguageContext";
import { useLanguage, type InterfaceMessage } from "../contexts/LanguageContext";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
} from "react";
import axiosClient from "../api/axiosClient";
import "../styles/postPrivacy.css";
import "../styles/createPostDialog.css";

export type PostVisibility = "public" | "friends" | "private";

export interface Author {
  _id: string;
  fullName: string;
  email: string;
  avatarUrl?: string;
}

export interface TripMember {
  _id: string;
  fullName: string;
  avatarUrl?: string;
}

export interface TripData {
  _id: string;
  owner: TripMember;
  title: string;
  destination: string;
  description: string;
  startDate: string;
  endDate: string;
  budget: number;
  coverImageUrl: string;
  members: TripMember[];
  status:
    | "planning"
    | "ongoing"
    | "completed"
    | "cancelled";
  visibility: "private" | "public";
  isLookingForCompanions: boolean;
  maxMembers: number;
}

export type PostType =
  | "normal"
  | "companion_trip";

export interface PostData {
  _id: string;
  author: Author;
  content: string;
  imageUrls: string[];
  location: string;
  visibility: PostVisibility;
  likes: string[];
  createdAt: string;
  updatedAt?: string;
  sharesCount: number;
  commentsCount: number;
  postType: PostType;
  trip: TripData | null;
}

interface CreatePostResponse {
  success: boolean;
  message: string;
  post: PostData;
}

interface CreatePostModalProps {
  initialLocation?: string;
  onClose: () => void;
  onPostCreated: (post: PostData) => void;
}

function CreatePostModal({
  initialLocation = "",
  onClose,
  onPostCreated,
}: CreatePostModalProps) {
  const { ui } = useSiteLanguage();
  const { t, language } = useLanguage();
  const [content, setContent] = useState("");
  const [location, setLocation] = useState(initialLocation);

  const [suggestions, setSuggestions] = useState<{ place_id: number; name?: string; display_name: string }[]>([]);
  const [placeOpen, setPlaceOpen] = useState(false);
  const [placeLoading, setPlaceLoading] = useState(false);
  const [placeError, setPlaceError] = useState(false);
  const [activePlace, setActivePlace] = useState(-1);
  const availablePlaces = useRef<{ place_id: number; name?: string; display_name: string }[]>(suggestedDestinations.map((name, index) => ({ place_id: -10000 - index, name, display_name: name })));
  const showAllPlaces = useRef(false);
  const explicitPlaceSearch = useRef(false);
  const normalizePlace = (text: string) => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[\u0111\u0110]/g, "d").toLowerCase().trim();
  useEffect(() => {
    const controller = new AbortController();
    void axiosClient.get<{ favoriteDestinations: { name: string; address: string }[] }>("/favorite-destinations", { signal: controller.signal }).then(({ data }) => {
      if (controller.signal.aborted) return;
      availablePlaces.current = [...availablePlaces.current, ...data.favoriteDestinations.map((place, index) => ({ place_id: -index - 1, name: place.name, display_name: place.address || place.name }))];
      if (showAllPlaces.current) setSuggestions(availablePlaces.current);
    }).catch(() => {});
    return () => controller.abort();
  }, []);
  const placeRequest = useRef<AbortController | null>(null);
  const placeField = useRef<HTMLDivElement>(null);
  const placeAnchor = useRef<HTMLDivElement>(null);
  const placePanel = useRef<HTMLDivElement>(null);
  const [panelBox, setPanelBox] = useState({ left: 0, top: 0, width: 0, height: 320 });
  useLayoutEffect(() => {
    if (!placeOpen) return;
    const position = () => {
      const box = placeAnchor.current?.getBoundingClientRect();
      if (box) setPanelBox({ left: box.left, top: box.bottom + 4, width: box.width,
        height: Math.max(80, Math.min(340, window.innerHeight - box.bottom - 16)) });
    };
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && !placeField.current?.contains(event.target) && !placePanel.current?.contains(event.target)) setPlaceOpen(false);
    };
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape") setPlaceOpen(false); };
    position(); window.addEventListener("resize", position); window.addEventListener("scroll", position, true);
    document.addEventListener("pointerdown", outside); document.addEventListener("keydown", escape);
    return () => { window.removeEventListener("resize", position); window.removeEventListener("scroll", position, true); document.removeEventListener("pointerdown", outside); document.removeEventListener("keydown", escape); };
  }, [placeOpen]);
  useEffect(() => {
    if (activePlace >= 0) document.getElementById(`create-post-place-${activePlace}`)?.scrollIntoView({ block: "nearest" });
  }, [activePlace]);
  const postLock = useRef(false);
  const searchPlaces = async (explicit = false) => {
    explicitPlaceSearch.current = explicit;
    placeRequest.current?.abort();
    const controller = new AbortController(); placeRequest.current = controller;
    if (showAllPlaces.current && !explicit) { setSuggestions(availablePlaces.current); setPlaceLoading(false); return; }
    const local = availablePlaces.current.filter(place => normalizePlace(place.name || place.display_name.split(",")[0]).includes(normalizePlace(location)));
    if (!location.trim() || (explicit && location.trim().length < 2)) { setSuggestions(local); setPlaceLoading(false); return; }
    setPlaceLoading(true); setPlaceError(false); setActivePlace(-1);
    try {
      const { data } = await axiosClient.get<{ place_id: number; name?: string; display_name: string }[]>(
        explicit ? "/places/search" : "/places/suggest", { params: { q: location.trim() }, signal: controller.signal });
      if (!controller.signal.aborted) {
        const combined = new Map(availablePlaces.current.map(place => [normalizePlace(place.name || place.display_name.split(",")[0]), place]));
        data.forEach(place => combined.set(normalizePlace(place.name || place.display_name.split(",")[0]), place));
        availablePlaces.current = [...combined.values()];
        setSuggestions(explicit ? data.slice(0, 8) : availablePlaces.current.filter(place => normalizePlace(place.name || place.display_name.split(",")[0]).includes(normalizePlace(location))).slice(0, 20));
      }
    } catch { if (!controller.signal.aborted) { setSuggestions(local); setPlaceError(true); } }
    finally { if (!controller.signal.aborted) setPlaceLoading(false); }
  };
  useEffect(() => {
    if (!placeOpen || explicitPlaceSearch.current) return;
    const timer = window.setTimeout(() => void searchPlaces(), 300);
    return () => { window.clearTimeout(timer); placeRequest.current?.abort(); };
  }, [location, placeOpen]);
  const selectPlace = (place: { name?: string; display_name: string }) => {
    setLocation((place.name || place.display_name.split(",")[0]).slice(0, 200));
    setPlaceOpen(false); setSuggestions([]);
  };

  // PHẦN QUYỀN RIÊNG TƯ BÀI VIẾT
  const [visibility, setVisibility] =
    useState<PostVisibility>("public");
  const [selectedImages, setSelectedImages] =
    useState<File[]>([]);
  const [previewUrls, setPreviewUrls] =
    useState<string[]>([]);
  const [message, setMessage] = useState<InterfaceMessage>(null);
  const [isPosting, setIsPosting] =
    useState(false);

  useEffect(() => {
    return () => {
      previewUrls.forEach((url) =>
        URL.revokeObjectURL(url)
      );
    };
  }, [previewUrls]);

  const handleImageChange = (
    event: ChangeEvent<HTMLInputElement>
  ) => {
    const newFiles = Array.from(
      event.target.files || []
    );

    if (newFiles.length === 0) {
      return;
    }

    const invalidFile = newFiles.find(
      (file) =>
        ![
          "image/jpeg",
          "image/png",
          "image/webp",
        ].includes(file.type)
    );

    if (invalidFile) {
      setMessage({ key: "imageTypeError" });
      event.target.value = "";
      return;
    }

    const oversizedFile = newFiles.find(
      (file) => file.size > 5 * 1024 * 1024
    );

    if (oversizedFile) {
      setMessage({ key: "eachImageSizeError" });
      event.target.value = "";
      return;
    }

    const combinedFiles = [
      ...selectedImages,
      ...newFiles,
    ];

    if (combinedFiles.length > 5) {
      setMessage({ key: "imageLimitError" });
      event.target.value = "";
      return;
    }

    setSelectedImages(combinedFiles);

    setPreviewUrls((currentUrls) => [
      ...currentUrls,
      ...newFiles.map((file) =>
        URL.createObjectURL(file)
      ),
    ]);

    setMessage(null);
    event.target.value = "";
  };

  const removeImage = (index: number) => {
    const previewUrl = previewUrls[index];

    if (previewUrl) {
      URL.revokeObjectURL(previewUrl);
    }

    setSelectedImages((images) =>
      images.filter(
        (_, position) => position !== index
      )
    );

    setPreviewUrls((urls) =>
      urls.filter(
        (_, position) => position !== index
      )
    );
  };

  const handleSubmit = async (
    event: FormEvent<HTMLFormElement>
  ) => {
    event.preventDefault();
    setMessage(null);

    if (postLock.current) return;
    if (!content.trim() && !location.trim() && selectedImages.length === 0) {
      setMessage({ key: "postContentRequired" });
      return;
    }

    const formData = new FormData();

    formData.append("content", content.trim());
    formData.append("location", location.trim());
    formData.append("visibility", visibility);

    selectedImages.forEach((image) => {
      formData.append("images", image);
    });

    try {
      postLock.current = true;
      setIsPosting(true);

      const response =
        await axiosClient.post<CreatePostResponse>(
          "/posts",
          formData
        );

      onPostCreated(response.data.post);
      onClose();
    } catch (error: any) {
      setMessage(
        (error.response?.data?.message ? { text: error.response.data.message } : { key: "createPostError" })
      );
    } finally {
      postLock.current = false;
      setIsPosting(false);
    }
  };

  return (
    <div
      className="post-modal-overlay"
      onMouseDown={onClose}
    >
      <div
        className="post-modal create-post-dialog cp-redesign"
        role="dialog" aria-modal="true" aria-label={t("createPost")}
        onMouseDown={(event) =>
          event.stopPropagation()
        }
      >
        <div className="post-modal-header">
          <div className="cp-heading"><span className="cp-heading-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7"><path d="m2 20 7-7 4 4 4-4 5 7"/><path d="M17 6c0 3-4 6-4 6s-4-3-4-6a4 4 0 1 1 8 0Z"/><circle cx="13" cy="6" r="1"/></svg></span><div><h2>{t("createPost")}</h2><p>{language === "vi" ? "Chia sẻ hành trình và khoảnh khắc đáng nhớ" : "Share your journey and memorable moments"}</p></div></div>

          <button
            type="button"
            onClick={onClose}
            aria-label={t("close")}
          >{ui("×")}          </button>
        </div>

        <form onSubmit={handleSubmit}>
          <label className="cp-label" htmlFor="postContent"><svg className="cp-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m4 16 12-12 4 4L8 20H4Z"/><path d="m14 6 4 4"/></svg>
            {t("postContent")}
          </label>

          <textarea
            id="postContent"
            value={content}
            onChange={(event) =>
              setContent(event.target.value)
            }
            placeholder={t("postPlaceholder")}
            maxLength={2000}
            rows={6}
            autoFocus
          />

          <div className="post-character-count">
            {content.length}/2000
          </div>

          <label className="cp-label" htmlFor="postLocation"><svg className="cp-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 10c0 6-8 11-8 11S4 16 4 10a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="2.5"/></svg>
            {t("place")}
          </label>

          <div className="create-post-place" ref={placeField}>
            <div className="create-post-place-input">
              <div className="create-post-place-anchor" ref={placeAnchor}>
              <input id="postLocation" type="text" value={location} maxLength={200}
                role="combobox" aria-expanded={placeOpen} aria-controls="create-post-places"
                aria-autocomplete="list" aria-activedescendant={activePlace >= 0 ? `create-post-place-${activePlace}` : undefined}
                onFocus={() => { setSuggestions(availablePlaces.current.filter(place => normalizePlace(place.name || place.display_name).includes(normalizePlace(location)))); }} placeholder={t("placePlaceholder")}
                onChange={event => { explicitPlaceSearch.current = false; showAllPlaces.current = false; placeRequest.current?.abort(); setLocation(event.target.value); setSuggestions([]); setActivePlace(-1); setPlaceOpen(true); }}
                onKeyDown={event => {
                  if (event.key === "Escape") { event.preventDefault(); setPlaceOpen(false); }
                  if (event.key === "ArrowDown") { event.preventDefault(); setPlaceOpen(true); setActivePlace(i => Math.min(i + 1, suggestions.length - 1)); }
                  if (event.key === "ArrowUp") { event.preventDefault(); setActivePlace(i => Math.max(i - 1, 0)); }
                  if (event.key === "Enter") {
                    event.preventDefault();
                    if (placeOpen && suggestions[activePlace]) selectPlace(suggestions[activePlace]);
                    else { setPlaceOpen(true); void searchPlaces(true); }
                  }
                }} />
              <button className="create-post-place-toggle" type="button" aria-label={language === "vi" ? "M\u1edf danh s\u00e1ch \u0111\u1ecba \u0111i\u1ec3m" : "Show places"}
                aria-expanded={placeOpen} aria-controls="create-post-places"
                onClick={() => { placeRequest.current?.abort(); showAllPlaces.current = true; setPlaceLoading(false); setPlaceError(false); setActivePlace(-1); setSuggestions(availablePlaces.current); setPlaceOpen(open => !open); }}>
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
              </button>
              </div>
              <button type="button" disabled={placeLoading || location.trim().length < 2}
                onClick={() => { showAllPlaces.current = false; setPlaceOpen(true); void searchPlaces(true); }}>
                {language === "vi" ? "T\u00ecm ki\u1ebfm" : "Search"}
              </button>
            </div>
            {placeOpen && createPortal(<div className="create-post-place-panel" ref={placePanel}
              style={{ position: "fixed", left: panelBox.left, top: panelBox.top, width: panelBox.width, maxHeight: panelBox.height }}
              onMouseDown={event => event.stopPropagation()}>
              {placeLoading && <p role="status">{language === "vi" ? "\u0110ang t\u00ecm..." : "Searching..."}</p>}
              {placeError && <p role="alert">{language === "vi" ? "Kh\u00f4ng th\u1ec3 t\u00ecm. B\u1ea1n v\u1eabn c\u00f3 th\u1ec3 nh\u1eadp th\u1ee7 c\u00f4ng." : "Search unavailable. You can still enter a place manually."}</p>}
              <div id="create-post-places" role="listbox">
                {suggestions.map((place, index) => <button key={place.place_id} id={`create-post-place-${index}`} type="button"
                  role="option" aria-selected={activePlace === index} onClick={() => selectPlace(place)}>
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="M20 10c0 6-8 11-8 11S4 16 4 10a8 8 0 1 1 16 0Z" /><circle cx="12" cy="10" r="2.5" /></svg>
                  <strong>{place.name || place.display_name.split(",")[0]}</strong>
                </button>)}
              </div>
              {!placeLoading && !placeError && !suggestions.length && <p>{language === "vi" ? "Kh\u00f4ng c\u00f3 g\u1ee3i \u00fd" : "No suggestions"}</p>}
              <small>© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap contributors</a></small>
            </div>, document.body)}
          </div>

          {/* PHẦN CHỌN NGƯỜI ĐƯỢC XEM BÀI VIẾT */}
          <label className="cp-label" htmlFor="postVisibility"><svg className="cp-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="9" cy="7" r="3"/><path d="M2 20v-2a7 7 0 0 1 14 0v2M17 4a3 3 0 0 1 0 6m1 4a5 5 0 0 1 4 5"/></svg>
            {t("postAudience")}
          </label>

          <select
            id="postVisibility"
            className="post-visibility-select"
            value={visibility}
            onChange={(event) =>
              setVisibility(
                event.target.value as PostVisibility
              )
            }
          >
            <option value="public">{t("publicAudience")}</option>
            <option value="friends">{t("friendsAudience")}</option>
            <option value="private">{t("privateAudience")}</option>
          </select>

          <div className="cp-label"><svg className="cp-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="8" cy="8" r="1.5"/><path d="m3 17 6-6 4 4 3-3 5 5"/></svg>{t("images")}</div>
          <div className="cp-media">

          <label
            className="choose-post-images cp-upload"
            hidden={previewUrls.length >= 5}
            htmlFor="postImages"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true"><path d="M14 19H4a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h3l2-3h6l2 3h3a2 2 0 0 1 2 2v5"/><circle cx="12" cy="11" r="4"/><path d="M19 14v8m-4-4h8"/></svg><span>{t("chooseImages")}</span><small>{t("imageHint")}</small>
          </label>

          <input
            id="postImages"
            className="post-images-input"
            type="file"
            accept="image/jpeg,image/png,image/webp"
            multiple
            onChange={handleImageChange}
          />



          {previewUrls.length > 0 && (
            <div className="post-image-previews">
              {previewUrls.map((url, index) => (
                <div
                  className="post-image-preview"
                  key={url}
                >
                  <img
                    src={url}
                    alt={t("selectedImage", { number: index + 1 })}
                  />

                  <button
                    type="button"
                    aria-label={language === "vi" ? `Xóa ảnh ${index + 1}` : `Remove image ${index + 1}`}
                    onClick={() =>
                      removeImage(index)
                    }
                  >{ui("×")}                  </button>
                </div>
              ))}
            </div>
          )}

          </div>

          {message && (
            <div className="post-modal-message">
              {"key" in message ? t(message.key) : <TranslatedText ui text={message.text} />}
            </div>
          )}

          <button
            className="submit-post-button"
            type="submit"
            disabled={
              isPosting || (!content.trim() && !location.trim() && selectedImages.length === 0)
            }
          >
            <svg className="cp-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="m22 2-7 20-4-9-9-4 20-7ZM11 13 22 2"/></svg>{isPosting
              ? t("publishing")
              : t("publish")}
          </button>
        </form>
      </div>
    </div>
  );
}

export default CreatePostModal;
