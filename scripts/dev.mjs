import { spawn } from "node:child_process";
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
  const env = { ...process.env, NST_API_PORT: String(apiPort) };
  const apiArgs = apiRuntime === "worker"
    ? ["dev", "--local", "--ip", host, "--port", String(apiPort), "--show-interactive-dev-session=false"]
    : ["watch", "src/dev.ts"];
  for (const [cwd, bin, args] of [
    [api, apiBin, apiArgs],
    [web, vite, ["--host", host, "--port", String(webPort), "--strictPort"]],
  ]) {
    const child = spawn(process.execPath, [bin, ...args], { cwd, env, stdio: "inherit", detached: process.platform !== "win32" });
    children.push(child);
    child.on("error", err => { console.error(err.message); process.exitCode = 1; stop(); });
    child.on("exit", (code, signal) => {
      if (!stopping) process.exitCode = code || (signal ? 1 : 0);
      stop();
    });
  }
} catch (err) {
  console.error(err.message);
  process.exitCode = 1;
}
