import { afterEach, expect, it, vi } from "vitest";
import { normalizeHiiHistory } from "./floodProne.js";
import app from "../index.js";

const backfill = { _id: 1, Month: 12, GEOCODE: 800107, AMPHOE_CODE: 8001, PROV_CODE: 80,
  TAMBON_T: "ปากนคร", TAMBON_E: "Pak Nakhon", AMPHOE_T: "เมืองนครศรีธรรมราช", AMPHOE_E: "Mueang",
  PROV_T: "จ.นครศรีธรรมราช", PROV_E: "Nakhon Si Thammarat", "COUNT 17 YEAR": 12,
  CRITERIA: "9+", RISK: "เสี่ยงสูง" };

afterEach(() => vi.unstubAllGlobals());

it("keeps zero and unknown apart and never invents station coordinates", () => {
  const rows = normalizeHiiHistory([
    backfill, { ...backfill, Month: 1, "COUNT 17 YEAR": null, RISK: "" },
    { ...backfill, Month: 2, "COUNT 17 YEAR": 0, RISK: "" },
  ]);
  expect(rows.map(r => [r.count17yr, r.riskLevel])).toEqual([[12, 1], [null, null], [0, null]]);
  expect(rows[0]).not.toHaveProperty("centroid");
});

it("rejects duplicate keys and inconsistent province or district codes", () => {
  expect(() => normalizeHiiHistory([backfill, backfill])).toThrow(/duplicate or invalid/);
  expect(() => normalizeHiiHistory([{ ...backfill, AMPHOE_CODE: 8002 }])).toThrow(/invalid/);
  expect(() => normalizeHiiHistory([{ ...backfill, PROV_CODE: 81 }])).toThrow(/invalid/);
});

it("serves the full HII dataset as historical reference through a valid response header", async () => {
  const records = Array.from({ length: 300 }, (_, i) => ({
    ...backfill, GEOCODE: 800100 + 1 + Math.floor(i / 12), Month: (i % 12) + 1,
  }));
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ success: true, result: { total: records.length, records } })));
  const response = await app.request("/api/flood/history/monthly", {}, { ENVIRONMENT: "test" });
  expect(response.status).toBe(200);
  expect(response.headers.get("x-fallback-tier")).toBe("reference");
  const data = await response.json() as { features: unknown[] };
  expect(data.features).toHaveLength(records.length);
});

it("retains the complete dated HII reference when the source times out", async () => {
  vi.resetModules();
  vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("timeout"); }));
  const { fetchHiiMonthlyHistory } = await import("./floodProne.js");
  const feed = await fetchHiiMonthlyHistory();
  expect(feed.meta.fallbackTier).toBe("reference");
  expect(feed.meta.note).toContain("bundled");
  expect(feed.features).toHaveLength(738);
  expect(new Set(feed.features.map(row => row.amphoeCode)).size).toBe(23);
  expect(feed.features.every(row => row.provCode === 80)).toBe(true);
  expect(feed.meta.fetchedAt).toEqual((await import("./hiiMonthlyReference.json")).default.retrievedAt);
});
