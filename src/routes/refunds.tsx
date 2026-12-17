import { createFileRoute } from "@tanstack/react-router";
import { PolicyPage } from "@frontend/pages/PolicyPage";

export const Route = createFileRoute("/refunds")({
  head: ({ match: { context: { business } } }) => ({
    meta: [
      { title: `Cancellation & Refund Policy | ${business.tradeName}` },
      {
        name: "description",
        content: `Order cancellation, transit damage claim, and commercial refund procedures at ${business.tradeName}.`,
      },
    ],
  }),
  component: () => <PolicyPage slug="refunds" />,
});
