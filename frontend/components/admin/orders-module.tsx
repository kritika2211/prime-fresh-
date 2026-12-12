import { useEffect, useState, type FormEvent } from "react";
import { FileDown, Plus, Trash2, Truck } from "lucide-react";
import {
  createManualOrderFn,
  fetchAdminCatalog,
  fetchAdminCustomers,
  fetchAdminOrders,
  downloadQuotationPdfFn,
  updateAdminOrderFn,
} from "@backend/routes/admin.routes";
import { hasPermission } from "@backend/middlewares/rbac";
import {
  ORDER_STATUSES,
  PAYMENT_STATUSES,
  QUANTITY_UNITS,
  formatDateIN,
  formatINR,
  type OrderStatus,
  type PaymentStatus,
  type QuotationLineInput,
  type StaffPrincipal,
} from "@backend/models/types";
import {
  AdminAlert,
  AdminEmpty,
  AdminLoading,
  StatusBadge,
  adminBtnDanger,
  adminBtnPrimary,
  adminBtnSecondary,
  adminInput,
  downloadBase64File,
} from "./admin-ui";

type OrderRow = Extract<Awaited<ReturnType<typeof fetchAdminOrders>>, { ok: true }>["data"][number];

export function OrdersModule({
  principal,
  highlightOrderId,
  onOpenDispatch,
}: {
  principal: StaffPrincipal;
  highlightOrderId?: string | undefined;
  onOpenDispatch: () => void;
}) {
  const [rows, setRows] = useState<OrderRow[]>([]);
  const [customers, setCustomers] = useState<{ id: string; business_name: string }[]>([]);
  const [products, setProducts] = useState<{ id: string; name: string }[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState("All");
  const [creating, setCreating] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ type: "success" | "error"; text: string } | null>(null);

  const [lines, setLines] = useState<QuotationLineInput[]>([
    {
      productId: "",
      productName: "Yellow Mustard Oil",
      packaging: "",
      quantity: 100,
      unit: "kg",
      unitPricePaise: 0,
      gstRateBps: 500,
    },
  ]);

  const canManage = hasPermission(principal.permissions, "orders.manage");

  async function loadAll() {
    setLoading(true);
    const [oRes, cRes, pRes] = await Promise.all([
      fetchAdminOrders({ data: { status: statusFilter } }),
      fetchAdminCustomers({ data: {} }),
      fetchAdminCatalog(),
    ]);
    if (oRes.ok) setRows(oRes.data);
    if (cRes.ok) setCustomers(cRes.data.map((c) => ({ id: c.id, business_name: c.business_name })));
    if (pRes.ok) setProducts(pRes.data.products.filter((p) => !p.archived_at).map((p) => ({ id: p.id, name: p.name })));
    setLoading(false);
  }

  useEffect(() => {
    void loadAll();
  }, [statusFilter]);

  useEffect(() => {
    if (!highlightOrderId || loading) return;
    const el = document.getElementById(`order-card-${highlightOrderId}`);
    if (el) el.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [highlightOrderId, loading]);

  async function handleManualOrder(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    setBusy(true);
    const res = await createManualOrderFn({
      data: {
        customerId: String(fd.get("customerId") ?? ""),
        items: lines,
        discountPaise: Math.round(Number(fd.get("discount") ?? 0) * 100),
        freightPaise: Math.round(Number(fd.get("freight") ?? 0) * 100),
        deliveryAddress: String(fd.get("deliveryAddress") ?? ""),
        expectedDeliveryDate: String(fd.get("expectedDeliveryDate") ?? "") || undefined,
        notes: String(fd.get("notes") ?? ""),
      },
    });
    setBusy(false);
    if (res.ok) {
      setCreating(false);
      setNotice({ type: "success", text: `Manual order ${res.data.orderNumber} created.` });
      void loadAll();
    } else {
      setNotice({ type: "error", text: res.message });
    }
  }

  return (
    <div className="space-y-5">
      {notice && <AdminAlert type={notice.type} message={notice.text} onDismiss={() => setNotice(null)} />}

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card p-4">
        <div className="flex flex-wrap gap-2">
          {(["All", ...ORDER_STATUSES] as const).map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              className={statusFilter === st ? adminBtnPrimary : adminBtnSecondary}
            >
              {st}
            </button>
          ))}
        </div>
        {canManage && (
          <button type="button" onClick={() => setCreating((v) => !v)} className={adminBtnPrimary}>
            <Plus className="h-4 w-4" /> {creating ? "Close Form" : "Create Manual Order"}
          </button>
        )}
      </div>

      {creating && canManage && (
        <form onSubmit={handleManualOrder} className="rounded-xl border border-border bg-card p-6 space-y-4">
          <h3 className="font-display text-2xl">Create Manual Commercial Order</h3>
          <div className="grid gap-4 sm:grid-cols-3">
            <label className="text-xs font-medium">
              Customer *
              <select name="customerId" required className={`${adminInput} mt-1`}>
                <option value="">Select customer…</option>
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.business_name}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-xs font-medium">
              Expected Delivery Date
              <input type="date" name="expectedDeliveryDate" className={`${adminInput} mt-1`} />
            </label>
            <label className="text-xs font-medium">
              Delivery Address *
              <input name="deliveryAddress" required className={`${adminInput} mt-1`} />
            </label>
          </div>

          <div className="space-y-2">
            {lines.map((line, idx) => (
              <div key={idx} className="grid gap-2 sm:grid-cols-6 items-end rounded-lg border border-border p-3">
                <label className="text-xs sm:col-span-2">
                  Product
                  <select
                    value={line.productName}
                    onChange={(e) =>
                      setLines(lines.map((l, i) => (i === idx ? { ...l, productName: e.target.value } : l)))
                    }
                    className={`${adminInput} mt-1`}
                  >
                    {products.map((p) => (
                      <option key={p.id}>{p.name}</option>
                    ))}
                  </select>
                </label>
                <label className="text-xs">
                  Qty
                  <input
                    type="number"
                    min="0.001"
                    step="any"
                    value={line.quantity}
                    onChange={(e) =>
                      setLines(lines.map((l, i) => (i === idx ? { ...l, quantity: Number(e.target.value) } : l)))
                    }
                    className={`${adminInput} mt-1`}
                  />
                </label>
                <label className="text-xs">
                  Unit
                  <select
                    value={line.unit}
                    onChange={(e) =>
                      setLines(lines.map((l, i) => (i === idx ? { ...l, unit: e.target.value } : l)))
                    }
                    className={`${adminInput} mt-1`}
                  >
                    {QUANTITY_UNITS.map((u) => (
                      <option key={u}>{u}</option>
                    ))}
                  </select>
                </label>
                <label className="text-xs">
                  Rate (₹)
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={line.unitPricePaise / 100}
                    onChange={(e) =>
                      setLines(
                        lines.map((l, i) =>
                          i === idx ? { ...l, unitPricePaise: Math.round(Number(e.target.value) * 100) } : l,
                        ),
                      )
                    }
                    className={`${adminInput} mt-1`}
                  />
                </label>
                <div className="flex gap-1">
                  <label className="text-xs flex-1">
                    GST %
                    <input
                      type="number"
                      min="0"
                      max="100"
                      value={line.gstRateBps / 100}
                      onChange={(e) =>
                        setLines(
                          lines.map((l, i) =>
                            i === idx ? { ...l, gstRateBps: Math.round(Number(e.target.value) * 100) } : l,
                          ),
                        )
                      }
                      className={`${adminInput} mt-1`}
                    />
                  </label>
                  {lines.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setLines(lines.filter((_, i) => i !== idx))}
                      className={adminBtnDanger}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
            ))}
            <button
              type="button"
              onClick={() =>
                setLines([
                  ...lines,
                  {
                    productId: "",
                    productName: products[0]?.name ?? "Yellow Mustard Oil",
                    packaging: "",
                    quantity: 100,
                    unit: "kg",
                    unitPricePaise: 0,
                    gstRateBps: 500,
                  },
                ])
              }
              className={adminBtnSecondary}
            >
              <Plus className="h-3.5 w-3.5" /> Add Line
            </button>
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <label className="text-xs font-medium">
              Discount (₹)
              <input name="discount" type="number" min="0" step="0.01" defaultValue="0" className={`${adminInput} mt-1`} />
            </label>
            <label className="text-xs font-medium">
              Freight (₹)
              <input name="freight" type="number" min="0" step="0.01" defaultValue="0" className={`${adminInput} mt-1`} />
            </label>
            <label className="text-xs font-medium">
              Internal Notes
              <input name="notes" className={`${adminInput} mt-1`} />
            </label>
          </div>

          <button type="submit" disabled={busy} className={adminBtnPrimary}>
            Create Order
          </button>
        </form>
      )}

      {loading ? (
        <AdminLoading label="Loading orders…" />
      ) : rows.length === 0 ? (
        <AdminEmpty
          title="No commercial orders yet"
          description="Convert an accepted quotation into an order or create a manual order above."
        />
      ) : (
        <div className="space-y-4">
          {rows.map((o) => (
            <div
              key={o.id}
              id={`order-card-${o.id}`}
              className={`rounded-2xl border bg-card p-5 shadow-sm space-y-4 transition ${
                highlightOrderId === o.id
                  ? "border-primary ring-2 ring-primary/25"
                  : "border-border"
              }`}
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-sm font-bold text-primary">{o.order_number}</span>
                    <StatusBadge status={o.status} />
                    <StatusBadge status={o.payment_status} />
                    {o.quotation_number && (
                      <span className="text-xs text-muted-foreground">From {o.quotation_number}</span>
                    )}
                  </div>
                  <h4 className="mt-1 font-display text-2xl">{o.customer_name}</h4>
                  <p className="text-xs text-muted-foreground">
                    Created {formatDateIN(o.created_at)}
                    {o.expected_delivery_date ? ` · Expected Delivery: ${o.expected_delivery_date}` : ""}
                    {o.delivery_address ? ` · ${o.delivery_address}` : ""}
                  </p>
                </div>
                <div className="text-right">
                  <p className="font-display text-3xl">{formatINR(o.total_paise)}</p>
                  <p className="text-xs text-muted-foreground">
                    Paid: {formatINR(o.paid_paise)} · Balance: {formatINR(o.total_paise - o.paid_paise)}
                  </p>
                </div>
              </div>

              <div className="text-xs space-y-1 border-t border-border pt-3">
                {o.items.map((i) => (
                  <p key={i.id}>
                    <strong>{i.product_name}</strong> · {i.quantity} {i.unit} ×{" "}
                    {formatINR(i.unit_price_paise)} = {formatINR(i.line_total_paise)}
                  </p>
                ))}
              </div>

              {o.dispatches.length > 0 && (
                <div className="rounded-lg bg-secondary/40 px-3 py-2 text-xs">
                  {o.dispatches.map((d) => (
                    <p key={d.id}>
                      Dispatch <strong>{d.dispatch_number}</strong> · {d.transporter_name || "Transporter TBD"}{" "}
                      {d.lr_number ? `· LR #${d.lr_number}` : ""} · <strong>{d.status}</strong>
                    </p>
                  ))}
                </div>
              )}

              {canManage && (
                <div className="flex flex-wrap items-end gap-3 border-t border-border pt-3">
                  <label className="text-xs font-medium">
                    Order Status
                    <select
                      disabled={busy}
                      value={o.status}
                      onChange={async (e) => {
                        setBusy(true);
                        const res = await updateAdminOrderFn({
                          data: { id: o.id, status: e.target.value as OrderStatus },
                        });
                        setBusy(false);
                        if (res.ok) {
                          setNotice({ type: "success", text: `Order ${o.order_number} marked ${e.target.value}.` });
                          void loadAll();
                        }
                      }}
                      className={`${adminInput} mt-1 w-auto py-1.5 text-xs`}
                    >
                      {ORDER_STATUSES.map((st) => (
                        <option key={st}>{st}</option>
                      ))}
                    </select>
                  </label>

                  <label className="text-xs font-medium">
                    Payment Status
                    <select
                      disabled={busy}
                      value={o.payment_status}
                      onChange={async (e) => {
                        const nextPay = e.target.value as PaymentStatus;
                        setBusy(true);
                        const res = await updateAdminOrderFn({
                          data: {
                            id: o.id,
                            paymentStatus: nextPay,
                            paidPaise: nextPay === "Paid" ? o.total_paise : nextPay === "Unpaid" ? 0 : o.paid_paise,
                          },
                        });
                        setBusy(false);
                        if (res.ok) void loadAll();
                      }}
                      className={`${adminInput} mt-1 w-auto py-1.5 text-xs`}
                    >
                      {PAYMENT_STATUSES.map((st) => (
                        <option key={st}>{st}</option>
                      ))}
                    </select>
                  </label>

                  <button type="button" onClick={onOpenDispatch} className={adminBtnSecondary}>
                    <Truck className="h-3.5 w-3.5" /> Manage Delivery
                  </button>

                  {o.quotation_id && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={async () => {
                        setBusy(true);
                        const res = await downloadQuotationPdfFn({
                          data: { id: o.quotation_id! },
                        });
                        setBusy(false);
                        if (res.ok) {
                          downloadBase64File(
                            res.data.base64,
                            res.data.fileName,
                            "application/pdf",
                          );
                        } else {
                          setNotice({ type: "error", text: res.message });
                        }
                      }}
                      className={adminBtnSecondary}
                    >
                      <FileDown className="h-3.5 w-3.5" /> Quotation PDF
                    </button>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
