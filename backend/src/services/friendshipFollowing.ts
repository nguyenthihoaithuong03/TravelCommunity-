import Friendship, { createFriendPairKey } from "../models/Friendship.js";
import User from "../models/User.js";

// Legacy User.followers/following remain stored, but Friendship is authoritative.
export async function getFriendshipFollowIds(userId: string) {
  const rows = await Friendship.find({ status: { $in: ["pending", "accepted"] },
    $or: [{ requester: userId }, { recipient: userId }] }).select("requester recipient status").lean();
  const friends = new Set<string>();
  const followers = new Set<string>();
  const following = new Set<string>();
  for (const row of rows) {
    const outgoing = row.requester.toString() === userId;
    const other = (outgoing ? row.recipient : row.requester).toString();
    if (other === userId) continue;
    if (row.status === "accepted" || outgoing) following.add(other);
    if (row.status === "accepted") friends.add(other);
    if (row.status === "pending" && !outgoing) followers.add(other);
  }
  const active = new Set((await User.find({ _id: { $in: [...followers, ...following] }, isActive: true })
    .select("_id").lean()).map(user => user._id.toString()));
  return { friends: [...friends].filter(id => active.has(id)), followers: [...followers].filter(id => active.has(id)), following: [...following].filter(id => active.has(id)) };
}

export async function followsThroughFriendship(followerId: string, targetId: string) {
  return Boolean(await Friendship.exists({ pairKey: createFriendPairKey(followerId, targetId),
    $or: [{ status: "accepted" }, { status: "pending", requester: followerId, recipient: targetId }] }));
}
