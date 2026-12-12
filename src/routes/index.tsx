import { createFileRoute } from "@tanstack/react-router";
import { fetchPublicSite } from "@backend/routes/public.routes";
import type { ProductDetail } from "@backend/models/types";
import { HomePage } from "@frontend/pages/HomePage";

export const Route = createFileRoute("/")({
  loader: async () => {
    try {
      const site = await fetchPublicSite();
      return { products: site.products };
    } catch {
      return { products: [] as ProductDetail[] };
    }
  },
  head: () => ({
    meta: [
      { title: "Prime Fresh Oil Mills — Edible Seeds, Oils & De-oiled Cakes" },
      {
        name: "description",
        content:
          "Yellow mustard oil, sesame oil, edible seeds and de-oiled cakes for brands, FMCG and private-label businesses. Jaipur, Rajasthan.",
      },
      {
        property: "og:title",
        content: "Prime Fresh Oil Mills — Edible Seeds, Oils & De-oiled Cakes",
      },
      {
        property: "og:description",
        content:
          "Bulk and private-label supply of edible oils, seeds and de-oiled cakes from Jaipur, Rajasthan.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: IndexRoute,
});

function IndexRoute() {
  const { products } = Route.useLoaderData();
  return <HomePage initialProducts={products} />;
}
