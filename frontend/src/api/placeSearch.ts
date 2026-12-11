import axiosClient from "./axiosClient";

// Reuse existing map searches, but serialize/cache public geocoding on the server.
export async function fetchPlaceResource(url: string, options: RequestInit = {}): Promise<Response> {
  const parsed = new URL(url, window.location.origin);
  if (parsed.hostname !== "nominatim.openstreetmap.org") return window.fetch(url, options);
  const response = await axiosClient.get("/places/search", {
    params: Object.fromEntries(parsed.searchParams),
    ...(options.signal ? { signal: options.signal } : {}),
  });
  return new Response(JSON.stringify(response.data), { status: response.status, headers: { "Content-Type": "application/json" } });
}
