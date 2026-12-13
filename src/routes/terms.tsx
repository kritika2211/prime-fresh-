import { createFileRoute } from "@tanstack/react-router";
import { PolicyPage } from "@frontend/pages/PolicyPage";

export const Route = createFileRoute("/terms")({
  head: () => ({
    meta: [
      { title: "Terms & Conditions of Sale | Prime Fresh Oil Mills" },
      {
        name: "description",
        content: "Commercial B2B terms of sale, quotations, ex-factory pricing, and minimum order terms for Prime Fresh Oil Mills.",
      },
    ],
  }),
  component: () => <PolicyPage slug="terms" />,
});
