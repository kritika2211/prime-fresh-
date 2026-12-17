import { createFileRoute } from "@tanstack/react-router";
import { PolicyPage } from "@frontend/pages/PolicyPage";

export const Route = createFileRoute("/shipping")({
  head: ({ match: { context: { business } } }) => ({
    meta: [
      { title: `Shipping & Delivery Policy | ${business.tradeName}` },
      {
        name: "description",
        content: `Dispatch timelines, transportation charges, and delivery documentation for ${business.tradeName} wholesale shipments.`,
      },
    ],
  }),
  component: () => <PolicyPage slug="shipping" />,
});
