import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { MunicipalCameraSource } from "./MunicipalCameraSource";
import type { CctvCamera } from "../map/layers";

const cache = vi.hoisted(() => vi.fn());
vi.mock("../lib/cctvCapturePool", () => ({ getCachedFrame: cache }));
const camera: CctvCamera = { id: "nstcctv-WL005", name: "Canal camera", lat: 8.411, lng: 99.966,
  category: "water", status: "online", vendor: "nst-municipality", embedUrl: "https://nstcctv.nakhoncity.org/cam/WL005_sub/",
  embedHdUrl: "https://nstcctv.nakhoncity.org/cam/WL005/" };
const at = new Date("2026-10-21T20:00:00+07:00").getTime();
beforeEach(() => { cache.mockReset(); vi.useFakeTimers(); vi.setSystemTime(at); });
afterEach(() => { vi.useRealTimers(); });
const render = () => renderToStaticMarkup(createElement(MunicipalCameraSource, { camera }));

it("offers supported official players without a blocked iframe or invented image", () => {
  const html = render();
  expect(html).not.toContain("<iframe");
  expect(html).not.toContain("<img");
  expect(html).toContain(camera.embedUrl);
  expect(html).toContain(camera.embedHdUrl);
  expect(html).toContain('target="_blank"');
  expect(html).toContain("No captured still in this tab");
});
it("ages cached evidence without renewing its receipt or calling it live video", () => {
  cache.mockReturnValue({ dataUrl: "data:image/jpeg;base64,fixture", capturedAt: at });
  const fresh = render();
  expect(fresh).toContain("Received still");
  expect(fresh).toContain("21 Oct 2026, 20:00 ICT");
  expect(fresh).toContain("Camera observation time unavailable");
  vi.setSystemTime(at + 120_000);
  const old = render();
  expect(old).toContain("STALE received still");
  expect(old).toContain("21 Oct 2026, 20:00 ICT");
  expect(old).not.toContain("20:02 ICT");
});
for (const capturedAt of [NaN, at + 60_000]) {
  it(`keeps an invalid or future receipt unavailable (${capturedAt})`, () => {
    cache.mockReturnValue({ dataUrl: "data:image/jpeg;base64,fixture", capturedAt });
    expect(render()).toContain("Receipt time unavailable");
    expect(render()).toContain("STALE received still");
  });
}
