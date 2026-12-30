import type { FallbackTier, WaterGauge } from "@nst/shared";
import type { CctvCamera } from "../map/layers";
import type { SituationHeadline as Reading } from "../lib/situationHeadline";
import { STATUS, type StatusLevel } from "../lib/status";
import { statusStyle } from "../lib/cityStatus";
import { useLocale } from "../hooks/useLocale";
import { bankDistance, bankReadingText, gaugeComparison, gaugeObservationTime, gaugeSource, gaugeTrend } from "../lib/gaugeReading";

const mapActions: Record<StatusLevel, { th: string; en: string }> = {
  critical: { th: "ประสานเวรทันที", en: "Duty response now" },
  warning: { th: "ตรวจสถานี", en: "Verify station" },
  watch: { th: "ตรวจสอบภาคสนาม", en: "Field check" },
  normal: { th: "ดูหลักฐาน", en: "View evidence" },
  unknown: { th: "ยืนยันกับเวรทันที", en: "Duty check now" },
};

interface Props {
  reading: Reading;
  source?: string;
  tier: FallbackTier | "loading";
  onFocus: (gauge: WaterGauge) => void;
  onOpenCamera: (camera: CctvCamera) => void;
  onOpenBrief?: () => void;
}

export function SituationHeadline({ reading: h, source, tier, onFocus, onOpenCamera, onOpenBrief }: Props) {
  const { locale } = useLocale();
  const lang = locale === "th" ? "th" : "en";
  const th = lang === "th";
  const st = STATUS[h.level];
  const gauge = h.gauge;
  const distance = gauge ? bankDistance(gauge.diffFromBank, lang) : null;
  const measured = gauge && distance && !h.hasEstimate;
  const label = gauge?.stationCode ? `${gauge.name} (${gauge.stationCode})` : gauge?.name;
  const snapshot = tier !== "live" && tier !== "loading"
    ? (th ? ` · ข้อมูลเก็บล่าสุด (${tier})` : ` · Retained (${tier})`)
    : "";
  const clock = gauge
    ? `${th ? "วัด" : "Observed"} ${gaugeObservationTime(gauge.observedAt, lang)} ICT · ${gaugeSource(source, lang)}${snapshot}`
    : h.freshness;
  const title = measured
    ? `${label} · ${bankReadingText(gauge.diffFromBank, lang)}`
    : h.headline;
  const trend = gauge && gaugeTrend(gauge, lang);
  const comparison = gauge && gaugeComparison(gauge, lang);

  if (onOpenBrief) return (
    <section className="map-situation" aria-label="Water map readout" style={statusStyle(h.level)} lang={lang}>
      <p className="map-situation__headline" aria-live="polite" aria-atomic="true">
        <span className="pc-glyph" aria-hidden="true">{st.glyph} </span>{h.level !== "unknown" && `${st[lang]} · `}{title}{measured && ` · ${trend}`}
      </p>
      <p className="map-situation__age">{clock}</p>
      <button className="btn" type="button" onClick={onOpenBrief}>
        <span>{mapActions[h.level][lang]} <span aria-hidden="true">→</span></span>
      </button>
    </section>
  );

  return (
    <section id="gauge-brief" tabIndex={-1} className="situation-headline" aria-label="Right now" style={statusStyle(h.level)} lang={lang}>
      <p className="situation-headline__level">
        <span className="pc-glyph" aria-hidden="true">{st.glyph}</span> {th ? `${st.th} · น้ำตอนนี้` : `${st.en} · Water right now`}
      </p>
      <div aria-live="polite" aria-atomic="true">
        <p className="situation-headline__title">{measured ? label : title}</p>
        {measured && <p className="situation-headline__reading"><strong>{bankReadingText(gauge.diffFromBank, lang)}</strong> · {trend}</p>}
        <p className="situation-headline__age">{clock}</p>
      </div>
      {!measured && <p className="situation-headline__detail num">{h.detail}</p>}
      <p className="situation-headline__action">
        {gauge && h.level !== "critical" && !h.hasEstimate
          ? (th ? "ยืนยันระดับน้ำกับเจ้าหน้าที่เวร" : "Confirm the reading with the duty officer.")
          : h.action}
      </p>
      <div className="situation-headline__buttons">
        {gauge && <button type="button" className="btn" onClick={() => onFocus(gauge)}>{th ? "ดูบนแผนที่" : "Show on map"}</button>}
        {h.camera && <button type="button" className="btn" onClick={() => onOpenCamera(h.camera!)}>{th ? "เปิดกล้องใกล้สถานี" : "Open nearest camera"}</button>}
        <a className="situation-headline__duty" href="/flood-ops#duty-actions">{th ? "แนวทางตรวจพื้นที่" : "Duty instructions"} →</a>
      </div>
      {gauge && !h.camera && <p className="situation-headline__age">{th ? "ไม่พบกล้องตรวจน้ำใกล้สถานี" : "No nearby water camera available"}</p>}
      {measured && <details className="situation-headline__detail">
        <summary>{th ? "ค่าตรวจวัดและเกณฑ์" : "Reading and reference"}</summary>
        <p>{h.detail}</p>
        {comparison && <p>{comparison}</p>}
      </details>}
    </section>
  );
}
