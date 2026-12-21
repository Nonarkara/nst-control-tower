import { describe, expect, it } from "vitest";
import { bankReadingText } from "./bankReading.js";

describe("riverbank reading labels", () => {
  it.each([
    [-0.14, "ต่ำกว่าตลิ่ง 14 ซม.", "14 cm below bank"],
    [0.14, "เหนือตลิ่ง 14 ซม.", "14 cm above bank"],
    [0, "ถึงตลิ่ง", "At bank"],
    [0.001, "เหนือตลิ่ง น้อยกว่า 1 ซม.", "<1 cm above bank"],
    [null, "ไม่ทราบระยะถึงตลิ่ง", "Distance to bank unavailable"],
    [NaN, "ไม่ทราบระยะถึงตลิ่ง", "Distance to bank unavailable"],
  ])("preserves the bank relationship for %s", (value, thai, english) => {
    expect(bankReadingText(value, "th")).toBe(thai);
    expect(bankReadingText(value, "en")).toBe(english);
  });
});
