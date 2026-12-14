import { getRequestHeader } from "@tanstack/react-start/server";

type Bucket = {
  timestamps: number[];
};

const buckets = new Map<string, Bucket>();
let lastPruneAt = Date.now();

function pruneOldBuckets(now: number, maxAgeMs: number) {
  if (now - lastPruneAt < 60_000) return;
  lastPruneAt = now;
  for (const [key, bucket] of buckets.entries()) {
    const fresh = bucket.timestamps.filter((t) => now - t < maxAgeMs);
    if (fresh.length === 0) buckets.delete(key);
    else bucket.timestamps = fresh;
  }
}

export function getClientIdentifier(): string {
  try {
    // Prefer Cloudflare's authoritative client IP header before spoofable proxy headers
    const cfIp = getRequestHeader("cf-connecting-ip");
    if (cfIp) return cfIp.trim();
    const realIp = getRequestHeader("x-real-ip");
    if (realIp) return realIp.trim();
    const xff = getRequestHeader("x-forwarded-for");
    if (xff) return xff.split(",")[0]!.trim();
  } catch {
    // Running inside unit tests without an active HTTP request context
  }
  return "local";
}

/**
 * Enforces an in-memory sliding-window rate limit for public endpoints
 * (bulk quotes, guest orders, and OTP requests/verification).
 */
export function enforceRateLimit(opts: {
  scope: string;
  key?: string | undefined;
  maxRequests: number;
  windowMs: number;
  message?: string | undefined;
}): void {
  const now = Date.now();
  pruneOldBuckets(now, Math.max(opts.windowMs, 10 * 60_000));

  const clientKey = opts.key || getClientIdentifier();
  const bucketKey = `${opts.scope}::${clientKey}`;
  const bucket = buckets.get(bucketKey) ?? { timestamps: [] };
  bucket.timestamps = bucket.timestamps.filter((t) => now - t < opts.windowMs);

  if (bucket.timestamps.length >= opts.maxRequests) {
    throw new Error(
      opts.message ||
        "Too many requests in a short time. Please wait a few minutes before trying again.",
    );
  }

  bucket.timestamps.push(now);
  buckets.set(bucketKey, bucket);
}

/** Reset helper for automated tests only. */
export function _resetRateLimiterForTests(): void {
  buckets.clear();
}
