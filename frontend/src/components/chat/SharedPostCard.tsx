import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import axiosClient from "../../api/axiosClient";
import { useLanguage } from "../../contexts/LanguageContext";
import "../../styles/postShare.css";
interface Preview { content: string; imageUrls: string[]; author: { fullName: string } | null }
export default function SharedPostCard({ postId, photoId }: { postId: string; photoId?:string|undefined }) {
  const { language } = useLanguage();
  const [post, setPost] = useState<Preview | null>(null);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    let active = true; setLoading(true); setPost(null);
    axiosClient.get<{ post: Preview }>(`/posts/${postId}/shared-preview`)
      .then(async ({data})=>{
        if(photoId){const result=await axiosClient.get<{photos:{id:string;url:string}[]}>(`/posts/${postId}/photos`);const photo=result.data.photos.find(p=>p.id===photoId);if(!photo)return;data.post.imageUrls=[photo.url];}
        if(active)setPost(data.post);
      })
      .catch(() => undefined).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [postId,photoId]);
  if (!post) return <span>{loading ? "..." : language === "vi" ? "B\u00e0i vi\u1ebft kh\u00f4ng c\u00f2n kh\u1ea3 d\u1ee5ng" : "Post unavailable"}</span>;
  return <Link className="chat-shared-post" to={`/home?post=${encodeURIComponent(postId)}${photoId?`&photo=${encodeURIComponent(photoId)}`:""}`} onClick={event => event.stopPropagation()}>
    <strong>{post.author?.fullName}</strong><p>{post.content.slice(0, 160)}{post.content.length > 160 ? "?" : ""}</p>
    {post.imageUrls[0] && <img src={post.imageUrls[0]} alt=""/>}
  </Link>;
}
