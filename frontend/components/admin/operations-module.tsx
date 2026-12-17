import { useEffect, useState, type FormEvent } from "react";
import { AlertTriangle, CheckCircle2, ExternalLink, FileText, Plus, Truck, Upload } from "lucide-react";
import {
  downloadDocumentFn,
  fetchAdminCatalog,
  fetchAdminDispatches,
  fetchAdminInventory,
  fetchAdminOrders,
  recordStockMovementFn,
  saveAdminDispatchFn,
  uploadDocumentFn,
} from "@backend/routes/admin.routes";
import { downloadDeliveryChallanPdfFn } from "@backend/routes/factory-money.routes";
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
  downloadBase64File,
  readFileAsBase64,
} from "./admin-ui";

type InventoryData = Extract<Awaited<ReturnType<typeof fetchAdminInventory>>, { ok: true }>["data"];
type DispatchRow = Extract<
  Awaited<ReturnType<typeof fetchAdminDispatches>>,
  { ok: true }
>["data"][number];

type StockCategoryFilter = "all" | "oils" | "seeds" | "cakes" | "packaging";

function matchesStockFilter(
  item: { product_name: string; item_type: "product" | "packaging" },
  filter: StockCategoryFilter,
): boolean {
  if (filter === "all") return true;
  if (filter === "packaging") return item.item_type === "packaging";
  if (item.item_type === "packaging") return false;
  const n = item.product_name.toLowerCase();
  if (filter === "oils") return n.includes("oil");
  if (filter === "cakes") return n.includes("cake");
  if (filter === "seeds") return n.includes("seed");
  return true;
}

export function OperationsModule({
  principal,
  section,
  highlightItemName,
  initialOpenForm,
  preselectOrderId,
}: {
  principal: StaffPrincipal;
  section: "inventory" | "dispatch";
  highlightItemName?: string | undefined;
  initialOpenForm?: boolean | undefined;
  preselectOrderId?: string | undefined;
}) {
  const [inv, setInv] = useState<InventoryData | null>(null);
  const [catalogNames, setCatalogNames] = useState<string[]>([]);
  const [dispatches, setDispatches] = useState<DispatchRow[]>([]);
  const [orders, setOrders] = useState<{ id: string; order_number: string; customer_name: string }[]>([]);
  const [loading, setLoading] = useState(true);
  const [stockFilter, setStockFilter] = useState<StockCategoryFilter>("all");
  const [showStockForm, setShowStockForm] = useState(Boolean(initialOpenForm));
  const [showDispatchForm, setShowDispatchForm] = useState(
    Boolean(initialOpenForm || preselectOrderId),
  );
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ type: "success" | "error"; text: string } | null>(null);

  const canManageInv = hasPermission(principal.permissions, "inventory.manage");
  const canManageDispatch = hasPermission(principal.permissions, "dispatch.manage");

  async function load() {
    setLoading(true);
    if (section === "inventory") {
      const [res, catRes] = await Promise.all([
        fetchAdminInventory(),
        fetchAdminCatalog().catch(() => null),
      ]);
      if (res.ok) setInv(res.data);
      else setNotice({ type: "error", text: res.message });
      if (catRes && catRes.ok) {
        setCatalogNames(catRes.data.products.filter((p) => !p.archived_at).map((p) => p.name));
      }
    } else {
      const [dRes, oRes] = await Promise.all([
        fetchAdminDispatches(),
        fetchAdminOrders({ data: {} }),
      ]);
      if (dRes.ok) setDispatches(dRes.data);
      if (oRes.ok)
        setOrders(
          oRes.data
            .filter((o) => o.status !== "Cancelled")
            .map((o) => ({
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

  useEffect(() => {
    if (section === "inventory" && initialOpenForm) setShowStockForm(true);
    if (section === "dispatch" && (initialOpenForm || preselectOrderId)) setShowDispatchForm(true);
  }, [section, initialOpenForm, preselectOrderId]);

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
        setShowStockForm(false);
        setNotice({ type: "success", text: "Stock updated." });
        void load();
      } else {
        setNotice({ type: "error", text: res.message });
      }
    }

    return (
      <div className="space-y-5">
        {notice && <AdminAlert type={notice.type} message={notice.text} onDismiss={() => setNotice(null)} />}

        {lowStock.length > 0 && (
          <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 p-4 text-xs text-amber-200 space-y-1.5">
            <p className="flex items-center gap-1.5 font-semibold">
              <AlertTriangle className="h-4 w-4" /> Items Running Low ({lowStock.length})
            </p>
            {lowStock.map((item) => (
              <p key={item.id}>
                <strong>{item.product_name}</strong> ({item.warehouse}): {item.quantity} {item.unit}{" "}
                left (minimum set: {item.reorderLevel} {item.unit})
              </p>
            ))}
          </div>
        )}

        <div className="admin-card flex flex-wrap items-center justify-between gap-3 rounded-xl p-3.5">
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                ["all", "All Stock"],
                ["oils", "Edible Oils"],
                ["seeds", "Edible Seeds"],
                ["cakes", "De-oiled Cakes"],
                ["packaging", "Packaging"],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setStockFilter(key)}
                className={`rounded-lg px-3 py-1.5 text-xs font-medium transition cursor-pointer ${
                  stockFilter === key
                    ? "bg-primary/15 text-primary ring-1 ring-primary/30"
                    : "text-muted-foreground hover:bg-white/[0.05] hover:text-foreground"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          {canManageInv && (
            <button
              type="button"
              onClick={() => setShowStockForm((v) => !v)}
              className={adminBtnPrimary}
            >
              <Plus className="h-3.5 w-3.5" /> {showStockForm ? "Close Form" : "Add / Update Stock"}
            </button>
          )}
        </div>

        {canManageInv && showStockForm && (
          <form onSubmit={handleMovement} className="admin-card rounded-xl p-5 grid gap-4 sm:grid-cols-3">
            <div className="sm:col-span-3">
              <h3 className="text-sm font-semibold text-foreground">Update Stock</h3>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Pick a product or packaging item, enter how much came in or went out, and click Save.
              </p>
            </div>
            <label className="text-xs font-medium">
              Product / Item Name *
              <input
                name="productName"
                list="pf-stock-item-suggestions"
                required
                placeholder="Choose or type e.g. Yellow Mustard Oil"
                className={`${adminInput} mt-1`}
              />
              <datalist id="pf-stock-item-suggestions">
                {Array.from(
                  new Set([...catalogNames, ...inv.items.map((i) => i.product_name)]),
                ).map((name) => (
                  <option key={name} value={name} />
                ))}
              </datalist>
            </label>
            <label className="text-xs font-medium">
              Add or Remove?
              <select name="movementType" className={`${adminInput} mt-1`}>
                <option value="receipt">Stock Came In (+)</option>
                <option value="dispatch">Stock Went Out (−)</option>
                <option value="adjustment">Manual Correction (+ or −)</option>
                <option value="return">Buyer Returned (+)</option>
              </select>
            </label>
            <div className="grid grid-cols-2 gap-2">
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
            </div>
            <label className="text-xs font-medium">
              Godown / Warehouse *
              <input name="warehouse" required defaultValue="Jaipur Main Mill" className={`${adminInput} mt-1`} />
            </label>
            <label className="text-xs font-medium">
              Type
              <select name="itemType" className={`${adminInput} mt-1`}>
                <option value="product">Oils, Seeds &amp; De-oiled Cakes</option>
                <option value="packaging">Packaging (Tins, Drums, Bags)</option>
              </select>
            </label>
            <label className="text-xs font-medium">
              Low-Stock Alert Below (optional)
              <input name="reorderLevel" type="number" min="0" step="0.001" placeholder="e.g. 500" className={`${adminInput} mt-1`} />
            </label>
            <label className="text-xs font-medium">
              Batch / Bill No. (optional)
              <input name="reference" className={`${adminInput} mt-1`} />
            </label>
            <label className="text-xs font-medium sm:col-span-2">
              Notes (optional)
              <input name="notes" className={`${adminInput} mt-1`} />
            </label>
            <div className="sm:col-span-3 flex gap-2">
              <button type="submit" disabled={busy} className={adminBtnPrimary}>
                Save Stock Update
              </button>
              <button
                type="button"
                onClick={() => setShowStockForm(false)}
                className={adminBtnSecondary}
              >
                Cancel
              </button>
            </div>
          </form>
        )}

        {/* Current Balances */}
        <div className="admin-card overflow-hidden rounded-xl">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-3">
            <span className="font-semibold text-sm">Available Stock in Factory</span>
            <span className="text-xs text-muted-foreground">
              {inv.items.filter((i) => matchesStockFilter(i, stockFilter)).length} items
            </span>
          </div>
          {inv.items.filter((i) => matchesStockFilter(i, stockFilter)).length === 0 ? (
            <div className="p-8 text-center text-sm text-muted-foreground">
              No stock balances recorded for this filter yet.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="responsive-table w-full text-left text-sm">
                <thead className="bg-secondary/40 text-xs uppercase text-muted-foreground">
                  <tr>
                    <th className="px-4 py-2.5">Godown</th>
                    <th className="px-4 py-2.5">Type</th>
                    <th className="px-4 py-2.5">Item</th>
                    <th className="px-4 py-2.5">In Godown</th>
                    <th className="px-4 py-2.5">Reserved</th>
                    <th className="px-4 py-2.5">Net Available</th>
                    <th className="px-4 py-2.5">Low-Stock Alert</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {inv.items
                    .filter((i) => matchesStockFilter(i, stockFilter))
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
                      <td data-label="Godown" className="px-4 py-3">{item.warehouse}</td>
                      <td data-label="Type" className="px-4 py-3 capitalize text-xs text-muted-foreground">{item.item_type}</td>
                      <td data-label="Item" className="px-4 py-3 font-medium">{item.product_name}</td>
                      <td data-label="In Godown" className="px-4 py-3 tabular-nums text-muted-foreground">
                        {item.quantity} {item.unit}
                      </td>
                      <td data-label="Reserved" className="px-4 py-3 tabular-nums text-xs">
                        {item.reservedQuantity > 0 ? (
                          <span className="rounded-full border border-sky-500/25 bg-sky-500/15 px-2 py-0.5 font-medium text-sky-300">
                            {item.reservedQuantity} {item.unit}
                          </span>
                        ) : (
                          <span className="text-muted-foreground">—</span>
                        )}
                      </td>
                      <td data-label="Net Available" className="px-4 py-3 font-semibold tabular-nums">
                        {item.netAvailableQuantity} {item.unit}
                      </td>
                      <td data-label="Low-Stock Alert" className="px-4 py-3 text-xs">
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

  // DISPATCH / DELIVERIES VIEW
  return (
    <div className="space-y-5">
      {notice && <AdminAlert type={notice.type} message={notice.text} onDismiss={() => setNotice(null)} />}

      <div className="admin-card flex flex-wrap items-center justify-between gap-3 rounded-xl p-3.5">
        <p className="text-xs text-muted-foreground">
          Dispatch confirmed orders, enter truck / LR details, and mark orders delivered.
        </p>
        {canManageDispatch && (
          <button
            type="button"
            onClick={() => setShowDispatchForm((v) => !v)}
            className={adminBtnPrimary}
          >
            <Truck className="h-3.5 w-3.5" /> {showDispatchForm ? "Close Form" : "Dispatch Order"}
          </button>
        )}
      </div>

      {canManageDispatch && showDispatchForm && (
        <form
          key={preselectOrderId ?? "dispatch-form"}
          onSubmit={async (e) => {
            e.preventDefault();
            const form = e.currentTarget;
            const fd = new FormData(form);
            setBusy(true);
            const ewayBill = String(fd.get("ewayBillNumber") ?? "").trim();
            const rawNotes = String(fd.get("deliveryNotes") ?? "").trim();
            const combinedNotes = [ewayBill ? `E-Way Bill: ${ewayBill}` : "", rawNotes]
              .filter(Boolean)
              .join(" · ");
            const res = await saveAdminDispatchFn({
              data: {
                orderId: String(fd.get("orderId") ?? ""),
                warehouse: String(fd.get("warehouse") ?? ""),
                transporterName: String(fd.get("transporterName") ?? ""),
                vehicleNumber: String(fd.get("vehicleNumber") ?? ""),
                lrNumber: String(fd.get("lrNumber") ?? ""),
                dispatchDate: String(fd.get("dispatchDate") ?? ""),
                expectedArrival: String(fd.get("expectedArrival") ?? "") || undefined,
                deliveryNotes: combinedNotes,
                documentUrl: String(fd.get("documentUrl") ?? ""),
                status: String(fd.get("status") ?? "In Transit") as DispatchStatus,
                deductStock: fd.has("deductStock"),
              },
            });
            setBusy(false);
            if (res.ok) {
              form.reset();
              setShowDispatchForm(false);
              const stockMsg =
                res.data.stockDeductedCount > 0
                  ? ` Stock updated for ${res.data.stockDeductedCount} order ${res.data.stockDeductedCount === 1 ? "item" : "items"}.`
                  : "";
              setNotice({
                type: "success",
                text: `Delivery recorded and order status updated.${stockMsg}`,
              });
              void load();
            } else {
              setNotice({ type: "error", text: res.message });
            }
          }}
          className="admin-card rounded-xl p-5 grid gap-4 sm:grid-cols-3"
        >
          <h3 className="sm:col-span-3 text-sm font-semibold">Dispatch an Order</h3>
          {orders.length === 0 ? (
            <p className="sm:col-span-3 text-xs text-muted-foreground">
              No active orders available to dispatch yet.
            </p>
          ) : (
            <>
              <label className="text-xs font-medium">
                Order *
                <select
                  name="orderId"
                  required
                  defaultValue={preselectOrderId ?? ""}
                  className={`${adminInput} mt-1`}
                >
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
                LR / Bilty Number *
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
                Expected Arrival (optional)
                <input type="date" name="expectedArrival" className={`${adminInput} mt-1`} />
              </label>
              <label className="text-xs font-medium">
                E-Way Bill No. (optional)
                <input
                  name="ewayBillNumber"
                  placeholder="12-digit E-Way Bill No."
                  className={`${adminInput} mt-1 uppercase`}
                />
              </label>
              <label className="text-xs font-medium sm:col-span-2">
                Delivery Notes (optional)
                <input name="deliveryNotes" className={`${adminInput} mt-1`} />
              </label>
              <label className="text-xs font-medium">
                POD / Document Link (optional)
                <input name="documentUrl" className={`${adminInput} mt-1`} />
              </label>
              <label className="sm:col-span-3 inline-flex items-center gap-2 text-xs text-foreground">
                <input type="checkbox" name="deductStock" defaultChecked />
                Automatically deduct order quantities from available stock (once per order)
              </label>
              <div className="sm:col-span-3 flex gap-2">
                <button type="submit" disabled={busy} className={adminBtnPrimary}>
                  <Truck className="h-3.5 w-3.5" /> Save Dispatch
                </button>
                <button
                  type="button"
                  onClick={() => setShowDispatchForm(false)}
                  className={adminBtnSecondary}
                >
                  Cancel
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
              <div className="flex flex-wrap items-center gap-2">
                {d.document_url &&
                  (d.document_url.startsWith("doc:") ? (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={async () => {
                        setBusy(true);
                        const docId = d.document_url.slice(4);
                        const res = await downloadDocumentFn({ data: { id: docId } });
                        setBusy(false);
                        if (res.ok) {
                          downloadBase64File(res.data.base64, res.data.fileName, res.data.mimeType);
                        } else {
                          setNotice({ type: "error", text: res.message });
                        }
                      }}
                      className={adminBtnSecondary}
                    >
                      <ExternalLink className="h-3.5 w-3.5" /> View POD
                    </button>
                  ) : (
                    <a
                      href={d.document_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={adminBtnSecondary}
                    >
                      <ExternalLink className="h-3.5 w-3.5" /> View POD
                    </a>
                  ))}
                {canManageDispatch && (
                  <label className={`${adminBtnSecondary} cursor-pointer`}>
                    <Upload className="h-3.5 w-3.5" />
                    <span>{d.document_url ? "Replace POD" : "Upload POD"}</span>
                    <input
                      type="file"
                      accept="image/*,application/pdf"
                      className="hidden"
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        if (!file) return;
                        setBusy(true);
                        try {
                          const base64Data = await readFileAsBase64(file);
                          const upRes = await uploadDocumentFn({
                            data: {
                              title: `POD — ${d.dispatch_number}`,
                              category: "Dispatch",
                              originalName: file.name,
                              mimeType: file.type || "application/pdf",
                              base64Data,
                              isConfidential: true,
                              notes: `Proof of delivery for ${d.dispatch_number} (${d.order_number})`,
                            },
                          });
                          if (!upRes.ok) {
                            setNotice({ type: "error", text: upRes.message });
                            return;
                          }
                          const saveRes = await saveAdminDispatchFn({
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
                              documentUrl: `doc:${upRes.data.id}`,
                              status: d.status,
                            },
                          });
                          if (saveRes.ok) {
                            setNotice({
                              type: "success",
                              text: `Proof of Delivery uploaded for ${d.dispatch_number}.`,
                            });
                            void load();
                          } else {
                            setNotice({ type: "error", text: saveRes.message });
                          }
                        } catch (err) {
                          setNotice({
                            type: "error",
                            text: err instanceof Error ? err.message : "Could not upload POD.",
                          });
                        } finally {
                          setBusy(false);
                          e.target.value = "";
                        }
                      }}
                    />
                  </label>
                )}
                <button
                  type="button"
                  disabled={busy}
                  onClick={async () => {
                    setBusy(true);
                    const res = await downloadDeliveryChallanPdfFn({ data: { id: d.id } });
                    setBusy(false);
                    if (res.ok) {
                      downloadBase64File(res.data.base64, res.data.fileName, "application/pdf");
                    } else {
                      setNotice({ type: "error", text: res.message });
                    }
                  }}
                  className={adminBtnSecondary}
                >
                  <FileText className="h-3.5 w-3.5" /> Challan PDF
                </button>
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
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
