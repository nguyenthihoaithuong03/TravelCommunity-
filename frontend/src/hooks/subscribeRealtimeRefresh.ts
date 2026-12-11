import socketClient from "../socketClient";

// Coalesce bursts and serialize REST refreshes, without owning the socket.
export function subscribeRealtimeRefresh(events: string[], refresh: () => void | Promise<void>) {
  let disposed = false;
  let running = false;
  let queued = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const run = async () => {
    if (disposed || running) return;
    running = true;
    try {
      do {
        queued = false;
        try { await refresh(); } catch { /* Keep existing data; the next event can retry. */ }
      } while (queued && !disposed);
    } finally { running = false; }
  };
  const schedule = () => {
    queued = true;
    if (timer || running || disposed) return;
    timer = setTimeout(() => { timer = undefined; void run(); }, 100);
  };
  const names = [...new Set([...events, "connect"])];
  names.forEach(name => socketClient.on(name, schedule));
  return () => {
    disposed = true;
    if (timer) clearTimeout(timer);
    names.forEach(name => socketClient.off(name, schedule));
  };
}
