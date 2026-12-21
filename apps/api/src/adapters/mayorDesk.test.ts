import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  withinDeskBudget,
  buildDeskAnswer,
  deskHeadline,
  forecastPart,
  hasThai,
  officialPart,
  rainPart,
  rankDeskNews,
  riverLevel,
  translateHeadlines,
  riverPart,
  resetTranslateProviders,
  translateOne,
  translateOneDetailed,
  translationNote,
} from "./mayorDesk";
import type { DeskPart, IntelligenceItem } from "@nst/shared";

/**
 * The mayor's desk. The rules that decide what a duty officer is told:
 * the worst signal names the answer, every part keeps its own provenance,
 * and a part that could not be read is a line that says so — never a calm
 * line and never a dropped one.
 */
const NOW = Date.parse("2026-10-24T00:00:00Z");
const minutesAgo = (m: number) => new Date(NOW - m * 60_000).toISOString();

const part = (over: Partial<DeskPart> = {}): DeskPart => ({
  key: "p", level: "good", kind: "measured", titleTh: "ทดสอบ", titleEn: "Test",
  th: "เรียบร้อย", en: "all clear", evidence: [], sourceTh: "ทดสอบ", sourceEn: "test",
  observedAt: minutesAgo(10), staleAfterMs: 7200_000, ...over,
});

/** One DWR station, as the upstream sends it. */
const ews = (over: Record<string, unknown> = {}) => ({
  id: "STN0503", name: "บ้านนางเอื้อย", amphoe: "สิชล", type: "water", status: 0,
  waterLevel: 2.94, alertMax: 4, observedAt: minutesAgo(42), stale: false, ...over,
});

describe("the river part", () => {
  const gauge = (over: Record<string, unknown> = {}) => ({
    id: "g1", name: "ปากนคร", stationCode: "PTTEP3", diffFromBank: -1.5,
    trend: "stable" as const, levelPrev: 1.5, observedAt: minutesAgo(10), ...over,
  });

  it("a gauge over the bank is critical, inside 30 cm is an alert", () => {
    expect(riverLevel(0)).toBe("critical");
    expect(riverLevel(-0.2)).toBe("critical");
    expect(riverLevel(0.2)).toBe("alert");
    expect(riverLevel(0.5)).toBe("watch");
    expect(riverLevel(1.5)).toBe("good");
    expect(riverLevel(null)).toBe("unknown");
  });

  it("no gauge data is not evidence that the rivers are normal", () => {
    const p = riverPart([], NOW);
    expect(p.level).toBe("unknown");
    expect(p.th).toContain("ไม่ใช่หลักฐานว่าแม่น้ำปกติ");
  });

  it("no reading within 2 h says the current condition is unknown", () => {
    const p = riverPart([gauge({ observedAt: minutesAgo(200) })], NOW);
    expect(p.level).toBe("unknown");
    expect(p.th).toContain("สภาพน้ำปัจจุบันยังไม่ทราบ");
  });

  it("the closest gauge to the bank leads, with its distance and trend", () => {
    const p = riverPart([
      gauge({ id: "far", diffFromBank: -3 }),
      gauge({ id: "close", diffFromBank: -0.1, trend: "rising" }),
    ], NOW);
    expect(p.level).toBe("alert");
    expect(p.th).toContain("ปากนคร");
    expect(p.th).toContain("ต่ำกว่าตลิ่ง 10 ซม.");
    expect(p.th).toContain("กำลังขึ้น");
  });

  it("a gauge with no bank datum is counted as ungraded, not as safe", () => {
    const p = riverPart([gauge({ diffFromBank: null })], NOW);
    expect(p.level).toBe("unknown");
    expect(p.coverageIncomplete).toBe(true);
    expect(p.th).toContain("ประเมินไม่ได้");
  });
});

describe("the official part", () => {
  it("an unreadable source is NOT the same sentence as no alert", () => {
    const p = officialPart([], NOW);
    expect(p.level).toBe("unknown");
    expect(p.th).toContain("ยังยืนยันสถานะเตือน DWR ไม่ได้");
    expect(p.th).toContain("ไม่ใช่การไม่มีประกาศ");
  });

  it("an alert in force names the tier and the station", () => {
    const p = officialPart([ews({ status: 2, name: "บ้านหัวโคก" })], NOW);
    expect(p.level).toBe("alert");
    expect(p.th).toContain("DWR ประกาศเตือน 1 สถานี");
    expect(p.th).toContain("ระดับเตรียมพร้อม");
    expect(p.th).toContain("บ้านหัวโคก");
  });

  it("a critical alert is critical", () => {
    expect(officialPart([ews({ status: 3 })], NOW).level).toBe("critical");
    expect(officialPart([ews({ status: 1 })], NOW).level).toBe("watch");
  });

  it("nothing declared says so, and says how close the water is to DWR's own level", () => {
    const p = officialPart([ews()], NOW);
    expect(p.level).toBe("good");
    expect(p.th).toContain("ไม่มีประกาศเตือนจาก DWR");
    expect(p.th).toContain("เหลือ 1.06 ม.");
  });

  it("a station at DWR's own alert level is an alert even with no alert declared", () => {
    const p = officialPart([ews({ waterLevel: 4.2, alertMax: 4 })], NOW);
    expect(p.level).toBe("alert");
    // The fact that earns the chip comes first; the absence of a
    // declaration is the qualifier after it. Printing "no DWR alert"
    // first, under a heading that says "DWR warning", is a contradiction
    // on the page's most prominent line.
    expect(p.th.indexOf("ถึง/เกินเกณฑ์")).toBeGreaterThanOrEqual(0);
    expect(p.th.indexOf("ถึง/เกินเกณฑ์")).toBeLessThan(p.th.indexOf("ยังไม่มีประกาศเตือน"));
  });

  it("the official heading never contradicts its own sentence", () => {
    const declared = officialPart([ews({ status: 2 })], NOW);
    const notDeclared = officialPart([ews({ waterLevel: 4.2, alertMax: 4 })], NOW);
    // "DWR warning" as a heading in front of "no DWR warning" reads as a
    // contradiction; the heading has to be true in both branches.
    expect(declared.titleTh).toBe(notDeclared.titleTh);
    expect(notDeclared.titleTh).not.toContain("ประกาศเตือน");
  });

  it("a stale station does not lead the comparison", () => {
    const p = officialPart([
      ews({ id: "old", name: "บ้านบางตะเภา", waterLevel: 3.7, alertMax: 4, observedAt: minutesAgo(60 * 24 * 25), stale: true }),
      ews({ id: "fresh", name: "บ้านนางเอื้อย" }),
    ], NOW);
    expect(p.th).toContain("บ้านนางเอื้อย");
    expect(p.th).not.toContain("บ้านบางตะเภา");
  });

  it("a stale station never leads the evidence list", () => {
    // The stale station is closer to DWR's own threshold, so sorting by
    // margin alone puts it first. The reader's first line of evidence has
    // to be a reading from today; the silent one follows, marked.
    const p = officialPart([
      ews({ id: "old", name: "บ้านบางตะเภา", waterLevel: 3.9, alertMax: 4, observedAt: minutesAgo(60 * 24 * 25), stale: true }),
      ews({ id: "fresh", name: "บ้านนางเอื้อย" }),
    ], NOW);
    expect(p.evidence[0]).toContain("บ้านนางเอื้อย");
    expect(p.evidence[0]).not.toContain("ล้าสมัย");
    const staleLine = p.evidence.find(e => e.includes("บ้านบางตะเภา"));
    expect(staleLine).toBeDefined();
    expect(staleLine).toContain("ล้าสมัย");
    expect(p.evidence.indexOf(staleLine!)).toBeGreaterThan(0);
  });
});

describe("the rain part", () => {
  it("no rain data is not evidence that rain has stopped", () => {
    const p = rainPart([], NOW);
    expect(p.level).toBe("unknown");
    expect(p.th).toContain("ไม่ใช่หลักฐานว่าฝนไม่ตก");
  });

  it("TMD rain bands start at35.1 and90.1 mm", () => {
    const heavy = rainPart([{ id: "r1", name: "ลานสกา", amphoe: "ลานสกา", rain24h: 40, observedAt: minutesAgo(30) }], NOW);
    expect(heavy.level).toBe("watch");
    const very = rainPart([{ id: "r1", name: "ลานสกา", amphoe: "ลานสกา", rain24h: 120, observedAt: minutesAgo(30) }], NOW);
    expect(very.level).toBe("alert");
  });

  it("the wettest station is named with its amount", () => {
    const p = rainPart([
      { id: "a", name: "ท่าศาลา", amphoe: "ท่าศาลา", rain24h: 10, observedAt: minutesAgo(30) },
      { id: "b", name: "ลานสกา", amphoe: "ลานสกา", rain24h: 88, observedAt: minutesAgo(30) },
    ], NOW);
    expect(p.th).toContain("ลานสกา");
    expect(p.th).toContain("88.0 มม.");
  });
});

describe("the forecast part", () => {
  const point = { key: "ridge", nameTh: "เขาหลวง", rain24hMm: 120, peakAt: null };

  it("a stale model says so rather than serving yesterday's numbers", () => {
    const p = forecastPart([point], minutesAgo(7 * 60), NOW);
    expect(p.level).toBe("unknown");
    expect(p.th).toContain("ล้าหลัง");
  });

  it("a model is labelled as a model, not as a measurement", () => {
    const p = forecastPart([point], minutesAgo(20), NOW);
    expect(p.kind).toBe("model");
    expect(p.th).toContain("แบบจำลอง");
    expect(p.th).toContain("120 มม.");
  });
});

describe("the answer", () => {
  it("a declared alert leads the answer even when a measurement is at the same level", () => {
    // Measured on 2026-10-26 with DWR's alert in force at บ้านบางจันสี: the
    // answer led with the nearest gauge (also "watch") and the authority's
    // own declaration was the second signal. A declaration is the
    // authority's call about its own station; it outranks our reading of a
    // threshold at another one.
    const declared = officialPart([ews({ status: 1, name: "บ้านบางจันสี" })], NOW);
    const measured = riverPart([
      { id: "g1", name: "ปากนคร", stationCode: "PTTEP3", diffFromBank: -0.59, trend: "rising", observedAt: minutesAgo(10) },
    ], NOW);
    const answer = buildDeskAnswer([measured, declared]);
    expect(answer.th.startsWith("สถานะเตือน DWR:")).toBe(true);
    expect(answer.th).toContain("ประกาศเตือน");
    // The measurement is still there — it moves to a signal, it does not
    // disappear.
    expect(answer.th).toContain("สัญญาณ");
  });

  it("a critical measurement still leads a declared watch", () => {
    const declared = officialPart([ews({ status: 1, name: "บ้านบางจันสี" })], NOW);
    const critical = riverPart([
      { id: "g1", name: "ปากนคร", stationCode: "PTTEP3", diffFromBank: 0.2, trend: "rising", observedAt: minutesAgo(10) },
    ], NOW);
    const answer = buildDeskAnswer([declared, critical]);
    expect(critical.level).toBe("critical");
    expect(answer.level).toBe("critical");
    expect(answer.th.startsWith("ระดับน้ำที่สถานีวัด:")).toBe(true);
  });

  it("names the worst signal", () => {
    const answer = buildDeskAnswer([
      part({ key: "a", level: "watch", titleTh: "ฝน" }),
      part({ key: "b", level: "critical", titleTh: "ระดับน้ำ" }),
    ]);
    expect(answer.level).toBe("critical");
    expect(answer.th).toContain("ระดับน้ำ");
    expect(answer.th).toContain("และอีก 1 สัญญาณ");
  });

  it("never prints a heading that its own sentence contradicts", () => {
    // The answer prints the worst part's heading in front of its sentence.
    // "DWR warning: no DWR warning from DWR" is a contradiction on the
    // most prominent line of the page, so the heading has to be one that
    // is true whether or not the authority declared anything.
    const answer = buildDeskAnswer([officialPart([ews({ waterLevel: 4.2, alertMax: 4 })], NOW)]);
    expect(answer.th).not.toContain("ประกาศเตือน DWR:");
    expect(answer.th).toContain("สถานะเตือน DWR:");
    expect(answer.th).not.toMatch(/ประกาศเตือน อต\.:\s*ไม่มีประกาศเตือน/);
  });

  it("no signal plus a missing source is an incomplete answer, never an all-clear", () => {
    const answer = buildDeskAnswer([part({ level: "good" }), part({ key: "b", level: "unknown" })]);
    expect(answer.level).toBe("unknown");
    expect(answer.th).toContain("ยังตอบไม่ครบ");
    expect(answer.th).not.toContain("ไม่พบสัญญาณน้ำท่วมจากทุกแหล่ง");
  });

  it("nothing signalling and nothing missing still refuses to certify safety", () => {
    const answer = buildDeskAnswer([part({ level: "good" })]);
    expect(answer.level).toBe("good");
    expect(answer.th).toContain("ไม่ใช่การรับประกันความปลอดภัย");
  });

  it("incomplete coverage counts as missing, even when the level is fine", () => {
    const answer = buildDeskAnswer([part({ level: "good", coverageIncomplete: true })]);
    expect(answer.missing).toBe(1);
    expect(answer.level).toBe("unknown");
  });
});

describe("the news is most important first", () => {
  const story = (over: Partial<IntelligenceItem> & { id: string }): IntelligenceItem => ({
    title: "ข่าวทดสอบ", summary: "", source: "ทดสอบ", sourceUrl: "https://example.test",
    publishedAt: minutesAgo(30), tags: [], score: 50, kind: "news", imageUrl: undefined,
    lat: null, lng: null, placeName: null, ...over,
  });

  it("the source name is dropped from the headline — it is shown on its own line", () => {
    expect(deskHeadline("ฝนหนักที่ปากพนัง - www.topnews.co.th", "www.topnews.co.th")).toBe("ฝนหนักที่ปากพนัง");
    // A title that merely ends in a dash is left alone.
    expect(deskHeadline("น้ำท่วม - ปากพนัง", "www.topnews.co.th")).toBe("น้ำท่วม - ปากพนัง");
  });

  it("this morning beats an older story with a higher feed score", () => {
    const ranked = rankDeskNews([
      story({ id: "old", title: "Nakhon Si Thammarat wins an award", publishedAt: minutesAgo(60 * 20), score: 95, tags: ["HO"] }),
      story({ id: "new", title: "ฝนตกหนักที่ปากพนัง", publishedAt: minutesAgo(60), score: 50, tags: ["FL"] }),
    ], NOW);
    expect(ranked[0].item.id).toBe("new");
  });

  it("a flood story in a named place outranks a national story", () => {
    const ranked = rankDeskNews([
      story({ id: "national", title: "Some national story about a prize ceremony", publishedAt: minutesAgo(60), score: 90, tags: ["HO"] }),
      story({ id: "local", title: "น้ำท่วมที่ตลาดกลาง", publishedAt: minutesAgo(120), tags: ["FL"], placeName: "Talat Klang" }),
    ], NOW);
    expect(ranked[0].item.id).toBe("local");
    expect(ranked[0].whyTh).toBe("เรื่องน้ำท่วม");
  });

  it("a story older than a day and a half is not in the morning espresso", () => {
    const ranked = rankDeskNews([story({ id: "stale", publishedAt: minutesAgo(60 * 50) })], NOW);
    expect(ranked).toHaveLength(0);
  });

  it("a non-Thai headline is marked as such, so it can be translated", () => {
    const ranked = rankDeskNews([story({ id: "en", title: "Heavy rain floods Nakhon Si Thammarat" })], NOW);
    expect(ranked[0].language).toBe("en");
  });
});

describe("the translation is key-free and it is checked", () => {
  // The provider breaker is per-isolate on purpose, so it is shared between
  // the headlines of one build — and between the tests. Each test starts
  // from a clean provider state.
  beforeEach(() => resetTranslateProviders());

  it("reads the translated segments out of the endpoint's shape", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify([[["น้ำท่วมต่อเนื่อง 16 จังหวัด", "Floods persist", null, null, 3]]]), { status: 200 }),
    );
    await expect(translateOne("Floods persist in 16 provinces")).resolves.toBe("น้ำท่วมต่อเนื่อง 16 จังหวัด");
    vi.restoreAllMocks();
  });

  it("a reply with no Thai in it is a failure, not a translation", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify([[["Floods persist in 16 provinces", "Floods persist", null, null, 3]]]), { status: 200 }),
    );
    await expect(translateOne("Floods persist in 16 provinces")).resolves.toBeNull();
    vi.restoreAllMocks();
  });

  it("a reply that is not the expected shape yields nothing, and nothing breaks", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ error: "nope" }), { status: 200 }),
    );
    await expect(translateOne("Floods persist in 16 provinces")).resolves.toBeNull();
    vi.restoreAllMocks();
  });

  it("a failed request is a failure, not a broken headline", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("rate limited", { status: 429 }));
    await expect(translateOne("Floods persist in 16 provinces")).resolves.toBeNull();
    vi.restoreAllMocks();
  });

  it("a translation that grew into a paragraph is refused — the desk wants a headline", async () => {
    const long = "น้ำท่วม".repeat(60);
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify([[[long, "x", null, null, 3]]]), { status: 200 }),
    );
    await expect(translateOne("Floods persist in 16 provinces")).resolves.toBeNull();
    vi.restoreAllMocks();
  });

  it("the Thai check itself", () => {
    expect(hasThai("Floods persist in 16 provinces")).toBe(false);
    expect(hasThai("น้ำท่วมต่อเนื่อง 16 จังหวัด")).toBe(true);
  });

  it("the second provider answers when the first one cannot be reached", async () => {
    // Measured on 2026-10-26: the deployed Worker could not reach the
    // first provider at all and translated nothing — 7 of 8 headlines in
    // English, with no explanation. The chain must fall through to the
    // second key-free provider rather than give up.
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("translate.googleapis.com")) return new Response("blocked", { status: 403 });
      return new Response(JSON.stringify({
        responseStatus: 200,
        responseData: { translatedText: "น้ำท่วมต่อเนื่อง 16 จังหวัด 2 เขต กทม" },
      }), { status: 200 });
    });
    await expect(translateOne("Floods persist in 16 provinces")).resolves.toBe("น้ำท่วมต่อเนื่อง 16 จังหวัด 2 เขต กทม");
    vi.restoreAllMocks();
  });

  it("a failure names the provider and the reason", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("blocked", { status: 403 }));
    const result = await translateOneDetailed("Floods persist in 16 provinces");
    expect(result.text).toBeNull();
    expect(result.reason).toContain("google: HTTP 403");
    expect(result.reason).toContain("mymemory: HTTP 403");
    vi.restoreAllMocks();
  });

  it("the note says how many headlines are still English and why", () => {
    expect(translationNote(0, ["google: HTTP 403"])).toBeNull();
    const note = translationNote(3, ["google: HTTP 403 · mymemory: HTTP 403"]);
    expect(note).toContain("3");
    expect(note).toContain("google: HTTP 403");
    // With no reason at all, the line still says the translation failed.
    expect(translationNote(2, [])).toContain("2");
  });

  it("the first-party model answers when the public endpoint cannot be reached", async () => {
    // The Worker could not reach the public endpoint at all, and the desk
    // served English with no explanation. Cloudflare's own model is the
    // path the Worker can always reach.
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      if (String(input).includes("translate.googleapis.com")) return new Response("blocked", { status: 403 });
      return new Response("{}", { status: 500 });
    });
    const ai = {
      run: vi.fn(async () => ({ translated_text: "น้ำท่วมต่อเนื่อง 16 จังหวัด 2 เขต กทม" })),
    };
    await expect(translateOne("Floods persist in 16 provinces", 8_000, "en", ai)).resolves.toBe("น้ำท่วมต่อเนื่อง 16 จังหวัด 2 เขต กทม");
    expect(ai.run).toHaveBeenCalledWith("@cf/meta/m2m100-1.2b", expect.objectContaining({ target_lang: "thai" }));
    vi.restoreAllMocks();
  });

  it("the model's own answer key is read", async () => {
    // Measured in production: the model answers `{"translated_text": "…"}`,
    // not `{"result": "…"}`. A parser that expects the wrong key turns a
    // working model into a silent failure.
    vi.spyOn(globalThis, "fetch").mockImplementation(async () => new Response("blocked", { status: 403 }));
    const ai = { run: vi.fn(async () => ({ translated_text: "น้ำท่วมต่อเนื่อง 16 จังหวัด" })) };
    await expect(translateOne("Floods persist in 16 provinces", 8_000, "en", ai)).resolves.toBe("น้ำท่วมต่อเนื่อง 16 จังหวัด");
    vi.restoreAllMocks();
  });

  it("the model's own refusal is the reason", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async () => new Response("blocked", { status: 403 }));
    const ai = {
      run: vi.fn(async () => ({ success: false, errors: [{ code: 7001, message: "Unsupported target language" }] })),
    };
    const result = await translateOneDetailed("Floods persist in 16 provinces", 8_000, "en", ai);
    expect(result.text).toBeNull();
    expect(result.reason).toContain("workers-ai");
    expect(result.reason).toContain("Unsupported target language");
    vi.restoreAllMocks();
  });

  it("the translation has a deadline — the desk must not wait for it", async () => {
    // Measured on 2026-10-26: a cold isolate's desk build blew the page's
    // 25 s budget and the desk rendered its "could not read the desk"
    // state. The translation is the least urgent thing on the desk; it gets
    // a deadline, and what has not arrived is shown in the original.
    vi.spyOn(globalThis, "fetch").mockImplementation(() => new Promise(() => {}));
    const started = Date.now();
    const result = await translateHeadlines([{ text: "Floods persist", language: "en" }], undefined, 60);
    expect(result.pending).toBe(true);
    expect(result.translated.size).toBe(0);
    expect(Date.now() - started).toBeLessThan(2_000);
    vi.restoreAllMocks();
  });

  it("a translation that arrives inside the deadline is used", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      if (String(input).includes("translate.googleapis.com")) return new Response("blocked", { status: 403 });
      return new Response("{}", { status: 500 });
    });
    const ai = { run: vi.fn(async () => ({ translated_text: "น้ำท่วมต่อเนื่อง" })) };
    const result = await translateHeadlines([{ text: "Floods persist", language: "en" }], ai, 5_000);
    expect(result.pending).toBe(false);
    expect(result.translated.get("Floods persist")).toBe("น้ำท่วมต่อเนื่อง");
    vi.restoreAllMocks();
  });

  it("a reply with no Thai from the model is a failure, not a translation", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async () => new Response("blocked", { status: 403 }));
    const ai = { run: vi.fn(async () => ({ translated_text: "Floods persist in 16 provinces" })) };
    const result = await translateOneDetailed("Floods persist in 16 provinces", 8_000, "en", ai);
    expect(result.text).toBeNull();
    expect(result.reason).toContain("workers-ai");
    vi.restoreAllMocks();
  });
});

it("does not revive expired/future DWR alerts or grade an old threshold as current", () => {
  for (const observedAt of [minutesAgo(121),minutesAgo(-6),"invalid"]) {
    const p=officialPart([ews({status:3,waterLevel:5,observedAt})],NOW);
    expect(p.level).toBe("unknown"); expect(p.declared).not.toBe(true);
  }
  expect(officialPart([ews({status:0,waterLevel:5,observedAt:minutesAgo(121)})],NOW).level).toBe("unknown");
});
it("takes the highest current official tier regardless of input ordering",()=>{
  expect(officialPart([ews({status:1}),ews({status:3}),ews({status:2})],NOW).level).toBe("critical");
});
it("rain coverage includes absent totals and stale known stations",()=>{
  const p=rainPart([{id:"a",name:"a",amphoe:"a",rain24h:100,observedAt:minutesAgo(10)},{id:"b",name:"b",amphoe:"b",rain24h:null,observedAt:minutesAgo(10)},{id:"c",name:"c",amphoe:"c",rain24h:200,observedAt:minutesAgo(200)}],NOW);
  expect(p.level).toBe("alert"); expect(p.coverageIncomplete).toBe(true);
});
it("missing previous level cannot assert steady water",()=>{
 const p=riverPart([{id:"a",name:"a",diffFromBank:-.1,trend:"stable",levelPrev:null,observedAt:minutesAgo(10)}],NOW);
 expect(p.th).toContain("ไม่ยืนยันแนวโน้ม");expect(p.th).not.toContain("ทรงตัว");
});
it("does not move an old24h model window forward by repeatedly reading it",()=>{
 expect(forecastPart([{key:"a",nameTh:"a",rain24hMm:100,peakAt:null}],minutesAgo(31),NOW).level).toBe("unknown");
});

it("late translation work is attached to its originating Worker request",async()=>{
 const {withCacheLifetime}=await import("../lib/cache");resetTranslateProviders();
 let release!:(r:Response)=>void;
 const spy=vi.spyOn(globalThis,"fetch").mockImplementation(()=>new Promise<Response>(resolve=>{release=resolve;}));
 const lifetime:Promise<unknown>[]=[];
 try {
  const result=await withCacheLifetime(p=>{lifetime.push(p);},()=>translateHeadlines(["Unique late flood headline"],undefined,10));
  expect(result.pending).toBe(true);expect(lifetime).toHaveLength(1);
  release(Response.json([[["น้ำท่วม","Unique late flood headline"]]]));
  await Promise.all(lifetime);
 } finally {spy.mockRestore();resetTranslateProviders();}
});

it("a stalled source cannot consume the browser's whole brief budget",async()=>{
 const {withCacheLifetime}=await import("../lib/cache");
 let release!:(value:string)=>void;const work=new Promise<string>(resolve=>{release=resolve;});
 const lifetime:Promise<unknown>[]=[];const started=Date.now();
 await expect(withCacheLifetime(p=>{lifetime.push(p);},()=>withinDeskBudget(work,20))).rejects.toThrow("source deadline");
 expect(Date.now()-started).toBeLessThan(1000);expect(lifetime).toHaveLength(1);
 release("late cache fill");await Promise.all(lifetime);
});


it("English non-alert statements are limited to current reporting stations, including incomplete coverage",()=>{
 for(const waterLevel of [3,5]){const p=officialPart([ews({status:0,waterLevel}),ews({id:"silent",status:3,observedAt:minutesAgo(200)})],NOW);expect(p.coverageIncomplete).toBe(true);expect(p.en).toContain("current reporting stations");expect(p.en).toContain("1 of 2 stations with thresholds");expect(p.en).not.toContain("no DWR alert in force");}
});


it("rain coverage denominator retains returned older and missing-total records",()=>{
 const p=rainPart([{id:"recent",name:"Recent",amphoe:"a",rain24h:45,observedAt:minutesAgo(10)},{id:"old",name:"Old",amphoe:"a",rain24h:100,observedAt:minutesAgo(130)},{id:"no-total",name:"Unknown",amphoe:"a",rain24h:null,observedAt:minutesAgo(10)}],NOW);
 expect(p.th).toContain("1/3");expect(p.th).toContain("ภายใน 2 ชม.");
 expect(p.en).toContain("1/3");expect(p.en).toContain("within 2 h");
 expect(p.level).toBe("watch");expect(p.coverageIncomplete).toBe(true);
});

it("keeps declared DWR severity and the station evidence available in English", () => {
  const now = Date.parse("2026-12-18T02:15:00Z");
  const part = officialPart([
    { id: "test", name: "Canal", amphoe: "Test district", type: "water", status: 3, waterLevel: 2, alertMax: 1,
      observedAt: new Date(now).toISOString(), stale: false },
  ], now);
  expect(part).toMatchObject({ level: "critical", declared: true });
  expect(part.en).toContain("critical");
  expect(part.evidenceEn).toEqual(["Canal (Test district) — critical"]);
});
