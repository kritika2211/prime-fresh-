import { useEffect, useState } from "react";
import {
  AlertTriangle,
  ChevronRight,
  ClipboardList,
  Inbox,
  IndianRupee,
  Warehouse,
} from "lucide-react";
import {
  fetchAdminEnquiries,
  fetchAdminInventory,
  fetchAdminOrders,
} from "@backend/routes/admin.routes";
import {
  MODULE_REQUIRED_PERMISSION,
  hasPermission,
  type AdminModuleKey,
} from "@backend/middlewares/rbac";
import { formatINR, type StaffPrincipal } from "@backend/models/types";
import { AdminAlert, AdminLoading } from "./admin-ui";

export type DashboardNavDestination =
  | AdminModuleKey
  | "money"
  | "order_history"
  | "purchases"
  | "production"
  | "suppliers";

export type DashboardFocusTarget = {
  enquiryId?: string;
  enquiryStatus?: string;
  orderId?: string;
  stockItemName?: string;
  reportSection?: "payments";
  openForm?: boolean;
  preselectOrderId?: string;
};

type EnquiryRow = Extract<
  Awaited<ReturnType<typeof fetchAdminEnquiries>>,
  { ok: true }
>["data"]["rows"][number];

type OrderRow = Extract<
  Awaited<ReturnType<typeof fetchAdminOrders>>,
  { ok: true }
>["data"][number];

type InventoryData = Extract<
  Awaited<ReturnType<typeof fetchAdminInventory>>,
  { ok: true }
>["data"];

function formatDashboardINR(paise: number): string {
  const rupees = (paise || 0) / 100;
  const hasDecimals = Math.round(paise || 0) % 100 !== 0;
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: hasDecimals ? 2 : 0,
    maximumFractionDigits: hasDecimals ? 2 : 0,
  }).format(rupees);
}

function currencySizeClass(formatted: string): string {
  if (formatted.length > 12) return "text-sm sm:text-base lg:text-lg";
  if (formatted.length > 9) return "text-base sm:text-lg lg:text-xl";
  return "text-lg sm:text-xl lg:text-2xl";
}

function formatTotalStockSummary(items: InventoryData["items"]): { value: string; unitLabel: string } {
  if (items.length === 0) return { value: "0", unitLabel: "items" };
  let totalLitres = 0;
  let totalKg = 0;
  let otherCount = 0;
  for (const item of items) {
    const qty = Math.max(0, item.netAvailableQuantity);
    const u = item.unit.toLowerCase();
    if (u === "litres" || u === "litre" || u === "l") {
      totalLitres += qty;
    } else if (u === "kg" || u === "kilograms") {
      totalKg += qty;
    } else if (u === "tonnes" || u === "tonne") {
      totalKg += qty * 1000;
    } else {
      otherCount += 1;
    }
  }
  const fmt = (n: number) =>
    n >= 1000
      ? `${new Intl.NumberFormat("en-IN", { maximumFractionDigits: 1 }).format(n)}`
      : `${new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 }).format(n)}`;

  if (totalLitres > 0 && totalKg === 0 && otherCount === 0) {
    return { value: fmt(totalLitres), unitLabel: "L" };
  }
  if (totalKg > 0 && totalLitres === 0 && otherCount === 0) {
    return { value: fmt(totalKg), unitLabel: "kg" };
  }
  return { value: String(items.length), unitLabel: items.length === 1 ? "item" : "items" };
}

function orderActionLabel(order: OrderRow): { reason: string; cta: string } {
  if (!order.intake_decision) {
    return { reason: "New order to accept", cta: "Review" };
  }
  const latestRev = order.revisions?.[0];
  if (latestRev?.status === "Changes Requested") {
    return { reason: "Buyer asked for revised quote", cta: "Revise" };
  }
  if (
    !order.pricing_confirmed ||
    order.status === "Pending" ||
    order.status === "Request Received" ||
    order.status === "Under Review" ||
    order.status === "Price Confirmation Pending"
  ) {
    return { reason: "Needs price quote", cta: "Quote" };
  }
  if (order.status === "Awaiting Customer Confirmation") {
    return { reason: "Waiting for buyer approval", cta: "View" };
  }
  if (order.status === "Ready for Dispatch") {
    return { reason: "Ready to dispatch", cta: "Dispatch" };
  }
  return { reason: "Ready to prepare", cta: "Open" };
}

export function DashboardModule({
  principal,
  onNavigate,
}: {
  principal: StaffPrincipal;
  onNavigate: (mod: DashboardNavDestination, focus?: DashboardFocusTarget) => void;
}) {
  const [newEnquiries, setNewEnquiries] = useState<EnquiryRow[]>([]);
  const [newEnquiriesTotal, setNewEnquiriesTotal] = useState(0);
  const [orders, setOrders] = useState<OrderRow[]>([]);
  const [inventory, setInventory] = useState<InventoryData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const canViewEnquiries = hasPermission(
    principal.permissions,
    MODULE_REQUIRED_PERMISSION.enquiries,
  );
  const canViewOrders = hasPermission(principal.permissions, MODULE_REQUIRED_PERMISSION.orders);
  const canViewStock = hasPermission(principal.permissions, MODULE_REQUIRED_PERMISSION.inventory);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setLoading(true);
      setError("");
      const [enqRes, ordersRes, invRes] = await Promise.all([
        canViewEnquiries
          ? fetchAdminEnquiries({ data: { status: "New", pageSize: 20 } }).catch(() => null)
          : Promise.resolve(null),
        canViewOrders ? fetchAdminOrders({ data: {} }).catch(() => null) : Promise.resolve(null),
        canViewStock ? fetchAdminInventory().catch(() => null) : Promise.resolve(null),
      ]);
      if (cancelled) return;

      if (enqRes && !enqRes.ok && ordersRes && !ordersRes.ok) {
        setError(enqRes.message || "Could not load today's overview.");
      }

      if (enqRes && enqRes.ok) {
        setNewEnquiries(enqRes.data.rows);
        setNewEnquiriesTotal(enqRes.data.total);
      }
      if (ordersRes && ordersRes.ok) {
        setOrders(ordersRes.data);
      }
      if (invRes && invRes.ok) {
        setInventory(invRes.data);
      }
      setLoading(false);
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [canViewEnquiries, canViewOrders, canViewStock]);

  if (loading) return <AdminLoading label="Loading today's overview…" />;
  if (error) return <AdminAlert type="error" message={error} />;

  const activeOrders = orders.filter(
    (o) => o.status !== "Delivered" && o.status !== "Cancelled" && o.intake_decision !== "Ignored",
  );

  const ordersNeedingAttention = activeOrders.filter(
    (o) =>
      !o.intake_decision ||
      !o.pricing_confirmed ||
      o.status === "Pending" ||
      o.status === "Request Received" ||
      o.status === "Under Review" ||
      o.status === "Price Confirmation Pending" ||
      o.status === "Confirmed" ||
      o.status === "Processing" ||
      o.status === "Ready for Dispatch",
  );

  const pendingPaymentOrders = orders.filter(
    (o) =>
      o.status !== "Cancelled" &&
      o.pricing_confirmed &&
      o.payment_status !== "Paid" &&
      o.total_paise - o.paid_paise > 0,
  );
  const pendingPaymentsTotalPaise = pendingPaymentOrders.reduce(
    (sum, o) => sum + Math.max(0, o.total_paise - o.paid_paise),
    0,
  );

  const stockItems = inventory?.items ?? [];
  const lowStockItems = stockItems.filter((item) => item.isLowStock);
  const stockSummary = formatTotalStockSummary(stockItems);

  const hasAttentionItems =
    ordersNeedingAttention.length > 0 ||
    newEnquiries.length > 0 ||
    lowStockItems.length > 0 ||
    pendingPaymentOrders.length > 0;

  const pendingPaymentsDisplay = formatDashboardINR(pendingPaymentsTotalPaise);

  return (
    <div className="space-y-4">
      {/* 1. 4 Essential Compact KPI Summary Cards */}
      <section aria-label="Business summary">
        <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
          <button
            type="button"
            disabled={!canViewEnquiries}
            onClick={() =>
              onNavigate("enquiries", newEnquiriesTotal > 0 ? { enquiryStatus: "New" } : undefined)
            }
            className="admin-card-interactive min-w-0 rounded-xl p-3 text-left disabled:opacity-60 cursor-pointer"
          >
            <div className="flex items-center justify-between gap-1.5">
              <span className="text-xs font-medium text-muted-foreground truncate">
                New Enquiries
              </span>
              <Inbox className="h-3.5 w-3.5 shrink-0 text-primary/80" />
            </div>
            <p
              className={`mt-1.5 text-lg sm:text-xl lg:text-2xl font-semibold leading-none tracking-tight tabular-nums ${
                newEnquiriesTotal > 0 ? "text-primary" : "text-foreground"
              }`}
            >
              {newEnquiriesTotal}
            </p>
          </button>

          <button
            type="button"
            disabled={!canViewOrders}
            onClick={() => onNavigate("orders")}
            className="admin-card-interactive min-w-0 rounded-xl p-3 text-left disabled:opacity-60 cursor-pointer"
          >
            <div className="flex items-center justify-between gap-1.5">
              <span className="text-xs font-medium text-muted-foreground truncate">
                Active Orders
              </span>
              <ClipboardList className="h-3.5 w-3.5 shrink-0 text-primary/80" />
            </div>
            <p className="mt-1.5 text-lg sm:text-xl lg:text-2xl font-semibold leading-none tracking-tight tabular-nums text-foreground">
              {activeOrders.length}
            </p>
          </button>

          <button
            type="button"
            disabled={!canViewStock}
            onClick={() => onNavigate("inventory")}
            className="admin-card-interactive min-w-0 rounded-xl p-3 text-left disabled:opacity-60 cursor-pointer"
          >
            <div className="flex items-center justify-between gap-1.5">
              <span className="text-xs font-medium text-muted-foreground truncate">
                Available Stock
              </span>
              <Warehouse className="h-3.5 w-3.5 shrink-0 text-primary/80" />
            </div>
            <p className="mt-1.5 text-lg sm:text-xl lg:text-2xl font-semibold leading-none tracking-tight tabular-nums text-foreground">
              {stockSummary.value}
              <span className="ml-1 text-xs font-medium text-muted-foreground">
                {stockSummary.unitLabel}
              </span>
            </p>
          </button>

          <button
            type="button"
            disabled={!canViewOrders}
            onClick={() => onNavigate("money")}
            title={formatINR(pendingPaymentsTotalPaise)}
            className="admin-card-interactive min-w-0 rounded-xl p-3 text-left disabled:opacity-60 cursor-pointer"
          >
            <div className="flex items-center justify-between gap-1.5">
              <span className="text-xs font-medium text-muted-foreground truncate">
                Pending Payments
              </span>
              <IndianRupee className="h-3.5 w-3.5 shrink-0 text-primary/80" />
            </div>
            <p
              className={`mt-1.5 whitespace-nowrap font-semibold leading-none tracking-tight tabular-nums ${currencySizeClass(pendingPaymentsDisplay)} ${
                pendingPaymentsTotalPaise > 0 ? "text-primary" : "text-foreground"
              }`}
            >
              {pendingPaymentsDisplay}
            </p>
          </button>
        </div>
      </section>

      {/* 2. Needs Attention */}
      <section aria-labelledby="needs-attention-heading" className="space-y-2">
        <h2
          id="needs-attention-heading"
          className="px-0.5 text-sm font-semibold tracking-tight text-foreground"
        >
          Needs Attention
        </h2>

        {!hasAttentionItems ? (
          <div className="rounded-xl border border-border/80 bg-card/70 px-4 py-5 text-center">
            <p className="text-sm font-medium text-foreground">All caught up</p>
          </div>
        ) : (
          <div className="divide-y divide-border/70 overflow-hidden rounded-xl border border-border/80 bg-card">
            {ordersNeedingAttention.slice(0, 6).map((ord) => {
              const { reason, cta } = orderActionLabel(ord);
              return (
                <button
                  key={`ord-${ord.id}`}
                  type="button"
                  onClick={() => onNavigate("orders", { orderId: ord.id })}
                  className="flex w-full items-center justify-between gap-2.5 px-3 py-2.5 text-left transition hover:bg-white/[0.03] active:bg-white/[0.05] cursor-pointer"
                >
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-foreground">
                      {ord.customer_name}
                    </p>
                    <p className="mt-0.5 truncate text-xs text-muted-foreground">
                      <span className="font-mono text-primary/90">{ord.order_number}</span> ·{" "}
                      {reason}
                    </p>
                  </div>
                  <span className="inline-flex h-7 shrink-0 items-center gap-0.5 rounded-lg bg-primary/15 px-2.5 text-xs font-semibold text-primary">
                    {cta}
                    <ChevronRight className="h-3.5 w-3.5" />
                  </span>
                </button>
              );
            })}

            {newEnquiries.slice(0, 5).map((enq) => (
              <button
                key={`enq-${enq.id}`}
                type="button"
                onClick={() => onNavigate("enquiries", { enquiryId: enq.id })}
                className="flex w-full items-center justify-between gap-2.5 px-3 py-2.5 text-left transition hover:bg-white/[0.03] active:bg-white/[0.05] cursor-pointer"
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-foreground">
                    {enq.company_name || enq.full_name}
                  </p>
                  <p className="mt-0.5 truncate text-xs text-muted-foreground">
                    <span className="font-mono text-primary/90">{enq.enquiry_code}</span> · New
                    enquiry
                  </p>
                </div>
                <span className="inline-flex h-7 shrink-0 items-center gap-0.5 rounded-lg border border-border bg-white/[0.04] px-2.5 text-xs font-semibold text-primary">
                  Reply
                  <ChevronRight className="h-3.5 w-3.5" />
                </span>
              </button>
            ))}

            {lowStockItems.slice(0, 3).map((item) => (
              <button
                key={`stk-${item.id}`}
                type="button"
                onClick={() =>
                  onNavigate("inventory", { stockItemName: item.product_name, openForm: true })
                }
                className="flex w-full items-center justify-between gap-2.5 px-3 py-2.5 text-left transition hover:bg-white/[0.03] active:bg-white/[0.05] cursor-pointer"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-400" />
                    <p className="truncate text-sm font-semibold text-foreground">
                      {item.product_name}
                    </p>
                  </div>
                  <p className="mt-0.5 truncate pl-5 text-xs text-amber-300/90">
                    {item.netAvailableQuantity} {item.unit} left
                  </p>
                </div>
                <span className="inline-flex h-7 shrink-0 items-center rounded-lg border border-amber-500/30 bg-amber-500/12 px-2.5 text-xs font-semibold text-amber-200">
                  Restock
                </span>
              </button>
            ))}

            {pendingPaymentOrders.slice(0, 3).map((ord) => {
              const duePaise = Math.max(0, ord.total_paise - ord.paid_paise);
              return (
                <button
                  key={`pay-${ord.id}`}
                  type="button"
                  onClick={() => onNavigate("money", { orderId: ord.id })}
                  className="flex w-full items-center justify-between gap-2.5 px-3 py-2.5 text-left transition hover:bg-white/[0.03] active:bg-white/[0.05] cursor-pointer"
                >
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-foreground">
                      {ord.customer_name}
                    </p>
                    <p className="mt-0.5 truncate text-xs text-muted-foreground">
                      <span className="font-mono text-primary/90">{ord.order_number}</span> ·
                      Payment due
                    </p>
                  </div>
                  <span className="shrink-0 text-xs font-semibold tabular-nums text-primary">
                    {formatINR(duePaise)}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
