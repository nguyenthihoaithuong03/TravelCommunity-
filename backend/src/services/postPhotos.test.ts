import { test, mock } from "node:test";
import assert from "node:assert/strict";
import { photoIdFor, hasPostPhoto } from "./postPhotos.js";
import { postPhotos } from "../controllers/postPhotoController.js";
import Post from "../models/Post.js";
import PostPhoto from "../models/PostPhoto.js";
import Comment from "../models/Comment.js";
import User from "../models/User.js";
import Friendship from "../models/Friendship.js";
import Trip from "../models/Trip.js";
import type { AuthRequest } from "../middlewares/authMiddleware.js";
import type { Response } from "express";
const postId="111111111111111111111111", userId="222222222222222222222222";
test("legacy URL identity survives reordering, is scoped to post and rejects removed images",()=>{
 const urls=["https://images.test/a.jpg","https://images.test/b.jpg"],id=photoIdFor(postId,urls[0]!);
 assert.equal(hasPostPhoto({_id:postId,imageUrls:[...urls].reverse()},id),true);
 assert.equal(hasPostPhoto({_id:postId,imageUrls:[urls[1]!]},id),false);
 assert.notEqual(id,photoIdFor(userId,urls[0]!));
});
test("photo API isolates reactions/counts, repeated desired like is idempotent, protects private and removed images",async()=>{
 const urls=["https://images.test/a.jpg","https://images.test/b.jpg"],ids=urls.map(url=>photoIdFor(postId,url));
 const records=new Map<string,{_id:string;likes:string[];sharesCount:number}>();let visible=true;let writes=0;
 mock.method(User,"distinct",async()=>[userId]);mock.method(Trip,"distinct",async()=>[]);
 mock.method(Friendship,"find",()=>({select:async()=>[]}));
 mock.method(Post,"findOne",async()=>visible?{_id:postId,imageUrls:urls}:null);
 mock.method(PostPhoto,"find",()=>({lean:async()=>[...records.values()]}));
 mock.method(PostPhoto,"updateOne",async(filter:any,update:any)=>{
  writes++;let item=records.get(filter._id);if(!item){item={_id:filter._id,likes:[],sharesCount:0};records.set(filter._id,item);}
  if(update.$addToSet)item.likes=[...new Set([...item.likes,String(update.$addToSet.likes)])];
  if(update.$pull)item.likes=item.likes.filter(id=>id!==String(update.$pull.likes));
 });
 mock.method(Comment,"countDocuments",async(filter:any)=>filter.photoId===ids[0]?2:0);
 const call=async(method:string,photoId?:string,liked?:boolean)=>{
  let status=200;let body:any;
  const res={status:(value:number)=>{status=value;return res;},json:(value:any)=>{body=value;return res;}};
  await postPhotos({method,params:{postId,photoId},body:{liked},user:{userId}} as unknown as AuthRequest,res as unknown as Response);
  return {status,body};
 };
 try{
  await call("PUT",ids[0],true);const liked=await call("PUT",ids[0],true);
  assert.equal(liked.body.photos[0].likesCount,1);assert.equal(liked.body.photos[1].likesCount,0);
  assert.equal(liked.body.photos[0].commentsCount,2);assert.equal(liked.body.photos[1].commentsCount,0);
  assert.equal((await call("GET")).body.photos[0].isLiked,true);
  assert.equal((await call("PUT",ids[0],false)).body.photos[0].likesCount,0);
  const before=writes;assert.equal((await call("PUT","removed",true)).status,404);assert.equal(writes,before);
  visible=false;assert.equal((await call("GET")).status,403);assert.equal((await call("PUT",ids[0],true)).status,403);assert.equal(writes,before);
 }finally{mock.restoreAll();}
});

test("comment listing scopes roots/replies/counts to photo; legacy post comments remain separate", async()=>{
 const {getPostComments}=await import("../controllers/commentController.js");
 const url="https://images.test/a.jpg",photoId=photoIdFor(postId,url);const filters:any[]=[];
 mock.method(User,"distinct",async()=>[userId]);mock.method(Trip,"distinct",async()=>[]);
 mock.method(Friendship,"find",()=>({select:async()=>[]}));
 mock.method(Post,"findOne",()=>({select:async()=>({_id:postId,imageUrls:[url],author:userId})}));
 mock.method(Comment,"find",(filter:any)=>{filters.push(filter);return {populate:()=>({sort:()=>Object.assign(Promise.resolve([]),{limit:async()=>[]})})};});
 mock.method(Comment,"countDocuments",async(filter:any)=>{filters.push(filter);return 0;});
 const res={status:(_value:number)=>res,json:(value:any)=>value};
 try{
  await getPostComments({params:{postId},query:{photoId},user:{userId}} as unknown as AuthRequest,res as unknown as Response);
  assert.equal(filters.length,3);assert.ok(filters.every(filter=>filter.photoId===photoId));filters.length=0;
  await getPostComments({params:{postId},query:{},user:{userId}} as unknown as AuthRequest,res as unknown as Response);
  assert.equal(filters.length,3);assert.ok(filters.every(filter=>filter.photoId===null));
 }finally{mock.restoreAll();}
});
test("reply cannot attach to another photo or parent post comment",async()=>{
 const {createComment}=await import("../controllers/commentController.js");
 const url="https://images.test/a.jpg",photoId=photoIdFor(postId,url);let filter:any,status=200;
 mock.method(User,"distinct",async()=>[userId]);mock.method(Trip,"distinct",async()=>[]);
 mock.method(Friendship,"find",()=>({select:async()=>[]}));
 mock.method(Post,"findOne",()=>({select:async()=>({_id:postId,imageUrls:[url],author:userId})}));
 mock.method(Comment,"findOne",(value:any)=>{filter=value;return {select:async()=>null};});
 const res={status:(value:number)=>{status=value;return res;},json:(_value:any)=>res};
 try{
  await createComment({params:{postId},body:{photoId,content:"reply",parentCommentId:"333333333333333333333333"},user:{userId}} as unknown as AuthRequest,res as unknown as Response);
  assert.equal(status,404);assert.equal(filter.photoId,photoId);assert.equal(String(filter.post),postId);
 }finally{mock.restoreAll();}
});

test("chat share increments only photo count once and preserves photo target on retry",async()=>{
 const {sendMessage}=await import("../controllers/messageController.js");
 const {default:mongoose}=await import("mongoose");
 const {default:Conversation}=await import("../models/Conversation.js");
 const {default:Message}=await import("../models/Message.js");
 const url="https://images.test/a.jpg",photoId=photoIdFor(postId,url),recipient="333333333333333333333333";
 let count=0,postIncrement=-1,saved:any=null;
 const conversation={participants:[new mongoose.Types.ObjectId(userId),new mongoose.Types.ObjectId(recipient)],status:"pending",save:async()=>{},lastMessageText:"",lastMessageAt:null};
 mock.method(User,"findById",()=>({select:async()=>({isActive:true,blockedUsers:[],allowMessagesFrom:"everyone"})}));
 mock.method(User,"distinct",async()=>[userId,recipient]);mock.method(Trip,"distinct",async()=>[]);
 mock.method(Friendship,"find",()=>({select:async()=>[]}));
 mock.method(Conversation,"findById",async()=>conversation);mock.method(Conversation,"findOneAndUpdate",async()=>conversation);
 mock.method(Post,"findOne",()=>({select:async()=>({_id:postId,imageUrls:[url]})}));
 mock.method(Post,"findOneAndUpdate",async(_f:any,u:any)=>{postIncrement=u.$inc.sharesCount;return {_id:postId,imageUrls:[url],sharesCount:19};});
 mock.method(PostPhoto,"findOneAndUpdate",async()=>({sharesCount:++count}));
 mock.method(PostPhoto,"findById",()=>({select:()=>({session:async()=>({sharesCount:count})})}));
 mock.method(Message,"findOne",()=>({session:async()=>saved}));
 mock.method(Message,"create",async(items:any[])=>{saved={...items[0],createdAt:new Date(),populate:async()=>{}};return [saved];});
 mock.method(mongoose.connection,"transaction",async(callback:any)=>callback({}));
 const call=async()=>{let status=200,body:any;const res={status:(value:number)=>{status=value;return res;},json:(value:any)=>{body=value;return res;}};
 await sendMessage({params:{conversationId:"444444444444444444444444"},body:{sharedPost:postId,sharedPhoto:photoId,shareRequestId:"request-1234567890123456"},user:{userId},app:{get:()=>undefined}} as unknown as AuthRequest,res as unknown as Response);return {status,body};};
 try{const first=await call();assert.equal(first.status,201);assert.equal(first.body.sharesCount,1);assert.equal(postIncrement,0);assert.equal(saved.sharedPhoto,photoId);assert.equal(conversation.status,"pending");
 const retry=await call();assert.equal(retry.status,200);assert.equal(count,1);assert.equal(retry.body.message.sharedPhoto,photoId);
 }finally{mock.restoreAll();}
});
