import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { captureFrame } from "./whepSnapshot";

class Peer extends EventTarget {
  static instances: Peer[] = [];
  iceGatheringState = "complete";
  localDescription = { sdp: "offer" };
  close = vi.fn();
  addTransceiver = vi.fn();
  createOffer = vi.fn(async () => ({ sdp: "offer" }));
  setLocalDescription = vi.fn(async () => {});
  setRemoteDescription = vi.fn(async () => {
    const e = new Event("track");
    Object.defineProperty(e, "streams", { value: [{}] });
    this.dispatchEvent(e);
  });
  constructor() { super(); Peer.instances.push(this); }
}
class Video extends EventTarget {
  videoWidth = 0;
  videoHeight = 0;
  srcObject: unknown;
  pause = vi.fn();
  play = vi.fn(async () => {});
}
let video: Video;
let draw: ReturnType<typeof vi.fn>;
const flush = async () => { for (let i = 0; i < 30; i++) await Promise.resolve(); };
beforeEach(() => {
  vi.useFakeTimers(); Peer.instances = []; video = new Video(); draw = vi.fn();
  vi.stubGlobal("window", {
    setTimeout, clearTimeout,
    requestAnimationFrame: (cb: () => void) => setTimeout(cb, 16),
    cancelAnimationFrame: clearTimeout,
  });
  vi.stubGlobal("RTCPeerConnection", Peer);
  vi.stubGlobal("document", { createElement: (name: string) => name === "video" ? video : {
    getContext: () => ({ drawImage: draw }), toDataURL: () => "data:image/jpeg;base64,test",
  } });
  vi.stubGlobal("fetch", vi.fn(async () => new Response("answer")));
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("single-frame WHEP lifecycle", () => {
  it("rejects pre-aborted callers without creating a peer or contacting upstream", async () => {
    const c = new AbortController(); c.abort();
    await expect(captureFrame("https://camera/whep", c.signal)).rejects.toThrow("aborted");
    expect(Peer.instances).toHaveLength(0); expect(fetch).not.toHaveBeenCalled();
  });
  it("cancels the zero-dimension fallback loop and listeners on stop", async () => {
    const remove = vi.spyOn(video, "removeEventListener");
    const c = new AbortController(); const result = captureFrame("https://camera/whep", c.signal);
    const rejected = expect(result).rejects.toThrow("aborted"); await flush();
    await vi.advanceTimersByTimeAsync(32); c.abort(); await rejected;
    expect(Peer.instances[0].close).toHaveBeenCalledOnce(); expect(video.srcObject).toBeNull();
    expect(remove).toHaveBeenCalledWith("loadeddata", expect.any(Function));
    expect(vi.getTimerCount()).toBe(0); await vi.advanceTimersByTimeAsync(20_000);
    expect(draw).not.toHaveBeenCalled(); expect(vi.getTimerCount()).toBe(0);
  });
  it("cancels a pending native video callback on stop", async () => {
    const native = Object.assign(video, { requestVideoFrameCallback: vi.fn(() => 7), cancelVideoFrameCallback: vi.fn() });
    const c = new AbortController(); const result = captureFrame("https://camera/whep", c.signal);
    const rejected = expect(result).rejects.toThrow("aborted"); await flush(); c.abort(); await rejected;
    expect(native.cancelVideoFrameCallback).toHaveBeenCalledWith(7); expect(vi.getTimerCount()).toBe(0);
  });
  it("bounds hung WebRTC negotiation and consumes its later rejection", async () => {
    let rejectOffer!: (e: Error) => void;
    class HungPeer extends Peer { createOffer = vi.fn(() => new Promise<{ sdp: string }>((_, reject) => { rejectOffer = reject; })); }
    vi.stubGlobal("RTCPeerConnection", HungPeer);
    const result = captureFrame("https://camera/whep"); const rejected = expect(result).rejects.toThrow("aborted");
    await vi.advanceTimersByTimeAsync(9_000); await rejected;
    rejectOffer(new Error("late offer failure")); await flush();
    expect(Peer.instances[0].close).toHaveBeenCalledOnce(); expect(fetch).not.toHaveBeenCalled(); expect(vi.getTimerCount()).toBe(0);
  });
  it("clears ICE timer/listener on abort before sending SDP", async () => {
    class GatheringPeer extends Peer { iceGatheringState = "gathering"; }
    vi.stubGlobal("RTCPeerConnection", GatheringPeer);
    const c = new AbortController(); const result = captureFrame("https://camera/whep", c.signal);
    const rejected = expect(result).rejects.toThrow("aborted"); await flush();
    const remove = vi.spyOn(Peer.instances[0], "removeEventListener"); c.abort(); await rejected;
    expect(remove).toHaveBeenCalledWith("icegatheringstatechange", expect.any(Function));
    expect(fetch).not.toHaveBeenCalled(); expect(vi.getTimerCount()).toBe(0);
  });
  it("cleans up failed HTTP negotiation without an abandoned track rejection", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("busy", { status: 429 })));
    await expect(captureFrame("https://camera/whep")).rejects.toThrow("whep-http-429");
    expect(Peer.instances[0].close).toHaveBeenCalledOnce(); expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(10_000);
  });
  it("cancels the frame-settle timer when stopped before painting", async () => {
    video.videoWidth = 640; video.videoHeight = 360;
    const c = new AbortController(); const result = captureFrame("https://camera/whep", c.signal);
    const rejected = expect(result).rejects.toThrow("aborted"); await flush();
    video.dispatchEvent(new Event("loadeddata")); c.abort(); await rejected;
    expect(draw).not.toHaveBeenCalled(); expect(vi.getTimerCount()).toBe(0);
  });
  it("captures one image then releases all scheduled work", async () => {
    video.videoWidth = 640; video.videoHeight = 360;
    const result = captureFrame("https://camera/whep"); await flush();
    video.dispatchEvent(new Event("loadeddata")); // may race the fallback rAF
    await vi.advanceTimersByTimeAsync(300);
    await expect(result).resolves.toMatchObject({ dataUrl: "data:image/jpeg;base64,test" });
    expect(draw).toHaveBeenCalledOnce(); expect(Peer.instances[0].close).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  });
});
