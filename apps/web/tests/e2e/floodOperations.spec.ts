import { test, expect } from "./fixtures";
import { mkdirSync, writeFileSync } from "node:fs";

const stamp = new Date().toISOString();
const meta = { source: "fixture", fetchedAt: stamp, ageMinutes: 0, fallbackTier: "live" };
const observation = {
  generatedAt: stamp,
  gauges: [{ id: "g1", name: "ปากนคร (ทดสอบ)", lat: 8.43, lng: 100.03, stationCode: "PTTEP3", levelMsl: .62, bankMsl: .73, diffFromBank: -.11, situationLevel: 4, fullnessPct: 97.89, riverName: "คลองปากนคร", amphoe: "เมือง", trend: "falling", observedAt: stamp }],
  rain: [{ id: "r1", name: "ปากพนัง (ทดสอบ)", lat: 8.3, lng: 100.1, amphoe: "ปากพนัง", rain24h: 136.6, rain1h: 1.4, observedAt: stamp }],
  waterMeta: meta, rainMeta: meta, weather: [], weatherFetchedAt: stamp, tide: null,
  context: { fetchedAt: stamp, wetness: { api: 900, band: "saturated", asOf: stamp }, rainTrend: null, tmd: null, errors: [] },
  cameraCounts: { total: 0, online: 0, unknown: 0 }, gaps: [],
};

test("mayor flood watch separates observations and models without starting cameras", async ({ page }) => {
  let cameraNegotiations = 0;
  page.on("request", r => { if (r.method() === "POST" && new URL(r.url()).pathname.endsWith("/whep")) cameraNegotiations++; });
  await page.route("**/api/flood/operations?**", r => r.fulfill({ json: { features: [observation], meta } }));
  await page.route("**/api/cctv/nst-municipality?**", r => r.fulfill({ json: { features: [{ id: "camera-1", name: "คลองทดสอบ", lat: 8.43, lng: 99.96, vendor: "nst-municipality", category: "water", status: "online", embedUrl: "https://nstcctv.nakhoncity.org/cam/WL005_sub/" }], meta } }));
  await page.goto("/flood-ops");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("เฝ้าระวังต้นน้ำ");
  await expect(page.locator(".flood-watch-focal")).toContainText("11 ซม.");
  await expect(page.locator(".flood-watch-main")).toContainText("136.6");
  await expect(page.locator(".flood-watch-table").first()).toContainText("ต่ำกว่าตลิ่ง 11 ซม.");
  await expect(page.getByRole("button", { name: "คัดลอกส่งต่อให้นายกฯ" })).toBeEnabled();
  await expect(page.getByText("กล้องจะไม่เชื่อมต่อจนกดเปิดรับภาพ")).toBeVisible();
  expect(cameraNegotiations).toBe(0);
});

test("mobile watch remains readable and missing observations never become an all-clear", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route("**/api/flood/operations?**", r => r.fulfill({ json: { features: [{ ...observation, gauges: [], rain: [], gaps: ["No observations"] }], meta } }));
  await page.goto("/flood-ops");
  // Missing observations must read as "cannot summarise", never as an all-clear
  // and never as "the river is normal". The copy changed when the table stopped
  // filtering to fresh-only; the rule it guards did not.
  await expect(page.locator(".flood-watch-status strong")).toContainText("ยังสรุปสถานการณ์ไม่ได้");
  await expect(page.getByText("ไม่มีข้อมูลสถานีน้ำเลย — ห้ามอ่านว่าแม่น้ำปกติ")).toBeVisible();
  await expect(page.locator(".flood-watch-status")).not.toContainText("ไม่มีสัญญาณไม่เท่ากับปลอดภัย");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("mobile map menu opens the flood watch without clipping", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await page.locator('[aria-controls="topbar-more-menu"]').click();
  const watch = page.locator("#topbar-more-menu").getByRole("button", { name: "Flood watch", exact: true });
  await expect(watch).toBeInViewport({ ratio: 1 });
  await watch.click();
  await expect(page).toHaveURL(/\/flood-ops$/);
  await expect(page.getByRole("heading", { level: 1 })).toContainText("เฝ้าระวังต้นน้ำ");
});

test("on a phone every control on the briefing is at least 44 px tall", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/flood-ops");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible({ timeout: 20_000 });
  const small = await page.locator(".flood-watch a, .flood-watch button, .flood-watch summary").evaluateAll((els) =>
    els.filter((el) => (el as HTMLElement).offsetParent !== null)
      .map((el) => ({ t: (el.textContent ?? "").trim().slice(0, 30), h: Math.round(el.getBoundingClientRect().height) }))
      .filter((x) => x.t !== "" && x.h < 43)); // image-only links (the radar) size to their picture
  expect(small).toEqual([]);
});


test("known near-bank observations survive missing rain and invalid synthesis time", async ({ page }) => {
  await page.route("**/api/flood/operations?**", r => r.fulfill({ json: { features: [{ ...observation, rain: [], generatedAt: "invalid", weatherFetchedAt: "2099-01-01T00:00:00Z" }], meta } }));
  await page.goto("/flood-ops");
  await expect(page.locator(".flood-watch-status strong")).toContainText("1 สถานีใกล้/ถึงตลิ่ง");
  await expect(page.locator(".flood-watch-status")).toContainText("ข้อมูลบางแหล่งขาดช่วง · ยังต้องตรวจสอบระดับน้ำที่เคยวัดได้");
  await page.getByRole("button", { name: "English summary", exact: true }).click();
  const summary = page.getByRole("region", { name: "English operational summary" });
  await expect(summary).toContainText("within 0.30 m");
  await expect(summary).toContainText("11 cm below bank");
  await expect(summary).toContainText("No recent rainfall observations");
  await expect(summary).toContainText("invalid timestamp");
  await expect(page.locator(".flood-watch-layout")).not.toBeVisible();
});

test("historical above-bank evidence keeps its timestamp without asserting a current crossing", async ({ page }) => {
  const old = new Date(Date.now() - 150 * 60_000).toISOString();
  const [gauge] = observation.gauges;
  const gauges = [
    { ...gauge, levelMsl: .83, diffFromBank: 0.1, trend: "rising", observedAt: old },
    { ...gauge, id: "fresh-away", name: "Current station away from bank", bankMsl: 1.56, diffFromBank: -0.94, observedAt: stamp },
  ];
  await page.route("**/api/flood/operations?**", r => r.fulfill({ json: { features: [{ ...observation, gauges }], meta } }));
  await page.goto("/flood-ops");
  await expect(page.locator(".flood-watch-status strong")).toContainText("สถานการณ์ปัจจุบันยังไม่ยืนยัน");
  // Only the current station belongs in the focal reading. The crossing stays in history.
  await expect(page.locator(".flood-watch-station")).toContainText("Current station away from bank");
  await expect(page.locator(".flood-watch-distance")).toHaveText("ต่ำกว่าตลิ่ง 94 ซม.");
  await expect(page.locator(".flood-watch-focal")).not.toContainText("เหนือตลิ่ง");
  await page.getByRole("button", { name: "English summary", exact: true }).click();
  const summary = page.getByRole("region", { name: "English operational summary" });
  await expect(summary).toContainText("Current conditions unconfirmed");
  await expect(summary).toContainText("10 cm above bank");
  await expect(summary).toContainText("stale");
  await expect(summary).not.toContainText("current station(s) within");
  const artifactDir = process.env.NST_DESK_ARTIFACT_DIR;
  if (artifactDir) {
    mkdirSync(artifactDir, { recursive: true });
    for (const [width, height] of [[390, 844], [1024, 900], [1440, 900]]) {
      await page.setViewportSize({ width, height });
      await page.screenshot({ path: `${artifactDir}/flood-historical-en-${width}.png` });
      await page.getByRole("button", { name: "รายละเอียดภาษาไทย", exact: true }).click();
      await page.screenshot({ path: `${artifactDir}/flood-historical-th-${width}.png` });
      await page.getByRole("button", { name: "English summary", exact: true }).click();
    }
  }
});

test("last-good observations remain visible but are never presented as a live source", async ({page}) => {
  const cachedMeta={...meta,fetchedAt:new Date(Date.now()-120_000).toISOString(),ageMinutes:2,fallbackTier:"cache",note:"last-good snapshot; refreshing — not live"};
  await page.route("**/api/flood/operations?**",r=>r.fulfill({json:{features:[{...observation,waterMeta:cachedMeta,rainMeta:cachedMeta,gaps:["HII last-good snapshot; source refresh pending"]}],meta}}));
  await page.goto("/flood-ops");
  await expect(page.locator(".flood-watch-status strong")).toContainText("1 สถานีใกล้/ถึงตลิ่ง");
  await expect(page.locator(".flood-watch-status")).toContainText("ข้อมูลบางแหล่งขาดช่วง · ยังต้องตรวจสอบระดับน้ำที่เคยวัดได้");
  await expect(page.locator(".flood-watch")).toContainText("last-good snapshot");
});

/**
 * The official DWR layer. Until 23 Oct 2026 it reached the map lens but never
 * this briefing, so a DWR alert in force was invisible on the page the mayor
 * reads. These two tests pin the difference between the three states the
 * briefing must never confuse: an alert in force, nothing declared, and a
 * source that could not be reached.
 */
const ewsStation = {
  id: "STN0503", name: "บ้านนางเอื้อย", lat: 8.4, lng: 99.9, type: "water", tambon: "ทุ่งปรัง",
  amphoe: "สิชล", basin: "ภาคใต้ฝั่งตะวันออก", status: 2, rain: 0, rain12h: 0, rain07h: 0,
  waterLevel: 3.94, soilMoisture: null, soil07h: null, alertMax: 4, warn: null,
  observedAt: stamp, stale: false,
};

test("an official DWR alert in force leads the briefing and names the tier", async ({ page }) => {
  await page.route("**/api/flood/operations?**", r => r.fulfill({ json: { features: [observation], meta } }));
  await page.route("**/api/water/ews?**", r => r.fulfill({ json: { features: [ewsStation], meta } }));
  await page.goto("/flood-ops");
  await expect(page.locator(".flood-watch-status strong")).toContainText("DWR ประกาศเตือน 1 สถานี");
  await expect(page.locator(".flood-watch-status")).toContainText("ระดับเตรียมพร้อม");
  // The station's own threshold, and how much water is left before it.
  await expect(page.locator(".flood-watch-main")).toContainText("บ้านนางเอื้อย");
  await expect(page.locator(".flood-watch-main")).toContainText("เหลือ 0.06 ม.");
  // The near-bank line is still there — the official alert does not replace it.
  await expect(page.locator(".flood-watch-status")).toContainText("สถานีใกล้/ถึงตลิ่ง");
});

test("a source that cannot be reached is not printed as no alert", async ({ page }) => {
  await page.route("**/api/water/ews?**", r => r.fulfill({ json: { features: [], meta: { ...meta, fallbackTier: "unavailable" } } }));
  await page.goto("/flood-ops");
  await expect(page.locator(".flood-watch-status")).toContainText("ยังยืนยันสถานะเตือนล่าสุดจาก DWR ไม่ได้");
  await expect(page.locator(".flood-watch-status")).toContainText("DWR ไม่พร้อม · ระบบจะลองใหม่");
  await expect(page.locator(".flood-watch-status")).not.toContainText("ไม่พบสถานะเตือน DWR");
  await expect(page.locator(".flood-watch-status")).not.toContainText("ไม่มีประกาศเตือนจาก DWR");
});

test("nothing declared is stated as a checked result, not as silence", async ({ page }) => {
  await page.route("**/api/water/ews?**", r => r.fulfill({ json: { features: [{ ...ewsStation, status: 0, waterLevel: 2.94 }], meta } }));
  await page.goto("/flood-ops");
  await expect(page.locator(".flood-watch-status")).toContainText("ไม่พบสถานะเตือน DWR ใน 1 สถานีที่มีรายงานปัจจุบัน");
  await expect(page.locator(".flood-watch-main")).toContainText("เหลือ 1.06 ม.");
});


for (const width of [390,1024,1440]) test(`undated DWR readings stay unknown in both briefing languages at ${width}px`, async ({page})=>{
 await page.setViewportSize({width,height:width===390?844:900});
 await page.route("**/api/flood/operations?**",r=>r.fulfill({json:{features:[observation],meta}}));
 await page.route("**/api/water/ews?**",r=>r.fulfill({json:{features:[{...ewsStation,observedAt:"",stale:true}],meta}}));
 await page.goto("/flood-ops");
 const table=page.getByRole('region',{name:'สถานีระดับน้ำ DWR เทียบเกณฑ์เตือนของ DWR'});
 await expect(table).toContainText('ไม่มีเวลาอ้างอิง');await expect(table).not.toContainText('NaN');
 await expect(table).toContainText('— นาที');
 await expect(table).toContainText('ยังยืนยันระดับเทียบเกณฑ์ปัจจุบันไม่ได้');
 await expect(table).not.toContainText('ไม่ได้รายงานเกิน 2 ชม.');
 await expect(page.getByText('ไม่มีค่าความชื้นดินที่วัดจริงจาก DWR ในรอบนี้',{exact:false})).toBeVisible();
 if(process.env.NST_DESK_ARTIFACT_DIR) {mkdirSync(process.env.NST_DESK_ARTIFACT_DIR,{recursive:true});await table.screenshot({path:`${process.env.NST_DESK_ARTIFACT_DIR}/dwr-undated-${width}.png`});}
 await page.getByRole('button',{name:'English summary',exact:true}).click();
 const summary=page.getByRole('region',{name:'English operational summary'});
 await expect(summary).not.toContainText('NaN');await expect(summary).toContainText('— min');
});


test("measured DWR soil and TMD rain criteria retain distinct source labels",async({page})=>{
 await page.route("**/api/flood/operations?**",r=>r.fulfill({json:{features:[observation],meta}}));
 await page.route("**/api/water/ews?**",r=>r.fulfill({json:{features:[{...ewsStation,soilMoisture:92}],meta}}));
 await page.goto("/flood-ops");
 await expect(page.getByText('วัดจริงจาก DWR:',{exact:true})).toBeVisible();
 await expect(page.getByText('≥90.1 มม. คือฝนหนักมากตามเกณฑ์ อต.',{exact:false})).toBeVisible();
});


for (const width of [390,1024,1440]) test(`retained DWR warnings stay historical after three hours at ${width}px`,async({page})=>{
 const old=new Date(Date.now()-3*3600_000).toISOString();
 await page.setViewportSize({width,height:width===390?844:900});
 await page.route("**/api/flood/operations?**",r=>r.fulfill({json:{features:[observation],meta}}));
 await page.route("**/api/water/ews?**",r=>r.fulfill({json:{features:[{...ewsStation,status:3,observedAt:old,stale:true}],meta:{...meta,fetchedAt:old,ageMinutes:180,fallbackTier:"cache"}}}));
 await page.goto("/flood-ops");
 const table=page.getByRole('region',{name:'สถานีระดับน้ำ DWR เทียบเกณฑ์เตือนของ DWR'});
 await expect(table).toContainText(ewsStation.name);
 await expect(table).toContainText('ล้าสมัย');
 await expect(table).toContainText('180 นาที');
 await expect(page.locator('.flood-watch-status')).toContainText('ยังยืนยันสถานะเตือนล่าสุดจาก DWR ไม่ได้');
 await expect(page.locator('.flood-watch-status')).not.toContainText('DWR ประกาศเตือน');
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
 if(process.env.NST_DESK_ARTIFACT_DIR){mkdirSync(process.env.NST_DESK_ARTIFACT_DIR,{recursive:true});await page.screenshot({path:`${process.env.NST_DESK_ARTIFACT_DIR}/dwr-retained-page-${width}.png`});await table.screenshot({path:`${process.env.NST_DESK_ARTIFACT_DIR}/dwr-retained-table-${width}.png`});}
 await page.getByRole('button',{name:'English summary',exact:true}).click();
 const official = page.getByRole("region", { name: "Station to verify" }).getByRole("status");
 await expect(official).toBeVisible();
 await expect(official).toContainText("Latest DWR alert status unconfirmed");
 await expect(official).toContainText(ewsStation.name);
 await expect(official).not.toContainText("DWR has declared an alert");
});

test("a direct duty link scrolls to the instructions after the route loads", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route("**/api/flood/operations?**", r => r.fulfill({ json: { features: [observation], meta } }));
  await page.goto("/flood-ops#duty-actions");
  const duty = page.locator("#duty-actions");
  await expect(duty).toBeFocused();
  await expect(duty).toBeInViewport();
});

for (const width of [390, 1024, 1440]) test(`current water, retained DWR and next action are visible together at ${width}px`, async ({ page }) => {
  await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
  await page.route("**/api/flood/operations?**", r => r.fulfill({ json: { features: [observation], meta } }));
  await page.route("**/api/water/ews?**", r => r.fulfill({
    json: { features: [{ ...ewsStation, status: 0 }], meta: { ...meta, fallbackTier: "cache" } },
  }));
  await page.goto("/flood-ops");
  const reading = page.locator(".flood-watch-distance");
  const official = page.locator(".flood-watch-status");
  await expect(reading).toHaveText("ต่ำกว่าตลิ่ง 11 ซม.");
  await expect(official).toContainText("ยังยืนยันสถานะเตือนล่าสุดจาก DWR ไม่ได้");
  await expect(official).not.toContainText("ขณะนี้");
  const verify = page.locator(".flood-watch-decision .flood-watch-verify");
  for (const target of [reading, official, verify]) await expect(target).toBeInViewport({ ratio: 1 });
  await page.evaluate(() => document.fonts.ready);
  const dir = process.env.NST_DESK_ARTIFACT_DIR;
  if (dir) {
    mkdirSync(dir, { recursive: true });
    const geometry = await page.evaluate(() => {
      const bounds = (selector: string) => document.querySelector(selector)!.getBoundingClientRect().toJSON();
      return { viewport: [innerWidth, innerHeight], header: bounds(".flood-watch-head"),
        reading: bounds(".flood-watch-distance"), status: bounds(".flood-watch-status"),
        verification: bounds(".flood-watch-verify"), width: document.documentElement.scrollWidth };
    });
    writeFileSync(`${dir}/flood-current-${width}.json`, JSON.stringify(geometry, null, 2));
    await page.screenshot({ path: `${dir}/flood-current-${width}.png` });
  }
  await page.getByRole("button", { name: "English summary" }).press("Tab");
  await expect(verify).toBeFocused();
  await expect(verify).toHaveCSS("outline-style", "solid");
  await page.emulateMedia({ media: "print", colorScheme: "dark" });
  await expect(reading).toBeVisible();
  await expect(official).toBeVisible();
  await expect(page.getByRole("button", { name: "พิมพ์ / PDF" })).toBeHidden();
  if (dir && width === 390) await page.screenshot({ path: `${dir}/flood-print.png`, fullPage: true });
});

test("the copied Thai brief keeps an actual zero, bank direction, and retained warning status", async ({ page, context, baseURL }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: baseURL });
  const zeroRain = observation.rain.map(r => ({ ...r, rain24h: 0 }));
  await page.route("**/api/flood/operations?**", r => r.fulfill({ json: { features: [{ ...observation, rain: zeroRain }], meta } }));
  await page.route("**/api/water/ews?**", r => r.fulfill({
    json: { features: [ewsStation], meta: { ...meta, fallbackTier: "cache" } },
  }));
  await page.goto("/flood-ops");
  await expect(page.locator(".flood-watch-status")).toContainText("เคยมีสถานะเตรียมพร้อม");
  await page.getByRole("button", { name: "คัดลอกส่งต่อให้นายกฯ" }).click();
  await expect(page.getByText("คัดลอกบันทึกพร้อมเวลาและแหล่งข้อมูลแล้ว")).toBeVisible();
  const brief = await page.evaluate(() => navigator.clipboard.readText());
  expect(brief).toContain("ต่ำกว่าตลิ่ง 11 ซม.");
  expect(brief).toContain("0.0 มม./24 ชม.");
  expect(brief).toContain("เคยมีสถานะเตรียมพร้อม");
  expect(brief).toContain("ICT");
  expect(brief).not.toContain("DWR ประกาศเตือน");
  expect(brief).not.toContain("No observations");
});
