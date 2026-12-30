import type { LayerId, LensId } from "../map/presets";
import { sectionVisible, type RailSectionKey } from "../lib/railSections";

// A mobile map has neither rail on screen. An explicitly enabled layer still
// needs its data, including when no lens would normally show its related panel.
export function resourceDemand(lens: LensId, layers: ReadonlySet<LayerId>, brief: boolean, tools: boolean) {
  const left = (key: RailSectionKey) => brief && sectionVisible(key, lens);
  const right = (key: RailSectionKey) => tools && sectionVisible(key, lens);
  const earth = left("earth-alpha");
  const digest = left("situation-digest");
  const executive = left("executive-brief");
  return {
    left, right, earth, executive,
    reservoirs: executive || left("water-panel"),
    solar: earth || digest || layers.has("gistda-solar"),
    pois: earth || layers.has("gistda-pois"),
    landUse: earth || layers.has("gistda-landuse"),
    nasa: earth || digest,
    levelPosts: left("level-watch") || layers.has("level-posts"),
    air: executive || left("municipal-brief") || layers.has("air-heatmap"),
    airStations: left("sensor-situation") || layers.has("air4thai-stations") || layers.has("air-heatmap"),
  };
}
