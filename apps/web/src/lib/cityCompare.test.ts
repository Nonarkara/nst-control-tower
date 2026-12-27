import {describe, expect, it} from "vitest";
import type {RainfallStation, WaterGauge} from "@nst/shared";
import {measurements, nearby, pixels, cityArea} from "./cityCompare";

const observedAt="2026-12-27T12:00:00Z", now=Date.parse(observedAt);
const point={lat:8.43,lng:99.96};
const water={...point,observedAt,levelMsl:2.3,bankMsl:3,diffFromBank:-0.7} as WaterGauge;
const rain={...point,observedAt,rain1h:0,rain24h:12} as RainfallStation;

describe("NST station comparison",()=>{
  it("uses local stations and a shared Mercator scale",()=>{
    expect(cityArea(point)).toBe(true);
    expect(cityArea({...point,lat:9})).toBe(false);
    expect(pixels(point,16)).toEqual(pixels(point,15).map(v=>2*v));
  });
  it("restricts rainfall to the closest instrument inside 500 metres",()=>{
    const far={...rain,lat:8.435};
    expect(nearby(point,[far])).toBeUndefined();
    expect(nearby(point,[far,{...rain,lat:8.434},rain])?.metres).toBe(0);
  });
  it("keeps real zero rain distinct from missing evidence",()=>{
    expect(measurements(water,[rain],now,true,true)).toMatchObject({bank:-70,hour:0,day:12});
    expect(measurements(water,[],now,true,true).hour).toBeNull();
    expect(measurements(water,[rain],now,false,false)).toMatchObject({bank:null,hour:null,day:null});
    expect(measurements(water,[rain],now+121*60000,true,true)).toMatchObject({bank:null,hour:null,day:null});
  });
  it("never plots an elevation as a bank difference",()=>{
    for(const bankMsl of [0,null]) expect(measurements({...water,bankMsl,diffFromBank:2.3},[],now,true,true).bank).toBeNull();
  });
});
