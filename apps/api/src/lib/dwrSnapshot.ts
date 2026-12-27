import { AsyncLocalStorage } from "node:async_hooks";
import { hasDwrClassification, isCurrentObservation, type EwsStation, type NormalizedFeed } from "@nst/shared";

export type DwrFeed = NormalizedFeed<EwsStation>;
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
    && age >= -300_000 && age <= DWR_RETENTION_SECONDS * 1000
    && Array.isArray(feed.features) && feed.features.some(row =>
      row?.statusKnown === true && hasDwrClassification(row) && isCurrentObservation(row.observedAt, fetched));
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
      if (!saved || Date.parse(saved.meta.fetchedAt) < Date.parse(incoming.meta.fetchedAt)) {
        await transaction.put(key, incoming);
      }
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
