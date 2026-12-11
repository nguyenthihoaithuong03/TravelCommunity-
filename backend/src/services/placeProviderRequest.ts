export class PlaceProviderError extends Error {
  constructor(public provider: string, public reason: string, public status?: number) {
    super(`${provider}: ${reason}${status ? ` (${status})` : ''}`);
  }
}
const blocked = new Map<string, { until: number; error: PlaceProviderError }>();
export async function placeProviderRequest(provider: string, url: string | URL, init: RequestInit, timeout: number, hasFallback: boolean, wait = (ms: number) => new Promise<void>(resolve=>setTimeout(resolve,ms))) {
const blockKey = `${provider}:${new URL(String(url)).host}`;
const block = blocked.get(blockKey);
  if (block && block.until > Date.now()) throw block.error;
  for (let attempt=1; attempt<=2; attempt++) {
    let retryAfter = 60000;
    try {
      const response = await fetch(url,{...init,signal:AbortSignal.timeout(timeout)});
      console.info('[PLACE_PROVIDER]',{provider,status:response.status,attempt});
      if (!response.ok) {
        const header=response.headers.get('retry-after');
        const delay=header ? (/^\d+$/.test(header) ? Number(header)*1000 : Date.parse(header)-Date.now()) : 0;
        if (Number.isFinite(delay)) retryAfter=Math.max(retryAfter,delay);
        throw new PlaceProviderError(provider,'http',response.status);
      }
      return await response.json() as unknown;
    } catch (cause) {
      const error=cause instanceof PlaceProviderError ? cause : new PlaceProviderError(provider,cause instanceof Error && ['TimeoutError','AbortError'].includes(cause.name) ? 'timeout' : cause instanceof SyntaxError ? 'invalid_json' : 'network');
console.warn('[PLACE_PROVIDER_ERROR]', {
  provider,
  host: new URL(String(url)).host,
  reason: error.reason,
  networkCode: cause instanceof Error && cause.cause && typeof cause.cause === 'object' && 'code' in cause.cause ? cause.cause.code : undefined,
  status: error.status,
  attempt
});
      const retryable=error.reason==='timeout' || error.reason==='network' || error.status===503 || error.status===502 || error.status===504;
if (attempt === 1 && retryable && !hasFallback && provider !== 'Overpass') {
  await wait(2000);
  continue;
}
blocked.set(blockKey, { until: Date.now() + retryAfter, error });      throw error;
    }
  }
  throw new PlaceProviderError(provider,'unavailable');
}
