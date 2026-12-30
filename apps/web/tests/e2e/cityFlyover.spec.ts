import { test, expect } from "./fixtures";
import { readFileSync } from "node:fs";
import { join } from "node:path";
const buildings = JSON.parse(readFileSync("public/geo/nst/buildings.geojson", "utf8"));
const mappedFixture = { ...buildings, features: buildings.features.slice(0, 24) };
const infill = JSON.parse(readFileSync("public/geo/nst/buildings-infill.geojson", "utf8"));
const coverageFixture = { ...infill, features: infill.features.slice(0, 1) };

// Deliberately no third-party imagery requests or production API calls in CI.
test.describe.configure({ timeout: 90_000 });
test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  // Keep both source collections small for software WebGL. geometryRequest
  // appends a content hash on preview builds, including asset retries.
  await page.route(url => url.pathname === "/geo/nst/buildings.geojson", route => route.fulfill({ json: mappedFixture }));
  await page.route(url => url.pathname === "/geo/nst/terrain-grid.json", route => route.fulfill({ json: { cellLng: 1, cellLat: 1, cells: [] } }));
  await page.route(url => url.pathname === "/geo/nst/buildings-infill.geojson", route => route.fulfill({ json: coverageFixture }));
  await page.route("https://services.arcgisonline.com/**", route => route.abort());
});
// Release WebGL tile resources before browser-context trace teardown.
test.afterEach(async ({ page }) => {
  await page.goto("about:blank", { waitUntil: "commit" });
});
for (const width of [390, 1024, 1440]) {
  test(`city flyover keeps flood comparison and expanded limits usable at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    test.setTimeout(90_000);
    const errors: string[] = [];
    page.on("pageerror", e => errors.push(e.message));
    await page.goto("/?demo=city");
    const controls = page.getByRole("region", { name: "City flyover controls" });
    await expect(controls).toBeVisible();
    await expect(page.getByRole("button", { name: "Play flyover", exact: true })).toBeDisabled();
    for (let i = 0; i < 4; i++) await page.getByRole("button", { name: "Next flyover stop" }).click();
    const details = controls.getByRole("button", { name: "Custom level and limits" });
    const slider = controls.getByRole("slider");
    await expect(slider).toBeHidden();
    const collapsed = await controls.boundingBox();
    expect(collapsed!.height).toBeLessThan(155);
    const mapTab = page.getByRole("tab", { name: /^MAP/ });
    if (await mapTab.isVisible()) expect(collapsed!.y + collapsed!.height).toBeLessThan((await mapTab.boundingBox())!.y);
    const artifactDir = process.env.NST_DESK_ARTIFACT_DIR;
    if (artifactDir) await page.screenshot({ path: join(artifactDir, `flyover-compact-${width}.png`) });
    await page.getByRole("button", { name: "2.12 m", exact: true }).click();
    await expect(controls).toContainText(/surveyed road km below level/);
    await expect(controls).toContainText(/not tonight’s flood forecast/);
    await details.focus();
    await page.keyboard.press("Enter");
    await expect(slider).toBeEnabled();
    await slider.press("ArrowLeft");
    await expect(controls.getByText("2.11 m MSL", { exact: true })).toBeVisible();
    await expect(controls).toContainText(/No flow routing, drainage or arrival time/);
    const box = await controls.boundingBox();
    expect(box!.y).toBeGreaterThanOrEqual(52);
    expect(box!.y + box!.height).toBeLessThanOrEqual(width <= 1100 ? (width === 390 ? 782 : 838) : 900);
    if (await mapTab.isVisible()) expect(box!.y + box!.height).toBeLessThan((await mapTab.boundingBox())!.y);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    await controls.getByRole("button", { name: "Previous flyover stop" }).focus();
    await expect(controls.getByRole("button", { name: "Previous flyover stop" })).toBeFocused();
    await page.screenshot({
      path: artifactDir ? join(artifactDir, `flyover-expanded-${width}.png`) : test.info().outputPath(`expanded-${width}.png`),
    });
    await page.keyboard.press("Escape");
    await expect(controls).toHaveCount(0);
    await expect(page).not.toHaveURL(/demo=city/);
    expect(errors).toEqual([]);
  });
}
test("malformed critical assets fail closed and do not claim coverage or a flood result", async ({ page }) => {
  test.setTimeout(90_000);
  await page.route(url => url.pathname === "/geo/nst/buildings-infill.geojson", route => route.fulfill({ json: {} }));
  await page.route(url => url.pathname === "/geo/nst/hii/road-levels.geojson", route => route.fulfill({ json: {} }));
  await page.goto("/?demo=city");
  const controls = page.getByRole("region", { name: "City flyover controls" });
  await expect(controls).toContainText("Satellite-derived infill unavailable", { timeout: 45_000 });
  for (let i = 0; i < 4; i++) await page.getByRole("button", { name: "Next flyover stop" }).click();
  await expect(controls).toContainText("HII survey unavailable — no what-if result.", { timeout: 45_000 });
  await expect(page.getByRole("button", { name: "2.12 m", exact: true })).toBeDisabled();
  await expect(controls).not.toContainText(/surveyed road km below level/);
  await page.screenshot({ path: test.info().outputPath("missing-assets.png") });
});
