export { gaugeTrendLabel as gaugeTrend } from "@nst/shared";
import type { WaterGauge } from "@nst/shared";

type ReadingLanguage = "th" | "en";

export function bankDistance(diffFromBank: number | null, lang: ReadingLanguage) {
  if (diffFromBank == null || !Number.isFinite(diffFromBank)) return null;
  const thai = lang === "th";
  if (diffFromBank === 0) return { value: thai ? "ถึงตลิ่ง" : "At bank", relation: "" };
  const cm = Math.round(Math.abs(diffFromBank) * 100);
  return {
    value: cm === 0 ? (thai ? "น้อยกว่า 1 ซม." : "<1 cm") : thai ? `${cm} ซม.` : `${cm} cm`,
    relation: diffFromBank > 0 ? (thai ? "เหนือตลิ่ง" : "above bank") : (thai ? "ต่ำกว่าตลิ่ง" : "below bank"),
  };
}

export function gaugeObservationTime(observedAt: string, lang: ReadingLanguage) {
  if (!Number.isFinite(Date.parse(observedAt))) return lang === "th" ? "ไม่ทราบเวลาที่วัด" : "Observation time unknown";
  return new Date(observedAt).toLocaleString(lang === "th" ? "th-TH" : "en-GB", {
    timeZone: "Asia/Bangkok", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  });
}

export function gaugeSource(source: string | undefined, lang: ReadingLanguage) {
  if (!source) return lang === "th" ? "ไม่ทราบแหล่งข้อมูล" : "Source unavailable";
  if (/flooddash/i.test(source)) return lang === "th" ? "สสน. ผ่าน FloodDash" : "HII via FloodDash";
  if (/thaiwater/i.test(source)) return lang === "th" ? "สสน. ThaiWater" : "HII ThaiWater";
  return source;
}

export function gaugeComparison(gauge: WaterGauge, lang: ReadingLanguage): string | null {
  const thai = lang === "th";
  if (gauge.trendComparedAt) {
    const time = gaugeObservationTime(gauge.trendComparedAt, lang);
    return thai ? `เทียบกับค่าที่วัด ${time} ICT` : `Compared with the observation at ${time} ICT`;
  }
  if (gauge.reportedTrend) {
    const { value, unit } = gauge.reportedTrend;
    const amount = new Intl.NumberFormat(lang, { maximumFractionDigits: 3, signDisplay: "exceptZero" }).format(value);
    return thai ? `ค่าที่แหล่งข้อมูลรายงาน ${amount} ${unit === "m" ? "ม." : "ม./ชม."} · ไม่ทราบช่วงเวลาเทียบ`
      : `Source reports ${amount} ${unit} · comparison window unknown`;
  }
  return null;
}
