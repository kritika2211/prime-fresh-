import "@backend/utils/error-capture";

import { runWithServerEnv } from "@backend/config/env.server";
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
    const cfEnv =
      env ??
      (request as CloudflareAugmentedRequest).runtime?.cloudflare?.env ??
      (globalThis as { __env__?: unknown }).__env__;

    return runWithServerEnv(cfEnv, async () => {
      try {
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
