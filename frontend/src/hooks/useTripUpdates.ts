import { useEffect, useState } from "react";
import socketClient from "../socketClient";

// Invalidates REST data without owning or disconnecting the shared socket.
export function useTripUpdates(tripId?: string) {
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const invalidate = () => {
      if (!timer) timer = setTimeout(() => { timer = undefined; setRevision(current => current + 1); }, 100);
    };
    const handleTripUpdated = (payload: { tripId?: string; change?: string } | null) => {
      if (typeof payload?.tripId !== "string" || typeof payload.change !== "string") return;
      if (!tripId || payload.tripId === tripId) invalidate();
    };
    const onConnect = invalidate;
    if (!tripId) socketClient.on("trip-list-updated", invalidate);
    socketClient.on("connect", onConnect);
    socketClient.on("trip-updated", handleTripUpdated);
    return () => { if (timer) clearTimeout(timer); socketClient.off("trip-list-updated", invalidate); socketClient.off("connect", onConnect); socketClient.off("trip-updated", handleTripUpdated); };
  }, [tripId]);
  return revision;
}
