import { afterEach, expect, it, vi } from "vitest";

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.resetModules();
});

const route = "flooddash-south-rivers";
const ctx = (signal?: AbortSignal) => {
  const headers = new Headers();
  return {
    env: { GIT_SHA: "abc123" },
    req: { raw: new Request("https://test.invalid/api/flood/south/rivers", { signal }) },
    header: (k: string, v: string) => headers.set(k, v),
    json: (value: unknown, status = 200) => Response.json(value, { status, headers }),
  };
};

it("shares a rejected computation and a safe reference, then permits one new producer", async () => {
  const { cachedWithStale } = await import("../lib/cache");
  const { safeFeed } = await import("../lib/feed");
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  const producer = vi.fn(async () => { throw Error("secret upstream details"); });
  const run = () => safeFeed(ctx(), () => cachedWithStale("secret-key", 10, producer), route);
  const [owner, waiter] = await Promise.all([run(), run()]);
  expect(producer).toHaveBeenCalledOnce();
  expect([owner.status, waiter.status]).toEqual([500, 500]);
  const trace = owner.headers.get("x-trace-id");
  expect(trace).toBeTruthy();
  expect(waiter.headers.get("x-trace-id")).toBe(trace);
  expect(JSON.stringify([await owner.json(), await waiter.json(), log.mock.calls])).not.toContain("secret");
  expect(await cachedWithStale("secret-key", 10, async () => "recovered")).toBe("recovered");
});

it("bounds a waiter after the initiating Worker loses its timers and fences late completion", async () => {
  const { fetchSouthernRiverCascade, buildSouthernCascade } = await import("./flooddash");
  const { withCacheLifetime } = await import("../lib/cache");
  const { safeFeed } = await import("../lib/feed");
  vi.useFakeTimers();
  const controller = new AbortController();
  const background: Promise<unknown>[] = [];
  const rows = buildSouthernCascade([]).reaches.map((_, i) =>
    ({ location_id: i, daily: { time: ["2026-12-30"], river_discharge: [i] } }));
  let release!: (r: Response) => void;
  const request = vi.fn().mockImplementationOnce(() => new Promise<Response>(resolve => { release = resolve; }))
    .mockImplementation(async () => Response.json(rows));
  vi.stubGlobal("fetch", request);
  const read = (signal?: AbortSignal) => withCacheLifetime(p => background.push(p),
    () => safeFeed(ctx(signal), fetchSouthernRiverCascade, route));
  const started = Date.now();
  const first = read(controller.signal);
  await vi.advanceTimersByTimeAsync(10);
  controller.abort();
  vi.clearAllTimers();
  // FakeTimers.reset also resets the synthetic clock on some runtimes.
  vi.setSystemTime(started + 10);
  const second = read();
  await vi.advanceTimersByTimeAsync(20_990);
  const completed = vi.fn();
  void Promise.all([first, second]).then(completed);
  await vi.advanceTimersByTimeAsync(0);
  expect(completed).toHaveBeenCalledOnce();
  const [owner, waiter] = await Promise.all([first, second]);
  expect([owner.status, waiter.status]).toEqual([200, 200]);
  expect(owner.headers.get("x-trace-id")).toBeTruthy();
  expect(waiter.headers.get("x-trace-id")).toBe(owner.headers.get("x-trace-id"));
  for (const response of [owner, waiter]) {
    expect(await response.json()).toMatchObject({ features: [], meta: {
      fallbackTier: "unavailable", note: expect.stringContaining("cache deadline") } });
  }
  expect(request).toHaveBeenCalledOnce();
  expect(background).toHaveLength(2);
  await Promise.all(background);
  await vi.advanceTimersByTimeAsync(59_999);
  expect((await read()).headers.get("x-fallback-tier")).toBe("unavailable");
  expect(request).toHaveBeenCalledOnce();
  await vi.advanceTimersByTimeAsync(2);
  const recovered = await Promise.all([read(), read()]);
  expect(recovered[0].headers.get("x-fallback-tier")).toBe("live");
  release(new Response(null, { status: 522 }));
  await vi.advanceTimersByTimeAsync(1);
  expect((await read()).headers.get("x-fallback-tier")).toBe("live");
  expect(request).toHaveBeenCalledTimes(2);
});

it("classifies malformed, empty, timed out and 522 batches, preserving null basin positions on recovery", async () => {
  const { fetchSouthernRiverCascade: read, buildSouthernCascade } = await import("./flooddash");
  const { setCache } = await import("../lib/cache");
  vi.useFakeTimers();
  const rows = buildSouthernCascade([]).reaches.map((_, i) =>
    ({ location_id: i, daily: { time: ["2026-12-30"], river_discharge: [i] } }));
  const request = vi.fn()
    .mockResolvedValueOnce(Response.json(rows.slice(1)))
    .mockResolvedValueOnce(Response.json([...rows].reverse()))
    .mockResolvedValueOnce(Response.json(rows.map(() => null)))
    .mockResolvedValueOnce(new Response(null, { status: 522 }))
    .mockImplementationOnce(() => new Promise(() => {}))
    .mockResolvedValueOnce(Response.json(rows.map((row, i) => i === 1 ? null : row)))
    .mockResolvedValueOnce(Response.json(null));
  vi.stubGlobal("fetch", request);
  for (const reason of ["malformed", "malformed", "no readings", "522", "timeout"]) {
    const result = read();
    if (reason === "timeout") await vi.advanceTimersByTimeAsync(20_000);
    expect((await result).meta).toMatchObject({ fallbackTier: "unavailable", note: expect.stringContaining(reason) });
    await vi.advanceTimersByTimeAsync(60_001);
  }
  const live = await read();
  expect(live.features[0].reaches.slice(0, 3).map(r => r.discharge)).toEqual([0, null, 2]);
  setCache(route, live, 3600);
  await vi.advanceTimersByTimeAsync(1_800_000);
  expect((await read()).meta.fallbackTier).toBe("live");
  await vi.advanceTimersByTimeAsync(1);
  expect((await read()).meta.fallbackTier).toBe("unavailable");
});
