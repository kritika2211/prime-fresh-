import { createFileRoute } from "@tanstack/react-router";
import { AdminPage } from "@frontend/pages/AdminPage";

export const Route = createFileRoute("/admin")({
  head: () => ({
    meta: [
      { title: "Admin Management System | Prime Fresh Oil Mills" },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: AdminPage,
});
