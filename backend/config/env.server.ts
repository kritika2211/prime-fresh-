import { AsyncLocalStorage } from "node:async_hooks";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

type RuntimeEnvMap = Record<string, unknown>;

const runtimeEnvStorage = new AsyncLocalStorage<RuntimeEnvMap>();

let devEnvCache: Record<string, string> | null = null;

function readDevEnvFile(): Record<string, string> {
  if (devEnvCache) return devEnvCache;
  devEnvCache = {};
  if (!import.meta.env.DEV) return devEnvCache;
  for (const filename of [".env", ".env.local"]) {
    try {
      const fullPath = join(process.cwd(), filename);
      if (!existsSync(fullPath)) continue;
      for (const rawLine of readFileSync(fullPath, "utf8").split(/\r?\n/)) {
        const line = rawLine.trim();
        if (!line || line.startsWith("#")) continue;
        const eq = line.indexOf("=");
        if (eq === -1) continue;
        const key = line.slice(0, eq).trim();
        const val = line.slice(eq + 1).trim().replace(/^["']|["']$/g, "");
        if (key && val) devEnvCache[key] = val;
      }
    } catch {
      // Ignore unreadable or unavailable fs in edge runtimes.
    }
  }
  return devEnvCache;
}

function asString(val: unknown): string {
  return typeof val === "string" ? val.trim() : "";
}

/**
 * Runs a server request handler with Cloudflare Worker / Pages `env` bindings bound
 * to AsyncLocalStorage so all server modules can read secrets reliably across
 * Cloudflare Pages Functions, Cloudflare Workers, Node.js, and Vitest.
 */
export function runWithServerEnv<T>(env: unknown, fn: () => Promise<T> | T): Promise<T> {
  const map: RuntimeEnvMap =
    env && typeof env === "object" ? (env as RuntimeEnvMap) : {};
  return Promise.resolve(runtimeEnvStorage.run(map, fn));
}

/**
 * Reads a server-side environment variable safely across:
 * 1. Per-request Cloudflare Workers / Pages `env` bindings (AsyncLocalStorage)
 * 2. Nitro Cloudflare `globalThis.__env__`
 * 3. `process.env` (Node.js & Cloudflare `nodejs_compat_populate_process_env`)
 * 4. `.env` / `.env.local` in local Vite dev mode only
 */
export function getServerEnv(name: string): string {
  const fromAls = asString(runtimeEnvStorage.getStore()?.[name]);
  if (fromAls) return fromAls;

  const globalEnv = (globalThis as { __env__?: RuntimeEnvMap }).__env__;
  const fromGlobal = asString(globalEnv?.[name]);
  if (fromGlobal) return fromGlobal;

  if (typeof process !== "undefined" && process.env) {
    const fromProcess = asString(process.env[name]);
    if (fromProcess) return fromProcess;
  }

  const fromDevFile = asString(readDevEnvFile()[name]);
  if (fromDevFile) return fromDevFile;

  return "";
}

/**
 * Returns the configured production public site origin (e.g. `https://primefreshoilmills.com`),
 * or empty string when not yet configured. Never invents or hardcodes a localhost URL in production.
 */
export function getPublicSiteUrl(): string {
  const raw = getServerEnv("SITE_URL") || getServerEnv("VITE_SITE_URL");
  if (!raw) return "";
  try {
    const parsed = new URL(raw);
    if (!import.meta.env.DEV && /^(localhost|127\.0\.0\.1)$/i.test(parsed.hostname)) {
      return "";
    }
    return parsed.origin;
  } catch {
    return "";
  }
}
