import { createFileRoute } from "@tanstack/react-router";
import { fetchPublicSite } from "@backend/routes/public.routes";
import type { ProductDetail } from "@backend/models/types";
import {
  DEFAULT_PRICING_LOGISTICS,
  type PricingLogisticsConfig,
  type PublicStockSnapshot,
} from "@backend/models/pricing";
import { HomePage } from "@frontend/pages/HomePage";
import {
  OG_IMAGE_HEIGHT,
  OG_IMAGE_URL,
  OG_IMAGE_WIDTH,
  SITE_NAME,
  canonicalUrl,
} from "@frontend/utils/seo";

export const Route = createFileRoute("/")({
  loader: async () => {
    try {
      const site = await fetchPublicSite();
      return {
        products: site.products,
        faqs: site.faqs.map(({ question, answer }) => ({ question, answer })),
        pricingLogistics: site.pricingLogistics ?? DEFAULT_PRICING_LOGISTICS,
        stockAvailability: site.stockAvailability ?? ([] as PublicStockSnapshot[]),
      };
    } catch {
      return {
        products: [] as ProductDetail[],
        faqs: [],
        pricingLogistics: DEFAULT_PRICING_LOGISTICS as PricingLogisticsConfig,
        stockAvailability: [] as PublicStockSnapshot[],
      };
    }
  },
  headers: () => ({
    "Cache-Control": "no-cache",
  }),
  head: ({
    match: {
      context: { business },
    },
  }) => {
    const locationLabel =
      [business.city, business.state].filter(Boolean).join(", ") || "Jaipur, Rajasthan";
    const title = `${SITE_NAME} | Bulk Edible Oil Mill & Supplier, ${business.city || "Jaipur"}`;
    const description = `Wholesale oil mill in ${locationLabel} supplying bulk yellow & black mustard oil, groundnut oil, white sesame seed oil, raw oilseeds, and de-oiled cakes for brands, FMCG, and private-label buyers.`;
    const url = canonicalUrl("/");
    return {
      meta: [
        { title },
        { name: "description", content: description },
        {
          name: "keywords",
          content:
            "Prime Fresh Oil Mills, Prime Fresh oil mill, bulk edible oil supplier, mustard oil manufacturer Jaipur, yellow mustard oil wholesale, black mustard oil bulk, groundnut oil wholesale, white sesame seed oil supplier, edible oilseeds wholesale Rajasthan, de-oiled mustard cake supplier, private label edible oil manufacturer India",
        },
        {
          name: "robots",
          content: "index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1",
        },
        { property: "og:type", content: "website" },
        { property: "og:locale", content: "en_IN" },
        { property: "og:site_name", content: SITE_NAME },
        { property: "og:url", content: url },
        { property: "og:title", content: title },
        { property: "og:description", content: description },
        { property: "og:image", content: OG_IMAGE_URL },
        { property: "og:image:width", content: OG_IMAGE_WIDTH },
        { property: "og:image:height", content: OG_IMAGE_HEIGHT },
        { property: "og:image:type", content: "image/jpeg" },
        {
          property: "og:image:alt",
          content: "Prime Fresh Oil Mills — Bulk Yellow Mustard Oil, Edible Oils & Oilseeds",
        },
        { name: "twitter:card", content: "summary_large_image" },
        { name: "twitter:title", content: title },
        { name: "twitter:description", content: description },
        { name: "twitter:image", content: OG_IMAGE_URL },
      ],
      links: [{ rel: "canonical", href: url }],
    };
  },
  component: IndexRoute,
});

function IndexRoute() {
  const { products, faqs, pricingLogistics, stockAvailability } = Route.useLoaderData();
  return (
    <HomePage
      initialProducts={products}
      faqs={faqs}
      initialPricingLogistics={pricingLogistics}
      initialStockAvailability={stockAvailability}
    />
  );
}
