import type { MapViewState } from "../map/presets";
import { BasemapSelect, type Basemap } from "./BasemapSelect";

interface MapOverlayControlsProps {
  mapViewState: MapViewState;
  basemap: Basemap;
  onBasemap: (base: Exclude<Basemap, "other">) => void;
  thai: boolean;
  onRestoreLens: () => void;
  onTogglePanel?: () => void;
  panelOpen?: boolean;
}

// Visible text is the accessible name (WCAG 2.5.3); the longer explanation is a tooltip.
export function MapOverlayControls({
  mapViewState,
  basemap,
  onBasemap,
  thai,
  onRestoreLens,
  onTogglePanel,
  panelOpen,
}: MapOverlayControlsProps) {
  const isCustom = mapViewState.kind === "custom";
  const label = isCustom ? (mapViewState as { kind: "custom"; label: string }).label : null;

  return (
    <div className="map-overlay-controls">
      {isCustom && label && (
        <span className="map-view-status" role="status" aria-live="polite">
          <span className="map-view-status-dot" aria-hidden="true" />
          {label}
        </span>
      )}
      <div className="map-overlay-actions">
        <BasemapSelect value={basemap} onChange={onBasemap} thai={thai} />
        {isCustom && <button type="button" onClick={onRestoreLens} title="Restore default layers for the current lens">
          RESTORE LENS
        </button>}
      </div>
      {onTogglePanel && <button className="map-panel-toggle btn" type="button" aria-expanded={panelOpen} aria-controls="map-tools-panel" onClick={onTogglePanel}>Layers &amp; news</button>}
    </div>
  );
}
