import { describe, test, expect } from "vitest";
import { readFileSync, existsSync } from "node:fs";
import { renderToString } from "react-dom/server";
import ResearchPage, { PAPER, FINDINGS, CITATION_APA, CITATION_BIBTEX } from "./ResearchPage";

const paperHtml = readFileSync(new URL("../../../../paper/paper.html", import.meta.url), "utf8");

describe("/research", () => {
  test("Poon is first author, Non second — on the page, in the citation and in the paper", () => {
    expect(PAPER.authors.map((a) => a.name)).toEqual(["Poon Thiengburanathum", "Non Arkaraprasertkul"]);
    expect(CITATION_APA.startsWith("Thiengburanathum, P., & Arkaraprasertkul, N.")).toBe(true);
    expect(CITATION_BIBTEX).toContain("author = {Thiengburanathum, Poon and Arkaraprasertkul, Non}");
    expect(paperHtml.indexOf("Poon Thiengburanathum")).toBeLessThan(paperHtml.indexOf("Non Arkaraprasertkul"));
  });

  test("the downloadable PDF ships with the site", () => {
    expect(existsSync(new URL(`../../public${PAPER.pdf}`, import.meta.url))).toBe(true);
  });

  test("every headline number on the page is a number the paper states", () => {
    for (const f of FINDINGS) expect(paperHtml).toContain(f.value.replace("≈ ", ""));
    for (const n of ["of the 32", "130", "139", "21.4%", "10,412", "41%"]) expect(paperHtml).toContain(n);
  });

  test("renders the title, both authors, a download link and the embedded viewer", () => {
    const html = renderToString(<ResearchPage />);
    expect(html).toContain("The Last Mile Is Institutional");
    expect(html).toContain("Poon Thiengburanathum");
    expect(html).toContain(`href="${PAPER.pdf}"`);
    expect(html).toContain("download");
    expect(html).toContain("<iframe");
  });
});
