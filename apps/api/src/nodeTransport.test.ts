import { once } from "node:events";
import type { AddressInfo, Server } from "node:net";
import { serve } from "@hono/node-server";
import { expect, it } from "vitest";
import app from "./index.js";

it("serves health and preserves camera-ingest authorization through the Node adapter", async () => {
  const server = serve({
    hostname: "127.0.0.1", port: 0,
    fetch: request => app.fetch(request, {
      ENVIRONMENT: "test", GIT_SHA: "node-transport-test", CV_WRITE_TOKEN: "fixture-only-token",
    }),
  }) as Server;
  try {
    await once(server, "listening");
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const health = await fetch(`${base}/api/health`);
    expect(health.status).toBe(200);
    expect(await health.json()).toMatchObject({ ok: true, version: "node-transport-test" });
    const denied = await fetch(`${base}/api/cctv/cv-events`, { method: "POST", body: "{}" });
    expect(denied.status).toBe(401);
    await denied.text();
    const invalid = await fetch(`${base}/api/cctv/cv-events`, {
      method: "POST", headers: { Authorization: "Bearer fixture-only-token", "Content-Type": "application/json" }, body: "not-json",
    });
    expect(invalid.status).toBe(400);
    expect(await invalid.json()).toMatchObject({ error: "Invalid JSON" });
  } finally {
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
});
