import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { getServerEnv, isProductionRuntime } from "@backend/config/env.server";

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
  return getServerEnv(name);
}

function readPublicBuildEnv(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

export function getSupabaseUrl(): string {
  return (
    readServerEnv("SUPABASE_URL") ||
    readServerEnv("VITE_SUPABASE_URL") ||
    readPublicBuildEnv(import.meta.env?.["VITE_SUPABASE_URL"])
  );
}

export function getSupabasePublishableKey(): string {
  return (
    readServerEnv("VITE_SUPABASE_PUBLISHABLE_KEY") ||
    readServerEnv("SUPABASE_PUBLISHABLE_KEY") ||
    readServerEnv("VITE_SUPABASE_ANON_KEY") ||
    readServerEnv("SUPABASE_ANON_KEY") ||
    readPublicBuildEnv(import.meta.env?.["VITE_SUPABASE_PUBLISHABLE_KEY"]) ||
    readPublicBuildEnv(import.meta.env?.["VITE_SUPABASE_ANON_KEY"])
  );
}

/**
 * Server-side ONLY secret key. Never reads `VITE_*` or `import.meta.env`.
 */
export function getSupabaseSecretKey(): string {
  return readServerEnv("SUPABASE_SECRET_KEY") || readServerEnv("SUPABASE_SERVICE_ROLE_KEY");
}

/**
 * Returns the list of missing required server-side Supabase env var names (never values).
 */
export function getMissingSupabaseServerEnvVars(): string[] {
  const missing: string[] = [];
  if (!getSupabaseUrl()) missing.push("SUPABASE_URL");
  if (!getSupabaseSecretKey()) missing.push("SUPABASE_SECRET_KEY");
  return missing;
}

export function getSupabaseConfigErrorMessage(): string {
  const missing = getMissingSupabaseServerEnvVars();
  const detail = missing.length > 0 ? ` Missing: ${missing.join(", ")}.` : "";
  return (
    `Production database is not configured.${detail} ` +
    `Add SUPABASE_URL, VITE_SUPABASE_URL, VITE_SUPABASE_PUBLISHABLE_KEY, and SUPABASE_SECRET_KEY (Encrypted) ` +
    `in Cloudflare Pages → Settings → Environment variables for both Production and Preview, ` +
    `enable nodejs_compat (compatibility date 2025-10-01), and redeploy.`
  );
}

export function assertSupabaseConfiguredForProduction(): void {
  if (isProductionRuntime() && !isSupabaseConfigured()) {
    throw new Error(getSupabaseConfigErrorMessage());
  }
}

/**
 * Returns true when server-side Supabase credentials are present in the environment.
 * Always disabled when PRIME_FRESH_DB_PATH is explicitly set (e.g. isolated SQLite unit tests).
 */
export function isSupabaseConfigured(): boolean {
  if (getServerEnv("PRIME_FRESH_DB_PATH")) return false;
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
      message:
        "Add SUPABASE_URL, VITE_SUPABASE_URL, VITE_SUPABASE_PUBLISHABLE_KEY, and SUPABASE_SECRET_KEY to .env.local.",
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
