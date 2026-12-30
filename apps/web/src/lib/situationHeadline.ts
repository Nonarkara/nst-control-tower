import { BANK_REVIEW_MARGIN_M, isCurrentObservation } from "@nst/shared";
/**
 * situationHeadline — the one sentence a mayor needs above the fold:
 * which gauge is worst, how long until it overtops, what to do, and how old
 * the numbers are.
 *
 * Urgency order (first match wins):
 *   1. a gauge already over its bank                      → critical
 *   2. the soonest observed time-to-overtop ≤ 6 h          → critical
 *   3. time-to-overtop ≤ 24 h                              → warning
 *   4. the LEVEL WATCH ranking (fullness / RID critical)   → its own level
 *   5. otherwise every gauge is below watch                → normal
 *
 * Time-to-overtop is never invented: it is the basin ledger's
 * `etaOvertopH` (freeboard ÷ observed rise rate). When no gauge is rising
 * there is no ETA and the headline says so.
 *
 * Suggested actions are plain guidance tied to the level, labelled as a
 * suggestion in the UI — the municipality's SOP stays the authority.
 */

import type { BasinWaterBalance, FallbackTier, WaterGauge } from "@nst/shared";
import type { CctvCamera } from "../map/layers";
import type { StatusLevel } from "./status";
import { distanceM, rankLevelWatch } from "./levelWatch";

export interface SituationHeadline {
  level: StatusLevel;
  /** The sentence: "คลองท่าดี at Lan Saka may overtop in about 3.5 h". */
  headline: string;
  /** Supporting numbers: level, headroom, rise rate. */
  detail: string;
  /** What to do. */
  action: string;
  /** "Gauges updated 12 min ago" (+ a caveat when the feed isn't live). */
  freshness: string;
  gauge: WaterGauge | null;
  /** A basin estimate has its own context and stays distinct from a gauge reading. */
  hasEstimate?: boolean;
  camera: CctvCamera | null;
}

const OVERTOP_CRITICAL_H = 6;
const OVERTOP_WARNING_H = 24;
const CAMERA_MAX_M = 1500;

function place(g: Pick<WaterGauge, "name" | "riverName">): string {
  const river = g.riverName?.trim();
  return river && !g.name.includes(river) ? `${g.name} (${river})` : g.name;
}

function hours(h: number): string {
  if (h < 1) return `${Math.max(1, Math.round(h * 60))} min`;
  return `${h < 10 ? h.toFixed(1) : Math.round(h)} h`;
}

function ageWords(min: number): string {
  if (min < 1) return "just now";
  if (min < 60) return `${Math.round(min)} min ago`;
  if (min < 1440) return `${Math.round(min / 60)} h ago`;
  const d = Math.round(min / 1440);
  return `${d} day${d === 1 ? "" : "s"} ago`;
}

function freshnessOf(ageMinutes: number | null, tier: FallbackTier | "loading" | undefined): string {
  if (tier === "loading") return "Loading gauge data…";
  if (ageMinutes == null || !Number.isFinite(ageMinutes)) return "Feed retrieval time unknown";
  const age = `Feed retrieved ${ageWords(ageMinutes)}`;
  if (tier && tier !== "live") return `${age} · not live (${tier}) — treat as a snapshot`;
  return age;
}

function nearestCamera(lat: number, lng: number, cameras: CctvCamera[]): CctvCamera | null {
  let best: { c: CctvCamera; d: number } | null = null;
  for (const c of cameras) {
    if (c.status === "offline") continue;
    const d = distanceM(lat, lng, c.lat, c.lng);
    if (d <= CAMERA_MAX_M && (!best || d < best.d)) best = { c, d };
  }
  return best?.c ?? null;
}

export type HeadlineLang = "en" | "th";

export function buildSituationHeadline(opts: {
  gauges: WaterGauge[];
  now?: number;
  basins?: BasinWaterBalance[];
  cameras?: CctvCamera[];
  ageMinutes: number | null;
  tier?: FallbackTier | "loading";
  /** The whole card reads in one language. Thai is not an afterthought: it is
   *  the language the mayor and the duty officers read it in. */
  lang?: HeadlineLang;
}): SituationHeadline {
  const th = opts.lang === "th";
  const now = opts.now ?? Date.now();
  const gauges = opts.tier === "scenario" ? [] : opts.gauges.filter(g => isCurrentObservation(g.observedAt, now));
  const basins = opts.basins ?? [];
  const cameras = opts.cameras ?? [];
  const feedFreshness = th ? freshnessTh(opts.ageMinutes, opts.tier) : freshnessOf(opts.ageMinutes, opts.tier);
  const observationAges = gauges.map(g => Math.max(0, Math.round((now - Date.parse(g.observedAt)) / 60_000)));
  const lo = Math.min(...observationAges); const hi = Math.max(...observationAges);
  const range = lo === hi ? `${lo}` : `${lo}–${hi}`;
  const freshness = observationAges.length ? `${th ? `ข้อมูลตรวจวัดอายุ ${range} นาที` : `Readings ${range} min old`} · ${feedFreshness}` : feedFreshness;

  if (gauges.length === 0) {
    return {
      level: "unknown",
      headline: th
        ? (opts.tier === "loading" ? "กำลังตรวจสอบสถานีวัดน้ำ…" : "ขณะนี้ไม่มีข้อมูลสถานีวัดน้ำ")
        : (opts.tier === "loading" ? "Checking the water gauges…" : "No water-gauge data right now"),
      detail: th ? "ไม่สามารถประเมินระดับน้ำในแม่น้ำได้หากไม่มีข้อมูลจากสถานี" : "The river levels can't be judged without the gauge feed.",
      action: th ? "ยืนยันระดับน้ำกับเจ้าหน้าที่เวรและทีมภาคสนามทันที ติดตามประกาศราชการระหว่างที่ข้อมูลขัดข้อง" : "Confirm current water levels with the duty officer and field team now. Check official warnings while the feed is unavailable.",
      freshness,
      gauge: null,
      camera: null,
    };
  }

  const byId = new Map(gauges.map((g) => [g.id, g]));
  const byCode = new Map(gauges.filter((g) => g.stationCode).map((g) => [g.stationCode as string, g]));
  const withCamera = (g: WaterGauge) => nearestCamera(g.lat, g.lng, cameras);

  // 1. Already over the bank.
  const over = gauges
    .filter((g) => g.bankMsl !== 0 && g.diffFromBank != null && g.diffFromBank >= 0)
    .sort((a, b) => (b.diffFromBank ?? 0) - (a.diffFromBank ?? 0))[0];
  if (over) {
    const lvl = over.levelMsl != null ? `${over.levelMsl.toFixed(2)} m` : "—";
    if (th) {
      const aboveTh = over.diffFromBank != null && over.diffFromBank > 0 ? ` สูงกว่าตลิ่ง ${over.diffFromBank.toFixed(2)} ม.` : "";
      return {
        level: "critical",
        headline: `${place(over)} ${over.diffFromBank === 0 ? "น้ำถึงตลิ่ง" : "น้ำล้นตลิ่ง"}${aboveTh}`,
        detail: `ระดับน้ำ ${lvl.replace(" m", " ม.")} · ${trendTh(over.trend)}${over.amphoe ? ` · ${over.amphoe}` : ""}`,
        action: `แจ้งเตือนประชาชนริม${over.riverName || "ลำน้ำนี้"} และส่งทีมตอบสนอง ยืนยันจากกล้องที่ใกล้ที่สุด`,
        freshness,
        gauge: over,
        camera: withCamera(over),
      };
    }
    const above = over.diffFromBank != null && over.diffFromBank > 0 ? ` by ${over.diffFromBank.toFixed(2)} m` : "";
    return {
      level: "critical",
      headline: `${place(over)} is ${over.diffFromBank === 0 ? "at" : "over"} its bank${above}`,
      detail: `Water level ${lvl} · ${over.trend === "unknown" ? "Trend unconfirmed" : over.trend}${over.amphoe ? ` · ${over.amphoe}` : ""}`,
      action: `Warn residents along ${over.riverName || "this waterway"} and send the response team. Confirm on the nearest camera.`,
      freshness,
      gauge: over,
      camera: withCamera(over),
    };
  }

  // 2–3. Soonest observed time-to-overtop from the basin ledger.
  let soonest: { h: number; snap: BasinWaterBalance["gauges"][number]; g: WaterGauge | undefined } | null = null;
  for (const b of basins) {
    for (const snap of b.gauges) {
      if (!byId.has(snap.id) && !(snap.code && byCode.has(snap.code))) continue;
      const h = snap.etaOvertopH;
      if (h == null || !Number.isFinite(h) || h <= 0) continue;
      if (!soonest || h < soonest.h) {
        soonest = { h, snap, g: byId.get(snap.id) ?? (snap.code ? byCode.get(snap.code) : undefined) };
      }
    }
  }
  if (soonest && soonest.h <= OVERTOP_WARNING_H) {
    const { h, snap, g } = soonest;
    const critical = h <= OVERTOP_CRITICAL_H;
    const name = g ? place(g) : snap.name;
    if (th) {
      const detailTh = [
        snap.freeboardM != null ? `ต่ำกว่าตลิ่ง ${snap.freeboardM.toFixed(2)} ม.` : null,
        snap.riseMPerH != null ? `น้ำขึ้น ${(snap.riseMPerH * 100).toFixed(0)} ซม./ชม.` : "น้ำกำลังขึ้น",
        snap.fullnessPct != null ? `เต็ม ${Math.round(snap.fullnessPct)}%` : null,
      ].filter(Boolean).join(" · ");
      return {
        level: critical ? "critical" : "warning",
        headline: `${name} อาจล้นตลิ่งในอีกประมาณ ${hoursTh(h)}`,
        detail: detailTh,
        action: critical
          ? `แจ้งเตือนประชาชนริม${g?.riverName || "ลำน้ำนี้"} ทันที เตรียมเครื่องสูบน้ำและทีมตอบสนอง`
          : `ให้ทีมตอบสนองของ${g?.amphoe || "อำเภอ"}เตรียมพร้อม และตรวจสอบอีกครั้งใน 1 ชั่วโมง`,
        freshness,
        gauge: g ?? null,
        hasEstimate: true,
        camera: g ? withCamera(g) : null,
      };
    }
    const detail = [
      snap.freeboardM != null ? `${snap.freeboardM.toFixed(2)} m below bank` : null,
      snap.riseMPerH != null ? `rising ${(snap.riseMPerH * 100).toFixed(0)} cm/h` : "rising",
      snap.fullnessPct != null ? `${Math.round(snap.fullnessPct)}% full` : null,
    ].filter(Boolean).join(" · ");
    return {
      level: critical ? "critical" : "warning",
      headline: `${name} may overtop in about ${hours(h)}`,
      detail,
      action: critical
        ? `Warn residents along ${g?.riverName || "this waterway"} now; put pumps and the response team on standby.`
        : `Put the ${g?.amphoe || "district"} response team on standby and check again in 1 hour.`,
      freshness,
      gauge: g ?? null,
      hasEstimate: true,
      camera: g ? withCamera(g) : null,
    };
  }

  // 4. LEVEL WATCH ranking — full channels / near RID critical, no ETA.
  const top = rankLevelWatch({ gauges, cameras })[0];
  if (top) {
    const level: StatusLevel = top.level === "critical" ? "critical" : top.level === "warning" ? "warning" : "watch";
    const nameWithRiver = top.river && !top.name.includes(top.river) ? `${top.name} (${top.river})` : top.name;
    if (th) {
      return {
        level,
        headline: `${nameWithRiver}: ${plainReasonTh(top.reason, top.reasonTh)} ${trendTh(top.trend)}`,
        detail: `ระดับน้ำ ${top.levelM != null ? `${top.levelM.toFixed(2)} ม.` : "—"}${top.refM != null ? ` · ${top.refKind === "critical" ? "ระดับวิกฤต" : "ตลิ่ง"} ${top.refM.toFixed(2)} ม.` : ""}${soonest ? ` · ค่าประมาณที่มีเกิน ${OVERTOP_WARNING_H} ชม. สถานีอื่นอาจไม่มีค่าประมาณ` : " · ยังประเมินเวลาล้นตลิ่งไม่ได้"}`,
        action: level === "watch"
          ? "ตรวจสอบในพื้นที่และเฝ้าระวังต่อ สถานีนี้ใกล้ระดับสูงสุดมากที่สุด"
          : "ตรวจสอบกล้องที่ใกล้ที่สุดและยืนยันสภาพพื้นที่กับเจ้าหน้าที่เวรทันที",
        freshness,
        gauge: byId.get(top.id) ?? null,
        camera: top.camera,
      };
    }
    const trend = top.trend === "rising" ? "and rising" : top.trend === "falling" ? "and falling" : "with no rise/fall signal reported";
    return {
      level,
      headline: `${nameWithRiver}: ${plainReason(top.reason)}, ${trend}`,
      detail: `Water level ${top.levelM != null ? `${top.levelM.toFixed(2)} m` : "—"}${top.refM != null ? ` · ${top.refKind === "critical" ? "critical" : "bank"} ${top.refM.toFixed(2)} m` : ""}${soonest ? ` · available estimate exceeds ${OVERTOP_WARNING_H} h; other stations may lack estimates` : " · overtopping time is not established"}`,
      action: level === "watch"
        ? "Verify locally and keep watching; this gauge is closest to its limit."
        : "Check the nearest camera and confirm conditions with the duty officer now.",
      freshness,
      gauge: byId.get(top.id) ?? null,
      camera: top.camera,
    };
  }

  const near = gauges.find(g => g.diffFromBank != null && g.diffFromBank >= -BANK_REVIEW_MARGIN_M);
  if (near) {
    return {
      level: "watch", gauge: near, camera: withCamera(near), freshness,
      headline: th ? `${near.name} อยู่ในเกณฑ์ตรวจสอบ` : `${near.name} is inside the local bank review margin`,
      detail: th ? "เกณฑ์นี้ไม่ใช่ประกาศเตือน" : "This threshold is a local check, not an official warning.",
      action: th ? "ตรวจยืนยันกับเจ้าหน้าที่เวร" : "Verify with the duty officer",
    };
  }

  // No ranked hazard is not proof of safety, especially with missing references.
  const assessed = gauges.filter(g => Number.isFinite(g.situationLevel) || Number.isFinite(g.fullnessPct) || Number.isFinite(g.diffFromBank)).length;
  return {
    level: "unknown",
    headline: th ? `ยังไม่พบสัญญาณระดับเฝ้าระวังจากข้อมูลที่ประเมินได้ ${assessed} แห่ง` : `No watch-level signal in ${assessed} assessable gauges`,
    detail: th ? `มีข้อมูลล่าสุด ${gauges.length} แห่ง · ไม่ใช่การยืนยันว่าปลอดภัย · ยังประเมินเวลาล้นตลิ่งไม่ได้` : `${gauges.length} recent stations; coverage may be incomplete. This is not an all-clear. Overtopping time is not established.`,
    action: th ? "ตรวจสอบสถานีที่ขาดข้อมูล กล้อง และรายงานภาคสนาม เฝ้าระวังต่อ" : "Check missing stations, cameras and field reports. Continue monitoring.",
    freshness, gauge: gauges[0], camera: withCamera(gauges[0]),
  };
}

/** "97% of bank" is analyst shorthand; the mayor reads a sentence. */
export function plainReason(reason: string): string {
  const pct = reason.match(/^(\d+)% of bank$/);
  if (pct) return `water is ${pct[1]}% of the way to the top of the bank`;
  if (reason === "over bank") return "water is over the bank";
  if (reason === "at/above critical level") return "water has reached the critical level";
  const gap = reason.match(/^([\d.]+) m below critical$/);
  if (gap) return `water is ${gap[1]} m from the critical level`;
  if (reason === "high (situation 4)") return "water is high";
  return reason;
}

// ── Thai ────────────────────────────────────────────────────────────────────

function trendTh(trend: string): string {
  return trend === "rising" ? "และกำลังสูงขึ้น" : trend === "falling" ? "และกำลังลดลง" : "ไม่มีรายงานแนวโน้มขึ้น/ลง";
}

function hoursTh(h: number): string {
  if (h < 1) return `${Math.max(1, Math.round(h * 60))} นาที`;
  return `${h < 10 ? h.toFixed(1) : Math.round(h)} ชั่วโมง`;
}

/** Plain Thai for a level-watch reason; falls back to the table's own Thai. */
export function plainReasonTh(reason: string, reasonTh: string): string {
  const pct = reason.match(/^(\d+)% of bank$/);
  if (pct) return `น้ำอยู่ที่ ${pct[1]}% ของระดับตลิ่ง`;
  if (reason === "over bank") return "น้ำล้นตลิ่ง";
  if (reason === "at/above critical level") return "น้ำถึงระดับวิกฤตแล้ว";
  const gap = reason.match(/^([\d.]+) m below critical$/);
  if (gap) return `น้ำต่ำกว่าระดับวิกฤต ${gap[1]} ม.`;
  if (reason === "high (situation 4)") return "ระดับน้ำสูง";
  return reasonTh || reason;
}

function ageWordsTh(min: number): string {
  if (min < 1) return "เมื่อสักครู่";
  if (min < 60) return `${Math.round(min)} นาทีที่แล้ว`;
  if (min < 1440) return `${Math.round(min / 60)} ชั่วโมงที่แล้ว`;
  return `${Math.round(min / 1440)} วันที่แล้ว`;
}

function freshnessTh(ageMinutes: number | null, tier: FallbackTier | "loading" | undefined): string {
  if (tier === "loading") return "กำลังโหลดข้อมูลสถานี…";
  if (ageMinutes == null || !Number.isFinite(ageMinutes)) return "ไม่ทราบเวลาดึงข้อมูลแหล่ง";
  const age = `ดึงข้อมูลแหล่ง${ageWordsTh(ageMinutes)}`;
  if (tier && tier !== "live") return `${age} · ไม่ใช่ข้อมูลสด (${tier}) — ถือเป็นภาพ ณ เวลาหนึ่ง`;
  return age;
}
