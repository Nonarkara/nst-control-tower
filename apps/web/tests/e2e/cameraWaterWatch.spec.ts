import { test, expect } from "./fixtures";
import { ensureSectionOpen } from "./floodSmokeHelpers";
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
test.describe.configure({ timeout: 90_000 });
for (const width of [1440, 1024, 390]) {
  test(`water-camera image comparison is explicit and local at${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    await page.addInitScript(() => {
      // A decoded, two-tone fixture frames the reference workflow without
      // opening a municipal stream or implying a calibrated measurement.
      class FixturePeer extends EventTarget {
        iceGatheringState = "complete";
        localDescription = { sdp: "fixture" };
        private stream?: MediaStream;
        private frameTimer?: number;
        addTransceiver() {}
        async createOffer() { return this.localDescription; }
        async setLocalDescription() {}
        async setRemoteDescription() {
          const canvas = document.createElement("canvas");
          canvas.width = 160;
          canvas.height = 100;
          const ctx = canvas.getContext("2d")!;
          this.stream = canvas.captureStream(0);
          const track = this.stream.getVideoTracks()[0] as CanvasCaptureMediaStreamTrack;
          // Emit after the video attaches to the stream, as a real camera does.
          this.frameTimer = window.setInterval(() => {
            ctx.fillStyle = "#aaaaaa";
            ctx.fillRect(0, 0, 160, 60);
            ctx.fillStyle = "#393939";
            ctx.fillRect(0, 60, 160, 40);
            track.requestFrame();
          }, 80);
          const event = new Event("track");
          Object.defineProperty(event, "streams", { value: [this.stream] });
          this.dispatchEvent(event);
        }
        close() {
          window.clearInterval(this.frameTimer);
          this.stream?.getTracks().forEach(track => track.stop());
        }
      }
      Object.defineProperty(window, "RTCPeerConnection", { value: FixturePeer });
    });
    await page.clock.install({ time: new Date("2026-10-21T20:00:00+07:00") });
    await page.route("**/api/cctv?**", r => r.fulfill({ json: { features: [{ id: "wl-fixture", sourceId: "WLTEST", name: "Canal camera test", lat: 8.411, lng: 99.966, category: "water", status: "online", vendor: "nst-municipality", embedUrl: "https://nstcctv.nakhoncity.org/cam/WLTEST_sub/" }], meta: { source: "fixture", fetchedAt: new Date().toISOString(), ageMinutes: 0, fallbackTier: "live" } } }));
    // Exercise the deployed CSP with the approved origin, while intercepting every fixture request.
    let captured = false;
    await page.route("https://nstcctv.nakhoncity.org/cam/WLTEST_sub/**", async route => {
      if (route.request().method() === "POST") {
        if (captured) return route.abort();
        captured = true;
      }
      await route.fulfill({ body: "Test camera source", headers: { "Access-Control-Allow-Origin": "*" } });
    });
    await page.goto("/", { waitUntil: "domcontentloaded" });
    if (width <= 1100) await page.getByRole("tab", { name: /^LAYERS/ }).click();
    await ensureSectionOpen(page, "CCTV");
    await page.getByRole("region", { name: "CCTV cameras" }).getByRole("button", { name: /Canal camera test/ }).click();
    const dialog = page.getByRole("dialog", { name: "Canal camera test" });
    const source = dialog.getByRole("region", { name: "Municipal camera source" });
    await expect(dialog.locator("iframe")).toHaveCount(0);
    await expect(source.getByRole("link", { name: "Open SD live ↗" })).toHaveAttribute("href", "https://nstcctv.nakhoncity.org/cam/WLTEST_sub/");
    await expect(source.getByRole("link", { name: "Open SD live ↗" })).toHaveAttribute("target", "_blank");
    await expect(source.getByRole("status")).toContainText("No captured still");
    if (process.env.NST_DESK_ARTIFACT_DIR) {
      mkdirSync(process.env.NST_DESK_ARTIFACT_DIR, { recursive: true });
      await page.screenshot({ path: resolve(process.env.NST_DESK_ARTIFACT_DIR, `camera-source-empty-${width}.png`) });
    }
    await dialog.getByRole("button", { name: "Compare water images · CV" }).click();
    await expect(dialog.locator("iframe")).toHaveCount(0);
    const watch = dialog.getByRole("region", { name: "ตรวจภาพน้ำจากกล้อง" });
    await expect(watch.getByRole("status")).toContainText("หยุดตรวจภาพ");
    await expect(watch.getByRole("button", { name: "เปิดรับภาพและ CV เฉพาะกล้องนี้" })).toBeFocused();
    const limits = watch.getByText("ข้อจำกัดของการเทียบภาพ", {exact:true});
    await watch.getByRole("link", {name: "เปิดภาพสดต้นทาง"}).press("Tab");
    await expect(limits).toBeFocused();
    await limits.press("Enter");
    await expect(watch.getByText(/ยังไม่ผ่านการสอบเทียบกลางคืน/)).toBeVisible();
    await limits.press("Enter");
    await expect(watch.getByRole("button", { name: "เปิดรับภาพและ CV เฉพาะกล้องนี้" })).toBeVisible();
    await expect(watch.locator("select")).toHaveCount(0);
    const showOnMap = watch.getByRole("button", { name: /Watch on map/ });
    await expect(showOnMap).toBeDisabled();
    await watch.getByRole("button", { name: "เปิดรับภาพและ CV เฉพาะกล้องนี้" }).click();
    await watch.getByRole("button", { name: /เลือกจุดอ้างอิงขอบน้ำในภาพ/ }).press("Enter", { timeout: 20_000 });
    await expect(watch.getByRole("status")).toContainText("บันทึกภาพอ้างอิงแล้ว");
    const initialHeaderHeight = await dialog.locator(".cctv-modal-head").evaluate(el => el.getBoundingClientRect().height);
    if (process.env.NST_DESK_ARTIFACT_DIR) {
      mkdirSync(process.env.NST_DESK_ARTIFACT_DIR, { recursive: true });
      await page.screenshot({ path: resolve(process.env.NST_DESK_ARTIFACT_DIR, `camera-watch-reference-${width}.png`) });
      const geometry = await watch.evaluate(el => ({ watch: el.getBoundingClientRect().toJSON(), actions: el.querySelector(".flood-watch-actions")?.getBoundingClientRect().toJSON(), viewport: { width: innerWidth, height: innerHeight } }));
      writeFileSync(resolve(process.env.NST_DESK_ARTIFACT_DIR, `camera-watch-${width}.json`), JSON.stringify(geometry, null, 2));
    }
    const receiptCaption = await watch.locator("figcaption").first().textContent();
    const receivedClock = receiptCaption?.match(/(\d{2}:\d{2}):\d{2}/)?.[1];
    expect(receivedClock).toBeTruthy();
    await showOnMap.click();
    await expect(dialog).toBeHidden();
    const marker = page.getByRole("button", { name: new RegExp(`Canal camera test: CV reference set.*${receivedClock} ICT`) });
    await expect(marker).toBeVisible();
    await expect(marker).toBeFocused();
    await expect(marker).toHaveCSS("outline-style", "solid");
    await expect(marker).toHaveCSS("outline-width", "2px");
    await expect(marker).toContainText("CV reference set");
    await expect(marker).toContainText(`Received ${receivedClock} ICT`);
    if (process.env.NST_DESK_ARTIFACT_DIR) {
      await page.screenshot({ path: resolve(process.env.NST_DESK_ARTIFACT_DIR, `camera-watch-map-before-bounds-${width}.png`) });
      writeFileSync(resolve(process.env.NST_DESK_ARTIFACT_DIR, `camera-watch-map-bounds-${width}.json`), JSON.stringify({
        marker: await marker.boundingBox(), map: await page.locator(".map-host").boundingBox(),
        commanded: await page.evaluate(() => (window as unknown as { __mapCam?: unknown }).__mapCam),
        reducedMotion: await page.evaluate(() => matchMedia("(prefers-reduced-motion: reduce)").matches),
        scrollY: await page.evaluate(() => window.scrollY),
      }, null, 2));
    }
    await expect.poll(async () => {
      const box = await marker.boundingBox();
      const map = await page.locator(".map-host").boundingBox();
      return !!box && !!map && box.x >= map.x && box.y >= map.y &&
        box.x + box.width <= map.x + map.width && box.y + box.height <= map.y + map.height;
    }).toBe(true);
    if (process.env.NST_DESK_ARTIFACT_DIR) {
      await page.screenshot({ path: resolve(process.env.NST_DESK_ARTIFACT_DIR, `camera-watch-map-${width}.png`) });
    }
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
    await marker.click({ trial: true });
    await marker.press("Enter");
    await expect(dialog).toBeVisible();
    await expect(watch.getByRole("status")).toContainText("บันทึกภาพอ้างอิงแล้ว");
    // Move wall time beyond freshness without freezing graphics or renewing
    // the original receipt clock. Timer scheduling continues normally.
    await page.clock.setSystemTime(new Date(await page.evaluate(() => Date.now()) + 120_000));
    await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    await expect(watch.getByRole("status")).toContainText("ภาพเก่า");
    expect(await dialog.locator(".cctv-modal-head").evaluate(el => el.getBoundingClientRect().height)).toBeLessThanOrEqual(initialHeaderHeight + 1);
    await watch.getByRole("button", { name: "หยุดรับภาพ" }).focus();
    if (process.env.NST_DESK_ARTIFACT_DIR) await page.screenshot({ path: resolve(process.env.NST_DESK_ARTIFACT_DIR, `camera-watch-stale-focus-${width}.png`) });
    if (width <= 1100) {
      await showOnMap.click();
      const staleMarker = page.getByRole("button", { name: new RegExp(`CV frame stale · received ${receivedClock} ICT`) });
      await expect(staleMarker).toBeVisible();
      await page.getByRole("tab", { name: /^LAYERS/ }).click();
      await expect(page.locator("#map-camera-water-watch")).toHaveCount(0);
      await expect(page.getByText("ติดตามบนแผนที่ · Watch on map", { exact: true })).toHaveCount(0);
    } else {
      await dialog.getByRole("button", { name: /Stop watch and close/ }).click();
      await expect(page.locator("#map-camera-water-watch")).toHaveCount(0);
      await expect(page.getByRole("main", { name: "City map" })).toBeFocused();
      await page.getByRole("button", { name: /^Open CCTV command center/ }).click();
      const cell = page.locator('[data-cam-id="wl-fixture"]');
      await expect(cell.locator(".cctv-cell__live")).toHaveText("STALE");
      await expect(cell).toHaveAccessibleName(/STALE/);
      await expect(cell).not.toHaveClass(/is-live/);
      if (process.env.NST_DESK_ARTIFACT_DIR) await page.screenshot({ path: resolve(process.env.NST_DESK_ARTIFACT_DIR, `camera-wall-stale-${width}.png`) });
      await cell.press("Enter");
    }
    if (width <= 1100) {
      await ensureSectionOpen(page, "CCTV");
      await page.getByRole("region", { name: "CCTV cameras" }).getByRole("button", { name: /Canal camera test/ }).click();
    }
    await expect(source.getByRole("status")).toContainText("STALE received still");
    await expect(source.locator("figcaption")).toContainText(receivedClock!);
    await expect(source.locator("figcaption")).toContainText("Camera observation time unavailable");
    await expect(dialog.locator("iframe")).toHaveCount(0);
    if (process.env.NST_DESK_ARTIFACT_DIR) await page.screenshot({ path: resolve(process.env.NST_DESK_ARTIFACT_DIR, `camera-source-stale-${width}.png`) });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    if (process.env.BUILDING_SCREENSHOTS) {
      const dir = resolve("../../var/hero-temple-2026-10-21"); mkdirSync(dir, { recursive: true });
      await page.screenshot({ path: `${dir}/camera-watch-${width}.png` });
    }
  });
}

test("changing the flood-watch camera starts an independent stopped session", async ({ page }) => {
  await page.route("**/api/cctv**", route => route.fulfill({ json: {
    features: ["A", "B"].map(id => ({ id, sourceId: id, name: `Canal ${id}`, lat: 8.411, lng: 99.966,
      category: "water", status: "online", vendor: "nst-municipality", embedUrl: `https://nstcctv.nakhoncity.org/cam/${id}_sub/` })),
    meta: { source: "fixture", fetchedAt: new Date().toISOString(), ageMinutes: 0, fallbackTier: "live" },
  } }));
  await page.route("https://nstcctv.nakhoncity.org/**", route => route.abort());
  await page.goto("/flood-ops", { waitUntil: "domcontentloaded" });
  const watch = page.getByRole("region", { name: "ตรวจภาพน้ำจากกล้อง" });
  await watch.getByRole("button", { name: "เปิดรับภาพและ CV เฉพาะกล้องนี้" }).click();
  await expect(watch.getByRole("button", { name: "หยุดรับภาพ" })).toBeEnabled();
  await watch.getByRole("combobox").selectOption("B");
  await expect(watch.getByRole("button", { name: "เปิดรับภาพและ CV เฉพาะกล้องนี้" })).toBeEnabled();
  await expect(watch.getByRole("status")).toContainText("หยุดตรวจภาพ");
  await expect(watch.getByAltText("ภาพอ้างอิงที่เจ้าหน้าที่เลือก")).toHaveCount(0);
});
