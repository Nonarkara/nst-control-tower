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

export function gaugeTrend(gauge: Pick<WaterGauge, "trend" | "levelPrev">, lang: ReadingLanguage) {
  const thai = lang === "th";
  if (gauge.trend === "rising") return thai ? "กำลังขึ้น" : "Rising";
  if (gauge.trend === "falling") return thai ? "กำลังลด" : "Falling";
  return Number.isFinite(gauge.levelPrev)
    ? (thai ? "ทรงตัว" : "Steady")
    : (thai ? "ยังไม่ยืนยันแนวโน้ม" : "Trend unconfirmed");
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
