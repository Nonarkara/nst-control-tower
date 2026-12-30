import { test, expect } from "./fixtures";

for (const [width, height, scale] of [[320, 680, 1], [320, 680, 2], [640, 360, 1]]) {
  test(`Thai phone controls and focus at ${width}×${height}, ${scale * 100}% text`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.addInitScript(() => localStorage.setItem("nst:locale", "th"));
    const now = new Date().toISOString();
    await page.route(url => url.pathname === "/api/water/gauges", route => route.fulfill({ headers: { "Access-Control-Allow-Origin": "*" }, json: {
      meta: { source: "ThaiWater", fetchedAt: now, ageMinutes: 0, fallbackTier: "live" },
      features: [{
        id: "test-station", stationCode: "TEST", lat: 8.43, lng: 100.03,
        name: "สะพานนางพระยา-บางหลวง ชุมชนปากนคร (ข้อมูลทดสอบ)",
        amphoe: "เมืองนครศรีธรรมราช", riverName: "คลองทดสอบ",
        levelMsl: 1, bankMsl: 0.9, diffFromBank: 0.1, fullnessPct: 102, situationLevel: 5,
        trend: "rising", observedAt: now,
      }],
    }}));
    await page.goto("/", { waitUntil: "domcontentloaded" });
    const strip = page.locator(".map-situation");
    await expect(strip).toContainText("TEST", { timeout: 30_000 });
    if (scale === 2) await page.evaluate(() => document.documentElement.style.setProperty("font-size", "30px", "important"));
    await expect(strip.locator(".map-situation__age")).toContainText("ICT");
    const geometry = await strip.evaluate(el => {
      const rect = el.getBoundingClientRect();
      const tabs = document.querySelector(".mobile-nav")!.getBoundingClientRect();
      const city = document.querySelector(".topbar-id")!.getBoundingClientRect();
      return {
        gap: Math.abs(tabs.top - rect.bottom), top: rect.top,
        headerBottom: document.querySelector(".shell-top")!.getBoundingClientRect().bottom,
        overflow: document.documentElement.scrollWidth - innerWidth,
        cityHeight: city.height, actionHeight: el.querySelector("button")!.getBoundingClientRect().height,
      };
    });
    expect(geometry.gap).toBeLessThanOrEqual(1);
    expect(geometry.top).toBeGreaterThanOrEqual(geometry.headerBottom);
    expect(geometry.overflow).toBeLessThanOrEqual(0);
    expect(geometry.cityHeight).toBeGreaterThanOrEqual(44);
    expect(geometry.actionHeight).toBeGreaterThanOrEqual(44);

    const more = page.getByRole("button", { name: "เพิ่มเติม", exact: true });
    await more.press("Enter");
    const menu = page.locator("#topbar-more-menu");
    const items = menu.getByRole("button");
    const count = await items.count();
    expect(count).toBeGreaterThan(1);
    for (let i = 0; i < count; i++) {
      await page.keyboard.press("Tab");
      await expect(items.nth(i)).toBeFocused();
    }
    await expect(items.last()).toBeInViewport({ ratio: 0.99 });
    await page.keyboard.press("Escape");
    await expect(more).toBeFocused();

    const map = page.getByRole("tab", { name: "แผนที่" });
    for (const [key, name, id] of [["Home", "สรุป", "#rail-left"], ["End", "ชั้นข้อมูล", "#map-tools-panel"]]) {
      await map.press(key);
      await expect(page.getByRole("tab", { name })).toBeFocused();
      await page.keyboard.press("ArrowUp");
      await expect(page.locator(id)).toBeFocused();
      await page.keyboard.press("Escape");
      await expect(map).toBeFocused();
      await expect(map).toHaveAttribute("aria-selected", "true");
    }
  });
}
