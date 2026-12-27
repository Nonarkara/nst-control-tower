interface FloodSnapshotCache {
  match(request: Request): Promise<Response | undefined>;
  put(request: Request, response: Response): Promise<void>;
}

let localCache: FloodSnapshotCache | undefined;

/** In Studio Node development the two flood snapshot keys have no Worker Cache API. */
export function enableLocalFloodSnapshots(): void {
  // Store a consumed body, not a growing chain of unread stream clones.
  const snapshots = new Map<string, { bytes: ArrayBuffer; init: ResponseInit }>();
  localCache = {
    async match(request) {
      const saved = snapshots.get(request.url);
      return saved && new Response(saved.bytes, saved.init);
    },
    async put(request, response) {
      const init = { status: response.status, statusText: response.statusText, headers: new Headers(response.headers) };
      const bytes = await response.arrayBuffer();
      snapshots.set(request.url, { bytes, init });
    },
  };
}

/** The relay and DWR readers validate source clocks and enforce their own retention. */
export function floodSnapshotCache(): FloodSnapshotCache | undefined {
  return (globalThis as { caches?: { default?: FloodSnapshotCache } }).caches?.default ?? localCache;
}
