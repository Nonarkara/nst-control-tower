import { serve } from "@hono/node-server";
import app from "./index.js";
import { enableLocalFloodSnapshots } from "./lib/floodSnapshotCache.js";

enableLocalFloodSnapshots();

serve({
  hostname: "127.0.0.1",
  port: Number(process.env.NST_API_PORT ?? 8794),
  fetch: request => app.fetch(request, {
    ENVIRONMENT: "node-dev",
    GIT_SHA: process.env.NST_DEV_REVISION,
    NST_DEV_SESSION: process.env.NST_DEV_SESSION,
  }),
}, info => console.log(`NST API (Node dev) listening at http://${info.address}:${info.port}`));
