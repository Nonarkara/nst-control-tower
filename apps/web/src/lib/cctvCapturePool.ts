/**
 * cctvCapturePool — a small, global scheduler that keeps CCTV wall tiles
 * filled with recent still frames grabbed via WHEP (see `whepSnapshot.ts`).
 *
 * The model is a NOC "guard tour": tiles that are on screen register interest;
 * the pool captures a single frame per camera (max `MAX_CONCURRENT` at once),
 * caches it, and re-captures on a slow refresh cadence while the tile stays in
 * view. Because each capture is short-lived (open → one frame → close), the
 * whole visible set fills within seconds and only a few WebRTC decoders ever
 * run — unlike persistent live iframes, which freeze the tab past ~4.
 *
 * State lives at module scope (like the old slot manager) so a captured frame
 * survives filter changes, scrolling, and re-renders. `useWhepFrame` is the
 * React entry point.
 */

import { useEffect, useState } from "react";
import { captureFrame, type WhepFrame } from "./whepSnapshot";

function envInt(name: string, fallback: number, min: number, max: number): number {
  const raw = (import.meta as unknown as { env?: Record<string, string | undefined> }).env?.[name];
  const n = Number(raw);
  return Number.isFinite(n) && n >= min && n <= max ? n : fallback;
}

// How many WHEP captures may run at once. Each is brief — the upstream
// handshake is ~1 s, so 6 in parallel fills a screen in well under a second
// and stays under the upstream's tolerance window.
const MAX_CONCURRENT = envInt("VITE_CCTV_MAX_CAPTURES", 6, 1, 8);
// Re-capture an in-view tile no more often than this — slow, so a filled wall
// stays quiet against the upstream.
const REFRESH_MS = 60_000;

// The upstream (MediaMTX) rate-limits hard: measured ~60 requests per window,
// then HTTP 429 with NO CORS header — so from the browser a 429 preflight
// surfaces as a CORS/"Failed to fetch" error with no status. We therefore
// pace ourselves with a client-side token bucket kept well under that ceiling
// (each capture spends ~2 requests: the preflight + the SDP POST).
const BUCKET_CAPACITY = 12; // initial burst — fills the first screen + queue
const REFILL_MS = 3_000;    // then ~20 capture-starts/min sustained (~40 req/min)
// A capture that fails FAST (before the SDP round-trip could complete) is
// almost certainly the 429-as-CORS-error. Pause ALL new starts briefly so the
// limiter recovers (measured recovery ~6s), and drain the bucket.
const FAST_FAIL_MS = 1_500;
const GLOBAL_COOLDOWN_MS = 8_000;
// Per-camera backoff after any failure, jittered so a wave of failures doesn't
// retry in lockstep and re-trip the limiter.
const CAMERA_BACKOFF_MS = 20_000;
const CAMERA_BACKOFF_JITTER_MS = 8_000;
// Scheduler cadence.
const TICK_MS = 400;
// Safety net: every N ms, reset any camera that's been stuck in backoff
// longer than this, so a sustained 429 can't lock out an entire wall.
// Without this, after a wave of failures the bucket + per-camera backoffs
// stack and the pool effectively stops cycling — only 4 cameras imaged
// after an hour, because every other camera is in 45s backoff waiting for
// the bucket to refill one token at a time.
const KICK_STUCK_MS = 90_000;

/** What a tile should show. `kind` drives the placeholder; `frame`, when
 *  present, is the still to paint (retained across capturing/error so a tile
 *  that already has an image keeps showing it while it refreshes or retries). */
export interface FrameState {
  kind: "idle" | "capturing" | "ready" | "error";
  frame?: WhepFrame;
}

interface Interest {
  whepUrl: string;
  notify: (state: FrameState) => void;
}

const interests = new Map<string, Set<Interest>>();
const frames = new Map<string, WhepFrame>();
const capturing = new Map<string, AbortController>();
const failures = new Set<string>();
const lastStartedAt = new Map<string, number>();
/** Earliest epoch-ms at which a camera may be (re)captured. */
const nextEligibleAt = new Map<string, number>();

let activeCount = 0;
let tickTimer: number | null = null;
let statsListeners: Array<() => void> = [];

// Token bucket for capture starts + a global cooldown gate.
let tokens = BUCKET_CAPACITY;
let lastRefillAt = Date.now();
let cooldownUntil = 0;

function refillTokens(now: number): void {
  if (now <= lastRefillAt) return;
  const add = Math.floor((now - lastRefillAt) / REFILL_MS);
  if (add > 0) {
    tokens = Math.min(BUCKET_CAPACITY, tokens + add);
    lastRefillAt += add * REFILL_MS;
  }
}

function currentStateFor(camId: string): FrameState {
  const frame = frames.get(camId);
  if (capturing.has(camId)) return { kind: "capturing", frame };
  if (failures.has(camId)) return { kind: "error", frame };
  if (frame) return { kind: "ready", frame };
  return { kind: "idle" };
}

function notify(camId: string, state: FrameState): void {
  const set = interests.get(camId);
  if (!set) return;
  for (const i of set) i.notify(state);
}

function notifyStats(): void {
  for (const l of statsListeners) l();
}

function ensureTicking(): void {
  if (tickTimer !== null) return;
  tickTimer = window.setInterval(tick, TICK_MS);
}

function stopTickingIfIdle(): void {
  if (interests.size === 0 && activeCount === 0 && tickTimer !== null) {
    window.clearInterval(tickTimer);
    tickTimer = null;
  }
}

function needsCapture(camId: string, now: number): boolean {
  if (capturing.has(camId)) return false;
  const eligibleAt = nextEligibleAt.get(camId) ?? 0;
  if (now < eligibleAt) return false;
  const frame = frames.get(camId);
  if (!frame) return true; // never captured
  return now - frame.capturedAt >= REFRESH_MS; // stale → refresh
}

function tick(): void {
  const now = Date.now();
  refillTokens(now);
  // Safety net: any camera that's been sitting in backoff longer than
  // KICK_STUCK_MS gets its eligibility cleared. Prevents the pool from
  // locking out cameras forever after a sustained 429 storm.
  for (const [camId, eligibleAt] of nextEligibleAt) {
    if (now - eligibleAt > KICK_STUCK_MS) {
      nextEligibleAt.delete(camId);
    }
  }
  // Global cooldown after a suspected rate-limit — hold all new starts.
  if (now < cooldownUntil) {
    stopTickingIfIdle();
    return;
  }
  // Least recently attempted first: an early camera must not starve the tail
  // when a wall takes longer than REFRESH_MS to tour.
  const queue = [...interests.keys()].sort((a, b) =>
    (lastStartedAt.get(a) ?? 0) - (lastStartedAt.get(b) ?? 0));
  for (const camId of queue) {
    if (activeCount >= MAX_CONCURRENT || tokens <= 0) break;
    const set = interests.get(camId);
    if (!set || set.size === 0) continue;
    if (!needsCapture(camId, now)) continue;
    const whepUrl = set.values().next().value?.whepUrl;
    if (!whepUrl) continue;
    tokens -= 1; // spend a start token
    startCapture(camId, whepUrl);
  }
  stopTickingIfIdle();
}

function startCapture(camId: string, whepUrl: string): void {
  const controller = new AbortController();
  capturing.set(camId, controller);
  lastStartedAt.set(camId, Date.now());
  activeCount++;
  const startedAt = Date.now();
  notify(camId, currentStateFor(camId));
  notifyStats();

  captureFrame(whepUrl, controller.signal)
    .then((frame) => {
      if (controller.signal.aborted) return;
      failures.delete(camId);
      frames.set(camId, frame);
      nextEligibleAt.set(camId, Date.now() + REFRESH_MS);
      notify(camId, { kind: "ready", frame });
    })
    .catch(() => {
      if (controller.signal.aborted) return;
      failures.add(camId);
      const now = Date.now();
      // Fast failure ⇒ almost certainly the upstream 429 (arrives as a CORS
      // error with no status). Pause everything briefly and drain the bucket
      // so we don't re-storm. Slow failures (offline camera, frame timeout)
      // only back that one camera off.
      if (now - startedAt < FAST_FAIL_MS) {
        cooldownUntil = now + GLOBAL_COOLDOWN_MS;
        tokens = 0;
      }
      const backoff = CAMERA_BACKOFF_MS + Math.random() * CAMERA_BACKOFF_JITTER_MS;
      nextEligibleAt.set(camId, now + backoff);
      notify(camId, { kind: "error", frame: frames.get(camId) });
    })
    .finally(() => {
      capturing.delete(camId);
      activeCount--;
      notifyStats();
      stopTickingIfIdle();
    });
}

function addInterest(camId: string, whepUrl: string, notifyFn: (s: FrameState) => void): () => void {
  let set = interests.get(camId);
  if (!set) {
    set = new Set();
    interests.set(camId, set);
  }
  const interest: Interest = { whepUrl, notify: notifyFn };
  set.add(interest);
  // Surface whatever we already have immediately (cached still or idle).
  notifyFn(currentStateFor(camId));
  ensureTicking();

  return () => {
    const s = interests.get(camId);
    if (!s) return;
    s.delete(interest);
    if (s.size === 0) {
      interests.delete(camId);
      capturing.get(camId)?.abort();
    }
    stopTickingIfIdle();
  };
}

/** React hook: while `active`, keep this camera's tile filled with a recent
 *  WHEP still. Returns the latest state (idle → capturing → ready, or error
 *  with the last good frame retained). */
export function useWhepFrame(camId: string, whepUrl: string | undefined, active: boolean): FrameState {
  const [snapshot, setSnapshot] = useState(() => ({ camId, whepUrl, state: currentStateFor(camId) }));

  useEffect(() => {
    if (!active || !whepUrl) {
      setSnapshot({ camId, whepUrl, state: currentStateFor(camId) });
      return;
    }
    return addInterest(camId, whepUrl, state => setSnapshot({ camId, whepUrl, state }));
  }, [camId, whepUrl, active]);

  return snapshot.camId === camId && snapshot.whepUrl === whepUrl
    ? snapshot.state : currentStateFor(camId);
}

export interface CaptureStats {
  /** Captures running right now. */
  active: number;
  /** Cap on concurrent captures. */
  cap: number;
  /** Distinct cameras with at least one captured frame. */
  imaged: number;
}

export function getCaptureStats(): CaptureStats {
  return { active: activeCount, cap: MAX_CONCURRENT, imaged: frames.size };
}

/** Latest captured still for a camera, if the guard tour has imaged it yet.
 *  Powers the CV gauge watch — analysis rides on frames the wall already
 *  captured, so the watch costs zero extra upstream requests. */
export function getCachedFrame(camId: string): WhepFrame | undefined {
  return frames.get(camId);
}

/** Ask the pool for fresh stills of specific cameras, independent of any wall
 *  tile — so computer vision works for a mayor who never opens the camera wall.
 *  Resolves when every target has a frame no older than `maxAgeMs`, or at the
 *  timeout (cameras that never answer are simply not analysed). Interest is
 *  always released, and the pool's own token bucket and backoff still apply, so
 *  this cannot hammer the upstream. */
export async function requestFrames(
  targets: ReadonlyArray<{ id: string; whepUrl: string }>,
  timeoutMs = 45_000,
  maxAgeMs = 120_000,
  signal?: AbortSignal,
): Promise<void> {
  if (targets.length === 0 || signal?.aborted) return;
  const releases = targets.map((t) => addInterest(t.id, t.whepUrl, () => {}));
  const deadline = Date.now() + timeoutMs;
  try {
    while (!signal?.aborted && Date.now() < deadline) {
      const now = Date.now();
      if (targets.every((t) => {
        const f = frames.get(t.id);
        return f != null && Number.isFinite(f.capturedAt) && f.capturedAt <= now + 5_000 && now - f.capturedAt <= maxAgeMs;
      })) return;
      await new Promise<void>(resolve => {
        const done = () => { clearTimeout(timer); signal?.removeEventListener("abort", done); resolve(); };
        const timer = setTimeout(done, 1_500);
        signal?.addEventListener("abort", done, { once: true });
        if (signal?.aborted) done();
      });
    }
  } finally {
    for (const release of releases) release();
  }
}

export function subscribeCaptureStats(listener: () => void): () => void {
  statsListeners.push(listener);
  return () => {
    statsListeners = statsListeners.filter((l) => l !== listener);
  };
}
