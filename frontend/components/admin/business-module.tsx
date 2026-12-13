import { useEffect, useState, type FormEvent } from "react";
import { Download, FileText, Lock, ShieldCheck, Trash2, Upload } from "lucide-react";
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
  StatusBadge,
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
    if (!focusPayments || loading || section !== "reports") return;
    const el = document.getElementById("payments-to-collect-section");
    if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [focusPayments, loading, section]);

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
      <div className="space-y-6">
        {notice && <AdminAlert type={notice.type} message={notice.text} onDismiss={() => setNotice(null)} />}

        <div className="rounded-xl border border-border bg-card p-5 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <ShieldCheck className="h-6 w-6 text-primary" />
            <div className="text-sm">
              <p className="font-semibold">Registered Compliance Numbers</p>
              <p className="text-xs text-muted-foreground">
                GSTIN: <span className="font-mono font-semibold text-foreground">08ABKFP4312R1ZN</span> ·
                FSSAI: <span className="font-mono font-semibold text-foreground">22226067009835</span>
              </p>
            </div>
          </div>
          <span className="text-xs text-muted-foreground">
            Confidential documents are stored outside public web roots and streamed via authenticated endpoints.
          </span>
        </div>

        {canManageDocs && (
          <form onSubmit={handleUpload} className="rounded-xl border border-border bg-card p-5 grid gap-4 sm:grid-cols-3">
            <h3 className="sm:col-span-3 text-base font-semibold">Upload Compliance Document / Datasheet</h3>
            <label className="text-xs font-medium">
              Document Title *
              <input name="title" required placeholder="e.g. FSSAI Registration Certificate" className={`${adminInput} mt-1`} />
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
              <input name="file" type="file" required accept=".pdf,.jpg,.jpeg,.png,.webp" className={`${adminInput} mt-1`} />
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
              <div key={doc.id} className="rounded-xl border border-border bg-card p-4 flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-start gap-3">
                  {doc.is_confidential ? (
                    <Lock className="h-5 w-5 text-amber-400 mt-0.5" />
                  ) : (
                    <FileText className="h-5 w-5 text-primary mt-0.5" />
                  )}
                  <div>
                    <p className="font-semibold text-sm">{doc.title}</p>
                    <p className="text-xs text-muted-foreground">
                      {doc.category} · {doc.file_name} ·{" "}
                      {doc.is_confidential ? "Confidential (Restricted)" : "Public Website"} ·{" "}
                      {formatDateIN(doc.created_at)}
                    </p>
                  </div>
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={async () => {
                      const res = await downloadDocumentFn({ data: { id: doc.id } });
                      if (res.ok) downloadBase64File(res.data.base64, res.data.fileName, res.data.mimeType);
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
      Record<string, { productName: string; unit: string; quantity: number; orders: number; totalPaise: number }>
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
    <div className="space-y-6">
      {/* Executive Performance Summary */}
      <div className="grid gap-3.5 sm:grid-cols-2 xl:grid-cols-4">
        {[
          ["Total Sales Recorded", formatINR(totalSalesPaise)],
          ["Payments to Collect", formatINR(totalOutstandingPaise)],
          ["Total Orders", orders.length],
          ["Enquiry Conversion", `${reports.conversionSummary.rate}%`],
        ].map(([label, val]) => (
          <div key={String(label)} className="admin-card rounded-xl px-4 py-3.5">
            <p className="text-xs font-medium text-muted-foreground">{label}</p>
            <p className="mt-2 text-2xl font-semibold tracking-tight tabular-nums text-foreground">
              {val}
            </p>
          </div>
        ))}
      </div>

      {/* Basic Profit & Loss (shown ONLY when real purchase or expense records exist) */}
      {hasCostData && (
        <div className="admin-card rounded-xl p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-foreground">
              Recorded Income vs. Costs Summary
            </h3>
            <span className="text-[11px] text-muted-foreground">
              Based strictly on recorded Sales, Purchases &amp; Expenses
            </span>
          </div>
          <div className="grid gap-3 sm:grid-cols-4 text-sm">
            <div className="rounded-lg border border-border bg-background/50 p-3.5">
              <p className="text-xs text-muted-foreground">Recorded Sales</p>
              <p className="mt-1.5 text-xl font-semibold tracking-tight tabular-nums">
                {formatINR(totalSalesPaise)}
              </p>
            </div>
            <div className="rounded-lg border border-border bg-background/50 p-3.5">
              <p className="text-xs text-muted-foreground">Recorded Purchases</p>
              <p className="mt-1.5 text-xl font-semibold tracking-tight tabular-nums">
                {formatINR(totalPurchasesPaise)}
              </p>
            </div>
            <div className="rounded-lg border border-border bg-background/50 p-3.5">
              <p className="text-xs text-muted-foreground">Recorded Expenses</p>
              <p className="mt-1.5 text-xl font-semibold tracking-tight tabular-nums">
                {formatINR(totalExpensesPaise)}
              </p>
            </div>
            <div className="rounded-lg border border-primary/25 bg-primary/10 p-3.5">
              <p className="text-xs text-muted-foreground">Net Position (Recorded)</p>
              <p className="mt-1.5 text-xl font-semibold tracking-tight tabular-nums text-primary">
                {formatINR(recordedNetPaise)}
              </p>
            </div>
          </div>
        </div>
      )}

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
            <table className="w-full text-left text-xs">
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
            <table className="w-full text-left text-xs">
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
          )}
        </ReportCard>
      </div>

      {/* Payments to Collect */}
      <div id="payments-to-collect-section">
        <ReportCard
          title="Money Customers Owe (Pending Payments)"
        onExport={() =>
          downloadCsvFile(
            toCsv(
              ["Order Number", "Customer", "Order Date", "Payment Status", "Total (INR)", "Paid (INR)", "Balance Due (INR)"],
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
          <p className="text-xs text-muted-foreground">No outstanding payments at the moment.</p>
        ) : (
          <table className="w-full text-left text-xs">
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
                  <td className="py-2.5 font-mono font-medium text-primary">{o.order_number}</td>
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
        )}
        </ReportCard>
      </div>

      {/* Stock Summary Report */}
      <ReportCard
        title="Stock Summary"
        onExport={() =>
          downloadCsvFile(
            toCsv(
              ["Warehouse", "Item", "Type", "Available Quantity", "Unit", "Minimum Level", "Status"],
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
          <table className="w-full text-left text-xs">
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
        )}
      </ReportCard>

      {/* Purchase Report (when recorded) */}
      {purchases.length > 0 && (
        <ReportCard
          title="Purchase Report"
          onExport={() =>
            downloadCsvFile(
              toCsv(
                ["Purchase No", "Date", "Supplier", "Total (INR)", "Paid (INR)", "Payment Status"],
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
          <table className="w-full text-left text-xs">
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
                  <td className="py-2 text-muted-foreground">{formatDateIN(p.purchase_date)}</td>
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
                ["Batch No", "Date", "Raw Material", "Raw Qty", "Oil Produced", "Oil Qty", "Cake Produced", "Cake Qty"],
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
          <table className="w-full text-left text-xs">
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
          <table className="w-full text-left text-xs">
            <thead className="border-b border-border text-muted-foreground">
              <tr>
                <th className="py-2">Category</th>
                <th className="py-2 text-right">Entries</th>
                <th className="py-2 text-right">Total Spent</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {Object.entries(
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
              ).map(([cat, stats]) => (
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
        </ReportCard>
      )}

      {/* 1. Monthly Enquiries */}
      <ReportCard
        title="Monthly Enquiries"
        onExport={() =>
          downloadCsvFile(
            toCsv(
              ["Month", "Total Enquiries", "Won", "Lost"],
              reports.monthlyEnquiries.map((r) => [r.month, r.total, r.won, r.lost]),
            ),
            "monthly-enquiries.csv",
          )
        }
      >
        {reports.monthlyEnquiries.length === 0 ? (
          <EmptyReport />
        ) : (
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-border text-xs text-muted-foreground">
                <th className="py-2">Month</th>
                <th className="py-2">Total</th>
                <th className="py-2">Won</th>
                <th className="py-2">Lost</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {reports.monthlyEnquiries.map((r) => (
                <tr key={r.month}>
                  <td className="py-2 font-medium">{r.month}</td>
                  <td className="py-2">{r.total}</td>
                  <td className="py-2 text-emerald-700">{r.won}</td>
                  <td className="py-2 text-rose-700">{r.lost}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </ReportCard>

      {/* 2. Sales by Product & Sales by Customer */}
      <div className="grid gap-6 lg:grid-cols-2">
        <ReportCard
          title="Sales by Product"
          onExport={() =>
            downloadCsvFile(
              toCsv(
                ["Product", "Orders", "Total Quantity", "Sales (INR)"],
                reports.salesByProduct.map((r) => [
                  r.product_name,
                  r.order_count,
                  r.total_quantity,
                  (r.total_paise / 100).toFixed(2),
                ]),
              ),
              "sales-by-product.csv",
            )
          }
        >
          {reports.salesByProduct.length === 0 ? (
            <EmptyReport />
          ) : (
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-border text-xs text-muted-foreground">
                  <th className="py-2">Product</th>
                  <th className="py-2">Orders</th>
                  <th className="py-2 text-right">Value</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {reports.salesByProduct.map((r) => (
                  <tr key={r.product_name}>
                    <td className="py-2 font-medium">{r.product_name}</td>
                    <td className="py-2">{r.order_count}</td>
                    <td className="py-2 text-right font-semibold">{formatINR(r.total_paise)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </ReportCard>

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
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-border text-xs text-muted-foreground">
                  <th className="py-2">Customer</th>
                  <th className="py-2">Orders</th>
                  <th className="py-2 text-right">Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {reports.salesByCustomer.map((r) => (
                  <tr key={r.business_name}>
                    <td className="py-2 font-medium">{r.business_name}</td>
                    <td className="py-2">{r.order_count}</td>
                    <td className="py-2 text-right font-semibold">{formatINR(r.total_paise)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </ReportCard>
      </div>

      {/* 3. Lost Reasons, Outstanding Payments, Staff Performance */}
      <div className="grid gap-6 lg:grid-cols-3">
        <ReportCard
          title="Lost Enquiry Reasons"
          onExport={() =>
            downloadCsvFile(
              toCsv(
                ["Reason", "Count"],
                reports.lostReasons.map((r) => [r.lost_reason, r.count]),
              ),
              "lost-reasons.csv",
            )
          }
        >
          {reports.lostReasons.length === 0 ? (
            <EmptyReport />
          ) : (
            <ul className="divide-y divide-border text-sm">
              {reports.lostReasons.map((r) => (
                <li key={r.lost_reason} className="flex justify-between py-2">
                  <span>{r.lost_reason}</span>
                  <strong>{r.count}</strong>
                </li>
              ))}
            </ul>
          )}
        </ReportCard>

        <ReportCard
          title="Outstanding Payments"
          onExport={() =>
            downloadCsvFile(
              toCsv(
                ["Order", "Customer", "Total (INR)", "Paid (INR)", "Outstanding (INR)"],
                reports.outstandingPayments.map((r) => [
                  r.order_number,
                  r.business_name,
                  (r.total_paise / 100).toFixed(2),
                  (r.paid_paise / 100).toFixed(2),
                  (r.outstanding_paise / 100).toFixed(2),
                ]),
              ),
              "outstanding-payments.csv",
            )
          }
        >
          {reports.outstandingPayments.length === 0 ? (
            <EmptyReport />
          ) : (
            <ul className="divide-y divide-border text-xs">
              {reports.outstandingPayments.map((r) => (
                <li key={r.order_number} className="flex justify-between py-2">
                  <span>
                    <strong>{r.order_number}</strong> · {r.business_name}
                  </span>
                  <strong className="text-rose-700">{formatINR(r.outstanding_paise)}</strong>
                </li>
              ))}
            </ul>
          )}
        </ReportCard>

        <ReportCard
          title="Staff Performance"
          onExport={() =>
            downloadCsvFile(
              toCsv(
                ["Staff", "Email", "Assigned Enquiries", "Won", "Quotations Created"],
                reports.staffPerformance.map((r) => [
                  r.full_name,
                  r.email,
                  r.assigned_enquiries,
                  r.won_enquiries,
                  r.quotations_created,
                ]),
              ),
              "staff-performance.csv",
            )
          }
        >
          {reports.staffPerformance.length === 0 ? (
            <EmptyReport />
          ) : (
            <ul className="divide-y divide-border text-xs">
              {reports.staffPerformance.map((r) => (
                <li key={r.email} className="py-2">
                  <p className="font-semibold">{r.full_name}</p>
                  <p className="text-muted-foreground">
                    {r.assigned_enquiries} enquiries · {r.won_enquiries} won · {r.quotations_created}{" "}
                    quotes
                  </p>
                </li>
              ))}
            </ul>
          )}
        </ReportCard>
      </div>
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
    <div className="rounded-xl border border-border bg-card p-5 shadow-sm space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold">{title}</h3>
        <button type="button" onClick={onExport} className={adminBtnSecondary}>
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
