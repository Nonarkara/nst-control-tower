export { gaugeTrendLabel as gaugeTrend } from "@nst/shared";
import { BANK_REVIEW_MARGIN_M, bankReadingText, floodSourceStatus, type FloodSource, type FloodSourceCoverage, type FloodSourceState, type WaterGauge } from "@nst/shared";

export { bankDistance, bankReadingText } from "@nst/shared";
type ReadingLanguage = "th" | "en";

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

export function bankReviewLabel(lang: ReadingLanguage) {
  const margin = BANK_REVIEW_MARGIN_M.toFixed(2);
  return lang === "th" ? `เกณฑ์ตรวจสอบในพื้นที่ ${margin} ม. จากตลิ่ง` : `Local bank review margin ${margin} m`;
}

export function gaugeEvidence(gauge: WaterGauge | null, state: FloodSourceState, source: string | undefined, lang: ReadingLanguage) {
  const th = lang === "th";
  const action = th ? "ตรวจยืนยันกับเจ้าหน้าที่เวร" : "Verify with the duty officer";
  if (!gauge) {
    const title = state === "checking" ? (th ? "กำลังตรวจสอบสถานีวัดน้ำ" : "Checking gauges")
      : state === "historical" ? (th ? "ข้อมูลระดับน้ำเกิน 2 ชม." : "Gauge readings older than 2 h")
      : (th ? "ยังไม่ทราบระดับน้ำ" : "Water level unknown");
    return { title, clock: gaugeSource(source, lang), action };
  }
  const label = gauge.stationCode ? `${gauge.name} (${gauge.stationCode})` : gauge.name;
  const title = `${label} · ${bankReadingText(gauge.diffFromBank, lang)}`;
  const retained = state === "retained" ? (th ? " · ข้อมูลเก็บล่าสุด" : " · Retained") : "";
  const clock = `${th ? "วัด" : "Observed"} ${gaugeObservationTime(gauge.observedAt, lang)} ICT · ${gaugeSource(source, lang)}${retained}`;
  return { title, clock, action };
}

export function floodFeedSummary(sources: Record<FloodSource, FloodSourceCoverage>, now: number, lang: ReadingLanguage) {
  const rows = Object.values(sources).map(source => floodSourceStatus(source, now));
  const total = rows.length;
  const retained = rows.filter(row => row.state === "retained").length;
  const recent = rows.filter(row => row.state === "current").length + retained;
  const checking = rows.filter(row => row.state === "checking").length;
  const incomplete = rows.some(row => row.usable < row.total);
  const th = lang === "th";
  const saved = retained ? (th ? ` · เก็บไว้ ${retained}` : ` · ${retained} retained`) : "";
  const short = checking === total ? (th ? "กำลังตรวจสอบ" : "Checking feeds")
    : (th ? `แหล่ง ${recent}/${total}` : `Feeds ${recent}/${total}`) + saved;
  const label = (th ? `${recent} จาก ${total} แหล่งมีข้อมูลใน 2 ชม.` : `${recent} of ${total} feeds have readings within 2 h`) + saved
    + (checking ? (th ? ` · กำลังตรวจสอบ ${checking}` : ` · ${checking} checking`) : "")
    + (incomplete ? (th ? " · สถานีรายงานไม่ครบ" : " · Partial station coverage") : "");
  return { short, label, recent, retained, checking, total, incomplete };
}
