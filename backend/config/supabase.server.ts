import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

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
      // Ignore unreadable env files.
    }
  }
  return devEnvCache;
}

// Server-side Supabase calls use HTTP (PostgREST, Auth, Storage) only.
// Provide a minimal WebSocket stub on Node 20 where globalThis.WebSocket is absent.
class ServerNoopWebSocket {
  static CONNECTING = 0;
  static OPEN = 1;
  static CLOSING = 2;
  static CLOSED = 3;
  readyState = 3;
  close() {}
  send() {}
}

function serverClientOptions() {
  const transport =
    typeof globalThis.WebSocket !== "undefined"
      ? globalThis.WebSocket
      : (ServerNoopWebSocket as unknown as typeof WebSocket);
  return {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
    realtime: {
      transport,
    },
  };
}

function readServerEnv(name: string): string {
  const val = process.env[name];
  if (typeof val === "string" && val.trim()) return val.trim();
  const fromFile = readDevEnvFile()[name];
  return fromFile ? fromFile.trim() : "";
}

export function getSupabaseUrl(): string {
  return readServerEnv("SUPABASE_URL") || readServerEnv("VITE_SUPABASE_URL");
}

export function getSupabasePublishableKey(): string {
  return (
    readServerEnv("VITE_SUPABASE_PUBLISHABLE_KEY") ||
    readServerEnv("SUPABASE_PUBLISHABLE_KEY") ||
    readServerEnv("VITE_SUPABASE_ANON_KEY") ||
    readServerEnv("SUPABASE_ANON_KEY")
  );
}

export function getSupabaseSecretKey(): string {
  return readServerEnv("SUPABASE_SECRET_KEY") || readServerEnv("SUPABASE_SERVICE_ROLE_KEY");
}

/**
 * Returns true when server-side Supabase credentials are present in the environment.
 * Always disabled when PRIME_FRESH_DB_PATH is explicitly set (e.g. isolated SQLite unit tests).
 */
export function isSupabaseConfigured(): boolean {
  if (process.env["PRIME_FRESH_DB_PATH"]) return false;
  return Boolean(getSupabaseUrl() && getSupabaseSecretKey());
}

/**
 * Server-side privileged Supabase client using the Secret / Service Role key.
 * Must ONLY be imported inside `*.server.ts` modules — never in browser code.
 */
export function getSupabaseAdmin(): SupabaseClient {
  const url = getSupabaseUrl();
  const secretKey = getSupabaseSecretKey();
  if (!url || !secretKey) {
    throw new Error(
      "Supabase server credentials (SUPABASE_URL and SUPABASE_SECRET_KEY) are not configured.",
    );
  }
  return createClient(url, secretKey, serverClientOptions());
}

/**
 * Server-side Supabase client initialized with the Publishable key for verifying
 * user credentials via Supabase Auth (`signInWithPassword`) without polluting admin state.
 */
export function getSupabaseAuthClient(): SupabaseClient {
  const url = getSupabaseUrl();
  const key = getSupabasePublishableKey() || getSupabaseSecretKey();
  if (!url || !key) {
    throw new Error("Supabase URL and Publishable Key are required for authentication.");
  }
  return createClient(url, key, serverClientOptions());
}

/**
 * Verifies live connectivity to the configured Supabase project without leaking credentials.
 */
export async function verifySupabaseConnection(): Promise<{
  configured: boolean;
  connected: boolean;
  projectHost: string;
  schemaReady: boolean;
  message: string;
}> {
  const url = getSupabaseUrl();
  const secretKey = getSupabaseSecretKey();
  if (!url || !secretKey) {
    return {
      configured: false,
      connected: false,
      projectHost: "",
      schemaReady: false,
      message: "Add SUPABASE_URL, VITE_SUPABASE_URL, VITE_SUPABASE_PUBLISHABLE_KEY, and SUPABASE_SECRET_KEY to .env.local.",
    };
  }

  let host = "";
  try {
    host = new URL(url).host;
  } catch {
    return {
      configured: true,
      connected: false,
      projectHost: "",
      schemaReady: false,
      message: "SUPABASE_URL is not a valid URL.",
    };
  }

  try {
    const supabase = getSupabaseAdmin();
    const { error } = await supabase.from("business_settings").select("setting_key").limit(1);
    if (error) {
      const missingTable =
        error.code === "42P01" ||
        error.message.includes("does not exist") ||
        error.message.includes("schema cache");
      return {
        configured: true,
        connected: true,
        projectHost: host,
        schemaReady: !missingTable,
        message: missingTable
          ? "Connected to Supabase, but SQL migrations have not been applied yet. Run sql/migrations/001, 002, and 003 in Supabase SQL Editor."
          : `Supabase query error: ${error.message}`,
      };
    }
    return {
      configured: true,
      connected: true,
      projectHost: host,
      schemaReady: true,
      message: `Connected to Supabase (${host}) — schema ready.`,
    };
  } catch (err) {
    return {
      configured: true,
      connected: false,
      projectHost: host,
      schemaReady: false,
      message: err instanceof Error ? err.message : "Could not reach Supabase.",
    };
  }
}
