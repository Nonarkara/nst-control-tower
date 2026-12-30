import { useLocale } from "../hooks/useLocale";
import { useEffect, useRef, type KeyboardEvent as ReactKeyboardEvent } from "react";

export type MobilePanel = "map" | "brief" | "layers";

interface Props {
  panel: MobilePanel;
  onChange: (p: MobilePanel) => void;
}

const TABS: { id: MobilePanel; label: string; th: string; controls: string }[] = [
  { id: "brief",  label: "BRIEF", th: "สรุป", controls: "rail-left" },
  { id: "map",    label: "MAP", th: "แผนที่", controls: "city-map" },
  { id: "layers", label: "LAYERS", th: "ชั้นข้อมูล", controls: "map-tools-panel" },
];

/**
 * MobileNav — fixed bottom tab bar on phones (ARIA tabs pattern: one tab
 * stop, Left/Right/Home/End move and activate).
 *  BRIEF opens the left rail as a full-height sheet.
 *  MAP   collapses both panels so the map is full-bleed.
 *  LAYERS opens the right rail (news + layer palette).
 */
export function MobileNav({ panel, onChange }: Props) {
  const { locale } = useLocale();
  const th = locale === "th";
  const refs = useRef<Array<HTMLButtonElement | null>>([]);

  // The visual viewport shrinks for a software keyboard even when dvh does not.
  const nav = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const shell = nav.current?.closest<HTMLElement>(".shell");
    const viewport = window.visualViewport;
    if (!shell || !viewport) return;
    const resize = () => {
      if (viewport.scale !== 1) return;
      shell.style.setProperty("--visible-height", viewport.height + "px");
      const focused = document.activeElement;
      if (focused instanceof HTMLElement && focused.matches("input, textarea, select")) {
        focused.scrollIntoView({ block: "nearest" });
      }
    };
    resize();
    viewport.addEventListener("resize", resize);
    return () => {
      viewport.removeEventListener("resize", resize);
      shell.style.removeProperty("--visible-height");
    };
  }, []);

  useEffect(() => {
    if (panel === "map") return;
    const closeSheet = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented || !(event.target instanceof Element)) return;
      if (!event.target.closest("#rail-left, #map-tools-panel, .mobile-nav") ||
          event.target.closest('[role="dialog"], [aria-expanded="true"][role="combobox"]')) return;
      event.preventDefault();
      event.stopPropagation();
      onChange("map");
      refs.current[1]?.focus();
    };
    document.addEventListener("keydown", closeSheet);
    return () => document.removeEventListener("keydown", closeSheet);
  }, [panel, onChange]);

  const onKeyDown = (e: ReactKeyboardEvent<HTMLButtonElement>, index: number) => {
    if (e.key === "ArrowUp" || e.key === "ArrowDown") {
      e.preventDefault();
      document.getElementById(TABS[index].controls)?.focus({ preventScroll: true });
      return;
    }
    const last = TABS.length - 1;
    const next =
      e.key === "ArrowRight" ? (index === last ? 0 : index + 1)
      : e.key === "ArrowLeft" ? (index === 0 ? last : index - 1)
      : e.key === "Home" ? 0
      : e.key === "End" ? last
      : null;
    if (next == null) return;
    e.preventDefault();
    onChange(TABS[next].id);
    refs.current[next]?.focus();
  };

  return (
    <div ref={nav} className="mobile-nav" role="tablist" lang={th ? "th" : "en"} aria-label={th ? "แผงข้อมูล" : "Dashboard panels"}>
        {TABS.map((t, i) => {
          const selected = panel === t.id;
          return (
            <button
              key={t.id}
              ref={(el) => { refs.current[i] = el; }}
              type="button"
              role="tab"
              aria-selected={selected}
              aria-controls={t.controls}
              tabIndex={selected ? 0 : -1}
              className={`mobile-nav-btn ${selected ? "active" : ""}`}
              onClick={() => onChange(t.id)}
              onKeyDown={(e) => onKeyDown(e, i)}
            >
              <span className="mobile-nav-label">{th ? t.th : t.label}</span>
            </button>
          );
        })}
    </div>
  );
}
