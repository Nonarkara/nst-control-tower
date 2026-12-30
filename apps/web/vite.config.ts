import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import path from "node:path";

import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

// Public files bypass Vite's asset hashing. Version the large map inputs
// individually without copying or embedding the geometry in the JS bundle.
function geometryVersions() {
  return Object.fromEntries([
    "buildings.geojson", "buildings-infill.geojson", "waterways.geojson",
    "roads.geojson", "hii/road-levels.geojson", "terrain-grid.json",
  ].map(file => {
    const url = "/geo/nst/" + file;
    const bytes = readFileSync(path.join(__dirname, "public", url));
    return [url, createHash("sha256").update(bytes).digest("hex")];
  }));
}

export default defineConfig(({ command }) => ({
  define: { __NST_GEOMETRY__: JSON.stringify(command === "build" ? geometryVersions() : {}) },
  plugins: [react()],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
      "@nst/shared": path.resolve(__dirname, "../../packages/shared/src/index.ts"),
    },
  },
  server: {
    port: 5173,
    proxy: {
      "/api": {
        // NST_API_PORT lets a second local API (e.g. a verification build) sit
        // beside the long-running dev API on 8794 without touching it.
        target: `http://127.0.0.1:${process.env.NST_API_PORT ?? 8794}`,
        changeOrigin: true,
      },
    },
  },
  build: {
    target: "es2022",
    sourcemap: true,
    // deck.gl + maplibre are inherently large (~1 MB each gzipped to ~300 KB);
    // they're now split into stable vendor chunks so the warning is expected.
    chunkSizeWarningLimit: 1500,
    // NOTE: no manual chunk splitting. Splitting React into its own vendor chunk
    // caused a cross-chunk init race (vendor code reading React.createContext /
    // useLayoutEffect before React initialised) → blank production screen.
    // Rollup's default chunking orders module init correctly; keep it simple.
  },
}));
