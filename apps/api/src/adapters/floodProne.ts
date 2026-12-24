/**
 * National Flood-Prone Areas Adapter — data.go.th CKAN + HII 17-year flood risk.
 *
 * Two sources:
 *  1. data.go.th  — provincial flood-prone polygons (แหล่งน้ำ, river banks, low-lying areas)
 *  2. HII 17-year RISK — tambon-level historical flood frequency from Hydro-Informatics Institute
 *     (จำนวนครั้งที่ท่วมในรอบ 17 ปี, ระดับความเสี่ยง เสี่ยงต่ำ/ปานกลาง/สูง)
 *
 * data.go.th resource:
 *   https://data.go.th/api/3/action/datastore_search?resource_id=b8ada20e-a5ed-4344-a7f4-ab27329aac0e
 *
 * HII resource:
 *   https://data.hii.or.th/api/3/action/datastore_search?resource_id=50e6987b-c01f-4fd5-99e2-2bccf9f18268
 */

import type { HiiTambonRisk, NormalizedFeed } from "@nst/shared";
import { cacheAgeMinutes, cachedWithStale as cached } from "../lib/cache.js";
import { fetchJsonOrThrow } from "./common.js";

import monthlyReference from "./hiiMonthlyReference.json";

const DATA_GO_TH_BASE = "https://data.go.th/api/3/action";
const HII_BASE = "https://data.hii.or.th/api/3/action";

// 24-hour TTL — these datasets update roughly yearly
const TTL = 86_400;

// ---------------------------------------------------------------------------
// data.go.th — provincial flood-prone areas (point polygons)
// ---------------------------------------------------------------------------

export interface FloodProneRecord {
  _id: number;
  lat: number;
  lng: number;
  province: string;
  district: string;
  subdistrict: string;
  riskLevel: number;   // 1=high 2=medium 3=low (inverse)
  riskLabel: string;   // "ความเสี่ยงสูง" | "ความเสี่ยงปานกลาง" | "ความเสี่ยงต่ำ"
  hazardType: string;  // "อุทกภัย"
  /** Centroid of the subdistrict area for UI display */
  centroid: [number, number];
}

interface DgfRecord {
  _id: number;
  lat: number;
  long: number;
  จังหวัด: string;
  อำเภอ: string;
  ตำบล: string;
  ระดับความเสี่ยง: number;
  ความเสี่ยง: string;
  ประเภทภัย: string;
}

interface DgfResponse {
  success: boolean;
  result: {
    fields: { id: string }[];
    records: DgfRecord[];
    total: number;
    limit: number;
    offset: number;
  };
}

// Verified live against the CKAN resource (2026-07-03): this dataset contains
// only 657 records TOTAL, and every one of them is province "อุทัยธานี" (Uthai
// Thani) — there are zero Nakhon Si Thammarat rows to filter for. A `filters`
// or `q` scoped to นครศรีธรรมราช would legitimately return 0 results, which
// would silently break this feed rather than narrow it. So there is no
// province-scoped query to add here; `limit` is capped at the dataset's actual
// size (657) instead of a nationwide-sized 10000 headroom.
async function fetchDataGoThFloodProne(): Promise<FloodProneRecord[]> {
  const url = `${DATA_GO_TH_BASE}/datastore_search?resource_id=b8ada20e-a5ed-4344-a7f4-ab27329aac0e&limit=1000`;
  const data = await fetchJsonOrThrow<DgfResponse>(url);

  if (!data?.success || !data.result?.records) return [];

  return data.result.records.map((r) => ({
    _id: r._id,
    lat: r.lat,
    lng: r.long,
    province: r.จังหวัด ?? "",
    district: r.อำเภอ ?? "",
    subdistrict: r.ตำบล ?? "",
    riskLevel: r.ระดับความเสี่ยง ?? 3,
    riskLabel: r.ความเสี่ยง ?? "ความเสี่ยงต่ำ",
    hazardType: r.ประเภทภัย ?? "อุทกภัย",
    centroid: [r.long ?? 0, r.lat ?? 0] as [number, number],
  }));
}

// ---------------------------------------------------------------------------
// HII 17-year flood risk (tambon level)
// ---------------------------------------------------------------------------

interface HiiRecord {
  _id: number;
  Month: number;
  GEOCODE: number;
  TAMBON_T: string;
  TAMBON_E: string;
  AMPHOE_CODE: number;
  AMPHOE_T: string;
  AMPHOE_E: string;
  PROV_CODE: number;
  PROV_T: string;
  PROV_E: string;
  "COUNT 17 YEAR": number | null;
  CRITERIA: string;
  RISK: string;
}

interface HiiResponse {
  success: boolean;
  result: {
    fields: { id: string }[];
    records: HiiRecord[];
    total: number;
    limit: number;
    offset: number;
  };
}

// Verified live against the CKAN resource (2026-07-03): PROV_T is a distinct
// queryable field and `filters={"PROV_T":"จ.นครศรีธรรมราช"}` reliably scopes
// the nationwide 27,023-row dataset down to Nakhon Si Thammarat's 738 tambon
// records (23 districts, matching the province's actual district count) — a
// 97%+ reduction. `limit=2000` leaves headroom above that 738 without
// reverting to a nationwide-sized fetch.
const NST_PROV_T = "จ.นครศรีธรรมราช";

/** Verify the published key and preserve missing counts and classifications. */
export function normalizeHiiHistory(rows: HiiRecord[]): HiiTambonRisk[] {
  const seen = new Set<string>();
  return rows.map(row => {
    const code = Number(row.GEOCODE);
    const month = Number(row.Month);
    const district = Number(row.AMPHOE_CODE);
    const key = `${code}:${month}`;
    if (!/^80[0-9]{4}$/.test(String(code)) || Number(row.PROV_CODE) !== 80 ||
      Math.floor(code / 100) !== district || !Number.isInteger(month) || month < 1 || month > 12 || seen.has(key)) {
      throw new Error("HII history returned a duplicate or invalid province, tambon, or month");
    }
    seen.add(key);
    const count = row["COUNT 17 YEAR"];
    const risk = typeof row.RISK === "string" ? row.RISK : "";
    const riskLevel = risk === "เสี่ยงสูง" ? 1 : risk === "เสี่ยงปานกลาง" ? 2 : risk === "เสี่ยงต่ำ" ? 3 : null;
    return {
      geocode: code, month, tambonT: row.TAMBON_T ?? "", tambonE: row.TAMBON_E ?? "",
      amphoeCode: district, amphoeT: row.AMPHOE_T ?? "", amphoeE: row.AMPHOE_E ?? "",
      provCode: 80, provT: row.PROV_T ?? "", provE: row.PROV_E ?? "",
      count17yr: typeof count === "number" && Number.isInteger(count) && count >= 0 ? count : null,
      criteria: row.CRITERIA ?? "", risk, riskLevel,
    };
  });
}

export async function fetchHiiMonthlyHistory(): Promise<NormalizedFeed<HiiTambonRisk>> {
  const source = "HII monthly flood history (GISTDA, 2005-2021)";
  try {
    return await cached("hii-nst-monthly-flood-history", TTL, async () => {
      const qs = new URLSearchParams({
        resource_id: "50e6987b-c01f-4fd5-99e2-2bccf9f18268",
        filters: JSON.stringify({ PROV_T: NST_PROV_T }),
        limit: "2000",
      });
      const data = await fetchJsonOrThrow<HiiResponse>(`${HII_BASE}/datastore_search?${qs}`, undefined, 6_000);
      if (!data?.success || !data.result?.records?.length || data.result.total !== data.result.records.length)
        throw new Error("HII did not return the complete NST history");
      return { features: normalizeHiiHistory(data.result.records), meta: {
        source, fetchedAt: new Date().toISOString(), ageMinutes: 0, fallbackTier: "reference" as const,
        note: "HII · Creative Commons Attribution Non-Commercial. Missing entries are unreported.",
      } };
    });
  } catch {
    // This is a fixed, published historical series. Validate the bundled
    // extract with the same checks as the origin and preserve its original clock.
    const { retrievedAt, records } = monthlyReference;
    const features = normalizeHiiHistory(records);
    return { features, meta: {
      source, fetchedAt: retrievedAt, ageMinutes: cacheAgeMinutes(retrievedAt),
      fallbackTier: "reference",
      note: "HII · CC BY-NC · bundled 2005–2021 reference. Refresh unavailable. Missing entries are unreported.",
    } };
  }
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

export interface FloodProneAreaSummary {
  source: "data.go.th";
  fetchedAt: string;
  totalRecords: number;
  byRiskLevel: Record<string, number>;
  byProvince: Record<string, number>;
  /** Sample records for display (max 200) */
  records: FloodProneRecord[];
}

export interface HiiRiskSummary {
  source: "hii-17yr-risk";
  fetchedAt: string;
  totalTambonRecords: number;
  byRisk: Record<string, number>;
  byProvince: Record<string, number>;
  highRiskTambons: HiiTambonRisk[];
  /** All matching province 80 month and tambon records. */
  records: HiiTambonRisk[];
}

export interface NationalFloodProneFeed {
  floodProne: FloodProneAreaSummary;
  hiiRisk: HiiRiskSummary;
  meta: {
    source: string;
    fetchedAt: string;
    ageMinutes: number;
    fallbackTier: "live" | "stale" | "unavailable";
    note: string;
  };
}

export async function fetchNationalFloodProne(): Promise<NormalizedFeed<NationalFloodProneFeed>> {
  return cached("national-flood-prone-v2", TTL, async () => {
    const fetchedAt = new Date().toISOString();

    const [dgResult, hiiResult] = await Promise.allSettled([
      fetchDataGoThFloodProne(),
      fetchHiiMonthlyHistory(),
    ]);

    const dgRecords: FloodProneRecord[] =
      dgResult.status === "fulfilled" ? dgResult.value : [];

    const hiiRecords: HiiTambonRisk[] =
      hiiResult.status === "fulfilled" ? hiiResult.value.features : [];

    // Aggregate
    const byRiskLevel: Record<string, number> = {};
    const byProvince: Record<string, number> = {};
    for (const r of dgRecords) {
      byRiskLevel[r.riskLabel] = (byRiskLevel[r.riskLabel] ?? 0) + 1;
      byProvince[r.province] = (byProvince[r.province] ?? 0) + 1;
    }

    const hiiByRisk: Record<string, number> = {};
    const hiiByProvince: Record<string, number> = {};
    const highRiskTambons: HiiTambonRisk[] = [];
    for (const r of hiiRecords) {
      const risk = r.risk || "Unclassified";
      hiiByRisk[risk] = (hiiByRisk[risk] ?? 0) + 1;
      hiiByProvince[r.provT] = (hiiByProvince[r.provT] ?? 0) + 1;
      if (r.riskLevel === 1) highRiskTambons.push(r);
    }

    const totalFallbackTier =
      dgRecords.length > 0 || hiiRecords.length > 0 ? "live" : "unavailable";

    return {
      features: [
        {
          floodProne: {
            source: "data.go.th",
            fetchedAt,
            totalRecords: dgRecords.length,
            byRiskLevel,
            byProvince,
            records: dgRecords.slice(0, 200),
          },
          hiiRisk: {
            source: "hii-17yr-risk",
            fetchedAt,
            totalTambonRecords: hiiRecords.length,
            byRisk: hiiByRisk,
            byProvince: hiiByProvince,
            highRiskTambons: highRiskTambons.slice(0, 50),
            records: hiiRecords,
          },
          meta: {
            source: "data.go.th + hii-17yr-risk",
            fetchedAt,
            ageMinutes: 0,
            fallbackTier: totalFallbackTier,
            note: `National flood-prone: ${dgRecords.length} provincial points from data.go.th + ${hiiRecords.length} tambon records from HII 17-year dataset`,
          },
        },
      ],
      meta: {
        source: "data.go.th + hii-17yr-risk",
        fetchedAt,
        ageMinutes: cacheAgeMinutes(fetchedAt),
        fallbackTier: totalFallbackTier,
        note: `National flood-prone: ${dgRecords.length} data.go.th records, ${hiiRecords.length} HII tambon records`,
      },
    };
  });
}
