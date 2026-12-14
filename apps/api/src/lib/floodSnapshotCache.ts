interface FloodSnapshotCache {
  match(request: Request): Promise<Response | undefined>;
  put(request: Request, response: Response): Promise<void>;
}

let localCache: FloodSnapshotCache | undefined;

/** In Studio Node development the two flood snapshot keys have no Worker Cache API. */
export function enableLocalFloodSnapshots(): void {
  const snapshots = new Map<string, Response>();
  localCache = {
    async match(request) { return snapshots.get(request.url)?.clone(); },
    async put(request, response) { snapshots.set(request.url, response.clone()); },
  };
}

/** The relay and DWR readers validate source clocks and enforce their own retention. */
export function floodSnapshotCache(): FloodSnapshotCache | undefined {
  return (globalThis as { caches?: { default?: FloodSnapshotCache } }).caches?.default ?? localCache;
}
