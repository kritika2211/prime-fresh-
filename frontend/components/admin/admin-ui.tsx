import type { ReactNode } from "react";
import { AlertCircle, CheckCircle2, Loader2 } from "lucide-react";

export const adminInput =
  "w-full rounded-lg border border-input bg-background px-3.5 py-2 text-sm text-foreground placeholder:text-muted-foreground/60 outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/15";

export const adminBtnPrimary =
  "inline-flex items-center justify-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground shadow-sm transition hover:brightness-105 disabled:opacity-50";

export const adminBtnSecondary =
  "inline-flex items-center justify-center gap-1.5 rounded-lg border border-border bg-card px-3.5 py-2 text-sm font-medium text-foreground transition hover:border-primary/50 hover:bg-secondary/60 disabled:opacity-50";

export const adminBtnDanger =
  "inline-flex items-center justify-center gap-1.5 rounded-lg border border-destructive/30 bg-destructive/10 px-3.5 py-2 text-sm font-medium text-destructive transition hover:bg-destructive hover:text-destructive-foreground disabled:opacity-50";

const STATUS_STYLES: Record<string, string> = {
  New: "bg-amber-500/15 text-amber-300 border-amber-500/25",
  Contacted: "bg-sky-500/15 text-sky-300 border-sky-500/25",
  "Requirement Confirmed": "bg-indigo-500/15 text-indigo-300 border-indigo-500/25",
  "Quotation Sent": "bg-purple-500/15 text-purple-300 border-purple-500/25",
  Negotiation: "bg-orange-500/15 text-orange-300 border-orange-500/25",
  Won: "bg-emerald-500/15 text-emerald-300 border-emerald-500/25",
  Lost: "bg-rose-500/15 text-rose-300 border-rose-500/25",
  Draft: "bg-zinc-500/15 text-zinc-300 border-zinc-500/25",
  Sent: "bg-sky-500/15 text-sky-300 border-sky-500/25",
  Accepted: "bg-emerald-500/15 text-emerald-300 border-emerald-500/25",
  Rejected: "bg-rose-500/15 text-rose-300 border-rose-500/25",
  Expired: "bg-zinc-500/15 text-zinc-400 border-zinc-500/25",
  Pending: "bg-amber-500/15 text-amber-300 border-amber-500/25",
  Confirmed: "bg-sky-500/15 text-sky-300 border-sky-500/25",
  Processing: "bg-indigo-500/15 text-indigo-300 border-indigo-500/25",
  "Ready for Dispatch": "bg-purple-500/15 text-purple-300 border-purple-500/25",
  Dispatched: "bg-teal-500/15 text-teal-300 border-teal-500/25",
  "In Transit": "bg-teal-500/15 text-teal-300 border-teal-500/25",
  Scheduled: "bg-sky-500/15 text-sky-300 border-sky-500/25",
  Delivered: "bg-emerald-500/15 text-emerald-300 border-emerald-500/25",
  Completed: "bg-emerald-500/15 text-emerald-300 border-emerald-500/25",
  Cancelled: "bg-rose-500/15 text-rose-300 border-rose-500/25",
  Unpaid: "bg-rose-500/15 text-rose-300 border-rose-500/25",
  Partial: "bg-amber-500/15 text-amber-300 border-amber-500/25",
  Paid: "bg-emerald-500/15 text-emerald-300 border-emerald-500/25",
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

export function StatusBadge({ status }: { status: string }) {
  const cls = STATUS_STYLES[status] ?? "bg-secondary text-foreground border-border";
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium whitespace-nowrap ${cls}`}
    >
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
      className={`mb-6 flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-sm ${
        type === "error"
          ? "border-destructive/30 bg-destructive/10 text-destructive"
          : "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
      }`}
    >
      <div className="flex items-center gap-2.5">
        {type === "error" ? (
          <AlertCircle className="h-4 w-4 shrink-0" />
        ) : (
          <CheckCircle2 className="h-4 w-4 shrink-0" />
        )}
        <span>{message}</span>
      </div>
      {onDismiss && (
        <button type="button" onClick={onDismiss} className="text-xs font-semibold underline">
          Dismiss
        </button>
      )}
    </div>
  );
}

export function AdminLoading({ label = "Loading data…" }: { label?: string }) {
  return (
    <div className="flex items-center justify-center gap-2.5 rounded-2xl border border-border bg-card/70 p-14 text-sm text-muted-foreground">
      <Loader2 className="h-4 w-4 animate-spin text-primary" />
      <span>{label}</span>
    </div>
  );
}

export function AdminEmpty({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="rounded-2xl border border-dashed border-border bg-card/50 px-8 py-12 text-center">
      <h3 className="text-base font-semibold text-foreground">{title}</h3>
      <p className="mx-auto mt-1.5 max-w-md text-sm text-muted-foreground">{description}</p>
      {action && <div className="mt-5">{action}</div>}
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
