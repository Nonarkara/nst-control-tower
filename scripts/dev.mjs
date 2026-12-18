import { execFileSync, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { readFile } from "node:fs/promises";
import { createServer } from "node:net";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const host = "127.0.0.1";

function port(name, fallback) {
  const value = process.env[name] ?? String(fallback);
  if (!/^\d+$/.test(value) || Number(value) < 1 || Number(value) > 65535) {
    throw new Error(`${name} must be a TCP port from 1 to 65535.`);
  }
  return Number(value);
}

async function executable(cwd, packageName, binName) {
  const directory = join(cwd, "node_modules", packageName);
  try {
    const { bin } = JSON.parse(await readFile(join(directory, "package.json"), "utf8"));
    return join(directory, typeof bin === "string" ? bin : bin[binName]);
  } catch {
    throw new Error(`Missing ${packageName} in ${cwd}. Run pnpm install --frozen-lockfile from ${root}.`);
  }
}

function checkPort(number) {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once("error", err => reject(new Error(`Cannot bind ${host}:${number} (${err.code}). Set NST_WEB_PORT or NST_API_PORT to an available port.`)));
    server.listen(number, host, () => server.close(resolve));
  });
}

async function verifyApi(port, expected) {
  const url = 'http://' + host + ':' + port + '/api/health';
  const deadline = Date.now() + 30_000;
  while (!stopping && Date.now() < deadline) {
    const response = await fetch(url, { signal: AbortSignal.timeout(750), cache: "no-store" }).catch(() => null);
    if (response?.ok) {
      const health = await response.json().catch(() => null);
      if (health?.ok === true && Object.entries(expected).every(([key, value]) => health[key] === value)) return;
      throw new Error('Unexpected API identity at ' + url + '. Check the web proxy and the API port.');
    }
    await delay(200);
  }
  if (!stopping) throw new Error('Could not verify the local NST API at ' + url);
}

const children = [];
let stopping = false;
function stop(signal = "SIGTERM") {
  if (stopping) return;
  stopping = true;
  for (const child of children) {
    if (!child.pid || child.exitCode !== null || child.signalCode !== null) continue;
    try {
      if (process.platform === "win32") child.kill(signal);
      else process.kill(-child.pid, signal);
    } catch (err) {
      if (err.code !== "ESRCH") console.error(err.message);
    }
  }
}

try {
  const webPort = port("NST_WEB_PORT", 5173);
  const apiPort = port("NST_API_PORT", 8794);
  if (webPort === apiPort) throw new Error("NST_WEB_PORT and NST_API_PORT must differ.");
  const apiRuntime = process.env.NST_API_RUNTIME ?? "node";
  if (apiRuntime !== "node" && apiRuntime !== "worker") {
    throw new Error("NST_API_RUNTIME must be node or worker.");
  }
  const api = join(root, "apps", "api");
  const web = join(root, "apps", "web");
  const [apiBin, vite] = await Promise.all([
    apiRuntime === "worker" ? executable(api, "wrangler", "wrangler") : executable(api, "tsx", "tsx"),
    executable(web, "vite", "vite"),
    readFile(join(api, "node_modules", "hono", "package.json")).catch(() => {
      throw new Error(`Missing Hono in ${api}. Run pnpm install --frozen-lockfile from ${root}.`);
    }),
    checkPort(webPort),
    checkPort(apiPort),
  ]);
  process.on("SIGINT", () => stop("SIGINT"));
  process.on("SIGTERM", () => stop());
  const revision = execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim();
  const devSession = randomUUID();
  const runtime = apiRuntime + "-dev";
  const env = {
    ...process.env,
    NST_API_PORT: String(apiPort),
    NST_DEV_REVISION: revision,
    NST_DEV_SESSION: devSession,
  };
  const apiArgs = apiRuntime === "worker"
    ? ["dev", "--local", "--ip", host, "--port", String(apiPort), "--show-interactive-dev-session=false",
       "--var", "ENVIRONMENT:" + runtime, "--var", "GIT_SHA:" + revision, "--var", "NST_DEV_SESSION:" + devSession]
    : ["watch", "src/dev.ts"];
  function start(cwd, bin, args) {
    const child = spawn(process.execPath, [bin, ...args], { cwd, env, stdio: "inherit", detached: process.platform !== "win32" });
    children.push(child);
    child.on("error", err => { console.error(err.message); process.exitCode = 1; stop(); });
    child.on("exit", (code, signal) => {
      if (!stopping) process.exitCode = code || (signal ? 1 : 0);
      stop();
    });
  }
  const expected = { service: "nst-control-tower-api", provinceCode: "80", env: runtime, version: revision, devSession };
  start(api, apiBin, apiArgs);
  await verifyApi(apiPort, expected);
  if (!stopping) {
    start(web, vite, ["--host", host, "--port", String(webPort), "--strictPort"]);
    await verifyApi(webPort, expected);
  }
  if (!stopping) console.log('Verified NST ' + runtime + ' ' + revision.slice(0, 12) + ' via http://' + host + ':' + webPort + '/api/health');
} catch (err) {
  console.error(err.message);
  process.exitCode = 1;
  stop();
}
