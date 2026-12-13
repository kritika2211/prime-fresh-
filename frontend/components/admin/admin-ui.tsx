import type { ReactNode } from "react";
import { AlertCircle, CheckCircle2, Loader2, X } from "lucide-react";

export const adminCard =
  "admin-card rounded-xl";

export const adminInput =
  "w-full rounded-lg border border-input bg-[#0F0E0C] px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground/50 outline-none transition duration-150 hover:border-white/20 focus:border-primary/70 focus:ring-2 focus:ring-primary/20";

export const adminBtnPrimary =
  "inline-flex items-center justify-center gap-1.5 rounded-lg bg-primary px-3.5 py-2 text-[13px] font-semibold text-primary-foreground shadow-[inset_0_1px_0_rgba(255,255,255,0.28),0_1px_2px_rgba(0,0,0,0.4)] transition duration-150 hover:brightness-105 active:scale-[0.98] disabled:pointer-events-none disabled:opacity-50 cursor-pointer";

export const adminBtnSecondary =
  "inline-flex items-center justify-center gap-1.5 rounded-lg border border-white/[0.1] bg-white/[0.04] px-3 py-2 text-[13px] font-medium text-foreground shadow-[inset_0_1px_0_rgba(255,255,255,0.04)] transition duration-150 hover:border-white/[0.18] hover:bg-white/[0.08] active:scale-[0.98] disabled:pointer-events-none disabled:opacity-50 cursor-pointer";

export const adminBtnDanger =
  "inline-flex items-center justify-center gap-1.5 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-[13px] font-medium text-rose-300 transition duration-150 hover:bg-rose-500 hover:text-white active:scale-[0.98] disabled:pointer-events-none disabled:opacity-50 cursor-pointer";

const STATUS_META: Record<string, { pill: string; dot: string }> = {
  New: {
    pill: "bg-amber-500/12 text-amber-200 border-amber-400/25",
    dot: "bg-amber-400",
  },
  Contacted: {
    pill: "bg-sky-500/12 text-sky-200 border-sky-400/25",
    dot: "bg-sky-400",
  },
  "Requirement Confirmed": {
    pill: "bg-indigo-500/12 text-indigo-200 border-indigo-400/25",
    dot: "bg-indigo-400",
  },
  "Quotation Sent": {
    pill: "bg-purple-500/12 text-purple-200 border-purple-400/25",
    dot: "bg-purple-400",
  },
  Negotiation: {
    pill: "bg-orange-500/12 text-orange-200 border-orange-400/25",
    dot: "bg-orange-400",
  },
  Won: {
    pill: "bg-emerald-500/12 text-emerald-200 border-emerald-400/25",
    dot: "bg-emerald-400",
  },
  Lost: {
    pill: "bg-rose-500/12 text-rose-200 border-rose-400/25",
    dot: "bg-rose-400",
  },
  Draft: {
    pill: "bg-zinc-500/15 text-zinc-300 border-zinc-400/20",
    dot: "bg-zinc-400",
  },
  Sent: {
    pill: "bg-sky-500/12 text-sky-200 border-sky-400/25",
    dot: "bg-sky-400",
  },
  Accepted: {
    pill: "bg-emerald-500/12 text-emerald-200 border-emerald-400/25",
    dot: "bg-emerald-400",
  },
  Rejected: {
    pill: "bg-rose-500/12 text-rose-200 border-rose-400/25",
    dot: "bg-rose-400",
  },
  Expired: {
    pill: "bg-zinc-500/15 text-zinc-400 border-zinc-400/20",
    dot: "bg-zinc-500",
  },
  "Request Received": {
    pill: "bg-amber-500/12 text-amber-200 border-amber-400/25",
    dot: "bg-amber-400",
  },
  "Under Review": {
    pill: "bg-sky-500/12 text-sky-200 border-sky-400/25",
    dot: "bg-sky-400",
  },
  "Price Confirmation Pending": {
    pill: "bg-orange-500/12 text-orange-200 border-orange-400/25",
    dot: "bg-orange-400",
  },
  "Awaiting Customer Confirmation": {
    pill: "bg-primary/15 text-primary border-primary/35",
    dot: "bg-primary",
  },
  Pending: {
    pill: "bg-amber-500/12 text-amber-200 border-amber-400/25",
    dot: "bg-amber-400",
  },
  Confirmed: {
    pill: "bg-sky-500/12 text-sky-200 border-sky-400/25",
    dot: "bg-sky-400",
  },
  Processing: {
    pill: "bg-indigo-500/12 text-indigo-200 border-indigo-400/25",
    dot: "bg-indigo-400",
  },
  "Ready for Dispatch": {
    pill: "bg-purple-500/12 text-purple-200 border-purple-400/25",
    dot: "bg-purple-400",
  },
  Dispatched: {
    pill: "bg-teal-500/12 text-teal-200 border-teal-400/25",
    dot: "bg-teal-400",
  },
  "In Transit": {
    pill: "bg-teal-500/12 text-teal-200 border-teal-400/25",
    dot: "bg-teal-400",
  },
  Scheduled: {
    pill: "bg-sky-500/12 text-sky-200 border-sky-400/25",
    dot: "bg-sky-400",
  },
  Delivered: {
    pill: "bg-emerald-500/12 text-emerald-200 border-emerald-400/25",
    dot: "bg-emerald-400",
  },
  Completed: {
    pill: "bg-emerald-500/12 text-emerald-200 border-emerald-400/25",
    dot: "bg-emerald-400",
  },
  Cancelled: {
    pill: "bg-rose-500/12 text-rose-200 border-rose-400/25",
    dot: "bg-rose-400",
  },
  Unpaid: {
    pill: "bg-rose-500/12 text-rose-200 border-rose-400/25",
    dot: "bg-rose-400",
  },
  Partial: {
    pill: "bg-amber-500/12 text-amber-200 border-amber-400/25",
    dot: "bg-amber-400",
  },
  Paid: {
    pill: "bg-emerald-500/12 text-emerald-200 border-emerald-400/25",
    dot: "bg-emerald-400",
  },
};

const STATUS_LABELS: Record<string, string> = {
  New: "Waiting for Reply",
  "Requirement Confirmed": "Confirmed",
  "Quotation Sent": "Quote Sent",
  Won: "Converted",
  Lost: "Closed",
  "Ready for Dispatch": "Ready to Send",
  Dispatched: "Out for Delivery",
  Delivered: "Completed",
  Unpaid: "Payment Pending",
  Partial: "Partially Paid",
  Paid: "Paid",
};

export function formatStatusLabel(status: string): string {
  return STATUS_LABELS[status] ?? status;
}

export function cleanAlertText(text: string): string {
  return text
    .replace(/\bNew RFQ\b/g, "New Enquiry")
    .replace(/\bWebsite RFQ\b/g, "Website Enquiry")
    .replace(/\s+for\s+To be confirmed\.?$/i, "")
    .trim();
}

export function StatusBadge({ status }: { status: string }) {
  const meta = STATUS_META[status] ?? {
    pill: "bg-white/[0.06] text-foreground border-white/[0.12]",
    dot: "bg-muted-foreground",
  };
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium tracking-wide whitespace-nowrap ${meta.pill}`}
    >
      <span aria-hidden="true" className={`h-1.5 w-1.5 shrink-0 rounded-full ${meta.dot}`} />
      {formatStatusLabel(status)}
    </span>
  );
}

export function AdminAlert({
  type,
  message,
  onDismiss,
}: {
  type: "success" | "error";
  message: string;
  onDismiss?: () => void;
}) {
  if (!message) return null;
  return (
    <div
      role={type === "error" ? "alert" : "status"}
      className={`mb-5 flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-[13px] ${
        type === "error"
          ? "border-rose-500/30 bg-rose-500/10 text-rose-200"
          : "border-emerald-500/30 bg-emerald-500/10 text-emerald-200"
      }`}
    >
      <div className="flex items-center gap-2.5">
        {type === "error" ? (
          <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" />
        ) : (
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
        )}
        <span className="font-medium">{message}</span>
      </div>
      {onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss message"
          className="rounded-md p-1 opacity-75 transition hover:bg-white/10 hover:opacity-100"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      )}
    </div>
  );
}

export function AdminLoading({ label = "Loading data…" }: { label?: string }) {
  return (
    <div className="admin-card flex flex-col items-center justify-center gap-3 rounded-xl py-16 text-[13px] text-muted-foreground">
      <div className="flex h-9 w-9 items-center justify-center rounded-full border border-primary/25 bg-primary/10">
        <Loader2 className="h-4 w-4 animate-spin text-primary" />
      </div>
      <span>{label}</span>
    </div>
  );
}

export function AdminEmpty({
  title,
  description,
  action,
  icon,
}: {
  title: string;
  description: string;
  action?: ReactNode;
  icon?: ReactNode;
}) {
  return (
    <div className="rounded-xl border border-dashed border-white/[0.12] bg-white/[0.015] px-6 py-10 text-center">
      {icon && (
        <div className="mx-auto mb-3 flex h-10 w-10 items-center justify-center rounded-xl border border-white/[0.08] bg-white/[0.04] text-muted-foreground">
          {icon}
        </div>
      )}
      <h3 className="text-sm font-semibold text-foreground">{title}</h3>
      <p className="mx-auto mt-1 max-w-md text-xs leading-relaxed text-muted-foreground">
        {description}
      </p>
      {action && <div className="mt-4 flex justify-center">{action}</div>}
    </div>
  );
}

export function downloadBase64File(base64: string, fileName: string, mimeType: string) {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  const blob = new Blob([bytes], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function downloadCsvFile(csvContent: string, fileName: string) {
  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || "");
      resolve(result.includes(",") ? result.split(",").pop()! : result);
    };
    reader.onerror = () => reject(new Error("Could not read selected file."));
    reader.readAsDataURL(file);
  });
}
