/**
 * /research — the preprint about this system, readable in place and downloadable.
 *
 * The reader's task is one of three: read the paper, take the PDF away, or cite
 * it. The PDF viewer is the dominant element (it is the paper); the left column
 * carries only what someone needs before deciding to read — what it found and
 * how to cite it. Phones get no embedded viewer: mobile browsers render a PDF
 * in a frame as a single page or a blank box, so they get "Open" instead.
 */
import { useEffect, useState } from "react";
import "../styles/research.css";

export const PAPER = {
  pdf: "/research/nst-last-mile-preprint-v1.pdf",
  title: "The Last Mile Is Institutional: Why Thailand’s Smart Cities Stall Between Monitoring and Action, and What One City Built to Cross It",
  subtitle: "Evidence from a flood and haze control tower in Nakhon Si Thammarat",
  status: "Preprint · not peer reviewed · version 1 · 4 November 2026",
  authors: [
    { name: "Poon Thiengburanathum", th: "ปุ่น เที่ยงบูรณธรรม", affil: "Faculty of Engineering, Chiang Mai University · Research and Innovation Acceleration Agency for Competitiveness and Area Development (RCAD)" },
    { name: "Non Arkaraprasertkul", th: "นน อัครประเสริฐกุล", affil: "Digital Economy Promotion Agency (depa) · corresponding author" },
  ],
  pages: 9,
} as const;

/** Each finding is a number the paper measured, with the sentence that gives it meaning. */
export const FINDINGS = [
  { value: "7", unit: "operators", text: "measure the province’s rain, with no shared interface between them." },
  { value: "0", unit: "of 32", text: "hazard datasets in the open catalog carries the sub-daily readings a city needs in a storm; 130 of 139 provincial records are stamped on the 24th of a month." },
  { value: "41%", unit: "of river gauges", text: "had reported within two hours on 4 November 2026; 2,230 of 10,412 national stations (21.4%) were stale." },
  { value: "≥ 2 h 25 min", unit: "", text: "between a public reading above an agency’s own alert level and the agency’s alert, on 26 October 2026." },
] as const;

export const CITATION_APA =
  "Thiengburanathum, P., & Arkaraprasertkul, N. (2026). The last mile is institutional: Why Thailand’s smart cities stall between monitoring and action, and what one city built to cross it [Preprint]. Nakhon Si Thammarat Control Tower Research Series, No. 1. https://nst.nonarkara.org/research";

export const CITATION_BIBTEX = `@misc{thiengburanathum2026lastmile,
  title  = {The Last Mile Is Institutional: Why Thailand's Smart Cities Stall Between Monitoring and Action, and What One City Built to Cross It},
  author = {Thiengburanathum, Poon and Arkaraprasertkul, Non},
  year   = {2026},
  month  = nov,
  note   = {Preprint, not peer reviewed. Nakhon Si Thammarat Control Tower Research Series, No. 1},
  url    = {https://nst.nonarkara.org/research}
}`;

export default function ResearchPage() {
  const [copied, setCopied] = useState<"" | "apa" | "bibtex" | "error">("");

  useEffect(() => {
    document.title = "Research · The last mile is institutional | NST";
  }, []);

  const copy = async (kind: "apa" | "bibtex") => {
    try {
      await navigator.clipboard.writeText(kind === "apa" ? CITATION_APA : CITATION_BIBTEX);
      setCopied(kind);
    } catch {
      setCopied("error");
    }
  };

  return (
    <main className="research" lang="en">
      <header className="research-head">
        <a href="/" className="research-head__back" aria-label="Back to the city map">← City map</a>
        <span className="research-head__place">Research · <span lang="th">งานวิจัย</span></span>
      </header>

      <div className="research-body">
        <article className="research-paper" aria-labelledby="paper-title">
          <p className="research-status">{PAPER.status}</p>
          <h1 id="paper-title" className="research-title">{PAPER.title}</h1>
          <p className="research-subtitle">{PAPER.subtitle}</p>
          <ul className="research-authors">
            {PAPER.authors.map((a) => (
              <li key={a.name}>
                <b>{a.name}</b> <span lang="th">({a.th})</span>
                <span className="research-affil">{a.affil}</span>
              </li>
            ))}
          </ul>

          <div className="research-actions">
            <a className="btn btn--primary" href={PAPER.pdf} download>Download PDF · {PAPER.pages} pages</a>
            <a className="btn" href={PAPER.pdf} target="_blank" rel="noopener">Open in a new tab ↗</a>
          </div>

          <section aria-labelledby="findings-title">
            <h2 id="findings-title" className="research-h2">What it measured</h2>
            <dl className="research-findings">
              {FINDINGS.map((f) => (
                <div key={f.text}>
                  <dt><span className="num">{f.value}</span>{f.unit && <span className="research-findings__unit"> {f.unit}</span>}</dt>
                  <dd>{f.text}</dd>
                </div>
              ))}
            </dl>
          </section>

          <section aria-labelledby="question-title">
            <h2 id="question-title" className="research-h2">The question</h2>
            <p className="research-prose">
              Is the failure of smart city promotion and digital government in Thailand a failure of inter-agency coordination,
              of technological procurement, of data-driven responsiveness and of the end-to-end chain from monitoring to push —
              rain to drainage, haze to shelter — and can a working system that bypasses those failures be built and used now?
            </p>
          </section>

          <section aria-labelledby="cite-title">
            <h2 id="cite-title" className="research-h2">How to cite</h2>
            <p className="research-prose research-cite">{CITATION_APA}</p>
            <div className="research-actions">
              <button type="button" className="btn" onClick={() => void copy("apa")}>Copy citation</button>
              <button type="button" className="btn" onClick={() => void copy("bibtex")}>Copy BibTeX</button>
              <span className="research-copied" role="status">
                {copied === "apa" ? "Citation copied." : copied === "bibtex" ? "BibTeX copied." : copied === "error" ? "Could not copy — select the text instead." : ""}
              </span>
            </div>
          </section>
        </article>

        <section className="research-viewer" aria-label="Paper (PDF)">
          <iframe title="The last mile is institutional — preprint PDF" src={`${PAPER.pdf}#navpanes=0&view=FitH`} />
        </section>
      </div>
    </main>
  );
}
