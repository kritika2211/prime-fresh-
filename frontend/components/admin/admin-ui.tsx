import type { ReactNode } from "react";
import { AlertCircle, CheckCircle2, ChevronDown, Loader2, X } from "lucide-react";
import { ORDER_STATUSES, type OrderStatus } from "@backend/models/types";

export const adminCard = "admin-card rounded-2xl";

export const adminInput =
  "w-full min-w-0 min-h-11 lg:min-h-9 rounded-xl border border-input bg-[#0D0C0A] px-3.5 py-2.5 lg:py-2 text-base lg:text-sm text-foreground placeholder:text-muted-foreground/55 outline-none transition duration-150 hover:border-white/20 focus:border-primary/70 focus:ring-2 focus:ring-primary/20";

export const adminBtnPrimary =
  "inline-flex max-w-full min-h-11 lg:min-h-9 items-center justify-center gap-1.5 rounded-xl bg-primary px-4 py-2.5 lg:py-2 text-center text-sm lg:text-[13px] leading-tight font-semibold text-primary-foreground shadow-[inset_0_1px_0_rgba(255,255,255,0.28),0_1px_2px_rgba(0,0,0,0.4)] transition duration-150 hover:brightness-105 active:scale-[0.98] disabled:pointer-events-none disabled:opacity-50 cursor-pointer [&>svg]:shrink-0";

export const adminBtnSecondary =
  "inline-flex max-w-full min-h-11 lg:min-h-9 items-center justify-center gap-1.5 rounded-xl border border-white/[0.1] bg-white/[0.045] px-3.5 py-2.5 lg:py-2 text-center text-sm lg:text-[13px] leading-tight font-medium text-foreground transition duration-150 hover:border-white/[0.18] hover:bg-white/[0.08] active:scale-[0.98] disabled:pointer-events-none disabled:opacity-50 cursor-pointer [&>svg]:shrink-0";

export const adminBtnCompact =
  "inline-flex max-w-full min-h-10 lg:min-h-8 items-center justify-center gap-1.5 rounded-xl border border-white/[0.1] bg-white/[0.045] px-3 py-1.5 text-center text-[13px] leading-tight font-medium text-foreground transition duration-150 hover:border-white/[0.18] hover:bg-white/[0.08] active:scale-[0.98] disabled:pointer-events-none disabled:opacity-50 cursor-pointer [&>svg]:shrink-0";

export const adminBtnDanger =
  "inline-flex max-w-full min-h-11 lg:min-h-9 items-center justify-center gap-1.5 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 lg:py-2 text-center text-sm lg:text-[13px] leading-tight font-medium text-rose-300 transition duration-150 hover:bg-rose-500 hover:text-white active:scale-[0.98] disabled:pointer-events-none disabled:opacity-50 cursor-pointer [&>svg]:shrink-0";

// Calm 4-tone semantic status system:
// 1. Gold/Amber = Needs Action / Pending
// 2. Sky/Gold Neutral = In Progress
// 3. Emerald = Completed / Paid / Healthy
// 4. Zinc / Soft Rose = Draft / Closed / Alert
const TONE_ACTION = {
  pill: "bg-amber-500/12 text-amber-200 border-amber-400/30",
  dot: "bg-amber-400",
};
const TONE_PROGRESS = {
  pill: "bg-sky-500/12 text-sky-200 border-sky-400/25",
  dot: "bg-sky-400",
};
const TONE_DONE = {
  pill: "bg-emerald-500/12 text-emerald-200 border-emerald-400/25",
  dot: "bg-emerald-400",
};
const TONE_MUTED = {
  pill: "bg-zinc-500/15 text-zinc-300 border-zinc-400/20",
  dot: "bg-zinc-400",
};
const TONE_CLOSED = {
  pill: "bg-rose-500/12 text-rose-200 border-rose-400/25",
  dot: "bg-rose-400",
};

const STATUS_META: Record<string, { pill: string; dot: string }> = {
  New: TONE_ACTION,
  Contacted: TONE_PROGRESS,
  "Requirement Confirmed": TONE_PROGRESS,
  "Quotation Sent": TONE_PROGRESS,
  Negotiation: TONE_ACTION,
  Won: TONE_DONE,
  Lost: TONE_CLOSED,
  Draft: TONE_MUTED,
  Sent: TONE_PROGRESS,
  Accepted: TONE_DONE,
  Rejected: TONE_CLOSED,
  Expired: TONE_MUTED,
  "Request Received": TONE_ACTION,
  "Under Review": TONE_ACTION,
  "Price Confirmation Pending": TONE_ACTION,
  "Awaiting Customer Confirmation": TONE_PROGRESS,
  Pending: TONE_ACTION,
  Confirmed: TONE_PROGRESS,
  Processing: TONE_PROGRESS,
  "Ready for Dispatch": TONE_PROGRESS,
  Dispatched: TONE_PROGRESS,
  "In Transit": TONE_PROGRESS,
  Scheduled: TONE_PROGRESS,
  Delivered: TONE_DONE,
  Completed: TONE_DONE,
  Cancelled: TONE_CLOSED,
  Unpaid: TONE_CLOSED,
  Partial: TONE_ACTION,
  Paid: TONE_DONE,
};

const STATUS_LABELS: Record<string, string> = {
  New: "New",
  "Requirement Confirmed": "Confirmed",
  "Quotation Sent": "Quote Sent",
  Negotiation: "Negotiating",
  Won: "Converted",
  Lost: "Closed",
  "Request Received": "New Order",
  "Under Review": "Reviewing",
  "Price Confirmation Pending": "Needs Quote",
  "Awaiting Customer Confirmation": "Quote Sent",
  Processing: "Preparing",
  "Ready for Dispatch": "Ready to Send",
  Dispatched: "On the Way",
  "In Transit": "On the Way",
  Delivered: "Completed",
  Unpaid: "Unpaid",
  Partial: "Part Paid",
  Paid: "Paid",
};

export function formatStatusLabel(status: string): string {
  return STATUS_LABELS[status] ?? status;
}

const ACTION_LABELS: Record<string, string> = {
  order_created: "Order received",
  manual_order_created: "Order created",
  direct_wholesale_order_confirmed: "Direct order confirmed",
  quotation_sent: "Price quote sent",
  quotation_revised: "Revised quote sent",
  quotation_accepted: "Buyer accepted quote",
  quotation_rejected: "Buyer declined quote",
  quotation_changes_requested: "Buyer requested quote changes",
  order_accepted: "Order accepted",
  order_ignored: "Order ignored",
  order_reviewed: "Order reviewed",
  pricing_updated: "Rates updated",
  order_updated: "Order updated",
  status_updated: "Status updated",
  payment_recorded: "Payment recorded",
  dispatch_created: "Dispatch created",
  dispatch_updated: "Delivery updated",
  delivery_confirmed: "Delivery confirmed",
  enquiry_created: "Enquiry received",
  enquiry_updated: "Enquiry updated",
  customer_created: "Customer added",
  customer_updated: "Customer updated",
  customer_archived: "Customer archived",
  product_saved: "Product saved",
  product_updated: "Product updated",
  product_deleted: "Product removed",
  stock_movement: "Stock updated",
  settings_updated: "Business settings saved",
  invoice_created: "GST invoice created",
  expense_created: "Expense recorded",
  purchase_created: "Purchase recorded",
  production_batch_created: "Production batch recorded",
};

export function humanizeActionLabel(raw: string): string {
  const key = raw.trim().toLowerCase();
  if (ACTION_LABELS[key]) return ACTION_LABELS[key]!;
  const cleaned = raw.replace(/[_-]+/g, " ").trim();
  return cleaned ? cleaned.charAt(0).toUpperCase() + cleaned.slice(1) : raw;
}

const TERMINAL_ORDER_STATUSES = new Set<OrderStatus>(["Delivered", "Cancelled"]);
const PRE_CONFIRM_ORDER_STATUSES = new Set<OrderStatus>([
  "Request Received",
  "Under Review",
  "Price Confirmation Pending",
  "Awaiting Customer Confirmation",
  "Pending",
]);
const FULFILLMENT_ORDER_STATUSES = new Set<OrderStatus>([
  "Processing",
  "Ready for Dispatch",
  "Dispatched",
  "Delivered",
]);

export function getValidNextOrderStatuses(
  currentStatus: OrderStatus,
  hasCustomerApproval: boolean,
): OrderStatus[] {
  if (TERMINAL_ORDER_STATUSES.has(currentStatus)) return [];
  if (PRE_CONFIRM_ORDER_STATUSES.has(currentStatus)) {
    return ORDER_STATUSES.filter((candidate) => {
      if (candidate === currentStatus) return false;
      if (FULFILLMENT_ORDER_STATUSES.has(candidate)) return false;
      if (candidate === "Confirmed" && !hasCustomerApproval) return false;
      return true;
    });
  }
  return ORDER_STATUSES.filter((candidate) => candidate !== currentStatus);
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
      className={`inline-flex max-w-full items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-left text-xs leading-tight font-semibold tracking-wide whitespace-normal sm:whitespace-nowrap ${meta.pill}`}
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
      className={`mb-3.5 flex items-center justify-between gap-2.5 rounded-xl border px-3.5 py-3 text-[13px] lg:mb-5 lg:gap-3 lg:px-4 ${
        type === "error"
          ? "border-rose-500/30 bg-rose-500/10 text-rose-200"
          : "border-emerald-500/30 bg-emerald-500/10 text-emerald-200"
      }`}
    >
      <div className="flex min-w-0 items-start sm:items-center gap-2.5">
        {type === "error" ? (
          <AlertCircle className="mt-0.5 sm:mt-0 h-4 w-4 shrink-0 text-rose-400" />
        ) : (
          <CheckCircle2 className="mt-0.5 sm:mt-0 h-4 w-4 shrink-0 text-emerald-400" />
        )}
        <span className="min-w-0 font-medium break-words">{message}</span>
      </div>
      {onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss message"
          className="shrink-0 rounded-lg p-1.5 opacity-75 transition hover:bg-white/10 hover:opacity-100 cursor-pointer"
        >
          <X className="h-4 w-4" />
        </button>
      )}
    </div>
  );
}

export function AdminLoading({ label = "Loading…" }: { label?: string }) {
  return (
    <div className="admin-card flex flex-col items-center justify-center gap-3 rounded-2xl py-12 text-sm text-muted-foreground">
      <div className="flex h-10 w-10 items-center justify-center rounded-full border border-primary/25 bg-primary/10">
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
    <div className="rounded-2xl border border-dashed border-white/[0.12] bg-white/[0.015] px-4 py-9 lg:px-6 lg:py-10 text-center">
      {icon && (
        <div className="mx-auto mb-3 flex h-10 w-10 items-center justify-center rounded-xl border border-white/[0.08] bg-white/[0.04] text-muted-foreground">
          {icon}
        </div>
      )}
      <h3 className="text-[15px] font-semibold text-foreground">{title}</h3>
      <p className="mx-auto mt-1 max-w-md text-[13px] leading-relaxed text-muted-foreground">
        {description}
      </p>
      {action && <div className="mt-4 flex justify-center">{action}</div>}
    </div>
  );
}

export function AdminSegmentedTabs<T extends string>({
  tabs,
  active,
  onChange,
  ariaLabel,
  variant = "segmented",
  columns,
}: {
  tabs: { key: T; label: string; count?: number; highlight?: boolean }[];
  active: T;
  onChange: (key: T) => void;
  ariaLabel?: string;
  variant?: "segmented" | "chips";
  columns?: 2 | 3;
}) {
  if (variant === "chips") {
    return (
      <div
        role="tablist"
        aria-label={ariaLabel}
        className="flex flex-wrap items-center gap-1.5 max-w-full"
      >
        {tabs.map((tab) => {
          const isActive = tab.key === active;
          return (
            <button
              key={tab.key}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => onChange(tab.key)}
              className={`inline-flex min-h-9 items-center justify-center gap-1.5 rounded-full border px-3.5 py-1.5 text-[13px] font-semibold leading-tight transition cursor-pointer ${
                isActive
                  ? "border-primary/45 bg-primary/18 text-primary"
                  : "border-white/[0.09] bg-card text-muted-foreground hover:border-white/[0.16] hover:text-foreground"
              }`}
            >
              <span>{tab.label}</span>
              {tab.count !== undefined && tab.count > 0 && (
                <span
                  className={`rounded-full px-1.5 py-0.5 text-[11px] font-semibold tabular-nums leading-none ${
                    tab.highlight || isActive
                      ? "bg-primary/20 text-primary"
                      : "bg-white/[0.08] text-muted-foreground"
                  }`}
                >
                  {tab.count}
                </span>
              )}
            </button>
          );
        })}
      </div>
    );
  }

  const allShort = tabs.every((t) => t.label.length <= 10 && !(t.count && t.count > 0));
  const resolvedCols: 2 | 3 =
    columns ?? (tabs.length === 6 || (tabs.length === 3 && allShort) ? 3 : 2);
  const mobileGridClass =
    tabs.length <= 1
      ? "grid-cols-1"
      : resolvedCols === 3
        ? "grid-cols-3"
        : "grid-cols-2";
  const spanFirstOnMobile = resolvedCols === 2 && tabs.length >= 3 && tabs.length % 2 === 1;

  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className={`grid ${mobileGridClass} gap-1 w-full rounded-xl border border-white/[0.08] bg-white/[0.03] p-1 lg:inline-flex lg:w-auto lg:flex-wrap lg:items-center`}
    >
      {tabs.map((tab, index) => {
        const isActive = tab.key === active;
        const isFullRowHero = spanFirstOnMobile && index === 0;
        return (
          <button
            key={tab.key}
            type="button"
            role="tab"
            aria-selected={isActive}
            onClick={() => onChange(tab.key)}
            className={`inline-flex min-h-10 lg:min-h-9 min-w-0 items-center justify-center gap-1.5 rounded-lg px-2.5 lg:px-3.5 py-2 text-center text-[13px] font-semibold leading-tight transition cursor-pointer ${
              isFullRowHero ? "col-span-2 lg:col-span-1" : ""
            } ${
              isActive
                ? "bg-primary/20 text-primary shadow-[inset_0_0_0_1px_oklch(80%_0.145_78/0.4)]"
                : "text-muted-foreground hover:bg-white/[0.05] hover:text-foreground"
            }`}
          >
            <span className="truncate">{tab.label}</span>
            {tab.count !== undefined && tab.count > 0 && (
              <span
                className={`shrink-0 rounded-full px-1.5 py-0.5 text-[11px] font-semibold tabular-nums leading-none ${
                  tab.highlight
                    ? "bg-primary/25 text-primary"
                    : isActive
                      ? "bg-primary/20 text-primary"
                      : "bg-white/[0.08] text-muted-foreground"
                }`}
              >
                {tab.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

export function AdminExpandable({
  title,
  badge,
  defaultOpen = false,
  className = "",
  children,
}: {
  title: ReactNode;
  badge?: ReactNode;
  defaultOpen?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <details
      open={defaultOpen}
      className={`admin-details admin-card rounded-2xl p-4 ${className}`}
    >
      <summary className="flex min-h-8 cursor-pointer items-center justify-between gap-2 text-sm font-semibold text-foreground select-none">
        <span className="flex min-w-0 items-center gap-2">{title}</span>
        <span className="flex shrink-0 items-center gap-2">
          {badge !== undefined && badge !== null && badge !== "" && (
            <span className="rounded-full bg-white/[0.07] px-2 py-0.5 text-xs font-medium text-muted-foreground tabular-nums">
              {badge}
            </span>
          )}
          <ChevronDown className="admin-chevron h-4 w-4 text-muted-foreground transition-transform duration-150" />
        </span>
      </summary>
      <div className="mt-3.5 border-t border-border/70 pt-3.5">{children}</div>
    </details>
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
