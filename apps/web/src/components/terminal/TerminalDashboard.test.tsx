import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { TerminalDashboard } from "./TerminalDashboard";

const fixture = vi.hoisted(() => ({
  withdrawn: false, tier: "live", bank: 4 as number | null, locale: "en" as "en" | "th",
  observedAt: "2026-12-30T02:10:00Z",
}));

vi.mock("../../hooks/useLocale", () => ({
  useLocale: () => ({ locale: fixture.locale, t: (labels: Record<string, string>) => labels[fixture.locale] }),
}));
vi.mock("../../hooks/useFeed", () => ({
  useFeed: (path: string) => {
    const { tier, bank, observedAt } = fixture;
    const data = path.endsWith("/gauges") ? [
      { stationCode: "PTTEP3", id: "PTTEP3", name: "River", observedAt, bankMsl: bank, levelMsl: 4, diffFromBank: 0, trend: "unknown" },
      { stationCode: "OLD", id: "OLD", name: "Old", observedAt: "2026-12-29T01:00:00Z", bankMsl: 4, levelMsl: 6, diffFromBank: 2 },
    ] : path.endsWith("/ews") ? [
      { id: "STN1", observedAt: "2026-12-30T02:00:00Z", status: 3, stale: false },
      ...(fixture.withdrawn ? [{ id: "STN1", observedAt, status: 0, stale: false }] : []),
    ] : path.endsWith("/air4thai") ? [
      { station: "Measured", source: "air4thai", observedAt, pm25: 0, aqi: 0 },
      { station: "Expired", source: "air4thai", observedAt: "2026-12-29T01:00:00Z", pm25: 180, aqi: 200 },
    ] : path.endsWith("/air-quality") ? [
      { station: "Model", source: "open-meteo", observedAt, pm25: 90, aqi: 120 },
    ] : [];
    return { data, fallbackTier: tier, source: "thaiwater", ageMinutes: 0 };
  },
}));

function render() {
  return renderToStaticMarkup(<TerminalDashboard onFlip={() => {}} />).replace(/<[^>]+>/g, "");
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(fixture.observedAt));
  fixture.tier = "live";
  fixture.bank = 4;
  fixture.withdrawn = false;
  fixture.locale = "en";
});
afterEach(() => { vi.useRealTimers(); });

test("station maxima preserve zero and exclude expired stations and model estimates", () => {
  const text = render();
  expect(text).toContain("Recent station maxima · PM2.5 0 µg/m³ · AQI 0");
  expect(text).toContain("Model90 µg/m³");
  expect(text).toContain("At bank");
  expect(text).toContain("Above bank / gauges with bank reference0 / 1");
  fixture.bank = null;
  expect(render()).not.toContain("At bank");
  expect(render()).toContain("Above bank / gauges with bank reference—");
});

test.each(["en", "th"] as const)("same observation survives a tier and language change, then ages out (%s)", locale => {
  fixture.locale = locale;
  const text = render();
  expect(text).toContain("PTTEP3");
  expect(text).toContain("09:10 ICT");
  fixture.tier = "cache";
  const retained = render();
  expect(retained).toContain("PTTEP3");
  expect(retained).not.toEqual(text);
  vi.advanceTimersByTime(121 * 60_000);
  expect(render()).toContain("PM2.5 — µg/m³ · AQI —");
  fixture.tier = "live";
  vi.setSystemTime(new Date(fixture.observedAt));
  expect(render()).toEqual(text);
});

test("only a live, unsuperseded DWR alert is presented as active", () => {
  expect(render()).toContain("DWR has declared an alert");
  fixture.tier = "cache";
  expect(render()).toContain("Latest DWR alert status unconfirmed");
  expect(render()).not.toContain("DWR has declared an alert");
  fixture.tier = "live";
  fixture.withdrawn = true;
  expect(render()).toContain("No declared DWR alert among current reporting stations");
});
