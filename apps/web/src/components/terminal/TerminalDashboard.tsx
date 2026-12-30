import { useEffect, useState } from "react";
import {
  BANK_REVIEW_MARGIN_M, latestDwrReports, floodSourceCoverage, hasDwrClassification, hasRainReading, hasRiverReading,
  isCurrentObservation, isObservationTier, selectFloodGauge,
  type AirQualityPoint, type EwsStation, type IntelligenceItem, type RainfallStation, type WaterGauge,
} from "@nst/shared";
import { API_BASE } from "../../lib/apiBase";
import { useFeed } from "../../hooks/useFeed";
import { useLocale } from "../../hooks/useLocale";
import { PanelHeader } from "../PanelHeader";
import { floodFeedSummary, gaugeEvidence } from "../../lib/gaugeReading";
import { summarizeAir, summarizeRain, summarizeWater } from "../../lib/sensorSituation";
import { ewsAlertState, ewsStatusLine, ewsStatusLineEn } from "../../lib/ewsOfficial";
import { safeUrl } from "../../lib/safeUrl";

const number = (n: number | null | undefined) => n != null && Number.isFinite(n) ? n.toLocaleString("en-GB", { maximumFractionDigits: 1 }) : "—";

export function TerminalDashboard({ onFlip }: { onFlip: () => void }) {
  const { t, locale, toggle } = useLocale();
  const lang = locale === "th" ? "th" : "en";
  const grid = useFeed<AirQualityPoint>(`${API_BASE}/api/air-quality`, 15 * 60_000);
  const stations = useFeed<AirQualityPoint>(`${API_BASE}/api/air-quality/air4thai`, 30 * 60_000);
  const gauges = useFeed<WaterGauge>(`${API_BASE}/api/water/gauges`, 60_000, 25_000);
  const rain = useFeed<RainfallStation>(`${API_BASE}/api/water/rain`, 60_000, 25_000);
  const ews = useFeed<EwsStation>(`${API_BASE}/api/water/ews`, 60_000, 25_000);
  const news = useFeed<IntelligenceItem>(`${API_BASE}/api/news`, 3 * 60_000);

  // Re-evaluate observation ages even when retries leave the payload untouched.
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const clock = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(clock);
  }, []);
  const reports = latestDwrReports(ews.data, now);
  const sources = {
    river: floodSourceCoverage(gauges.data, hasRiverReading, gauges.fallbackTier, gauges.excludedStationCount),
    rain: floodSourceCoverage(rain.data, hasRainReading, rain.fallbackTier, rain.excludedStationCount),
    official: floodSourceCoverage(reports, row => !row.stale && hasDwrClassification(row), ews.fallbackTier, ews.excludedStationCount),
  };
  const summary = floodFeedSummary(sources, now, lang);
  const dwr = ewsAlertState(isObservationTier(ews.fallbackTier) ? reports : [], now);
  const warning = (lang === "th" ? ewsStatusLine : ewsStatusLineEn)(dwr, {
    fromSnapshot: ews.retained || ews.fallbackTier !== "live",
  });
  const reviewCm = BANK_REVIEW_MARGIN_M * 100;
  const { gauge, state, current } = selectFloodGauge(gauges.data, gauges.fallbackTier, now);
  const evidence = gaugeEvidence(gauge, state, gauges.source, lang);
  const water = summarizeWater(current);
  const banks = current.filter(g => Number.isFinite(g.diffFromBank));
  const above = banks.filter(g => g.diffFromBank! > 0).length;
  const rainfall = summarizeRain(isObservationTier(rain.fallbackTier)
    ? rain.data.filter(r => isCurrentObservation(r.observedAt, now) && hasRainReading(r)) : []);
  const air = summarizeAir(isObservationTier(stations.fallbackTier)
    ? stations.data.filter(s => isCurrentObservation(s.observedAt, now)) : []);
  const time = (s: string) => s || t({ en: "Observation time unknown", th: "ไม่ทราบเวลาตรวจวัด" });
  return <main className="term" aria-label={t({ en: "Analyst data view", th: "ข้อมูลสำหรับนักวิเคราะห์" })}>
    <header className="term-head">
      <h1>{t({ en: "NST · Operational data", th: "NST · ข้อมูลปฏิบัติการ" })}</h1>
      <nav aria-label={t({ en: "Analyst navigation", th: "เมนูนักวิเคราะห์" })}>
        <a href="/data">{t({ en: "Data tables", th: "ตารางข้อมูล" })}</a>
        <button type="button" className="term-flip" onClick={toggle}>{lang === "th" ? "English" : "ไทย"}</button>
        <button type="button" className="term-flip" onClick={onFlip}>{t({ en: "MAP", th: "แผนที่" })}</button>
      </nav>
    </header>
    <div className="term-body">
      <div className="term-grid">
        <section className="term-panel term-water" aria-label={t({ en: "Water evidence", th: "ข้อมูลน้ำ" })}>
          <h2>{evidence.title}</h2>
          <p>{evidence.clock}</p>
          <p>{summary.label}</p>
          <p role="status">{warning}</p>
          <a href="/flood-ops">{evidence.action} · {t({ en: "Flood briefing", th: "บันทึกเฝ้าระวังน้ำท่วม" })}</a>
          <dl>
            <div><dt>{t({ en: "Above bank / gauges with bank reference", th: "ล้นตลิ่ง / สถานีที่มีระดับตลิ่ง" })}</dt><dd>{banks.length ? `${above} / ${banks.length}` : "—"}</dd></div>
            <div><dt>{t({ en: "Rising / recent gauges", th: "น้ำขึ้น / สถานีที่มีข้อมูลล่าสุด" })}</dt><dd>{current.length ? `${water.rising} / ${current.length}` : "—"}</dd></div>
            <div><dt>{t({ en: "Highest channel fullness", th: "สัดส่วนความจุลำน้ำสูงสุด" })}</dt><dd>{number(water.maxFullnessPct)} %</dd></div>
            <div><dt>{t({ en: "Highest 24 h rainfall", th: "ฝนสะสม 24 ชม. สูงสุด" })}</dt><dd>{number(rainfall.maxRain24h)} mm</dd></div>
            <div><dt>{t({ en: "Local review threshold", th: "เกณฑ์ตรวจสอบในพื้นที่" })}</dt><dd>{t({ en: `${reviewCm} cm below bank`, th: `ต่ำกว่าตลิ่ง ${reviewCm} ซม.` })}</dd></div>
          </dl>
        </section>
        <section aria-label={t({ en: "Air evidence", th: "ข้อมูลอากาศ" })} className="term-panel term-air">
          <h2>{t({ en: "Air · source comparison", th: "อากาศ · เปรียบเทียบแหล่งข้อมูล" })}</h2>
          <p>{t({ en: "Recent station maxima", th: "ค่าสูงสุดจากสถานีที่มีข้อมูลล่าสุด" })} · PM2.5 <b>{number(air.maxPm25)}</b> µg/m³ · AQI <b>{number(air.maxAqi)}</b></p>
          {[
            { title: t({ en: "PCD · Air4Thai stations", th: "คพ. · สถานี Air4Thai" }), feed: stations },
            { title: t({ en: "Open-Meteo · model grid estimate", th: "Open-Meteo · ค่าประมาณจากแบบจำลอง" }), feed: grid },
          ].map(({ title, feed }, index) => <section key={index}>
            <PanelHeader title={title} source={feed.data[0]?.source} ageMinutes={feed.data.length && feed.fallbackTier !== "scenario" ? feed.ageMinutes : null} fallbackTier={feed.fallbackTier === "loading" ? "unavailable" : feed.fallbackTier} />
            {feed.data.length ? feed.data.map(s => <div className="term-air-reading" key={`${s.source}:${s.station}`}>
              <h3>{s.station}</h3><p className="term-air-reading__value"><b>{number(s.pm25)}</b> µg/m³ PM2.5 · AQI {number(s.aqi)}</p>
              <p className="term-air-reading__clock">{t({ en: "Observed", th: "เวลาอ้างอิง" })} <time>{time(s.observedAt)}</time>{feed === stations && !isCurrentObservation(s.observedAt, now) && t({ en: " · Outside recent window", th: " · นอกช่วงเวลาล่าสุด" })}</p>
            </div>) : <p>{t({ en: "No usable readings", th: "ไม่มีข้อมูลที่ใช้ได้" })}</p>}
          </section>)}
          <p className="term-note">{t({ en: "Station concentrations and grid estimates are not interchangeable. AQI scales and averaging periods follow each provider; no cross-provider conversion is implied. A fresh fetch does not make the observation newer.", th: "ค่าจากสถานีและกริดแบบจำลองใช้แทนกันไม่ได้ ดัชนี AQI และช่วงเฉลี่ยเป็นไปตามผู้ให้ข้อมูล การดึงข้อมูลใหม่ไม่ได้ทำให้เวลาตรวจวัดใหม่ขึ้น" })}</p>
        </section>
        <section className="term-panel term-news" aria-label={t({ en: "News evidence", th: "ข้อมูลข่าว" })}>
          <h2>{t({ en: "News · reported events", th: "ข่าว · เหตุการณ์ที่รายงาน" })}</h2>
          <PanelHeader title={t({ en: "News", th: "ข่าว" })} source="multi-source" ageMinutes={news.data.length && news.fallbackTier !== "scenario" ? news.ageMinutes : null} fallbackTier={news.fallbackTier === "loading" ? "unavailable" : news.fallbackTier} />
          {news.data.length ? <ul>{news.data.slice(0, 8).map(n => <li key={n.id}>{safeUrl(n.sourceUrl) ? <a href={safeUrl(n.sourceUrl)!} target="_blank" rel="noreferrer">{n.title}</a> : n.title} <time>{n.publishedAt}</time></li>)}</ul> : <p>{t({ en: "No reports available; this is not an all-clear.", th: "ไม่มีรายงานที่ใช้ได้ ไม่ใช่การยืนยันว่าปลอดภัย" })}</p>}
        </section>
      </div>
    </div>
  </main>;
}
