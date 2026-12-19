import { Check, XCircle } from "lucide-react";

const TRACKER_STEPS = [
  { key: "received", label: "Order Received", shortLabel: "Received" },
  { key: "confirmed", label: "Confirmed", shortLabel: "Confirmed" },
  { key: "processing", label: "Processing", shortLabel: "Processing" },
  { key: "dispatched", label: "Dispatched", shortLabel: "Dispatched" },
  { key: "delivered", label: "Delivered", shortLabel: "Delivered" },
] as const;

export function getOrderProgressStepIndex(status: string): number {
  switch (status) {
    case "Delivered":
    case "Completed":
      return 4;
    case "Dispatched":
    case "In Transit":
      return 3;
    case "Processing":
    case "Ready for Dispatch":
      return 2;
    case "Confirmed":
      return 1;
    case "Request Received":
    case "Pending":
    case "Under Review":
    case "Price Confirmation Pending":
    case "Awaiting Customer Confirmation":
    default:
      return 0;
  }
}

export function OrderProgressTracker({ status }: { status: string }) {
  if (status === "Cancelled") {
    return (
      <div
        role="status"
        aria-label="Order Cancelled"
        className="flex items-center gap-1.5 rounded-md border border-rose-500/30 bg-rose-500/10 px-2.5 py-1.5 text-[11px] font-medium text-rose-300"
      >
        <XCircle className="h-3.5 w-3.5 shrink-0" />
        <span>Order cancelled</span>
      </div>
    );
  }

  const activeIdx = getOrderProgressStepIndex(status);

  return (
    <div
      aria-label={`Order progress: ${TRACKER_STEPS[activeIdx]?.label ?? status}`}
      className="w-full py-0.5"
    >
      <ol className="grid grid-cols-5 gap-0.5">
        {TRACKER_STEPS.map((step, idx) => {
          const isCompleted = idx < activeIdx;
          const isCurrent = idx === activeIdx;
          const isDoneOrCurrent = idx <= activeIdx;

          return (
            <li key={step.key} className="relative flex flex-col items-center text-center min-w-0">
              {idx > 0 && (
                <span
                  aria-hidden="true"
                  className={`absolute top-2 right-1/2 h-px w-full -translate-y-1/2 ${
                    isDoneOrCurrent ? "bg-primary" : "bg-border"
                  }`}
                />
              )}
              <span
                className={`relative z-10 flex h-4 w-4 items-center justify-center rounded-full border text-[9px] font-bold transition ${
                  isCompleted
                    ? "border-primary bg-primary text-primary-foreground"
                    : isCurrent
                      ? "border-primary bg-primary/20 text-primary ring-2 ring-primary/25"
                      : "border-border bg-background text-muted-foreground"
                }`}
              >
                {isCompleted ? <Check className="h-2.5 w-2.5 stroke-[2.5]" /> : idx + 1}
              </span>
              <span
                className={`mt-1 w-full truncate text-[10px] leading-tight ${
                  isDoneOrCurrent ? "font-medium text-foreground" : "text-muted-foreground/75"
                }`}
              >
                <span className="sm:hidden">{step.shortLabel}</span>
                <span className="hidden sm:inline">{step.label}</span>
              </span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
