import { useEffect, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  ChevronRight,
  ClipboardList,
  FilePlus2,
  Inbox,
  IndianRupee,
  PackagePlus,
  Plus,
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
import { formatDateIN, formatINR, type StaffPrincipal } from "@backend/models/types";
import { AdminAlert, AdminLoading, StatusBadge } from "./admin-ui";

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
  if (formatted.length > 12) return "text-[15px] min-[375px]:text-lg sm:text-xl lg:text-2xl";
  if (formatted.length > 9) return "text-[17px] min-[375px]:text-xl sm:text-2xl lg:text-[26px]";
  return "text-xl sm:text-2xl lg:text-3xl";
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
  const canQuote = hasPermission(principal.permissions, MODULE_REQUIRED_PERMISSION.quotations);
  const canManageOrders = hasPermission(principal.permissions, "orders.manage");
  const canManageInv = hasPermission(principal.permissions, "inventory.manage");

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
    <div className="space-y-5 lg:space-y-7">
      {/* 1. 4 Essential KPI Summary Cards */}
      <section aria-label="Business summary">
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <button
            type="button"
            disabled={!canViewEnquiries}
            onClick={() =>
              onNavigate("enquiries", newEnquiriesTotal > 0 ? { enquiryStatus: "New" } : undefined)
            }
            className="admin-card-interactive min-w-0 rounded-2xl p-3.5 sm:p-4 text-left disabled:opacity-60 cursor-pointer"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-[13px] font-medium text-muted-foreground">New Enquiries</span>
              <Inbox className="h-4 w-4 shrink-0 text-primary/85" />
            </div>
            <p
              className={`mt-2 text-2xl sm:text-3xl font-semibold leading-none tracking-tight tabular-nums ${
                newEnquiriesTotal > 0 ? "text-primary" : "text-foreground"
              }`}
            >
              {newEnquiriesTotal}
            </p>
            <p className="mt-1.5 text-xs text-muted-foreground">
              {newEnquiriesTotal > 0 ? "Tap to reply" : "All replied"}
            </p>
          </button>

          <button
            type="button"
            disabled={!canViewOrders}
            onClick={() => onNavigate("orders")}
            className="admin-card-interactive min-w-0 rounded-2xl p-3.5 sm:p-4 text-left disabled:opacity-60 cursor-pointer"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-[13px] font-medium text-muted-foreground">Active Orders</span>
              <ClipboardList className="h-4 w-4 shrink-0 text-primary/85" />
            </div>
            <p className="mt-2 text-2xl sm:text-3xl font-semibold leading-none tracking-tight tabular-nums text-foreground">
              {activeOrders.length}
            </p>
            <p
              className={`mt-1.5 text-xs ${
                ordersNeedingAttention.length > 0
                  ? "text-primary font-medium"
                  : "text-muted-foreground"
              }`}
            >
              {ordersNeedingAttention.length > 0
                ? `${ordersNeedingAttention.length} ${ordersNeedingAttention.length === 1 ? "needs" : "need"} action`
                : "All on track"}
            </p>
          </button>

          <button
            type="button"
            disabled={!canViewStock}
            onClick={() => onNavigate("inventory")}
            className="admin-card-interactive min-w-0 rounded-2xl p-3.5 sm:p-4 text-left disabled:opacity-60 cursor-pointer"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-[13px] font-medium text-muted-foreground">Available Stock</span>
              <Warehouse className="h-4 w-4 shrink-0 text-primary/85" />
            </div>
            <p className="mt-2 text-2xl sm:text-3xl font-semibold leading-none tracking-tight tabular-nums text-foreground">
              {stockSummary.value}
              <span className="ml-1 text-xs sm:text-sm font-medium text-muted-foreground">
                {stockSummary.unitLabel}
              </span>
            </p>
            <p
              className={`mt-1.5 text-xs ${
                lowStockItems.length > 0
                  ? "text-amber-300 font-medium"
                  : stockItems.length > 0
                    ? "text-emerald-300"
                    : "text-muted-foreground"
              }`}
            >
              {lowStockItems.length > 0
                ? `${lowStockItems.length} running low`
                : stockItems.length > 0
                  ? "Stock healthy"
                  : "No stock yet"}
            </p>
          </button>

          <button
            type="button"
            disabled={!canViewOrders}
            onClick={() => onNavigate("money")}
            title={formatINR(pendingPaymentsTotalPaise)}
            className="admin-card-interactive min-w-0 rounded-2xl p-3.5 sm:p-4 text-left disabled:opacity-60 cursor-pointer"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-[13px] font-medium text-muted-foreground">To Collect</span>
              <IndianRupee className="h-4 w-4 shrink-0 text-primary/85" />
            </div>
            <p
              className={`mt-2 whitespace-nowrap font-semibold leading-none tracking-tight tabular-nums ${currencySizeClass(pendingPaymentsDisplay)} ${
                pendingPaymentsTotalPaise > 0 ? "text-primary" : "text-foreground"
              }`}
            >
              {pendingPaymentsDisplay}
            </p>
            <p className="mt-1.5 text-xs text-muted-foreground">
              {pendingPaymentOrders.length > 0
                ? `${pendingPaymentOrders.length} unpaid`
                : "All paid"}
            </p>
          </button>
        </div>
      </section>

      {/* 2. Priority Section: Needs Your Attention */}
      <section aria-labelledby="needs-attention-heading" className="space-y-2.5">
        <div className="flex items-center justify-between gap-2 px-0.5">
          <h2
            id="needs-attention-heading"
            className="text-base font-semibold tracking-tight text-foreground"
          >
            Needs Your Attention
          </h2>
          {hasAttentionItems && (
            <span className="text-xs text-muted-foreground">Tap to act</span>
          )}
        </div>

        {!hasAttentionItems ? (
          <div className="rounded-2xl border border-border bg-card/70 px-4 py-6 text-center">
            <p className="text-[15px] font-semibold text-foreground">All caught up</p>
            <p className="mt-1 text-[13px] text-muted-foreground">
              No pending orders, new enquiries, or low stock alerts right now.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-border/70 overflow-hidden rounded-2xl border border-border bg-card">
            {ordersNeedingAttention.slice(0, 5).map((ord) => {
              const { reason, cta } = orderActionLabel(ord);
              return (
                <button
                  key={`ord-${ord.id}`}
                  type="button"
                  onClick={() => onNavigate("orders", { orderId: ord.id })}
                  className="flex min-h-14 w-full items-center justify-between gap-3 px-4 py-3 text-left transition hover:bg-white/[0.03] active:bg-white/[0.05] cursor-pointer"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="h-2 w-2 shrink-0 rounded-full bg-primary" />
                      <p className="truncate text-[15px] font-semibold text-foreground">
                        {ord.customer_name}
                      </p>
                    </div>
                    <p className="mt-0.5 line-clamp-2 pl-4 text-[13px] text-muted-foreground">
                      {ord.order_number} · {reason}
                    </p>
                  </div>
                  <span className="inline-flex shrink-0 items-center gap-1 rounded-xl bg-primary/15 px-3 py-1.5 text-xs font-semibold text-primary">
                    {cta}
                    <ChevronRight className="h-3.5 w-3.5" />
                  </span>
                </button>
              );
            })}

            {newEnquiries.slice(0, 4).map((enq) => (
              <button
                key={`enq-${enq.id}`}
                type="button"
                onClick={() => onNavigate("enquiries", { enquiryId: enq.id })}
                className="flex min-h-14 w-full items-center justify-between gap-3 px-4 py-3 text-left transition hover:bg-white/[0.03] active:bg-white/[0.05] cursor-pointer"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="h-2 w-2 shrink-0 rounded-full bg-amber-400" />
                    <p className="truncate text-[15px] font-semibold text-foreground">
                      {enq.company_name || enq.full_name}
                    </p>
                  </div>
                  <p className="mt-0.5 line-clamp-2 pl-4 text-[13px] text-muted-foreground">
                    {enq.product_name} ({enq.quantity} {enq.unit}) · {formatDateIN(enq.created_at)}
                  </p>
                </div>
                <span className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-border bg-white/[0.04] px-3 py-1.5 text-xs font-semibold text-primary">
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
                className="flex min-h-14 w-full items-center justify-between gap-3 px-4 py-3 text-left transition hover:bg-white/[0.03] active:bg-white/[0.05] cursor-pointer"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400" />
                    <p className="truncate text-[15px] font-semibold text-foreground">
                      {item.product_name}
                    </p>
                  </div>
                  <p className="mt-0.5 line-clamp-2 pl-6 text-[13px] text-amber-300/90">
                    {item.netAvailableQuantity} {item.unit} left · Min {item.reorderLevel}{" "}
                    {item.unit}
                  </p>
                </div>
                <span className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-amber-500/30 bg-amber-500/12 px-3 py-1.5 text-xs font-semibold text-amber-200">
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
                  className="flex min-h-14 w-full items-center justify-between gap-3 px-4 py-3 text-left transition hover:bg-white/[0.03] active:bg-white/[0.05] cursor-pointer"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="h-2 w-2 shrink-0 rounded-full bg-emerald-400" />
                      <p className="truncate text-[15px] font-semibold text-foreground">
                        {ord.customer_name}
                      </p>
                    </div>
                    <p className="mt-0.5 truncate pl-4 text-[13px] text-muted-foreground">
                      {ord.order_number} · Balance due
                    </p>
                  </div>
                  <span className="shrink-0 text-sm font-semibold tabular-nums text-primary">
                    {formatINR(duePaise)}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </section>

      {/* 3. Quick Actions */}
      <section aria-label="Quick actions">
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          {canViewOrders && (
            <button
              type="button"
              onClick={() => onNavigate("orders", { openForm: canManageOrders })}
              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-primary px-3.5 py-2.5 text-sm font-semibold text-primary-foreground transition hover:brightness-105 active:scale-[0.98] cursor-pointer"
            >
              <Plus className="h-4 w-4 shrink-0" />
              <span>New Order</span>
            </button>
          )}
          {canQuote && (
            <button
              type="button"
              onClick={() => onNavigate("quotations", { openForm: true })}
              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-white/[0.1] bg-card px-3.5 py-2.5 text-sm font-medium text-foreground transition hover:border-primary/40 hover:bg-white/[0.04] active:scale-[0.98] cursor-pointer"
            >
              <FilePlus2 className="h-4 w-4 shrink-0 text-primary" />
              <span>New Quote</span>
            </button>
          )}
          {canViewStock && (
            <button
              type="button"
              onClick={() => onNavigate("inventory", { openForm: canManageInv })}
              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-white/[0.1] bg-card px-3.5 py-2.5 text-sm font-medium text-foreground transition hover:border-primary/40 hover:bg-white/[0.04] active:scale-[0.98] cursor-pointer"
            >
              <PackagePlus className="h-4 w-4 shrink-0 text-primary" />
              <span>Update Stock</span>
            </button>
          )}
          {canViewOrders && (
            <button
              type="button"
              onClick={() => onNavigate("money")}
              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-white/[0.1] bg-card px-3.5 py-2.5 text-sm font-medium text-foreground transition hover:border-primary/40 hover:bg-white/[0.04] active:scale-[0.98] cursor-pointer"
            >
              <IndianRupee className="h-4 w-4 shrink-0 text-primary" />
              <span>Payments</span>
            </button>
          )}
        </div>
      </section>

      {/* 4. Recent Orders */}
      {canViewOrders && (
        <section aria-label="Recent orders" className="space-y-2.5">
          <div className="flex items-center justify-between gap-2 px-0.5">
            <h2 className="text-base font-semibold tracking-tight text-foreground">
              Recent Orders
            </h2>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => onNavigate("order_history")}
                className="text-xs font-medium text-muted-foreground hover:text-foreground cursor-pointer"
              >
                History
              </button>
              <button
                type="button"
                onClick={() => onNavigate("orders")}
                className="inline-flex items-center gap-1 text-[13px] font-semibold text-primary hover:underline cursor-pointer"
              >
                <span>All ({orders.length})</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
          {orders.length === 0 ? (
            <div className="rounded-2xl border border-border bg-card/50 px-4 py-6 text-center">
              <p className="text-[13px] text-muted-foreground">No orders yet.</p>
            </div>
          ) : (
            <div className="divide-y divide-border/70 overflow-hidden rounded-2xl border border-border bg-card">
              {orders.slice(0, 4).map((ord) => (
                <button
                  key={`recent-${ord.id}`}
                  type="button"
                  onClick={() => onNavigate("orders", { orderId: ord.id })}
                  className="flex min-h-14 w-full items-center justify-between gap-3 px-4 py-3 text-left transition hover:bg-white/[0.03] active:bg-white/[0.05] cursor-pointer"
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-semibold text-primary">
                        {ord.order_number}
                      </span>
                      <StatusBadge status={ord.status} />
                    </div>
                    <p className="truncate text-[15px] font-medium text-foreground">
                      {ord.customer_name}
                    </p>
                  </div>
                  <div className="shrink-0 text-right tabular-nums">
                    <p className="text-sm font-semibold text-foreground">
                      {ord.pricing_confirmed ? formatINR(ord.total_paise) : "Needs Quote"}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {formatDateIN(ord.created_at)}
                    </p>
                  </div>
                </button>
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
