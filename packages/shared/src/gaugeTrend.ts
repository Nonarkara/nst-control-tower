import type { WaterGauge } from "./types.js";

export function gaugeTrendLabel(
  gauge: Pick<WaterGauge, "trend"> & Partial<Pick<WaterGauge, "levelPrev">>,
  lang: "th" | "en",
): string {
  const thai = lang === "th";
  if (gauge.trend === "rising") return thai ? "กำลังขึ้น" : "Rising";
  if (gauge.trend === "falling") return thai ? "กำลังลด" : "Falling";
  if (gauge.trend === "stable" && Number.isFinite(gauge.levelPrev)) return thai ? "ทรงตัว" : "Steady";
  return thai ? "ยังไม่ยืนยันแนวโน้ม" : "Trend unconfirmed";
}
