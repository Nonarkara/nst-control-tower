import type { FeatureCollection, MultiPolygon, Polygon } from "geojson";
import type { HiiTambonRisk } from "@nst/shared";

export type Tambon = { code: string; nameTh: string; nameEn: string; districtTh: string; districtEn: string };
export type TambonBoundaries = FeatureCollection<Polygon | MultiPolygon, Tambon>;
export type SeasonalShapes = FeatureCollection<Polygon | MultiPolygon, Tambon & { severity: number }>;

export function joinSeasonalRecords(boundaries: TambonBoundaries | null, records: HiiTambonRisk[], month: number) {
  const matching = records.filter(row => row.month === month);
  const byCode = new Map(matching.map(row => [String(row.geocode), row]));
  const matched = new Set<string>();
  const rows = (boundaries?.features ?? []).map(({ properties }) => {
    const record = byCode.get(properties.code);
    if (record) matched.add(properties.code);
    return { ...properties, count: record?.count17yr ?? null };
  });
  for (const row of matching) {
    if (matched.has(String(row.geocode))) continue;
    rows.push({ code: String(row.geocode), nameTh: row.tambonT, nameEn: row.tambonE,
      districtTh: row.amphoeT, districtEn: row.amphoeE, count: row.count17yr });
  }
  rows.sort((a, b) => (b.count ?? -1) - (a.count ?? -1) || a.nameTh.localeCompare(b.nameTh, "th"));
  const shapes: SeasonalShapes = { type: "FeatureCollection", features: (boundaries?.features ?? []).map(feature => {
    const record = byCode.get(feature.properties.code);
    const severity = record?.count17yr == null ? -1
      : record.count17yr === 0 ? 0 : record.riskLevel != null ? 4 - record.riskLevel : -1;
    return { ...feature, properties: { ...feature.properties, severity } };
  }) };
  return { rows, shapes, matched: matched.size, unmatched: matching.length - matched.size,
    reporting: rows.filter(row => row.count != null).length };
}
