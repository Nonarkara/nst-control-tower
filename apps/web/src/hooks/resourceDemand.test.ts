import { geometryRequest } from "./geometryRequest";
import { expect, it } from "vitest";
import { resourceDemand } from "./resourceDemand";

it("defers hidden phone rails while keeping explicitly enabled overlays", () => {
  const map = resourceDemand("operations", new Set(["air-heatmap", "level-posts", "gistda-pois"]), false, false);
  expect(map).toMatchObject({ air: true, airStations: true, levelPosts: true, pois: true, solar: false, nasa: false });
  expect(map.right("right-news")).toBe(false);
  expect(map.left("damage-hotspots")).toBe(false);
});

it("loads each panel's dependencies when its own rail becomes visible", () => {
  const demand = (lens: Parameters<typeof resourceDemand>[0]) => resourceDemand(lens, new Set(), true, true);
  expect(demand("operations")).toMatchObject({ executive: false, air: true, levelPosts: false });
  expect(demand("operations").right("right-trends")).toBe(false);
  expect(demand("executive")).toMatchObject({ executive: true, reservoirs: true, air: true });
  expect(demand("executive").right("right-trends")).toBe(true);
  expect(demand("environment")).toMatchObject({ solar: true, nasa: true, landUse: true, pois: true });
  expect(demand("intelligence")).toMatchObject({ solar: true, nasa: true, landUse: false });
  expect(demand("mobility").left("flights-panel")).toBe(true);
  expect(demand("flood").left("flood-analysis")).toBe(true);
});


it("keys geometry by content and bypasses a corrupt cached response on retry", () => {
  const path = "/geo/nst/buildings.geojson";
  const versions = { [path]: "a012" };
  expect(geometryRequest(path, false, {})).toEqual({ url: path, cache: "default" });
  expect(geometryRequest(path, false, versions)).toEqual({ url: path + "?v=a012", cache: "force-cache" });
  expect(geometryRequest(path, true, versions).cache).toBe("reload");
  expect(geometryRequest(path, false, { [path]: "b123" }).url).toBe(path + "?v=b123");
});
