import { createFileRoute } from "@tanstack/react-router";
import { PolicyPage } from "@frontend/pages/PolicyPage";

export const Route = createFileRoute("/privacy")({
  head: () => ({
    meta: [
      { title: "Privacy Policy | Prime Fresh Oil Mills" },
      {
        name: "description",
        content: "Privacy Policy for B2B enquiries, bulk orders, and customer records at Prime Fresh Oil Mills.",
      },
    ],
  }),
  component: () => <PolicyPage slug="privacy" />,
});
