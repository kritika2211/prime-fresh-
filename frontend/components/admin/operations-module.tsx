import { useEffect, useState, type FormEvent } from "react";
import { AlertTriangle, CheckCircle2, Info, Plus, Truck } from "lucide-react";
import {
  fetchAdminDispatches,
  fetchAdminInventory,
  fetchAdminOrders,
  recordStockMovementFn,
  saveAdminDispatchFn,
} from "@backend/routes/admin.routes";
import { hasPermission } from "@backend/middlewares/rbac";
import {
  DISPATCH_STATUSES,
  QUANTITY_UNITS,
  formatDateIN,
  type DispatchStatus,
  type StaffPrincipal,
} from "@backend/models/types";
import {
  AdminAlert,
  AdminEmpty,
  AdminLoading,
  StatusBadge,
  adminBtnPrimary,
  adminBtnSecondary,
  adminInput,
} from "./admin-ui";

type InventoryData = Extract<Awaited<ReturnType<typeof fetchAdminInventory>>, { ok: true }>["data"];
type DispatchRow = Extract<
  Awaited<ReturnType<typeof fetchAdminDispatches>>,
  { ok: true }
>["data"][number];

export function OperationsModule({
  principal,
  section,
  highlightItemName,
}: {
  principal: StaffPrincipal;
  section: "inventory" | "dispatch";
  highlightItemName?: string | undefined;
}) {
  const [inv, setInv] = useState<InventoryData | null>(null);
  const [dispatches, setDispatches] = useState<DispatchRow[]>([]);
  const [orders, setOrders] = useState<{ id: string; order_number: string; customer_name: string }[]>([]);
  const [loading, setLoading] = useState(true);
  const [stockFilter, setStockFilter] = useState<"all" | "product" | "packaging">("all");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ type: "success" | "error"; text: string } | null>(null);

  const canManageInv = hasPermission(principal.permissions, "inventory.manage");
  const canManageDispatch = hasPermission(principal.permissions, "dispatch.manage");

  async function load() {
    setLoading(true);
    if (section === "inventory") {
      const res = await fetchAdminInventory();
      if (res.ok) setInv(res.data);
      else setNotice({ type: "error", text: res.message });
    } else {
      const [dRes, oRes] = await Promise.all([
        fetchAdminDispatches(),
        fetchAdminOrders({ data: {} }),
      ]);
      if (dRes.ok) setDispatches(dRes.data);
      if (oRes.ok)
        setOrders(
          oRes.data.map((o) => ({
            id: o.id,
            order_number: o.order_number,
            customer_name: o.customer_name,
          })),
        );
    }
    setLoading(false);
  }

  useEffect(() => {
    void load();
  }, [section]);

  if (loading) return <AdminLoading label={`Loading ${section}…`} />;

  // INVENTORY VIEW
  if (section === "inventory" && inv) {
    const lowStock = inv.items.filter((i) => i.isLowStock);

    async function handleMovement(e: FormEvent<HTMLFormElement>) {
      e.preventDefault();
      const form = e.currentTarget;
      const fd = new FormData(form);
      const movementType = String(fd.get("movementType") ?? "receipt") as
        | "receipt"
        | "adjustment"
        | "dispatch"
        | "return";
      let qty = Number(fd.get("quantity"));
      if (movementType === "dispatch" && qty > 0) qty = -qty;
      const reorderRaw = String(fd.get("reorderLevel") ?? "").trim();

      setBusy(true);
      const res = await recordStockMovementFn({
        data: {
          warehouse: String(fd.get("warehouse") ?? ""),
          productName: String(fd.get("productName") ?? ""),
          itemType: String(fd.get("itemType") ?? "product") as "product" | "packaging",
          unit: String(fd.get("unit") ?? "kg"),
          quantityDelta: qty,
          movementType,
          reorderLevel: reorderRaw ? Number(reorderRaw) : undefined,
          reference: String(fd.get("reference") ?? ""),
          notes: String(fd.get("notes") ?? ""),
        },
      });
      setBusy(false);
      if (res.ok) {
        form.reset();
        setNotice({ type: "success", text: "Stock movement recorded." });
        void load();
      } else {
        setNotice({ type: "error", text: res.message });
      }
    }

    return (
      <div className="space-y-6">
        {notice && <AdminAlert type={notice.type} message={notice.text} onDismiss={() => setNotice(null)} />}

        <div className="flex items-start gap-3 rounded-xl border border-primary/20 bg-primary/5 p-4 text-xs text-foreground">
          <Info className="h-4 w-4 shrink-0 text-primary mt-0.5" />
          <span>{inv.workflowNote}</span>
        </div>

        {lowStock.length > 0 && (
          <div className="rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4 text-xs text-amber-200 space-y-1.5">
            <p className="flex items-center gap-1.5 font-semibold">
              <AlertTriangle className="h-4 w-4" /> Low Stock Alerts ({lowStock.length})
            </p>
            {lowStock.map((item) => (
              <p key={item.id}>
                <strong>{item.product_name}</strong> ({item.warehouse}): {item.quantity} {item.unit}{" "}
                remaining (reorder threshold: {item.reorderLevel} {item.unit})
              </p>
            ))}
          </div>
        )}

        {canManageInv && (
          <form onSubmit={handleMovement} className="rounded-2xl border border-border bg-card p-5 grid gap-4 sm:grid-cols-3">
            <h3 className="sm:col-span-3 text-base font-semibold">Update Stock</h3>
            <label className="text-xs font-medium">
              Godown / Warehouse *
              <input name="warehouse" required defaultValue="Jaipur Main Mill" className={`${adminInput} mt-1`} />
            </label>
            <label className="text-xs font-medium">
              Category
              <select name="itemType" className={`${adminInput} mt-1`}>
                <option value="product">Oils, Seeds &amp; De-oiled Cakes</option>
                <option value="packaging">Packaging (Tins, Drums, Bags)</option>
              </select>
            </label>
            <label className="text-xs font-medium">
              Product / Item Name *
              <input name="productName" required placeholder="e.g. Yellow Mustard Oil or 15 kg Tin" className={`${adminInput} mt-1`} />
            </label>
            <label className="text-xs font-medium">
              Update Type
              <select name="movementType" className={`${adminInput} mt-1`}>
                <option value="receipt">Stock Added (+)</option>
                <option value="dispatch">Stock Sent Out (−)</option>
                <option value="adjustment">Stock Correction (+ or −)</option>
                <option value="return">Customer Return (+)</option>
              </select>
            </label>
            <label className="text-xs font-medium">
              Quantity *
              <input name="quantity" type="number" step="0.001" required className={`${adminInput} mt-1`} />
            </label>
            <label className="text-xs font-medium">
              Unit
              <select name="unit" className={`${adminInput} mt-1`}>
                {QUANTITY_UNITS.map((u) => (
                  <option key={u}>{u}</option>
                ))}
              </select>
            </label>
            <label className="text-xs font-medium">
              Minimum Stock Level (optional)
              <input name="reorderLevel" type="number" min="0" step="0.001" className={`${adminInput} mt-1`} />
            </label>
            <label className="text-xs font-medium">
              Reference / Batch No.
              <input name="reference" className={`${adminInput} mt-1`} />
            </label>
            <label className="text-xs font-medium">
              Notes
              <input name="notes" className={`${adminInput} mt-1`} />
            </label>
            <div className="sm:col-span-3">
              <button type="submit" disabled={busy} className={adminBtnPrimary}>
                <Plus className="h-4 w-4" /> Save Stock Update
              </button>
            </div>
          </form>
        )}

        {/* Current Balances */}
        <div className="overflow-hidden rounded-2xl border border-border bg-card">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-3.5">
            <span className="font-semibold text-sm">Available Stock</span>
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  ["all", "All Stock"],
                  ["product", "Oils, Seeds & Cakes"],
                  ["packaging", "Packaging"],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setStockFilter(key)}
                  className={`rounded-full border px-3 py-1 text-xs font-medium transition ${
                    stockFilter === key
                      ? "border-primary bg-primary/15 text-primary"
                      : "border-border text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
          {inv.items.filter((i) => stockFilter === "all" || i.item_type === stockFilter).length === 0 ? (
            <div className="p-8 text-center text-sm text-muted-foreground">
              No stock balances recorded for this filter yet.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-secondary/40 text-xs uppercase text-muted-foreground">
                  <tr>
                    <th className="px-4 py-2.5">Warehouse</th>
                    <th className="px-4 py-2.5">Type</th>
                    <th className="px-4 py-2.5">Item</th>
                    <th className="px-4 py-2.5">Available</th>
                    <th className="px-4 py-2.5">Minimum Level</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {inv.items
                    .filter((i) => stockFilter === "all" || i.item_type === stockFilter)
                    .map((item) => (
                    <tr
                      key={item.id}
                      className={
                        highlightItemName &&
                        item.product_name.toLowerCase() === highlightItemName.toLowerCase()
                          ? "bg-amber-500/15"
                          : ""
                      }
                    >
                      <td className="px-4 py-3">{item.warehouse}</td>
                      <td className="px-4 py-3 capitalize text-xs text-muted-foreground">{item.item_type}</td>
                      <td className="px-4 py-3 font-medium">{item.product_name}</td>
                      <td className="px-4 py-3 font-semibold tabular-nums">
                        {item.quantity} {item.unit}
                      </td>
                      <td className="px-4 py-3 text-xs">
                        {item.isLowStock ? (
                          <span className="rounded-full border border-amber-500/25 bg-amber-500/15 px-2.5 py-0.5 font-medium text-amber-300">
                            Low ({item.reorderLevel})
                          </span>
                        ) : (
                          item.reorderLevel || "—"
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Movements Ledger */}
        <div className="rounded-xl border border-border bg-card p-5 space-y-3">
          <h3 className="text-sm font-semibold">Recent Stock Movements</h3>
          {inv.movements.length === 0 ? (
            <p className="text-xs text-muted-foreground">No stock movements logged yet.</p>
          ) : (
            <div className="divide-y divide-border text-xs">
              {inv.movements.map((m) => (
                <div key={m.id} className="flex flex-wrap justify-between gap-2 py-2.5">
                  <span>
                    <strong className="uppercase text-primary">{m.movement_type}</strong> · {m.warehouse} ·{" "}
                    {m.product_name} ({m.delta > 0 ? `+${m.delta}` : m.delta} {m.unit})
                    {m.reference ? ` · Ref: ${m.reference}` : ""}
                  </span>
                  <span className="text-muted-foreground">{formatDateIN(m.created_at)}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    );
  }

  // DISPATCH VIEW
  return (
    <div className="space-y-6">
      {notice && <AdminAlert type={notice.type} message={notice.text} onDismiss={() => setNotice(null)} />}

      {canManageDispatch && (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            const form = e.currentTarget;
            const fd = new FormData(form);
            setBusy(true);
            const res = await saveAdminDispatchFn({
              data: {
                orderId: String(fd.get("orderId") ?? ""),
                warehouse: String(fd.get("warehouse") ?? ""),
                transporterName: String(fd.get("transporterName") ?? ""),
                vehicleNumber: String(fd.get("vehicleNumber") ?? ""),
                lrNumber: String(fd.get("lrNumber") ?? ""),
                dispatchDate: String(fd.get("dispatchDate") ?? ""),
                expectedArrival: String(fd.get("expectedArrival") ?? "") || undefined,
                deliveryNotes: String(fd.get("deliveryNotes") ?? ""),
                documentUrl: String(fd.get("documentUrl") ?? ""),
                status: String(fd.get("status") ?? "In Transit") as DispatchStatus,
              },
            });
            setBusy(false);
            if (res.ok) {
              form.reset();
              setNotice({ type: "success", text: "Dispatch record created and order status synced." });
              void load();
            } else {
              setNotice({ type: "error", text: res.message });
            }
          }}
          className="rounded-xl border border-border bg-card p-5 grid gap-4 sm:grid-cols-3"
        >
          <h3 className="sm:col-span-3 text-base font-semibold">Schedule Delivery</h3>
          {orders.length === 0 ? (
            <p className="sm:col-span-3 text-xs text-muted-foreground">
              No confirmed orders available to deliver yet.
            </p>
          ) : (
            <>
              <label className="text-xs font-medium">
                Order *
                <select name="orderId" required className={`${adminInput} mt-1`}>
                  <option value="">Select order…</option>
                  {orders.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.order_number} — {o.customer_name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-xs font-medium">
                Godown / Warehouse
                <input name="warehouse" defaultValue="Jaipur Main Mill" className={`${adminInput} mt-1`} />
              </label>
              <label className="text-xs font-medium">
                Delivery Status
                <select name="status" defaultValue="In Transit" className={`${adminInput} mt-1`}>
                  {DISPATCH_STATUSES.map((st) => (
                    <option key={st}>{st}</option>
                  ))}
                </select>
              </label>
              <label className="text-xs font-medium">
                Transporter / Carrier Name *
                <input name="transporterName" required className={`${adminInput} mt-1`} />
              </label>
              <label className="text-xs font-medium">
                Vehicle Number
                <input name="vehicleNumber" placeholder="RJ 14 XX 0000" className={`${adminInput} mt-1 uppercase`} />
              </label>
              <label className="text-xs font-medium">
                Consignment / LR Number *
                <input name="lrNumber" required className={`${adminInput} mt-1`} />
              </label>
              <label className="text-xs font-medium">
                Dispatch Date *
                <input
                  type="date"
                  name="dispatchDate"
                  required
                  defaultValue={new Date().toISOString().slice(0, 10)}
                  className={`${adminInput} mt-1`}
                />
              </label>
              <label className="text-xs font-medium">
                Expected Arrival
                <input type="date" name="expectedArrival" className={`${adminInput} mt-1`} />
              </label>
              <label className="text-xs font-medium">
                Dispatch Document URL (optional)
                <input name="documentUrl" className={`${adminInput} mt-1`} />
              </label>
              <label className="text-xs font-medium sm:col-span-3">
                Delivery Notes
                <input name="deliveryNotes" className={`${adminInput} mt-1`} />
              </label>
              <div className="sm:col-span-3">
                <button type="submit" disabled={busy} className={adminBtnPrimary}>
                  <Truck className="h-4 w-4" /> Record Dispatch
                </button>
              </div>
            </>
          )}
        </form>
      )}

      {dispatches.length === 0 ? (
        <AdminEmpty
          title="No dispatch records yet"
          description="Create a dispatch entry above with transporter details and LR/consignment numbers."
        />
      ) : (
        <div className="space-y-3">
          {dispatches.map((d) => (
            <div key={d.id} className="rounded-xl border border-border bg-card p-5 flex flex-wrap items-center justify-between gap-4">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <span className="font-mono text-sm font-bold text-primary">{d.dispatch_number}</span>
                  <StatusBadge status={d.status} />
                  <span className="text-xs text-muted-foreground">Order {d.order_number}</span>
                </div>
                <p className="font-semibold text-sm">{d.customer_name}</p>
                <p className="text-xs text-muted-foreground">
                  Transporter: {d.transporter_name || "—"} · Vehicle: {d.vehicle_number || "—"} · LR:{" "}
                  {d.lr_number || "—"} · Dispatched: {d.dispatch_date}
                </p>
                {d.delivery_confirmed_at && (
                  <p className="text-xs text-emerald-700 font-medium">
                    Delivery confirmed on {formatDateIN(d.delivery_confirmed_at)}
                  </p>
                )}
              </div>
              {canManageDispatch && d.status !== "Delivered" && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={async () => {
                    setBusy(true);
                    const res = await saveAdminDispatchFn({
                      data: {
                        id: d.id,
                        orderId: d.order_id,
                        warehouse: d.warehouse,
                        transporterName: d.transporter_name,
                        vehicleNumber: d.vehicle_number,
                        lrNumber: d.lr_number,
                        dispatchDate: d.dispatch_date,
                        expectedArrival: d.expected_arrival ?? undefined,
                        deliveryNotes: d.delivery_notes,
                        documentUrl: d.document_url,
                        status: "Delivered",
                      },
                    });
                    setBusy(false);
                    if (res.ok) {
                      setNotice({ type: "success", text: `Delivery confirmed for ${d.dispatch_number}.` });
                      void load();
                    }
                  }}
                  className={adminBtnSecondary}
                >
                  <CheckCircle2 className="h-4 w-4 text-emerald-700" /> Confirm Delivery
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
