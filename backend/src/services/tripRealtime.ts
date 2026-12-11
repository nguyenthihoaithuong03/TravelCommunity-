import Trip from "../models/Trip.js";
import TripInvitation from "../models/TripInvitation.js";
import { getSocketIO } from "../config/socket.js";

export const emitTripUpdated = async (tripId: string, change: string, affectedUsers: string[]) => {
  try {
    const trip = await Trip.findById(tripId).select("owner members");
    const pending = await TripInvitation.find({ trip: tripId, status: "pending" }).select("sender recipient");
    const users = new Set(affectedUsers);
    if (trip) {
      users.add(trip.owner.toString());
      trip.members.forEach((id) => users.add(id.toString()));
    }
    pending.forEach((request) => {
      users.add(request.sender.toString());
      users.add(request.recipient.toString());
    });
    if (users.size) getSocketIO()?.to([...users].map((id) => `user:${id}`)).emit("trip-updated", { tripId, change });
    // List invalidation carries no private trip ID/content. REST applies visibility.
    const io = getSocketIO();
    const rooms = io ? [...io.sockets.adapter.rooms.keys()].filter(room => room.startsWith("user:")) : [];
    if (rooms.length) io?.to(rooms).emit("trip-list-updated");
  } catch (error: unknown) {
    // Realtime delivery must not change the result of a committed operation.
    console.error("Cannot emit trip update:", error);
  }
};
