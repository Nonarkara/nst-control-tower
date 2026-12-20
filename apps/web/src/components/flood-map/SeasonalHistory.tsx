import { useState } from "react";
import type { joinSeasonalRecords } from "../../lib/floodSeasonal";

interface Props {
  thai: boolean;
  result: ReturnType<typeof joinSeasonalRecords>;
  total: number;
  boundaryCount: number;
  failed: boolean;
  loaded: boolean;
  boundaryFailed: boolean;
  onRetry: () => void;
  onRetryBoundaries: () => void;
}

export function SeasonalHistory({ thai, result, total, boundaryCount, failed, loaded, boundaryFailed, onRetry, onRetryBoundaries }: Props) {
  const [query, setQuery] = useState("");
  const [showAll, setShowAll] = useState(false);
  const t = (th: string, en: string) => thai ? th : en;
  const normalized = query.trim().toLocaleLowerCase(thai ? "th" : "en");
  const rows = result.rows.filter(row => [row.nameTh, row.nameEn, row.districtTh, row.districtEn, row.code]
    .some(field => field.toLowerCase().includes(normalized)));
  const limit = 8;
  return <div className="seasonal-history">
    <h2>{t("ประวัติน้ำท่วมรายเดือน", "Monthly flood history")}</h2>
    <p>{t("บันทึกย้อนหลัง 2548–2564 ระดับตำบล", "2005–2021 records by tambon")}</p>
    {!loaded && <p role="status">{failed
      ? t("โหลดข้อมูล HII ไม่ได้ · จำนวนครั้งยังไม่ทราบ", "HII records unavailable. The flood count is unknown.")
      : t("กำลังโหลดบันทึก HII", "Loading HII records")}</p>}
    {failed && <button type="button" onClick={onRetry}>{t("ลองโหลดบันทึก HII อีกครั้ง", "Retry HII records")}</button>}
    {loaded && <>
      <p>{boundaryCount ? t(`${result.reporting}/${result.rows.length} ตำบลมีจำนวนครั้งในเดือนนี้`,
        `${result.reporting} of ${result.rows.length} tambons have a count for this month.`)
        : t(`พบจำนวนครั้งในบันทึกเดือนนี้ ${result.reporting} ตำบล`, `This month has counts for ${result.reporting} tambons in the source records.`)}</p>
      {!boundaryCount && <p role="status">{boundaryFailed
        ? t("ขอบเขตตำบลไม่พร้อม · ดูจากตาราง", "Boundaries unavailable. The table remains available.")
        : t("กำลังโหลดขอบเขตตำบล", "Loading tambon boundaries")}</p>}
      {boundaryFailed && <button type="button" onClick={onRetryBoundaries}>{t("ลองโหลดขอบเขตอีกครั้ง", "Retry boundaries")}</button>}
      <label>{t("ค้นหาตำบลหรืออำเภอ", "Find a tambon or district")} <input type="search" value={query}
        onChange={e => { setQuery(e.target.value); setShowAll(false); }} /></label>
      <table>
        <caption className="visually-hidden">{t("บันทึกน้ำท่วมรายเดือน HII", "HII monthly flood records")}</caption>
        <thead><tr><th scope="col">{t("ตำบล", "Tambon")}</th><th scope="col">{t("จำนวนครั้ง", "Flood count")}</th></tr></thead>
        <tbody>{(showAll ? rows : rows.slice(0, limit)).map(row => <tr key={row.code}>
          <th scope="row">{thai ? row.nameTh : row.nameEn}<small>{thai ? row.districtTh : row.districtEn}</small></th>
          <td>{row.count ?? t("ไม่พบรายงาน", "Unreported")}</td>
        </tr>)}</tbody>
      </table>
      {rows.length === 0 && <p>{t("ไม่พบตำบลที่ค้นหา", "No matching tambons")}</p>}
      {rows.length > limit && <button type="button" onClick={() => setShowAll(v => !v)} aria-expanded={showAll}>
        {showAll ? t("ย่อรายการ", "Show first 8") : t(`แสดงทั้งหมด ${rows.length}`, `Show all ${rows.length}`)}
      </button>}
      <details>
        <summary>{t("ความครอบคลุมและที่มา", "Coverage and sources")}</summary>
        <p>{t(`ทุกเดือนรวม ${total} รายการ · เดือนที่เลือกเชื่อมขอบเขตได้ ${result.matched} รายการ จับคู่ไม่ได้ ${result.unmatched} รายการ`,
          `${total} records across all months. Selected month: ${result.matched} joined to boundaries, ${result.unmatched} unmatched.`)}</p>
        <p>{t("ช่องที่ไม่มีรายงานแสดงว่าข้อมูลไม่ครบ ใช้ตรวจประวัติระดับตำบล", "Unreported entries indicate incomplete data. Counts describe the whole tambon.")}</p>
        <p><a href="https://data.hii.or.th/dataset/flood-area">HII · GISTDA 2005–2021</a> · CC BY-NC</p>
        <p><a href="https://data.humdata.org/dataset/cod-ab-tha">Royal Thai Survey Department / OCHA HDX</a> · CC BY-IGO</p>
      </details>
    </>}
  </div>;
}
