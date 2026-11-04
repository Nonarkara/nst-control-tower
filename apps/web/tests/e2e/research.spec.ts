import { test, expect } from "@playwright/test";

test.describe("Research tab", () => {
  test("the header opens the paper, and the PDF is served for download", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/");
    const link = page.getByRole("link", { name: /research paper about this system/ });
    await expect(link).toBeVisible({ timeout: 20_000 });
    await link.click();
    await expect(page).toHaveURL(/\/research$/);
    await expect(page.getByRole("heading", { level: 1 })).toContainText("The Last Mile Is Institutional", { timeout: 30_000 });
    const download = page.getByRole("link", { name: /Download PDF/ });
    await expect(download).toHaveAttribute("download", "");
    const href = await download.getAttribute("href");
    const res = await page.request.get(href!);
    expect(res.status()).toBe(200);
    expect(res.headers()["content-type"]).toContain("pdf");
    await expect(page.locator(".research-viewer iframe")).toBeVisible();
  });

  test("on a phone the paper is one tap away, with no embedded viewer and no sideways scroll", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/research");
    await expect(page.getByRole("link", { name: /Download PDF/ })).toBeInViewport();
    await expect(page.locator(".research-viewer")).toBeHidden();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });
});
