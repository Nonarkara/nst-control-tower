import "../styles/flood-sources.css";
import { OPERATIONAL_OBSERVATION_MAX_MIN, floodSourceStatus, type FloodSource, type FloodSourceCoverage, type FloodSourceState } from "@nst/shared";

const LABELS = {
  river: ["River gauges", "สถานีระดับน้ำ"],
  rain: ["Rainfall", "สถานีฝน"],
  official: ["DWR warnings", "สถานะเตือน DWR"],
} satisfies Record<FloodSource, [string, string]>;

const STATES = {
  checking: ["Checking", "กำลังตรวจสอบ"],
  current: ["Current", "ปัจจุบัน"],
  retained: ["Retained", "ข้อมูลเก็บล่าสุด"],
  historical: ["No usable recent readings", "ไม่มีข้อมูลล่าสุดที่ใช้ได้"],
  unavailable: ["Unavailable", "ไม่พร้อม"],
  simulated: ["Model or reference", "แบบจำลองหรือข้อมูลอ้างอิง"],
} satisfies Record<FloodSourceState, [string, string]>;

export type FloodSources = Record<FloodSource, FloodSourceCoverage>;

export function FloodSourceLine({ source, coverage, now, thai = false, details = false, includeLabel = true }:
  { source: FloodSource; coverage: FloodSourceCoverage; now: number; thai?: boolean; details?: boolean | "unavailable"; includeLabel?: boolean }) {
  const lang = thai ? 1 : 0;
  const { state, usable, total, oldestMinutes } = floodSourceStatus(coverage, now);
  const showCoverage = total > 0 && state !== "simulated" && state !== "checking";
  const hours = OPERATIONAL_OBSERVATION_MAX_MIN / 60;
  return <div className="flood-source-line">
    {includeLabel && <strong>{LABELS[source][lang]} · </strong>}
    <span>{STATES[state][lang]}</span>
    {showCoverage && <span> · {thai ? `${usable} จาก ${total} สถานีมีข้อมูลใช้ได้ใน ${hours} ชม.` : `${usable} of ${total} stations have usable data within ${hours} h`}</span>}
    {showCoverage && oldestMinutes != null && <span> · {thai ? `เก่าสุด ${oldestMinutes} นาที` : `oldest ${oldestMinutes} min`}</span>}
    {(details === true || (details === "unavailable" && state === "unavailable")) && coverage.note && <small className="flood-source-note">{coverage.note}</small>}
  </div>;
}

export function FloodSourceDetails({ sources, now, thai = false, details = false }:
  { sources: FloodSources; now: number; thai?: boolean; details?: boolean | "unavailable" }) {
  return <section className="flood-sources" aria-label={thai ? "แหล่งข้อมูลน้ำท่วม" : "Flood data sources"}>
    {(Object.keys(LABELS) as FloodSource[]).map(source => (
      <FloodSourceLine key={source} source={source} coverage={sources[source]} now={now} thai={thai} details={details} />
    ))}
  </section>;
}
