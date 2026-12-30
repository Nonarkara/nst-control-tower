import { AsyncLocalStorage } from "node:async_hooks";

const refreshLifetime = new AsyncLocalStorage<(promise: Promise<unknown>) => void>();

/** Keep each background refresh attached to the Worker request that started it. */
export function withCacheLifetime<T>(waitUntil: (promise: Promise<unknown>) => void, work: () => T): T {
  return refreshLifetime.run(waitUntil, work);
}

/** Attach optional refresh/cache work to this request's lifetime, never another request. */
export async function finishBackgroundWork(work: Promise<unknown>, waitWithoutContext = true): Promise<void> {
  const waitUntil = refreshLifetime.getStore();
  if (waitUntil) waitUntil(work);
  else if (waitWithoutContext) await work;
}

// Per-isolate in-memory cache with TTL + promise dedup.
// In Cloudflare Workers, this lives for the lifetime of the isolate (minutes
// to hours per region). On cold start it's empty — adapters refetch.

interface CacheEntry<T> {
  data: T;
  expiresAt: number;
}

const MAX_ENTRIES = 200;
// How long a FAILED result may be cached.
//
// Adapters signal "the upstream gave us nothing usable" by RETURNING a
// NormalizedFeed with `unavailable`/`scenario` tier and no features, rather
// than throwing. Without this cap, a brief upstream wobble during a cold
// start would leave /api/weather, /api/air-quality, /api/datago/* etc.
// serving an empty payload for the adapter's full TTL (30 min – 1 h),
// which reads to a user as "this town has no weather" rather than "we
// could not reach the source just now".
//
// 60 s is long enough to stop a request flood hammering a downed upstream,
// short enough that the panel recovers on its own within a minute.
const FAILURE_RETRY_SECONDS = 60;

// When a background stale-while-revalidate refresh fails, we re-cache the
// stale data with this SHORT cooldown instead of the full staleTtlSeconds.
// Otherwise a permanently broken upstream (decommissioned endpoint, revoked
// key) would re-stamp the same stale entry with a fresh ~24h expiry on every
// failed attempt, and the outage becomes invisible (fast-path cache hit,
// no error, no retry) for up to a full day, repeating forever.
const STALE_REFRESH_RETRY_COOLDOWN_MS = 60_000;
// Safety net for any compute() that hangs forever (seen in production: a
// Promise.all of two upstream fetches never settled inside a Cloudflare
// Workers isolate even though each individual fetch has its own 25s
// AbortController timeout in common.ts — cause unconfirmed, but a cold-start
// caller must never be left hanging indefinitely regardless of why).
const COMPUTE_TIMEOUT_MS = 60_000;
// Map iteration order = insertion order, and `Map.set()` on an EXISTING key
// does NOT move it. We rely on that for LRU: every read and every write
// deletes-then-re-inserts the key so it always lands at the "newest" end.
// That makes `store.keys()` order genuinely oldest-used → newest-used, so
// evictIfNeeded() below can just delete from the front.
const store = new Map<string, CacheEntry<unknown>>();
const pending = new Map<string, Promise<unknown>>();

/** Move `key` to the "most recently used" end of the store, if present. */
function touch(key: string): void {
  const entry = store.get(key);
  if (entry === undefined) return;
  store.delete(key);
  store.set(key, entry);
}

function evictIfNeeded() {
  if (store.size < MAX_ENTRIES) return;
  const toDelete = store.size - MAX_ENTRIES + 1;
  let i = 0;
  for (const key of store.keys()) {
    if (i >= toDelete) break;
    store.delete(key);
    i++;
  }
}

/** Duck-typed: is this value a NormalizedFeed that represents a failure? */
function isFailedFeed(v: unknown): boolean {
  if (!v || typeof v !== "object") return false;
  const meta = (v as { meta?: { fallbackTier?: string } }).meta;
  const features = (v as { features?: unknown }).features;
  if (!meta || !Array.isArray(features)) return false;
  const failed = meta.fallbackTier === "unavailable" || meta.fallbackTier === "scenario";
  return failed && features.length === 0;
}

/** TTL to actually use for a computed value — short if it failed. */
function effectiveTtl(value: unknown, ttlSeconds: number): number {
  return isFailedFeed(value) ? Math.min(FAILURE_RETRY_SECONDS, ttlSeconds) : ttlSeconds;
}

/** True when this isolate holds ANY entry for the key, expired or not. */
export function hasCacheEntry<T = unknown>(key: string, canRetain?: (value: T) => boolean): boolean {
  const entry = store.get(key);
  if (entry && canRetain && !canRetain(entry.data as T)) {
    store.delete(key);
    return false;
  }
  return entry !== undefined;
}

/** Inspect retained evidence without renewing its TTL. */
export function peekCache<T>(key: string): T | undefined {
  return store.get(key)?.data as T | undefined;
}

export function setCache<T>(key: string, data: T, ttlSeconds: number): void {
  // A write to an existing key counts as a "use" — drop the old slot first
  // so the re-insert below lands at the MRU end instead of staying put.
  store.delete(key);
  evictIfNeeded();
  store.set(key, { data, expiresAt: Date.now() + ttlSeconds * 1000 });
}

// Worker timers belong to a request. If the initiating context disappears,
// a waiter must be able to expire the SAME race from its own context.
// Rejecting that race fences late writes and runs the producer cleanup once.
export class CacheDeadlineError extends Error {
  constructor() { super("Cache compute timeout"); }
}
interface Deadline { duration: number; until: number; expire: () => void }
const deadlines = new Map<string, Deadline>();

function raceAgainstHang<T>(promise: Promise<T>, key: string, ms = COMPUTE_TIMEOUT_MS): Promise<T> {
  let expire!: () => void;
  const timeout = new Promise<never>((_, reject) => {
    expire = () => reject(new CacheDeadlineError());
  });
  deadlines.set(key, { duration: ms, until: Date.now() + ms, expire });
  const timer = setTimeout(expire, ms);
  return Promise.race([promise, timeout]).finally(() => {
    clearTimeout(timer);
    deadlines.delete(key);
  });
}

async function join<T>(key: string, work: Promise<unknown>): Promise<T> {
  const deadline = deadlines.get(key);
  if (!deadline) return work as Promise<T>;
  const ms = Math.min(deadline.duration, Math.max(0, deadline.until - Date.now()));
  const timer = setTimeout(deadline.expire, ms);
  try { return await work as T; }
  finally { clearTimeout(timer); }
}

/** Share only the in-flight work. The evidence owner controls persistence. */
export function singleFlight<T>(key: string, ms: number, compute: () => Promise<T>): Promise<T> {
  const inflight = pending.get(key);
  if (inflight) return join<T>(key, inflight);
  const work = raceAgainstHang(Promise.resolve().then(compute), key, ms)
    .finally(() => { pending.delete(key); });
  pending.set(key, work);
  return work;
}

export async function cached<T>(
  key: string,
  ttlSeconds: number,
  compute: () => Promise<T>,
  timeoutMs = COMPUTE_TIMEOUT_MS,
  onDeadline?: () => T,
): Promise<T> {
  const entry = store.get(key);
  if (entry && Date.now() <= entry.expiresAt) {
    touch(key);
    return entry.data as T;
  }
  if (entry) store.delete(key);

  const inflight = pending.get(key);
  if (inflight) return join<T>(key, inflight);

  const promise = raceAgainstHang(Promise.resolve().then(compute), key, timeoutMs)
    .catch(error => {
      // Resolve a known deadline once for the whole group, so all waiters
      // share the same failure TTL and the same diagnostic reference.
      if (error instanceof CacheDeadlineError && onDeadline) return onDeadline();
      throw error;
    })
    .then((result) => {
      setCache(key, result, effectiveTtl(result, ttlSeconds));
      pending.delete(key);
      return result;
    })
    .catch((err) => {
      pending.delete(key);
      throw err;
    });

  pending.set(key, promise);
  return promise;
}

export function cacheAgeMinutes(fetchedAt: string): number {
  const t = new Date(fetchedAt).getTime();
  if (Number.isNaN(t)) return 0;
  return Math.max(0, Math.round((Date.now() - t) / 60000));
}

/**
 * Stale-tolerant variant: if compute throws, fall back to the previously
 * cached value (even if expired). Use for upstream APIs with tight rate
 * limits so the dashboard keeps showing the last known value.
 *
 * Like `cached`, it deduplicates concurrent in-flight requests via `pending`
 * so a burst of requests at cache-expiry time triggers only one upstream call.
 */
export async function cachedWithStale<T>(
  key: string,
  ttlSeconds: number,
  compute: () => Promise<T>,
  staleTtlSeconds: number = 86400,
  /** Serve an EXPIRED entry immediately and refresh in the background — for
   *  slow upstreams (e.g. the multi-candidate WRF run discovery) where
   *  pinning a request for tens of seconds behind the refresh is worse than
   *  momentarily-older data. */
  serveStaleWhileRevalidate: boolean = false,
  /** Opt-in evidence-age bound. Retry TTLs and persistence must not renew it.
   * Historical/static callers keep their existing retention policy. */
  canRetain?: (value: T) => boolean,
): Promise<T> {
  // Validate before the fresh/cooldown fast path, not only before SWR.
  hasCacheEntry(key, canRetain);
  const entry = store.get(key);
  const retained = (value: T): T => {
    if (canRetain && !canRetain(value)) {
      if (store.get(key)?.data === value) store.delete(key);
      throw new Error(`Cache retention limit exceeded for ${key}`);
    }
    return value;
  };
  if (entry && Date.now() <= entry.expiresAt) {
    touch(key);
    return retained(entry.data as T);
  }

  if (entry && serveStaleWhileRevalidate && !pending.has(key)) {
    // Kick the refresh (deduplicated via `pending`) but answer NOW.
    const refresh = raceAgainstHang(Promise.resolve().then(compute), key)
      .then((fresh) => {
        retained(fresh);
        setCache(key, fresh, effectiveTtl(fresh, ttlSeconds));
        pending.delete(key);
        return fresh;
      })
      .catch(() => {
        pending.delete(key);
        // A refresh can cross the age bound while it waits on the source.
        const stale = retained(entry.data as T);
        // Keep the stale entry alive so future reads still have it, but only
        // for a short cooldown — NOT the full staleTtlSeconds. Re-stamping
        // with staleTtlSeconds here would silently lock in a broken upstream
        // for up to a full day; a short cooldown means the next request
        // after ~60s triggers another background retry instead.
        setCache(key, stale, STALE_REFRESH_RETRY_COOLDOWN_MS / 1000);
        return stale;
      });
    pending.set(key, refresh as Promise<unknown>);
    // Node callers may have no request lifetime, and the evidence can expire
    // while this background refresh fails. Keep shared waiters rejectable
    // without leaving an unhandled rejection behind the already-sent response.
    void refresh.catch(() => undefined);
    refreshLifetime.getStore()?.(refresh);
    return retained(entry.data as T);
  }
  if (entry && serveStaleWhileRevalidate) return retained(entry.data as T); // refresh already in flight

  // Deduplicate: if a refresh is already in-flight, share it
  const inflight = pending.get(key);
  if (inflight) {
    return join<T>(key, inflight).catch(error => {
      // If the shared promise failed, return stale if available
      if (entry) return retained(entry.data as T);
      throw error; // Preserve the shared producer failure and correlation identity.
    }).then(value => retained(value as T));
  }

  const staleEntry = entry; // capture before async gap
  const promise = raceAgainstHang(Promise.resolve().then(compute), key)
    .then((fresh) => {
      retained(fresh);
      setCache(key, fresh, effectiveTtl(fresh, ttlSeconds));
      pending.delete(key);
      return fresh;
    })
    .catch((err) => {
      pending.delete(key);
      if (staleEntry) {
        const stale = retained(staleEntry.data as T);
        // Reinstate stale entry briefly so subsequent reads don't re-fail
        setCache(key, stale, Math.min(staleTtlSeconds, STALE_REFRESH_RETRY_COOLDOWN_MS / 1000));
        return stale;
      }
      throw err;
    });

  pending.set(key, promise as Promise<unknown>);
  return promise;
}

/**
 * Snapshot of the live in-memory cache, used by the Node persistence layer
 * to flush to disk. Returns a JSON-serialisable plain object.
 */
export function snapshotCache(): Record<string, { data: unknown; expiresAt: number }> {
  const out: Record<string, { data: unknown; expiresAt: number }> = {};
  const now = Date.now();
  for (const [k, v] of store.entries()) {
    if (v.expiresAt > now) out[k] = { data: v.data, expiresAt: v.expiresAt };
  }
  return out;
}
