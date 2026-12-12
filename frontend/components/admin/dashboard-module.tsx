import { useEffect, useState } from "react";
import {
  AlertTriangle,
  ArrowUpRight,
  Bell,
  Boxes,
  CalendarClock,
  CheckCheck,
  ClipboardList,
  FileText,
  IndianRupee,
  ShoppingCart,
  TrendingUp,
  Truck,
} from "lucide-react";
import {
  fetchAdminDashboard,
  fetchAdminInventory,
  fetchAdminOrders,
  markNotificationsReadFn,
} from "@backend/routes/admin.routes";
import type { AdminModuleKey } from "@backend/middlewares/rbac";
import { formatDateIN, formatINR } from "@backend/models/types";
import {
  AdminAlert,
  AdminLoading,
  StatusBadge,
  adminBtnPrimary,
  adminBtnSecondary,
} from "./admin-ui";

export type DashboardFocusTarget = {
  enquiryId?: string;
  enquiryStatus?: string;
  orderId?: string;
  stockItemName?: string;
  reportSection?: "payments";
};

type DashboardData = Extract<
  Awaited<ReturnType<typeof fetchAdminDashboard>>,
  { ok: true }
>["data"];

type OrderRow = Extract<
  Awaited<ReturnType<typeof fetchAdminOrders>>,
  { ok: true }
>["data"][number];

type InventoryData = Extract<
  Awaited<ReturnType<typeof fetchAdminInventory>>,
  { ok: true }
>["data"];

function currentMonthKey(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  return `${year}-${month}`;
}

function currentMonthLabel(): string {
  return new Date().toLocaleDateString("en-IN", { month: "long", year: "numeric" });
}

export function DashboardModule({
  onNavigate,
}: {
  onNavigate: (mod: AdminModuleKey | "money", focus?: DashboardFocusTarget) => void;
}) {
  const [data, setData] = useState<DashboardData | null>(null);
  const [orders, setOrders] = useState<OrderRow[]>([]);
  const [inventory, setInventory] = useState<InventoryData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  async function load() {
    setLoading(true);
    setError("");
    const [dashRes, ordersRes, invRes] = await Promise.all([
      fetchAdminDashboard(),
      fetchAdminOrders({ data: {} }).catch(() => null),
      fetchAdminInventory().catch(() => null),
    ]);
    if (dashRes.ok) {
      setData(dashRes.data);
    } else {
      setError(dashRes.message);
    }
    setOrders(ordersRes && ordersRes.ok ? ordersRes.data : []);
    setInventory(invRes && invRes.ok ? invRes.data : null);
    setLoading(false);
  }

  useEffect(() => {
    void load();
  }, []);

  async function handleMarkRead() {
    const res = await markNotificationsReadFn();
    if (res.ok) void load();
  }

  if (loading) return <AdminLoading label="Loading business summary…" />;
  if (error || !data) {
    return <AdminAlert type="error" message={error || "Failed to load dashboard."} />;
  }

  const activeOrders = orders.filter((o) => o.status !== "Delivered");
  const lowStockItems = (inventory?.items ?? []).filter((item) => item.isLowStock);

  const outstandingOrders = orders.filter(
    (o) => o.payment_status !== "Paid" && o.total_paise - o.paid_paise > 0,
  );
  const totalPaymentsToCollectPaise = outstandingOrders.reduce(
    (sum, o) => sum + Math.max(0, o.total_paise - o.paid_paise),
    0,
  );

  const monthKey = currentMonthKey();
  const thisMonthOrders = orders.filter(
    (o) => String(o.created_at ?? "").slice(0, 7) === monthKey,
  );
  const thisMonthValuePaise = thisMonthOrders.reduce((sum, o) => sum + o.total_paise, 0);

  const recentOrders = orders.slice(0, 5);

  const summaryCards = [
    {
      label: "Customer Enquiries to Respond",
      value: data.metrics.newEnquiries,
      detail: `${data.metrics.totalEnquiries} total enquiries received`,
      icon: ClipboardList,
      alert: false,
      onClick: () =>
        onNavigate("enquiries", data.metrics.newEnquiries > 0 ? { enquiryStatus: "New" } : undefined),
    },
    {
      label: "Orders Being Processed",
      value: activeOrders.length,
      detail: `${orders.length} total orders recorded`,
      icon: ShoppingCart,
      alert: false,
      onClick: () => onNavigate("orders"),
    },
    {
      label: "Items Running Low",
      value: lowStockItems.length,
      detail:
        lowStockItems.length > 0
          ? "Below your minimum stock level"
          : `${inventory?.items.length ?? 0} stock items tracked`,
      icon: Boxes,
      alert: lowStockItems.length > 0,
      onClick: () => onNavigate("inventory"),
    },
    {
      label: "Deliveries to Send",
      value: data.metrics.ordersAwaitingDispatch,
      detail: "Orders waiting to be delivered",
      icon: Truck,
      alert: false,
      onClick: () => onNavigate("dispatch"),
    },
    {
      label: "Payments to Collect",
      value: formatINR(totalPaymentsToCollectPaise),
      detail:
        outstandingOrders.length > 0
          ? `${outstandingOrders.length} ${outstandingOrders.length === 1 ? "order" : "orders"} with balance pending`
          : "All recorded orders paid",
      icon: IndianRupee,
      alert: false,
      onClick: () => onNavigate("money"),
    },
    {
      label: "Orders Placed This Month",
      value: formatINR(thisMonthValuePaise),
      detail: `${thisMonthOrders.length} ${thisMonthOrders.length === 1 ? "order" : "orders"} in ${currentMonthLabel()}`,
      icon: TrendingUp,
      alert: false,
      onClick: () => onNavigate("reports"),
    },
  ];

  const hasAttentionItems =
    lowStockItems.length > 0 ||
    outstandingOrders.length > 0 ||
    data.pendingFollowUps.length > 0 ||
    data.unreadNotifications > 0;

  return (
    <div className="space-y-8">
      {/* Quick Owner Actions */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <p className="text-sm text-muted-foreground">
          Live business overview — click any number or row to open full details.
        </p>
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => onNavigate("quotations")}
            className={adminBtnPrimary}
          >
            <FileText className="h-4 w-4" /> New Price Offer
          </button>
          <button
            type="button"
            onClick={() => onNavigate("inventory")}
            className={adminBtnSecondary}
          >
            <Boxes className="h-4 w-4" /> Update Stock
          </button>
        </div>
      </div>

      {/* 6 Core Business Questions (Clean 3x2 Grid) */}
      <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
        {summaryCards.map((card) => {
          const Icon = card.icon;
          return (
            <button
              key={card.label}
              type="button"
              onClick={card.onClick}
              className={`group rounded-2xl border bg-card p-6 text-left transition hover:border-primary/45 ${
                card.alert ? "border-amber-500/45" : "border-border"
              }`}
            >
              <div className="flex items-center justify-between gap-3">
                <span className="text-xs font-medium text-muted-foreground">{card.label}</span>
                <span
                  className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl transition ${
                    card.alert
                      ? "bg-amber-500/15 text-amber-300"
                      : "bg-primary/12 text-primary group-hover:bg-primary/20"
                  }`}
                >
                  <Icon className="h-4 w-4" />
                </span>
              </div>
              <p className="mt-4 font-display text-3xl sm:text-4xl leading-none text-foreground tabular-nums">
                {card.value}
              </p>
              <div className="mt-3 flex items-center justify-between text-xs text-muted-foreground">
                <span className="truncate">{card.detail}</span>
                <ArrowUpRight className="h-3.5 w-3.5 shrink-0 opacity-0 transition group-hover:opacity-100 group-hover:text-primary" />
              </div>
            </button>
          );
        })}
      </div>

      {/* Urgent Warnings & Action Items */}
      {hasAttentionItems && (
        <section className="rounded-2xl border border-border bg-card p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-foreground">Needs Your Attention</h2>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Stock shortages, pending customer payments, and follow-ups due
              </p>
            </div>
            {data.unreadNotifications > 0 && (
              <button
                type="button"
                onClick={handleMarkRead}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-primary hover:underline"
              >
                <CheckCheck className="h-3.5 w-3.5" /> Mark alerts read ({data.unreadNotifications})
              </button>
            )}
          </div>

          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {/* Urgent Stock Shortages */}
            {lowStockItems.length > 0 && (
              <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 p-4 space-y-2.5">
                <div className="flex items-center justify-between">
                  <p className="flex items-center gap-1.5 text-xs font-semibold text-amber-300">
                    <AlertTriangle className="h-3.5 w-3.5" /> Urgent Stock Shortages (
                    {lowStockItems.length})
                  </p>
                  <button
                    type="button"
                    onClick={() => onNavigate("inventory")}
                    className="text-[11px] font-medium text-amber-200 underline"
                  >
                    View Stock
                  </button>
                </div>
                <ul className="space-y-1.5 text-xs">
                  {lowStockItems.slice(0, 4).map((item) => (
                    <li key={item.id}>
                      <button
                        type="button"
                        onClick={() =>
                          onNavigate("inventory", { stockItemName: item.product_name })
                        }
                        className="w-full rounded-lg px-2 py-1.5 text-left text-amber-100/95 transition hover:bg-amber-500/15"
                      >
                        <strong>{item.product_name}</strong> ({item.warehouse}) — {item.quantity}{" "}
                        {item.unit} available (min {item.reorderLevel})
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {/* Customers with Pending Payments */}
            {outstandingOrders.length > 0 && (
              <div className="rounded-xl border border-border bg-background/50 p-4 space-y-2.5">
                <div className="flex items-center justify-between">
                  <p className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                    <IndianRupee className="h-3.5 w-3.5 text-primary" /> Payments Pending (
                    {outstandingOrders.length})
                  </p>
                  <button
                    type="button"
                    onClick={() => onNavigate("money")}
                    className="text-[11px] font-medium text-primary hover:underline"
                  >
                    Open Money
                  </button>
                </div>
                <ul className="space-y-1.5 text-xs">
                  {outstandingOrders.slice(0, 4).map((o) => (
                    <li key={o.id}>
                      <button
                        type="button"
                        onClick={() => onNavigate("money", { orderId: o.id })}
                        className="flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left transition hover:bg-white/[0.04]"
                      >
                        <span className="truncate">
                          <strong className="text-foreground">{o.customer_name}</strong>{" "}
                          <span className="text-muted-foreground">({o.order_number})</span>
                        </span>
                        <span className="shrink-0 font-semibold tabular-nums text-primary">
                          {formatINR(o.total_paise - o.paid_paise)}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {/* Follow-ups or New Alerts */}
            {(data.pendingFollowUps.length > 0 || data.unreadNotifications > 0) && (
              <div className="rounded-xl border border-border bg-background/50 p-4 space-y-3">
                {data.pendingFollowUps.length > 0 && (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <p className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                        <CalendarClock className="h-3.5 w-3.5 text-primary" /> Follow-Ups Due (
                        {data.pendingFollowUps.length})
                      </p>
                      <button
                        type="button"
                        onClick={() => onNavigate("enquiries")}
                        className="text-[11px] font-medium text-primary hover:underline"
                      >
                        Open
                      </button>
                    </div>
                    <ul className="space-y-1.5 text-xs">
                      {data.pendingFollowUps.slice(0, 3).map((f) => (
                        <li key={f.id} className="px-1">
                          <p className="font-medium text-foreground">{f.company_name}</p>
                          <p className="text-muted-foreground">
                            {f.summary} · Due {formatDateIN(f.scheduled_at)}
                          </p>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {data.unreadNotifications > 0 && (
                  <div className="space-y-2">
                    <p className="flex items-center gap-1.5 text-xs font-semibold text-primary">
                      <Bell className="h-3.5 w-3.5" /> Recent Alerts ({data.unreadNotifications})
                    </p>
                    <ul className="space-y-1.5 text-xs">
                      {data.notifications
                        .filter((n) => !n.is_read)
                        .slice(0, 3)
                        .map((n) => (
                          <li key={n.id} className="px-1">
                            <p className="font-medium text-foreground">{n.title}</p>
                            <p className="text-muted-foreground">{n.body}</p>
                          </li>
                        ))}
                    </ul>
                  </div>
                )}
              </div>
            )}
          </div>
        </section>
      )}

      {/* Actionable Recent Customer Activity Tables */}
      <div className="grid gap-6 lg:grid-cols-2">
        {/* Recent Customer Enquiries */}
        <section className="overflow-hidden rounded-2xl border border-border bg-card">
          <div className="flex items-center justify-between border-b border-border px-6 py-4">
            <div>
              <h2 className="text-sm font-semibold text-foreground">Recent Customer Enquiries</h2>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Click any enquiry to view details and respond
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate("enquiries")}
              className="text-xs font-medium text-primary hover:underline"
            >
              View all
            </button>
          </div>

          {data.recentEnquiries.length === 0 ? (
            <p className="px-6 py-12 text-center text-sm text-muted-foreground">
              No customer enquiries received yet.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-border bg-background/40 text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                  <tr>
                    <th className="px-6 py-3">Customer</th>
                    <th className="px-4 py-3">Product</th>
                    <th className="px-6 py-3 text-right">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {data.recentEnquiries.slice(0, 5).map((e) => (
                    <tr
                      key={e.id}
                      onClick={() => onNavigate("enquiries", { enquiryId: e.id })}
                      className="cursor-pointer transition hover:bg-white/[0.03]"
                    >
                      <td className="px-6 py-3.5">
                        <p className="font-medium text-foreground">
                          {e.company_name || e.full_name}
                        </p>
                        <p className="text-xs text-muted-foreground">{e.enquiry_code}</p>
                      </td>
                      <td className="px-4 py-3.5">
                        <p className="text-foreground">{e.product_name}</p>
                        <p className="text-xs text-muted-foreground">
                          {e.quantity} {e.unit}
                        </p>
                      </td>
                      <td className="px-6 py-3.5 text-right">
                        <StatusBadge status={e.status} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* Recent Orders */}
        <section className="overflow-hidden rounded-2xl border border-border bg-card">
          <div className="flex items-center justify-between border-b border-border px-6 py-4">
            <div>
              <h2 className="text-sm font-semibold text-foreground">Recent Orders</h2>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Click any order to view full progress &amp; payments
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate("orders")}
              className="text-xs font-medium text-primary hover:underline"
            >
              View all
            </button>
          </div>

          {recentOrders.length === 0 ? (
            <p className="px-6 py-12 text-center text-sm text-muted-foreground">
              No orders recorded yet.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-border bg-background/40 text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                  <tr>
                    <th className="px-6 py-3">Customer</th>
                    <th className="px-4 py-3">Amount</th>
                    <th className="px-6 py-3 text-right">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {recentOrders.map((o) => (
                    <tr
                      key={o.id}
                      onClick={() => onNavigate("orders", { orderId: o.id })}
                      className="cursor-pointer transition hover:bg-white/[0.03]"
                    >
                      <td className="px-6 py-3.5">
                        <p className="font-medium text-foreground">{o.customer_name}</p>
                        <p className="text-xs text-muted-foreground">
                          {o.order_number} · {formatDateIN(o.created_at)}
                        </p>
                      </td>
                      <td className="px-4 py-3.5">
                        <p className="font-medium tabular-nums text-foreground">
                          {formatINR(o.total_paise)}
                        </p>
                        <div className="mt-0.5">
                          <StatusBadge status={o.payment_status} />
                        </div>
                      </td>
                      <td className="px-6 py-3.5 text-right">
                        <StatusBadge status={o.status} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
