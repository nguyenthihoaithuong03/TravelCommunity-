import type { Response } from "express";
import mongoose from "mongoose";
import type { AuthRequest } from "../middlewares/authMiddleware.js";
import Post from "../models/Post.js";
import PostPhoto from "../models/PostPhoto.js";
import Comment from "../models/Comment.js";
import User from "../models/User.js";
import { createPostAccessFilter } from "./postController.js";
import { photoIdFor, hasPostPhoto } from "../services/postPhotos.js";
export async function postPhotos(req: AuthRequest, res: Response) {
 const userId=req.user?.userId, postId=String(req.params.postId);
 if(!userId) return res.status(401).json({message:"Authentication required"});
 if(!mongoose.isValidObjectId(postId)) return res.status(400).json({message:"Invalid post"});
 try {
  const post=await Post.findOne({_id:postId,...await createPostAccessFilter(userId)});
  if(!post) return res.status(403).json({message:"Photo unavailable"});
  const photoId=req.params.photoId ? String(req.params.photoId):null;
  if(photoId && !hasPostPhoto(post,photoId)) return res.status(404).json({message:"Photo unavailable"});
  if(req.method==='PUT'){
   if(!photoId || typeof req.body.liked!=='boolean') return res.status(400).json({message:"Invalid reaction"});
   // Idempotent intent, atomic array update: retries cannot toggle or duplicate a like.
   try { await PostPhoto.updateOne({_id:photoId},{$setOnInsert:{post:post._id}},{upsert:true}); }
   catch(error) { if((error as {code?:number}).code!==11000) throw error; }
   await PostPhoto.updateOne({_id:photoId},req.body.liked?{$addToSet:{likes:new mongoose.Types.ObjectId(userId)}}:{$pull:{likes:new mongoose.Types.ObjectId(userId)}});
  }
  const records=await PostPhoto.find({post:post._id}).lean();
  const authors=await User.distinct('_id',{isActive:true});
  const photos=await Promise.all([...new Set(post.imageUrls)].map(async url=>{
   const id=photoIdFor(postId,url), record=records.find(item=>item._id===id);
   return {id,url,likesCount:record?.likes.length??0,isLiked:record?.likes.some(id=>String(id)===userId)??false,
    commentsCount:await Comment.countDocuments({post:post._id,photoId:id,isActive:true,author:{$in:authors}}),sharesCount:record?.sharesCount??0};
  }));
  return res.json({photos});
 } catch(error){console.error("Photo interaction failed",error);return res.status(500).json({message:"Unable to load photo"});}
}
