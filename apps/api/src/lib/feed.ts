import { cacheAgeMinutes } from "./cache.js";
import type { NormalizedFeed } from "@nst/shared";
import { recordAdapterSuccess, recordAdapterError } from "./health.js";

/**
 * Shared feed envelope helpers — used by index.ts and the mounted sub-routers
 * (flood-risk-villages, damage-hotspots) so every feed route gets the same
 * x-source/age/fallback headers + adapter-health recording. A route that
 * bypasses safeFeed is invisible in /health/detailed and turns a cold-start
 * throw into a raw 500 instead of a calm `unavailable` feed.
 */

interface FeedMeta {
  meta: { ageMinutes: number; fallbackTier: string; source: string };
}

const incidents = new WeakMap<object, string>();
function reference(value: object): string {
  const trace = incidents.get(value) ?? crypto.randomUUID();
  incidents.set(value, trace);
  return trace;
}

type Ctx = {
  env?: unknown;
  req?: { raw: Request };
  header: (k: string, v: string) => void;
  json: (obj: unknown, status?: number) => Response;
};

export function setMetaHeaders(c: { header: (k: string, v: string) => void }, feed: FeedMeta): void {
  c.header("x-source", feed.meta.source);
  c.header("x-age-minutes", String(feed.meta.ageMinutes));
  c.header("x-fallback-tier", feed.meta.fallbackTier);
}

export async function safeFeed<T>(
  c: Ctx,
  fetcher: () => Promise<NormalizedFeed<T>>,
  adapterName?: string,
): Promise<Response> {
  const started = Date.now();
  const river = adapterName === "flooddash-south-rivers";
  const report = (trace: string, outcome: string, failed = false) => {
    const deployment = c.env && typeof c.env === "object" && "GIT_SHA" in c.env
      && typeof c.env.GIT_SHA === "string" ? c.env.GIT_SHA : "local";
    const event = { trace, outcome, elapsedMs: Date.now() - started,
      route: river ? "/api/flood/south/rivers" : adapterName,
      deployment: /^[a-zA-Z0-9._-]{1,80}$/.test(deployment) ? deployment : "unknown",
      disconnected: c.req?.raw.signal.aborted ?? false };
    if (failed) console.error("Feed failure", event);
    else console.info("River forecast", event);
    c.header("x-trace-id", trace);
  };
  try {
    const result = await fetcher();
    const feed = { ...result, meta: { ...result.meta, ageMinutes: Math.max(result.meta.ageMinutes, cacheAgeMinutes(result.meta.fetchedAt)) } };
    setMetaHeaders(c, feed);
    if (adapterName) {
      // Treat "unavailable" fallback tier as a health error so the SOURCES catalog
      // can surface missing-API-key conditions (and other silent failures) instead
      // of just showing a green dot for a feed that returns zero features.
      if (feed.meta.fallbackTier === "unavailable") {
        recordAdapterError(adapterName, feed.meta.note ?? `Adapter unavailable (${feed.meta.source})`);
      } else {
        recordAdapterSuccess(adapterName, feed.meta.ageMinutes);
      }
    }
    if (river) {
      const reason = /^GloFAS southern cascade unavailable \((cache deadline|HTTP \d{3}|cancelled|network|timeout|no readings|malformed batch|malformed JSON)\)$/.exec(feed.meta.note ?? "");
      const unavailable = feed.meta.fallbackTier === "unavailable";
      report(unavailable ? reference(result) : crypto.randomUUID(), reason?.[1] ?? feed.meta.fallbackTier);
    }
    return c.json(feed);
  } catch (err) {
    const trace = err instanceof Error ? reference(err) : crypto.randomUUID();
    const cancelled = err instanceof Error && err.name === "AbortError";
    report(trace, cancelled ? "cancelled" : "compute", true);
    if (adapterName) recordAdapterError(adapterName, "Feed failure " + trace);
    return c.json({ error: "Feed request failed", trace }, cancelled ? 503 : 500);
  }
}
