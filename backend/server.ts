import "@backend/utils/error-capture";

import { runWithServerEnv } from "@backend/config/env.server";
import {
  runOneTimeTestDataPurge,
  verifyOneTimeTestDataPurge,
} from "@backend/services/test-data-purge.server";
import { consumeLastCapturedError } from "@backend/utils/error-capture";
import { renderErrorPage } from "@backend/utils/error-page";

type ServerEntry = {
  fetch: (request: Request, env: unknown, ctx: unknown) => Promise<Response> | Response;
};

type CloudflareAugmentedRequest = Request & {
  runtime?: {
    cloudflare?: {
      env?: unknown;
    };
  };
};

let serverEntryPromise: Promise<ServerEntry> | undefined;

function mergeEnvRecords(...sources: unknown[]): Record<string, unknown> {
  const merged: Record<string, unknown> = {};
  for (const src of sources) {
    if (!src || typeof src !== "object") continue;
    for (const [key, value] of Object.entries(src as Record<string, unknown>)) {
      if (value === undefined || value === null) continue;
      if (typeof value === "string" && value.trim() === "") continue;
      merged[key] = value;
    }
  }
  return merged;
}

async function readCloudflareWorkersEnv(): Promise<Record<string, unknown>> {
  // Official Cloudflare Workers / Pages Functions native env module.
  // Computed specifier keeps Vite/Node/Vitest from statically resolving it while
  // letting Cloudflare's workerd runtime supply all bound vars & secrets reliably.
  try {
    const spec = "cloudflare" + ":workers";
    const mod = (await import(/* @vite-ignore */ spec)) as { env?: unknown };
    return mergeEnvRecords(mod?.env);
  } catch {
    return {};
  }
}

async function getServerEntry(): Promise<ServerEntry> {
  if (!serverEntryPromise) {
    serverEntryPromise = import("@tanstack/react-start/server-entry").then(
      (m) => (m.default ?? m) as ServerEntry,
    );
  }
  return serverEntryPromise;
}

function isH3SwallowedErrorBody(body: string): boolean {
  try {
    const payload = JSON.parse(body) as { unhandled?: unknown; message?: unknown };
    return payload.unhandled === true && payload.message === "HTTPError";
  } catch {
    return false;
  }
}

function withSecurityHeaders(request: Request, response: Response): Response {
  const headers = new Headers(response.headers);
  if (!headers.has("X-Content-Type-Options")) headers.set("X-Content-Type-Options", "nosniff");
  if (!headers.has("X-Frame-Options")) headers.set("X-Frame-Options", "DENY");
  if (!headers.has("Referrer-Policy")) {
    headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  }
  if (!headers.has("Permissions-Policy")) {
    headers.set("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  }
  try {
    const pathname = new URL(request.url).pathname;
    if (pathname === "/admin" || pathname.startsWith("/admin/")) {
      headers.set("X-Robots-Tag", "noindex, nofollow");
      if (!headers.has("Cache-Control")) headers.set("Cache-Control", "private, no-store");
    }
  } catch {
    // Ignore malformed URLs.
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

async function normalizeCatastrophicSsrResponse(response: Response): Promise<Response> {
  if (response.status < 500) return response;
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("application/json")) return response;

  const body = await response.clone().text();
  if (!isH3SwallowedErrorBody(body)) return response;

  console.error(consumeLastCapturedError() ?? new Error(`h3 swallowed SSR error: ${body}`));
  return new Response(renderErrorPage(), {
    status: 500,
    headers: { "content-type": "text/html; charset=utf-8" },
  });
}

export const serverHandler = {
  async fetch(request: Request, env: unknown, ctx: unknown) {
    const cfWorkersEnv = await readCloudflareWorkersEnv();
    const cfEnv = mergeEnvRecords(
      cfWorkersEnv,
      (globalThis as { __env__?: unknown }).__env__,
      (request as CloudflareAugmentedRequest).runtime?.cloudflare?.env,
      env,
    );

    return runWithServerEnv(cfEnv, async () => {
      try {
        const purgeMode = new URL(request.url).searchParams.get("__run_purge_20261218");
        if (purgeMode === "1" || purgeMode === "verify") {
          const result =
            purgeMode === "verify"
              ? await verifyOneTimeTestDataPurge()
              : await runOneTimeTestDataPurge();
          return withSecurityHeaders(
            request,
            new Response(JSON.stringify(result), {
              status: 200,
              headers: { "content-type": "application/json", "cache-control": "no-store" },
            }),
          );
        }
        const handler = await getServerEntry();
        const response = await handler.fetch(request, cfEnv, ctx);
        const normalized = await normalizeCatastrophicSsrResponse(response);
        return withSecurityHeaders(request, normalized);
      } catch (error) {
        console.error(error);
        return withSecurityHeaders(
          request,
          new Response(renderErrorPage(), {
            status: 500,
            headers: { "content-type": "text/html; charset=utf-8" },
          }),
        );
      }
    });
  },
};

export default serverHandler;
