import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { parseEnv } from "node:util";

const root = fileURLToPath(new URL("../", import.meta.url));
const backend = resolve(root, "backend");
const children = new Set();
const shutdown = new AbortController();

function launch(command, args, cwd) {
  const child = spawn(command, args, { cwd, stdio: "inherit", windowsHide: true });
  children.add(child);
  const done = new Promise((resolveExit, reject) => {
    child.once("error", reject);
    child.once("exit", (code, signal) => resolveExit({ code, signal }));
  }).finally(() => children.delete(child));
  return { child, done };
}

function packageBinary(cwd, name) {
  const require = createRequire(resolve(cwd, "package.json"));
  const manifestPath = require.resolve(`${name}/package.json`);
  const { bin } = require(manifestPath);
  return resolve(dirname(manifestPath), typeof bin === "string" ? bin : bin[name]);
}

async function healthCheck(url, expected) {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(1200) });
    return response.ok && expected(await response.json());
  } catch {
    return false;
  }
}

async function waitForDatabase(api) {
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    if (await healthCheck(`${api}/ready`, data => data.database === "connected")) return;
    await delay(500, undefined, { signal: shutdown.signal });
  }
  throw new Error("The GuardRail backend did not become ready. Check the backend output and database settings.");
}

function serviceStopped(service, done) {
  return done.then(({ code, signal }) => {
    throw new Error(`${service} stopped (${signal ?? `exit ${code}`}).`);
  });
}

async function stopChildren() {
  await Promise.allSettled([...children].map(child => {
    if (!child.pid) return;
    if (process.platform !== "win32") {
      child.kill("SIGTERM");
      return;
    }
    return new Promise(resolveStop => {
      const stop = spawn("taskkill.exe", ["/pid", String(child.pid), "/t", "/f"], { stdio: "ignore", windowsHide: true });
      stop.once("error", resolveStop);
      stop.once("exit", resolveStop);
    });
  }));
}

async function main() {
  const settings = parseEnv(readFileSync(resolve(backend, ".env"), "utf8"));
  const port = process.env.PORT ?? settings.PORT ?? "4000";
  if (!/^\d{1,5}$/.test(port) || Number(port) < 1 || Number(port) > 65535) {
    throw new Error("Set a valid backend PORT in backend/.env.");
  }
  const api = `http://localhost:${port}`;
  const next = packageBinary(root, "next");
  const tsx = packageBinary(backend, "tsx");
  const { done: database } = launch("docker", ["compose", "--env-file", ".env.postgres", "up", "-d", "--wait", "postgres"], backend);
  if ((await database).code !== 0) throw new Error("PostgreSQL could not start. Check Docker Desktop and backend/.env.postgres.");
  shutdown.signal.throwIfAborted();

  const running = [];
  const existing = await healthCheck(`${api}/health`, data => data.message === "Guardrail backend is running");
  shutdown.signal.throwIfAborted();
  if (existing) {
    console.log(`Using the GuardRail backend already running at ${api}.`);
  } else {
    const { done } = launch(process.execPath, [tsx, "watch", "src/server.ts"], backend);
    running.push(serviceStopped("The backend", done));
  }
  await Promise.race([waitForDatabase(api), ...running]);
  shutdown.signal.throwIfAborted();

  console.log("GuardRail backend and PostgreSQL are ready. Starting the website.");
  const { done: website } = launch(process.execPath, [next, "dev", ...process.argv.slice(2)], root);
  await Promise.race([serviceStopped("The website", website), ...running]);
}

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.once(signal, () => {
    shutdown.abort();
    void stopChildren();
  });
}

try {
  await main();
} catch (error) {
  if (!shutdown.signal.aborted) {
    const message = error.code === "ENOENT" && error.path?.endsWith(".env")
      ? "Complete backend/.env setup in backend/README.md before starting GuardRail."
      : error.message;
    console.error(message);
    process.exitCode = 1;
  }
} finally {
  shutdown.abort();
  await stopChildren();
}
