import { describe, expect, it } from "vitest";
import { bankDistance, gaugeTrend } from "./gaugeReading";

describe("bankDistance", () => {
  it.each([
    [-0.07, { value: "7 cm", relation: "below bank" }],
    [0, { value: "At bank", relation: "" }],
    [0.10, { value: "10 cm", relation: "above bank" }],
    [0.002, { value: "<1 cm", relation: "above bank" }],
    [null, null],
    [NaN, null],
  ])("keeps the measured sign and unknowns (%s)", (value, expected) => {
    expect(bankDistance(value, "en")).toEqual(expected);
  });
});

describe("gaugeTrend", () => {
  it("distinguishes a measured steady level and unavailable trend evidence", () => {
    expect(gaugeTrend({ trend: "stable", levelPrev: 0.66 }, "en")).toBe("Steady");
    expect(gaugeTrend({ trend: "stable", levelPrev: null }, "en")).toBe("Trend unconfirmed");
    expect(gaugeTrend({ trend: "rising", levelPrev: null }, "en")).toBe("Rising");
  });
});
