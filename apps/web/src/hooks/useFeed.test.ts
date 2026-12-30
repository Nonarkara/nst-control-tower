import { afterEach, describe, expect, it, vi } from "vitest";
import { ageState, fetchWithRetry, readLocal, subscribeFeed, type FeedState } from "./useFeed";

const stamp = "2026-10-19T12:00:00.000Z";
const feed = { features: [{ value: 12 }], meta: { source: "test", fetchedAt: stamp, ageMinutes: 7, fallbackTier: "live" } };
const state: FeedState<{ value: number }> = { data: feed.features, ageMinutes: 7, ageUpdatedAt: Date.parse(stamp), loadedAt: stamp, fallbackTier: "live", error: null };
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe("feed freshness", () => {
  it("ages unchanged payloads monotonically without replacing their data", () => {
    const aged = ageState(state, Date.parse(stamp) + 185_000);
    expect(aged.ageMinutes).toBe(10);
    expect(aged.data).toBe(state.data);
    expect(ageState(aged, Date.parse(stamp) + 240_000).ageMinutes).toBe(11);
    expect(ageState(aged, Date.parse(stamp) - 60_000).ageMinutes).toBe(10);
  });
  it("adds offline elapsed time to persisted upstream age, including old cache records", () => {
    vi.useFakeTimers(); vi.setSystemTime(Date.parse(stamp) + 3_600_000);
    const { ageUpdatedAt: _, ...legacy } = state;
    vi.stubGlobal("window", { localStorage: { getItem: () => JSON.stringify({ savedAt: Date.parse(stamp), state: legacy }) } });
    expect(readLocal("/api/test")).toMatchObject({ ageMinutes: 67, fallbackTier: "cache" });
  });
  it("rejects expired or future browser cache timestamps", () => {
    vi.useFakeTimers(); vi.setSystemTime(Date.parse(stamp));
    let savedAt = Date.parse(stamp) + 1;
    vi.stubGlobal("window", { localStorage: { getItem: () => JSON.stringify({ savedAt, state }) } });
    expect(readLocal("/api/test")).toBeNull();
    savedAt = Date.parse(stamp) - 24 * 3_600_000 - 1;
    expect(readLocal("/api/test")).toBeNull();
  });
});

describe("feed requests", () => {
  it("keeps the briefing and removes listeners if User Timing rejects options", async () => {
    vi.useFakeTimers();
    const signal = new AbortController().signal;
    const remove = vi.spyOn(signal, "removeEventListener");
    const measure = vi.spyOn(performance, "measure").mockImplementation(() => { throw new Error("Unsupported timing"); });
    try {
      vi.stubGlobal("fetch", vi.fn(async () => Response.json(feed)));
      expect(await fetchWithRetry("/api/flood/operations?_=1", signal)).toEqual(feed);
      expect(measure).toHaveBeenCalledOnce();
      expect(remove).toHaveBeenCalledOnce();
      expect(vi.getTimerCount()).toBe(0);
    } finally { measure.mockRestore(); remove.mockRestore(); }
  });
  it("allows the aggregate feed budget on warm polls without aborting at ten seconds", async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn((_url, { signal }: RequestInit) => new Promise<Response>((resolve, reject) => {
      setTimeout(() => resolve(Response.json(feed)), 12_000);
      signal!.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")));
    }));
    vi.stubGlobal("fetch", fetchMock);
    const result = fetchWithRetry("/api/flood/operations", new AbortController().signal, false, 25_000);
    await vi.advanceTimersByTimeAsync(12_000);
    expect(await result).toEqual(feed);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });
  it("bounds stalled response bodies as well as headers on all retries", async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn(async (_url, { signal }: RequestInit) => new Response(new ReadableStream({
      start(controller) { signal!.addEventListener("abort", () => controller.error(new DOMException("Aborted", "AbortError"))); },
    })));
    vi.stubGlobal("fetch", fetchMock);
    const result = fetchWithRetry("/api/test", new AbortController().signal);
    const assertion = expect(result).rejects.toThrow("Request timed out after 10s");
    await vi.advanceTimersByTimeAsync(33_000);
    await assertion;
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(vi.getTimerCount()).toBe(0);
  });
  it("cancels body consumption when a path changes or the component unmounts", async () => {
    vi.stubGlobal("fetch", vi.fn(async (_url, { signal }: RequestInit) => new Response(new ReadableStream({
      start(controller) { signal!.addEventListener("abort", () => controller.error(new DOMException("Aborted", "AbortError"))); },
    }))));
    const ctrl = new AbortController();
    const result = fetchWithRetry("/api/test", ctrl.signal);
    const assertion = expect(result).rejects.toMatchObject({ name: "AbortError" });
    await Promise.resolve(); ctrl.abort(); await assertion;
  });
  it("does not retry permanent client errors", async () => {
    const fetchMock = vi.fn(async () => new Response("missing", { status: 404, statusText: "Not Found" }));
    vi.stubGlobal("fetch", fetchMock);
    await expect(fetchWithRetry("/api/test", new AbortController().signal)).rejects.toThrow("404");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
  it("retries transient server errors and returns a valid feed", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(new Response("error", { status: 503 })).mockResolvedValueOnce(Response.json(feed)));
    const result = fetchWithRetry("/api/test", new AbortController().signal);
    await vi.advanceTimersByTimeAsync(800);
    expect(await result).toEqual(feed);
    expect(vi.getTimerCount()).toBe(0);
  });
  it("aborts backoff without issuing another request", async () => {
    vi.useFakeTimers(); const ctrl = new AbortController();
    const fetchMock = vi.fn(async () => new Response("error", { status: 503 }));
    vi.stubGlobal("fetch", fetchMock);
    const result = fetchWithRetry("/api/test", ctrl.signal);
    const assertion = expect(result).rejects.toMatchObject({ name: "AbortError" });
    await vi.advanceTimersByTimeAsync(1); ctrl.abort(); await assertion;
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });
});

it("preserves scenario identity instead of relabelling reference data as cached telemetry", () => {
  vi.useFakeTimers(); vi.setSystemTime(Date.parse(stamp) + 60_000);
  vi.stubGlobal("window", { localStorage: { getItem: () => JSON.stringify({ savedAt: Date.parse(stamp), state: { ...state, fallbackTier: "scenario" } }) } });
  expect(readLocal("/api/test")).toMatchObject({ fallbackTier: "scenario", ageMinutes: 8 });
});

it("reports a cold timeout after one bounded attempt instead of a 133-second loading chain", async () => {
  vi.useFakeTimers();
  const f = vi.fn(async (_url, {signal}: RequestInit) => new Response(new ReadableStream({start(controller) {signal!.addEventListener("abort", () => controller.error(new DOMException("Aborted", "AbortError")));}})));
  vi.stubGlobal("fetch", f);
  const work = fetchWithRetry("/api/water/gauges", new AbortController().signal, true);
  const check = expect(work).rejects.toThrow("Request timed out after 25s");
  await vi.advanceTimersByTimeAsync(25_001); await check;
  expect(f).toHaveBeenCalledTimes(1);
  expect(vi.getTimerCount()).toBe(0);
});

it("does not seed an operational brief from old evidence merely saved again recently", () => {
  vi.useFakeTimers(); vi.setSystemTime(Date.parse(stamp) + 20 * 60_000);
  vi.stubGlobal("window", {localStorage:{getItem:()=>JSON.stringify({savedAt:Date.now(),state})}});
  expect(readLocal("/api/mayor-desk", 15 * 60_000)).toBeNull();
  expect(readLocal("/api/reference")).not.toBeNull(); // preserve other feeds' offline policy
});
it("retains a recent operational seed with its original age and scenario identity", () => {
  vi.useFakeTimers(); vi.setSystemTime(Date.parse(stamp) + 10 * 60_000);
  vi.stubGlobal("window", {localStorage:{getItem:()=>JSON.stringify({savedAt:Date.now(),state:{...state,fallbackTier:"scenario"}})}});
  expect(readLocal("/api/mayor-desk", 15 * 60_000)).toMatchObject({loadedAt:stamp,ageMinutes:17,fallbackTier:"scenario"});
});

it("does not immediately hammer a rate-limited service",async()=>{
  const request=vi.fn(async()=>new Response("slow down",{status:429}));
  vi.stubGlobal("fetch",request);
  await expect(fetchWithRetry("/api/test",new AbortController().signal)).rejects.toThrow("429");
  expect(request).toHaveBeenCalledTimes(1);
});

describe("shared feed lifecycle", () => {
  const path = "/api/water/gauges";
  const cleanup: (() => void)[] = [];
  afterEach(() => { cleanup.splice(0).forEach(stop => stop()); });
  function setup(url = path) {
    vi.useFakeTimers();
    vi.setSystemTime(Date.parse(stamp));
    const win = Object.assign(new EventTarget(), { localStorage: { setItem: vi.fn() } });
    const doc = Object.assign(new EventTarget(), { hidden: false });
    const network = { onLine: true };
    const request = vi.fn().mockResolvedValueOnce(Response.json(feed));
    vi.stubGlobal("window", win);
    vi.stubGlobal("document", doc);
    vi.stubGlobal("navigator", network);
    vi.stubGlobal("fetch", request);
    function join() {
      let current = state;
      const sub = subscribeFeed(url, state, { interval: 180_000, notify: next => { current = next; } });
      cleanup.push(sub.unsubscribe);
      return { ...sub, read: () => current };
    }
    return { win, doc, network, request, join };
  }
  it("shares requests, accepts tier changes and warning withdrawal at one timestamp, and keeps elapsed age", async () => {
    const { join, request } = setup();
    const first = join();
    const second = join();
    void first.refetch();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(request).toHaveBeenCalledOnce();
    request.mockResolvedValueOnce(Response.json({ features: [{ value: 0 }], meta: { ...feed.meta, fallbackTier: "cache" } }));
    await first.refetch();
    expect(second.read()).toMatchObject({ ageMinutes: 8, fallbackTier: "cache", data: [{ value: 0 }] });
    request.mockResolvedValueOnce(Response.json({ features: [{ value: 3 }], meta: { ...feed.meta, fallbackTier: "cache" } }));
    await second.refetch();
    expect(first.read().data).toEqual([{ value: 3 }]);
    expect(first.read()).toBe(second.read());
  });
  it("retains evidence during retries, rejects older results and restores service", async () => {
    const { join, request, win } = setup();
    const reader = join();
    await vi.advanceTimersByTimeAsync(0);
    request.mockResolvedValueOnce(Response.json({ ...feed, features: [] }))
      .mockResolvedValueOnce(Response.json({ ...feed, meta: { ...feed.meta, fetchedAt: "2026-10-19T11:00:00Z" } }));
    const pending = reader.refetch();
    await vi.advanceTimersByTimeAsync(1);
    expect(reader.read()).toMatchObject({ retained: true, fallbackTier: "cache", loadedAt: stamp, data: feed.features });
    await vi.advanceTimersByTimeAsync(800);
    await pending;
    expect(reader.read()).toMatchObject({ error: "Older feed response", loadedAt: stamp });
    expect(win.localStorage.setItem).toHaveBeenCalledOnce();
    request.mockResolvedValueOnce(Response.json(feed));
    await reader.refetch();
    expect(reader.read()).toMatchObject({ error: null, fallbackTier: "live" });
    expect(reader.read().retained).toBeFalsy();
  });
  it("cancels backoff offline and coalesces online and visibility events for hidden operational views", async () => {
    const { join, doc, win, network, request } = setup();
    const reader = join();
    await vi.advanceTimersByTimeAsync(0);
    request.mockResolvedValueOnce(new Response(null, { status: 503 })).mockResolvedValueOnce(Response.json(feed));
    void reader.refetch();
    await vi.advanceTimersByTimeAsync(1);
    network.onLine = false;
    win.dispatchEvent(new Event("offline"));
    await vi.advanceTimersByTimeAsync(80_000);
    expect(request).toHaveBeenCalledTimes(2);
    expect(reader.read()).toMatchObject({ error: "Offline", ageMinutes: 8 });
    network.onLine = true;
    doc.hidden = true;
    win.dispatchEvent(new Event("online"));
    doc.dispatchEvent(new Event("visibilitychange"));
    await vi.advanceTimersByTimeAsync(800);
    expect(request).toHaveBeenCalledTimes(3);
    expect(reader.read().error).toBeNull();
  });
  it("refreshes a shared operational poll once on return and coalesces reconnects", async () => {
    const { join, doc, win, network, request } = setup();
    join();
    join();
    await vi.advanceTimersByTimeAsync(0);
    request.mockImplementation(async () => Response.json(feed));
    const visibility = (hidden: boolean) => {
      doc.hidden = hidden;
      doc.dispatchEvent(new Event("visibilitychange"));
    };
    visibility(true);
    await vi.advanceTimersByTimeAsync(180_000);
    expect(request).toHaveBeenCalledTimes(2);
    visibility(false);
    visibility(false);
    await vi.advanceTimersByTimeAsync(800);
    expect(request).toHaveBeenCalledTimes(3);
    visibility(true);
    network.onLine = false;
    win.dispatchEvent(new Event("offline"));
    network.onLine = true;
    win.dispatchEvent(new Event("online"));
    visibility(false);
    win.dispatchEvent(new Event("online"));
    await vi.advanceTimersByTimeAsync(800);
    expect(request).toHaveBeenCalledTimes(4);
  });
  it("pauses hidden background retries and accepts legitimate empty event lists on return", async () => {
    const { join, doc, request } = setup("/api/news");
    const reader = join();
    await vi.advanceTimersByTimeAsync(0);
    request.mockResolvedValueOnce(new Response(null, { status: 503 }))
      .mockResolvedValueOnce(Response.json({ ...feed, features: [] }));
    void reader.refetch();
    await vi.advanceTimersByTimeAsync(1);
    doc.hidden = true;
    doc.dispatchEvent(new Event("visibilitychange"));
    await vi.advanceTimersByTimeAsync(200_000);
    expect(request).toHaveBeenCalledTimes(2);
    doc.hidden = false;
    doc.dispatchEvent(new Event("visibilitychange"));
    await vi.advanceTimersByTimeAsync(8_000);
    expect(reader.read().data).toEqual([]);
  });
  it("aborts only after the last reader leaves and ignores late completion", async () => {
    const { join, request, win } = setup();
    const a = join();
    const b = join();
    const signal = request.mock.calls[0][1].signal;
    a.unsubscribe();
    expect(signal.aborted).toBe(false);
    b.unsubscribe();
    expect(signal.aborted).toBe(true);
    await vi.advanceTimersByTimeAsync(1);
    expect(win.localStorage.setItem).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });
  it("expires re-saved 24-hour evidence and preserves reference labels", () => {
    vi.useFakeTimers();
    vi.setSystemTime(Date.parse(stamp));
    vi.stubGlobal("window", { localStorage: { getItem: () => JSON.stringify({
      savedAt: Date.now(), state: { ...state, fallbackTier: "reference" },
    }) } });
    expect(readLocal(path)?.fallbackTier).toBe("reference");
    vi.setSystemTime(Date.parse(stamp) + 86_400_000);
    expect(readLocal(path)).toBeNull();
  });
});
