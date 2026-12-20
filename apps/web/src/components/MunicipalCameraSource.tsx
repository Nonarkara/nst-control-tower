import { useEffect, useState } from "react";
import type { CctvCamera } from "../map/layers";
import { getCachedFrame } from "../lib/cctvCapturePool";

/** The municipal reader forbids cross-origin framing. Show existing evidence
 * without starting another decoder; open its supported live player directly. */
export function MunicipalCameraSource({ camera, onCompare }: { camera: CctvCamera; onCompare?: () => void }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const update = () => setNow(Date.now());
    const timer = window.setInterval(update, 15_000);
    document.addEventListener("visibilitychange", update);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", update);
    };
  }, []);
  const frame = getCachedFrame(camera.id);
  const validClock = !!frame && Number.isFinite(frame.capturedAt) && frame.capturedAt <= now + 5_000;
  const stale = !!frame && (!validClock || now - frame.capturedAt > 90_000);
  const receipt = validClock ? new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Bangkok", day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit",
  }).format(frame!.capturedAt) : null;
  return <section className="cctv-source-preview" aria-label="Municipal camera source">
    <div className="cctv-source-preview__actions">
      {camera.embedUrl && <a className="btn" href={camera.embedUrl} target="_blank" rel="noreferrer">Open SD live ↗</a>}
      {camera.embedHdUrl && <a className="btn" href={camera.embedHdUrl} target="_blank" rel="noreferrer">Open HD live ↗</a>}
      {onCompare && <button className="btn" type="button" data-open-comparison onClick={onCompare}>Compare water images · CV</button>}
    </div>
    <p role="status">{!frame ? "No captured still in this tab · ยังไม่มีภาพที่รับไว้ในแท็บนี้" : stale ? "STALE received still · ภาพที่รับไว้เก่า/เวลาไม่พร้อม" : "Received still · ภาพที่รับไว้ ไม่ใช่วิดีโอสด"}</p>
    {frame && <figure><img className="cctv-video" src={frame.dataUrl} alt={`Received camera still: ${camera.name}`} />
      <figcaption>{receipt ? `Received ${receipt} ICT` : "Receipt time unavailable"} · Camera observation time unavailable · ไม่ทราบเวลาภาพต้นทาง</figcaption>
    </figure>}
  </section>;
}
