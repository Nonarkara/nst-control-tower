import { useEffect, useState } from "react";
import study from "../data/roofObservations.json";

const areaNames: Record<string, string> = {
  mahatat: "Wat Phra Mahathat",
  cityhall: "City Hall",
  oldtown: "Old town",
  south: "South",
  "oldtown-south-20261030": "Southern old town",
};

type Coverage = { originalFootprints: number; addedFootprints: number };
const coverageUrl = "/geo/nst/building-coverage.json";
const reviewed = study.observations.length;
const classified = study.observations.filter(row => row.shape !== "unknown").length;
const openAir = study.observations.filter(row => "openAir" in row && row.openAir).length;

function Bar({ label, count, base }: { label: string; count: number; base: number }) {
  const share = base ? 100 * count / base : 0;
  return (
    <div className="building-finding">
      <span>{label}</span>
      <span>{count.toLocaleString("en")} / {base.toLocaleString("en")} · {share.toFixed(1)}%</span>
      <span className="building-finding__track" aria-hidden="true">
        <span style={{ width: `${share}%` }} />
      </span>
    </div>
  );
}

export function BuildingFindings() {
  const [coverage, setCoverage] = useState<Coverage | null>();
  useEffect(() => {
    const request = new AbortController();
    fetch(coverageUrl, { signal: request.signal })
      .then(response => {
        if (!response.ok) throw new Error("Footprint summary unavailable");
        return response.json();
      })
      .then(data => {
        const counts = [data.originalFootprints, data.addedFootprints];
        if (!counts.every(n => Number.isSafeInteger(n) && n >= 0)) throw new Error("Invalid counts");
        setCoverage(data);
      })
      .catch(() => { if (!request.signal.aborted) setCoverage(null); });
    return () => request.abort();
  }, []);
  const total = coverage ? coverage.originalFootprints + coverage.addedFootprints : 0;
  return (
    <details className="building-findings">
      <summary>3D city model · preliminary findings</summary>
      {coverage ? <figure>
        <figcaption>Where the {total.toLocaleString("en")} footprints came from</figcaption>
        <Bar label="Original map" count={coverage.originalFootprints} base={total} />
        <Bar label="Satellite detections" count={coverage.addedFootprints} base={total} />
        <p>Municipal boundary and eastern road survey area. These counts describe the model’s inputs. The number of buildings on the ground is unknown.</p>
        <a href={coverageUrl}>Footprint sources and overlap rules</a>
      </figure> : <p>{coverage === null ? "Footprint counts unavailable." : "Loading footprint counts…"}</p>}
      <figure>
        <figcaption>Roof shapes identified in five study areas</figcaption>
        {study.areas.map(area => {
          const rows = study.observations.filter(row => row.area === area.id);
          return <Bar key={area.id} label={areaNames[area.id] ?? area.id}
            count={rows.filter(row => row.shape !== "unknown").length} base={rows.length} />;
        })}
        <p>Reviewers identified {classified} of {reviewed} shapes from aerial images. They marked {openAir} sites as open air and left {reviewed - classified - openAir} shapes unresolved. The selected areas cannot establish a citywide rate.</p>
        <p>Esri World Imagery reviewed in October 2026. Image capture dates are unknown.</p>
      </figure>
    </details>
  );
}
