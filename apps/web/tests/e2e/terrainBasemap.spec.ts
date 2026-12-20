import type { WaterGauge } from "@nst/shared";
import { test, expect } from "./fixtures";

for (const [width, height] of [[390, 844], [1440, 900]] as const) {
  test(`the terrain basemap preserves the station and camera at ${width}px`, async ({ page }) => {
    test.setTimeout(90_000);
    const mobile = width === 390;
    await page.setViewportSize({ width, height });
    await page.addInitScript(() => localStorage.setItem("nst:locale", "en"));
    const stamp = new Date().toISOString();
    const gauge: WaterGauge = {
      id: "gauge", name: "Pak Nakhon test station", stationCode: "PTTEP3",
      lat: 8.438141, lng: 100.0304, observedAt: stamp, diffFromBank: -.53, levelMsl: .20,
      bankMsl: .73, situationLevel: 4, trend: "unknown", fullnessPct: 89.83,
      levelPrev: null, warningMsl: null, criticalMsl: null, riverName: "Pak Nakhon",
      amphoe: "Mueang", isKeyStation: false, dischargeCms: null, qmaxCms: null,
    };
    await page.route("**/api/water/gauges?**", route => route.fulfill({ json: {
      features: [gauge],
      meta: { source: "ThaiWater replay", fetchedAt: stamp, ageMinutes: 0, fallbackTier: "live" },
    } }));
    await page.goto("/");
    await expect(page.locator(mobile ? ".map-situation" : ".situation-headline")).toContainText("PTTEP3", { timeout: 25_000 });
    const openTools = () => mobile
      ? page.getByRole("tab", { name: "LAYERS", exact: true }).click()
      : page.getByRole("button", { name: "Layers & news", exact: true }).click();
    const basemap = page.getByRole("combobox", { name: "Basemap", exact: true });
    if (mobile) await openTools();
    const tiles = page.waitForResponse(r => r.ok() && r.url().includes("/terrain-v1/contours/"), { timeout: 20_000 });
    await basemap.selectOption("terrain");
    if (!mobile) await openTools();
    await page.getByRole("button", { name: "Watershed", exact: true }).click();
    const camera = await page.evaluate(() => (window as Window & { __mapCam?: unknown }).__mapCam);
    await tiles;
    await expect(page.locator(".terrain-elevation").first()).toBeVisible({ timeout: 15_000 });
    if (mobile) await openTools();
    await basemap.selectOption("streets");
    await basemap.selectOption("aerial");
    expect(await page.evaluate(() => (window as Window & { __mapCam?: unknown }).__mapCam)).toEqual(camera);
    await basemap.selectOption("terrain");
    await page.getByRole("button", { name: "Return to gauge", exact: true }).click();
    await expect(page.getByRole("button", { name: /Station evidence.*PTTEP3/ })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    if (mobile) expect((await page.locator(".mobile-nav").boundingBox())?.height).toBe(49);
  });
}
