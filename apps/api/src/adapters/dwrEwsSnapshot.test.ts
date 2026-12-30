import {afterEach,describe,it,expect,vi} from "vitest";
const stamp=new Date(Date.now()-120_000).toISOString();
const observation=new Date(Date.now()-30*60_000).toISOString();
const snapshot={features:[{id:"critical",status:3,stale:false,observedAt:observation}],meta:{source:"dwr-ews",fetchedAt:stamp,ageMinutes:0,fallbackTier:"live"}};
function cachesFor(key:string,body:unknown){const store=new Map([[key,Response.json(body)]]);return{store,default:{match:async(r:Request)=>store.get(r.url)?.clone(),put:async(r:Request,s:Response)=>{store.set(r.url,s);}}};}
afterEach(()=>{vi.useRealTimers();vi.unstubAllGlobals();vi.restoreAllMocks();});
describe("DWR snapshots across cold workers",()=>{
 it("preserves a critical warning and its original clocks during a522 refresh",async()=>{
  // The snapshot fixture is exactly two minutes old, even on slow cold imports.
  vi.spyOn(Date, "now").mockReturnValue(Date.parse(stamp) + 120_000);
  vi.resetModules();
  const {fetchEwsStations,DWR_SNAPSHOT_KEY}=await import("./dwrEws");
  const {withCacheLifetime}=await import("../lib/cache");
  const c=cachesFor(DWR_SNAPSHOT_KEY,snapshot);vi.stubGlobal("caches",c);
  vi.stubGlobal("fetch",vi.fn(async()=>new Response("origin timeout",{status:522})));
  const work:Promise<unknown>[]=[];
  const feed=await withCacheLifetime(p=>{work.push(p);},()=>fetchEwsStations());
  await Promise.all(work);
  expect(feed.meta).toMatchObject({fetchedAt:stamp,ageMinutes:2,fallbackTier:"cache"});
  expect(feed.features[0]).toMatchObject({status:3,observedAt:observation});
  expect((await c.store.get(DWR_SNAPSHOT_KEY)!.clone().json() as typeof snapshot).meta.fetchedAt).toBe(stamp);
 });
 it.each([3,6])("keeps %s-hour-old warning evidence without declaring it current",async(hours)=>{
  const now=Date.now();vi.spyOn(Date,"now").mockReturnValue(now);
  vi.resetModules();const {fetchEwsStations,DWR_SNAPSHOT_KEY}=await import("./dwrEws");
  const {withCacheLifetime}=await import("../lib/cache");const {officialPart}=await import("./mayorDesk");
  const oldStamp=new Date(now-hours*3600_000).toISOString();
  const oldObservation=new Date(now-(hours+1)*3600_000).toISOString();
  const old={...snapshot,features:[{...snapshot.features[0],observedAt:oldObservation}],meta:{...snapshot.meta,fetchedAt:oldStamp}};
  const c=cachesFor(DWR_SNAPSHOT_KEY,old);vi.stubGlobal("caches",c);
  vi.stubGlobal("fetch",vi.fn(async()=>new Response("down",{status:522})));
  const work:Promise<unknown>[]=[];
  const feed=await withCacheLifetime(p=>work.push(p),()=>fetchEwsStations());await Promise.all(work);
  expect(feed.meta).toMatchObject({fetchedAt:oldStamp,ageMinutes:hours*60,fallbackTier:"cache"});
  expect(feed.features[0]).toMatchObject({status:3,observedAt:oldObservation,stale:true});
  expect(officialPart(feed.features,Date.now())).toMatchObject({level:"unknown"});
  expect(officialPart(feed.features,Date.now()).declared).not.toBe(true);
  expect((await c.store.get(DWR_SNAPSHOT_KEY)!.clone().json() as typeof old).meta.fetchedAt).toBe(oldStamp);
  vi.mocked(Date.now).mockReturnValue(now+(6-hours)*3600_000+1);
  const expiredWork:Promise<unknown>[]=[];
  const expired=await withCacheLifetime(p=>expiredWork.push(p),()=>fetchEwsStations());await Promise.all(expiredWork);
  expect(expired.features).toEqual([]);
  expect(expired.meta).toMatchObject({fetchedAt:oldStamp,fallbackTier:"unavailable"});
 });
 it("ages each observation independently of a recent snapshot retrieval",async()=>{
  const now=Date.now();vi.spyOn(Date,"now").mockReturnValue(now);
  vi.resetModules();const {fetchEwsStations,DWR_SNAPSHOT_KEY}=await import("./dwrEws");
  const {withCacheLifetime}=await import("../lib/cache");
  const features=[-120*60_000,-120*60_000-1,6*60_000,null].map((offset,i)=>({
    ...snapshot.features[0],id:`clock-${i}`,observedAt:offset==null?"invalid":new Date(now+offset).toISOString(),
  }));
  vi.stubGlobal("caches",cachesFor(DWR_SNAPSHOT_KEY,{...snapshot,features,meta:{...snapshot.meta,fetchedAt:new Date(now-120_000).toISOString()}}));
  vi.stubGlobal("fetch",vi.fn(async()=>new Response("down",{status:522})));
  const work:Promise<unknown>[]=[];
  const feed=await withCacheLifetime(p=>work.push(p),()=>fetchEwsStations());await Promise.all(work);
  expect(feed.features.map(s=>s.stale)).toEqual([false,true,true,true]);
  expect(feed.features.map(s=>s.status)).toEqual([3,3,3,3]);
  expect(feed.features.map(s=>s.observedAt)).toEqual(features.map(s=>s.observedAt));
 });
 it("stores fresh snapshots for six hours without changing their clocks",async()=>{
  vi.useFakeTimers();vi.setSystemTime(new Date("2026-11-06T08:00:00Z"));
  vi.resetModules();const {probeEwsStations,DWR_SNAPSHOT_KEY}=await import("./dwrEws");
  const c=cachesFor(DWR_SNAPSHOT_KEY,snapshot);vi.stubGlobal("caches",c);
  vi.stubGlobal("fetch",vi.fn(async()=>Response.json([{stn:"TEST",province:"นครศรีธรรมราช",latitude:"8.4",longitude:"99.9",date:"06/11/69 09:30 น.",status:"3"},
    {stn:"CURRENT",province:"นครศรีธรรมราช",latitude:"8.4",longitude:"99.9",date:"06/11/69 14:30 น.",status:"0"}])));
  const feed=await probeEwsStations();const saved=c.store.get(DWR_SNAPSHOT_KEY)!;
  expect(feed.features[0].stale).toBe(true); // recent retrieval cannot revive an old observation
  expect(saved.headers.get("cache-control")).toBe("public, max-age=21600");
  expect((await saved.clone().json() as typeof snapshot).meta.fetchedAt).toBe(feed.meta.fetchedAt);
 });
 it("does not turn expired or future snapshots into fresh normal observations",async()=>{
  for(const offset of [-361*60_000,6*60_000,null]){
   vi.resetModules();const {fetchEwsStations,DWR_SNAPSHOT_KEY}=await import("./dwrEws");
   vi.stubGlobal("caches",cachesFor(DWR_SNAPSHOT_KEY,{...snapshot,meta:{...snapshot.meta,fetchedAt:offset==null?"invalid":new Date(Date.now()+offset).toISOString()}}));
   vi.stubGlobal("fetch",vi.fn(async()=>new Response("down",{status:522})));
   const feed=await fetchEwsStations();expect(feed.meta.fallbackTier).toBe("unavailable");expect(feed.features).toEqual([]);
  }
 });
 it("an empty source response cannot overwrite a last-good warning",async()=>{
  vi.resetModules();const {fetchEwsStations,DWR_SNAPSHOT_KEY}=await import("./dwrEws");const {withCacheLifetime}=await import("../lib/cache");
  const c=cachesFor(DWR_SNAPSHOT_KEY,snapshot);vi.stubGlobal("caches",c);vi.stubGlobal("fetch",vi.fn(async()=>Response.json([])));
  const work:Promise<unknown>[]=[];const feed=await withCacheLifetime(p=>{work.push(p);},()=>fetchEwsStations());await Promise.all(work);
  expect(feed.features[0].status).toBe(3);expect(feed.meta.fallbackTier).toBe("cache");expect((await c.store.get(DWR_SNAPSHOT_KEY)!.clone().json() as typeof snapshot).meta.fetchedAt).toBe(stamp);
 });
});

it("a recent report with malformed status cannot overwrite the last known DWR warning", async () => {
  vi.resetModules();
  const { probeEwsStations, DWR_SNAPSHOT_KEY } = await import("./dwrEws");
  const cache = cachesFor(DWR_SNAPSHOT_KEY, snapshot);
  vi.stubGlobal("caches", cache);
  vi.stubGlobal("fetch", vi.fn(async () => Response.json([{
    stn: "INVALID", province: "นครศรีธรรมราช", latitude: "8.4", longitude: "99.9",
    date: "06/11/69 09:30 น.", status: "2oops",
  }])));
  const result = await probeEwsStations();
  expect(result.features[0]).toMatchObject({ statusKnown: false });
  expect(await cache.store.get(DWR_SNAPSHOT_KEY)!.clone().json()).toEqual(snapshot);
});

it("promotes the next successful origin read while a warm isolate serves retained readings", async () => {
  vi.resetModules();
  vi.useFakeTimers({ toFake: ["Date"] });
  const now = new Date("2026-11-06T08:00:00Z");
  vi.setSystemTime(now);
  const { fetchEwsStations, DWR_SNAPSHOT_KEY } = await import("./dwrEws");
  const { withCacheLifetime } = await import("../lib/cache");
  const retained = { features: [{ ...snapshot.features[0], id: "RECOVERED", observedAt: "2026-11-06T07:30:00.000Z" }],
    meta: { ...snapshot.meta, fetchedAt: "2026-11-06T07:58:00.000Z" } };
  vi.stubGlobal("caches", cachesFor(DWR_SNAPSHOT_KEY, retained));
  const fetch = vi.fn()
    .mockResolvedValueOnce(new Response("origin timeout", { status: 522 }))
    .mockResolvedValueOnce(Response.json([{
      stn: "RECOVERED", status: 2, province: "นครศรีธรรมราช", latitude: 8.4, longitude: 99.9,
      date: "06/11/69 14:45 น.",
    }]));
  vi.stubGlobal("fetch", fetch);
  const work: Promise<unknown>[] = [];
  const read = () => withCacheLifetime(promise => work.push(promise), fetchEwsStations);
  expect((await read()).meta.fallbackTier).toBe("cache");
  await Promise.all(work.splice(0));

  vi.setSystemTime(now.getTime() + 61_000);
  expect((await read()).meta.fallbackTier).toBe("cache");
  await Promise.all(work);
  const recovered = await read();
  expect(recovered.meta).toMatchObject({ fallbackTier: "live", fetchedAt: "2026-11-06T08:01:01.000Z" });
  expect(recovered.features[0]).toMatchObject({ id: "RECOVERED", status: 2, observedAt: "2026-11-06T07:45:00.000Z" });
  expect(fetch).toHaveBeenCalledTimes(2);
  const request = new Request(fetch.mock.calls[1][0], fetch.mock.calls[1][1]);
  expect(request.headers.get("content-type")).toContain("application/x-www-form-urlencoded");
  expect(await request.text()).toBe("action=LoadStation");
});

it("a slow origin can warm the next request without making a deadline failure look healthy", async () => {
  vi.resetModules();
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-11-06T08:00:00Z"));
  const { fetchEwsStations, probeEwsStations, DWR_SNAPSHOT_KEY } = await import("./dwrEws");
  const { withCacheLifetime } = await import("../lib/cache");
  const cache = cachesFor(DWR_SNAPSHOT_KEY, snapshot);
  cache.store.clear();
  vi.stubGlobal("caches", cache);
  const origin = vi.fn(async () => {
    await new Promise(resolve => setTimeout(resolve, 35_000));
    return Response.json([{ stn: "LATE", status: 2, province: "นครศรีธรรมราช",
      latitude: 8.4, longitude: 99.9, date: "06/11/69 14:45 น." }]);
  });
  vi.stubGlobal("fetch", origin);
  const background: Promise<unknown>[] = [];
  const probe = withCacheLifetime(work => background.push(work), probeEwsStations);
  const deadline = expect(probe).rejects.toThrow(/deadline/);
  await vi.advanceTimersByTimeAsync(21_001);
  await deadline;
  expect(background).toHaveLength(1);
  await vi.advanceTimersByTimeAsync(14_000);
  await Promise.all(background);
  const feed = await fetchEwsStations();
  expect(feed.features[0]).toMatchObject({id: "LATE", status: 2, observedAt: "2026-11-06T07:45:00.000Z"});
  expect(origin).toHaveBeenCalledTimes(1);
});

it("retries an early DWR 522 once and requires a real station response", async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-11-06T08:00:00Z"));
  vi.resetModules();
  const {probeEwsStations} = await import("./dwrEws");
  const request = vi.fn().mockResolvedValueOnce(new Response(null, {status:522}))
    .mockResolvedValueOnce(Response.json([{stn:"CURRENT",province:"นครศรีธรรมราช",
      latitude:"8.4",longitude:"99.9",date:"06/11/69 14:30 น.",status:"3"}]));
  vi.stubGlobal("fetch", request);
  const pending = probeEwsStations();
  await vi.advanceTimersByTimeAsync(800);
  expect((await pending).features[0].status).toBe(3);
  expect(request).toHaveBeenCalledTimes(2);
});

it("recovers a cold display from an early 522 and shares recent evidence when regional storage misses", async () => {
  vi.resetModules();
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-11-06T08:00:00Z"));
  const { fetchEwsStations, probeEwsStations } = await import("./dwrEws");
  vi.stubGlobal("caches", { default: { match: async () => undefined, put: async () => {} } });
  const row = { stn: "NST", status: 2, province: "นครศรีธรรมราช", latitude: "8.4",
    longitude: "99.9", date: "06/11/69 14:45 น." };
  const request = vi.fn()
    .mockResolvedValueOnce(new Response(null, { status: 522 }))
    .mockResolvedValueOnce(Response.json([row]))
    .mockResolvedValueOnce(Response.json([{ ...row, status: 3 }]))
    .mockResolvedValue(new Response(null, { status: 522 }));
  vi.stubGlobal("fetch", request);
  const first = fetchEwsStations();
  await vi.advanceTimersByTimeAsync(800);
  expect((await first).features[0].status).toBe(2);
  await vi.advanceTimersByTimeAsync(10_000);
  const probe = await probeEwsStations();
  expect(probe.features[0].status).toBe(3);
  expect((await fetchEwsStations()).features[0].status).toBe(3);
  await vi.advanceTimersByTimeAsync(61_000);
  const { withCacheLifetime } = await import("../lib/cache");
  const pending: Promise<unknown>[] = [];
  const cached = await withCacheLifetime(work => pending.push(work), fetchEwsStations);
  await Promise.all(pending);
  expect(cached.meta).toMatchObject({ fallbackTier: "cache", fetchedAt: probe.meta.fetchedAt });
  expect(cached.features[0].observedAt).toBe(probe.features[0].observedAt);
  expect(request).toHaveBeenCalledTimes(4);
  const retained = await fetchEwsStations();
  expect(retained.meta).toMatchObject({ fallbackTier: "cache", fetchedAt: probe.meta.fetchedAt });
  expect(retained.features[0].status).toBe(3);
});

it("replays 15:04 across two isolates with a newer durable cancellation, one read and one slow refresh per pair", async () => {
  vi.useFakeTimers();
  const now = Date.parse("2026-12-29T15:04:00+07:00");
  vi.setSystemTime(now);
  const feed = (minutes: number, age: number, status: number) => ({
    meta: { ...snapshot.meta, fetchedAt: new Date(now - minutes * 60_000).toISOString() },
    features: Array.from({ length: 86 }, (_, i) => ({ id: "private-" + i, status, statusKnown: true,
      observedAt: new Date(now - (i < 80 ? age : 200) * 60_000).toISOString(), stale: false })),
  });
  const read = vi.fn(async () => Response.json(feed(5, 20, 0)));
  const namespace = { idFromName: () => "test", get: () => ({ fetch: read }) } as unknown as DurableObjectNamespace;
  const origin = vi.fn(async () => {
    await new Promise(resolve => setTimeout(resolve, 5000));
    return new Response(null, { status: 522 });
  });
  const log = vi.spyOn(console, "info");
  vi.stubGlobal("fetch", origin);
  for (const region of [1, 2]) {
    vi.resetModules();
    const { fetchEwsStations, DWR_SNAPSHOT_KEY } = await import("./dwrEws");
    const { setCache, withCacheLifetime } = await import("../lib/cache");
    const { withDwrStorage } = await import("../lib/dwrSnapshot");
    if (region === 1) setCache("dwr-ews", feed(86, 130, 3), -1);
    vi.stubGlobal("caches", cachesFor(DWR_SNAPSHOT_KEY, feed(region === 1 ? 10 : 86, 130, 3)));
    const background: Promise<unknown>[] = [];
    const display = () => withCacheLifetime(p => background.push(p), () => withDwrStorage(namespace, fetchEwsStations));
    const [first, second] = await Promise.all([display(), display()]);
    expect(first.meta).toMatchObject({ fallbackTier: "cache", fetchedAt: feed(5, 20, 0).meta.fetchedAt });
    expect(first.features.filter(row => !row.stale && row.status === 0)).toHaveLength(80);
    expect(second).toEqual(first);
    await display();
    expect(read).toHaveBeenCalledTimes(region);
    expect(origin).toHaveBeenCalledTimes(region);
    await vi.advanceTimersByTimeAsync(5000);
    await Promise.all(background);
  }
  expect(JSON.stringify(log.mock.calls)).not.toContain("private-");
});

it("keeps exact observation and retrieval boundaries while a refresh is pending", async () => {
  vi.useFakeTimers();
  vi.resetModules();
  const now = Date.parse("2026-12-29T15:04:00+07:00");
  vi.setSystemTime(now);
  const { fetchEwsStations, DWR_SNAPSHOT_KEY } = await import("./dwrEws");
  const { withCacheLifetime } = await import("../lib/cache");
  const pending: Promise<unknown>[] = [];
  const display = () => withCacheLifetime(p => pending.push(p), fetchEwsStations);
  const clock = (age: number) => new Date(now - age).toISOString();
  const saved = { meta: { ...snapshot.meta, fetchedAt: clock(120_000) },
    features: [-1, 0, 1].map(offset => ({ id: String(offset), statusKnown: true, status: 3,
      observedAt: clock(7_200_000 + offset), stale: false })) };
  vi.stubGlobal("caches", cachesFor(DWR_SNAPSHOT_KEY, saved));
  vi.stubGlobal("fetch", vi.fn(async () => new Response(null, { status: 522 })));
  expect((await display()).features.map(row => row.stale)).toEqual([false, false, true]);
  await Promise.all(pending.splice(0));
  vi.setSystemTime(Date.parse(saved.meta.fetchedAt) + 21_600_000 - 1);
  expect((await display()).features).toHaveLength(3);
  await vi.advanceTimersByTimeAsync(1);
  expect((await display()).features).toHaveLength(3);
  await vi.advanceTimersByTimeAsync(1);
  const expired = display();
  await vi.advanceTimersByTimeAsync(751);
  expect((await expired).meta.fallbackTier).toBe("unavailable");
  await Promise.all(pending);
});

it("preserves a warning across a peer update and accepts a later explicit withdrawal", async () => {
  vi.resetModules();
  vi.useFakeTimers();
  const now = Date.parse("2026-12-29T15:04:00+07:00");
  vi.setSystemTime(now);
  const { fetchEwsStations, DWR_SNAPSHOT_KEY } = await import("./dwrEws");
  const { setCache } = await import("../lib/cache");
  const stamp = (ms: number) => new Date(now + ms).toISOString();
  const row = (id: string, age: number, status: number) =>
    ({ id, observedAt: stamp(-age), status, statusKnown: true, stale: false });
  const prior = { meta: { ...snapshot.meta, fetchedAt: stamp(-80_000) },
    features: [row("warning", 100_000, 3), row("peer", 100_000, 1)] };
  setCache("dwr-ews", prior, -1);
  const incoming = { meta: { ...snapshot.meta, fetchedAt: stamp(-1000) },
    features: [row("warning", 110_000, 0), row("peer", 10_000, 2)] };
  const cache = cachesFor(DWR_SNAPSHOT_KEY, incoming);
  vi.stubGlobal("caches", cache);
  vi.stubGlobal("fetch", vi.fn(async () => new Response(null, { status: 522 })));
  const mixed = await fetchEwsStations();
  expect(mixed.meta.fallbackTier).toBe("cache");
  expect(mixed.features).toMatchObject([{ status: 3, retainedFetchedAt: prior.meta.fetchedAt }, { status: 2 }]);
  await vi.advanceTimersByTimeAsync(61_000);
  cache.store.set(DWR_SNAPSHOT_KEY, Response.json({ meta: { ...snapshot.meta, fetchedAt: stamp(60_000) },
    features: [row("peer", -55_000, 2)] }));
  const partial = await fetchEwsStations();
  expect(partial.features.find(r => r.id === "warning")).toMatchObject({ status: 3, retainedFetchedAt: prior.meta.fetchedAt });
  await vi.advanceTimersByTimeAsync(61_000);
  cache.store.set(DWR_SNAPSHOT_KEY, Response.json({ meta: { ...snapshot.meta, fetchedAt: stamp(120_000) },
    features: [row("warning", -110_000, 0), row("peer", 30_000, 1)] }));
  const withdrawn = await fetchEwsStations();
  expect(withdrawn.features).toMatchObject([{ status: 0, statusKnown: true }, { status: 2 }]);
});
