import { describe, expect, it } from "vitest";
import { SOUTHERN_PROVINCE_CODES, type SouthernFloodRiskFeed, type SouthernRiverCascadeFeed } from "@nst/shared";
import { currentRisk, currentRivers } from "./regionalEvidence";

const now = Date.parse("2026-12-25T10:00:00Z");
const fresh = {loadedAt: new Date(now).toISOString(), ageMinutes: 0, fallbackTier: "live" as const};
const provinces = [...SOUTHERN_PROVINCE_CODES].map(provinceCode => ({provinceCode}));
const risk = {provinces} as SouthernFloodRiskFeed;
const rivers = {reaches: Array.from({length:5}, () => ({discharge:0}))} as SouthernRiverCascadeFeed;

describe("regional map evidence", () => {
  it("requires distinct southern provinces and an unexpired original timestamp", () => {
    const feed = {...fresh, data:[risk]};
    expect(currentRisk(feed, now)).toBe(risk);
    expect(currentRisk({...feed, retained:true}, now)).toBeNull();
    expect(currentRisk({...feed, data:[]}, now)).toBeNull();
    const duplicate = {...risk, provinces:[risk.provinces[1],...risk.provinces.slice(1)]};
    expect(currentRisk({...feed, data:[duplicate]}, now)).toBeNull();
    expect(currentRisk(feed, now + 900001)).toBeNull();
  });
  it("accepts zero flow, rejects expired, missing and cached model results", () => {
    const feed = {...fresh, data:[rivers]};
    expect(currentRivers(feed, now)).toBe(rivers);
    expect(currentRivers(feed, now + 1800001)).toBeNull();
    expect(currentRivers({...feed, fallbackTier:"cache"}, now)).toBeNull();
    const empty = {...rivers, reaches:rivers.reaches.map(r => ({...r, discharge:null}))};
    expect(currentRivers({...feed, data:[empty]}, now)).toBeNull();
  });
});

