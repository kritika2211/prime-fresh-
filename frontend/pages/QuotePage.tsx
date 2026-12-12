import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { fetchPublicQuoteByRef, respondToPublicQuoteFn } from "@backend/routes/public.routes";

type InitialQuote = Awaited<ReturnType<typeof fetchPublicQuoteByRef>>;

export function QuotePage({ id, initial }: { id: string; initial: InitialQuote }) {
  const [enquiry, setEnquiry] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  if (!enquiry)
    return (
      <div className="flex min-h-screen items-center justify-center bg-background px-6 text-center">
        <div>
          <h1 className="font-display text-5xl">Quote not found</h1>
          <p className="mt-3 text-muted-foreground">
            We could not find a quotation matching reference {id}.
          </p>
          <Link to="/" className="mt-6 inline-flex rounded-lg bg-gold px-5 py-2.5 text-sm">
            Back to website
          </Link>
        </div>
      </div>
    );
  const respond = async (decision: "accepted" | "rejected") => {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const res = await respondToPublicQuoteFn({ data: { reference: id, decision } });
      if (!res.ok) {
        setError(res.message);
      } else {
        setEnquiry(res.quote);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not record your response.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="min-h-screen bg-background px-6 py-12 text-foreground">
      <div className="mx-auto max-w-2xl rounded-2xl border border-border bg-card p-8">
        <p className="eyebrow">Prime Fresh Oil Mills · Quotation</p>
        <h1 className="mt-3 font-display text-5xl">Your {enquiry.product} quote</h1>
        <p className="mt-4 text-muted-foreground">
          For {enquiry.company}, prepared for {enquiry.quantity}.
        </p>
        <dl className="mt-10 divide-y divide-border border-y border-border">
          {[
            ["Product", enquiry.product],
            ["Quantity", enquiry.quantity],
            ["Product price", `₹${(enquiry.unitPrice ?? 0).toLocaleString("en-IN")}`],
            ["Packaging", `₹${(enquiry.packagingCharge ?? 0).toLocaleString("en-IN")}`],
            ["Transport", `₹${(enquiry.transportCharge ?? 0).toLocaleString("en-IN")}`],
            ["Total", `₹${(enquiry.total ?? 0).toLocaleString("en-IN")}`],
          ].map(([label, value]) => (
            <div key={label} className="flex justify-between gap-4 py-4">
              <dt className="text-muted-foreground">{label}</dt>
              <dd className="font-medium">{value}</dd>
            </div>
          ))}
        </dl>
        {error && <p className="mt-4 text-sm text-destructive">{error}</p>}
        {enquiry.status === "quoted" ? (
          <div className="mt-8 flex flex-wrap gap-3">
            <button
              disabled={busy}
              onClick={() => respond("accepted")}
              className="rounded-lg bg-gold px-5 py-2.5 text-sm font-medium text-primary-foreground"
            >
              Accept quotation
            </button>
            <button
              disabled={busy}
              onClick={() => respond("rejected")}
              className="rounded-lg border border-border px-5 py-2.5 text-sm"
            >
              Reject quotation
            </button>
          </div>
        ) : (
          <p className="mt-8 rounded-lg bg-accent p-4 text-sm capitalize">
            Quotation {enquiry.status}.{" "}
            {enquiry.status === "accepted"
              ? "Your order has been created."
              : enquiry.status === "new"
                ? "Our team is preparing your quotation."
                : "Please contact us if you would like a revised quote."}
          </p>
        )}
        <Link to="/" className="mt-8 inline-flex text-sm text-primary">
          Visit Prime Fresh website →
        </Link>
      </div>
    </div>
  );
}
