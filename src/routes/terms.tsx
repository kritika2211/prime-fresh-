import { createFileRoute } from "@tanstack/react-router";
import { PolicyPage } from "@frontend/pages/PolicyPage";

export const Route = createFileRoute("/terms")({
  head: ({ match: { context: { business } } }) => ({
    meta: [
      { title: `Terms & Conditions of Sale | ${business.tradeName}` },
      {
        name: "description",
        content: `Commercial B2B terms of sale, quotations, ex-factory pricing, and minimum order terms for ${business.tradeName}.`,
      },
    ],
  }),
  component: () => <PolicyPage slug="terms" />,
});
