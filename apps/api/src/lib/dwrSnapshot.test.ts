import { afterEach, expect, it, vi } from "vitest";
import { DwrSnapshot, withDwrStorage } from "./dwrSnapshot.js";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("keeps the newest verified reading across cold isolates and expires it without renewing clocks", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-06T08:00:00Z"));
  const storage = new Map<string, unknown>();
  const object = new DwrSnapshot({ storage: {
    get: (key: string) => storage.get(key),
    transaction: (run: (value: Map<string, unknown>) => Promise<void>) =>
      run(Object.assign(storage, { put: storage.set.bind(storage) })),
  } } as unknown as DurableObjectState);
  const namespace = {
    idFromName: () => "nst-dwr-ews",
    get: () => ({ fetch: (url: string, init?: RequestInit) => object.fetch(new Request(url, init)) }),
  } as unknown as DurableObjectNamespace;
  const row = { stn: "NST", status: 3, province: "นครศรีธรรมราช", latitude: "8.4",
    longitude: "99.9", date: "06/11/69 14:45 น." };
  vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(Response.json([row]))
    .mockImplementation(async () => new Response("outage", { status: 522 })));
  vi.stubGlobal("caches", undefined);
  const first = await import("../adapters/dwrEws.js");
  const verified = await withDwrStorage(namespace, first.probeEwsStations);
  expect(verified.features[0].status).toBe(3);
  const put = (body: unknown) => object.fetch(new Request("https://dwr.internal/verified", {
    method: "PUT", body: JSON.stringify(body),
  }));
  expect((await put({ ...verified, features: [] })).status).toBe(422);
  expect((await put({ ...verified, features: [{ ...verified.features[0], statusKnown: false }] })).status).toBe(422);
  await put({ ...verified, meta: { ...verified.meta, fetchedAt: "2026-11-06T07:59:00Z" },
    features: [{ ...verified.features[0], status: 0 }] });
  vi.resetModules();
  const cold = await import("../adapters/dwrEws.js");
  const { withDwrStorage: request } = await import("./dwrSnapshot.js");
  vi.setSystemTime(new Date("2026-11-06T08:05:00Z"));
  const cached = await request(namespace, cold.fetchEwsStations);
  expect(cached.meta).toMatchObject({ fallbackTier: "cache", fetchedAt: verified.meta.fetchedAt, ageMinutes: 5 });
  expect(cached.features[0]).toMatchObject({ status: 3, observedAt: verified.features[0].observedAt });
  vi.setSystemTime(new Date("2026-11-06T11:00:00Z"));
  expect((await request(namespace, cold.verifiedEwsSnapshot)).features[0].stale).toBe(true);
  vi.setSystemTime(new Date("2026-11-06T14:00:01Z"));
  expect((await request(namespace, cold.verifiedEwsSnapshot)).meta.fallbackTier).toBe("unavailable");
});
