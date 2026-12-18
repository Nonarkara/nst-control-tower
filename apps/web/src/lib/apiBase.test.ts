import { describe, expect, it } from "vitest";
import { resolveApiBase } from "./apiBase";

describe("resolveApiBase", () => {
  const nstWorker = "https://nst-control-tower-api.drnon.workers.dev";

  it.each([undefined, nstWorker, "https://other-api.nonarkara.org", "https://fork.example.com"])(
    "uses the Vite proxy in development with configuration %s",
    base => expect(resolveApiBase(base, true)).toBe(""),
  );

  it.each([
    undefined, "https://other-api.nonarkara.org", "http://other.drnon.workers.dev",
    "https://other.nonarkara.org:8443", "https://other.drnon.workers.dev.", "//other.drnon.workers.dev",
  ])(
    "uses the NST Worker in production with configuration %s",
    base => expect(resolveApiBase(base, false)).toBe(nstWorker),
  );

  it("preserves production fork hosts and trims the override", () => {
    expect(resolveApiBase("  https://fork.example.com//// ", false)).toBe("https://fork.example.com");
  });
});
