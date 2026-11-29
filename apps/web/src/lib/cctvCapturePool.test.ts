import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const capture = vi.hoisted(() => vi.fn());
vi.mock("./whepSnapshot", () => ({ captureFrame: capture }));

beforeEach(() => {
  vi.resetModules();
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-11-29T12:00:00Z"));
  vi.stubGlobal("window", globalThis);
  capture.mockReset();
});
afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); vi.unstubAllGlobals(); });

const targets = (count: number) => Array.from({ length: count }, (_, n) => ({ id: `cam${n}`, whepUrl: `https://camera.example/${n}` }));

describe("CCTV capture lifecycle", () => {
  it("cancels a pending capture when its final requester stops", async () => {
    capture.mockImplementation((_url, signal: AbortSignal) => new Promise((_resolve, reject) => signal.addEventListener("abort", () => reject(new Error("aborted")))));
    const pool = await import("./cctvCapturePool");
    const controller = new AbortController();
    const waiting = pool.requestFrames(targets(1), 45_000, 120_000, controller.signal);
    await vi.advanceTimersByTimeAsync(400);
    const signal = capture.mock.calls[0]![1] as AbortSignal;
    expect(signal.aborted).toBe(false);
    controller.abort();
    await waiting;
    await vi.advanceTimersByTimeAsync(0);
    expect(signal.aborted).toBe(true);
    expect(pool.getCaptureStats().active).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("keeps a shared capture until its last subscriber leaves", async () => {
    capture.mockImplementation((_url, signal: AbortSignal) => new Promise((_resolve, reject) => signal.addEventListener("abort", () => reject(new Error("aborted")))));
    const pool = await import("./cctvCapturePool");
    const first = new AbortController(); const second = new AbortController();
    const a = pool.requestFrames(targets(1), 45_000, 120_000, first.signal);
    const b = pool.requestFrames(targets(1), 45_000, 120_000, second.signal);
    await vi.advanceTimersByTimeAsync(400);
    first.abort(); await a;
    expect(capture.mock.calls[0]![1].aborted).toBe(false);
    second.abort(); await b;
    await vi.advanceTimersByTimeAsync(0);
    expect(capture.mock.calls[0]![1].aborted).toBe(true);
  });

  it("tours every camera before repeatedly refreshing early cameras", async () => {
    capture.mockImplementation(async () => ({ dataUrl: "data:image/jpeg;base64,fixture", capturedAt: Date.now() }));
    const pool = await import("./cctvCapturePool");
    const controller = new AbortController();
    const waiting = pool.requestFrames(targets(80), 400_000, 0, controller.signal);
    await vi.advanceTimersByTimeAsync(250_000);
    expect(new Set(capture.mock.calls.map(call => call[0])).size).toBe(80);
    controller.abort(); await waiting;
  });

  it("does not accept a future-dated cached frame as fresh", async () => {
    capture.mockResolvedValue({ dataUrl: "fixture", capturedAt: Date.now() + 60_000 });
    const pool = await import("./cctvCapturePool");
    let done = false;
    const controller = new AbortController();
    const waiting = pool.requestFrames(targets(1), 45_000, 120_000, controller.signal).then(() => { done = true; });
    await vi.advanceTimersByTimeAsync(2_000);
    expect(done).toBe(false);
    controller.abort(); await waiting;
  });
});
