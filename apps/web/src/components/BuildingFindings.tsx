import { useEffect, useState } from "react";
import study from "../data/roofObservations.json";
import { revision, coverageSha256 } from "../data/buildingRevision.json";

const areas: Record<string, [string, string]> = {
  mahatat: ["Wat Phra Mahathat", "วัดพระมหาธาตุ"],
  cityhall: ["City Hall", "ศาลากลาง"],
  oldtown: ["Old town", "เมืองเก่า"],
  south: ["South", "พื้นที่ใต้"],
  "oldtown-south-20261030": ["Southern old town", "เมืองเก่าตอนใต้"],
};

type Coverage = { originalFootprints: number; addedFootprints: number };
type Result = Coverage | "loading" | "unavailable" | "mismatch";
type Row = { id: string; en: string; th: string; count: number; base: number };
const coverageUrl = "/geo/nst/building-coverage.json";

export async function readCoverage(response: Response): Promise<Result> {
  if (!response.ok) return "unavailable";
  const bytes = await response.arrayBuffer();
  const { originalFootprints, addedFootprints } = JSON.parse(new TextDecoder().decode(bytes));
  if (![originalFootprints, addedFootprints, originalFootprints + addedFootprints]
    .every(n => Number.isSafeInteger(n) && n >= 0)) return "unavailable";
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  const hash = Array.from(new Uint8Array(digest), n => n.toString(16).padStart(2, "0")).join("");
  return hash === coverageSha256 ? { originalFootprints, addedFootprints } : "mismatch";
}

const reviewed = study.observations.length;
const classified = study.observations.filter(row => row.shape !== "unknown").length;
const openAir = study.observations.filter(row => "openAir" in row && row.openAir).length;
const roofs = study.areas.map(({ id }) => {
  const rows = study.observations.filter(row => row.area === id);
  const [en, th] = areas[id] ?? [id, id];
  return { id, en, th, count: rows.filter(row => row.shape !== "unknown").length, base: rows.length };
});

const percent = ({ count, base }: Row) => base ? 100 * count / base : null;
function csv(rows: Row[]) {
  return ["series,count,denominator,percent", ...rows.map(row =>
    [row.id, row.count, row.base, percent(row)?.toFixed(1)].join(",")), ""].join("\r\n");
}

function Rows({ rows }: { rows: Row[] }) {
  return <tbody>{rows.map(row => {
    const share = percent(row);
    return <tr className="building-finding" key={row.id}>
      <th scope="row">{row.en}<br /><span lang="th">{row.th}</span></th>
      <td>{share === null ? <>No sample<br /><span lang="th">ไม่มีตัวอย่าง</span></> : <>
        {row.count.toLocaleString("en")} / {row.base.toLocaleString("en")}<br />
        <strong>{share.toFixed(1)}%</strong>
        <span className="building-finding__track" aria-hidden="true">
          <span style={{ width: `${share}%` }} />
        </span>
      </>}</td>
    </tr>;
  })}</tbody>;
}

const messages = {
  unavailable: ["Footprint counts unavailable.", "โหลดจำนวนผังอาคารไม่ได้"],
  mismatch: ["Footprint revision differs. Counts withheld.", "ข้อมูลผังอาคารต่างรุ่น จึงไม่แสดงจำนวน"],
  loading: ["Checking footprint counts…", "กำลังตรวจสอบจำนวนผังอาคาร…"],
};

export function ModelResults({ result, retry }: { result: Result; retry: () => void }) {
  const coverage = typeof result === "object" ? result : null;
  const base = coverage ? coverage.originalFootprints + coverage.addedFootprints : 0;
  const footprints = coverage ? [
    { id: "Original map", en: "Original map", th: "แผนที่เดิม", count: coverage.originalFootprints, base },
    { id: "Satellite detections", en: "Satellite detections", th: "ตรวจพบจากดาวเทียม", count: coverage.addedFootprints, base },
  ] : [];
  return <section className="building-findings" id="model-3d" tabIndex={-1} aria-labelledby="model-title">
    <div className="model-intro">
    <h1 id="model-title">3D city model · preliminary findings<br /><span lang="th">ผลเบื้องต้นของแบบจำลองเมือง 3 มิติ</span></h1>
    <time dateTime="2026-12-30">30 Dec 2026 · <span lang="th">30 ธ.ค. 2569</span></time>
    {reviewed > 0 && <p>Only {classified} of {reviewed} roof shapes could be identified. Accuracy and citywide rates remain unknown.
      <span lang="th">จำแนกทรงหลังคาได้เพียง {classified} จาก {reviewed} แห่ง ยังไม่ทราบความแม่นยำหรือสัดส่วนทั้งเมือง</span></p>}
    </div>
    <div className="model-inputs">
    {typeof result === "string" ? <>
      <p role="status">{messages[result][0]} <span lang="th">{messages[result][1]}</span></p>
      {result !== "loading" && <button className="btn" onClick={retry}>Retry · <span lang="th">ลองอีกครั้ง</span></button>}
    </> : <>
      <a download={`nst-3d-${revision}.csv`} href={`data:text/csv;charset=utf-8,${encodeURIComponent(csv([...footprints, ...roofs]))}`}>
        Download CSV · <span lang="th">ดาวน์โหลดตาราง</span>
      </a>
      <table>
        <caption>Model footprints by source<br /><span lang="th">สัดส่วนผังอาคารตามแหล่งข้อมูล</span></caption>
        <Rows rows={footprints} />
      </table>
    </>}
    </div>
    <table className="model-roofs">
      <caption>Roof shapes identified per area<br /><span lang="th">สัดส่วนหลังคาที่จำแนกทรงได้ในแต่ละพื้นที่</span></caption>
      <Rows rows={roofs} />
    </table>
    <details>
      <summary>Sources and limits · <span lang="th">ที่มาและข้อจำกัด</span></summary>
      <p>Revision · <span lang="th">รุ่นข้อมูล</span> {revision}</p>
      <p>OpenStreetMap and Microsoft footprints cover the municipality and eastern survey area. Actual building count unknown.
        <span lang="th">ผังอาคารในเขตเทศบาลและพื้นที่สำรวจด้านตะวันออก ยังไม่ทราบจำนวนอาคารจริง</span></p>
      <a href={coverageUrl}>Overlap rules · <span lang="th">เกณฑ์คัดข้อมูลซ้ำ</span> (JSON)</a>
      <p>Esri World Imagery reviewed 21–30 Oct 2026. Capture dates unknown. Reviewers marked {openAir} sites as open air and left {reviewed - classified - openAir} unresolved.
        <span lang="th">ตรวจภาพวันที่ 21–30 ต.ค. 2569 ไม่ทราบวันถ่ายภาพ พื้นที่เปิดโล่ง {openAir} แห่ง ระบุไม่ได้ {reviewed - classified - openAir} แห่ง</span></p>
      <p>Image preparation varied by area. All 64 Microsoft IDs came from southern old town.
        <span lang="th">การเตรียมภาพต่างกันตามพื้นที่ รหัส Microsoft ทั้ง 64 รายการมาจากเมืองเก่าตอนใต้</span></p>
    </details>
  </section>;
}

export function BuildingFindings() {
  const [result, setResult] = useState<Result>("loading");
  useEffect(() => {
    if (result !== "loading") return;
    const request = new AbortController();
    const timeout = window.setTimeout(() => request.abort(), 10000);
    let active = true;
    fetch(coverageUrl, { signal: request.signal, cache: "no-cache" })
      .then(readCoverage)
      .catch(() => "unavailable" as const)
      .then(data => { if (active) setResult(data); });
    return () => {
      active = false;
      window.clearTimeout(timeout);
      request.abort();
    };
  }, [result]);
  return <ModelResults result={result} retry={() => setResult("loading")} />;
}
