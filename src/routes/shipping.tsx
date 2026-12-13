import { createFileRoute } from "@tanstack/react-router";
import { PolicyPage } from "@frontend/pages/PolicyPage";

export const Route = createFileRoute("/shipping")({
  head: () => ({
    meta: [
      { title: "Shipping & Delivery Policy | Prime Fresh Oil Mills" },
      {
        name: "description",
        content: "Dispatch timelines, transportation charges, and delivery documentation for Prime Fresh Oil Mills wholesale shipments.",
      },
    ],
  }),
  component: () => <PolicyPage slug="shipping" />,
});
