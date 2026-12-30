import { test, expect } from "./fixtures";

const satellite = /\/history\/ENSEMBLE_FLOOD_[^/?]+\.png(?:\?|$)/;

test("a slow or failed satellite image keeps coverage unknown and retries in place", async ({ page }) => {
  await page.clock.install({ time: new Date("2026-12-20T20:00:00Z") });
  await page.setViewportSize({ width: 390, height: 844 });
  let release!: () => void;
  const slow = new Promise<void>(resolve => { release = resolve; });
  await page.route(satellite, async route => {
    if (new URL(route.request().url()).searchParams.has("retry")) {
      await route.continue();
    } else {
      await slow;
      await route.abort().catch(() => {});
    }
  });
  try {
    const requested = page.waitForRequest(satellite);
    await page.goto("/flood-map?history=satellite", { waitUntil: "domcontentloaded" });
    await requested;
    await page.getByRole("button", { name: "English" }).click();
    await expect(page.getByText("Loading satellite imagery")).toBeVisible();
    await expect(page.locator(".history-key--valid")).toHaveCount(0);
    const dataset = page.getByRole("combobox", { name: "Dataset", exact: true });
    const selected = await dataset.inputValue();
    const place = page.locator(".flood-map-elevation").filter({ hasText: /^100 m$/ });
    await expect(place).toBeVisible();
    // The retry button may scroll the document. Only movement within the map changes the camera.
    const positionInMap = () => place.evaluate(element => {
      const marker = element.getBoundingClientRect();
      const map = element.closest(".flood-map-view")!.getBoundingClientRect();
      return { x: marker.x - map.x, y: marker.y - map.y };
    });
    const position = await positionInMap();

    await page.clock.fastForward(13_000);
    await expect(page.getByText("This acquisition failed to load. Flood coverage is unknown.")).toBeVisible();
    await expect(page.locator(".history-key--valid")).toHaveCount(0);
    const retry = page.getByRole("button", { name: "Retry acquisition" });
    await retry.scrollIntoViewIfNeeded();
    await retry.press("Enter");
    await expect(page.locator(".history-key--valid")).toBeVisible();
    await expect(dataset).toHaveValue(selected);
    expect(await positionInMap()).toEqual(position);
  } finally {
    release();
  }
});

test("reconnecting refreshes station feeds while offline preserves the measured time", async ({ page, context }) => {
  const clock = new Date("2026-12-20T20:00:00Z");
  await page.clock.install({ time: clock });
  let observation = "2026-12-20T19:55:00Z";
  let fetches = 0;
  await page.route("**/api/water/gauges?**", route => {
    fetches += 1;
    return route.fulfill({ json: {
      features: [{ id: "NST", name: "NST test gauge", lat: 8.44, lng: 100.01,
        observedAt: observation, levelMsl: .62, bankMsl: .73, diffFromBank: -.11 }],
      meta: { source: "HII", fetchedAt: observation, ageMinutes: 0, fallbackTier: "live" },
    } });
  });
  await page.goto("/flood-map");
  await page.getByRole("button", { name: "English" }).click();
  await expect(page.getByLabel("Flood data sources")).toContainText("River gauges · Current");
  await page.getByText("Select a station to inspect", { exact: true }).click();
  await page.getByRole("combobox", { name: "Station", exact: true }).selectOption("river:NST");
  await expect(page.getByText(/Recent · .*02:55.*ICT/)).toBeVisible();

  await context.setOffline(true);
  await expect(page.getByText("Offline. Readings keep their original observation times.")).toBeVisible();
  await expect(page.getByText(/Retained · .*02:55.*ICT/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Retry station feeds" })).toBeDisabled();

  observation = "2026-12-20T19:58:00Z";
  const before = fetches;
  await context.setOffline(false);
  await expect(page.getByText(/Recent · .*02:58.*ICT/)).toBeVisible();
  expect(fetches).toBeGreaterThan(before);
});

test("the dedicated map stays aligned through a narrow screen, a wider layout, and WebGL recovery", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/flood-map");
  await page.getByRole("button", { name: "English" }).click();
  const canvas = page.locator(".maplibregl-canvas");
  await expect(canvas).toBeVisible();
  await expect(page.getByRole("button", { name: "Zoom in" })).toBeVisible();
  const zoom = await page.getByRole("button", { name: "Zoom in" }).boundingBox();
  expect(zoom?.width).toBeGreaterThanOrEqual(44);
  expect(zoom?.height).toBeGreaterThanOrEqual(44);

  for (const width of [320, 1024, 1440, 390]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    await expect.poll(() => canvas.evaluate(element => {
      const map = element.closest(".maplibregl-map")!;
      return Math.round(element.getBoundingClientRect().width - map.getBoundingClientRect().width);
    })).toBe(0);
    expect(await page.locator(".flood-map-page").evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
  }
  await page.getByRole("button", { name: "ไทย", exact: true }).click();
  await page.getByRole("button", { name: "ประวัติ", exact: true }).click();
  await page.setViewportSize({ width: 320, height: 844 });
  await page.evaluate(() => { document.documentElement.style.fontSize = "125%"; });
  await expect(page.locator(".history-key--valid")).toBeVisible();
  expect(await page.locator(".flood-map-page").evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);

  await canvas.evaluate(element => {
    const ctx = (element as HTMLCanvasElement).getContext("webgl2")!;
    const extension = ctx.getExtension("WEBGL_lose_context")!;
    element.addEventListener("webglcontextlost", () => setTimeout(() => extension.restoreContext(), 1500), { once: true });
    extension.loseContext();
  });
  await expect(page.getByText("แผนที่เปิดไม่ได้", { exact: true })).toBeVisible();
  await expect(canvas).toBeVisible();
  await expect(page.getByText("แผนที่เปิดไม่ได้", { exact: true })).toHaveCount(0);
});
