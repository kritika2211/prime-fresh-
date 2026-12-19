import { useEffect, useState, type FormEvent } from "react";
import { Download, FileText, Lock, Plus, ShieldCheck, Trash2, Upload } from "lucide-react";
import {
  deleteDocumentFn,
  downloadDocumentFn,
  fetchAdminCatalog,
  fetchAdminDocuments,
  fetchAdminInventory,
  fetchAdminOrders,
  fetchAdminReports,
  uploadDocumentFn,
} from "@backend/routes/admin.routes";
import {
  fetchExpensesFn,
  fetchProductionBatchesFn,
  fetchPurchasesFn,
} from "@backend/routes/factory-money.routes";
import { hasPermission } from "@backend/middlewares/rbac";
import {
  DOCUMENT_CATEGORIES,
  formatDateIN,
  formatINR,
  toCsv,
  type DocumentCategory,
  type DocumentRow,
  type StaffPrincipal,
} from "@backend/models/types";
import {
  AdminAlert,
  AdminEmpty,
  AdminLoading,
  AdminSegmentedTabs,
  StatusBadge,
  adminBtnCompact,
  adminBtnDanger,
  adminBtnPrimary,
  adminBtnSecondary,
  adminInput,
  downloadBase64File,
  downloadCsvFile,
  readFileAsBase64,
} from "./admin-ui";

type ReportsData = Extract<Awaited<ReturnType<typeof fetchAdminReports>>, { ok: true }>["data"];
type OrderRow = Extract<Awaited<ReturnType<typeof fetchAdminOrders>>, { ok: true }>["data"][number];
type InventoryItem = Extract<
  Awaited<ReturnType<typeof fetchAdminInventory>>,
  { ok: true }
>["data"]["items"][number];
type PurchaseRow = Extract<
  Awaited<ReturnType<typeof fetchPurchasesFn>>,
  { ok: true }
>["data"]["rows"][number];
type ProductionRow = Extract<
  Awaited<ReturnType<typeof fetchProductionBatchesFn>>,
  { ok: true }
>["data"]["rows"][number];
type ExpenseRow = Extract<
  Awaited<ReturnType<typeof fetchExpensesFn>>,
  { ok: true }
>["data"]["rows"][number];

export function BusinessModule({
  principal,
  section,
  focusPayments,
}: {
  principal: StaffPrincipal;
  section: "documents" | "reports";
  focusPayments?: boolean | undefined;
}) {
  const [docs, setDocs] = useState<DocumentRow[]>([]);
  const [products, setProducts] = useState<{ id: string; name: string }[]>([]);
  const [reports, setReports] = useState<ReportsData | null>(null);
  const [orders, setOrders] = useState<OrderRow[]>([]);
  const [stockItems, setStockItems] = useState<InventoryItem[]>([]);
  const [purchases, setPurchases] = useState<PurchaseRow[]>([]);
  const [batches, setBatches] = useState<ProductionRow[]>([]);
  const [expenses, setExpenses] = useState<ExpenseRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ type: "success" | "error"; text: string } | null>(null);
  const [reportTab, setReportTab] = useState<"sales" | "payments" | "stock" | "costs">(
    focusPayments ? "payments" : "sales",
  );
  const [showUploadForm, setShowUploadForm] = useState(false);

  const canManageDocs = hasPermission(principal.permissions, "documents.manage");

  async function load() {
    setLoading(true);
    if (section === "documents") {
      const [dRes, pRes] = await Promise.all([fetchAdminDocuments(), fetchAdminCatalog()]);
      if (dRes.ok) setDocs(dRes.data);
      if (pRes.ok) setProducts(pRes.data.products.map((p) => ({ id: p.id, name: p.name })));
    } else {
      const [rRes, oRes, iRes, pRes, bRes, eRes] = await Promise.all([
        fetchAdminReports(),
        fetchAdminOrders({ data: {} }).catch(() => null),
        fetchAdminInventory().catch(() => null),
        fetchPurchasesFn().catch(() => null),
        fetchProductionBatchesFn().catch(() => null),
        fetchExpensesFn().catch(() => null),
      ]);
      if (rRes.ok) setReports(rRes.data);
      else setNotice({ type: "error", text: rRes.message });
      setOrders(oRes && oRes.ok ? oRes.data : []);
      setStockItems(iRes && iRes.ok ? iRes.data.items : []);
      setPurchases(pRes && pRes.ok ? pRes.data.rows : []);
      setBatches(bRes && bRes.ok ? bRes.data.rows : []);
      setExpenses(eRes && eRes.ok ? eRes.data.rows : []);
    }
    setLoading(false);
  }

  useEffect(() => {
    void load();
  }, [section]);

  useEffect(() => {
    if (!focusPayments || section !== "reports") return;
    setReportTab("payments");
  }, [focusPayments, section]);

  if (loading) return <AdminLoading label={`Loading ${section}…`} />;

  // DOCUMENTS & COMPLIANCE
  if (section === "documents") {
    async function handleUpload(e: FormEvent<HTMLFormElement>) {
      e.preventDefault();
      const form = e.currentTarget;
      const fd = new FormData(form);
      const file = fd.get("file") as File | null;
      if (!file || file.size === 0) return;
      setBusy(true);
      try {
        const base64Data = await readFileAsBase64(file);
        const res = await uploadDocumentFn({
          data: {
            title: String(fd.get("title") ?? ""),
            category: String(fd.get("category") ?? "FSSAI") as DocumentCategory,
            originalName: file.name,
            mimeType: file.type,
            base64Data,
            isConfidential: fd.has("isConfidential"),
            productId: String(fd.get("productId") ?? ""),
            notes: String(fd.get("notes") ?? ""),
          },
        });
        if (res.ok) {
          form.reset();
          setNotice({ type: "success", text: `Uploaded ${res.data.fileName}.` });
          void load();
        } else {
          setNotice({ type: "error", text: res.message });
        }
      } catch (err) {
        setNotice({ type: "error", text: err instanceof Error ? err.message : "Upload failed." });
      } finally {
        setBusy(false);
      }
    }

    return (
      <div className="space-y-4 lg:space-y-6">
        {notice && (
          <AdminAlert type={notice.type} message={notice.text} onDismiss={() => setNotice(null)} />
        )}

        <div className="rounded-2xl border border-border bg-card p-3.5 sm:p-4 flex flex-col sm:flex-row sm:flex-wrap sm:items-center justify-between gap-3">
          <div className="flex items-start sm:items-center gap-3 min-w-0">
            <ShieldCheck className="h-5 w-5 shrink-0 text-primary mt-0.5 sm:mt-0" />
            <div className="min-w-0 text-sm">
              <p className="font-semibold">Compliance Numbers</p>
              <p className="text-xs text-muted-foreground break-words">
                GSTIN:{" "}
                <span className="font-mono font-semibold text-foreground">08ABKFP4312R1ZN</span> ·
                FSSAI:{" "}
                <span className="font-mono font-semibold text-foreground">22226067009835</span>
              </p>
            </div>
          </div>
          {canManageDocs && (
            <button
              type="button"
              onClick={() => setShowUploadForm((v) => !v)}
              className={`${adminBtnPrimary} w-full sm:w-auto`}
            >
              <Plus className="h-3.5 w-3.5" />
              {showUploadForm ? "Close Form" : "Upload Document"}
            </button>
          )}
        </div>

        {canManageDocs && (showUploadForm || docs.length === 0) && (
          <form
            onSubmit={handleUpload}
            className="rounded-2xl border border-border bg-card p-3.5 sm:p-5 grid gap-3 sm:gap-4 sm:grid-cols-3"
          >
            <h3 className="sm:col-span-3 text-base font-semibold">Upload Document or Datasheet</h3>
            <label className="text-xs font-medium">
              Document Title *
              <input
                name="title"
                required
                placeholder="e.g. FSSAI Registration Certificate"
                className={`${adminInput} mt-1`}
              />
            </label>
            <label className="text-xs font-medium">
              Category *
              <select name="category" className={`${adminInput} mt-1`}>
                {DOCUMENT_CATEGORIES.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </label>
            <label className="text-xs font-medium">
              Linked Product (for Datasheets)
              <select name="productId" className={`${adminInput} mt-1`}>
                <option value="">None (Company Document)</option>
                {products.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-xs font-medium">
              File (PDF, JPG, PNG, WebP · max 10MB) *
              <input
                name="file"
                type="file"
                required
                accept=".pdf,.jpg,.jpeg,.png,.webp"
                className={`${adminInput} mt-1`}
              />
            </label>
            <label className="text-xs font-medium sm:col-span-2">
              Notes
              <input name="notes" className={`${adminInput} mt-1`} />
            </label>
            <label className="inline-flex items-center gap-2 text-sm sm:col-span-3">
              <input type="checkbox" name="isConfidential" defaultChecked />
              Store in restricted confidential vault (uncheck to publish on Quality / Product page)
            </label>
            <div>
              <button type="submit" disabled={busy} className={adminBtnPrimary}>
                <Upload className="h-4 w-4" /> Upload Document
              </button>
            </div>
          </form>
        )}

        {docs.length === 0 ? (
          <AdminEmpty
            title="No compliance documents uploaded"
            description="Upload verified FSSAI certificates, GST registration, lab test reports, and product datasheets above."
          />
        ) : (
          <div className="space-y-3">
            {docs.map((doc) => (
              <div
                key={doc.id}
                className="rounded-xl border border-border bg-card p-3.5 sm:p-4 flex flex-wrap items-center justify-between gap-3 sm:gap-4"
              >
                <div className="flex min-w-0 items-start gap-3">
                  {doc.is_confidential ? (
                    <Lock className="h-5 w-5 shrink-0 text-amber-400 mt-0.5" />
                  ) : (
                    <FileText className="h-5 w-5 shrink-0 text-primary mt-0.5" />
                  )}
                  <div className="min-w-0">
                    <p className="font-semibold text-sm">{doc.title}</p>
                    <p className="text-xs text-muted-foreground break-all sm:break-normal">
                      {doc.category} · {doc.file_name} ·{" "}
                      {doc.is_confidential ? "Confidential (Restricted)" : "Public Website"} ·{" "}
                      {formatDateIN(doc.created_at)}
                    </p>
                  </div>
                </div>
                <div className="flex w-full sm:w-auto justify-end gap-2">
                  <button
                    type="button"
                    onClick={async () => {
                      const res = await downloadDocumentFn({ data: { id: doc.id } });
                      if (res.ok)
                        downloadBase64File(res.data.base64, res.data.fileName, res.data.mimeType);
                      else setNotice({ type: "error", text: res.message });
                    }}
                    className={adminBtnSecondary}
                  >
                    <Download className="h-3.5 w-3.5" /> Download
                  </button>
                  {canManageDocs && (
                    <button
                      type="button"
                      onClick={async () => {
                        if (!window.confirm(`Delete "${doc.title}"?`)) return;
                        await deleteDocumentFn({ data: { id: doc.id } });
                        void load();
                      }}
                      className={adminBtnDanger}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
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

  // REPORTS & ANALYTICS
  if (!reports) return <AdminAlert type="error" message="Unable to load reports." />;

  const validOrders = orders.filter((o) => o.status !== "Cancelled");
  const totalSalesPaise = validOrders.reduce((acc, o) => acc + o.total_paise, 0);
  const outstandingOrders = validOrders.filter(
    (o) => o.pricing_confirmed && o.payment_status !== "Paid" && o.total_paise - o.paid_paise > 0,
  );
  const totalOutstandingPaise = outstandingOrders.reduce(
    (acc, o) => acc + Math.max(0, o.total_paise - o.paid_paise),
    0,
  );
  const totalPurchasesPaise = purchases.reduce((acc, p) => acc + p.total_paise, 0);
  const totalExpensesPaise = expenses.reduce((acc, e) => acc + e.amount_paise, 0);
  const hasCostData = purchases.length > 0 || expenses.length > 0;
  const recordedNetPaise = totalSalesPaise - totalPurchasesPaise - totalExpensesPaise;

  // Monthly Sales & Products Sold / Best-Selling Products (from real non-cancelled orders)
  const monthlySalesRows = Object.entries(
    validOrders.reduce<Record<string, { orders: number; totalPaise: number; paidPaise: number }>>(
      (acc, o) => {
        const m = String(o.created_at ?? "").slice(0, 7) || "Unknown";
        const cur = acc[m] ?? { orders: 0, totalPaise: 0, paidPaise: 0 };
        cur.orders += 1;
        cur.totalPaise += o.total_paise;
        cur.paidPaise += o.paid_paise;
        acc[m] = cur;
        return acc;
      },
      {},
    ),
  )
    .sort(([a], [b]) => b.localeCompare(a))
    .map(([month, v]) => ({ month, ...v }));

  const productsSoldRows = Object.entries(
    validOrders.reduce<
      Record<
        string,
        { productName: string; unit: string; quantity: number; orders: number; totalPaise: number }
      >
    >((acc, o) => {
      for (const item of o.items) {
        const key = `${item.product_name}::${item.unit}`;
        const cur = acc[key] ?? {
          productName: item.product_name,
          unit: item.unit,
          quantity: 0,
          orders: 0,
          totalPaise: 0,
        };
        cur.quantity = Math.round((cur.quantity + item.quantity) * 1000) / 1000;
        cur.orders += 1;
        cur.totalPaise += item.line_total_paise;
        acc[key] = cur;
      }
      return acc;
    }, {}),
  )
    .map(([, v]) => v)
    .sort((a, b) => b.totalPaise - a.totalPaise || b.quantity - a.quantity);

  return (
    <div className="space-y-4 lg:space-y-6">
      {/* Executive Performance Summary */}
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        {[
          ["Total Sales", formatINR(totalSalesPaise)],
          ["To Collect", formatINR(totalOutstandingPaise)],
          ["Total Orders", orders.length],
          ["Conversion", `${reports.conversionSummary.rate}%`],
        ].map(([label, val]) => (
          <div
            key={String(label)}
            className="admin-card min-w-0 overflow-hidden rounded-2xl px-3.5 py-3.5"
          >
            <p className="text-[13px] font-medium text-muted-foreground">{label}</p>
            <p className="mt-1.5 whitespace-nowrap text-[15px] min-[375px]:text-lg sm:text-xl lg:text-2xl font-semibold tracking-tight tabular-nums text-foreground">
              {val}
            </p>
          </div>
        ))}
      </div>

      {/* Simple Report Switcher — show ONE focused report at a time */}
      <AdminSegmentedTabs
        active={reportTab}
        onChange={setReportTab}
        ariaLabel="Report sections"
        tabs={[
          { key: "sales", label: "Sales" },
          { key: "payments", label: "Pending Dues" },
          { key: "stock", label: "Stock" },
          { key: "costs", label: "Costs" },
        ]}
      />

      {/* TAB: SALES */}
      {reportTab === "sales" && (
        <div className="space-y-5">
          {/* Monthly Sales & Best-Selling Products */}
          <div className="grid gap-5 lg:grid-cols-2">
            <ReportCard
              title="Monthly Sales"
              onExport={() =>
                downloadCsvFile(
                  toCsv(
                    ["Month", "Orders", "Total Sales (INR)", "Received (INR)"],
                    monthlySalesRows.map((r) => [
                      r.month,
                      r.orders,
                      (r.totalPaise / 100).toFixed(2),
                      (r.paidPaise / 100).toFixed(2),
                    ]),
                  ),
                  "prime-fresh-monthly-sales.csv",
                )
              }
            >
              {monthlySalesRows.length === 0 ? (
                <p className="text-xs text-muted-foreground">No sales orders recorded yet.</p>
              ) : (
                <>
                  <div className="divide-y divide-border/70 lg:hidden">
                    {monthlySalesRows.map((r) => (
                      <div
                        key={r.month}
                        className="flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0"
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-foreground">{r.month}</p>
                          <p className="text-xs text-muted-foreground">
                            {r.orders} {r.orders === 1 ? "order" : "orders"} · Received{" "}
                            <span className="text-emerald-300 tabular-nums">
                              {formatINR(r.paidPaise)}
                            </span>
                          </p>
                        </div>
                        <p className="shrink-0 whitespace-nowrap text-sm font-semibold tabular-nums text-foreground">
                          {formatINR(r.totalPaise)}
                        </p>
                      </div>
                    ))}
                  </div>
                  <table className="hidden lg:table w-full text-left text-xs">
                    <thead className="border-b border-border text-muted-foreground">
                      <tr>
                        <th className="py-2">Month</th>
                        <th className="py-2 text-right">Orders</th>
                        <th className="py-2 text-right">Sales</th>
                        <th className="py-2 text-right">Received</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {monthlySalesRows.map((r) => (
                        <tr key={r.month}>
                          <td className="py-2 font-medium text-foreground">{r.month}</td>
                          <td className="py-2 text-right tabular-nums">{r.orders}</td>
                          <td className="py-2 text-right font-semibold tabular-nums">
                            {formatINR(r.totalPaise)}
                          </td>
                          <td className="py-2 text-right tabular-nums text-emerald-300">
                            {formatINR(r.paidPaise)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </>
              )}
            </ReportCard>

            <ReportCard
              title="Products Sold & Best-Sellers"
              onExport={() =>
                downloadCsvFile(
                  toCsv(
                    ["Product", "Quantity Sold", "Unit", "Order Lines", "Sales Value (INR)"],
                    productsSoldRows.map((r) => [
                      r.productName,
                      r.quantity,
                      r.unit,
                      r.orders,
                      (r.totalPaise / 100).toFixed(2),
                    ]),
                  ),
                  "prime-fresh-products-sold.csv",
                )
              }
            >
              {productsSoldRows.length === 0 ? (
                <p className="text-xs text-muted-foreground">No products sold yet.</p>
              ) : (
                <>
                  <div className="divide-y divide-border/70 lg:hidden">
                    {productsSoldRows.map((r) => (
                      <div
                        key={`${r.productName}::${r.unit}`}
                        className="flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0"
                      >
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold text-foreground">
                            {r.productName}
                          </p>
                          <p className="text-xs text-muted-foreground tabular-nums">
                            {r.quantity} {r.unit} sold
                          </p>
                        </div>
                        <p className="shrink-0 whitespace-nowrap text-sm font-semibold tabular-nums text-foreground">
                          {formatINR(r.totalPaise)}
                        </p>
                      </div>
                    ))}
                  </div>
                  <table className="hidden lg:table w-full text-left text-xs">
                    <thead className="border-b border-border text-muted-foreground">
                      <tr>
                        <th className="py-2">Product</th>
                        <th className="py-2 text-right">Qty Sold</th>
                        <th className="py-2 text-right">Sales Value</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {productsSoldRows.map((r) => (
                        <tr key={`${r.productName}::${r.unit}`}>
                          <td className="py-2 font-medium text-foreground">{r.productName}</td>
                          <td className="py-2 text-right tabular-nums">
                            {r.quantity} {r.unit}
                          </td>
                          <td className="py-2 text-right font-semibold tabular-nums">
                            {formatINR(r.totalPaise)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </>
              )}
            </ReportCard>
          </div>

          {/* Sales by Customer */}
          <ReportCard
            title="Sales by Customer"
            onExport={() =>
              downloadCsvFile(
                toCsv(
                  ["Customer", "Orders", "Total Value (INR)", "Paid (INR)"],
                  reports.salesByCustomer.map((r) => [
                    r.business_name,
                    r.order_count,
                    (r.total_paise / 100).toFixed(2),
                    (r.paid_paise / 100).toFixed(2),
                  ]),
                ),
                "sales-by-customer.csv",
              )
            }
          >
            {reports.salesByCustomer.length === 0 ? (
              <EmptyReport />
            ) : (
              <>
                <div className="divide-y divide-border/70 lg:hidden">
                  {reports.salesByCustomer.map((r) => (
                    <div
                      key={r.business_name}
                      className="flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-foreground">
                          {r.business_name}
                        </p>
                        <p className="text-xs text-muted-foreground tabular-nums">
                          {r.order_count} {r.order_count === 1 ? "order" : "orders"}
                        </p>
                      </div>
                      <p className="shrink-0 whitespace-nowrap text-sm font-semibold tabular-nums text-foreground">
                        {formatINR(r.total_paise)}
                      </p>
                    </div>
                  ))}
                </div>
                <table className="hidden lg:table w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-border text-muted-foreground">
                      <th className="py-2">Customer</th>
                      <th className="py-2 text-right">Orders</th>
                      <th className="py-2 text-right">Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {reports.salesByCustomer.map((r) => (
                      <tr key={r.business_name}>
                        <td className="py-2 font-medium text-foreground">{r.business_name}</td>
                        <td className="py-2 text-right tabular-nums">{r.order_count}</td>
                        <td className="py-2 text-right font-semibold tabular-nums">
                          {formatINR(r.total_paise)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </>
            )}
          </ReportCard>
        </div>
      )}

      {/* TAB: PENDING PAYMENTS */}
      {reportTab === "payments" && (
        <div id="payments-to-collect-section">
          <ReportCard
            title="Money Customers Owe (Pending Payments)"
            onExport={() =>
              downloadCsvFile(
                toCsv(
                  [
                    "Order Number",
                    "Customer",
                    "Order Date",
                    "Payment Status",
                    "Total (INR)",
                    "Paid (INR)",
                    "Balance Due (INR)",
                  ],
                  outstandingOrders.map((o) => [
                    o.order_number,
                    o.customer_name,
                    formatDateIN(o.created_at),
                    o.payment_status,
                    (o.total_paise / 100).toFixed(2),
                    (o.paid_paise / 100).toFixed(2),
                    ((o.total_paise - o.paid_paise) / 100).toFixed(2),
                  ]),
                ),
                "prime-fresh-outstanding-payments.csv",
              )
            }
          >
            {outstandingOrders.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                No outstanding payments at the moment.
              </p>
            ) : (
              <>
                <div className="divide-y divide-border/70 lg:hidden">
                  {outstandingOrders.map((o) => (
                    <div key={o.id} className="space-y-1.5 py-2.5 first:pt-0 last:pb-0">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="font-mono text-xs font-semibold text-primary">
                            {o.order_number}
                          </p>
                          <p className="truncate text-sm font-semibold text-foreground">
                            {o.customer_name}
                          </p>
                        </div>
                        <StatusBadge status={o.payment_status} />
                      </div>
                      <div className="flex items-center justify-between gap-2 text-xs tabular-nums">
                        <span className="text-muted-foreground">
                          Paid {formatINR(o.paid_paise)}
                        </span>
                        <span className="font-semibold text-primary whitespace-nowrap">
                          Due {formatINR(o.total_paise - o.paid_paise)}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
                <table className="hidden lg:table w-full text-left text-xs">
                  <thead className="border-b border-border text-muted-foreground">
                    <tr>
                      <th className="py-2">Order</th>
                      <th className="py-2">Customer</th>
                      <th className="py-2">Status</th>
                      <th className="py-2 text-right">Paid</th>
                      <th className="py-2 text-right">Balance Due</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {outstandingOrders.map((o) => (
                      <tr key={o.id}>
                        <td className="py-2.5 font-mono font-medium text-primary">
                          {o.order_number}
                        </td>
                        <td className="py-2.5 font-medium text-foreground">{o.customer_name}</td>
                        <td className="py-2.5">
                          <StatusBadge status={o.payment_status} />
                        </td>
                        <td className="py-2.5 text-right tabular-nums text-muted-foreground">
                          {formatINR(o.paid_paise)}
                        </td>
                        <td className="py-2.5 text-right font-semibold tabular-nums text-foreground">
                          {formatINR(o.total_paise - o.paid_paise)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </>
            )}
          </ReportCard>
        </div>
      )}

      {/* TAB: STOCK */}
      {reportTab === "stock" && (
        <ReportCard
          title="Stock Summary"
          onExport={() =>
            downloadCsvFile(
              toCsv(
                [
                  "Warehouse",
                  "Item",
                  "Type",
                  "Available Quantity",
                  "Unit",
                  "Minimum Level",
                  "Status",
                ],
                stockItems.map((s) => [
                  s.warehouse,
                  s.product_name,
                  s.item_type,
                  s.quantity,
                  s.unit,
                  s.reorderLevel || "",
                  s.isLowStock ? "Running Low" : "Available",
                ]),
              ),
              "prime-fresh-stock-summary.csv",
            )
          }
        >
          {stockItems.length === 0 ? (
            <p className="text-xs text-muted-foreground">No stock balances recorded yet.</p>
          ) : (
            <>
              <div className="divide-y divide-border/70 lg:hidden">
                {stockItems.map((s) => (
                  <div
                    key={s.id}
                    className="flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-foreground">
                        {s.product_name}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {s.warehouse}
                        {s.reorderLevel ? ` · Min ${s.reorderLevel} ${s.unit}` : ""}
                      </p>
                    </div>
                    <div className="shrink-0 text-right tabular-nums space-y-1">
                      <p className="text-sm font-semibold text-foreground whitespace-nowrap">
                        {s.quantity} {s.unit}
                      </p>
                      {s.isLowStock ? (
                        <span className="inline-block rounded-full border border-amber-500/25 bg-amber-500/15 px-2 py-0.5 text-[11px] font-medium text-amber-300">
                          Running Low
                        </span>
                      ) : (
                        <span className="inline-block rounded-full border border-emerald-500/25 bg-emerald-500/15 px-2 py-0.5 text-[11px] font-medium text-emerald-300">
                          Available
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
              <table className="hidden lg:table w-full text-left text-xs">
                <thead className="border-b border-border text-muted-foreground">
                  <tr>
                    <th className="py-2">Item</th>
                    <th className="py-2">Warehouse</th>
                    <th className="py-2 text-right">Available</th>
                    <th className="py-2 text-right">Min. Level</th>
                    <th className="py-2 text-right">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {stockItems.map((s) => (
                    <tr key={s.id}>
                      <td className="py-2.5 font-medium text-foreground">{s.product_name}</td>
                      <td className="py-2.5 text-muted-foreground">{s.warehouse}</td>
                      <td className="py-2.5 text-right font-semibold tabular-nums text-foreground">
                        {s.quantity} {s.unit}
                      </td>
                      <td className="py-2.5 text-right tabular-nums text-muted-foreground">
                        {s.reorderLevel ? `${s.reorderLevel} ${s.unit}` : "—"}
                      </td>
                      <td className="py-2.5 text-right">
                        {s.isLowStock ? (
                          <span className="rounded-full border border-amber-500/25 bg-amber-500/15 px-2.5 py-0.5 text-[11px] font-medium text-amber-300">
                            Running Low
                          </span>
                        ) : (
                          <span className="rounded-full border border-emerald-500/25 bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-medium text-emerald-300">
                            Available
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}
        </ReportCard>
      )}

      {/* TAB: PURCHASES & EXPENSES */}
      {reportTab === "costs" && (
        <div className="space-y-5">
          {hasCostData && (
            <div className="admin-card rounded-xl p-3.5 sm:p-5 space-y-3">
              <h3 className="text-sm font-semibold text-foreground">Income vs. Costs Summary</h3>
              <div className="grid grid-cols-2 gap-2.5 sm:gap-3 sm:grid-cols-4 text-sm">
                <div className="rounded-lg border border-border bg-background/50 p-2.5 sm:p-3.5">
                  <p className="text-xs text-muted-foreground">Sales</p>
                  <p className="mt-1 sm:mt-1.5 break-words text-base sm:text-xl font-semibold tabular-nums">
                    {formatINR(totalSalesPaise)}
                  </p>
                </div>
                <div className="rounded-lg border border-border bg-background/50 p-2.5 sm:p-3.5">
                  <p className="text-xs text-muted-foreground">Purchases</p>
                  <p className="mt-1 sm:mt-1.5 break-words text-base sm:text-xl font-semibold tabular-nums">
                    {formatINR(totalPurchasesPaise)}
                  </p>
                </div>
                <div className="rounded-lg border border-border bg-background/50 p-2.5 sm:p-3.5">
                  <p className="text-xs text-muted-foreground">Expenses</p>
                  <p className="mt-1 sm:mt-1.5 break-words text-base sm:text-xl font-semibold tabular-nums">
                    {formatINR(totalExpensesPaise)}
                  </p>
                </div>
                <div className="rounded-lg border border-primary/25 bg-primary/10 p-2.5 sm:p-3.5">
                  <p className="text-xs text-muted-foreground">Net Recorded</p>
                  <p className="mt-1 sm:mt-1.5 break-words text-base sm:text-xl font-semibold tabular-nums text-primary">
                    {formatINR(recordedNetPaise)}
                  </p>
                </div>
              </div>
            </div>
          )}

          {purchases.length === 0 && expenses.length === 0 && batches.length === 0 && (
            <AdminEmpty
              title="No purchases or expenses recorded yet"
              description="Purchases, production batches, and expenses will appear here once entered."
            />
          )}

          {/* Purchase Report (when recorded) */}
          {purchases.length > 0 && (
            <ReportCard
              title="Purchase Report"
              onExport={() =>
                downloadCsvFile(
                  toCsv(
                    [
                      "Purchase No",
                      "Date",
                      "Supplier",
                      "Total (INR)",
                      "Paid (INR)",
                      "Payment Status",
                    ],
                    purchases.map((p) => [
                      p.purchase_number,
                      formatDateIN(p.purchase_date),
                      p.supplier_name,
                      (p.total_paise / 100).toFixed(2),
                      (p.paid_paise / 100).toFixed(2),
                      p.payment_status,
                    ]),
                  ),
                  "prime-fresh-purchases.csv",
                )
              }
            >
              <div className="divide-y divide-border/70 lg:hidden">
                {purchases.slice(0, 10).map((p) => (
                  <div key={p.id} className="space-y-1.5 py-2.5 first:pt-0 last:pb-0">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-mono text-xs font-semibold text-primary">
                          {p.purchase_number}
                        </p>
                        <p className="truncate text-sm font-semibold text-foreground">
                          {p.supplier_name}
                        </p>
                      </div>
                      <StatusBadge status={p.payment_status} />
                    </div>
                    <div className="flex items-center justify-between gap-2 text-xs tabular-nums">
                      <span className="text-muted-foreground">{formatDateIN(p.purchase_date)}</span>
                      <span className="font-semibold text-foreground whitespace-nowrap">
                        {formatINR(p.total_paise)}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
              <table className="hidden lg:table w-full text-left text-xs">
                <thead className="border-b border-border text-muted-foreground">
                  <tr>
                    <th className="py-2">Purchase</th>
                    <th className="py-2">Supplier</th>
                    <th className="py-2">Date</th>
                    <th className="py-2 text-right">Total</th>
                    <th className="py-2 text-right">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {purchases.slice(0, 10).map((p) => (
                    <tr key={p.id}>
                      <td className="py-2 font-mono text-primary">{p.purchase_number}</td>
                      <td className="py-2 font-medium text-foreground">{p.supplier_name}</td>
                      <td className="py-2 text-muted-foreground">
                        {formatDateIN(p.purchase_date)}
                      </td>
                      <td className="py-2 text-right font-semibold tabular-nums">
                        {formatINR(p.total_paise)}
                      </td>
                      <td className="py-2 text-right">
                        <StatusBadge status={p.payment_status} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </ReportCard>
          )}

          {/* Production Summary (when recorded) */}
          {batches.length > 0 && (
            <ReportCard
              title="Production Summary"
              onExport={() =>
                downloadCsvFile(
                  toCsv(
                    [
                      "Batch No",
                      "Date",
                      "Raw Material",
                      "Raw Qty",
                      "Oil Produced",
                      "Oil Qty",
                      "Cake Produced",
                      "Cake Qty",
                    ],
                    batches.map((b) => [
                      b.batch_number,
                      formatDateIN(b.batch_date),
                      b.raw_material_name,
                      `${b.raw_quantity} ${b.raw_unit}`,
                      b.oil_product_name,
                      `${b.oil_quantity} ${b.oil_unit}`,
                      b.cake_product_name,
                      b.cake_quantity > 0 ? `${b.cake_quantity} ${b.cake_unit}` : "",
                    ]),
                  ),
                  "prime-fresh-production.csv",
                )
              }
            >
              <div className="divide-y divide-border/70 lg:hidden">
                {batches.slice(0, 10).map((b) => (
                  <div key={b.id} className="space-y-1 py-2.5 first:pt-0 last:pb-0">
                    <div className="flex items-center justify-between gap-2">
                      <p className="font-mono text-xs font-semibold text-primary">
                        {b.batch_number}
                      </p>
                      <p className="text-xs font-semibold text-foreground tabular-nums">
                        {b.oil_product_name} ({b.oil_quantity} {b.oil_unit})
                      </p>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      Used: {b.raw_material_name} ({b.raw_quantity} {b.raw_unit})
                      {b.cake_product_name && b.cake_quantity > 0
                        ? ` · Cake: ${b.cake_product_name} (${b.cake_quantity} ${b.cake_unit})`
                        : ""}
                    </p>
                  </div>
                ))}
              </div>
              <table className="hidden lg:table w-full text-left text-xs">
                <thead className="border-b border-border text-muted-foreground">
                  <tr>
                    <th className="py-2">Batch</th>
                    <th className="py-2">Raw Material Used</th>
                    <th className="py-2">Oil Produced</th>
                    <th className="py-2">Cake Produced</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {batches.slice(0, 10).map((b) => (
                    <tr key={b.id}>
                      <td className="py-2 font-mono text-primary">{b.batch_number}</td>
                      <td className="py-2">
                        {b.raw_material_name} ({b.raw_quantity} {b.raw_unit})
                      </td>
                      <td className="py-2 font-medium text-foreground">
                        {b.oil_product_name} ({b.oil_quantity} {b.oil_unit})
                      </td>
                      <td className="py-2 text-muted-foreground">
                        {b.cake_product_name && b.cake_quantity > 0
                          ? `${b.cake_product_name} (${b.cake_quantity} ${b.cake_unit})`
                          : "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </ReportCard>
          )}

          {/* Business Expenses Summary (when recorded) */}
          {expenses.length > 0 && (
            <ReportCard
              title="Business Expenses Summary"
              onExport={() =>
                downloadCsvFile(
                  toCsv(
                    ["Date", "Category", "Description", "Payment Mode", "Amount (INR)"],
                    expenses.map((ex) => [
                      formatDateIN(ex.expense_date),
                      ex.category,
                      ex.description,
                      ex.payment_mode,
                      (ex.amount_paise / 100).toFixed(2),
                    ]),
                  ),
                  "prime-fresh-expenses.csv",
                )
              }
            >
              {(() => {
                const groupedExpenses = Object.entries(
                  expenses.reduce<Record<string, { count: number; totalPaise: number }>>(
                    (acc, ex) => {
                      const cur = acc[ex.category] ?? { count: 0, totalPaise: 0 };
                      cur.count += 1;
                      cur.totalPaise += ex.amount_paise;
                      acc[ex.category] = cur;
                      return acc;
                    },
                    {},
                  ),
                );
                return (
                  <>
                    <div className="divide-y divide-border/70 lg:hidden">
                      {groupedExpenses.map(([cat, stats]) => (
                        <div
                          key={cat}
                          className="flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0"
                        >
                          <div className="min-w-0">
                            <p className="truncate text-sm font-semibold text-foreground">{cat}</p>
                            <p className="text-xs text-muted-foreground tabular-nums">
                              {stats.count} {stats.count === 1 ? "entry" : "entries"}
                            </p>
                          </div>
                          <p className="shrink-0 whitespace-nowrap text-sm font-semibold tabular-nums text-foreground">
                            {formatINR(stats.totalPaise)}
                          </p>
                        </div>
                      ))}
                    </div>
                    <table className="hidden lg:table w-full text-left text-xs">
                      <thead className="border-b border-border text-muted-foreground">
                        <tr>
                          <th className="py-2">Category</th>
                          <th className="py-2 text-right">Entries</th>
                          <th className="py-2 text-right">Total Spent</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border">
                        {groupedExpenses.map(([cat, stats]) => (
                          <tr key={cat}>
                            <td className="py-2 font-medium text-foreground">{cat}</td>
                            <td className="py-2 text-right tabular-nums text-muted-foreground">
                              {stats.count}
                            </td>
                            <td className="py-2 text-right font-semibold tabular-nums text-foreground">
                              {formatINR(stats.totalPaise)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </>
                );
              })()}
            </ReportCard>
          )}
        </div>
      )}
    </div>
  );
}

function ReportCard({
  title,
  onExport,
  children,
}: {
  title: string;
  onExport: () => void;
  children: React.ReactNode;
}) {
  return (
    <div className="rounded-xl border border-border bg-card p-3.5 sm:p-4 lg:p-5 shadow-sm space-y-2.5 sm:space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="min-w-0 text-sm font-semibold">{title}</h3>
        <button
          type="button"
          onClick={onExport}
          className={`${adminBtnCompact} shrink-0 whitespace-nowrap`}
        >
          <Download className="h-3.5 w-3.5" /> CSV
        </button>
      </div>
      {children}
    </div>
  );
}

function EmptyReport() {
  return <p className="py-4 text-xs text-muted-foreground">No records for this report yet.</p>;
}
