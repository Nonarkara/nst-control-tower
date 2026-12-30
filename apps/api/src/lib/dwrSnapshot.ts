import { AsyncLocalStorage } from "node:async_hooks";
import { hasDwrClassification, isCurrentObservation, type EwsStation, type NormalizedFeed } from "@nst/shared";

type SnapshotStation = EwsStation & { retainedFetchedAt?: string };
export type DwrFeed = NormalizedFeed<SnapshotStation>;
export const DWR_RETENTION_SECONDS = 6 * 3600;
const key = "verified";
const scope = new AsyncLocalStorage<DurableObjectNamespace>();

export function withDwrStorage<T>(namespace: DurableObjectNamespace | undefined, run: () => T): T {
  return namespace ? scope.run(namespace, run) : run();
}

function snapshotStore() {
  const namespace = scope.getStore();
  return namespace?.get(namespace.idFromName("nst-dwr-ews"));
}

function valid(feed: DwrFeed, now: number) {
  const fetched = Date.parse(feed?.meta?.fetchedAt);
  const age = now - fetched;
  return feed?.meta?.source === "dwr-ews" && feed.meta.fallbackTier === "live"
    && age >= 0 && age <= DWR_RETENTION_SECONDS * 1000
    && Array.isArray(feed.features) && feed.features.every(row => typeof row?.id === "string" && row.id.length)
    && feed.features.some(row => Date.parse(row.observedAt) <= fetched &&
      row?.statusKnown === true && hasDwrClassification(row) && isCurrentObservation(row.observedAt, fetched));
}

// A newer poll alone cannot supersede a newer station report. Compare
// classifications by observation clock, including a confirmed status 0.
// Never carry over an older warning when a newer cancellation is present.
export function latestDwrObservation(feed: DwrFeed): number {
  const fetched = Date.parse(feed.meta.fetchedAt);
  return feed.features.reduce((latest, row) => {
    const time = Date.parse(row.observedAt);
    return time <= fetched && hasDwrClassification(row) ? Math.max(latest, time) : latest;
  }, -Infinity);
}

export function advancesDwr(candidate: DwrFeed, prior: DwrFeed): boolean {
  const next = Date.parse(candidate.meta.fetchedAt);
  const previous = Date.parse(prior.meta.fetchedAt);
  // Measurements with an unknown legacy classification can be retained
  // alone but never take priority over verified warning evidence.
  const classified = Number.isFinite(latestDwrObservation(candidate));
  if (classified !== Number.isFinite(latestDwrObservation(prior))) return classified;
  if (next < previous) return false;
  const readings = new Map(prior.features.map(row => [row.id, row]));
  let advanced = false;
  let regressed = false;
  for (const row of candidate.features) {
    const old = readings.get(row.id);
    if (!old || !hasDwrClassification(old) || Date.parse(old.observedAt) > previous) continue;
    const time = Date.parse(row.observedAt);
    if (!hasDwrClassification(row) || !(time <= next) || time < Date.parse(old.observedAt)) {
      regressed = true;
    } else if (time > Date.parse(old.observedAt) || (row.statusKnown && row.status === 0 && old.status > 0)) {
      advanced = true;
    }
  }
  if (advanced) return true;
  if (regressed) return false;
  const delta = latestDwrObservation(candidate) - latestDwrObservation(prior);
  return delta > 0 || (delta === 0 && next > previous);
}

/** Keep classifications separate by station. A peer's progress does not
 * withdraw an alert, nor can an older alert undo a confirmed cancellation.
 * The original retrieval clock travels with each carried station. */
export function reconcileDwr(candidate: DwrFeed, prior: DwrFeed): DwrFeed {
  if (!advancesDwr(candidate, prior)) return prior;
  const next = Date.parse(candidate.meta.fetchedAt);
  const rows = new Map(candidate.features.map(row => [row.id, row]));
  let mixed = false;
  for (const old of prior.features) {
    const stamp = old.retainedFetchedAt ?? prior.meta.fetchedAt;
    const time = Date.parse(old.observedAt);
    if (!hasDwrClassification(old) || !(time <= Date.parse(stamp))
        || !isCurrentObservation(old.observedAt, next) || time > next) continue;
    const row = rows.get(old.id);
    if (!row && old.status === 0) continue;
    const reported = Date.parse(row?.observedAt ?? "");
    if (row && hasDwrClassification(row) && reported >= time && reported <= next
      && (row.status !== 0 || row.statusKnown === true)) continue;
    rows.set(old.id, { ...old, retainedFetchedAt: stamp });
    mixed = true;
  }
  return mixed ? { ...candidate, features: [...rows.values()] } : candidate;
}

// Only the Worker binding can reach this object. A transaction prevents a late
// origin response from replacing a newer snapshot obtained in another region.
export class DwrSnapshot {
  constructor(private readonly state: DurableObjectState) {}

  async fetch(request: Request): Promise<Response> {
    const storage = this.state.storage;
    if (request.method === "GET") {
      const saved = await storage.get<DwrFeed>(key);
      return saved && valid(saved, Date.now())
        ? Response.json(saved) : new Response(null, { status: 404 });
    }
    if (request.method !== "PUT") return new Response(null, { status: 405 });
    const incoming = await request.json<DwrFeed>();
    if (!valid(incoming, Date.now())) return new Response(null, { status: 422 });
    await storage.transaction(async transaction => {
      const saved = await transaction.get<DwrFeed>(key);
      const selected = saved && valid(saved, Date.now()) ? reconcileDwr(incoming, saved) : incoming;
      if (selected !== saved) await transaction.put(key, selected);
    });
    return new Response(null, { status: 204 });
  }
}

export async function writeDwrSnapshot(feed: DwrFeed): Promise<void> {
  const store = snapshotStore();
  if (!store) return;
  const response = await store.fetch("https://dwr.internal/verified", {
    method: "PUT", body: JSON.stringify(feed),
  });
  if (!response.ok) throw new Error("DWR durable write returned " + response.status);
}

export async function readDwrSnapshot(): Promise<DwrFeed | undefined> {
  const store = snapshotStore();
  if (!store) return;
  const response = await store.fetch("https://dwr.internal/verified");
  if (response.status === 404) return;
  if (!response.ok) throw new Error("DWR durable read returned " + response.status);
  const feed = await response.json<DwrFeed>();
  if (valid(feed, Date.now())) return feed;
}
