import { bankReviewLabel, floodFeedSummary, gaugeEvidence, bankReadingText, gaugeComparison, gaugeObservationTime, gaugeSource, gaugeTrend } from "../lib/gaugeReading";
import { freshTimestamp } from "../lib/floodFreshness";
import { FLOOD_BULLETIN } from "../lib/floodBulletin";
import { useEffect, useState } from "react";
import { FLOOD_BRIEFING_BUDGET, BANK_REVIEW_MARGIN_M, latestDwrReports, gaugeWithReference, selectFloodGauge, isObservationTier, floodSourceCoverage, hasDwrClassification, hasRainReading, hasRiverReading, isCurrentObservation, floodSourceStatus } from "@nst/shared";
import { FloodSourceDetails, type FloodSources } from "./FloodSourceDetails";
import type { EwsStation, FloodOperations, RainfallStation, WaterGauge } from "@nst/shared";
import { API_BASE } from "../lib/apiBase";
import { useFeed } from "../hooks/useFeed";
import { ewsAlertState, ewsSoilState, ewsStatusLine, ewsStatusLineEn, ewsWaterRows, SOIL_PRIMED, type EwsWaterRow } from "../lib/ewsOfficial";
import type { CctvCamera } from "../map/layers";
import { CameraWaterWatch } from "./CameraWaterWatch";
import "../styles/flood-watch.css";

const date = (s: string | null | undefined, lang: "th" | "en" = "th") =>
  s && Number.isFinite(Date.parse(s)) ? gaugeObservationTime(s, lang) + " ICT"
    : lang === "th" ? "ไม่มีเวลาอ้างอิง" : "Time unavailable";
const mm = (n: number | null | undefined) => n != null && Number.isFinite(n) ? n.toFixed(1) : "—";
const metres = (n: number | null | undefined) => n != null && Number.isFinite(n) ? n.toFixed(2) : "—";
export const observationAgeMinutes = (s: string, now: number): number | "—" => {
  const elapsed = now - Date.parse(s);
  return Number.isFinite(elapsed) && elapsed >= -5 * 60_000 ? Math.max(0, Math.floor(elapsed / 60_000)) : "—";
};
const current = <T extends { observedAt: string }>(rows: T[], now: number) => rows.filter(r => isCurrentObservation(r.observedAt, now));
const isStale = (observedAt: string | null | undefined, now: number) => !isCurrentObservation(observedAt, now);
export const freeboard = (g: WaterGauge) => g.diffFromBank != null && Number.isFinite(g.diffFromBank) ? -g.diffFromBank : null;
export const priority = (gauges: WaterGauge[]) => [...gauges].sort((a, b) => (freeboard(a) ?? Infinity) - (freeboard(b) ?? Infinity));
export const wettest = (rain: RainfallStation[]) => [...rain].filter(r => r.rain24h != null).sort((a, b) => b.rain24h! - a.rain24h!);

/**
 * What the operator must see, and how much of it is current.
 *
 * EVERY station is shown. A reading that is 95 minutes old is still the best
 * evidence there is about that river, and the table already carries the
 * observation time and its age on every row — so nothing is presented as
 * current that is not.
 *
 * Filtering to the fresh stations only meant that when the gauges went
 * quiet — exactly when the water is coming — the river table emptied, the
 * near-bank warning disappeared with it, and the page said "cannot
 * summarise the situation" while 22 stations were sitting right there in
 * the payload. The page's own rule says "Incomplete coverage does not
 * cancel observed near-bank water"; that rule was not reachable, because
 * the near-bank check ran on the fresh subset.
 */
export function selectForBriefing(gauges: WaterGauge[], rain: RainfallStation[], now: number) {
  const freshWater = current(gauges, now).map(gaugeWithReference).filter(hasRiverReading);
  const freshRain = current(rain, now).filter(hasRainReading);
  const ordered = priority(gauges.map(gaugeWithReference).filter(g => observationAgeMinutes(g.observedAt, now) !== "—"));
  return {
    gauges: ordered,
    rain: wettest(rain),
    freshWater,
    freshRain,
    near: ordered.filter(g => freeboard(g) != null && freeboard(g)! <= BANK_REVIEW_MARGIN_M),
    staleWater: gauges.length - freshWater.length,
    staleRain: rain.length - freshRain.length,
  };
}

export function brief(data: FloodOperations, now: number, sources: FloodSources, ews?: { status: string; stations: EwsWaterRow[] }, english = false) {
  const decision = selectFloodGauge(data.gauges, sources.river.tier, now);
  const lang = english ? "en" : "th";
  const evidence = gaugeEvidence(decision.gauge, decision.state, data.waterMeta.source, lang);
  const summary = [evidence.title, evidence.clock, evidence.action, floodFeedSummary(sources, now, lang).label];
  const gauges = isObservationTier(sources.river.tier) ? selectForBriefing(data.gauges, data.rain, now).gauges.slice(0, 5) : [];
  const rain = isObservationTier(sources.rain.tier) ? wettest(data.rain).slice(0, 4) : [];
  if (english) return [
    "NST · Flood Watch", ...summary,
    `${bankReviewLabel(lang)} · not an official warning`, ews?.status,
    ...(["river", "rain", "official"] as const).map((key, index) => {
      const { state, usable, total } = floodSourceStatus(sources[key], now);
      return [ ["Water", "Rain", "DWR"][index], state, total ? `${usable}/${total} stations within 2 h` : "No station reports" ].join(" · ");
    }),
    ...rain.map(row => `${row.name} · ${mm(row.rain24h)} mm/24 h · ${date(row.observedAt, "en")}${isStale(row.observedAt, now) ? " · stale" : ""}`),
    "https://nst.nonarkara.org/flood-ops#duty-actions",
  ].join("\n");
  const coverage = (kind: "river" | "rain") => {
    const { usable, total, state } = floodSourceStatus(sources[kind], now);
    return total ? `${usable} จาก ${total} สถานีมีข้อมูลภายใน 2 ชม.${state === "retained" ? " · ข้อมูลเก็บล่าสุด" : ""}`
      : "ไม่มีข้อมูลสถานีให้ตรวจสอบ";
  };
  // The official warning state comes first: it is the only statement on this
  // page that carries the authority's own judgement, and the mayor must not
  // have to infer it from a table of levels.
  const ewsLines = ews ? [
    ews.status,
    ...ews.stations.map(r => `• ${r.station.name} (${r.station.amphoe}) ระดับน้ำ ${r.level.toFixed(2)} ม. · เกณฑ์เตือน DWR ${r.alertLevel.toFixed(2)} ม. · ${r.margin <= 0 ? `ถึง/เกินเกณฑ์ ${Math.abs(r.margin).toFixed(2)} ม.` : `เหลือ ${r.margin.toFixed(2)} ม.`} · วัด ${date(r.station.observedAt)} (${observationAgeMinutes(r.station.observedAt, now)} นาที${r.current ? "" : " · ล้าสมัย"})`),
  ] : [];
  return ["บันทึกเฝ้าระวังน้ำท่วมเพื่อประกอบการตัดสินใจ — เทศบาลนครนครศรีธรรมราช", ...summary, bankReviewLabel(lang), `จัดทำ ${new Date(now).toLocaleString("th-TH", { timeZone: "Asia/Bangkok" })} · ข้อมูลประมวลผล ${date(data.generatedAt)}`, "ไม่ใช่ประกาศราชการ และไม่ใช่การคาดการณ์น้ำท่วมรายถนน", now < Date.parse(FLOOD_BULLETIN.recheckAt) ? `${FLOOD_BULLETIN.title} ออก ${date(FLOOD_BULLETIN.issuedAt)} · ${FLOOD_BULLETIN.summary}` : `ประกาศอ้างอิง ${date(FLOOD_BULLETIN.issuedAt)} หมดรอบแล้ว · ตรวจประกาศล่าสุดจากกรมอุตุนิยมวิทยา`, `ต้องตรวจประกาศรอบใหม่หลัง ${date(FLOOD_BULLETIN.recheckAt)} ที่ ${FLOOD_BULLETIN.source}`, "", ...ewsLines, ...(ewsLines.length ? [""] : []), `ระดับน้ำ · ${coverage("river")}`, `ฝน · ${coverage("rain")}`, "", "ข้อสังเกตจากสถานี (ปริมาณฝนสะสม 24 ชั่วโมง ไม่ใช่ฝนที่จะตกเพิ่ม):", ...(rain.length ? [] : ["• ไม่มีข้อมูลสถานีฝนเลย — ประเมินไม่ได้"]), ...rain.map(r => `• ${r.name} (${r.amphoe}) ${mm(r.rain24h)} มม./24 ชม. · วัด ${date(r.observedAt)} (${observationAgeMinutes(r.observedAt, now)} นาที${isStale(r.observedAt, now) ? " · ล้าสมัย" : ""})`), "", "จุดติดตามระดับน้ำ:", ...(gauges.length ? [] : ["• ไม่มีข้อมูลสถานีน้ำเลย — ประเมินไม่ได้"]), ...gauges.map(g => `• ${g.name} ${g.stationCode ?? ""}: ${bankReadingText(g.diffFromBank, "th")} · ${gaugeTrend(g, "th")} · ${gaugeSource(data.waterMeta.source, "th")} · วัด ${date(g.observedAt)} (${observationAgeMinutes(g.observedAt, now)} นาที${isStale(g.observedAt, now) ? " · ล้าสมัย" : ""})`), "", `แบบจำลองฝนล่วงหน้า (ไม่ใช่ฝนตรวจวัด) ดึงเมื่อ ${date(data.weatherFetchedAt)}${!freshTimestamp(data.weatherFetchedAt, now, 30 * 60_000) ? " — ข้อมูลล้าหลัง/ขาด ไม่ใช้เป็นพยากรณ์ปัจจุบัน" : ""}:`, ...(freshTimestamp(data.weatherFetchedAt, now, 30 * 60_000) ? data.weather : []).map(p => `• ${p.nameTh}: 6 ชม. ${mm(p.rain6hMm)} / 12 ชม. ${mm(p.rain12hMm)} / 24 ชม. ${mm(p.rain24hMm)} มม. · สูงสุดรายชั่วโมง ${mm(p.peakHourMm)} มม. เวลา ${date(p.peakAt)}`), "", `ดัชนีฝนก่อนหน้า FloodDash: ${data.context.wetness ? `${data.context.wetness.band}, API ${data.context.wetness.api} (ดัชนี ไม่ใช่ค่าความชื้นดินตรวจวัด)` : "ไม่มีข้อมูล"}`, "ภูมิประเทศ: ต้นน้ำท่าดีฝั่งตะวันออกเขาหลวง–คีรีวง/ลานสกา → คลองเข้าเมือง → ปากนคร/อ่าวไทย; ลุ่มน้ำตาปีและคลองกลายแยกจากเส้นทางนี้ ห้ามบวกน้ำข้ามสันปันน้ำ", "ข้อเสนอการปฏิบัติ: จัดเวรติดตามต้นน้ำ–คลองในเมือง–ทางออกทะเล; ตรวจเครื่องสูบ ทางระบาย จุดอุดตัน และเส้นทางเข้าถึงกลุ่มเปราะบาง; ยืนยันระดับใกล้ตลิ่งกับเจ้าหน้าที่ก่อนตัดสินใจ; ไม่ใช้ภาพมืดหรือการไม่มีสัญญาณ CV เป็นหลักฐานว่าปลอดภัย", `ช่องว่างข้อมูล: ${data.gaps.join("; ") || "ตรวจเวลาอ้างอิงแต่ละแหล่งด้านล่าง"}`, "ติดตามประกาศ อต. 1182 / ปภ. 1784 / อปท. ในพื้นที่", "https://www.tmd.go.th/warning-and-events/warning-storm", "https://nakhonsithammarat.thaiwater.net/wl", "https://flood.nonarkara.org/", "https://nst.nonarkara.org/flood-ops"].join("\n");
}

export default function FloodWatchPage() {
  const feed = useFeed<FloodOperations>(`${API_BASE}/api/flood/operations`, 60_000, FLOOD_BRIEFING_BUDGET.clientMs);
  const cameras = useFeed<CctvCamera>(`${API_BASE}/api/cctv/nst-municipality`, 5 * 60_000);
  // DWR's early-warning network — the only source here that carries the
  // authority's own alert tier and per-station alert level. It reached the
  // map lens but never this briefing.
  const ewsFeed = useFeed<EwsStation>(`${API_BASE}/api/water/ews`, 60_000, 25_000);
  const [now, setNow] = useState(Date.now());
  const [english, setEnglish] = useState(false);
  const [copy, setCopy] = useState<{ lang: "en" | "th"; message: string } | null>(null);
  useEffect(() => { document.documentElement.lang = "th"; document.title = "เฝ้าระวังน้ำท่วม นครศรีธรรมราช | NST"; const id = setInterval(() => setNow(Date.now()), 30_000); return () => clearInterval(id); }, []);
  useEffect(() => {
    // A hash link from the map can arrive before this lazy route is mounted.
    if (window.location.hash !== "#duty-actions") return;
    const frame = requestAnimationFrame(() => {
      const duty = document.getElementById("duty-actions");
      duty?.focus({ preventScroll: true });
      duty?.scrollIntoView({ block: "start" });
    });
    return () => cancelAnimationFrame(frame);
  }, []);
  const data = feed.data[0];
  const retainedBriefing = feed.retained || (data && !freshTimestamp(data.generatedAt, now, 120_000));
  const dwrReports = latestDwrReports(ewsFeed.data, now);
  const floodSources = {
    river: floodSourceCoverage(data?.gauges ?? [], hasRiverReading, data?.waterMeta.fallbackTier === "live" && retainedBriefing ? "cache" : data?.waterMeta.fallbackTier ?? feed.fallbackTier, data?.waterMeta.excludedStationCount, data?.waterMeta.note),
    rain: floodSourceCoverage(data?.rain ?? [], hasRainReading, data?.rainMeta.fallbackTier === "live" && retainedBriefing ? "cache" : data?.rainMeta.fallbackTier ?? feed.fallbackTier, data?.rainMeta.excludedStationCount, data?.rainMeta.note),
    official: floodSourceCoverage(dwrReports, row => !row.stale && hasDwrClassification(row), ewsFeed.fallbackTier, ewsFeed.excludedStationCount, ewsFeed.note),
  };
  const coverageLabels = [
    ["river", "น้ำ", "Water"],
    ["rain", "ฝน", "Rain"],
    ["official", "DWR", "DWR"],
  ] as const;
  const { gauges, rain, freshWater, freshRain, near, staleWater, staleRain } = selectForBriefing(
    isObservationTier(floodSources.river.tier) ? data?.gauges ?? [] : [],
    isObservationTier(floodSources.rain.tier) ? data?.rain ?? [] : [], now);
  const decision = selectFloodGauge(data?.gauges ?? [], floodSources.river.tier, now);
  const highest = decision.gauge;
  const lang = english ? "en" : "th";
  const evidence = gaugeEvidence(highest, decision.state, data?.waterMeta.source, lang);
  const stale = retainedBriefing || !data || !freshWater.length || !freshRain.length || !freshTimestamp(data.generatedAt, now, 15 * 60_000) || !!feed.error || data.waterMeta.fallbackTier !== "live" || data.rainMeta.fallbackTier !== "live";
  const modelOld = !freshTimestamp(data?.weatherFetchedAt, now, 30 * 60_000);
  const currentNear = near.filter(g => !isStale(g.observedAt, now));
  const historicalNear = near.length - currentNear.length;
  const unknownBanks = gauges.filter(g => freeboard(g) == null).length;
  const dwr = isObservationTier(ewsFeed.fallbackTier) ? dwrReports : [];
  const ewsAlert = ewsAlertState(dwr, now);
  const ewsRows = ewsWaterRows(dwr, now);
  const ewsAtLevel = ewsRows.filter(r => r.current && r.margin <= 0);
  const ewsOld = ewsRows.filter(r => !r.current);
  const ewsSoil = ewsSoilState(dwr, 3, now);
  const ewsFromSnapshot = ewsFeed.retained || ewsFeed.fallbackTier !== "live";
  const activeOfficialWarning = !ewsFromSnapshot && ewsAlert.maxTier >= 1;
  const ewsStatus = ewsStatusLine(ewsAlert, { fromSnapshot: ewsFromSnapshot });
  const ewsStatusEn = ewsStatusLineEn(ewsAlert, { fromSnapshot: ewsFromSnapshot });
  const comparison = highest && gaugeComparison(highest, english ? "en" : "th");
  const nearStatus = currentNear.length
    ? `${currentNear.length} สถานีใกล้/ถึงตลิ่ง: ให้ตรวจยืนยันต่อเนื่อง`
    : historicalNear
      ? "สถานการณ์ปัจจุบันยังไม่ยืนยัน · ตรวจสอบระดับใกล้ตลิ่งที่เคยวัดกับเจ้าหน้าที่"
      : stale
        ? "ข้อมูลยังไม่ครบ · ยังสรุปสถานการณ์ไม่ได้"
        : "ติดตามสถานีและฝนต่อเนื่อง — ไม่มีสัญญาณไม่เท่ากับปลอดภัย";
  const status = <div className={`flood-watch-status ${near.length || activeOfficialWarning ? "flood-watch-status--watch" : ""} ${activeOfficialWarning ? "flood-watch-status--official" : ""}`} role="status"><strong>{activeOfficialWarning ? ewsStatus : nearStatus}</strong>{activeOfficialWarning && <span>{nearStatus}</span>}{!activeOfficialWarning && <span className="flood-watch-official">{ewsStatus}</span>}{near.length > 0 && stale && <span>ข้อมูลบางแหล่งขาดช่วง · ยังต้องตรวจสอบระดับน้ำที่เคยวัดได้</span>}<small>{ewsFeed.fallbackTier === "unavailable" ? "DWR ไม่พร้อม · ระบบจะลองใหม่" : `DWR ดึงข้อมูล ${date(ewsFeed.loadedAt)}`}</small></div>;
  useEffect(() => { document.documentElement.lang = english ? "en" : "th"; }, [english]);
  return <main className="flood-watch" lang={english ? "en" : "th"}>
    <header className="flood-watch-head">
      <a href="/" aria-label="NST · กลับแผนที่เมือง">← {english ? "Map" : "แผนที่"}</a>
      <h1 lang={english ? "en" : "th"}>{english ? "Flood Watch · NST" : "เฝ้าระวังต้นน้ำ · นครศรีฯ"}</h1>
      <button type="button" className="flood-watch-language" onClick={() => { setCopy(null); setEnglish(!english); }}
        aria-label={english ? "รายละเอียดภาษาไทย" : "English summary"} lang={english ? "th" : "en"}>
        {english ? "ไทย" : "EN"}
      </button>
    </header>
    {!english && activeOfficialWarning && status}
    <section className="flood-watch-decision" aria-label={english ? "Station to verify" : "สถานีที่ต้องตรวจยืนยัน"}>
      <div className="flood-watch-decision__reading">
        {highest ? <>
          <h2 className="flood-watch-station">{highest.name}{highest.stationCode && ` · ${highest.stationCode}`}</h2>
          <div className="flood-watch-focal">
            <p className="flood-watch-distance">{bankReadingText(highest.diffFromBank, lang)}</p>
            <p>{gaugeTrend(highest, lang)}</p>
            <p className="flood-watch-clock">
              {evidence.clock}
              {Number.isFinite(highest.levelMsl) && <> · <span className="flood-watch-unit">{english ? "Level" : "ผิวน้ำ"} {metres(highest.levelMsl)} {english ? "m" : "ม."} MSL</span></>}
              {Number.isFinite(highest.bankMsl) && <> · <span className="flood-watch-unit">{english ? "Bank" : "ตลิ่ง"} {metres(highest.bankMsl)} {english ? "m" : "ม."} MSL</span></>}
            </p>
          </div>
        </> : <><h2>{evidence.title}</h2><p>{evidence.clock}</p></>}
        <a className="flood-watch-verify" href={english ? "#duty-actions-en" : "#duty-actions"}>{evidence.action} <span aria-hidden="true">→</span></a>
      </div>
      <div className="flood-watch-decision__official">
        {english ? <><h2>DWR warning status</h2><p role="status">{ewsStatusEn}</p></> : <>
        <h2>สถานะเตือนและพื้นที่เฝ้าระวัง</h2>
        {!activeOfficialWarning && status}
        <p className="flood-watch-intro">ข้อมูลประกอบการจัดเวร · ไม่ใช่ประกาศราชการ<br />ยังระบุเวลาและความลึกของน้ำท่วมรายถนนไม่ได้</p>
        </>}
      </div>
    </section>
    <div className="flood-watch-print-sources"><FloodSourceDetails sources={floodSources} now={now} thai={!english} /></div>
    <div className="flood-watch-utilities">
      <details className="flood-watch-source-detail">
        <summary>
          <span className="watch-sources-title">{english ? "Sources" : "แหล่งข้อมูล"} <span aria-hidden="true">▾</span></span>
          {coverageLabels.map(([key, th, en]) => {
            const {state, usable, total} = floodSourceStatus(floodSources[key], now);
            const checking = state === "checking";
            const current = state === "current" && total > 0 && usable > 0;
            const value = current ? `${usable}/${total}`
              : checking ? "…" : state === "retained" ? `${usable}/${total} ${english ? "retained" : "เก็บไว้"}`
              : (english ? "No recent data" : "ไม่พร้อม");
            return <span key={key} className="watch-source" data-state={current ? "current" : state}>
              {english ? en : th} <b>{value}</b>
            </span>;
          })}
        </summary>
        <p>{english ? "Briefing generated" : "ประมวลผล"} {date(data?.generatedAt, english ? "en" : "th")}</p>
        <p>{english ? "FloodDash context" : "ข้อมูลประกอบจาก FloodDash"} · {
          data?.context.wetness || data?.context.rainTrend || data?.context.tmd
            ? `${english ? "Retrieved" : "ดึงข้อมูล"} ${date(data.context.fetchedAt, english ? "en" : "th")}`
            : english ? "Unavailable" : "ไม่พร้อม"
        }{data?.context.errors.length ? (english ? " · Some context missing" : " · ข้อมูลบางส่วนไม่พร้อม") : ""}</p>
        <p>{bankReviewLabel(lang)}</p>
        {comparison && <p>{comparison}</p>}
        <FloodSourceDetails sources={floodSources} now={now} thai={!english} />
      </details>
      <div className="flood-watch-actions">
        <a href={english ? "/city-compare?lang=en" : "/city-compare"}>{english ? "Compare stations" : "เทียบสถานี"}</a>
        <a href="/flood-map">{english ? "Terrain and flood map" : "แผนที่ภูมิประเทศและน้ำท่วม"}</a>
        <button aria-label={english ? "Refresh data" : "ปรับปรุงข้อมูล"} onClick={() => { feed.refetch(); ewsFeed.refetch(); }}>{english ? "Refresh" : "ปรับปรุง"}</button>
        <button aria-label={english ? "Copy brief" : "คัดลอกส่งต่อให้นายกฯ"} disabled={!data} onClick={async () => {
          try {
            await navigator.clipboard.writeText(brief(data!, now, floodSources, { status: english ? ewsStatusEn : ewsStatus, stations: ewsRows.slice(0, 3) }, english));
            setCopy({ lang, message: english ? "Brief copied" : "คัดลอกบันทึกพร้อมเวลาและแหล่งข้อมูลแล้ว" });
          } catch {
            setCopy({ lang, message: english ? "Copy failed. Use Print or save PDF." : "คัดลอกไม่ได้ — ใช้พิมพ์ / บันทึก PDF" });
          }
        }}>{english ? "Copy brief" : "คัดลอก"}</button>
        <button aria-label={english ? "Print or save PDF" : "พิมพ์ / PDF"} onClick={() => window.print()}>{english ? "Print" : "พิมพ์"}</button>
      </div>
    </div>
    {copy?.lang === lang && <p role="status">{copy.message}</p>}
    {english && <section lang="en" aria-label="English operational summary">
      <h2>Station evidence · Nakhon Si Thammarat</h2>
      {unknownBanks > 0 && <p>{unknownBanks} stations have no verified bank distance and are excluded from bank ranking.</p>}
      <p><strong>{currentNear.length
        ? `${currentNear.length} current station(s) within 0.30 m of the bank or above it. Verify with local officers now.`
        : historicalNear
          ? "Current conditions unconfirmed. Verify previously observed near-bank water with local officers."
          : stale
            ? "Incomplete observations — current flood conditions cannot be established."
            : "Keep checking water levels and rainfall. No signal does not mean safe."}</strong></p>
      <p>Province-wide station screening, not a street flood forecast. The 0.30 m margin is a local review policy, not an official warning threshold. Not all provincial rivers flow into the city.</p>
      <p><strong>DWR station thresholds</strong> The alert tier and each station's alert level are DWR's own: they are neither the local 0.30 m review policy nor a distance to bank, and they cover village stations the river gauges do not.</p>
      {ewsRows.length > 0 && <><h3>DWR water-level stations · each station against DWR's own alert level{ewsFromSnapshot && " · Retained"}</h3><div className="flood-watch-table"><table><thead><tr><th>Station</th><th>Level (m)</th><th>DWR alert (m)</th><th>Margin</th><th>Observed</th></tr></thead><tbody>{ewsRows.slice(0, 10).map(r => <tr key={r.station.id}><th>{r.station.name}<small>{r.station.amphoe}</small></th><td>{r.level.toFixed(2)}</td><td>{r.alertLevel.toFixed(2)}</td><td className={r.margin <= 0 ? "flood-watch-alert" : undefined}>{r.margin <= 0 ? `at/over ${Math.abs(r.margin).toFixed(2)} m` : `${r.margin.toFixed(2)} m`}</td><td>{date(r.station.observedAt, "en")}<small>{observationAgeMinutes(r.station.observedAt, now)} min{r.current ? "" : " · stale"}</small></td></tr>)}</tbody></table></div></>}
      <h3>Observed water · relative to bank</h3>
      <div className="flood-watch-table"><table><thead><tr><th>Station</th><th>Relative to bank</th><th>Trend</th><th>Observed (source time)</th></tr></thead><tbody>{gauges.slice(0, 10).map(g => <tr key={g.id}><th>{g.name}<small>{g.stationCode}</small></th><td>{bankReadingText(g.diffFromBank, "en")}</td><td>{gaugeTrend(g, "en")}</td><td>{date(g.observedAt, "en")}<small>{observationAgeMinutes(g.observedAt, now)} min{isStale(g.observedAt, now) ? " · stale" : ""}</small></td></tr>)}</tbody></table></div>
      {!gauges.length && <p>No usable water observations. River conditions are unknown.</p>}
      <h3>Observed rainfall · previous 24 hours</h3>
      <div className="flood-watch-table"><table><thead><tr><th>Station</th><th>24 h (mm)</th><th>Observed (source time)</th></tr></thead><tbody>{rain.slice(0, 10).map(r => <tr key={r.id}><th>{r.name}</th><td>{mm(r.rain24h)}</td><td>{date(r.observedAt, "en")}<small>{observationAgeMinutes(r.observedAt, now)} min{isStale(r.observedAt, now) ? " · stale" : ""}</small></td></tr>)}</tbody></table></div>
      {!rain.length && <p>No recent rainfall observations. This does not establish that rain has stopped.</p>}
      <h3>Forecast model · separate from measurements</h3>
      <p>{modelOld ? "Forecast retrieval is stale, missing or has an invalid timestamp. Do not use old values as a current forecast." : `Open-Meteo retrieved ${data?.weatherFetchedAt}. Model issue time unavailable. Model guidance is not radar or a calibrated inundation prediction.`}</p>
      {!modelOld && <ul>{data?.weather.map(p => <li key={p.key}>{p.nameTh}: 6 / 12 / 24 h from {p.rainWindowStartsAt ? date(p.rainWindowStartsAt, "en") : "unavailable"} = {mm(p.rain6hMm)} / {mm(p.rain12hMm)} / {mm(p.rain24hMm)} mm.</li>)}</ul>}
      <p>Measured soil moisture from DWR: {ewsSoil.measured} stations report it, {ewsSoil.primed} at or above {SOIL_PRIMED}% (primed ground){ewsSoil.measured ? `, wettest ${ewsSoil.wettest[0]?.name} at ${Math.round(ewsSoil.wettest[0]?.soilMoisture ?? 0)}%` : ""}. Saturated ground is a precursor to runoff, not a warning.</p>
      <h3 id="duty-actions-en" tabIndex={-1}>Duty actions</h3><ul><li>Check the Tha Dee headwaters east of Khao Luang, city canals and Pak Nakhon outlet; do not combine flows across watershed divides.</li><li>Inspect pumps, blocked drains, backup power and access to vulnerable residents.</li><li>Confirm near-bank readings with field staff and follow the local emergency plan.</li><li>Dark, stale or unchanged camera images cannot establish safety. Camera comparison requires an operator and human verification.</li></ul>
      <p>{stale ? "Some water/rain observations or synthesis data are missing or old. " : ""}Fresh water stations: {freshWater.length}; fresh rain stations: {freshRain.length}. Refreshing the page does not refresh an observation.</p>
      <p><a href="https://www.tmd.go.th/warning-and-events/warning-storm">Read the latest official TMD warning</a>. The bulletin dated {FLOOD_BULLETIN.issuedAt} on this page is historical once its recheck time has passed. Official decisions remain with local authorities.</p>
      <p>Use the Thai detail view for camera comparison, geography and full source gaps.</p>
    </section>}
    <div hidden={english} className="flood-watch-layout"><section className="flood-watch-main">
      <section aria-label="ระดับน้ำที่ต้องติดตาม">
        <h2>สถานีที่ต้องติดตาม</h2>
        {unknownBanks > 0 && <p className="watch-bank-note">ไม่ทราบระยะถึงตลิ่ง {unknownBanks} สถานี · ไม่นำมาจัดอันดับ</p>}
        <div className="flood-watch-table">
          <table>
            <thead><tr><th scope="col">สถานี / ทางน้ำ</th><th scope="col">ระดับเทียบตลิ่ง</th><th scope="col">เวลาที่วัด / แนวโน้ม</th></tr></thead>
            <tbody>{gauges.slice(0, 10).map(g => (
              <tr key={g.id}>
                <th scope="row"><a href={`https://www.google.com/maps?q=${g.lat},${g.lng}`} target="_blank" rel="noreferrer">{g.name}</a><small>{g.stationCode} · {g.riverName || g.amphoe}</small></th>
                <td>{bankReadingText(g.diffFromBank, "th")}</td>
                <td>{date(g.observedAt)}<small>{gaugeTrend(g, "th")} · {observationAgeMinutes(g.observedAt, now)} นาที{isStale(g.observedAt, now) ? " · ล้าสมัย" : ""}</small></td>
              </tr>
            ))}</tbody>
          </table>
        </div>
        {!gauges.length && <p>ไม่มีข้อมูลสถานีน้ำเลย — ห้ามอ่านว่าแม่น้ำปกติ</p>}
        <p className="flood-watch-table-note">30 ซม. คือเกณฑ์จัดลำดับการตรวจของเวร · ไม่ใช่ทุกสถานีไหลเข้าตัวเมือง</p>
        {staleWater > 0 && <p className="flood-watch-gap">{staleWater} สถานีในชุดข้อมูลมีข้อมูลเก่าหรือไม่ทราบเวลาวัด</p>}
      </section>
      <section aria-label="สถานีระดับน้ำ DWR เทียบเกณฑ์เตือนของ DWR">
        <h2>สถานีระดับน้ำ DWR — เทียบกับเกณฑ์เตือนของ DWR เอง</h2>
        <p>DWR กำหนดระดับที่จะยกระดับเตือนไว้เองทุกสถานี เป็นเกณฑ์ของหน่วยงาน ไม่ใช่ระยะถึงตลิ่งของตารางข้างบน และไม่ใช่เกณฑ์ 30 ซม. ที่เราใช้คัดงานตรวจของเวร</p>
        {ewsRows.length > 0 ? <>
          <p className={ewsAtLevel.length ? "flood-watch-alert" : undefined}>
            {ewsFromSnapshot && "ข้อมูลเก็บล่าสุด · ยังไม่ยืนยันสถานะปัจจุบัน · "}{ewsRows.length} สถานีที่มีเกณฑ์ของ DWR เอง · {ewsAtLevel.length ? `${ewsAtLevel.length} ถึง/เกินเกณฑ์แล้ว` : ewsRows.some(r => r.current) ? "ไม่พบระดับถึงเกณฑ์ในสถานีที่มีรายงานปัจจุบัน" : "ยังยืนยันระดับเทียบเกณฑ์ปัจจุบันไม่ได้"}{ewsOld.length ? ` · อีก ${ewsOld.length} สถานีไม่มีรายงานปัจจุบันที่ยืนยันได้ (เก่า/เวลาไม่พร้อม — แสดงค่าล่าสุด ไม่ใช่ค่าปัจจุบัน)` : ""}
          </p>
          <div className="flood-watch-table"><table>
            <thead><tr><th>สถานี / อำเภอ</th><th>ระดับน้ำ (ม.)</th><th>เกณฑ์ DWR (ม.)</th><th>เหลือถึงเกณฑ์</th><th>วัดเมื่อ</th></tr></thead>
            <tbody>{ewsRows.slice(0, 10).map(r => <tr key={r.station.id}>
              <th><a href={`https://www.google.com/maps?q=${r.station.lat},${r.station.lng}`} target="_blank" rel="noreferrer">{r.station.name}</a><small>{r.station.amphoe}</small></th>
              <td>{r.level.toFixed(2)}</td>
              <td>{r.alertLevel.toFixed(2)}</td>
              <td className={r.margin <= 0 ? "flood-watch-alert" : undefined}>{r.margin <= 0 ? `ถึง/เกินเกณฑ์ ${Math.abs(r.margin).toFixed(2)} ม.` : `เหลือ ${r.margin.toFixed(2)} ม.`}</td>
              <td>{date(r.station.observedAt)}<small>{observationAgeMinutes(r.station.observedAt, now)} นาที{r.current ? "" : " · ล้าสมัย"}</small></td>
            </tr>)}</tbody>
          </table></div>
        </> : <p className="flood-watch-gap">ไม่มีข้อมูลสถานี DWR — ยืนยันระดับน้ำตามเกณฑ์ของ DWR ไม่ได้</p>}
      </section>
      <section><h2>ฝนตรวจวัด — เห็นจุดหนัก ไม่กลบด้วยค่าเฉลี่ย</h2><p>สะสม 24 ชั่วโมงย้อนหลัง ณ เวลาที่สถานีรายงาน ห้ามบวกรายงานสะสมซ้ำเป็นฝนหลายวัน · ≥90.1 มม. คือฝนหนักมากตามเกณฑ์ อต. ไม่ใช่คำสั่งอพยพ</p><div className="flood-watch-table"><table><thead><tr><th>สถานี / อำเภอ</th><th>24 ชม. (มม.)</th><th>1 ชม. (มม.)</th><th>วัดเมื่อ</th></tr></thead><tbody>{rain.slice(0, 10).map(r => <tr key={r.id}><th>{r.name}<small>{r.amphoe}</small></th><td>{mm(r.rain24h)}</td><td>{mm(r.rain1h)}</td><td>{date(r.observedAt)}<small>{observationAgeMinutes(r.observedAt, now)} นาที{isStale(r.observedAt, now) ? " · ล้าสมัย" : ""}</small></td></tr>)}</tbody></table></div>{!rain.length && <p>ไม่มีข้อมูลฝนตรวจวัดเลย — ไม่สรุปว่าฝนหยุด</p>}</section>
      <section><h2>โครงสร้างฝนล่วงหน้า: ภูเขา → เมือง → ชายฝั่ง</h2><p>Open-Meteo แบบจำลองรายชั่วโมง ประเมินแยก 6 จุดจากชั่วโมงเต็มถัดไป ใช้เทียบตำแหน่งและช่วงเวลาที่ฝนอาจหนัก ไม่ใช่เรดาร์ตรวจฝนหรือเส้นทางน้ำไหลจริง · ทิศลมระบุทิศที่ลมพัดมา</p>{modelOld && <p className="flood-watch-gap">แบบจำลองล้าหลัง/ขาดข้อมูล — อย่าใช้ตัวเลขเดิมเป็นพยากรณ์ปัจจุบัน</p>}<div className="flood-watch-table"><table><thead><tr><th>พื้นที่คัดกรอง</th><th>6 / 12 / 24 ชม. (มม.)</th><th>หนักสุดรายชั่วโมง</th><th>ลม 10 ม.</th></tr></thead><tbody>{data?.weather.map(p => <tr key={p.key}><th>{p.nameTh}</th><td>{mm(p.rain6hMm)} / {mm(p.rain12hMm)} / {mm(p.rain24hMm)}</td><td>{mm(p.peakHourMm)} มม.<small>{date(p.peakAt)}</small></td><td>{p.windFromDeg == null ? "—" : `${Math.round(p.windFromDeg)}°`} / {mm(p.windKmh)} กม./ชม.</td></tr>)}</tbody></table></div><details className="flood-watch-radar"><summary>เปิดเรดาร์สทิงพระจาก อต. — อ่านเวลาที่พิมพ์บนภาพ (UTC + 7 = เวลาไทย)</summary><a href="https://weather.tmd.go.th/stp240_HQ_edit2.php" target="_blank" rel="noreferrer"><img loading="lazy" src={`https://weather.tmd.go.th/stp/stp240_HQ_latest.jpg?t=${Math.floor(now / 300000)}`} alt="เรดาร์สทิงพระจากกรมอุตุนิยมวิทยา ต้องอ่านเวลาต้นทางบนภาพ" /></a><p>ภาพเรดาร์หนึ่งภาพไม่ยืนยันการเคลื่อนตัวของกลุ่มฝน อ่านภาพเคลื่อนไหวและดูภูเขาบังสัญญาณร่วมด้วย</p></details><p><a href="https://weather.tmd.go.th/" target="_blank" rel="noreferrer">ตรวจเรดาร์ อต. เพื่อดูการเคลื่อนตัวกลุ่มฝนจริง</a> · แบบจำลองจุดไม่สามารถยืนยันแนวฝนหรือทิศทางน้ำไหลได้</p><p>ดึงแบบจำลอง {date(data?.weatherFetchedAt)} · ตัวเลขที่ขาดแสดง — ไม่แทนด้วยศูนย์ · ฝน 0 จากแบบจำลองไม่ลบล้างประกาศ อต. และไม่ใช่การยืนยันว่าปลอดภัย</p></section>
      <CameraWaterWatch cameras={cameras.data} />
    </section><aside className="flood-watch-aside">
      <section><h2>เส้นทางน้ำและพื้นที่ซ้ำซาก</h2><ol className="flood-watch-flow"><li><b>ต้นน้ำเขาหลวงฝั่งตะวันออก</b><span>คีรีวง–ลานสกา: ฝนบนภูเขาและน้ำป่าอาจมาก่อนฝนในเมือง</span></li><li><b>คลองท่าดี → คลองในเมือง</b><span>ตรวจคอขวด สะพาน ขยะ และจุดสูบในคลองหน้าเมือง–ท่าวัง–คูพาย โดยใช้ข้อมูลภาคสนามยืนยันการเชื่อมต่อจริง</span></li><li><b>ที่ลุ่มปากนคร → อ่าวไทย</b><span>ระดับปลายน้ำและน้ำทะเลสูงอาจชะลอการระบาย แม้ฝนในเมืองลดลง</span></li></ol><p><b>อย่าบวกน้ำข้ามสันปันน้ำ:</b> ตาปีฝั่งตะวันตก คลองกลายทางเหนือ และปากพนังทางใต้เป็นคนละเส้นทาง ต้องติดตามแยกกัน ไม่อ้างว่าไหลรวมเข้าท่าดีทั้งหมด</p><p>พื้นที่ซ้ำซากเป็นจุดจัดลำดับการตรวจ ไม่ใช่ขอบเขตน้ำท่วมคืนนี้ แผนที่ย้อนหลังในระบบบางชั้นเป็นภาพร่างจากเหตุการณ์เก่า ไม่ใช่ขอบเขตดาวเทียมที่ตรวจคืนนี้</p><p>ประวัติ 27 พ.ย. 2567: จังหวัดรายงานน้ำจากลานสกาเข้าพื้นที่ริมคลองเมือง และใช้เครื่องผลักดันน้ำที่คลองนครน้อย–ถนนพัฒนาการคูขวาง เป็นจุดตรวจซ้ำที่มีหลักฐาน ไม่ใช่คำทำนายคืนนี้ · <a href="https://nakhonsithammarat.prd.go.th/th/content/category/detail/id/13/cid/9/iid/343073" target="_blank" rel="noreferrer">รายงานจังหวัดต้นทาง</a></p><a href="https://flood.nonarkara.org/" target="_blank" rel="noreferrer">เปิด FloodDash ดูบริบทจังหวัด/ลุ่มน้ำ</a></section>
      <section><h2>ดินรับฝนมาแล้วแค่ไหน</h2>{ewsSoil.measured > 0 ? <p><b>วัดจริงจาก DWR:</b> ความชื้นดิน {ewsSoil.measured} สถานี · {ewsSoil.primed} สถานีอยู่ที่หรือเกิน {SOIL_PRIMED}% (ดินอิ่มตัว เกณฑ์เดียวกับแผนที่) · สูงสุด {ewsSoil.wettest[0]?.name} {Math.round(ewsSoil.wettest[0]?.soilMoisture ?? 0)}%</p> : <p className="flood-watch-gap">ไม่มีค่าความชื้นดินที่วัดจริงจาก DWR ในรอบนี้ — ดัชนีด้านล่างเป็นตัวแทน ไม่ใช่ค่าที่วัด</p>}<p><b>ดัชนีฝนก่อนหน้า (ตัวแทน):</b> {data?.context.wetness ? `FloodDash จัดดัชนีฝนก่อนหน้าเป็น ${data.context.wetness.band} (API ${data.context.wetness.api}) ณ ${date(data.context.wetness.asOf)}` : "ดัชนีฝนก่อนหน้าขาดข้อมูล"}</p><p>ดัชนีเป็นตัวแทนจากประวัติฝน ไม่ใช่ค่าความชื้นดินจากเครื่องวัด และห้ามนำฝนสะสม 24 ชม. หลายชุดมาบวกซ้ำ</p>{data?.context.rainTrend && <p>ค่าเฉลี่ยรายสถานีสัปดาห์นี้เทียบก่อนหน้า {data.context.rainTrend.ratio == null ? "—" : `${data.context.rainTrend.ratio} เท่า`} · {data.context.rainTrend.band} · ค่าเฉลี่ยจังหวัดไม่แทนฝนต้นน้ำแต่ละจุด</p>}</section>
      <section><h2>ทะเลและปลายน้ำ 12 ชั่วโมง</h2>{data?.tide ? <p>แบบจำลองระดับทะเลสูงสุด {metres(data.tide.peakMslM)} ม. MSL เวลา {date(data.tide.peakAt)} · เป็นระดับทะเลแบบจำลองที่จุดชายฝั่ง ไม่ใช่ระดับน้ำที่คลองหรือสถานี PTTEP3 และไม่บวกกับค่ามาตรวัดคลองตรง ๆ</p> : <p>ไม่มีแบบจำลองทะเลที่ครบพอ — ตรวจสถานีชายฝั่ง/ประตูน้ำจริง</p>}</section>
      <section id="duty-actions" tabIndex={-1}><h2>ตรวจยืนยันกับเจ้าหน้าที่เวร</h2>
      {now >= Date.parse(FLOOD_BULLETIN.recheckAt) ? <details><summary>ประกาศย้อนหลัง · {date(FLOOD_BULLETIN.issuedAt)}</summary>
        <p>{FLOOD_BULLETIN.title}</p><p>{FLOOD_BULLETIN.summary}</p></details>
        : <><p><b>{FLOOD_BULLETIN.title}</b> · ออก {date(FLOOD_BULLETIN.issuedAt)}</p><p>{FLOOD_BULLETIN.summary}</p>
          <p>ตรวจประกาศรอบใหม่ {date(FLOOD_BULLETIN.recheckAt)}</p></>}
      <a href="https://www.tmd.go.th/warning-and-events/warning-storm" target="_blank" rel="noreferrer">อ่านประกาศล่าสุดจากกรมอุตุนิยมวิทยา</a><p>ดึงพยากรณ์ TMD ผ่าน FloodDash เมื่อ: {date(data?.context.tmd?.fetchedAt)}</p>{data?.context.tmd?.days.slice(0, 2).map(d => <p key={d.date}>{d.date}: {d.cond_th} · พื้นที่มีฝน {d.rain_pct ?? "—"}% (ไม่ใช่โอกาสน้ำท่วม)</p>)}<ul><li>จัดคนติดตามต้นน้ำ–คลองเมือง–ปากนครเป็นวงรอบ</li><li>ถ้าระดับถึง/เกินตลิ่ง หรือเพิ่มเร็ว ให้ผู้มีอำนาจตรวจยืนยันและตัดสินใจตามแผนท้องถิ่น</li><li>ตรวจเครื่องสูบ ทางระบาย จุดอุดตัน ไฟฟ้าสำรอง และเส้นทางช่วยกลุ่มเปราะบาง</li><li>ภาพมืด/ข้อมูลขาด: โทรยืนยันเจ้าหน้าที่ประจำจุด ไม่ตีความว่าปลอดภัย</li></ul><p>ปภ. <b>1784</b> · อต. <b>1182</b><br />การสั่งการเป็นหน้าที่ของ ปภ./อปท. ไม่ใช่ CV</p></section>
      <section className="flood-watch-gaps"><h2>ช่องว่างข้อมูลที่ต้องรู้</h2><ul>{[...(data?.gaps ?? []), ...(feed.error ? [feed.error] : [])].map((g, i) => <li key={i}>{g}</li>)}</ul><p>สถานีน้ำที่เก่ากว่า 2 ชม. หรือไม่มีค่าที่ใช้ได้ {Math.max(0, (data?.gauges.length ?? 0) - freshWater.length)} · สถานีฝน {Math.max(0, (data?.rain.length ?? 0) - freshRain.length)} · การรีเฟรชหน้าไม่ทำให้เวลาสังเกตใหม่ขึ้น</p><p>กล้องกลุ่มน้ำ {data?.cameraCounts.online ?? 0} ออนไลน์ / {data?.cameraCounts.total ?? 0} ทั้งหมด · ออนไลน์ไม่ได้แปลว่าภาพอ่านได้</p><p>แหล่ง: {data?.waterMeta.source ?? "HII ThaiWater"} (น้ำ); {data?.rainMeta.source ?? "HII ThaiWater"} (ฝน); ประวัติฝน/ดัชนี FloodDash; TMD ผ่าน FloodDash; แบบจำลอง Open-Meteo/Marine · สถานะและเวลาแยกตามแหล่ง</p></section>
    </aside></div>
    <footer>บันทึกสถานการณ์สำหรับเจ้าหน้าที่ — ส่งลิงก์นี้ได้ ข้อมูลเปลี่ยนตามเวลา กรุณาระบุเวลาบันทึกเมื่อส่งต่อ · <a href="/briefings/NST-Mayor-Flood-Brief-2026-10-20.pdf">PDF สำหรับนายกฯ — ภาพรวม ณ 20 ต.ค. 2569 เวลา 21:11 (ไม่ใช่ข้อมูลสด)</a> · <a href="https://nakhonsithammarat.thaiwater.net/wl">ตรวจสอบ HII ต้นทาง</a></footer>
  </main>;
}
