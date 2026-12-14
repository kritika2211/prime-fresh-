import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { publicEnquirySchema } from "@backend/models/types";

export const fetchPublicSite = createServerFn({ method: "GET" }).handler(async () => {
  const { publicController } = await import("@backend/controllers/public.controller");
  return publicController.getSite();
});

export const checkSystemHealthFn = createServerFn({ method: "GET" }).handler(async () => {
  const [{ getMissingSupabaseServerEnvVars, isSupabaseConfigured }, { isProductionRuntime }] =
    await Promise.all([
      import("@backend/config/supabase.server"),
      import("@backend/config/env.server"),
    ]);
  const sbConfigured = isSupabaseConfigured();
  return {
    ok: true as const,
    service: "prime-fresh-oil-mills",
    database: sbConfigured
      ? ("supabase" as const)
      : isProductionRuntime()
        ? ("unconfigured" as const)
        : ("sqlite" as const),
    missingEnvVars: sbConfigured ? [] : getMissingSupabaseServerEnvVars(),
    timestamp: new Date().toISOString(),
  };
});

export const downloadPublicCataloguePdfFn = createServerFn({ method: "POST" }).handler(async () => {
  const { publicController } = await import("@backend/controllers/public.controller");
  try {
    const data = await publicController.downloadCataloguePdf();
    return { ok: true as const, data };
  } catch (err) {
    return {
      ok: false as const,
      message: err instanceof Error ? err.message : "Could not generate catalogue PDF.",
    };
  }
});

export const fetchPublicProduct = createServerFn({ method: "GET" })
  .validator(z.object({ slug: z.string().min(1).max(160) }))
  .handler(async ({ data }) => {
    const { publicController } = await import("@backend/controllers/public.controller");
    return publicController.getProduct(data.slug);
  });

export const fetchPublicPage = createServerFn({ method: "GET" })
  .validator(z.object({ slug: z.string().min(1).max(80) }))
  .handler(async ({ data }) => {
    const { publicController } = await import("@backend/controllers/public.controller");
    return publicController.getPage(data.slug);
  });

export const submitPublicRfq = createServerFn({ method: "POST" })
  .validator(publicEnquirySchema)
  .handler(async ({ data }) => {
    const [{ publicController }, { enforceRateLimit }] = await Promise.all([
      import("@backend/controllers/public.controller"),
      import("@backend/middlewares/rate-limit.server"),
    ]);
    try {
      enforceRateLimit({
        scope: "public_rfq",
        maxRequests: 10,
        windowMs: 10 * 60_000,
        message: "Too many quote requests from this device. Please wait a few minutes and try again.",
      });
      const result = await publicController.submitEnquiry(data);
      return { ok: true as const, ...result };
    } catch (err) {
      return {
        ok: false as const,
        message:
          err instanceof Error ? err.message : "Could not submit your enquiry. Please try again.",
      };
    }
  });

export const fetchPublicQuoteByRef = createServerFn({ method: "GET" })
  .validator(z.object({ reference: z.string().trim().min(1).max(120) }))
  .handler(async ({ data }) => {
    const { publicController } = await import("@backend/controllers/public.controller");
    return publicController.getQuoteByRef(data.reference);
  });

export const respondToPublicQuoteFn = createServerFn({ method: "POST" })
  .validator(
    z.object({
      reference: z.string().trim().min(1).max(120),
      decision: z.enum(["accepted", "rejected", "changes_requested"]),
      note: z.string().trim().max(2000).optional().default(""),
    }),
  )
  .handler(async ({ data }) => {
    const [{ publicController }, { enforceRateLimit }] = await Promise.all([
      import("@backend/controllers/public.controller"),
      import("@backend/middlewares/rate-limit.server"),
    ]);
    try {
      enforceRateLimit({
        scope: "public_quote_response",
        maxRequests: 15,
        windowMs: 10 * 60_000,
      });
      const quote = await publicController.respondToQuote(
        data.reference,
        data.decision,
        data.note,
      );
      return { ok: true as const, quote };
    } catch (err) {
      return {
        ok: false as const,
        message: err instanceof Error ? err.message : "Could not record your response.",
      };
    }
  });
