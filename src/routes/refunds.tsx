import { createFileRoute } from "@tanstack/react-router";
import { PolicyPage } from "@frontend/pages/PolicyPage";
import { SITE_NAME, canonicalUrl } from "@frontend/utils/seo";

export const Route = createFileRoute("/refunds")({
  head: () => {
    const title = `Cancellation & Refund Policy | ${SITE_NAME}`;
    const description =
      "Order cancellation, transit damage claim, and commercial refund procedures at Prime Fresh Oil Mills.";
    const url = canonicalUrl("/refunds");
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
  component: () => <PolicyPage slug="refunds" />,
});
