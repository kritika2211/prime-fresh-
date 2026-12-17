import { useEffect, useState, type FormEvent } from "react";
import { ArrowRightCircle, Download, Plus, Trash2 } from "lucide-react";
import {
  convertQuotationToOrderFn,
  createAdminQuotationFn,
  downloadQuotationPdfFn,
  fetchAdminCatalog,
  fetchAdminCustomers,
  fetchAdminQuotations,
  updateQuotationStatusFn,
} from "@backend/routes/admin.routes";
import { hasPermission } from "@backend/middlewares/rbac";
import {
  QUANTITY_UNITS,
  QUOTATION_STATUSES,
  calculateQuotationTotals,
  formatDateIN,
  formatINR,
  type QuotationLineInput,
  type QuotationStatus,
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
  formatStatusLabel,
} from "./admin-ui";

type QuotationRow = Extract<
  Awaited<ReturnType<typeof fetchAdminQuotations>>,
  { ok: true }
>["data"][number];

export type QuotationDraftPrefill = {
  customerId: string;
  enquiryId?: string;
  productName?: string;
  quantity?: number;
  unit?: string;
  packaging?: string;
};

export function QuotationsModule({
  principal,
  prefill,
  initialOpenForm,
  onPrefillConsumed,
  onOrderCreated,
}: {
  principal: StaffPrincipal;
  prefill?: QuotationDraftPrefill | null;
  initialOpenForm?: boolean | undefined;
  onPrefillConsumed?: () => void;
  onOrderCreated?: () => void;
}) {
  const [rows, setRows] = useState<QuotationRow[]>([]);
  const [customers, setCustomers] = useState<{ id: string; business_name: string }[]>([]);
  const [products, setProducts] = useState<{ id: string; name: string }[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState("All");
  const [creating, setCreating] = useState(Boolean(prefill || initialOpenForm));
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ type: "success" | "error"; text: string } | null>(null);

  const [customerId, setCustomerId] = useState(prefill?.customerId ?? "");
  const [enquiryId, setEnquiryId] = useState(prefill?.enquiryId ?? "");
  const [lines, setLines] = useState<QuotationLineInput[]>([
    {
      productId: "",
      productName: prefill?.productName || "Yellow Mustard Oil",
      packaging: prefill?.packaging || "",
      quantity: prefill?.quantity || 100,
      unit: prefill?.unit || "kg",
      unitPricePaise: 0,
      gstRateBps: 500,
    },
  ]);
  const [discountRupees, setDiscountRupees] = useState("0");
  const [freightRupees, setFreightRupees] = useState("0");

  const canManage = hasPermission(principal.permissions, "quotations.manage");
  const canCreateOrder = hasPermission(principal.permissions, "orders.manage");

  async function loadAll() {
    setLoading(true);
    const [qRes, cRes, pRes] = await Promise.all([
      fetchAdminQuotations({ data: { status: statusFilter } }),
      fetchAdminCustomers({ data: {} }),
      fetchAdminCatalog(),
    ]);
    if (qRes.ok) setRows(qRes.data);
    if (cRes.ok) setCustomers(cRes.data.map((c) => ({ id: c.id, business_name: c.business_name })));
    if (pRes.ok)
      setProducts(
        pRes.data.products.filter((p) => !p.archived_at).map((p) => ({ id: p.id, name: p.name })),
      );
    setLoading(false);
  }

  useEffect(() => {
    void loadAll();
  }, [statusFilter]);

  useEffect(() => {
    if (initialOpenForm) setCreating(true);
  }, [initialOpenForm]);

  useEffect(() => {
    if (prefill) {
      setCreating(true);
      setCustomerId(prefill.customerId);
      setEnquiryId(prefill.enquiryId ?? "");
      if (prefill.productName) {
        setLines([
          {
            productId: "",
            productName: prefill.productName,
            packaging: prefill.packaging || "",
            quantity: prefill.quantity || 100,
            unit: prefill.unit || "kg",
            unitPricePaise: 0,
            gstRateBps: 500,
          },
        ]);
      }
      onPrefillConsumed?.();
    }
  }, [prefill]);

  const previewCalc = (() => {
    try {
      return calculateQuotationTotals(
        lines,
        Math.round(Number(discountRupees || 0) * 100),
        Math.round(Number(freightRupees || 0) * 100),
      );
    } catch (err) {
      return { error: err instanceof Error ? err.message : "Invalid line values" };
    }
  })();

  async function handleCreate(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    setBusy(true);
    const res = await createAdminQuotationFn({
      data: {
        customerId,
        enquiryId: enquiryId || null,
        status: String(fd.get("status") ?? "Draft") as QuotationStatus,
        items: lines,
        discountPaise: Math.round(Number(discountRupees || 0) * 100),
        freightPaise: Math.round(Number(freightRupees || 0) * 100),
        paymentTerms: String(fd.get("paymentTerms") ?? ""),
        validityDate: String(fd.get("validityDate") ?? ""),
        notes: String(fd.get("notes") ?? ""),
      },
    });
    setBusy(false);
    if (res.ok) {
      setCreating(false);
      setEnquiryId("");
      setNotice({
        type: "success",
        text: `Quotation ${res.data.quotationNumber} created (${formatINR(res.data.totalPaise)}).`,
      });
      void loadAll();
    } else {
      setNotice({ type: "error", text: res.message });
    }
  }

  async function handleDownloadPdf(id: string) {
    setBusy(true);
    const res = await downloadQuotationPdfFn({ data: { id } });
    setBusy(false);
    if (res.ok) {
      downloadBase64File(res.data.base64, res.data.fileName, "application/pdf");
      setNotice({ type: "success", text: `Downloaded ${res.data.fileName}` });
    } else {
      setNotice({ type: "error", text: res.message });
    }
  }

  async function handleConvertToOrder(quotationId: string) {
    if (!window.confirm("Convert this accepted quotation into a confirmed commercial order?")) return;
    setBusy(true);
    const res = await convertQuotationToOrderFn({ data: { quotationId } });
    setBusy(false);
    if (res.ok) {
      setNotice({
        type: "success",
        text: `Order ${res.data.orderNumber} created from quotation.`,
      });
      void loadAll();
      onOrderCreated?.();
    } else {
      setNotice({ type: "error", text: res.message });
    }
  }

  const defaultValidity = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10);

  return (
    <div className="space-y-5">
      {notice && <AdminAlert type={notice.type} message={notice.text} onDismiss={() => setNotice(null)} />}

      <div className="admin-card flex flex-wrap items-center justify-between gap-3 rounded-xl p-3.5">
        <div className="flex flex-wrap items-center gap-1.5">
          {(["All", "Draft", "Sent", "Accepted"] as const).map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              className={`rounded-lg px-3 py-1.5 text-xs font-medium transition cursor-pointer ${
                statusFilter === st
                  ? "bg-primary/15 text-primary ring-1 ring-primary/30"
                  : "text-muted-foreground hover:bg-white/[0.05] hover:text-foreground"
              }`}
            >
              {st === "All" ? "All" : formatStatusLabel(st)}
            </button>
          ))}
        </div>
        {canManage && (
          <button type="button" onClick={() => setCreating((v) => !v)} className={adminBtnPrimary}>
            <Plus className="h-3.5 w-3.5" /> {creating ? "Close Form" : "New Quotation"}
          </button>
        )}
      </div>

      {creating && canManage && (
        <form onSubmit={handleCreate} className="admin-card rounded-xl p-6 space-y-5">
          <h3 className="text-lg font-semibold tracking-tight">Create Price Offer</h3>
          {customers.length === 0 ? (
            <p className="text-sm text-destructive">
              Create or convert a Customer first before generating a quotation.
            </p>
          ) : (
            <>
              <div className="grid gap-4 sm:grid-cols-3">
                <label className="text-xs font-medium">
                  Customer *
                  <select
                    required
                    value={customerId}
                    onChange={(e) => setCustomerId(e.target.value)}
                    className={`${adminInput} mt-1`}
                  >
                    <option value="">Select customer…</option>
                    {customers.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.business_name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="text-xs font-medium">
                  Initial Status
                  <select name="status" defaultValue="Draft" className={`${adminInput} mt-1`}>
                    <option value="Draft">Draft</option>
                    <option value="Sent">Sent</option>
                    <option value="Accepted">Accepted</option>
                  </select>
                </label>
                <label className="text-xs font-medium">
                  Valid Until *
                  <input type="date" name="validityDate" required defaultValue={defaultValidity} className={`${adminInput} mt-1`} />
                </label>
              </div>

              {/* Line Items */}
              <div className="space-y-3 border-t border-border pt-4">
                <div className="flex items-center justify-between">
                  <h4 className="text-sm font-semibold">Line Items (server-verified calculations)</h4>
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
                    <Plus className="h-3.5 w-3.5" /> Add Product Line
                  </button>
                </div>

                {lines.map((line, idx) => (
                  <div
                    key={idx}
                    className="grid gap-2 rounded-lg border border-border bg-secondary/30 p-3 sm:grid-cols-7 items-end"
                  >
                    <label className="text-xs sm:col-span-2">
                      Product
                      <select
                        value={line.productName}
                        onChange={(e) => {
                          const p = products.find((x) => x.name === e.target.value);
                          setLines(
                            lines.map((l, i) =>
                              i === idx ? { ...l, productName: e.target.value, productId: p?.id ?? "" } : l,
                            ),
                          );
                        }}
                        className={`${adminInput} mt-1`}
                      >
                        {Array.from(new Set([...products.map((p) => p.name), line.productName])).map(
                          (name) => (
                            <option key={name} value={name}>
                              {name}
                            </option>
                          ),
                        )}
                      </select>
                    </label>
                    <label className="text-xs">
                      Packaging
                      <input
                        value={line.packaging}
                        placeholder="e.g. 15 kg tin"
                        onChange={(e) =>
                          setLines(lines.map((l, i) => (i === idx ? { ...l, packaging: e.target.value } : l)))
                        }
                        className={`${adminInput} mt-1`}
                      />
                    </label>
                    <label className="text-xs">
                      Qty
                      <input
                        type="number"
                        step="any"
                        min="0.001"
                        required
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
                      Unit Price (₹)
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        required
                        value={line.unitPricePaise / 100}
                        onChange={(e) =>
                          setLines(
                            lines.map((l, i) =>
                              i === idx
                                ? { ...l, unitPricePaise: Math.round(Number(e.target.value) * 100) }
                                : l,
                            ),
                          )
                        }
                        className={`${adminInput} mt-1`}
                      />
                    </label>
                    <div className="flex items-end gap-1.5">
                      <label className="text-xs flex-1">
                        GST %
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          max="100"
                          value={line.gstRateBps / 100}
                          onChange={(e) =>
                            setLines(
                              lines.map((l, i) =>
                                i === idx
                                  ? { ...l, gstRateBps: Math.round(Number(e.target.value) * 100) }
                                  : l,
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
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <label className="text-xs font-medium">
                  Trade Discount (₹)
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={discountRupees}
                    onChange={(e) => setDiscountRupees(e.target.value)}
                    className={`${adminInput} mt-1`}
                  />
                </label>
                <label className="text-xs font-medium">
                  Freight Charges (₹)
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={freightRupees}
                    onChange={(e) => setFreightRupees(e.target.value)}
                    className={`${adminInput} mt-1`}
                  />
                </label>
                <label className="text-xs font-medium">
                  Payment Terms *
                  <textarea
                    name="paymentTerms"
                    rows={2}
                    required
                    defaultValue="50% advance with order confirmation, balance prior to dispatch."
                    className={`${adminInput} mt-1`}
                  />
                </label>
                <label className="text-xs font-medium">
                  Additional Notes
                  <textarea name="notes" rows={2} className={`${adminInput} mt-1`} />
                </label>
              </div>

              {/* Financial Summary */}
              <div className="rounded-xl border border-border bg-secondary/40 p-4 text-sm">
                {"error" in previewCalc ? (
                  <p className="text-destructive">{previewCalc.error}</p>
                ) : (
                  <div className="grid gap-2 sm:grid-cols-5">
                    <div>
                      <span className="block text-xs text-muted-foreground">Subtotal</span>
                      <strong>{formatINR(previewCalc.subtotalPaise)}</strong>
                    </div>
                    <div>
                      <span className="block text-xs text-muted-foreground">Discount</span>
                      <strong>- {formatINR(previewCalc.discountPaise)}</strong>
                    </div>
                    <div>
                      <span className="block text-xs text-muted-foreground">GST Tax</span>
                      <strong>{formatINR(previewCalc.taxPaise)}</strong>
                    </div>
                    <div>
                      <span className="block text-xs text-muted-foreground">Freight</span>
                      <strong>{formatINR(previewCalc.freightPaise)}</strong>
                    </div>
                    <div>
                      <span className="block text-xs text-primary font-semibold">Grand Total</span>
                      <strong className="text-lg text-primary">
                        {formatINR(previewCalc.totalPaise)}
                      </strong>
                    </div>
                  </div>
                )}
              </div>

              <div className="flex gap-3">
                <button type="submit" disabled={busy || "error" in previewCalc} className={adminBtnPrimary}>
                  {busy ? "Saving…" : "Save Quotation"}
                </button>
                <button type="button" onClick={() => setCreating(false)} className={adminBtnSecondary}>
                  Cancel
                </button>
              </div>
            </>
          )}
        </form>
      )}

      {loading ? (
        <AdminLoading label="Loading quotations…" />
      ) : rows.length === 0 ? (
        <AdminEmpty
          title="No quotations found"
          description="Generate an itemized GST quotation from a customer profile or directly from an enquiry."
        />
      ) : (
        <div className="space-y-4">
          {rows.map((q) => (
            <div key={q.id} className="rounded-xl border border-border bg-card p-5 shadow-sm space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2.5">
                    <span className="font-mono text-sm font-bold text-primary">
                      {q.quotation_number}
                    </span>
                    <StatusBadge status={q.status} />
                    {q.order_number && (
                      <span className="rounded-full border border-emerald-500/25 bg-emerald-500/15 px-2.5 py-0.5 text-xs font-medium text-emerald-300">
                        Order: {q.order_number}
                      </span>
                    )}
                  </div>
                  <h4 className="mt-1 font-display text-2xl">{q.customer_name}</h4>
                  <p className="text-xs text-muted-foreground">
                    Issued {formatDateIN(q.created_at)} · Valid until {q.validity_date}
                  </p>
                </div>
                <div className="text-right">
                  <p className="text-xs text-muted-foreground">Total Payable</p>
                  <p className="font-display text-3xl text-foreground">{formatINR(q.total_paise)}</p>
                  <p className="text-[11px] text-muted-foreground">
                    Tax {formatINR(q.tax_paise)} · Freight {formatINR(q.freight_paise)}
                  </p>
                </div>
              </div>

              <div className="overflow-x-auto rounded-lg border border-border">
                <table className="responsive-table w-full text-left text-xs">
                  <thead className="bg-secondary/40 text-muted-foreground">
                    <tr>
                      <th className="px-3 py-2">Product</th>
                      <th className="px-3 py-2">Quantity</th>
                      <th className="px-3 py-2">Rate</th>
                      <th className="px-3 py-2">GST</th>
                      <th className="px-3 py-2 text-right">Line Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {q.items.map((item) => (
                      <tr key={item.id}>
                        <td data-label="Product" className="px-3 py-2 font-medium">
                          {item.product_name}
                          {item.packaging ? ` (${item.packaging})` : ""}
                        </td>
                        <td data-label="Quantity" className="px-3 py-2">
                          {item.quantity} {item.unit}
                        </td>
                        <td data-label="Rate" className="px-3 py-2">{formatINR(item.unit_price_paise)}</td>
                        <td data-label="GST" className="px-3 py-2">{(item.gst_rate_bps / 100).toFixed(2)}%</td>
                        <td data-label="Line Total" className="px-3 py-2 text-right font-semibold">
                          {formatINR(item.line_total_paise)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-3">
                <div className="flex flex-wrap items-center gap-2">
                  {canManage && (
                    <select
                      aria-label={`Update status for ${q.quotation_number}`}
                      disabled={busy}
                      value={q.status}
                      onChange={async (e) => {
                        setBusy(true);
                        const res = await updateQuotationStatusFn({
                          data: { id: q.id, status: e.target.value as QuotationStatus },
                        });
                        setBusy(false);
                        if (res.ok) {
                          setNotice({ type: "success", text: `Status updated to ${e.target.value}.` });
                          void loadAll();
                        }
                      }}
                      className={`${adminInput} w-auto py-1.5 text-xs`}
                    >
                      {QUOTATION_STATUSES.map((st) => (
                        <option key={st}>{st}</option>
                      ))}
                    </select>
                  )}
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleDownloadPdf(q.id)}
                    className={adminBtnSecondary}
                  >
                    <Download className="h-3.5 w-3.5" /> Download PDF
                  </button>
                  {canCreateOrder && q.status === "Accepted" && !q.order_id && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleConvertToOrder(q.id)}
                      className={adminBtnPrimary}
                    >
                      <ArrowRightCircle className="h-3.5 w-3.5" /> Convert to Order
                    </button>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
