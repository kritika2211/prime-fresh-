import { useBusiness } from "@frontend/services/business-context";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { CheckCircle2, MessageSquare, XCircle } from "lucide-react";
import { fetchPublicQuoteByRef, respondToPublicQuoteFn } from "@backend/routes/public.routes";
import { formatDateIN, formatINR } from "@backend/models/types";

type InitialQuote = Awaited<ReturnType<typeof fetchPublicQuoteByRef>>;

export function QuotePage({ id, initial }: { id: string; initial: InitialQuote }) {
  const business = useBusiness();
  const [enquiry, setEnquiry] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [actionMode, setActionMode] = useState<"changes_requested" | "rejected" | null>(null);
  const [note, setNote] = useState("");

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

  const respond = async (
    decision: "accepted" | "rejected" | "changes_requested",
    customerNote = "",
  ) => {
    if (busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const res = await respondToPublicQuoteFn({
        data: { reference: id, decision, note: customerNote },
      });
      if (!res.ok) {
        setError(res.message);
      } else {
        setEnquiry(res.quote);
        setActionMode(null);
        setNote("");
        setNotice(
          decision === "accepted"
            ? "Quotation accepted! Our Jaipur mill team will proceed with confirming your order."
            : decision === "changes_requested"
              ? "Your revision request has been sent to our team. We will prepare an updated quotation shortly."
              : "Quotation rejected. Thank you for letting us know.",
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not record your response.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-background px-6 py-12 text-foreground">
      <div className="mx-auto max-w-2xl rounded-2xl border border-border bg-card p-6 sm:p-8 space-y-6">
        <div>
          <p className="eyebrow">
            {business.tradeName} · Bulk Quotation
            {enquiry.quotationNumber ? ` · ${enquiry.quotationNumber}` : ` · ${enquiry.id}`}
          </p>
          <h1 className="mt-3 font-display text-4xl sm:text-5xl">Your {enquiry.product} quote</h1>
          <p className="mt-3 text-sm text-muted-foreground">
            Prepared for <strong className="text-foreground">{enquiry.company}</strong>
            {enquiry.contactPerson ? ` (${enquiry.contactPerson})` : ""} · {enquiry.quantity}
            {enquiry.packagingPreference ? ` · Packaging: ${enquiry.packagingPreference}` : ""}
            {enquiry.deliveryLocation ? ` · Delivery: ${enquiry.deliveryLocation}` : ""}
          </p>
        </div>

        {/* Itemized Lines if a formal quotation has been issued */}
        {enquiry.items.length > 0 && (
          <div className="divide-y divide-border rounded-xl border border-border bg-background/60">
            {enquiry.items.map((item, idx) => (
              <div
                key={`${item.productName}-${idx}`}
                className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-xs"
              >
                <div>
                  <p className="font-semibold text-foreground">{item.productName}</p>
                  <p className="text-muted-foreground">
                    {item.quantity} {item.unit}
                    {item.packaging ? ` · ${item.packaging}` : ""} ·{" "}
                    {formatINR(item.unitPricePaise)}/{item.unit} (+
                    {(item.gstRateBps / 100).toFixed(2).replace(/\.00$/, "")}% GST)
                  </p>
                </div>
                <span className="font-semibold text-foreground tabular-nums">
                  {formatINR(item.lineTotalPaise)}
                </span>
              </div>
            ))}
          </div>
        )}

        {/* Commercial Summary */}
        <dl className="divide-y divide-border border-y border-border text-sm">
          {[
            ["Reference", enquiry.quotationNumber || enquiry.id],
            ["Product", enquiry.product],
            ["Quantity", enquiry.quantity],
            ...(enquiry.total > 0
              ? [
                  ["Goods Amount", `₹${(enquiry.unitPrice ?? 0).toLocaleString("en-IN")}`],
                  ...(enquiry.discountRupees > 0
                    ? [["Discount", `− ₹${enquiry.discountRupees.toLocaleString("en-IN")}`]]
                    : []),
                  ["GST", `₹${(enquiry.gstRupees ?? 0).toLocaleString("en-IN")}`],
                  [
                    "Transport / Freight",
                    `₹${(enquiry.transportCharge ?? 0).toLocaleString("en-IN")}`,
                  ],
                  ["Quotation Total", `₹${(enquiry.total ?? 0).toLocaleString("en-IN")}`],
                ]
              : [["Pricing Status", "Pending quotation from " + business.tradeName]]),
            ...(enquiry.validityDate ? [["Valid Until", formatDateIN(enquiry.validityDate)]] : []),
            ...(enquiry.paymentTerms ? [["Payment Terms", enquiry.paymentTerms]] : []),
          ].map(([label, value]) => (
            <div key={label} className="flex justify-between gap-4 py-3">
              <dt className="text-muted-foreground">{label}</dt>
              <dd className="text-right font-medium text-foreground">{value}</dd>
            </div>
          ))}
        </dl>

        {enquiry.notes && (
          <p className="text-xs text-muted-foreground">
            <strong className="text-foreground">Notes:</strong> {enquiry.notes}
          </p>
        )}

        {error && (
          <p className="rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-2.5 text-sm text-destructive">
            {error}
          </p>
        )}
        {notice && (
          <p className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-4 py-2.5 text-sm text-emerald-400">
            {notice}
          </p>
        )}

        {enquiry.status === "quoted" ? (
          <div className="space-y-4">
            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                disabled={busy}
                onClick={() => void respond("accepted")}
                className="inline-flex items-center gap-1.5 rounded-lg bg-gold px-5 py-2.5 text-sm font-medium text-primary-foreground shadow-gold hover:brightness-110 disabled:opacity-60 cursor-pointer"
              >
                <CheckCircle2 className="h-4 w-4" />
                Accept quotation
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setActionMode("changes_requested");
                  setNote("");
                  setError("");
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/50 bg-amber-500/10 px-5 py-2.5 text-sm font-medium text-amber-300 hover:bg-amber-500/20 cursor-pointer"
              >
                <MessageSquare className="h-4 w-4" />
                Request changes
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setActionMode("rejected");
                  setNote("");
                  setError("");
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-border px-5 py-2.5 text-sm text-muted-foreground hover:border-destructive hover:text-destructive cursor-pointer"
              >
                <XCircle className="h-4 w-4" />
                Reject quotation
              </button>
            </div>

            {actionMode && (
              <div className="rounded-xl border border-border bg-background/70 p-4 space-y-3">
                <label className="block text-xs font-medium text-foreground">
                  {actionMode === "changes_requested"
                    ? "What rate, packaging, or delivery changes would you like? *"
                    : "Reason for rejecting this quotation (optional)"}
                  <textarea
                    rows={3}
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    placeholder={
                      actionMode === "changes_requested"
                        ? "e.g. Please revise rate for 1,000L bulk order or quote 200L HDPE drums..."
                        : "e.g. Requirement postponed"
                    }
                    className="mt-1.5 w-full rounded-lg border border-input bg-card px-3 py-2 text-sm text-foreground outline-none focus:border-primary"
                  />
                </label>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={
                      busy || (actionMode === "changes_requested" && note.trim().length < 3)
                    }
                    onClick={() => void respond(actionMode, note)}
                    className="rounded-lg bg-gold px-4 py-2 text-xs font-semibold text-primary-foreground disabled:opacity-50 cursor-pointer"
                  >
                    {actionMode === "changes_requested"
                      ? "Submit Change Request"
                      : "Confirm Rejection"}
                  </button>
                  <button
                    type="button"
                    onClick={() => setActionMode(null)}
                    className="rounded-lg border border-border px-4 py-2 text-xs text-muted-foreground cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="rounded-xl border border-border bg-accent/50 p-4 text-sm space-y-1">
            <p className="font-medium capitalize text-foreground">
              Status: {enquiry.status.replace(/_/g, " ")}
            </p>
            <p className="text-xs text-muted-foreground">
              {enquiry.status === "accepted"
                ? "Your acceptance has been recorded. Our Jaipur mill team will confirm dispatch details."
                : enquiry.status === "changes_requested"
                  ? `Revision requested${enquiry.customerChangeNote ? `: "${enquiry.customerChangeNote}"` : ""}. Our team is preparing an updated quotation for you.`
                  : enquiry.status === "new"
                    ? "Our team has received your bulk quote request and is preparing your formal quotation."
                    : "This quotation was closed. Contact us anytime if you would like a fresh quote."}
            </p>
          </div>
        )}

        {/* Previous Quotations Issued for This Request */}
        {enquiry.history.length > 1 && (
          <div className="border-t border-border pt-4 space-y-2">
            <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Quotation Revision History ({enquiry.history.length})
            </p>
            <div className="space-y-1.5">
              {enquiry.history.map((h) => (
                <div
                  key={h.quotationNumber}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-background/50 px-3 py-2 text-xs"
                >
                  <div>
                    <span className="font-mono font-semibold text-primary">
                      {h.quotationNumber}
                    </span>
                    <span className="text-muted-foreground">
                      {" "}
                      · {formatDateIN(h.createdAt)} · {formatINR(h.totalPaise)}
                    </span>
                  </div>
                  <span className="text-muted-foreground">{h.status}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        <Link to="/" className="inline-flex text-sm text-primary hover:underline">
          ← Visit Prime Fresh website
        </Link>
      </div>
    </div>
  );
}
