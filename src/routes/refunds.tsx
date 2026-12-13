import { createFileRoute } from "@tanstack/react-router";
import { PolicyPage } from "@frontend/pages/PolicyPage";

export const Route = createFileRoute("/refunds")({
  head: () => ({
    meta: [
      { title: "Cancellation & Refund Policy | Prime Fresh Oil Mills" },
      {
        name: "description",
        content: "Order cancellation, transit damage claim, and commercial refund procedures at Prime Fresh Oil Mills.",
      },
    ],
  }),
  component: () => <PolicyPage slug="refunds" />,
});
