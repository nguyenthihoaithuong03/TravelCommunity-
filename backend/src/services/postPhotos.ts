import { createHash } from "node:crypto";
export const photoIdFor = (postId: string, url: string) => createHash("sha256").update(`${postId}\0${url}`).digest("hex").slice(0,24);
export const hasPostPhoto = (post: { _id: unknown; imageUrls?: string[] }, photoId: string) =>
 (post.imageUrls ?? []).some(url => photoIdFor(String(post._id), url) === photoId);
