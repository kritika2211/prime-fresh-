import { createFileRoute } from "@tanstack/react-router";
import { fetchPublicQuoteByRef } from "@backend/routes/public.routes";
import { QuotePage } from "@frontend/pages/QuotePage";

export const Route = createFileRoute("/quote/$id")({
  loader: async ({ params }) => {
    try {
      return await fetchPublicQuoteByRef({ data: { reference: params.id } });
    } catch {
      return null;
    }
  },
  component: QuoteRoute,
});

function QuoteRoute() {
  const { id } = Route.useParams();
  const initial = Route.useLoaderData();
  return <QuotePage id={id} initial={initial} />;
}
