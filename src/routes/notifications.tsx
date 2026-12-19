import { createFileRoute } from "@tanstack/react-router";
import { NotificationsPage } from "@frontend/pages/NotificationsPage";
import { SITE_NAME, canonicalUrl } from "@frontend/utils/seo";

export const Route = createFileRoute("/notifications")({
  head: () => {
    const title = `Notifications | ${SITE_NAME}`;
    const description =
      "View your Prime Fresh Oil Mills order notifications, quotation updates, and dispatch alerts.";
    const url = canonicalUrl("/notifications");
    return {
      meta: [
        { title },
        { name: "description", content: description },
        { name: "robots", content: "noindex, nofollow" },
      ],
      links: [{ rel: "canonical", href: url }],
    };
  },
  component: NotificationsPage,
});
