/**
 * TopBar — the shell's single header band.
 *
 * Left to right: who (city wordmark) · now (time, weather, air) · system
 * health · tools · settings. No logos, no ornament, no tickers: partner marks
 * live in the status bar, and every feed's detail lives in the source catalog.
 * Each control's visible text is contained in its accessible name (WCAG 2.5.3).
 */
import type { selectFloodGauge } from "@nst/shared";
import { bankReviewLabel, floodFeedSummary, gaugeEvidence } from "../lib/gaugeReading";
import type { FloodSources } from "./FloodSourceDetails";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { type AcademicSnapshot, type FallbackTier, NST } from "@nst/shared";
import { useTheme } from "../hooks/useTheme";
import { useLocale } from "../hooks/useLocale";
import { aqiBand } from "../lib/worldStrip";

interface FeedHealth {
  label: string;
  tier: FallbackTier | "loading";
  ageMinutes: number;
}

export interface TopBarConditions {
  tempC: number | null;
  condition: string | null;
  aqi: number | null;
}

interface Props {
  feeds: FeedHealth[];
  floodSources?: FloodSources;
  decision?: ReturnType<typeof selectFloodGauge>;
  gaugeSource?: string;
  observationNow?: number;
  onOpenCatalog: () => void;
  catalogCount: number;
  viewMode: "2D" | "3D";
  onCycleViewMode: () => void;
  onOpenManual: () => void;
  onOpenShortcuts: () => void;
  onOpenWhitepaper: () => void;
  onOpenSheets: () => void;
  onOpenAtlas: () => void;
  onOpenPlatform: () => void;
  onOpenFloodGuide: () => void;
  onOpenCctvCommand: () => void;
  onFocusTemple?: () => void;
  onOpenHeritage3D?: () => void;
  onStartCityFlyover?: () => void;
  onFlip?: () => void;
  sheetsConfigured: boolean;
  /** Retained for API compatibility with the university fork; not shown. */
  academic?: AcademicSnapshot | null;
  systemStatus?: "healthy" | "degraded" | "down" | "unknown";
  conditions?: TopBarConditions | null;
}

const CLOCK_TICK_MS = 15_000;

function useClock(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), CLOCK_TICK_MS);
    return () => clearInterval(id);
  }, []);
  return now;
}

/**
 * Feed health in words. It never says "all normal" unless every feed is
 * live: "All systems normal · 4/9 live" beside WATER ◆ ELEVATED was a
 * contradiction in the most prominent spot on the screen. Situation (is the
 * city OK?) lives in the rail's headline card; this button only answers
 * "can I trust the numbers?", worded from the worst case, not the count of
 * healthy feeds.
 */
export function feedHealthWord(
  systemStatus: NonNullable<Props["systemStatus"]>,
  live: number,
  total: number,
  loading = 0,
): { word: string; dot: "live" | "stale" | "unavailable" | "loading" } {
  if (systemStatus === "down") return { word: "Data server unreachable", dot: "unavailable" };
  if (total === 0 || systemStatus === "unknown") return { word: "Checking data sources", dot: "loading" };
  // "DOWN" is a claim about every feed: it means they all answered and none
  // of them is live. A feed that has not answered yet is not a failed feed,
  // and a feed that answered stale is not a loading feed — so the picture
  // is finished only when nothing is still loading.
  // Measured on 2026-10-26: the live page printed "DOWN — Data server
  // unreachable" in the header while its nine feeds were still loading, and
  // the API itself reported "degraded, 0 down". A missing measurement is
  // written as missing.
  if (live >= total) return { word: "All data sources live", dot: "live" };
  if (loading > 0) return { word: "Checking data sources", dot: "loading" };
  if (live === 0) return { word: "No live data sources", dot: "unavailable" };
  const notLive = total - live;
  return { word: `${notLive} of ${total} data sources not live`, dot: "stale" };
}

/**
 * The same worst-case state in one word, for headers too narrow for the full
 * sentence. A bare status dot says nothing — the mayor cannot tell whether
 * the numbers can be trusted — so the narrow header keeps the state word and
 * drops the sentence. The long form stays the accessible name.
 *
 * When some feeds are stale the short form carries the count too, in the
 * sibling war room's shape ("ฟีด 14/17"): "STALE 5/9" tells the mayor how
 * much of the dashboard is untrustworthy, where a bare "STALE" only tells him
 * that something is wrong. The count is bounded — the product has a fixed
 * number of feeds — so the label cannot grow with the news and reflow the
 * bar on the morning the mayor needs it most.
 */
export function feedHealthShort(
  dot: "live" | "stale" | "unavailable" | "loading",
  notLive = 0,
  total = 0,
): string {
  switch (dot) {
    case "live": return "LIVE";
    case "stale": return total > 0 && notLive > 0 ? `STALE ${notLive}/${total}` : "STALE";
    case "unavailable": return "DOWN";
    case "loading": return "LOADING"; // "CHECK" read as an instruction, not a state
  }
}

/**
 * The identity line, in the three widths the header actually has room for.
 * The full municipality name does not fit a phone header — when it was
 * squeezed in, the browser truncated it to "Nakhon Si T…", which is a name
 * that identifies nothing. Each tier below is a complete name, not a cut one.
 */
const CITY_FULL = NST.name.en;                     // desktop
const CITY_MID = "Nakhon Si Thammarat";            // tablet
const CITY_SHORT = "NST-01";                       // phone

function MoreMenu({ items }: { items: Array<{ label: string; ariaLabel?: string; mobileOnly?: boolean; prefsOnly?: boolean; group?: string; onSelect: () => void }> }) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  const { locale } = useLocale();
  const th = locale === "th";
  const menuRef = useRef<HTMLUListElement>(null);
  useLayoutEffect(() => {
    const menu = menuRef.current;
    if (!open || !menu) return;
    const viewport = window.visualViewport;
    const resize = () => {
      const bottom = viewport ? viewport.offsetTop + viewport.height : window.innerHeight;
      const tabs = document.querySelector(".mobile-nav");
      const edge = Math.min(bottom, tabs?.getBoundingClientRect().top ?? bottom);
      menu.style.setProperty("--menu-space", Math.max(0, edge - menu.getBoundingClientRect().top) + "px");
    };
    resize();
    const observer = new ResizeObserver(resize);
    if (triggerRef.current) observer.observe(triggerRef.current);
    const header = menu.closest(".shell-top");
    if (header) observer.observe(header);
    const closeOutside = (e: Event) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener("resize", resize);
    viewport?.addEventListener("resize", resize);
    window.addEventListener("pointerdown", closeOutside);
    window.addEventListener("focusin", closeOutside);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", resize);
      viewport?.removeEventListener("resize", resize);
      window.removeEventListener("pointerdown", closeOutside);
      window.removeEventListener("focusin", closeOutside);
    };
  }, [open]);

  const groups: Record<string, string> = {
    Operations: "ปฏิบัติการ", Display: "การแสดงผล", Help: "ความช่วยเหลือ", Data: "ข้อมูล", City: "เมือง",
  };
  return (
    <div className="topbar-more" ref={rootRef} lang={th ? "th" : "en"} onKeyDown={e => {
      if (open && e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        setOpen(false);
        triggerRef.current?.focus();
      }
    }}>
      <button
        ref={triggerRef}
        type="button"
        className="btn"
        aria-expanded={open}
        aria-controls="topbar-more-menu"
        onClick={() => setOpen((v) => !v)}
      >
        {th ? "เพิ่มเติม" : "More"} <span aria-hidden="true">▾</span>
      </button>
      {open && (
        <ul ref={menuRef} id="topbar-more-menu" className="topbar-more__menu">
          {items.map((item, index) => (
            <li
              key={item.label}
              className={
                item.mobileOnly ? "topbar-more__mobile-only"
                : item.prefsOnly ? "topbar-more__prefs-only"
                : undefined
              }
            >
              {item.group && item.group !== items[index - 1]?.group && <div className="topbar-more__group">{th ? groups[item.group] : item.group}</div>}
              <button
                type="button"
                className="btn btn--quiet"
                aria-label={th ? undefined : item.ariaLabel}
                onClick={() => {
                  setOpen(false);
                  triggerRef.current?.focus({ preventScroll: true });
                  item.onSelect();
                }}
              >
                {item.label}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function TopBar({
  feeds,
  floodSources, decision, gaugeSource, observationNow,
  onOpenCatalog,
  viewMode,
  onCycleViewMode,
  onOpenManual,
  onOpenShortcuts,
  onOpenWhitepaper,
  onOpenSheets,
  onOpenAtlas,
  onOpenFloodGuide,
  onFocusTemple,
  onOpenHeritage3D,
  onStartCityFlyover,
  onOpenCctvCommand,
  onFlip,
  sheetsConfigured,
  systemStatus = "unknown",
  conditions,
}: Props) {
  const now = useClock();
  const { theme, toggle } = useTheme();
  const { locale, toggle: toggleLocale } = useLocale();
  const liveCount = feeds.filter((f) => f.tier === "live").length;
  const loadingCount = feeds.filter((f) => f.tier === "loading").length;
  const health = feedHealthWord(systemStatus, liveCount, feeds.length, loadingCount);
  const notLive = feeds.length - liveCount;
  const lang = locale === "th" ? "th" : "en";
  const th = lang === "th";
  const flood = floodSources && floodFeedSummary(floodSources, observationNow ?? now.getTime(), lang);
  const floodDot = flood?.checking ? "loading" : flood && flood.recent === flood.total && !flood.retained && !flood.incomplete
    ? "live" : flood?.recent ? "stale" : "unavailable";
  const evidence = decision && gaugeEvidence(decision.gauge, decision.state, gaugeSource, lang);
  const healthLabel = flood?.short ?? feedHealthShort(health.dot, notLive, feeds.length);
  const healthWord = [flood?.label ?? health.word, evidence?.title, evidence?.clock, evidence && bankReviewLabel(lang), evidence?.action,
    lang === "th" ? "เปิดรายละเอียดแหล่งข้อมูล" : "Open source details"].filter(Boolean).join(" · ");
  const air = aqiBand(conditions?.aqi ?? null);
  const nextView = viewMode === "2D" ? "3D" : "2D";
  const nextTheme = theme === "dark" ? "light" : "dark";

  return (
    <header className="topbar">
      <a
        className="topbar-id"
        href="https://www.nakhoncity.org"
        target="_blank"
        rel="noreferrer"
        aria-label={`${CITY_SHORT} · ${NST.name.en} · ${NST.name.th} · Control Tower`}
      >
        <span className="topbar-id__city">
          <span className="topbar-id__tier topbar-id__tier--full">{CITY_FULL}</span>
          <span className="topbar-id__tier topbar-id__tier--mid" aria-hidden="true">{CITY_MID}</span>
          <span className="topbar-id__tier topbar-id__tier--short" aria-hidden="true">{CITY_SHORT}</span>
        </span>
        <span className="topbar-id__org" lang="th">เทศบาลนครนครศรีธรรมราช · Control Tower</span>
      </a>

      <dl className="topbar-now" aria-label="Now in the city">
        <div>
          <dt>Time</dt>
          <dd className="num">
            <time dateTime={now.toISOString()}>
              {now.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false })}
            </time>{" "}
            <span className="topbar-now__sub">
              {now.toLocaleDateString("en-GB", { day: "numeric", month: "short" })}
            </span>
          </dd>
        </div>
        <div>
          <dt>Weather</dt>
          <dd>
            <span className="num">{conditions?.tempC != null ? `${Math.round(conditions.tempC)}°C` : "—"}</span>{" "}
            <span className="topbar-now__sub">{conditions?.condition ?? ""}</span>
          </dd>
        </div>
        <div>
          <dt>Air quality</dt>
          <dd>
            <span className="num">{conditions?.aqi ?? "—"}</span>{" "}
            <span className="topbar-now__sub">{conditions?.aqi != null ? air.label : ""}</span>
          </dd>
        </div>
      </dl>

      <div className="topbar-spacer" />

      <button
        type="button"
        className="btn topbar-health"
        onClick={onOpenCatalog}
        aria-label={`${healthLabel} — ${healthWord}`}
        title={healthWord}
      >
        <span className={`dot ${flood ? floodDot : health.dot}`} aria-hidden="true" />
        <span className="topbar-health__short">{healthLabel.split(" · ").map(part => <span key={part}>{part}</span>)}</span>
      </button>

      <nav className="topbar-nav" aria-label={th ? "เครื่องมือ" : "Tools"}>
        <button
          type="button"
          className="btn topbar-cctv"
          onClick={onOpenCctvCommand}
          aria-label="Open CCTV command center — full-screen wall of live camera feeds"
        >
          CCTV
        </button>
        <a href="/flood-ops" className="btn" aria-label="Open flood operations briefing">FLOOD WATCH</a>
        <a
          href="/mayor-desk"
          className="btn btn--primary topbar-desk"
          aria-label="Open the mayor's desk — this morning's situation, warnings and news in one screen"
        >
          DESK
        </a>
        <a href="/research" className="btn topbar-research" aria-label="Open the research paper about this system — preprint, PDF">
          RESEARCH
        </a>
        <MoreMenu
          items={[
            // Phones hide the header buttons; the mayor still needs the flood briefing.
            { label: th ? "เมืองเก่า · 3D" : "Old town · 3D", group: "City", onSelect: () => window.dispatchEvent(new Event("nst:old-town")) },
            { label: th ? "ผังเมือง" : "Urban atlas", group: "Operations", onSelect: () => window.location.assign("/city-atlas") },
            { label: th ? "เทียบสถานี" : "Compare stations", group: "Operations", onSelect: () => window.location.assign("/city-compare") },
            { label: th ? "เฝ้าระวังน้ำท่วม" : "Flood watch", group: "Operations", mobileOnly: true, onSelect: () => window.location.assign("/flood-ops") },
            { label: th ? "งานวิจัย" : "Research paper", group: "Help", mobileOnly: true, ariaLabel: "Open the research paper about this system — preprint, PDF", onSelect: () => window.location.assign("/research") },
            { label: th ? "โต๊ะทำงานนายกฯ" : "Mayor's desk", group: "Operations", mobileOnly: true, ariaLabel: "Open the mayor's desk — this morning's situation, warnings and news in one screen", onSelect: () => window.location.assign("/mayor-desk") },
            // The display preferences are preferences, not tasks. Below 1440px
            // the bar has no room for them, so they move into this menu —
            // a deliberate arrangement change, not a squeezed one. The task
            // cluster (CCTV, FLOOD WATCH, DESK) keeps its one-click place.
            { label: th ? `เปลี่ยนเป็นมุมมอง ${nextView}` : `Switch to ${nextView} view`, group: "Display", prefsOnly: true, ariaLabel: `Switch to ${nextView} view`, onSelect: onCycleViewMode },
            { label: locale === "en" ? "ภาษาไทย / Thai" : "English", group: "Display", prefsOnly: true, ariaLabel: `Switch to ${locale === "en" ? "Thai" : "English"} interface`, onSelect: toggleLocale },
            { label: nextTheme === "light" ? (th ? "ธีมสว่าง" : "Light theme") : (th ? "ธีมมืด" : "Dark theme"), group: "Display", prefsOnly: true, ariaLabel: `Switch to ${nextTheme === "light" ? "light" : "dark"} theme`, onSelect: toggle },
            { label: th ? "คู่มือน้ำท่วม" : "Flood guide", group: "Help", ariaLabel: "Open flood guide — how flooding works and what this dashboard monitors", onSelect: onOpenFloodGuide },
            { label: th ? "แหล่งข้อมูล" : "Source catalog", group: "Data", ariaLabel: "Open source catalog", onSelect: onOpenCatalog },
            { label: th ? "ตารางข้อมูล" : "Data tables", group: "Data", ariaLabel: "Open data — every data.go.th dataset for Nakhon Si Thammarat as searchable tables", onSelect: () => window.location.assign("/data") },
            { label: th ? "แผนที่ตัวชี้วัด" : "Atlas", group: "Data", ariaLabel: "Open atlas — outcome indicators and data sources", onSelect: onOpenAtlas },
            ...(onStartCityFlyover ? [{ label: th ? "บินชมเมือง 3D" : "City flyover", group: "City", onSelect: onStartCityFlyover }] : []),
            ...(onFocusTemple ? [{ label: th ? "วัดพระมหาธาตุ 3D" : "Temple 3D", group: "City", ariaLabel: "Show Wat Mahathat in 3D", onSelect: onFocusTemple }] : []),
            ...(onOpenHeritage3D ? [{ label: th ? "พระบรมธาตุเจดีย์ 3D" : "3D heritage — Phra Borommathat Chedi", group: "City", ariaLabel: "Open heritage 3D demo — photogrammetry viewer", onSelect: onOpenHeritage3D }] : []),
            // The analyst data view stays reachable, but not as a top-level
            // "Terminal" button in a mayor's header.
            ...(onFlip ? [{ label: th ? "ข้อมูลสำหรับนักวิเคราะห์" : "Analyst data view", group: "Data", onSelect: onFlip }] : []),
            { label: sheetsConfigured ? (th ? "Google ชีต (สด)" : "Google Sheet (live)") : (th ? "เชื่อมต่อ Google ชีต" : "Connect Google Sheet"), group: "Data", onSelect: onOpenSheets },
            { label: th ? "คู่มือการใช้งาน" : "User manual", group: "Help", onSelect: onOpenManual },
            { label: th ? "เอกสารทางวิชาการ" : "Whitepaper", group: "Help", onSelect: onOpenWhitepaper },
            { label: th ? "แป้นพิมพ์ลัด" : "Keyboard shortcuts", group: "Help", onSelect: onOpenShortcuts },
          ].sort((a, b) => ["Operations", "Display", "Data", "City", "Help"].indexOf(a.group) - ["Operations", "Display", "Data", "City", "Help"].indexOf(b.group))}
        />
      </nav>

      <div className="topbar-settings" role="group" aria-label="Display settings">
        <button type="button" className="btn" onClick={onCycleViewMode} aria-label={`Switch to ${nextView} view`}>
          {nextView}
        </button>
        <button
          type="button"
          className="btn"
          onClick={toggleLocale}
          aria-label={`Switch to ${locale === "en" ? "Thai" : "English"} interface`}
        >
          {locale === "en" ? "TH" : "EN"}
        </button>
        <button type="button" className="btn" onClick={toggle} aria-label={`Switch to ${nextTheme} theme`}>
          {nextTheme === "light" ? "Light" : "Dark"}
        </button>
      </div>
    </header>
  );
}
