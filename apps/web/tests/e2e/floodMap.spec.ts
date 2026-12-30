import { isRoadSurvey } from "./floodSmokeHelpers";
import { test, expect, type Page } from "./fixtures";
import { mkdirSync } from "node:fs";

const clock = new Date("2026-12-20T18:18:00Z");
const waterPath = "**/api/water/gauges?**";
const rainPath = "**/api/water/rain?**";
const historyPath = "**/geo/nst/flood-map/history-v1.json";
const meta = { source: "HII via FloodDash", fetchedAt: clock.toISOString(), ageMinutes: 0, fallbackTier: "live" };
const gauge = {
  id: "PTTEP3", name: "Pak Nakhon test station", lat: 8.438, lng: 100.03, stationCode: "PTTEP3",
  diffFromBank: -.11, situationLevel: 4, trend: "rising", observedAt: "2026-12-20T16:19:00Z",
  trendComparedAt: "2026-12-20T16:00:00Z",
};
function installStations(page: Page) {
  return Promise.all([
    page.route(waterPath, route => route.fulfill({ json: { meta: { ...meta, excludedStationCount: 2 }, features: [gauge] } })),
    page.route(rainPath, route => route.fulfill({ json: { meta: { ...meta, excludedStationCount: 1 }, features: [
      { id: "RAIN0", name: "Zero rain test station", lat: 8.44, lng: 100.01, rain24h: 0, observedAt: clock.toISOString() },
    ] } })),
  ]);
}

test("renders the real terrain bundle and keeps station observation age separate from refresh time", async ({ page }) => {
  await page.clock.install({ time: clock });
  await installStations(page);
  const tile = page.waitForResponse(res => res.url().includes("/contours/") && res.url().endsWith(".pbf") && res.ok());
  await page.goto("/flood-map");
  await page.getByRole("button", { name: "English" }).click();
  await tile;
  await expect(page.locator(".maplibregl-canvas")).toBeVisible();
  await expect(page.getByLabel("Flood data sources")).toContainText("1 of 3 stations");
  await page.getByText("Select a station to inspect", { exact: true }).click();
  await page.getByRole("combobox", { name: "Station", exact: true }).selectOption("river:PTTEP3");
  await expect(page.getByText("11 cm below bank", { exact: false })).toBeVisible();
  await page.clock.fastForward(120_000);
  await expect(page.getByLabel("Flood data sources")).toContainText("No usable recent readings");
  await expect(page.getByText(/Historical ·/)).toBeVisible();
  await page.getByRole("combobox", { name: "Station type", exact: true }).selectOption("rain");
  await page.getByRole("combobox", { name: "Station", exact: true }).selectOption("rain:RAIN0");
  await expect(page.getByText("24-hour rainfall · 0.0 mm")).toBeVisible();
});

for (const [width, height] of [[390, 844], [1024, 768], [1440, 900]] as const) {
  test(`scenario stays within viewport and updates survey arithmetic locally at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.unroute(isRoadSurvey);
    await page.goto("/flood-ops");
    await page.getByRole("link", { name: "แผนที่ภูมิประเทศและน้ำท่วม" }).click();
    await page.getByRole("button", { name: "English" }).click();
    await page.getByRole("button", { name: "Scenario" }).click();
    await expect(page.locator(".flood-map-caption")).toContainText("Simulated water level");
    await expect(page.getByRole("button", { name: "Scenario" })).toHaveCSS("background-color", "rgb(164, 228, 243)");
    await expect(page.getByText("9,237 of 18,359 survey points below the selected level")).toBeVisible({ timeout: 20_000 });
    const dir = process.env.NST_DESK_ARTIFACT_DIR;
    if (dir) {
      mkdirSync(dir, { recursive: true });
      await page.screenshot({ path: `${dir}/map-scenario-${width}.png` });
    }
    await page.getByRole("checkbox", { name: "Terrain" }).uncheck();
    const requests: string[] = [];
    page.on("request", request => {
      if (/road-levels|flood-marks|\/contours\/|\/relief\//.test(request.url())) requests.push(request.url());
    });
    await page.getByRole("slider").press("ArrowRight");
    await expect(page.getByText("9,435 of 18,359 survey points below the selected level")).toBeVisible();
    await page.getByRole("combobox", { name: "Area", exact: true }).selectOption("klai");
    await expect(page.getByRole("button", { name: "Go to survey area" })).toBeVisible();
    expect(requests).toHaveLength(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.getByRole("button", { name: "ไทย" }).click();
    await expect(page.getByRole("heading", { name: "แผนที่เฝ้าระวังน้ำท่วม" })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });
}

test("history identifies absent coverage and switches dated source assets without moving the map", async ({ page }) => {
  const coverage = {
    type: "FeatureCollection",
    features: [{ type: "Feature", properties: {}, geometry: { type: "Polygon",
      coordinates: [[[99.94, 8.39], [100.07, 8.39], [100.07, 8.49], [99.94, 8.49], [99.94, 8.39]]] } }],
  };
  await page.route(historyPath, route => route.fulfill({ json: { datasets: [null, { id: "bad" }] } }));
  await page.goto("/flood-map");
  await page.getByRole("button", { name: "English" }).click();
  await page.getByRole("button", { name: "History" }).click();
  await expect(page.getByText("Verified satellite and recurrence layers are unavailable.")).toBeVisible();
  await page.route(historyPath, route => route.fulfill({ json: { datasets: [
    { id: "one", kind: "detected", start: "2024-12-16T01:00:00Z", end: "2024-12-16T03:00:00Z", label: "Review sample one", sourceUrl: "https://opendata.gistda.or.th/dataset/flood-disaster-data", coverage, areas: coverage },
    { id: "two", kind: "recurrent", start: "2024-12-17T01:00:00Z", end: "2024-12-19T03:00:00Z", label: "Review sample two", sourceUrl: "https://opendata.gistda.or.th/dataset/flood-disaster-data", coverage, areas: coverage },
  ] } }));
  await page.reload();
  await page.getByRole("button", { name: "English" }).click();
  await page.getByRole("button", { name: "History" }).click();
  await expect(page.getByText(/16 Dec 2024/)).toBeVisible();
  await page.getByRole("combobox", { name: "Dataset", exact: true }).selectOption("two");
  await expect(page.getByText(/19 Dec 2024/)).toBeVisible();
});

test("without WebGL, station list is usable through a feed outage", async ({ page }) => {
  await page.clock.install({ time: clock });
  await page.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (kind: string, ...args: unknown[]) {
      if (kind.startsWith("webgl")) return null;
      return Reflect.apply(original, this, [kind, ...args]);
    } as typeof original;
  });
  await installStations(page);
  await page.route(waterPath, route => route.fulfill({ status: 503, json: { error: "source unavailable" } }));
  await page.goto("/flood-map");
  await page.getByRole("button", { name: "English" }).click();
  await expect(page.getByText("Map unavailable", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Station list" }).press("Enter");
  await expect(page.getByText("Select a station to inspect", { exact: true })).toBeFocused();
  await expect(page.getByLabel("Flood data sources")).toContainText("River gauges · Unavailable");
  await page.getByRole("combobox", { name: "Station type", exact: true }).selectOption("rain");
  const station = page.getByRole("combobox", { name: "Station", exact: true });
  await station.focus();
  await station.selectOption("rain:RAIN0");
  await expect(station).toBeFocused();
  await expect(page.getByText("24-hour rainfall · 0.0 mm")).toBeVisible();

  await page.unroute(waterPath);
  await installStations(page);
  await page.getByRole("button", { name: "Retry station feeds" }).press("Enter");
  await expect(page.getByLabel("Flood data sources")).toContainText("River gauges · Current");
  await expect(station).toHaveValue("rain:RAIN0");
});
