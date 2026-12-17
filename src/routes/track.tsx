import { createFileRoute } from "@tanstack/react-router";
import { TrackOrderPage } from "@frontend/pages/TrackOrderPage";

export const Route = createFileRoute("/track")({
  head: ({ match: { context: { business } } }) => ({
    meta: [
      { title: `Track Your Bulk Order | ${business.tradeName}` },
      {
        name: "description",
        content:
          `Track your ${business.tradeName} bulk order status, review formal quotations, and approve revisions using OTP verification without an account.`,
      },
    ],
  }),
  component: TrackOrderPage,
});
