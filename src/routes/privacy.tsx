import { createFileRoute } from "@tanstack/react-router";
import { PolicyPage } from "@frontend/pages/PolicyPage";

export const Route = createFileRoute("/privacy")({
  head: ({ match: { context: { business } } }) => ({
    meta: [
      { title: `Privacy Policy | ${business.tradeName}` },
      {
        name: "description",
        content: `Privacy Policy for B2B enquiries, bulk orders, and customer records at ${business.tradeName}.`,
      },
    ],
  }),
  component: () => <PolicyPage slug="privacy" />,
});
