import { createFileRoute } from "@tanstack/react-router";
import { TrackOrderPage } from "@frontend/pages/TrackOrderPage";

export const Route = createFileRoute("/track")({
  head: () => ({
    meta: [
      { title: "Track Your Bulk Order | Prime Fresh Oil Mills" },
      {
        name: "description",
        content:
          "Track your Prime Fresh Oil Mills bulk order status, review formal quotations, and approve revisions using OTP verification without an account.",
      },
    ],
  }),
  component: TrackOrderPage,
});
