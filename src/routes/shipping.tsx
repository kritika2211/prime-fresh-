import { createFileRoute } from "@tanstack/react-router";
import { PolicyPage } from "@frontend/pages/PolicyPage";
import { SITE_NAME, canonicalUrl } from "@frontend/utils/seo";

export const Route = createFileRoute("/shipping")({
  head: () => {
    const title = `Shipping & Delivery Policy | ${SITE_NAME}`;
    const description =
      "Dispatch timelines, transportation charges, and delivery documentation for Prime Fresh Oil Mills bulk edible oil and oilseed shipments.";
    const url = canonicalUrl("/shipping");
    return {
      meta: [
        { title },
        { name: "description", content: description },
        { name: "robots", content: "index, follow" },
        { property: "og:type", content: "website" },
        { property: "og:url", content: url },
        { property: "og:title", content: title },
        { property: "og:description", content: description },
      ],
      links: [{ rel: "canonical", href: url }],
    };
  },
  component: () => <PolicyPage slug="shipping" />,
});
