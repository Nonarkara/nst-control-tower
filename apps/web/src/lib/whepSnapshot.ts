/**
 * whepSnapshot — grab a single still frame from a MediaMTX WHEP (WebRTC)
 * stream, then tear the peer connection down.
 *
 * Why this exists: the NST municipal wall has 100+ cameras, but the upstream
 * only serves live WebRTC reader pages (no JPEG snapshot, no HLS). A live
 * WebRTC decoder per tile freezes the tab past ~4 streams — so we can't show
 * 100 tiles live. Instead each tile opens a short-lived WHEP session, paints
 * ONE frame to a canvas, closes the connection, and keeps the still. A small
 * pool (see `captureFrame`'s callers) cycles through cameras like a NOC
 * "guard tour": every tile ends up showing a recent image, only a handful of
 * decoders ever run at once.
 *
 * The upstream (nstcctv.nakhoncity.org) is MediaMTX in ICE-lite mode on a
 * public IP with `Access-Control-Allow-Origin: *` and no advertised ICE
 * servers — so a plain recvonly offer with host candidates connects with no
 * STUN/TURN, exactly like the official reader.js the site embeds.
 */

const CAPTURE_TIMEOUT_MS = 9_000; // hard cap on the whole handshake→frame flow
const ICE_GATHER_MS = 1_200; // non-trickle: wait this long for host candidates
const FRAME_SETTLE_MS = 250; // let one decoded frame land before we grab it
const JPEG_QUALITY = 0.55; // small stills — this is a thumbnail wall

export interface WhepFrame {
  /** `data:image/jpeg;base64,…` — safe to drop straight into an <img src>. */
  dataUrl: string;
  /** epoch ms the frame was captured. */
  capturedAt: number;
}

/** Race every asynchronous negotiation step against the shared deadline, even
 * browser WebRTC methods that do not accept AbortSignal. */
function abortable<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const onAbort = () => { cleanup(); reject(new Error("aborted")); };
    const cleanup = () => signal.removeEventListener("abort", onAbort);
    // Attach handlers even when already aborted, so later failures are consumed.
    work.then(value => { cleanup(); resolve(value); }, error => { cleanup(); reject(error); });
    if (signal.aborted) onAbort();
    else signal.addEventListener("abort", onAbort, { once: true });
  });
}

function waitForIceGathering(pc: RTCPeerConnection, signal: AbortSignal): Promise<void> {
  if (signal.aborted) return Promise.reject(new Error("aborted"));
  if (pc.iceGatheringState === "complete") return Promise.resolve();
  return new Promise((resolve, reject) => {
    const cleanup = () => {
      window.clearTimeout(timer);
      pc.removeEventListener("icegatheringstatechange", onChange);
      signal.removeEventListener("abort", onAbort);
    };
    const done = () => { cleanup(); resolve(); };
    const onAbort = () => { cleanup(); reject(new Error("aborted")); };
    const onChange = () => { if (pc.iceGatheringState === "complete") done(); };
    const timer = window.setTimeout(done, ICE_GATHER_MS);
    pc.addEventListener("icegatheringstatechange", onChange);
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

/** Own every scheduled callback until it is settled or cancelled. */
function waitForDecodedFrame(video: HTMLVideoElement, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(new Error("aborted"));
    let done = false;
    let raf: number | undefined;
    let rvfc: number | undefined;
    let settle: number | undefined;
    const cleanup = () => {
      if (raf !== undefined) window.cancelAnimationFrame(raf);
      if (rvfc !== undefined) video.cancelVideoFrameCallback?.(rvfc);
      if (settle !== undefined) window.clearTimeout(settle);
      video.removeEventListener("loadeddata", grab);
      signal.removeEventListener("abort", onAbort);
    };
    const finish = (error?: Error) => {
      if (done) return;
      done = true; cleanup();
      if (error) reject(error); else resolve();
    };
    const onAbort = () => finish(new Error("aborted"));
    const grab = () => {
      if (done || signal.aborted) return;
      // loadeddata and rAF can race; keep only one pending callback/timer.
      if (raf !== undefined) { window.cancelAnimationFrame(raf); raf = undefined; }
      if (video.videoWidth > 0 && video.videoHeight > 0) {
        if (settle === undefined) settle = window.setTimeout(() => finish(), FRAME_SETTLE_MS);
      } else raf = window.requestAnimationFrame(grab);
    };
    signal.addEventListener("abort", onAbort, { once: true });
    if (typeof video.requestVideoFrameCallback === "function") {
      rvfc = video.requestVideoFrameCallback(grab);
    } else {
      video.addEventListener("loadeddata", grab);
      raf = window.requestAnimationFrame(grab);
    }
  });
}

/**
 * Capture one frame from a WHEP endpoint. Rejects on timeout, HTTP error
 * (including 429 — the caller should back that camera off), or if the stream
 * never produces a frame. Always tears down the local connection; the municipal server reaps
 * disconnected sessions without an extra DELETE request.
 */
export async function captureFrame(
  whepUrl: string,
  externalSignal?: AbortSignal,
): Promise<WhepFrame> {
  if (externalSignal?.aborted) throw new Error("aborted");
  if (typeof RTCPeerConnection === "undefined") {
    throw new Error("webrtc-unsupported");
  }

  const controller = new AbortController();
  const { signal } = controller;
  const onExternalAbort = () => controller.abort();
  const video = document.createElement("video");
  const pc = new RTCPeerConnection({ iceServers: [] });
  externalSignal?.addEventListener("abort", onExternalAbort, { once: true });
  video.muted = true;
  video.playsInline = true;
  video.autoplay = true;
  const timeout = window.setTimeout(() => controller.abort(), CAPTURE_TIMEOUT_MS);
  let onTrack: ((event: RTCTrackEvent) => void) | undefined;

  const cleanup = () => {
    window.clearTimeout(timeout);
    externalSignal?.removeEventListener("abort", onExternalAbort);
    if (onTrack) pc.removeEventListener("track", onTrack);
    controller.abort();
    try {
      video.pause();
      video.srcObject = null;
    } catch {
      /* element already detached */
    }
    // Closing the peer connection drops ICE/DTLS; MediaMTX detects the reader
    // is gone and reaps the session on its own. We deliberately DON'T send the
    // WHEP DELETE — the upstream rate-limits aggressively (~60 req/window) and
    // an extra request per capture is not worth it for a self-reaping session.
    try {
      pc.close();
    } catch {
      /* already closed */
    }
  };

  try {
    // This promise cannot reject before it is awaited. Abort is handled by
    // abortable() at the point of use, avoiding abandoned rejection handlers.
    const trackReady = new Promise<MediaStream>((resolve) => {
      onTrack = (e) => { if (e.streams[0]) resolve(e.streams[0]); };
      pc.addEventListener("track", onTrack);
    });

    pc.addTransceiver("video", { direction: "recvonly" });
    const offer = await abortable(pc.createOffer(), signal);
    await abortable(pc.setLocalDescription(offer), signal);
    await waitForIceGathering(pc, signal);

    const res = await abortable(fetch(whepUrl, {
      method: "POST",
      headers: { "Content-Type": "application/sdp" },
      body: pc.localDescription?.sdp ?? offer.sdp ?? "",
      signal,
    }), signal);
    if (!res.ok) throw new Error(`whep-http-${res.status}`);
    const answerSdp = await abortable(res.text(), signal);
    await abortable(pc.setRemoteDescription({ type: "answer", sdp: answerSdp }), signal);

    const stream = await abortable(trackReady, signal);
    video.srcObject = stream;
    await abortable(video.play().catch(() => {}), signal); // muted autoplay — a rejection is fine
    await waitForDecodedFrame(video, signal);

    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("no-2d-context");
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    // WebRTC MediaStream frames are same-origin for canvas purposes (they are
    // not a cross-origin <img>), so toDataURL is not tainted.
    const dataUrl = canvas.toDataURL("image/jpeg", JPEG_QUALITY);
    return { dataUrl, capturedAt: Date.now() };
  } finally {
    cleanup();
  }
}
