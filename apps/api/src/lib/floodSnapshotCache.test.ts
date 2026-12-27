import { expect,it } from "vitest";
import { enableLocalFloodSnapshots, floodSnapshotCache } from "./floodSnapshotCache";
it("returns independent Studio bodies and headers after each read",async()=>{
  enableLocalFloodSnapshots();
  const cache=floodSnapshotCache()!;
  const key=new Request("https://example.org/stations");
  const response=Response.json({stations:86});
  await cache.put(key,response);
  expect(response.bodyUsed).toBe(true);
  const first=await cache.match(key);
  first?.headers.set("x-test","1");
  expect(await first?.json()).toEqual({stations:86});
  const next=await cache.match(key);
  expect(next?.headers.has("x-test")).toBe(false);
  expect(await next?.json()).toEqual({stations:86});
});
