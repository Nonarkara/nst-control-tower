import {expect,it} from "vitest";
import {walk,type Network} from "./cityWalk";
import {operational,nextPoll} from "../hooks/feedSchedule";
const graph:Network={points:[[0,0],[500,0],[1500,0],[0,10],[0,100]],edges:[[0,1],[1,2],[3,4]]};
it("clips walking at 15 minutes without jumping to disconnected streets",()=>{
  const r=walk(graph,[0,0]);
  expect(r?.metres).toBe(1125);
  expect(r?.segments[1][1]).toEqual([1125,0]);
  expect(walk(graph,[3000,0])).toBeNull();
});
it("preserves operational cadence and backs off failing reference data",()=>{
  expect(operational("/api/water/ews",120000)).toBe(true);
  expect(operational("/api/news",180000)).toBe(false);
  expect(nextPoll(60000,8,true,1)).toBe(30000);
  expect(nextPoll(3600000,8,false,1)).toBe(900000);
  expect(nextPoll(3600000,0,false)).toBe(3600000);
});
