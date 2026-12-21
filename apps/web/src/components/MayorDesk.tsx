import { useEffect, useState } from "react";
import { MAYOR_DESK_RETENTION_MS, ageMayorDesk, floodSourceStatus, mayorDeskAction, mayorDeskText } from "@nst/shared";
import { FloodSourceLine } from "./FloodSourceDetails";
import type { DeskLevel, DeskNewsItem, DeskPart, MayorDesk } from "@nst/shared";
import { API_BASE } from "../lib/apiBase";
import { useFeed } from "../hooks/useFeed";
import { FLOOD_BULLETIN } from "../lib/floodBulletin";
import "../styles/mayor-desk.css";

/** A compact evidence ledger: situation, verification action, then source readings.
 * Missing evidence keeps its own status and original clocks. */

const date = (s: string | null | undefined, thai = true) =>
  s && Number.isFinite(Date.parse(s))
    ? new Date(s).toLocaleString(thai ? "th-TH" : "en-GB", { timeZone: "Asia/Bangkok", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", hour12: false })
    : thai ? "ไม่มีเวลาอ้างอิง" : "Time unavailable";

const ageText = (observedAt: string | null, now: number, staleAfterMs: number, thai: boolean): { text: string; stale: boolean } | null => {
  if (!observedAt) return null;
  const ms = now - Date.parse(observedAt);
  if (!Number.isFinite(ms)) return { text: thai ? "เวลาอ่านไม่ได้" : "Invalid timestamp", stale: true };
  if (ms < -5 * 60_000) return { text: thai ? "เวลาอยู่ในอนาคต" : "Future timestamp", stale: true };
  const min = Math.max(0, Math.round(ms / 60_000));
  const text = min < 1 ? "เมื่อสักครู่" : min < 120 ? `${min} นาทีที่แล้ว` : min < 48 * 60 ? `${Math.round(min / 60)} ชม.ที่แล้ว` : `${Math.round(min / 1440)} วันที่แล้ว`;
  if (!thai) {
    const english = min < 1 ? "Just now" : min < 120 ? min + " min ago" : Math.round(min / 60) + " h ago";
    return { text: ms > staleAfterMs ? "Old · " + english : english, stale: ms > staleAfterMs };
  }
  return ms > staleAfterMs ? { text: `เก่า · ${text}`, stale: true } : { text, stale: false };
};

const LEVEL_TH: Record<DeskLevel, string> = {
  good: "ไม่พบสัญญาณ",
  watch: "เฝ้าระวัง",
  alert: "เตือน",
  critical: "วิกฤติ",
  unknown: "ไม่ครบ",
};

const KIND_TH: Record<DeskPart["kind"], string> = {
  measured: "วัดจริง",
  official: "ข้อมูลหน่วยงาน",
  report: "รายงาน",
  model: "แบบจำลอง",
};

const LEVEL_EN: Record<DeskLevel, string> = {
  good: "No signal", watch: "Watch", alert: "Alert", critical: "Critical", unknown: "Incomplete",
};
const KIND_EN: Record<DeskPart["kind"], string> = {
  measured: "Measured", official: "Official source", report: "Report", model: "Model",
};

function Chip({ level, children }: { level: DeskLevel; children: React.ReactNode }) {
  return <span className={`desk-chip desk-chip--${level}`}>{children}</span>;
}

function PartLine({ part, now, retained = false, thai }: { part: DeskPart; now: number; retained?: boolean; thai: boolean }) {
  const age = ageText(part.observedAt, now, part.staleAfterMs, thai);
  const sourceAge = ageText(part.sourceFetchedAt ?? null, now, 60_000, thai);
  const evidence = (thai ? part.evidence : part.evidenceEn ?? part.evidence).slice(["river", "rain", "forecast"].includes(part.key) || part.declared ? 1 : 0);
  return (
    <div className={`desk-part desk-reading${evidence.length ? " desk-reading--with-evidence" : ""}`}>
      <div className="desk-part__head">
        <span className="desk-part__title">{thai ? part.titleTh : part.titleEn}</span>
        <span className="desk-part__kind">{(thai ? KIND_TH : KIND_EN)[part.kind]}</span>
        <Chip level={part.level}>{(thai ? LEVEL_TH : LEVEL_EN)[part.level]}</Chip>
      </div>
      <div className="desk-reading__description">
        <p className={`desk-part__line${part.level === "unknown" ? " desk-part__line--muted" : ""}`}>{thai ? part.th : part.en}</p>
        {part.sourceCoverage && (part.key === "river" || part.key === "rain" || part.key === "official") && <FloodSourceLine source={part.key} coverage={retained && part.sourceCoverage.tier === "live" ? { ...part.sourceCoverage, tier: "cache" } : part.sourceCoverage} now={now} thai={thai} includeLabel={false} />}
        <p className="desk-part__source">
          {thai ? part.sourceTh : part.sourceEn}
          {age && <span className={age.stale ? "desk-stale" : undefined}> · {thai ? "วัด/อ้างอิง" : "Observed/reference"} {date(part.observedAt, thai)} ICT</span>}
          {sourceAge && <span> · {thai ? "ดึงข้อมูล" : "Retrieved"} {date(part.sourceFetchedAt, thai)} ICT</span>}
          {!part.sourceCoverage && part.sourceTier && part.sourceTier !== "live" && <span className="desk-stale"> · {part.sourceTier === "cache" ? (thai ? "ข้อมูลเก็บล่าสุด ไม่ใช่ข้อมูลสด" : "Retained snapshot") : (thai ? "แหล่งข้อมูลไม่พร้อม" : "Source unavailable")}</span>}
        </p>
      </div>
      {evidence.length > 0 && (
        <ul className="desk-evidence" lang={!thai && !part.evidenceEn ? "th" : undefined}>
          {evidence.map((e, i) => {
            const split = e.indexOf(" — ");
            const [value, ...notes] = split < 0 ? [] : e.slice(split + 3).split(" · ");
            return <li key={i}>{split < 0 ? e : <>
              <span>{e.slice(0, split)}</span>
              <span className="desk-evidence__value">
                <span>{value}</span>
                {notes.map((note, j) => <span className="desk-evidence__note" key={j}> · {note.split(" (").map((phrase, k) => <span key={k}>{k > 0 ? ` (${phrase}` : phrase}</span>)}</span>)}
              </span>
            </>}</li>;
          })}
        </ul>
      )}

    </div>
  );
}

function NewsRow({ item, thai }: { item: DeskNewsItem; thai: boolean }) {
  return (
    <li className="desk-news__item">
      <a className="desk-news__headline" href={item.url} target="_blank" rel="noreferrer" lang={thai || item.language === "other" ? undefined : item.language}>{thai ? item.titleTh : item.originalTitle}</a>
      {thai && item.translated && <span className="desk-news__translation">แปลอัตโนมัติ ยังไม่ยืนยัน — ตรวจต้นฉบับก่อนใช้อ้างอิง</span>}
      {thai && item.translated && (
        <span className="desk-news__original" lang={item.language === "en" ? "en" : undefined}>{item.originalTitle}</span>
      )}
      <span className="desk-news__meta">
        {thai && <span className="desk-news__why">{item.whyTh}</span>}
        <span>{item.source}</span>
        <span>{date(item.publishedAt, thai)}</span>
      </span>
    </li>
  );
}

export default function MayorDesk() {
  const feed = useFeed<MayorDesk>(`${API_BASE}/api/mayor-desk`, 60_000, 25_000, MAYOR_DESK_RETENTION_MS);
  const [now, setNow] = useState(Date.now());
  const [thai, setThai] = useState(() => new URLSearchParams(window.location.search).get("lang") !== "en");
  const t = (th: string, en: string) => thai ? th : en;
  const setLanguage = () => {
    const url = new URL(window.location.href);
    if (thai) url.searchParams.set("lang", "en");
    else url.searchParams.delete("lang");
    window.history.replaceState(window.history.state, "", url);
    setThai(!thai);
    setCopyState("");
  };
  useEffect(() => {
    document.documentElement.lang = thai ? "th" : "en";
    document.title = thai ? "โต๊ะทำงานนายกฯ | NST" : "Mayor’s Desk | NST";
  }, [thai]);
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(id);
  }, []);

  const [copyState, setCopyState] = useState("");
  const data = feed.data[0] ? ageMayorDesk(feed.data[0], now, feed.retained) : undefined;
  const copyBrief = async () => {
    if (!data) return;
    try { await navigator.clipboard.writeText(mayorDeskText(data, Date.now())); setCopyState(t("คัดลอกแล้ว", "Thai brief copied")); }
    catch { setCopyState(t("คัดลอกไม่ได้ กรุณาใช้พิมพ์สรุป", "Clipboard unavailable. Use Print brief.")); }
  };
  const parts = data?.parts ?? [];
  const rivers = parts.find(p => p.key === "river");
  const official = parts.find(p => p.key === "official");
  const rain = parts.find(p => p.key === "rain");
  const forecast = parts.find(p => p.key === "forecast");
  const coverageGaps = [rivers, rain, official].filter((part): part is DeskPart => {
    if (!part) return false;
    const state = part.sourceCoverage && floodSourceStatus(part.sourceCoverage, now).state;
    return part.level === "unknown" || part.coverageIncomplete === true || (state ? state !== "current" : part.sourceTier === "cache")
      || (feed.retained === true && !!part.sourceCoverage);
  });
  const bulletinExpired = now >= Date.parse(FLOOD_BULLETIN.recheckAt);

  return (
    <main className="desk" lang={thai ? "th" : "en"}>
      <header className="desk-head">
        <a href="/" className="desk-head__back">{t("← แผนที่เมือง", "← City map")}</a>
        <span className="desk-head__place">{t("โต๊ะทำงานนายกฯ · เทศบาลนครนครศรีธรรมราช", "Mayor’s Desk · Nakhon Si Thammarat Municipality")}</span>
<button type="button" className="desk-btn desk-head__language" lang={thai ? "en" : "th"} onClick={setLanguage}>{thai ? "English" : "ภาษาไทย"}</button>
        <span className="desk-head__actions">
          <button type="button" className="desk-btn" onClick={() => void feed.refetch()} disabled={feed.fallbackTier === "loading"}>{t("ปรับปรุง", "Refresh")}</button>
          <button type="button" className="desk-btn" onClick={() => void copyBrief()} disabled={!data}>{t("คัดลอกส่ง LINE", "Copy Thai brief")}</button>
          <button type="button" className="desk-btn" onClick={() => window.print()} disabled={!data}>{t("พิมพ์สรุป", "Print brief")}</button>
        </span>
      </header>
      {copyState && <p className="desk-copy-status" role="status">{copyState}</p>}

      {feed.error && <p className="desk-error" role="status">{t("อ่านโต๊ะทำงานไม่ได้", "Brief unavailable")} · {feed.error}</p>}
      {!data && !feed.error && <p className="desk-error" role="status">{t("กำลังอ่านข้อมูล…", "Loading evidence…")}</p>}

      {data && (
        <>
          <section className="desk-answer" aria-label={t("สรุปสถานการณ์", "Situation summary")}>
            <div className="desk-answer__head">
              <span className="desk-answer__label">{t("สถานการณ์ · นครศรีธรรมราช", "Situation · Nakhon Si Thammarat")}</span>
              <Chip level={data.level}>{(thai ? LEVEL_TH : LEVEL_EN)[data.level]}</Chip>
            </div>
            <p className="desk-answer__text">{thai ? data.answerTh : data.answerEn}</p>
            <div className="desk-answer__support">
              <p className="desk-answer__action"><strong>{t("ตรวจสอบต่อ:", "Verify next")}</strong> {mayorDeskAction(data, thai ? "th" : "en")}</p>
              <p className="desk-answer__meta">
                {t("ประมวลผล", "Brief generated")} {date(data.generatedAt, thai)} ICT
                {data.missing > 0 && <span className="desk-stale"> · {data.missing} {t("แหล่งข้อมูลไม่พร้อมหรือครอบคลุมไม่ครบ", "sources missing or incomplete")}</span>}
                {" · "}<a href="/flood-ops">{t("ดูหลักฐานฉบับเต็ม", "Full evidence")}</a>
              </p>
              {coverageGaps.length > 0 && <p className="desk-answer__meta">
                {t("ตรวจหลักฐาน", "Check evidence")}{" "}
                {coverageGaps.map((part, i) => <span key={part.key}>
                  {i > 0 && " · "}<a href={"#desk-" + part.key}>{thai ? part.titleTh : part.titleEn}</a>
                </span>)}
              </p>}
            </div>
          </section>

          <div className={`desk-readings${official?.declared && data.answerTh.startsWith(official.titleTh) ? " desk-readings--official-first" : ""}`}>
            <section id="desk-river" tabIndex={-1} className="desk-cell desk-cell--rivers" aria-label={t("ระดับน้ำที่สถานีวัด", "River gauges")}>
              {rivers && <PartLine part={rivers} now={now} thai={thai} retained={feed.retained} />}
            </section>

            <section id="desk-rain" tabIndex={-1} className="desk-cell desk-cell--rain" aria-label={t("ฝนที่วัดได้", "Measured rainfall")}>
              {rain && <PartLine part={rain} now={now} thai={thai} retained={feed.retained} />}
            </section>

            <section id="desk-official" tabIndex={-1} className="desk-cell desk-cell--official" aria-label={t("ประกาศและเตือนภัยจากหน่วยงานรัฐ", "Official warnings")}>
              {official && <PartLine part={official} now={now} thai={thai} retained={feed.retained} />}

            </section>
            <section id="desk-forecast" tabIndex={-1} className="desk-cell desk-cell--forecast" aria-label={t("พยากรณ์ฝน", "Rain forecast")}>
              {forecast && <PartLine part={forecast} now={now} thai={thai} />}
            </section>
          </div>

          <section className="desk-notice-rail" aria-label={t("ประกาศและข้อมูลอ้างอิงจากกรมอุตุนิยมวิทยา", "Thai Meteorological Department notices")}>
              <details className="desk-part desk-part--notice">
                <summary>{bulletinExpired ? t("ประกาศ TMD ที่อ้างอิง (หมดอายุ)", "Cited TMD notice (expired)") : t("ประกาศ TMD ที่อ้างอิง", "Cited TMD notice")}</summary>
                <div className="desk-part__head">
                  <span className="desk-part__title">{t("ประกาศล่าสุดที่อ้างอิง", "Cited notice")}</span>
                  <span className="desk-part__kind">{t("อ้างอิง", "Reference")}</span>
                </div>
                <p className="desk-part__line">
                  <span lang="th">{FLOOD_BULLETIN.title}</span> · {t("ออก", "Issued")} {date(FLOOD_BULLETIN.issuedAt, thai)}
                  {bulletinExpired && <span className="desk-stale"> · {t("ถึงรอบประกาศใหม่แล้ว — ข้อความนี้เป็นอดีต", "Check the current notice")}</span>}
                </p>
                <p className="desk-part__note" lang="th">{FLOOD_BULLETIN.summary}</p>
                <p className="desk-part__source">
                  <a href={FLOOD_BULLETIN.source} target="_blank" rel="noreferrer">{t("อ่านประกาศล่าสุดจาก อต.", "Read the latest TMD notice")}</a>
                  {t(" · ปภ. 1784 · อต. 1182 · อปท.", " · DDPM 1784 · TMD 1182 · Local authority")}
                </p>
              </details>
              <a className="desk-notice-latest" href={FLOOD_BULLETIN.source} target="_blank" rel="noreferrer">{t("อ่านประกาศล่าสุด", "Read latest notice")}</a>
              <p className="desk-part__source">{t("หน้านี้ยังไม่ยืนยันประกาศรอบปัจจุบัน", "Check TMD for the current notice.")}</p>
          </section>

          <section className="desk-cell desk-cell--news" aria-label={t("ข่าววันนี้", "Today’s news")}>
            <div className="desk-part">
              <div className="desk-part__head">
                <span className="desk-part__title">{t("ข่าวที่ต้องรู้วันนี้", "Today’s news")}</span>
                <span className="desk-part__kind">{t("อันดับ", "Ranked")}</span>
              </div>
              {data.news.length > 0 ? (
                <ul className="desk-news">
                  {data.news.slice(0, 3).map(item => <NewsRow key={item.id} item={item} thai={thai} />)}
                </ul>
              ) : (
                <p className="desk-part__line desk-part__line--muted">{t("ไม่มีข่าวใน 36 ชั่วโมงที่ผ่านมา — ไม่ใช่การยืนยันว่าไม่มีเหตุการณ์", "No reports in this feed from the last 36 hours. Confirm local conditions separately.")}</p>
              )}
              {data.news.length > 3 && <details className="desk-news-more"><summary>{thai ? "ข่าวเพิ่มเติม " + (data.news.length - 3) + " เรื่อง" : "More reports (" + (data.news.length - 3) + ")"}</summary><ul className="desk-news">{data.news.slice(3).map(item => <NewsRow key={item.id} item={item} thai={thai} />)}</ul></details>}
              {thai && data.translationIncomplete && (
                <p className="desk-part__source desk-stale">
                  {data.translationNote ?? "บางพาดหัวยังไม่ได้แปลเป็นภาษาไทย — ดูต้นฉบับได้ที่ลิงก์"}
                </p>
              )}
            </div>
          </section>

          {data.gaps.length > 0 && (
            <section className="desk-gaps" aria-label={t("ช่องว่างข้อมูล", "Evidence gaps")}>
              <h2>{t("ช่องว่างที่ต้องรู้", "Evidence gaps")}</h2>
              <ul>{data.gaps.map((g, i) => <li key={i}>{g}</li>)}</ul>
            </section>
          )}
        </>
      )}

      <footer className="desk-foot">
        <p>{t("สรุปสถานีระดับน้ำ ฝน DWR แบบจำลอง และข่าว · ข้อมูลเปลี่ยนตามเวลา กรุณาระบุเวลาบันทึกเมื่อส่งต่อ", "River, rain, DWR, model and news evidence changes over time. Include the time if sharing this brief.")}</p>
        <nav aria-label={t("เอกสารและแผนที่ประกอบ", "Related reports and maps")}>
          <a href="/?demo=city" aria-label={t("บินชมเมือง 3D และเทียบระดับถนน", "View the 3D city and street elevations")}>{t("ชมเมือง 3D", "Explore the city in 3D")}</a>
          <a href="/flood-ops" aria-label={t("บันทึกฉบับเต็มสำหรับนายกฯ", "Full flood report")}>{t("บันทึกฉบับเต็ม", "Full flood report")}</a>
        </nav>
        <p>{t("ไม่ใช่ประกาศราชการหรือการคาดการณ์น้ำท่วมรายถนน", "Use official notices and verify conditions on the ground. The brief covers reporting locations.")}</p>
      </footer>
    </main>
  );
}
