import '../styles/tripImagePicker.css';
import { useEffect, useState } from "react";
import { useLanguage } from "../contexts/LanguageContext";

export function tripUploadBody(payload: object, files: File[], retainedImageUrls?: string[]) {
  const body = new FormData();
  body.append("payload", JSON.stringify({ ...payload, ...(retainedImageUrls !== undefined ? { retainedImageUrls } : {}) }));
  files.forEach(file => body.append("images", file));
  return body;
}
export default function TripImagePicker({ files, onFiles, existing = [], onExisting, disabled = false }: {
  files: File[]; onFiles: (files: File[]) => void; existing?: string[]; onExisting?: (urls: string[]) => void; disabled?: boolean;
}) {
  const { language } = useLanguage();
  const vi = language === "vi";
  const [error, setError] = useState("");
  const [previews, setPreviews] = useState<string[]>([]);
  useEffect(() => {
    const urls = files.map(file => URL.createObjectURL(file)); setPreviews(urls);
    return () => urls.forEach(url => URL.revokeObjectURL(url));
  }, [files]);
  return <fieldset disabled={disabled} className="tc-trip-image-picker">
    <legend>{vi ? "\u1ea2nh chuy\u1ebfn \u0111i" : "Trip photos"}</legend>
    <p>{vi ? "T\u1ed1i \u0111a 5 \u1ea3nh JPG/PNG/WebP, m\u1ed7i \u1ea3nh t\u1ed1i \u0111a 5MB. \u1ea2nh \u0111\u1ea7u ti\u00ean l\u00e0 \u1ea3nh b\u00eca." : "Up to 5 JPG/PNG/WebP images, 5MB each. The first image is the cover."}</p>
    <label className="tc-trip-upload"><span aria-hidden="true">＋</span><span>{vi ? "Chọn ảnh chuyến đi" : "Choose trip photos"}</span><input type="file" accept="image/jpeg,image/png,image/webp" multiple aria-label={vi ? "Chọn ảnh chuyến đi" : "Choose trip photos"} style={{ maxWidth: "100%" }} onChange={event => {
      const added = Array.from(event.target.files || []); event.target.value = "";
      if (added.some(file => !["image/jpeg", "image/png", "image/webp"].includes(file.type))) { setError(vi ? "Ch\u1ec9 ch\u1ea5p nh\u1eadn JPG, PNG ho\u1eb7c WebP." : "Only JPG, PNG or WebP are allowed."); return; }
      if (added.some(file => file.size > 5 * 1024 * 1024)) { setError(vi ? "M\u1ed7i \u1ea3nh t\u1ed1i \u0111a 5MB." : "Each image must be at most 5MB."); return; }
      if (existing.length + files.length + added.length > 5) { setError(vi ? "Ch\u1ec9 ch\u1ecdn t\u1ed1i \u0111a 5 \u1ea3nh." : "Select at most 5 images."); return; }
      setError(""); onFiles([...files, ...added]);
    }} /></label>
    {error && <p role="alert">{error}</p>}
    <div className="tc-trip-previews">
      {[...existing, ...previews].map((url, index) => <div key={`${url}-${index}`} className="tc-trip-thumbnail">
        <img src={url} alt={vi ? `\u1ea2nh ${index + 1}` : `Photo ${index + 1}`}  />
        <button className="tc-trip-remove" aria-label={vi ? `Xóa ảnh ${index+1}` : `Remove photo ${index+1}`} type="button" onClick={() => { setError(""); if (index < existing.length) onExisting?.(existing.filter((_, i) => i !== index)); else onFiles(files.filter((_, i) => i !== index - existing.length)); }}><svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"/></svg></button>
      </div>)}
    </div>
  </fieldset>;
}
