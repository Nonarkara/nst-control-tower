/**
 * EvacuationPanel — "WHO TO MOVE FIRST". Villages ranked by live flood
 * signals (gauges, flash-flood alarms, rain) × how many residents need
 * someone to move them (bedridden + homebound elderly). Logic lives in
 * lib/evacPriority.ts (tested); this only renders.
 */

import type { EvacRow, EvacSummary, EvacTier } from "../lib/evacPriority";
import type { FallbackTier } from "@nst/shared";
import { villageLabel } from "../lib/evacPriority";
import type { CctvCamera } from "../map/layers";
import type { StatusLevel } from "../lib/status";
import { STATUS } from "../lib/status";
import { PanelHeader } from "./PanelHeader";
import { Hotlines } from "./Hotlines";
import { useLocale } from "../hooks/useLocale";

interface Props {
  rows: EvacRow[];
  summary: EvacSummary;
  loading: boolean;
  years: { population: string; disabled: string; elderly: string } | null;
  onFocus: (lng: number, lat: number) => void;
  onOpenCamera: (camera: CctvCamera) => void;
  /** Stations actually reporting right now, per evidence type. */
  coverage: EvacCoverage;
  /**
   * Age of the gauge telemetry this ranking is built from. This panel decides
   * who gets moved first, so it must show how old its own evidence is — the two
   * sibling rail panels (SensorInsights, LevelWatch) already do.
   */
  ageMinutes?: number | null;
  fallbackTier?: FallbackTier;
}

/** Reporting-station counts; null = that feed has not answered yet. */
export interface EvacCoverage {
  rivers: number | null;
  rain: number | null;
  warnings: number | null;
}

const count = (n: number | null): string => (n == null ? "…" : String(n));

/** "Calm" only means "no evidence" — say what we can see, and say loudly when
 *  the rivers are dark, so nobody stands a village down on a blind list. */
function Coverage({ coverage }: { coverage: EvacCoverage }) {
  const riversDark = coverage.rivers === 0;
  return (
    <>
      <p className="note num">
        Watching now: {count(coverage.rivers)} river gauges · {count(coverage.rain)} rain gauges · {count(coverage.warnings)} flash-flood warning stations
      </p>
      {riversDark && (
        <p className="evac-blind" role="alert" style={{ ["--status" as string]: STATUS.warning.color }}>
          <span aria-hidden="true">{STATUS.warning.glyph}</span> River gauges are offline. A village with no signal here is
          not known to be safe — we cannot see the rivers. Confirm with ปภ. 1784 before standing anyone down.
        </p>
      )}
    </>
  );
}

const TIER: Record<Exclude<EvacTier, "calm">, { level: StatusLevel; en: string; th: string }> = {
  "move-now": { level: "critical", en: "URGENT CHECK", th: "ตรวจสอบเร่งด่วน" },
  "get-ready": { level: "warning", en: "GET READY", th: "เตรียมย้าย" },
  watch: { level: "watch", en: "WATCH", th: "เฝ้าระวัง" },
};

function fmt(n: number | null): string {
  return n == null ? "—" : n.toLocaleString();
}

function Row({ row, onFocus, onOpenCamera }: { row: EvacRow; onFocus: Props["onFocus"]; onOpenCamera: Props["onOpenCamera"] }) {
  const t = TIER[row.tier as Exclude<EvacTier, "calm">];
  const st = STATUS[t.level];
  const v = row.village;
  return (
    <li className="evac-row" style={{ ["--status" as string]: st.color }}>
      <p className="evac-row__tier">
        <span aria-hidden="true">{st.glyph}</span> {t.en} · <span lang="th">{t.th}</span>
        {v.floodTypes.includes("flash") ? " · flash flood" : ""}
        {v.mustEvacuate ? " · evacuation listed in flood-risk register" : ""}
      </p>
      <p className="evac-row__name" lang="th">{villageLabel(v)}</p>
      {row.signals.length > 0 ? (
        <p className="evac-row__why">Why now: {row.signals.map((s) => s.text).join("; ")}</p>
      ) : (
        <p className="evac-row__why">No live signal — the register lists evacuation when this village floods. Confirm current conditions and any evacuation decision with the responsible local authority.</p>
      )}
      <p className="evac-row__people num">
        {v.population != null ? `${fmt(v.population)} people · ${fmt(v.households)} homes` : "Population not in the register"}
        {row.needHelp != null && (
          <>
            {" · "}<strong>~{fmt(row.est.bedridden)} bedridden, ~{fmt(row.est.homebound)} homebound</strong>
            {row.est.disabled != null ? `, ~${fmt(row.est.disabled)} with disabilities` : ""}
          </>
        )}
      </p>
      <p className="evac-row__action">{row.action}</p>
      <p className="evac-row__lead">{row.leadTime}</p>
      <div className="evac-row__buttons">
        <button type="button" className="btn" onClick={() => onFocus(v.lng, v.lat)}>Show village</button>
        {row.camera && (
          <button type="button" className="btn" onClick={() => onOpenCamera(row.camera!)}>Nearest camera</button>
        )}
      </div>
    </li>
  );
}

export function EvacuationPanel({ rows, summary, loading, years, onFocus, onOpenCamera, coverage, ageMinutes, fallbackTier }: Props) {
  const thai = useLocale().locale === "th";
  const listed = rows.filter((r) => r.tier !== "calm");
  const preview = listed.slice(0, 3);
  return (
    <section className="panel" aria-label="Who to move first">
      <PanelHeader
        title={thai ? "ลำดับตรวจสอบหมู่บ้าน" : "Village priorities"}
        ageMinutes={ageMinutes}
        fallbackTier={fallbackTier}
        source="data.go.th·thaiwater·ews"
      />
      {loading ? (
        <p className="note">Loading the village flood-risk register…</p>
      ) : (
        <>
          <p className="note">
            <strong>{thai ? `${summary.moveNow} หมู่บ้านต้องเร่งตรวจ` : `${summary.moveNow} villages needing urgent local assessment`}</strong>
            {summary.moveNow > 0 && (thai
              ? ` · ผู้ป่วยติดเตียงหรือผู้ที่ช่วยตัวเองไม่ได้ราว ${fmt(summary.needHelpMoveNow)} คน`
              : ` · ~${fmt(summary.needHelpMoveNow)} bedridden/homebound residents`)}
            {thai ? ` · เตรียมพร้อม ${summary.getReady} · เฝ้าระวัง ${summary.watch}` : ` · ${summary.getReady} to prepare · ${summary.watch} to watch`}
          </p>
          <p className="note">{thai
            ? "สถานีใกล้หมู่บ้านอาจอยู่คนละลุ่มน้ำ ให้ยืนยันสภาพพื้นที่และการอพยพกับเจ้าหน้าที่ท้องถิ่น"
            : "Nearby stations can be in a different catchment. Confirm village conditions and evacuation decisions with the responsible local authority."}</p>
          {preview.length === 0 ? (
            <p className="note">
              {coverage.rivers === 0
                ? `No village shows a signal — but river gauges are offline, so this list cannot see river flooding. ${rows.length} villages on the register.`
                : `No at-risk village has a live flood signal nearby, and none is in its flood season. ${rows.length} villages on the register are checked every time the gauges update.`}
            </p>
          ) : (
            <>
              <ol className="evac-preview">{preview.map(row => (
                <li key={row.village.code}>
                  <strong lang="th">{villageLabel(row.village)}</strong>
                  {" · "}{TIER[row.tier as Exclude<EvacTier, "calm">][thai ? "th" : "en"]}
                  {row.signals[0] && <> · {row.signals[0].text}</>}
                </li>
              ))}</ol>
              <details className="evac-priorities-list">
                <summary>Ranked villages ({listed.length}) · รายชื่อหมู่บ้าน</summary>
                <ol className="evac-list">
                  {listed.map(row => <Row key={row.village.code} row={row} onFocus={onFocus} onOpenCamera={onOpenCamera} />)}
                </ol>
              </details>
            </>
          )}
          <Coverage coverage={coverage} />
          <Hotlines />
        </>
      )}
      <p className="note">
        Village flood-risk register: Nakhon Si Thammarat Provincial Office (data.go.th). Bedridden, homebound
        {years ? ` (${years.elderly})` : ""} and disability{years ? ` (${years.disabled})` : ""} figures are district totals
        spread by each village's registered population{years ? ` (${years.population})` : ""}, so they are estimates. Names and
        addresses are not public: they are held by the local health office and village health volunteers (อสม.).
      </p>
    </section>
  );
}
