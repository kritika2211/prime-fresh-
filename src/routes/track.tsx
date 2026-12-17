import { createFileRoute } from "@tanstack/react-router";
import { TrackOrderPage } from "@frontend/pages/TrackOrderPage";
import { SITE_NAME, canonicalUrl } from "@frontend/utils/seo";

export const Route = createFileRoute("/track")({
  head: () => {
    const title = `Track Your Bulk Order | ${SITE_NAME}`;
    const description =
      "Track your Prime Fresh Oil Mills bulk order status, review formal quotations, and approve revisions online using OTP verification.";
    const url = canonicalUrl("/track");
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
  component: TrackOrderPage,
});
