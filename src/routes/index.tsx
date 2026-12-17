import { createFileRoute } from "@tanstack/react-router";
import { fetchPublicSite } from "@backend/routes/public.routes";
import type { ProductDetail } from "@backend/models/types";
import {
  DEFAULT_PRICING_LOGISTICS,
  type PricingLogisticsConfig,
  type PublicStockSnapshot,
} from "@backend/models/pricing";
import { HomePage } from "@frontend/pages/HomePage";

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
  head: ({ match: { context: { business } } }) => ({
    meta: [
      { title: `${business.tradeName} — Edible Seeds, Oils & De-oiled Cakes` },
      {
        name: "description",
        content:
          `Yellow mustard oil, sesame oil, edible seeds and de-oiled cakes for brands, FMCG and private-label businesses. ${business.city}, ${business.state}.`,
      },
      {
        property: "og:title",
        content: `${business.tradeName} — Edible Seeds, Oils & De-oiled Cakes`,
      },
      {
        property: "og:description",
        content:
          `Bulk and private-label supply of edible oils, seeds and de-oiled cakes from ${business.city}, ${business.state}.`,
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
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
