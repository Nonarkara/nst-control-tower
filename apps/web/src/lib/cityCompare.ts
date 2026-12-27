import { isCurrentObservation, verifiedBank, type RainfallStation, type WaterGauge } from "@nst/shared";

type Location = {lat:number; lng:number};
export const cityArea = (s: Location) =>
  s.lat >= 8.33 && s.lat <= 8.52 && s.lng >= 99.85 && s.lng <= 100.06;

export function pixels({lat,lng}: Location, zoom: number) {
  const span = 256 * 2 ** zoom;
  return [(lng + 180) * span / 360, (1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) * span / 2];
}

export function nearby(g: Location, rain: RainfallStation[]) {
  // Geographical proximity only. Never infer connectivity between watersheds.
  const m = Math.PI * 6371000 / 180;
  return rain.map(r => ({r, metres: m * Math.hypot((r.lng-g.lng)*Math.cos(g.lat*Math.PI/180),r.lat-g.lat)}))
    .filter(x => x.metres <= 500).sort((a,b) => a.metres-b.metres)[0];
}

export function measurements(g: WaterGauge, rain: RainfallStation[], now:number, waterLive:boolean, rainLive:boolean) {
  const station = verifiedBank(g);
  const nearest = nearby(g, rain);
  const waterOK = waterLive && isCurrentObservation(station.observedAt,now);
  const rainOK = rainLive && isCurrentObservation(nearest?.r.observedAt,now);
  const read = (v:number|null|undefined) => rainOK && v != null && Number.isFinite(v) && v >= 0 ? v : null;
  const diff = station.diffFromBank;
  return {station,nearest,waterOK,rainOK,
    bank: waterOK && station.bankMsl != null && Number.isFinite(station.bankMsl) && diff != null && Number.isFinite(diff) ? Math.round(diff*100) : null,
    hour: read(nearest?.r.rain1h), day: read(nearest?.r.rain24h)};
}

