import { useEffect, useMemo, useState } from "react";
import {
  SOURCE_CATALOG, floodSourceStatus,
  type SourceCategory,
  type SourceStatus,
} from "@nst/shared";
import {
  CATEGORY_LABEL, adapterNameFor,
} from "../lib/sourceCatalog";
import { FloodSourceDetails, type FloodSources } from "./FloodSourceDetails";
import { Dialog } from "./Dialog";

import { API_BASE } from "../lib/apiBase";

interface HealthPayload {
  system: { status: string; healthy: number; degraded: number; down: number; total: number };
  adapters: import("@nst/shared").AdapterHealth[];
}

interface Props { open: boolean; onClose: () => void; floodSources?: FloodSources; now?: number }

const FILTERS = ["all", "live", "ready", "planned", "research", "stub"] as const;
const CATEGORIES = Object.keys(CATEGORY_LABEL) as SourceCategory[];

/** Browse the source catalogue and inspect runtime health beside the selected source. */
export function SourceCatalog({ open, onClose, floodSources, now }: Props) {
  const [filter, setFilter] = useState<"all" | SourceStatus>("all");
  const [category, setCategory] = useState<SourceCategory | "all">("all");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [health, setHealth] = useState<HealthPayload | null>(null);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const load = async () => {
      try {
        const res = await fetch(`${API_BASE}/api/health/detailed`);
        if (!res.ok) throw new Error("Adapter health unavailable");
        const json = (await res.json()) as HealthPayload;
        if (!Array.isArray(json?.adapters) || !json.system) throw new Error("Invalid adapter health");
        if (!cancelled) setHealth(json);
      } catch {
        if (!cancelled) setHealth(null);
      }
    };
    load();
    const id = window.setInterval(load, 60_000);
    return () => { cancelled = true; window.clearInterval(id); };
  }, [open]);

  const healthByAdapter = useMemo(() => {
    const map = new Map<string, import("@nst/shared").AdapterHealth>();
    for (const a of health?.adapters ?? []) map.set(a.name, a);
    return map;
  }, [health]);

  const counts = useMemo(() => {
    const c = { live: 0, ready: 0, planned: 0, research: 0, stub: 0 } as Record<SourceStatus, number>;
    for (const s of SOURCE_CATALOG) c[s.status]++;
    return c;
  }, []);

  const byCategory = useMemo(() => {
    const m = new Map<SourceCategory, { total: number; live: number }>();
    for (const s of SOURCE_CATALOG) {
      const e = m.get(s.category) ?? { total: 0, live: 0 };
      e.total++;
      if (s.status === "live") e.live++;
      m.set(s.category, e);
    }
    return m;
  }, []);


  const list = useMemo(() => {
    const urgency = (apiPath?: string) => {
      const adapter = adapterNameFor(apiPath);
      const state = adapter ? healthByAdapter.get(adapter)?.status : undefined;
      return state === "down" ? 0 : state === "degraded" ? 1 : 2;
    };
    return SOURCE_CATALOG.filter(source =>
      (filter === "all" || source.status === filter) &&
      (category === "all" || source.category === category),
    ).sort((a, b) => urgency(a.apiPath) - urgency(b.apiPath));
  }, [filter, category, healthByAdapter]);

  const selected = list.find(source => source.id === selectedId) ?? null;
  const selectedAdapter = selected ? adapterNameFor(selected.apiPath) : null;
  const selectedHealth = selectedAdapter ? healthByAdapter.get(selectedAdapter) : null;

  const sysStatus = health?.system;
  const checkedAt = now ?? Date.now();
  const retainedNotes = Object.entries(floodSources ?? {}).filter(([, coverage]) =>
    coverage.note && floodSourceStatus(coverage, checkedAt).state !== "unavailable"
  );

  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="lg"
      className="sources-dialog"
      title={`SOURCES · ${SOURCE_CATALOG.length}`}
    >
      {floodSources && <FloodSourceDetails sources={floodSources} now={checkedAt} details="unavailable" />}
      {retainedNotes.length > 0 && <details className="sources-context"><summary>Flood feed notes</summary>
        <ul>{retainedNotes.map(([key, coverage]) => <li key={key}><strong>{key}</strong> · {coverage.note}</li>)}</ul>
      </details>}
      {sysStatus && (
        <div className="dialog-summary" role="status" aria-live="polite">
          <span className="dialog-summary__muted">RUNTIME ·</span>
          <span className="dialog-summary__good">{sysStatus.healthy} healthy</span>
          {sysStatus.degraded > 0 && <span className="dialog-summary__warn">{sysStatus.degraded} degraded</span>}
          {sysStatus.down > 0 && <span className="dialog-summary__bad">{sysStatus.down} down</span>}
          <span className="dialog-summary__muted">· of {sysStatus.total} tracked</span>
        </div>
      )}

      <div className="chip-row" role="group" aria-label="Filter by status">
        {FILTERS.map((f) => (
          <button
            key={f}
            type="button"
            onClick={() => setFilter(f)}
            aria-pressed={filter === f}
            className="chip"
          >
            {f.toUpperCase()}
          </button>
        ))}
      </div>

      <div className="sources-controls">
        <label>Domain <select className="field__input" value={category}
          onChange={e => setCategory(e.target.value as SourceCategory | "all")}>
          <option value="all">All domains</option>
          {CATEGORIES.filter(key => byCategory.has(key)).map(key => <option key={key} value={key}>{CATEGORY_LABEL[key]}</option>)}
        </select></label>
        <details className="sources-context">
          <summary>Catalogue counts</summary>
          <div className="dialog-summary">
            <span><span className="dot live" /> LIVE {counts.live}</span>
            <span><span className="dot cache" /> READY {counts.ready}</span>
            <span><span className="dot scenario" /> PLANNED {counts.planned}</span>
            <span><span className="dot unavailable" /> RESEARCH {counts.research}</span>
            {counts.stub > 0 && <span><span className="dot unavailable" /> STUB {counts.stub}</span>}
          </div>
          <nav className="sources-domains" aria-label="Data domains">
            <h3 className="eyebrow">Data domains</h3><p className="caption">Bar length = share of all {SOURCE_CATALOG.length} sources</p>
            <button
              type="button"
              className={`sources-domain ${category === "all" ? "is-on" : ""}`}
              aria-pressed={category === "all"}
              onClick={() => setCategory("all")}
            >
              <span className="sources-domain__label">All</span>
              <span className="num">{SOURCE_CATALOG.length}</span>
              <span className="sources-domain__bar" aria-hidden="true">
                <span style={{ width: "100%" }} />
              </span>
            </button>
            {CATEGORIES.filter((c) => byCategory.has(c)).map((c) => {
              const e = byCategory.get(c)!;
              return (
                <button
                  key={c}
                  type="button"
                  className={`sources-domain ${category === c ? "is-on" : ""}`}
                  aria-pressed={category === c}
                  onClick={() => setCategory(category === c ? "all" : c)}
                >
                  <span className="sources-domain__label">{CATEGORY_LABEL[c]} · {c}</span>
                  <span className="num">{e.total}</span>
                  <span className="sources-domain__bar" aria-hidden="true">
                    <span style={{ width: `${Math.round((e.total / SOURCE_CATALOG.length) * 100)}%` }} />
                  </span>
                  <span className="caption num">{e.live} live</span>
                </button>
              );
            })}
          </nav>
        </details>
      </div>

      <section className="sources-list" aria-label="Datasets">
        <h3 className="eyebrow">{list.length} datasets</h3>
        {list.length === 0 && <p className="note">No pipelines match.</p>}
        <ul className="row-list">
          {list.map((s) => {
            const runtime = healthByAdapter.get(adapterNameFor(s.apiPath) ?? "")?.status;
            const runtimeLabel = runtime ? `Runtime ${runtime}` : "Runtime untracked";
            return (
              <li key={s.id} role="listitem">
                <button
                  type="button"
                  className={`row-btn row-btn--glyph ${selected?.id === s.id ? "is-on" : ""}`}
                  aria-expanded={selected?.id === s.id}
                  onClick={() => setSelectedId(selected?.id === s.id ? null : s.id)}
                >
                  <span className="status-glyph" data-runtime={runtime ?? "unknown"} aria-hidden="true" />
                  <span className="row-btn__name">{s.label}</span>
                  <span className="row-btn__meta">
                    <strong data-runtime={runtime}>{runtimeLabel}</strong> · Catalogue {s.status.toUpperCase()} · {CATEGORY_LABEL[s.category]}
                    {s.apiPath ? " · API" : ""}
                    {s.keyEnv ? " · KEY" : ""}
                  </span>
                </button>
                {selected?.id === s.id && <div className="sources-detail">
                  <p className="caption">{selected.vendor}</p>
                  <p>{selected.describe}</p>
                  <table className="data-table">
                    <tbody>
                      <tr><th scope="row">Status</th><td>{selected.status.toUpperCase()}</td></tr>
                      <tr><th scope="row">Domain</th><td>{selected.category}</td></tr>
                      {selected.apiPath && <tr><th scope="row">API</th><td className="num">{selected.apiPath}</td></tr>}
                      {selected.endpoint && (
                        <tr><th scope="row">Upstream</th><td className="num">{selected.endpoint.replace(/^https?:\/\//, "").slice(0, 64)}</td></tr>
                      )}
                      {selected.pollSeconds && <tr><th scope="row">Poll</th><td className="num">{selected.pollSeconds}s</td></tr>}
                      {selected.keyEnv && <tr><th scope="row">Key</th><td className="num">{selected.keyEnv}</td></tr>}
                    </tbody>
                  </table>
                  {selectedHealth ? (
                    <p className="caption">
                      Runtime: {selectedHealth.status}
                      {selectedHealth.consecutiveFailures > 0 &&
                        ` · ${selectedHealth.consecutiveFailures} consec. failures`}
                      {selectedHealth.lastErrorMessage &&
                        ` · ${selectedHealth.lastErrorMessage.slice(0, 120)}`}
                    </p>
                  ) : (
                    <p className="caption">Runtime: not tracked by /health/detailed yet.</p>
                  )}
                  {selected.docs && (
                    <p><a className="link" href={selected.docs} target="_blank" rel="noreferrer">Upstream docs ↗</a></p>
                  )}
                </div>}
              </li>
            );
          })}
        </ul>
      </section>
    </Dialog>
  );
}
