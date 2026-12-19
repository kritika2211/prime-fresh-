import { useEffect, useState, type FormEvent } from "react";
import { ArrowRightCircle, Download, Plus, Trash2, X } from "lucide-react";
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
  AdminExpandable,
  AdminLoading,
  AdminSegmentedTabs,
  StatusBadge,
  adminBtnCompact,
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
        text: `Quote ${res.data.quotationNumber} created (${formatINR(res.data.totalPaise)}).`,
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
    if (!window.confirm("Convert this accepted quote into an order?")) return;
    setBusy(true);
    const res = await convertQuotationToOrderFn({ data: { quotationId } });
    setBusy(false);
    if (res.ok) {
      setNotice({
        type: "success",
        text: `Order ${res.data.orderNumber} created.`,
      });
      void loadAll();
      onOrderCreated?.();
    } else {
      setNotice({ type: "error", text: res.message });
    }
  }

  const defaultValidity = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10);

  return (
    <div className="space-y-3.5 lg:space-y-5">
      {notice && (
        <AdminAlert type={notice.type} message={notice.text} onDismiss={() => setNotice(null)} />
      )}

      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <AdminSegmentedTabs
          ariaLabel="Quote status filter"
          active={statusFilter}
          onChange={setStatusFilter}
          tabs={[
            { key: "All", label: "All" },
            { key: "Draft", label: "Draft" },
            { key: "Sent", label: "Sent" },
            { key: "Accepted", label: "Accepted" },
          ]}
        />
        {canManage && (
          <button
            type="button"
            onClick={() => setCreating((v) => !v)}
            className={`${adminBtnPrimary} w-full sm:w-auto`}
          >
            {creating ? (
              <>
                <X className="h-4 w-4" /> Close Form
              </>
            ) : (
              <>
                <Plus className="h-4 w-4" /> New Quote
              </>
            )}
          </button>
        )}
      </div>

      {creating && canManage && (
        <form onSubmit={handleCreate} className="admin-card rounded-2xl p-4 sm:p-5 space-y-4">
          <h3 className="text-base font-semibold tracking-tight">New Price Quote</h3>
          {customers.length === 0 ? (
            <p className="text-sm text-destructive">
              Add a customer first before creating a quote.
            </p>
          ) : (
            <>
              <div className="grid gap-3 sm:grid-cols-3">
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
                  Status
                  <select name="status" defaultValue="Draft" className={`${adminInput} mt-1`}>
                    <option value="Draft">Draft</option>
                    <option value="Sent">Sent</option>
                    <option value="Accepted">Accepted</option>
                  </select>
                </label>
                <label className="text-xs font-medium">
                  Valid Until *
                  <input
                    type="date"
                    name="validityDate"
                    required
                    defaultValue={defaultValidity}
                    className={`${adminInput} mt-1`}
                  />
                </label>
              </div>

              <div className="space-y-3 border-t border-border pt-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="text-xs sm:text-sm font-semibold">Products &amp; Rates</h4>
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
                    <Plus className="h-3.5 w-3.5" /> Add Item
                  </button>
                </div>

                {lines.map((line, idx) => (
                  <div
                    key={idx}
                    className="rounded-xl border border-border bg-secondary/30 p-3 space-y-2.5"
                  >
                    <div className="flex items-end gap-2">
                      <label className="text-xs font-medium flex-1">
                        Product
                        <select
                          value={line.productName}
                          onChange={(e) => {
                            const p = products.find((x) => x.name === e.target.value);
                            setLines(
                              lines.map((l, i) =>
                                i === idx
                                  ? { ...l, productName: e.target.value, productId: p?.id ?? "" }
                                  : l,
                              ),
                            );
                          }}
                          className={`${adminInput} mt-1`}
                        >
                          {Array.from(
                            new Set([...products.map((p) => p.name), line.productName]),
                          ).map((name) => (
                            <option key={name} value={name}>
                              {name}
                            </option>
                          ))}
                        </select>
                      </label>
                      {lines.length > 1 && (
                        <button
                          type="button"
                          aria-label="Remove quote line"
                          onClick={() => setLines(lines.filter((_, i) => i !== idx))}
                          className={adminBtnDanger}
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </div>

                    <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                      <label className="text-xs font-medium">
                        Qty
                        <input
                          type="number"
                          step="any"
                          min="0.001"
                          required
                          value={line.quantity}
                          onChange={(e) =>
                            setLines(
                              lines.map((l, i) =>
                                i === idx ? { ...l, quantity: Number(e.target.value) } : l,
                              ),
                            )
                          }
                          className={`${adminInput} mt-1 tabular-nums`}
                        />
                      </label>
                      <label className="text-xs font-medium">
                        Unit
                        <select
                          value={line.unit}
                          onChange={(e) =>
                            setLines(
                              lines.map((l, i) => (i === idx ? { ...l, unit: e.target.value } : l)),
                            )
                          }
                          className={`${adminInput} mt-1`}
                        >
                          {QUANTITY_UNITS.map((u) => (
                            <option key={u}>{u}</option>
                          ))}
                        </select>
                      </label>
                      <label className="text-xs font-medium">
                        Rate (₹)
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
                                  ? {
                                      ...l,
                                      unitPricePaise: Math.round(Number(e.target.value) * 100),
                                    }
                                  : l,
                              ),
                            )
                          }
                          className={`${adminInput} mt-1 tabular-nums`}
                        />
                      </label>
                      <label className="text-xs font-medium">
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
                                  ? {
                                      ...l,
                                      gstRateBps: Math.round(Number(e.target.value) * 100),
                                    }
                                  : l,
                              ),
                            )
                          }
                          className={`${adminInput} mt-1 tabular-nums`}
                        />
                      </label>
                    </div>

                    <label className="block text-xs font-medium">
                      Packaging (optional)
                      <input
                        value={line.packaging}
                        placeholder="e.g. 15 kg tin"
                        onChange={(e) =>
                          setLines(
                            lines.map((l, i) =>
                              i === idx ? { ...l, packaging: e.target.value } : l,
                            ),
                          )
                        }
                        className={`${adminInput} mt-1`}
                      />
                    </label>
                  </div>
                ))}
              </div>

              <AdminExpandable
                title="Transport, Discount & Payment Terms"
                className="!bg-card/50 !p-3.5"
              >
                <div className="grid grid-cols-2 gap-3">
                  <label className="text-xs font-medium">
                    Discount (₹)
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
                    Transport (₹)
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={freightRupees}
                      onChange={(e) => setFreightRupees(e.target.value)}
                      className={`${adminInput} mt-1`}
                    />
                  </label>
                  <label className="text-xs font-medium col-span-2 sm:col-span-1">
                    Payment Terms *
                    <textarea
                      name="paymentTerms"
                      rows={2}
                      required
                      defaultValue="50% advance with order confirmation, balance prior to dispatch."
                      className={`${adminInput} mt-1`}
                    />
                  </label>
                  <label className="text-xs font-medium col-span-2 sm:col-span-1">
                    Notes
                    <textarea name="notes" rows={2} className={`${adminInput} mt-1`} />
                  </label>
                </div>
              </AdminExpandable>

              <div className="rounded-xl border border-border bg-secondary/40 p-3 text-xs sm:text-sm">
                {"error" in previewCalc ? (
                  <p className="text-destructive">{previewCalc.error}</p>
                ) : (
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
                    <div>
                      <span className="block text-[11px] text-muted-foreground">Subtotal</span>
                      <strong>{formatINR(previewCalc.subtotalPaise)}</strong>
                    </div>
                    <div>
                      <span className="block text-[11px] text-muted-foreground">Discount</span>
                      <strong>- {formatINR(previewCalc.discountPaise)}</strong>
                    </div>
                    <div>
                      <span className="block text-[11px] text-muted-foreground">GST</span>
                      <strong>{formatINR(previewCalc.taxPaise)}</strong>
                    </div>
                    <div>
                      <span className="block text-[11px] text-muted-foreground">Transport</span>
                      <strong>{formatINR(previewCalc.freightPaise)}</strong>
                    </div>
                    <div className="col-span-2 sm:col-span-1">
                      <span className="block text-[11px] text-primary font-semibold">Total</span>
                      <strong className="text-base text-primary">
                        {formatINR(previewCalc.totalPaise)}
                      </strong>
                    </div>
                  </div>
                )}
              </div>

              <div className="flex gap-2">
                <button
                  type="submit"
                  disabled={busy || "error" in previewCalc}
                  className={`${adminBtnPrimary} flex-1 sm:flex-none`}
                >
                  {busy ? "Saving…" : "Save Quote"}
                </button>
                <button
                  type="button"
                  onClick={() => setCreating(false)}
                  className={adminBtnSecondary}
                >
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
          title="No quotes found"
          description="Create a price quote for any customer or enquiry."
        />
      ) : (
        <div className="space-y-2.5 lg:space-y-3">
          {rows.map((q) => (
            <div key={q.id} className="admin-card rounded-2xl p-3.5 sm:p-4 space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-mono text-xs font-bold text-primary">
                      {q.quotation_number}
                    </span>
                    <StatusBadge status={q.status} />
                    {q.order_number && (
                      <span className="rounded-full border border-emerald-500/25 bg-emerald-500/15 px-2 py-0.5 text-[10px] font-medium text-emerald-300">
                        {q.order_number}
                      </span>
                    )}
                  </div>
                  <h4 className="mt-1 text-[15px] font-semibold text-foreground">
                    {q.customer_name}
                  </h4>
                  <p className="text-xs text-muted-foreground">
                    {formatDateIN(q.created_at)} · Valid until {q.validity_date}
                  </p>
                </div>
                <div className="text-right tabular-nums">
                  <p className="text-base sm:text-xl font-semibold text-foreground">
                    {formatINR(q.total_paise)}
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    Tax {formatINR(q.tax_paise)} · Transport {formatINR(q.freight_paise)}
                  </p>
                </div>
              </div>

              {/* Compact Mobile Item List */}
              <div className="divide-y divide-border rounded-xl border border-border bg-background/40 lg:hidden">
                {q.items.map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center justify-between gap-2 px-3 py-2 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-medium text-foreground">
                        {item.product_name}
                        {item.packaging ? ` (${item.packaging})` : ""}
                      </p>
                      <p className="text-muted-foreground">
                        {item.quantity} {item.unit} × {formatINR(item.unit_price_paise)}
                      </p>
                    </div>
                    <span className="shrink-0 font-semibold tabular-nums">
                      {formatINR(item.line_total_paise)}
                    </span>
                  </div>
                ))}
              </div>

              {/* Desktop Table */}
              <div className="hidden lg:block overflow-x-auto rounded-xl border border-border">
                <table className="w-full text-left text-xs">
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
                        <td className="px-3 py-2 font-medium">
                          {item.product_name}
                          {item.packaging ? ` (${item.packaging})` : ""}
                        </td>
                        <td className="px-3 py-2">
                          {item.quantity} {item.unit}
                        </td>
                        <td className="px-3 py-2">{formatINR(item.unit_price_paise)}</td>
                        <td className="px-3 py-2">{(item.gst_rate_bps / 100).toFixed(2)}%</td>
                        <td className="px-3 py-2 text-right font-semibold">
                          {formatINR(item.line_total_paise)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/70 pt-2.5">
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
                        setNotice({ type: "success", text: `Updated to ${e.target.value}.` });
                        void loadAll();
                      }
                    }}
                    className={`${adminInput} w-full sm:w-auto py-1.5 text-xs`}
                  >
                    {QUOTATION_STATUSES.map((st) => (
                      <option key={st}>{st}</option>
                    ))}
                  </select>
                )}
                <div className="flex w-full sm:w-auto flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleDownloadPdf(q.id)}
                    className={`${adminBtnCompact} flex-1 sm:flex-none`}
                  >
                    <Download className="h-3.5 w-3.5" /> PDF
                  </button>
                  {canCreateOrder && q.status === "Accepted" && !q.order_id && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleConvertToOrder(q.id)}
                      className={`${adminBtnPrimary} flex-1 sm:flex-none`}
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
