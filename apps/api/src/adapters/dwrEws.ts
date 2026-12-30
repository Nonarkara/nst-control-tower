/**
 * DWR Early Warning System adapter — ews.dwr.go.th
 *
 * Department of Water Resources community flash-flood / landslide network.
 * No auth. A single POST returns ~2,275 stations nationwide; we filter to
 * Nakhon Si Thammarat (~86 stations), across separate catchments. District
 * membership does not establish whether runoff reaches the municipal area.
 *
 * Why this matters for NST: unlike the HII river gauges, EWS carries
 *   • an official 0-3 alert status (watch / prepare / critical), and
 *   • soil-moisture %, the precursor that primes a flash flood —
 * the highest-value, lowest-availability signal flagged by the Japan-ASEAN
 * flood roundtable (Cao et al. 2024). Endpoint surfaced via the open
 * gain9999/thaiwater skill collection.
 */

import { hasDwrClassification, isCurrentObservation, type NormalizedFeed, type EwsStation } from "@nst/shared";
import { cacheAgeMinutes, finishBackgroundWork, peekCache, setCache, singleFlight } from "../lib/cache.js";
import { DWR_RETENTION_SECONDS, reconcileDwr, latestDwrObservation, type DwrFeed, readDwrSnapshot, writeDwrSnapshot } from "../lib/dwrSnapshot.js";
import { floodSnapshotCache } from "../lib/floodSnapshotCache.js";
import { ageOperationalFeed } from "../lib/operationalFeed.js";
import { fetchJsonOrThrow } from "./common.js";

const URL = "https://ews.dwr.go.th/ews/web-service/stn";
const PROVINCE_TH = "นครศรีธรรมราช";
const EWS_CACHE_KEY = "dwr-ews";
const TTL = 60; // shared snapshot coalesces source refreshes across cold isolates

interface EwsRaw {
  stn?: string;
  name?: string;
  stn_type?: string; // "RF" | "WL"
  tambon?: string;
  amphoe?: string;
  province?: string;
  main_basin?: string;
  latitude?: number | string;
  longitude?: number | string;
  status?: number | string;
  warn?: string | null;
  rain?: number | string | null;
  rain12h?: number | string | null;
  rain07h?: number | string | null;
  temp?: number | string | null;
  wl?: number | string | null;
  soil?: number | string | null;
  soil07h?: number | string | null;
  alert_min?: number | string | null;
  alert_max?: number | string | null;
  date?: string;
}

function num(v: number | string | null | undefined): number | null {
  if (v == null) return null;
  if (typeof v === "string") {
    if (v === "N/A" || v.trim() === "") return null;
    const n = parseFloat(v);
    // -9.99 is the EWS sensor-error / no-data sentinel
    return Number.isFinite(n) && n > -9 ? n : null;
  }
  return Number.isFinite(v) && v > -9 ? v : null;
}

function stationType(raw: string | undefined): EwsStation["type"] {
  // The upstream sends the type in lower case — measured 2026-10-23 against
  // the live endpoint: 2,275 stations nationwide carry "RF" 1,819 times,
  // "wl" 455 times and "RF " once, with a trailing space. A case-sensitive
  // comparison against "WL" therefore never matched, and every NST
  // water-level station was typed "unknown": the province had 61 "rain",
  // 25 "unknown" and ZERO "water" stations.
  const type = String(raw ?? "").trim().toUpperCase();
  if (type === "RF") return "rain";
  if (type === "WL") return "water";
  return "unknown";
}

/**
 * DWR's own per-station alert level, in metres.
 *
 * Two upstream conventions, measured 2026-10-23:
 *   • `alert_max` is 0 for a station with no threshold configured. 0 is not a
 *     level — two NST stations carry it (บ้านพระเลียบ 1.84 m, บ้านไม้เสียบ
 *     1.16 m) and both hold an official status of 0, so reading 0 as a
 *     threshold calls them "at alert level" when the authority has raised
 *     nothing.
 *   • `alert_min` is the constant 55 on every water-level station nationwide
 *     (455 of 455) and 0 on every rain station. It is not a per-station
 *     threshold at all, so it is not carried — see the shared type.
 */
function alertLevel(raw: number | string | null | undefined): number | null {
  const value = num(raw);
  return value != null && value > 0 ? value : null;
}

/**
 * DWR timestamps are Thai Buddhist-era strings, "19/09/69 01:00 น." (dd/mm/yy
 * BE, Asia/Bangkok). Parse to ISO so the UI can show a real age and so a
 * station that stopped reporting months ago isn't presented as current.
 */
export function parseDwrDate(raw: string | null | undefined): string | null {
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{2,4})\s+(\d{1,2}):(\d{2})\s*(?:น\.?)?\s*$/.exec(String(raw ?? "").trim());
  if (!m) return null;
  const [, dd, mm, yy, hh, mi] = m;
  let year = Number(yy);
  if (year < 100) year += 2500; // "69" → 2569 BE
  if (year > 2400) year -= 543; // BE → CE
  const iso = `${year}-${mm!.padStart(2, "0")}-${dd!.padStart(2, "0")}T${hh!.padStart(2, "0")}:${mi}:00+07:00`;
  const parsed = Date.parse(iso);
  if (!Number.isFinite(parsed)) return null;
  // Date.parse can normalise impossible dates (31 February, 24:00).
  const local = new Date(parsed + 7 * 3_600_000);
  if (local.getUTCFullYear() !== year || local.getUTCMonth() + 1 !== Number(mm)
    || local.getUTCDate() !== Number(dd) || local.getUTCHours() !== Number(hh)
    || local.getUTCMinutes() !== Number(mi)) return null;
  return new Date(parsed).toISOString();
}

/** A station whose last report is older than this is not current evidence. */
export const EWS_STALE_AFTER_H = 6;

function status(raw: number | string | null | undefined): EwsStation["status"] | null {
  const value = typeof raw === "string" && /^[0-39]$/.test(raw.trim()) ? Number(raw) : raw;
  // DWR uses 9 for reporting with no declared alert.
  if (value === 0 || value === 9) return 0;
  if (value === 1 || value === 2 || value === 3) return value;
  return null;
}

/** Retain last-good evidence for up to six hours while DWR is down.
 * Delivered station freshness still uses the unchanged two-hour operational window. */
const STALE_SERVE_S = DWR_RETENTION_SECONDS;

/** Longer retention is historical evidence only; current comparisons stay at two hours. */
function ageEwsFeed(feed: DwrFeed): DwrFeed {
  const now = Date.now();
  const aged = ageOperationalFeed(feed, now, STALE_SERVE_S * 1000);
  const rows = aged.features.filter(row => !row.retainedFetchedAt
    || (Date.parse(row.retainedFetchedAt) <= now && now - Date.parse(row.retainedFetchedAt) <= STALE_SERVE_S * 1000));
  const mixed = rows.some(row => row.retainedFetchedAt);
  return { ...aged, meta: mixed ? { ...aged.meta, fallbackTier: "cache",
    note: "Includes retained station classifications. Verify each observation time." } : aged.meta,
    features: rows.map(station => ({ ...station,
    ...(Date.parse(station.observedAt) > Date.parse(feed.meta.fetchedAt) ? { statusKnown: false } : {}),
    stale: station.stale || Date.parse(station.observedAt) > Date.parse(feed.meta.fetchedAt) || !isCurrentObservation(station.observedAt, now),
  })) };
}

export const DWR_SNAPSHOT_KEY = "https://nst-control-tower-api.drnon.workers.dev/__snapshot/dwr-ews";
interface DwrCache {
  match(request: Request): Promise<Response | undefined>;
  put(request: Request, response: Response): Promise<void>;
}
async function dwrCacheDeadline<T>(work: Promise<T>, ms = 1000): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  try { return await Promise.race([work, new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("DWR snapshot cache deadline")), ms);
  })]); } finally { clearTimeout(timer!); }
}

/**
 * How long a shared-snapshot read may take.
 *
 * Measured 2026-10-24: at 02:11:40 the upstream answered HTTP 522 and the
 * desk and the briefing came back with NO DWR stations at all — while a
 * last-good 86-station snapshot existed and was being served on the very
 * next requests. The read had a one-second deadline, a cold isolate on a
 * host at load 119+ missed it, the code fell through to the origin, the
 * origin 522'd, and the whole official layer went blank. A deadline is
 * there to stop a hang, not to throw away a good snapshot.
 */
const SNAPSHOT_READ_MS = 4000;
const DISPLAY_BUDGET_MS = 21_000;
// An active probe and the display can share evidence within an isolate even
// when the regional Cache API misses. Never substitute a snapshot for a probe.
let lastGood: NormalizedFeed<EwsStation> | undefined;

/**
 * The shared last-good snapshot, read on its own — separate from the live
 * fetch, so it can also be the last resort when the origin is down.
 *
 * Three outcomes, and they are told apart on purpose. Measured on
 * 2026-10-26: with the origin 522-ing, a cold isolate's snapshot read hit
 * its deadline and the official layer came back **empty** — the layer that
 * carries the authority's own judgement. A read that *failed* is not the
 * same as a snapshot that does not exist, and the note says which one it
 * was. A failed read is tried once more before it is given up on.
 */
type SnapshotRead =
  | { kind: "hit"; feed: NormalizedFeed<EwsStation>; age: number }
  | { kind: "miss" }
  | { kind: "failed"; reason: string };

async function readEwsSnapshot(
  cache: DwrCache | undefined,
  key: Request,
): Promise<SnapshotRead> {
  if (!cache) return { kind: "miss" };
  let lastError = "the snapshot read failed";
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const hit = await dwrCacheDeadline(cache.match(key), SNAPSHOT_READ_MS);
      if (!hit) return { kind: "miss" };
      const feed = (await dwrCacheDeadline(hit.json(), SNAPSHOT_READ_MS)) as NormalizedFeed<EwsStation>;
      const age = Date.now() - Date.parse(feed.meta?.fetchedAt ?? "");
      if (Array.isArray(feed.features) && feed.features.length && feed.features.every(row => typeof row?.id === "string" && row.id)
        && feed.meta.fallbackTier === "live" && feed.meta?.source === "dwr-ews" && Number.isFinite(age) && age >= 0 && age <= STALE_SERVE_S*1000) {
        // Older snapshots cannot distinguish a real status 0 from a coerced value.
        const features = feed.features.map(row => row.status === 0 && row.statusKnown == null
          ? { ...row, statusKnown: false } : row);
        return { kind: "hit", feed: { ...feed, features }, age };
      }
      return { kind: "miss" };
    } catch (err) {
      lastError = (err as Error).message;
    }
  }
  console.warn("DWR snapshot read failed");
  return { kind: "failed", reason: lastError };
}

/** The snapshot, marked as exactly what it is: the last good reading, not a
 *  live one. */
function asSnapshot(feed: NormalizedFeed<EwsStation>): NormalizedFeed<EwsStation> {
  return { ...feed, meta: { ...feed.meta, ageMinutes: cacheAgeMinutes(feed.meta.fetchedAt), fallbackTier: "cache", note: "DWR last-good snapshot; refreshing — not live. Verify station observation times." } };
}

async function loadEwsSnapshot(cache: DwrCache | undefined, key: Request): Promise<NormalizedFeed<EwsStation>> {
  const feed = await fetchEwsInner();
  if (!feed.features.length || feed.meta.fallbackTier !== "live") throw new Error("DWR EWS returned no NST stations");
  const hasCurrentWarningEvidence = feed.features.some(row => hasDwrClassification(row)
    && Date.parse(row.observedAt) <= Date.parse(feed.meta.fetchedAt) && isCurrentObservation(row.observedAt));
  if (!hasCurrentWarningEvidence) return feed;
  const selected = usable(lastGood) ? reconcileDwr(feed, lastGood) : feed;
  if (selected === lastGood) return feed;
  lastGood = selected;
  setCache(EWS_CACHE_KEY, selected, TTL);
  await finishBackgroundWork(dwrCacheDeadline(writeDwrSnapshot(selected), 4000).catch(() => {
    console.warn("DWR durable write failed");
  }));
  if (cache) await finishBackgroundWork(dwrCacheDeadline(cache.put(key, Response.json(selected, {
    headers: {"cache-control": `public, max-age=${STALE_SERVE_S}`},
  }))).catch(() => {console.warn("DWR snapshot write failed");}));
  return feed;
}
/** A cold Worker can use the last-good shared snapshot through a DWR522.
 * Cache reads retain source/observation clocks and explicitly identify cache. */
async function readDurableEvidence(): Promise<SnapshotRead> {
  try {
    const stored = await dwrCacheDeadline(readDwrSnapshot(), SNAPSHOT_READ_MS);
    if (!stored) return { kind: "miss" };
    const feed = asSnapshot(stored);
    feed.meta.note = "DWR last-good snapshot from durable storage. Verify station observation times.";
    return { kind: "hit", feed, age: Date.now() - Date.parse(feed.meta.fetchedAt) };
  } catch (error) {
    console.warn("DWR durable read failed");
    return { kind: "failed", reason: "Durable snapshot read failed" };
  }
}

/** Read-only continuity check for operators. This route never initiates a poll. */
export async function verifiedEwsSnapshot(): Promise<NormalizedFeed<EwsStation>> {
  const stored = await readDurableEvidence();
  if (stored.kind === "hit") return ageEwsFeed(stored.feed);
  return { features: [], meta: {
    source: "dwr-ews", fetchedAt: new Date().toISOString(), ageMinutes: 0,
    fallbackTier: "unavailable", note: stored.kind === "failed" ? stored.reason : "No verified DWR snapshot available",
  } };
}

function usable(feed: DwrFeed | undefined): feed is DwrFeed {
  const age = Date.now() - Date.parse(feed?.meta?.fetchedAt ?? "");
  return !!feed && age >= 0 && age <= STALE_SERVE_S * 1000 && feed.meta.source === "dwr-ews"
    && ["live", "cache"].includes(feed.meta.fallbackTier) && Array.isArray(feed.features)
    && feed.features.every(row => typeof row?.id === "string" && row.id.length > 0)
    && (Number.isFinite(latestDwrObservation(feed)) || feed.features.some(row =>
      // A legacy unknown status is not an all-clear. Its measured water
      // level or rain can still be retained independently of classification.
      Date.parse(row.observedAt) <= Date.parse(feed.meta.fetchedAt)
      && [row.waterLevel, row.rain, row.rain12h].some(Number.isFinite)));
}

let checkedAt = -Infinity;
async function fetchEwsShared(): Promise<DwrFeed> {
  const start = Date.now();
  const memory = peekCache<DwrFeed>(EWS_CACHE_KEY);
  if (usable(lastGood) && start >= checkedAt && start - checkedAt < TTL * 1000) return lastGood;
  const cache = floodSnapshotCache();
  const key = new Request(DWR_SNAPSHOT_KEY);
  // Compare both stores even on a regional hit. One durable GET per
  // coalesced refresh, never a second lookup after the display deadline.
  const [shared, durable] = await Promise.all([readEwsSnapshot(cache, key), readDurableEvidence()]);
  const candidates = [
    ["memory", lastGood], ["persisted", memory],
    ["regional", shared.kind === "hit" ? shared.feed : undefined],
    ["durable", durable.kind === "hit" ? durable.feed : undefined],
  ] as const;
  let selected: DwrFeed | undefined;
  let tier = "none";
  const rejected: string[] = [];
  for (const [name, candidate] of candidates) {
    if (!usable(candidate)) {
      rejected.push(name + (candidate ? ":invalid-or-expired" : ":absent"));
      continue;
    }
    const best: DwrFeed = selected ? reconcileDwr(candidate, selected) : candidate;
    if (selected && best === selected) {
      rejected.push(name + ":older-or-duplicate");
      continue;
    }
    selected = best;
    tier = name;
  }
  const classifiedAt = selected ? latestDwrObservation(selected) : NaN;
  console.info("DWR selection", { tier, rejected, regional: shared.kind, durable: durable.kind,
    observedAt: Number.isFinite(classifiedAt) ? new Date(classifiedAt).toISOString() : null,
    fetchedAt: selected?.meta.fetchedAt, remainingMs: Math.max(0, DISPLAY_BUDGET_MS - (Date.now() - start)) });
  checkedAt = Date.now();
  if (selected) {
    const age = Date.now() - Date.parse(selected.meta.fetchedAt);
    const retained = tier === "memory" && age < TTL * 1000 ? selected : asSnapshot(selected);
    lastGood = retained;
    setCache(EWS_CACHE_KEY, retained, TTL);
    if (age >= TTL * 1000) {
      const refresh = singleFlight("dwr-origin", 55_000, () => loadEwsSnapshot(cache, key));
      await finishBackgroundWork(refresh.catch(() => console.warn("DWR background refresh failed")), false);
    }
    return retained;
  }
  try {
    return await singleFlight("dwr-origin", 55_000, () => loadWithEarlyRetry(cache, key));
  } catch (err) {
    const status = err instanceof Error && /non-OK (\d{3})\b/.exec(err.message)?.[1];
    const reason = shared.kind === "failed" || durable.kind === "failed"
      ? "last-good snapshot could not be read" : "no last-good snapshot is stored";
    return { features: [], meta: { source: "dwr-ews", ageMinutes: 0,
      fetchedAt: lastGood?.meta.fetchedAt ?? new Date().toISOString(), fallbackTier: "unavailable",
      note: "DWR EWS unreachable " + (status || "") + " — " + reason + ". Retries automatically." } };
  }
}

// DWR serves the whole country in one response. A slow transfer must still
// be able to populate the next request's cache after the display deadline.
async function withinEwsBudget<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  // Capture the request lifetime before crossing a timer boundary.
  void finishBackgroundWork(work.catch(() => undefined), false);
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(new Error("DWR response pending at the request deadline"));
    }, ms);
  });
  try {
    return await Promise.race([work, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchEwsStations(): Promise<NormalizedFeed<EwsStation>> {
  try {
    const work = singleFlight("dwr-display", 75_000, fetchEwsShared);
    const feed = await withinEwsBudget(work, DISPLAY_BUDGET_MS);
    return ageEwsFeed(usable(lastGood) ? reconcileDwr(feed, lastGood) : feed);
  } catch {
    if (usable(lastGood)) return ageEwsFeed(asSnapshot(lastGood));
    return { features: [], meta: { source: "dwr-ews", fetchedAt: new Date().toISOString(),
      ageMinutes: 0, fallbackTier: "unavailable", note: "DWR observation deadline exceeded. Retrying." } };
  }
}

/**
 * An active probe: contact the origin now, without the shared last-good
 * snapshot in front of it — see the note on `probeWaterGauges`.
 */
export async function probeEwsStations(): Promise<NormalizedFeed<EwsStation>> {
  const cache = floodSnapshotCache();
  const probe = singleFlight("dwr-origin", 55_000, () => loadWithEarlyRetry(cache, new Request(DWR_SNAPSHOT_KEY)));
  return ageEwsFeed(await withinEwsBudget(probe, DISPLAY_BUDGET_MS));
}

async function loadWithEarlyRetry(cache: DwrCache | undefined, key: Request) {
  const started = Date.now();
  try {
    return await loadEwsSnapshot(cache, key);
  } catch (error) {
    // A throttled or slow source gets no second request. The outer deadline
    // covers both attempts and keeps late successes available for later reads.
    if (Date.now() - started > 8_000 || !(error instanceof Error)
        || !/non-OK 5\d{2}\b/.test(error.message)) throw error;
    await new Promise(resolve => setTimeout(resolve, 750));
    return loadEwsSnapshot(cache, key);
  }
}

// Throws on any failure so cachedWithStale serves the last good snapshot.
// ews.dwr.go.th intermittently answers HTTP 522 (its origin times out) or an
// empty list; before, that result was cached for the full TTL and the map
// lost every flash-flood station for 15 minutes.
async function fetchEwsInner(): Promise<NormalizedFeed<EwsStation>> {
    const fetchedAt = new Date().toISOString();
    const raw = await fetchJsonOrThrow<EwsRaw[]>(URL, {
      method: "POST",
      body: new URLSearchParams({ action: "LoadStation" }),
      headers: { "User-Agent": "Mozilla/5.0" },
    }, 43_000);
    if (raw == null || !Array.isArray(raw) || raw.length === 0) {
      throw new Error("DWR EWS returned no stations nationwide");
    }

    const features: EwsStation[] = raw
      .filter((s) => s && String(s.province ?? "").includes(PROVINCE_TH))
      .map((s) => {
        const reportedStatus = status(s.status);
        const observedAt = parseDwrDate(s.date) ?? "";
        const ageMs = Date.now() - Date.parse(observedAt);
        return {
          id: String(s.stn ?? ""),
          name: s.name ?? "",
          lat: num(s.latitude) ?? 0,
          lng: num(s.longitude) ?? 0,
          type: stationType(s.stn_type),
          tambon: s.tambon ?? "",
          amphoe: s.amphoe ?? "",
          basin: s.main_basin ?? "",
          status: reportedStatus ?? 0,
          statusKnown: reportedStatus != null,
          rain: num(s.rain),
          rain12h: num(s.rain12h),
          rain07h: num(s.rain07h),
          waterLevel: num(s.wl),
          soilMoisture: num(s.soil),
          soil07h: num(s.soil07h),
          alertMax: alertLevel(s.alert_max),
          warn: s.warn ?? null,
          // Missing measurement time stays unknown; a retrieval is not a measurement.
          observedAt,
          stale: !Number.isFinite(ageMs) || ageMs < 0 || ageMs > EWS_STALE_AFTER_H * 3_600_000,
        };
      })
      .filter((s) => s.id !== "" && s.lat !== 0 && s.lng !== 0);

    // Sort: highest alert status first, then most-saturated soil, then heaviest 12h rain.
    features.sort((a, b) => {
      if (b.status !== a.status) return b.status - a.status;
      if ((b.soilMoisture ?? 0) !== (a.soilMoisture ?? 0)) return (b.soilMoisture ?? 0) - (a.soilMoisture ?? 0);
      return (b.rain12h ?? 0) - (a.rain12h ?? 0);
    });

    return {
      features,
      meta: {
        source: "dwr-ews",
        fetchedAt,
        ageMinutes: cacheAgeMinutes(fetchedAt),
        fallbackTier: features.length > 0 ? "live" : "unavailable",
        ...(features.length === 0 ? { note: "DWR EWS returned no NST stations" } : {}),
      },
    };
}
