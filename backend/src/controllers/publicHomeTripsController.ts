import type {Response} from 'express';
import type {AuthRequest} from '../middlewares/authMiddleware.js';
import Trip from '../models/Trip.js';
import User from '../models/User.js';

// Independent public feed: never include private/inactive trips or inactive owners.
export const getPublicHomeTrips=async(req:AuthRequest,res:Response)=>{
  if(!req.user?.userId)return res.status(401).json({success:false,message:'Bạn chưa đăng nhập'});
  const raw=Number(req.query.page??1);
  if(!Number.isSafeInteger(raw)||raw<1||raw>10000)return res.status(400).json({success:false,message:'Trang không hợp lệ'});
  const size=20;
  try{
    const owners=await User.distinct('_id',{isActive:true});
    const trips=await Trip.find({isActive:true,visibility:'public',owner:{$in:owners}})
      .select('title destination startDate endDate budget coverImageUrl imageUrls owner members status visibility isLookingForCompanions maxMembers createdAt updatedAt')
      .populate({path:'owner',select:'fullName avatarUrl',match:{isActive:true}})
      .populate('members','fullName avatarUrl')
      .sort({createdAt:-1,_id:-1}).skip((raw-1)*size).limit(size+1);
    return res.status(200).json({success:true,trips:trips.slice(0,size).filter(t=>t.owner!=null),hasMore:trips.length>size});
  }catch(error){console.error('Lỗi lấy chuyến đi công khai:',error);return res.status(500).json({success:false,message:'Không thể tải chuyến đi công khai'});}
};
