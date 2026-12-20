import { useEffect, useRef } from "react";
import { distanceKm, type Profile } from "../../lib/floodMapEvidence";

export function FloodProfile({ thai, profile, index, onIndex }:
  { thai: boolean; profile: Profile; index: number; onIndex: (index: number) => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const anchor = profile[index] ?? profile[0];
  const origin = profile[0];
  const length = distanceKm(origin, profile.at(-1)!);
  useEffect(() => {
    const node = canvas.current;
    if (!node) return;
    function draw() {
      const ctx = node!.getContext("2d");
      if (!ctx) return;
      const w = node!.clientWidth, h = 106;
      const scale = window.devicePixelRatio || 1;
      node!.width = w * scale;
      node!.height = h * scale;
      ctx.scale(scale, scale);
      const max = Math.max(1, ...profile.map(([, , z]) => z ?? 0));
      const min = Math.min(0, ...profile.map(([, , z]) => z ?? 0));
      const xy = (i: number, z: number) => [10 + i / (profile.length - 1) * (w - 20), 8 + (max - z) / (max - min) * 76] as const;
      ctx.strokeStyle = "#78c3ee";
      ctx.lineWidth = 2;
      ctx.beginPath();
      let connected = false;
      profile.forEach(([, , z], i) => {
        if (z == null) { connected = false; return; }
        const [x, y] = xy(i, z);
        if (connected) ctx.lineTo(x, y);
        else ctx.moveTo(x, y);
        connected = true;
      });
      ctx.stroke();
      const x = xy(index, 0)[0];
      ctx.strokeStyle = "#ffe39a";
      ctx.beginPath();
      ctx.moveTo(x, 6);
      ctx.lineTo(x, 86);
      ctx.stroke();
      ctx.fillStyle = "#b4c7d3";
      ctx.font = "12px system-ui";
      ctx.fillText("0 km", 10, 103);
      ctx.textAlign = "right";
      ctx.fillText(length.toFixed(1) + " km", w - 10, 103);
    }
    draw();
    const observer = new ResizeObserver(draw);
    observer.observe(node);
    return () => observer.disconnect();
  }, [profile, index, length]);
  return <div>
    <canvas ref={canvas} className="flood-map-profile" aria-hidden="true" />
    <label>{thai ? "ตำแหน่งตามแนวตัด" : "Position along cross-section"}
      <input type="range" min={0} max={profile.length - 1} value={index} onChange={event => onIndex(Number(event.target.value))} />
    </label>
    <p>{distanceKm(origin, anchor).toFixed(1)} km · {anchor[2] == null ? (thai ? "ไม่มีค่าระดับ" : "Elevation unavailable") : anchor[2].toFixed(1) + " m EGM2008"}</p>
    <small>{thai ? "แนวตัดพื้นผิวในแนวตรง · ไม่ใช่แนวไหลของน้ำ" : "Straight surface cross-section. Distances are across terrain."}</small>
  </div>;
}
