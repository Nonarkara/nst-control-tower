import "../styles/camera-water-watch.css";
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { CctvCamera } from "../map/layers";
import { getCachedFrame, useWhepFrame } from "../lib/cctvCapturePool";

import { framePixels } from "../lib/gaugeWatch";
import { compareBoundary, readMarkedBoundary, type BoundaryReading } from "../lib/cameraBoundary";

export interface CameraWaterSignal {
  state: "waiting" | "unavailable" | "stale" | "reference" | "inspect-rise" | "no-significant-change";
  receivedAt: number | null;
}

export function CameraWaterWatch({
  cameras, compact = false, onSignal, onShowOnMap, onReturn, returnLabel,
}: {
  cameras: CctvCamera[];
  compact?: boolean;
  onSignal?: (signal: CameraWaterSignal | null) => void;
  onShowOnMap?: () => void;
  onReturn?: () => void;
  returnLabel?: string;
}) {
  const ordered = [...cameras].filter(c => c.category === "water").sort((a, b) => Number(b.status === "online") - Number(a.status === "online") || Number(b.name.includes("คลอง")) - Number(a.name.includes("คลอง")) || a.name.localeCompare(b.name, "th"));
  const [chosen, setChosen] = useState("");
  const camera = ordered.find(c => c.id === chosen) ?? ordered[0];
  const picker = !compact ? <label>เลือกจุดเฝ้าระวัง <select value={camera?.id ?? ""} onChange={e => setChosen(e.target.value)}>{ordered.map(c => <option key={c.id} value={c.id}>{c.name} · {c.status ?? "unknown"}</option>)}</select></label> : null;
  return <CameraSession key={camera?.id ?? "none"} camera={camera} picker={picker} onSignal={onSignal} onShowOnMap={onShowOnMap} onReturn={onReturn} returnLabel={returnLabel} />;
}

// Reference images, marks and messages belong to one camera for their entire
// lifetime, including the first render after selecting a different camera.
function CameraSession({ camera, picker, onSignal, onShowOnMap, onReturn, returnLabel }: {
  camera: CctvCamera | undefined;
  picker: ReactNode;
  onSignal?: (signal: CameraWaterSignal | null) => void;
  onShowOnMap?: () => void;
  onReturn?: () => void;
  returnLabel?: string;
}) {
  const [now, setNow] = useState(Date.now);
  const [reading, setReading] = useState<BoundaryReading | null>(null);
  const [enabled, setEnabled] = useState(false);
  const [comparison, setComparison] = useState<CameraWaterSignal | null>(null);
  const [mark, setMark] = useState<{ x: number; y: number } | null>(null);
  const reference = useRef<{ cameraId: string; at: number; reading: BoundaryReading } | null>(null);
  const previousReading = useRef<BoundaryReading | null>(null);
  const [message, setMessage] = useState("เลือกจุดตัดขอบน้ำ/เสาอ้างอิงในภาพเพื่อเริ่มเทียบ ไม่แสดงระดับน้ำเป็นเมตร");
  const [baselineImage, setBaselineImage] = useState<string | null>(null);
  const frame = useWhepFrame(camera?.id ?? "none", camera?.embedUrl ? camera.embedUrl.replace(/\/?$/, "/") + "whep" : undefined, enabled && camera?.status !== "offline");
  useEffect(() => {
    if (!enabled) return;
    const updateClock = () => setNow(Date.now());
    const id = window.setInterval(updateClock, 15_000);
    document.addEventListener("visibilitychange", updateClock);
    updateClock();
    return () => {
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", updateClock);
    };
  }, [enabled]);
  useEffect(() => {
    let cancelled = false;
    if (!enabled || !mark || !frame.frame || !camera || getCachedFrame(camera.id) !== frame.frame) return;
    const current = frame.frame; const cameraId = camera.id;
    void framePixels(current.dataUrl).then(pixels => {
      if (cancelled) return;
      setComparison({ state: "unavailable", receivedAt: current.capturedAt });
      if (!pixels || Date.now() - current.capturedAt > 90_000 || current.capturedAt > Date.now() + 5_000) {
        setReading(null);
        setMessage("ภาพใช้ไม่ได้หรือเวลาไม่ถูกต้อง — ประเมินไม่ได้");
        return;
      }
      const reading = readMarkedBoundary(pixels.data, pixels.w, pixels.h, mark);
      const previous = previousReading.current;
      previousReading.current = reading;
      setReading(reading);
      if (!reading) { setMessage("แสง/ขอบภาพไม่ชัด — CV ประเมินไม่ได้ ให้ดูภาพสดและยืนยันภาคสนาม"); return; }
      if (!reference.current || reference.current.cameraId !== cameraId) {
        reference.current = { cameraId, at: current.capturedAt, reading }; setBaselineImage(current.dataUrl);
        setComparison({ state: "reference", receivedAt: current.capturedAt });
        setMessage("บันทึกภาพอ้างอิงแล้ว รอภาพถัดไป (~1 นาที) — ไม่ถือว่าภาพแรกเป็นสภาพปกติ"); return;
      }
      const state = compareBoundary(reference.current.reading, reading, current.capturedAt - reference.current.at, previous);
      if (state === "unknown" || state === "repeat") setReading(null);
      const labels = { unknown: "ภาพ/แสงเปลี่ยน หรืออ้างอิงหมดอายุ — ประเมินไม่ได้ ตั้งอ้างอิงใหม่", repeat: "ภาพซ้ำ — อาจเป็นภาพค้าง ไม่ใช้ยืนยันว่าน้ำคงที่", "inspect-rise": "ขอบภาพสูงขึ้น ≥4% ของความสูงภาพ — ให้เจ้าหน้าที่เปิดภาพสดตรวจยืนยันว่าเป็นน้ำ", "no-significant-change": "ไม่พบการเปลี่ยนขอบภาพถึงเกณฑ์ — ไม่ใช่การยืนยันว่าปลอดภัย" };
      setComparison({
        state: state === "repeat" || state === "unknown" ? "unavailable" : state,
        receivedAt: current.capturedAt,
      });
      setMessage(labels[state]);
    });
    return () => { cancelled = true; };
  }, [enabled, mark, frame.frame, camera?.id]);
  const clockNow = Math.max(now, Date.now());
  const stale = !!frame.frame && (clockNow - frame.frame.capturedAt > 90_000 || frame.frame.capturedAt > clockNow + 5_000);
  const receivedAt = frame.frame?.capturedAt ?? null;
  const currentComparison = comparison?.receivedAt === receivedAt ? comparison : null;
  const signalState =
    stale ? "stale"
      : frame.kind === "error" || camera?.status === "offline" ? "unavailable"
      : currentComparison?.state ?? "waiting";
  useEffect(() => {
    onSignal?.(enabled && mark ? { state: signalState, receivedAt: signalState === "waiting" ? null : receivedAt } : null);
  }, [enabled, mark, onSignal, receivedAt, signalState]);

  const clearReference = () => {
    reference.current = null;
    previousReading.current = null;
    setReading(null);
    setComparison(null);
    setBaselineImage(null);
  };
  const chooseMark = (next: { x: number; y: number } | null) => {
    clearReference();
    setMark(next);
    setMessage("เลือกจุดอ้างอิงใหม่ในภาพ");
  };
  const status = !enabled ? "หยุดตรวจภาพ — ไม่ได้เฝ้าระวังอยู่ และไม่ยืนยันว่าปลอดภัย" : stale ? "ภาพเก่าหรือเวลาภาพผิดปกติ — ประเมินไม่ได้ เปิดภาพสดและยืนยันภาคสนาม" : camera?.status === "offline" ? "ต้นทางแจ้งออฟไลน์ — ประเมินไม่ได้ หยุดรับภาพหรือเลือกกล้องอื่น" : frame.kind === "error" ? "รับภาพไม่สำเร็จ — เปิดภาพสดต้นทางหรือติดต่อเจ้าหน้าที่ประจำจุด" : message;
  return <section className="flood-watch-cameras camera-water-watch" aria-label="ตรวจภาพน้ำจากกล้อง">
    <div className="camera-water-watch__heading">
      <h2>เทียบภาพขอบน้ำ</h2>
      {onReturn && <button type="button" onClick={onReturn}>{returnLabel}</button>}
    </div>
    <p className="camera-water-watch__limit">เทียบตำแหน่งขอบภาพ · ยังยืนยันระดับน้ำเป็นเซนติเมตรไม่ได้</p>
    {picker}
    <div className="flood-watch-actions">
      <button type="button" data-start-comparison onClick={() => { if (enabled) chooseMark(null); setEnabled(!enabled); }}
        disabled={!enabled && (!camera?.embedUrl || camera.status === "offline")}>
        {enabled ? "หยุดรับภาพ" : "เปิดรับภาพและ CV เฉพาะกล้องนี้"}
      </button>
      {camera?.embedUrl && <a href={camera.embedHdUrl ?? camera.embedUrl} target="_blank" rel="noreferrer">เปิดภาพสดต้นทาง</a>}
    </div>
    <p role="status">{status}</p>
    {frame.frame ? <div className="flood-watch-frames"><figure><div className="flood-watch-image" role="button" tabIndex={0} aria-label="เลือกจุดอ้างอิงขอบน้ำในภาพ กด Enter หรือ Space เพื่อเลือกกลางภาพ" onKeyDown={e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); chooseMark({ x: .5, y: .6 }); } }} onClick={e => { const r = e.currentTarget.getBoundingClientRect(); chooseMark({ x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height }); }}><img src={frame.frame.dataUrl} alt={`ภาพล่าสุดที่ได้รับจาก ${camera?.name}`} />{reading && enabled && !stale && <i className="camera-water-watch__boundary" style={{ top: `${reading.y * 100}%` }} aria-label="Detected image boundary — unverified water" />}{mark && <span style={{ left: `${mark.x * 100}%`, top: `${mark.y * 100}%` }}>+</span>}</div><figcaption>รับภาพ {new Date(frame.frame.capturedAt).toLocaleTimeString("th-TH", { timeZone: "Asia/Bangkok" })} — เวลาได้รับภาพ ไม่ใช่นาฬิกาต้นทาง · คลิกจุดขอบน้ำเพื่อเทียบ</figcaption></figure>{baselineImage && <figure><img src={baselineImage} alt="ภาพอ้างอิงที่เจ้าหน้าที่เลือก" /><figcaption>ภาพอ้างอิงของกล้องนี้ · เก็บบนอุปกรณ์นี้เท่านั้น</figcaption></figure>}</div> : <p>{camera?.status === "offline" ? "ต้นทางแจ้งออฟไลน์ — เลือกกล้องอื่น" : enabled ? "กำลังขอภาพ…" : "กล้องจะไม่เชื่อมต่อจนกดเปิดรับภาพ"}</p>}
    <div className="flood-watch-actions" aria-label="Reference actions">
      <button type="button" disabled={!mark} onClick={() => chooseMark(null)}>ตั้งจุดอ้างอิงใหม่</button>
      {onShowOnMap && <button type="button" disabled={!enabled || !mark} onClick={onShowOnMap}>ติดตามบนแผนที่ · Watch on map</button>}
    </div>
    <details className="camera-water-watch__limits"><summary>ข้อจำกัดของการเทียบภาพ</summary>
    <p>ภาพมืด แสงสะท้อน กล้องหมุน หรือภาพค้างต้องให้คนตรวจ ยังไม่ผ่านการสอบเทียบกลางคืน</p>
    <p>ทำงานในแท็บนี้ระหว่างเปิดรับภาพ ไม่ใช่บริการเฝ้ากล้องเบื้องหลัง 24 ชั่วโมง · ผล CV เป็นเพียงสัญญาณให้ตรวจสอบ ไม่ใช่ประกาศราชการ ไม่ใช่หลักฐานว่าเกิด/ไม่เกิดน้ำท่วม · ปภ. 1784</p>
    </details>
  </section>;
}
