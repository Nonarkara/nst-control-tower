import { expect, it } from "vitest";
import type { HiiTambonRisk } from "@nst/shared";
import { joinSeasonalRecords, type TambonBoundaries } from "./floodSeasonal";

it("joins by code and month and retains unknown, zero, and unmatched records", () => {
  const boundaries: TambonBoundaries = { type: "FeatureCollection", features: ["800101", "800107", "800108"].map(code => ({
    type: "Feature", properties: { code, nameTh: "ตำบล", nameEn: "Tambon", districtTh: "เมือง", districtEn: "Mueang" },
    geometry: { type: "Polygon", coordinates: [[[99, 8], [100, 8], [100, 9], [99, 8]]] },
  })) };
  const sample: HiiTambonRisk = { geocode: 800107, month: 12, count17yr: 12, riskLevel: 1,
    tambonT: "ปากนคร", tambonE: "Pak Nakhon", amphoeCode: 8001, amphoeT: "เมือง", amphoeE: "Mueang",
    provCode: 80, provT: "นครศรีธรรมราช", provE: "NST", criteria: "", risk: "เสี่ยงสูง" };
  const result = joinSeasonalRecords(boundaries, [
    sample, { ...sample, geocode: 800101, count17yr: 0, riskLevel: null },
    { ...sample, geocode: 800108, month: 1, count17yr: 10 },
    { ...sample, geocode: 800109, count17yr: 8 },
  ], 12);
  expect(result).toMatchObject({ matched: 2, unmatched: 1, reporting: 3 });
  expect(result.rows.map(({ code, count }) => [code, count])).toEqual([
    ["800107", 12], ["800109", 8], ["800101", 0], ["800108", null],
  ]);
  expect(result.shapes.features.map(f => f.properties.severity)).toEqual([0, 3, -1]);
  expect(joinSeasonalRecords(null, [sample], 12).rows[0]).toMatchObject({ code: "800107", count: 12 });
});
