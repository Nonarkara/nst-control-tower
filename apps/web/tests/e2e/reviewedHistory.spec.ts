import { test, expect } from "./fixtures";

test("the selected satellite acquisition keeps the camera and marks missing imagery as unknown", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/flood-map?history=satellite");
  await page.getByRole("button", { name: "English" }).click();
  const select = page.getByRole("combobox", { name: "Dataset", exact: true });
  await select.selectOption({ value: "ENSEMBLE_FLOOD_20241216T113554_VV_AS020M_E048N003T3" });
  const place = page.locator(".flood-map-elevation").filter({ hasText: /^100 m$/ });
  await expect(place).toBeVisible();
  const before = await place.boundingBox();
  const second = page.waitForResponse(r => r.ok() && r.url().endsWith("20241215T231109_VV_AS020M_E048N003T3.png"));
  await select.selectOption({ value: "ENSEMBLE_FLOOD_20241215T231109_VV_AS020M_E048N003T3" });
  await second;
  await expect(page.getByText(/16 Dec 2024.*06:11/)).toBeVisible();
  await expect(page.locator(".history-key--valid")).toContainText("Valid satellite coverage");
  expect(await place.boundingBox()).toEqual(before);

  await page.route("**/history/ENSEMBLE_FLOOD_*.png", r => r.fulfill({ status: 503 }));
  await page.reload();
  await page.getByRole("button", { name: "English" }).click();
  await expect(page.getByText("This acquisition failed to load. Flood coverage is unknown.")).toBeVisible();
  await expect(page.locator(".maplibregl-canvas")).toBeVisible();
  await expect(page.getByText("Detected flooding", { exact: false })).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
});

test("December records use the source tambon code and do not display an absent count as zero", async ({ page }) => {
  await page.route("**/api/flood/history/monthly?**", r => r.fulfill({ json: {
    features: [{ geocode: 800107, month: 12, tambonT: "ปากนคร", tambonE: "Pak Nakhon",
      amphoeT: "เมือง", amphoeE: "Mueang", count17yr: 12, riskLevel: 1 }],
    meta: { source: "HII test", fetchedAt: new Date().toISOString(), ageMinutes: 0, fallbackTier: "reference" },
  } }));
  await page.goto("/flood-map?history=seasonal");
  await page.getByRole("button", { name: "English" }).click();
  await page.getByRole("combobox", { name: "Month", exact: true }).selectOption("12");
  await expect(page.getByText("1 of 170 tambons have a count for this month.")).toBeVisible();
  const table = page.getByRole("table", { name: "HII monthly flood records" });
  const search = page.getByRole("searchbox", { name: "Find a tambon or district" });
  await search.fill("800107");
  await expect(table.getByRole("cell", { name: "12", exact: true })).toBeVisible();
  await search.fill("800101");
  await expect(table.getByRole("cell", { name: "Unreported" })).toBeVisible();
  await expect(table.getByRole("cell", { name: "0", exact: true })).toHaveCount(0);
});
