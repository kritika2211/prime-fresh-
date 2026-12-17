import { createFileRoute } from "@tanstack/react-router";
import { PolicyPage } from "@frontend/pages/PolicyPage";
import { SITE_NAME, canonicalUrl } from "@frontend/utils/seo";

export const Route = createFileRoute("/privacy")({
  head: () => {
    const title = `Privacy Policy | ${SITE_NAME}`;
    const description =
      "Privacy Policy for B2B enquiries, bulk edible oil orders, and customer records at Prime Fresh Oil Mills, Jaipur.";
    const url = canonicalUrl("/privacy");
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
  component: () => <PolicyPage slug="privacy" />,
});
