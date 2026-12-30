import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, test } from "vitest";
import { ModelResults, readCoverage } from "./BuildingFindings";
import { revision, observationsSha256, csvSha256 } from "../data/buildingRevision.json";
import study from "../data/roofObservations.json";

const source = readFileSync(new URL("../../public/geo/nst/building-coverage.json", import.meta.url), "utf8");
const observations = readFileSync(new URL("../data/roofObservations.json", import.meta.url), "utf8");
const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");
function render(result: Parameters<typeof ModelResults>[0]["result"]) {
  return renderToStaticMarkup(<ModelResults result={result} retry={() => {}} />);
}

describe("preliminary 3D findings", () => {
  test("uses one revision for both inputs and exports exactly the plotted ratios", async () => {
    expect(sha256(observations)).toBe(observationsSha256);
    expect(new Set(study.observations.map(row => row.id)).size).toEqual(study.observations.length);
    expect(new Set(study.areas.map(row => row.id)).size).toEqual(study.areas.length);
    const html = render(await readCoverage(new Response(source)));
    expect(html).toContain(`download="nst-3d-${revision}.csv"`);
    const csv = decodeURIComponent(html.match(/data:text\/csv;charset=utf-8,([^"]+)/)![1]);
    expect(sha256(csv)).toEqual(csvSha256);
    const labels = [
      ["Original map", "แผนที่เดิม"],
      ["Satellite detections", "ตรวจพบจากดาวเทียม"],
      ["Wat Phra Mahathat", "วัดพระมหาธาตุ"],
      ["City Hall", "ศาลากลาง"],
      ["Old town", "เมืองเก่า"],
      ["South", "พื้นที่ใต้"],
      ["Southern old town", "เมืองเก่าตอนใต้"],
    ];
    const { originalFootprints, addedFootprints } = JSON.parse(source);
    const total = originalFootprints + addedFootprints;
    const expected: [string, number, number][] = [
      ["Original map", originalFootprints, total],
      ["Satellite detections", addedFootprints, total],
      ...study.areas.map(({ id }): [string, number, number] => {
        const sample = study.observations.filter(o => o.area === id);
        return [id, sample.filter(o => o.shape !== "unknown").length, sample.length];
      }),
    ];
    const rows = html.match(/<tr .*?<\/tr>/g)!;
    expect(rows).toHaveLength(7);
    rows.forEach((row, i) => {
      const [id, count, denominator] = expected[i];
      const share = count / denominator * 100;
      for (const label of labels[i]) expect(row).toContain(label);
      expect(row).toContain(`${count.toLocaleString("en")} / ${denominator.toLocaleString("en")}`);
      expect(row).toContain(`${share.toFixed(1)}%`);
      expect(Math.abs(Number(row.match(/width:([\d.]+)%/)![1]) - share)).toBeLessThanOrEqual(0.1);
      expect(csv.split("\r\n")[i + 1]).toBe([id, count, denominator, share.toFixed(1)].join(","));
    });
  });

  test("distinguishes missing samples from measured zero", () => {
    const html = render({ originalFootprints: 0, addedFootprints: 0 });
    expect(html.match(/No sample/g)).toHaveLength(2);
    expect(html).toContain("ไม่มีตัวอย่าง");
    expect(html).toContain("0 / 62<br/><strong>0.0%");
    expect(html).not.toContain("0 / 0");
    expect(html).toContain(encodeURIComponent("Original map,0,0,\r\n"));
  });

  test("invalid and mismatched counts never enter the table or download", async () => {
    expect(await readCoverage(new Response(null, { status: 503 }))).toBe("unavailable");
    expect(await readCoverage(Response.json({ originalFootprints: -1, addedFootprints: 0 }))).toBe("unavailable");
    expect(await readCoverage(new Response(source + "\n"))).toBe("mismatch");
    for (const state of ["loading", "unavailable", "mismatch"] as const) {
      const html = render(state);
      expect(html).toContain('role="status"');
      expect(html.includes("Retry")).toBe(state !== "loading");
      expect(html).not.toContain("Original map");
      expect(html).not.toContain("download=");
      expect(html).toContain("0 / 62");
    }
  });
});
