import { useEffect, useState } from "react";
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
import { AdminAlert, AdminLoading } from "./admin-ui";

export type DashboardNavDestination =
  | AdminModuleKey
  | "money"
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
  if (formatted.length > 11) return "text-lg sm:text-xl";
  if (formatted.length > 8) return "text-xl sm:text-2xl";
  return "text-2xl sm:text-3xl";
}

function orderAttentionReason(order: OrderRow): string {
  if (
    !order.pricing_confirmed ||
    order.status === "Pending" ||
    order.status === "Request Received" ||
    order.status === "Under Review" ||
    order.status === "Price Confirmation Pending"
  ) {
    return "Waiting for confirmation";
  }
  if (order.status === "Awaiting Customer Confirmation") {
    return "Waiting for customer confirmation";
  }
  if (order.status === "Ready for Dispatch") {
    return "Ready for dispatch";
  }
  return "Waiting to dispatch";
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
        setError(enqRes.message || "Could not load today's records.");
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

  if (loading) return <AdminLoading label="Loading today's register…" />;
  if (error) return <AdminAlert type="error" message={error} />;

  // Real counts strictly from database records
  const activeOrders = orders.filter((o) => o.status !== "Delivered" && o.status !== "Cancelled");

  const ordersNeedingAttention = activeOrders.filter((o) => o.intake_decision !== "Ignored").filter(
    (o) =>
      o.status === "Pending" ||
      o.status === "Request Received" ||
      o.status === "Under Review" ||
      o.status === "Price Confirmation Pending" ||
      o.status === "Awaiting Customer Confirmation" ||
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
  const lowStockCount = stockItems.filter((item) => item.isLowStock).length;

  const hasAttentionItems =
    newEnquiries.length > 0 ||
    ordersNeedingAttention.length > 0 ||
    pendingPaymentOrders.length > 0;

  const pendingPaymentsDisplay = formatDashboardINR(pendingPaymentsTotalPaise);

  return (
    <div className="space-y-12">
      {/* 1. Four Essential Summary Items */}
      <section aria-label="Today's summary">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {/* New Enquiries */}
          <button
            type="button"
            disabled={!canViewEnquiries}
            onClick={() =>
              onNavigate("enquiries", newEnquiriesTotal > 0 ? { enquiryStatus: "New" } : undefined)
            }
            className="min-w-0 overflow-hidden rounded-xl border border-border bg-card/70 p-5 text-left transition hover:border-primary/40 hover:bg-card disabled:opacity-60 cursor-pointer"
          >
            <p className="text-sm font-medium text-muted-foreground">New Enquiries</p>
            <p
              className={`mt-3 text-2xl sm:text-3xl font-semibold leading-tight tracking-tight tabular-nums ${
                newEnquiriesTotal > 0 ? "text-primary" : "text-foreground"
              }`}
            >
              {newEnquiriesTotal}
            </p>
            <p className="mt-2 text-sm text-muted-foreground">
              {newEnquiriesTotal > 0 ? "Waiting for reply" : "None waiting"}
            </p>
          </button>

          {/* Active Orders */}
          <button
            type="button"
            disabled={!canViewOrders}
            onClick={() => onNavigate("orders")}
            className="min-w-0 overflow-hidden rounded-xl border border-border bg-card/70 p-5 text-left transition hover:border-primary/40 hover:bg-card disabled:opacity-60 cursor-pointer"
          >
            <p className="text-sm font-medium text-muted-foreground">Active Orders</p>
            <p className="mt-3 text-2xl sm:text-3xl font-semibold leading-tight tracking-tight tabular-nums text-foreground">
              {activeOrders.length}
            </p>
            <p className="mt-2 text-sm text-muted-foreground">
              {ordersNeedingAttention.length > 0
                ? `${ordersNeedingAttention.length} to confirm or send`
                : "No active orders"}
              <span className="block">{orders.filter(o => o.intake_decision === "Accepted").length} accepted · {orders.filter(o => o.intake_decision === "Ignored").length} ignored</span>
            </p>
          </button>

          {/* Pending Payments */}
          <button
            type="button"
            disabled={!canViewOrders}
            onClick={() => onNavigate("money")}
            title={formatINR(pendingPaymentsTotalPaise)}
            className="min-w-0 overflow-hidden rounded-xl border border-border bg-card/70 p-5 text-left transition hover:border-primary/40 hover:bg-card disabled:opacity-60 cursor-pointer"
          >
            <p className="text-sm font-medium text-muted-foreground">Pending Payments</p>
            <p
              className={`mt-3 break-words font-semibold leading-tight tracking-tight tabular-nums ${currencySizeClass(pendingPaymentsDisplay)} ${
                pendingPaymentsTotalPaise > 0 ? "text-primary" : "text-foreground"
              }`}
            >
              {pendingPaymentsDisplay}
            </p>
            <p className="mt-2 text-sm text-muted-foreground">
              {pendingPaymentOrders.length > 0
                ? `${pendingPaymentOrders.length} ${pendingPaymentOrders.length === 1 ? "order" : "orders"} unpaid`
                : "All orders paid"}
            </p>
          </button>

          {/* Available Stock */}
          <button
            type="button"
            disabled={!canViewStock}
            onClick={() => onNavigate("inventory")}
            className="min-w-0 overflow-hidden rounded-xl border border-border bg-card/70 p-5 text-left transition hover:border-primary/40 hover:bg-card disabled:opacity-60 cursor-pointer"
          >
            <p className="text-sm font-medium text-muted-foreground">Available Stock</p>
            <p className="mt-3 text-2xl sm:text-3xl font-semibold leading-tight tracking-tight tabular-nums text-foreground">
              {stockItems.length} {stockItems.length === 1 ? "item" : "items"}
            </p>
            <p
              className={`mt-2 text-sm ${
                lowStockCount > 0 ? "text-amber-300 font-medium" : "text-muted-foreground"
              }`}
            >
              {lowStockCount > 0
                ? `${lowStockCount} running low`
                : stockItems.length > 0
                  ? "Stock levels okay"
                  : "No stock recorded"}
            </p>
          </button>
        </div>
      </section>

      {/* 2. Four Essential Actions */}
      <section aria-label="Essential actions">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {canViewEnquiries && (
            <button
              type="button"
              onClick={() => onNavigate("enquiries")}
              className="rounded-xl bg-primary px-5 py-3.5 text-center text-base font-semibold text-primary-foreground transition hover:brightness-105 cursor-pointer"
            >
              View Enquiries
            </button>
          )}
          {canViewOrders && (
            <button
              type="button"
              onClick={() => onNavigate("orders")}
              className="rounded-xl border border-border bg-card px-5 py-3.5 text-center text-base font-medium text-foreground transition hover:border-primary/50 hover:bg-white/[0.04] cursor-pointer"
            >
              View Orders
            </button>
          )}
          {canViewStock && (
            <button
              type="button"
              onClick={() =>
                onNavigate("inventory", {
                  openForm: hasPermission(principal.permissions, "inventory.manage"),
                })
              }
              className="rounded-xl border border-border bg-card px-5 py-3.5 text-center text-base font-medium text-foreground transition hover:border-primary/50 hover:bg-white/[0.04] cursor-pointer"
            >
              Update Stock
            </button>
          )}
          {canViewOrders && (
            <button
              type="button"
              onClick={() => onNavigate("money")}
              className="rounded-xl border border-border bg-card px-5 py-3.5 text-center text-base font-medium text-foreground transition hover:border-primary/50 hover:bg-white/[0.04] cursor-pointer"
            >
              Record Payment
            </button>
          )}
        </div>
      </section>

      {/* 3. Needs Attention */}
      <section aria-labelledby="needs-attention-heading" className="space-y-4">
        <h2
          id="needs-attention-heading"
          className="text-xl font-semibold tracking-tight text-foreground"
        >
          Needs Attention
        </h2>

        {!hasAttentionItems ? (
          <div className="rounded-xl border border-border bg-card/50 px-6 py-10 text-center">
            <p className="text-base text-muted-foreground">Everything is up to date.</p>
          </div>
        ) : (
          <div className="divide-y divide-border/70 rounded-xl border border-border bg-card/60">
            {/* New enquiries waiting for a response */}
            {newEnquiries.slice(0, 5).map((enq) => (
              <button
                key={`enq-${enq.id}`}
                type="button"
                onClick={() => onNavigate("enquiries", { enquiryId: enq.id })}
                className="flex w-full flex-col gap-1 px-5 py-4 text-left transition hover:bg-white/[0.03] sm:flex-row sm:items-center sm:justify-between sm:gap-4 cursor-pointer"
              >
                <div className="min-w-0">
                  <p className="truncate text-base font-medium text-foreground">
                    {enq.company_name || enq.full_name}
                  </p>
                  <p className="mt-0.5 text-sm text-muted-foreground">
                    New enquiry · {enq.product_name} ({enq.quantity} {enq.unit}) ·{" "}
                    {formatDateIN(enq.created_at)}
                  </p>
                </div>
                <span className="shrink-0 text-sm font-medium text-primary">Respond</span>
              </button>
            ))}

            {newEnquiriesTotal > 5 && (
              <button
                type="button"
                onClick={() => onNavigate("enquiries", { enquiryStatus: "New" })}
                className="block w-full px-5 py-3 text-left text-sm font-medium text-primary transition hover:bg-white/[0.025] cursor-pointer"
              >
                View all {newEnquiriesTotal} new enquiries
              </button>
            )}

            {/* Orders waiting for confirmation or dispatch */}
            {ordersNeedingAttention.slice(0, 5).map((ord) => (
              <button
                key={`ord-${ord.id}`}
                type="button"
                onClick={() => onNavigate("orders", { orderId: ord.id })}
                className="flex w-full flex-col gap-1 px-5 py-4 text-left transition hover:bg-white/[0.03] sm:flex-row sm:items-center sm:justify-between sm:gap-4 cursor-pointer"
              >
                <div className="min-w-0">
                  <p className="truncate text-base font-medium text-foreground">
                    {ord.customer_name}{" "}
                    <span className="font-normal text-muted-foreground">· {ord.order_number}</span>
                  </p>
                  <p className="mt-0.5 text-sm text-muted-foreground">
                    {orderAttentionReason(ord)}
                  </p>
                </div>
                <span className="shrink-0 text-sm font-medium text-primary">Open order</span>
              </button>
            ))}

            {ordersNeedingAttention.length > 5 && (
              <button
                type="button"
                onClick={() => onNavigate("orders")}
                className="block w-full px-5 py-3 text-left text-sm font-medium text-primary transition hover:bg-white/[0.025] cursor-pointer"
              >
                View all {ordersNeedingAttention.length} pending orders
              </button>
            )}

            {/* Payments that are pending */}
            {pendingPaymentOrders.slice(0, 5).map((ord) => {
              const duePaise = Math.max(0, ord.total_paise - ord.paid_paise);
              return (
                <button
                  key={`pay-${ord.id}`}
                  type="button"
                  onClick={() => onNavigate("money", { orderId: ord.id })}
                  className="flex w-full flex-col gap-1 px-5 py-4 text-left transition hover:bg-white/[0.03] sm:flex-row sm:items-center sm:justify-between sm:gap-4 cursor-pointer"
                >
                  <div className="min-w-0">
                    <p className="truncate text-base font-medium text-foreground">
                      {ord.customer_name}{" "}
                      <span className="font-normal text-muted-foreground">· {ord.order_number}</span>
                    </p>
                    <p className="mt-0.5 text-sm text-muted-foreground">
                      {ord.payment_status === "Partial"
                        ? "Partially paid · Balance pending"
                        : "Payment pending"}
                    </p>
                  </div>
                  <span className="shrink-0 text-base font-semibold tabular-nums text-primary">
                    {formatINR(duePaise)}
                  </span>
                </button>
              );
            })}

            {pendingPaymentOrders.length > 5 && (
              <button
                type="button"
                onClick={() => onNavigate("money")}
                className="block w-full px-5 py-3 text-left text-sm font-medium text-primary transition hover:bg-white/[0.025] cursor-pointer"
              >
                View all {pendingPaymentOrders.length} pending payments
              </button>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
