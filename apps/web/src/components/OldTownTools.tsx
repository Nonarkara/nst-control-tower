import { useState, type RefObject } from "react";
import { Dialog } from "./Dialog";
import "../styles/old-town.css";

export const OLD_TOWN = {
  latitude: 8.42570, longitude: 99.96420, pitch: 60, bearing: -18, zoom: 19,
};

/** A rejected WebGL context must leave the non-map evidence reachable. */
export function canRenderMap() {
  try {
    const gl = document.createElement("canvas").getContext("webgl2");
    gl?.getExtension("WEBGL_lose_context")?.loseContext();
    return Boolean(gl);
  } catch { return false; }
}

interface Props {
  thai: boolean;
  scale: RefObject<HTMLOutputElement | null>;
  initialZoom: number;
  onExit: () => void;
  onReset: () => void;
}

export function OldTownTools({ thai, scale, initialZoom, onExit, onReset }: Props) {
  const [open, setOpen] = useState(false);
  return <div className="old-town-tools">
    <button type="button" onClick={onExit}>{thai ? "กลับทั้งเมือง" : "City view"}</button>
    <button type="button" onClick={onReset} title={thai ? "กลับจุดเริ่มต้นเมืองเก่า" : "Recenter on old town"}>
      {thai ? "เมืองเก่า" : "Old town"} <output aria-live="off" aria-label={thai ? "ระดับซูม" : "Zoom"} ref={scale}>{+initialZoom.toFixed(1)}</output>
    </button>
    <button type="button" aria-haspopup="dialog" onClick={() => setOpen(true)}>{thai ? "ที่มา" : "Sources"}</button>
    {open && <Dialog open size="sm" onClose={() => setOpen(false)} title={thai ? "ที่มาของแบบจำลองเมืองเก่า" : "Old town model sources"}>
      <p>{thai ? "รูปอาคารจาก OpenStreetMap และรอยอาคารที่ตรวจจากภาพดาวเทียมของ Microsoft ความสูงที่ไม่มีข้อมูลเป็นค่าประมาณ" : "Footprints come from OpenStreetMap and Microsoft satellite detections. Heights are estimated where mapped heights are missing."}</p>
      <p>{thai ? "เลือกอาคารเพื่อดูหลักฐานรูปทรงหลังคา สีเทาเรียบใช้เมื่อยังยืนยันไม่ได้ ไม่ทราบวันถ่ายภาพ" : "Select a building to inspect roof evidence. Unverified roofs use a plain cap. Aerial imagery has no confirmed capture date."}</p>
      <p><a href="/research" target="_blank" rel="noreferrer">{thai ? "ดูผลการศึกษาอาคาร" : "Review building findings"}</a></p>
    </Dialog>}
  </div>;
}
