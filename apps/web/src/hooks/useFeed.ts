import { nextPoll, operational, reconnectDelay, requiresEvidence } from "./feedSchedule";
import { useCallback, useEffect, useRef, useState } from "react";
import type { FallbackTier, NormalizedFeed } from "@nst/shared";

export interface FeedState<T> {
  /** Clock anchor for ageMinutes; persisted so offline reloads keep ageing. */
  ageUpdatedAt: number;
  data: T[];
  ageMinutes: number;
  fallbackTier: FallbackTier | "loading";
  loadedAt: string | null;
  error: string | null;
  /** Upstream `meta.note` — explains *why* a feed is degraded (e.g. "Missing
   *  AISSTREAM_TOKEN"). Surfaced in the UI so a dead toggle is never silent. */
  note?: string;
  source?: string;
  excludedStationCount?: number;
  retained?: boolean;
}

const STORAGE_PREFIX = "nst:feed:";
const MAX_CACHE_AGE_MS = 24 * 60 * 60 * 1000;
const UNAVAILABLE_AFTER_FAILS = 3;
// Cold feeds may need a direct-provider timeout followed by a relay request.
// The first poll allows 25 s per attempt; warm polls use 10 s.
const REQUEST_TIMEOUT_MS = 10_000;
const FIRST_REQUEST_TIMEOUT_MS = 25_000;
const RETRIES = 2;
const FIRST_RETRIES = 0;
// setTimeout/setInterval delays are stored as a 32-bit signed int internally;
// a delay above this clamps to ~0 in most engines, firing (and re-firing) almost
// immediately instead of waiting — a caller passing e.g. a 30-day pollMs would
// silently hammer its endpoint every tick instead of once a month.
const MAX_SAFE_INTERVAL_MS = 2_147_483_647;

function storageKey(path: string): string {
  return `${STORAGE_PREFIX}${path.endsWith("/api/water/ews") ? "v2:" : ""}${path}`;
}

export function readLocal<T>(path: string, maxEvidenceAgeMs?: number): FeedState<T> | null {
  try {
    const raw = typeof window !== "undefined" ? window.localStorage.getItem(storageKey(path)) : null;
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { state: FeedState<T>; savedAt: number };
    const { state, savedAt } = parsed;
    const now = Date.now();
    const elapsed = now - savedAt;
    const age = state?.loadedAt ? now - Date.parse(state.loadedAt) : NaN;
    const anchor = state?.ageUpdatedAt ?? savedAt;
    if (!Number.isFinite(savedAt) || elapsed < 0 || elapsed >= MAX_CACHE_AGE_MS ||
        !Number.isFinite(age) || age < -300_000 || age >= Math.min(maxEvidenceAgeMs ?? MAX_CACHE_AGE_MS, MAX_CACHE_AGE_MS) ||
        !Number.isFinite(anchor) || anchor > now || !Number.isFinite(state.ageMinutes) || state.ageMinutes < 0 ||
        !validTier(state.fallbackTier) || !Array.isArray(state.data) || (!state.data.length && requiresEvidence(path))) return null;
    return ageState({ ...state, ageUpdatedAt: anchor, fallbackTier: retainedTier(state.fallbackTier), retained: true }, now);
  } catch {
    return null;
  }
}

function validTier(tier: unknown): tier is FallbackTier {
  return typeof tier === "string" && ["live", "database", "cache", "scenario", "reference", "unavailable"].includes(tier);
}

function retainedTier(tier: FeedState<unknown>["fallbackTier"]): FeedState<unknown>["fallbackTier"] {
  // Reference/scenario data must keep its identity when persisted or degraded.
  return tier === "scenario" || tier === "reference" || tier === "unavailable" ? tier : "cache";
}

function writeLocal<T>(path: string, state: FeedState<T>): void {
  try {
    if (typeof window === "undefined") return;
    window.localStorage.setItem(storageKey(path), JSON.stringify({ state, savedAt: Date.now() }));
  } catch {}
}

const emptyInitial = <T,>(): FeedState<T> => ({
  data: [],
  ageUpdatedAt: Date.now(),
  ageMinutes: 0,
  fallbackTier: "loading",
  loadedAt: null,
  error: null,
});

/** Advance freshness without replacing the feature array or resetting source age. */
export function ageState<T>(state: FeedState<T>, now = Date.now()): FeedState<T> {
  const minutes = Math.max(0, Math.floor((now - state.ageUpdatedAt) / 60_000));
  if (!minutes || !state.loadedAt) return state;
  return { ...state, ageMinutes: state.ageMinutes + minutes, ageUpdatedAt: state.ageUpdatedAt + minutes * 60_000 };
}

class HttpError extends Error {
  constructor(public status: number, statusText: string) { super(`${status} ${statusText}`); }
}

async function fetchOnce<T>(url: string, signal: AbortSignal, timeoutMs: number): Promise<NormalizedFeed<T>> {
  const briefing = url.split("?")[0].endsWith("/api/flood/operations");
  let started: number | undefined;
  if (briefing) {
    try { started = globalThis.performance?.now?.(); } catch { /* Optional browser timing. */ }
  }
  const ctrl = new AbortController();
  let timedOut = false;
  const timeoutId = setTimeout(() => { timedOut = true; ctrl.abort(); }, timeoutMs);
  const abort = () => ctrl.abort();
  signal.addEventListener("abort", abort, { once: true });
  try {
    if (signal.aborted) ctrl.abort();
    const res = await fetch(url, { signal: ctrl.signal, cache: "no-store" });
    if (!res.ok) {
      await res.body?.cancel();
      throw new HttpError(res.status, res.statusText);
    }
    // Keep the deadline and parent cancellation attached through body consumption.
    const json = await res.json() as NormalizedFeed<T>;
    if (!Array.isArray(json?.features) || !json.meta || !Number.isFinite(json.meta.ageMinutes)
      || json.meta.ageMinutes < 0 || !validTier(json.meta.fallbackTier)
      || !Number.isFinite(Date.parse(json.meta.fetchedAt))) throw new Error("Invalid feed response");
    if (!json.features.length && requiresEvidence(url)) throw new Error(json.meta.note || "No readings returned");
    return json;
  } catch (err) {
    if (timedOut) throw new Error(`Request timed out after ${timeoutMs / 1000}s`);
    throw err;
  } finally {
    clearTimeout(timeoutId);
    signal.removeEventListener("abort", abort);
    if (started !== undefined) {
      try {
        performance.clearMeasures("flood-operations");
        performance.measure("flood-operations", { start: started, detail: { timeoutMs, timedOut } });
      } catch { /* A browser without User Timing Level 3 can still deliver the feed. */ }
    }
  }
}

function retryDelay(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const abort = () => { clearTimeout(id); reject(new DOMException("Aborted", "AbortError")); };
    const id = setTimeout(() => { signal.removeEventListener("abort", abort); resolve(); }, ms);
    signal.addEventListener("abort", abort, { once: true });
    if (signal.aborted) abort();
  });
}

export async function fetchWithRetry<T>(url: string, signal: AbortSignal, isFirstAttempt = false, requestTimeoutMs?: number, onRetry?: (message: string) => void): Promise<NormalizedFeed<T>> {
  const retries = isFirstAttempt ? FIRST_RETRIES : RETRIES;
  const timeoutMs = requestTimeoutMs != null && Number.isFinite(requestTimeoutMs) && requestTimeoutMs > 0
    ? requestTimeoutMs : isFirstAttempt ? FIRST_REQUEST_TIMEOUT_MS : REQUEST_TIMEOUT_MS;
  let lastErr: unknown;
  for (let i = 0; i <= retries; i++) {
    if (signal.aborted) throw new DOMException("Aborted", "AbortError");
    try {
      return await fetchOnce<T>(url, signal, timeoutMs);
    } catch (err) {
      if (signal.aborted) throw new DOMException("Aborted", "AbortError");
      if (err instanceof HttpError && err.status < 500) throw err;
      lastErr = err;
    }
    if (i < retries) {
      onRetry?.(lastErr instanceof Error ? lastErr.message : String(lastErr));
      // Spread simultaneous provider failures without extending the existing budget.
      await retryDelay(Math.round((600 + Math.random() * 200) * (i + 1)), signal);
    }
  }
  throw lastErr ?? new Error("Fetch failed after retries");
}

interface Reader<T> {
  interval: number;
  timeout?: number;
  notify: (state: FeedState<T>) => void;
}

// A path identifies one feature type. Share its poll, retries and clock across
// mounted views, releasing the request only when the last reader leaves.
const sessions = new Map<string, unknown>();

function createSession<T>(path: string, initial: FeedState<T>) {
  let state = initial;
  const readers = new Set<Reader<T>>();
  const interval = () => Math.min(...Array.from(readers, r => r.interval));
  const priority = () => operational(path, interval());
  let pollId: ReturnType<typeof setTimeout> | undefined;
  let active: AbortController | undefined;
  let deferred = false;
  let hidden = document.hidden;
  let reconnectPending = false;
  let failures = 0;
  let cold = true;

  function publish(next: FeedState<T>) {
    if (state === next) return;
    state = next;
    readers.forEach(reader => reader.notify(state));
  }
  function tick() { publish(ageState(state)); }
  function retain(error: string) {
    publish({ ...ageState(state), error, retained: !!state.loadedAt,
      fallbackTier: !state.loadedAt || failures >= UNAVAILABLE_AFTER_FAILS
        ? "unavailable" : retainedTier(state.fallbackTier) });
  }
  function pause() {
    clearTimeout(pollId);
    deferred = true;
    reconnectPending = false;
    active?.abort();
    active = undefined;
  }
  function offline() {
    pause();
    retain("Offline");
  }
  function schedule(delay: number) {
    clearTimeout(pollId);
    pollId = setTimeout(run, delay);
  }
  async function run() {
    if (!readers.size || active) return;
    if (navigator.onLine === false) return offline();
    if (document.hidden && !priority()) return pause();
    clearTimeout(pollId);
    deferred = false;
    reconnectPending = false;
    const ctrl = new AbortController();
    active = ctrl;
    const timeout = Math.max(...Array.from(readers, r => r.timeout ?? 0));
    try {
      const url = path + (path.includes("?") ? "&" : "?") + "_=" + Date.now();
      const json = await fetchWithRetry<T>(url, ctrl.signal, cold, timeout, error => {
        if (!ctrl.signal.aborted) retain(error);
      });
      if (ctrl.signal.aborted) return;
      const meta = json.meta;
      if (state.loadedAt && Date.parse(meta.fetchedAt) < Date.parse(state.loadedAt)) {
        throw new Error("Older feed response");
      }
      cold = false;
      failures = 0;
      const prev = ageState(state);
      const sameStamp = prev.loadedAt === meta.fetchedAt;
      const samePayload = sameStamp && !prev.retained && prev.fallbackTier === meta.fallbackTier &&
        prev.data.length === json.features.length && prev.source === meta.source && prev.note === meta.note && prev.excludedStationCount === meta.excludedStationCount &&
        (!requiresEvidence(path) || JSON.stringify(prev.data) === JSON.stringify(json.features));
      // Repeated responses must not restart the minute clock.
      const keepAge = sameStamp && prev.ageMinutes >= meta.ageMinutes;
      if (samePayload && keepAge && !prev.error) return publish(prev);
      const next: FeedState<T> = {
        ageUpdatedAt: keepAge ? prev.ageUpdatedAt : Date.now(),
        ageMinutes: keepAge ? prev.ageMinutes : meta.ageMinutes,
        data: samePayload ? prev.data : json.features,
        loadedAt: meta.fetchedAt, fallbackTier: meta.fallbackTier, error: null,
        note: meta.note, source: meta.source, excludedStationCount: meta.excludedStationCount,
      };
      if (!samePayload) writeLocal(path, next);
      publish(next);
    } catch (err) {
      if (ctrl.signal.aborted) return;
      failures++;
      retain(err instanceof Error ? err.message : String(err));
    } finally {
      if (active === ctrl) {
        active = undefined;
        schedule(nextPoll(interval(), failures, priority()));
      }
    }
  }
  function resume() {
    const returned = hidden && !document.hidden;
    hidden = document.hidden;
    tick();
    if (navigator.onLine === false) return offline();
    if (document.hidden && !priority()) return pause();
    // Operational readers may already have a poll in progress in the
    // background. Reuse it and coalesce visibility with a pending reconnect.
    if ((!deferred && !returned) || active || reconnectPending) return;
    deferred = false;
    reconnectPending = true;
    schedule(reconnectDelay(priority()));
  }
  window.addEventListener("offline", offline);
  window.addEventListener("online", resume);
  document.addEventListener("visibilitychange", resume);
  const ageId = setInterval(tick, 60_000);
  function dispose() {
    pause();
    clearInterval(ageId);
    window.removeEventListener("offline", offline);
    window.removeEventListener("online", resume);
    document.removeEventListener("visibilitychange", resume);
  }
  return { readers, run, dispose, resume, snapshot: () => state };
}

export function subscribeFeed<T>(path: string, initial: FeedState<T>, reader: Reader<T>, maxLocalEvidenceAgeMs?: number) {
  const key = JSON.stringify([path, maxLocalEvidenceAgeMs]);
  let session = sessions.get(key) as ReturnType<typeof createSession<T>> | undefined;
  if (!session) {
    session = createSession(path, initial);
    sessions.set(key, session);
  }
  const { readers, run, dispose, resume, snapshot } = session;
  const faster = reader.interval < Math.min(...Array.from(readers, r => r.interval));
  readers.add(reader);
  reader.notify(snapshot());
  if (faster) void run();
  return {
    refetch: run,
    unsubscribe() {
      if (!readers.delete(reader)) return;
      if (!readers.size) {
        dispose();
        sessions.delete(key);
      } else resume();
    },
  };
}

export function useFeed<T>(path: string, pollMs: number, requestTimeoutMs?: number, maxLocalEvidenceAgeMs?: number): FeedState<T> & { refetch: () => void } {
  const initial = () => ({ path, maxLocalEvidenceAgeMs, state: (path && readLocal<T>(path, maxLocalEvidenceAgeMs)) || emptyInitial<T>() });
  const [view, setView] = useState(initial);
  // Never render the previous path's payload, even for one frame.
  if (view.path !== path || view.maxLocalEvidenceAgeMs !== maxLocalEvidenceAgeMs) setView(initial());
  const runRef = useRef<(() => void) | null>(null);
  useEffect(() => {
    if (!path) return;
    const subscription = subscribeFeed(path, view.state, {
      interval: Number.isFinite(pollMs) && pollMs > 0 ? Math.min(pollMs, MAX_SAFE_INTERVAL_MS) : 60_000,
      timeout: requestTimeoutMs,
      notify: state => setView({ path, maxLocalEvidenceAgeMs, state }),
    }, maxLocalEvidenceAgeMs);
    runRef.current = subscription.refetch;
    return () => {
      runRef.current = null;
      subscription.unsubscribe();
    };
  }, [path, pollMs, requestTimeoutMs, maxLocalEvidenceAgeMs]);
  const refetch = useCallback(() => runRef.current?.(), []);
  return { ...view.state, refetch };
}
