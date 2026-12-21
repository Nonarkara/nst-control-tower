type ReadingLanguage = "th" | "en";

export function bankDistance(diffFromBank: number | null, lang: ReadingLanguage) {
  if (diffFromBank == null || !Number.isFinite(diffFromBank)) return null;
  const thai = lang === "th";
  if (diffFromBank === 0) return { value: thai ? "ถึงตลิ่ง" : "At bank", relation: "" };
  const cm = Math.round(Math.abs(diffFromBank) * 100);
  return {
    value: cm === 0 ? (thai ? "น้อยกว่า 1 ซม." : "<1 cm") : thai ? `${cm} ซม.` : `${cm} cm`,
    relation: diffFromBank > 0 ? (thai ? "เหนือตลิ่ง" : "above bank") : (thai ? "ต่ำกว่าตลิ่ง" : "below bank"),
  };
}

export function bankReadingText(diffFromBank: number | null, lang: ReadingLanguage): string {
  const distance = bankDistance(diffFromBank, lang);
  if (!distance) return lang === "th" ? "ไม่ทราบระยะถึงตลิ่ง" : "Distance to bank unavailable";
  if (!distance.relation) return distance.value;
  return lang === "th" ? `${distance.relation} ${distance.value}` : `${distance.value} ${distance.relation}`;
}
