import { createFileRoute } from "@tanstack/react-router";
import { PolicyPage } from "@frontend/pages/PolicyPage";
import { SITE_NAME, canonicalUrl } from "@frontend/utils/seo";

export const Route = createFileRoute("/terms")({
  head: () => {
    const title = `Terms & Conditions of Sale | ${SITE_NAME}`;
    const description =
      "Commercial B2B terms of sale, quotations, ex-factory pricing, and minimum order terms for Prime Fresh Oil Mills.";
    const url = canonicalUrl("/terms");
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
  component: () => <PolicyPage slug="terms" />,
});
