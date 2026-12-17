import { useEffect, useState, type FormEvent } from "react";
import {
  AlertCircle,
  CheckCircle2,
  FileDown,
  FileText,
  IndianRupee,
  Plus,
  Receipt,
  Trash2,
} from "lucide-react";
import { downloadQuotationPdfFn, fetchAdminOrders } from "@backend/routes/admin.routes";
import {
  createExpenseFn,
  createInvoiceFromOrderFn,
  deleteExpenseFn,
  downloadInvoicePdfFn,
  downloadPaymentReceiptPdfFn,
  fetchExpensesFn,
  fetchInvoicesFn,
  fetchPaymentTransactionsFn,
  fetchPurchasesFn,
  recordPaymentTransactionFn,
} from "@backend/routes/factory-money.routes";
import { hasPermission } from "@backend/middlewares/rbac";
import { formatDateIN, formatINR, type StaffPrincipal } from "@backend/models/types";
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

type OrderRow = Extract<
  Awaited<ReturnType<typeof fetchAdminOrders>>,
  { ok: true }
>["data"][number];
type PurchaseRow = Extract<
  Awaited<ReturnType<typeof fetchPurchasesFn>>,
  { ok: true }
>["data"]["rows"][number];
type PaymentTxRow = Extract<
  Awaited<ReturnType<typeof fetchPaymentTransactionsFn>>,
  { ok: true }
>["data"]["rows"][number];
type ExpenseRow = Extract<
  Awaited<ReturnType<typeof fetchExpensesFn>>,
  { ok: true }
>["data"]["rows"][number];
type InvoiceRow = Extract<
  Awaited<ReturnType<typeof fetchInvoicesFn>>,
  { ok: true }
>["data"]["rows"][number];

const PAYMENT_MODES = ["UPI", "NEFT/RTGS", "Bank Transfer", "Cash", "Cheque"] as const;
const EXPENSE_CATEGORIES = [
  "Electricity",
  "Labour",
  "Transport",
  "Maintenance",
  "Packaging",
  "Rent",
  "Other",
] as const;

type MoneyTab = "collect" | "suppliers" | "expenses" | "invoices" | "history";

function MigrationNotice() {
  return (
    <div className="rounded-2xl border border-amber-500/35 bg-amber-500/10 p-5 text-sm text-amber-100/90">
      <p className="flex items-center gap-2 font-semibold text-amber-300">
        <AlertCircle className="h-4 w-4 shrink-0" /> One-Time Database Setup Needed
      </p>
      <p className="mt-1">
        Run{" "}
        <code className="rounded bg-black/30 px-1.5 py-0.5 text-xs">
          database/migrations/004_factory_operations_and_accounting.sql
        </code>{" "}
        once in Supabase SQL Editor to enable Supplier Payments, Expenses, Payment History, and
        GST Tax Invoices.
      </p>
    </div>
  );
}

export function MoneyModule({
  principal,
  initialTab = "collect",
  highlightOrderId,
}: {
  principal: StaffPrincipal;
  initialTab?: MoneyTab | undefined;
  highlightOrderId?: string | undefined;
}) {
  const [orders, setOrders] = useState<OrderRow[]>([]);
  const [purchases, setPurchases] = useState<PurchaseRow[]>([]);
  const [transactions, setTransactions] = useState<PaymentTxRow[]>([]);
  const [expenses, setExpenses] = useState<ExpenseRow[]>([]);
  const [invoices, setInvoices] = useState<InvoiceRow[]>([]);
  const [schemaPending, setSchemaPending] = useState(false);

  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<MoneyTab>(initialTab);
  const [recordingKey, setRecordingKey] = useState<string | null>(null);
  const [amountInput, setAmountInput] = useState("");
  const [modeInput, setModeInput] = useState<(typeof PAYMENT_MODES)[number]>("Bank Transfer");
  const [refInput, setRefInput] = useState("");
  const [dateInput, setDateInput] = useState(() => new Date().toISOString().slice(0, 10));
  const [showExpenseForm, setShowExpenseForm] = useState(false);
  const [showInvoiceForm, setShowInvoiceForm] = useState(false);
  const [showRefundForm, setShowRefundForm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ type: "success" | "error"; text: string } | null>(null);

  const canManage = hasPermission(principal.permissions, "orders.manage");

  async function load() {
    setLoading(true);
    const [oRes, pRes, txRes, expRes, invRes] = await Promise.all([
      fetchAdminOrders({ data: {} }),
      fetchPurchasesFn().catch(() => null),
      fetchPaymentTransactionsFn().catch(() => null),
      fetchExpensesFn().catch(() => null),
      fetchInvoicesFn().catch(() => null),
    ]);
    if (oRes.ok) setOrders(oRes.data);
    else setNotice({ type: "error", text: oRes.message });

    let pending = false;
    if (pRes && pRes.ok) {
      setPurchases(pRes.data.rows);
      if (pRes.data.schemaPending) pending = true;
    }
    if (txRes && txRes.ok) {
      setTransactions(txRes.data.rows);
      if (txRes.data.schemaPending) pending = true;
    }
    if (expRes && expRes.ok) {
      setExpenses(expRes.data.rows);
      if (expRes.data.schemaPending) pending = true;
    }
    if (invRes && invRes.ok) {
      setInvoices(invRes.data.rows);
      if (invRes.data.schemaPending) pending = true;
    }
    setSchemaPending(pending);
    setLoading(false);
  }

  useEffect(() => {
    void load();
  }, []);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    if (!highlightOrderId || loading) return;
    const el = document.getElementById(`money-order-${highlightOrderId}`);
    if (el) el.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [highlightOrderId, loading]);

  if (loading) return <AdminLoading label="Loading financial records…" />;

  const activeOrders = orders.filter((o) => o.status !== "Cancelled");
  const totalReceivedPaise = activeOrders.reduce((s, o) => s + o.paid_paise, 0);
  const toCollectOrders = activeOrders.filter(
    (o) => o.pricing_confirmed && o.payment_status !== "Paid" && o.total_paise - o.paid_paise > 0,
  );
  const totalToCollectPaise = toCollectOrders.reduce(
    (s, o) => s + Math.max(0, o.total_paise - o.paid_paise),
    0,
  );
  const unpaidPurchases = purchases.filter(
    (p) => p.payment_status !== "Paid" && p.total_paise - p.paid_paise > 0,
  );
  const totalSupplierDuePaise = unpaidPurchases.reduce(
    (s, p) => s + Math.max(0, p.total_paise - p.paid_paise),
    0,
  );
  const totalExpensesPaise = expenses.reduce((s, e) => s + e.amount_paise, 0);

  const invoicedOrderIds = new Set(invoices.map((i) => i.order_id));
  const ordersWithoutInvoice = activeOrders.filter((o) => !invoicedOrderIds.has(o.id));

  function openPaymentBox(key: string, remainingPaise: number) {
    setRecordingKey(key);
    setAmountInput((Math.max(0, remainingPaise) / 100).toFixed(2));
    setModeInput("Bank Transfer");
    setRefInput("");
    setDateInput(new Date().toISOString().slice(0, 10));
    setNotice(null);
  }

  async function submitOrderPayment(e: FormEvent, order: OrderRow) {
    e.preventDefault();
    const rupees = Number(amountInput);
    if (!Number.isFinite(rupees) || rupees <= 0) {
      setNotice({ type: "error", text: "Enter a valid payment amount." });
      return;
    }
    setBusy(true);
    const res = await recordPaymentTransactionFn({
      data: {
        direction: "received",
        orderId: order.id,
        partyName: order.customer_name,
        amountPaise: Math.round(rupees * 100),
        paymentDate: dateInput,
        paymentMode: modeInput,
        referenceNumber: refInput,
        notes: `Order ${order.order_number}`,
      },
    });
    setBusy(false);
    if (res.ok) {
      setRecordingKey(null);
      setNotice({
        type: "success",
        text: `Recorded ${formatINR(Math.round(rupees * 100))} received from ${order.customer_name}.`,
      });
      void load();
    } else {
      setNotice({ type: "error", text: res.message });
    }
  }

  async function submitSupplierPayment(e: FormEvent, purchase: PurchaseRow) {
    e.preventDefault();
    const rupees = Number(amountInput);
    if (!Number.isFinite(rupees) || rupees <= 0) {
      setNotice({ type: "error", text: "Enter a valid payment amount." });
      return;
    }
    setBusy(true);
    const res = await recordPaymentTransactionFn({
      data: {
        direction: "paid",
        purchaseId: purchase.id,
        partyName: purchase.supplier_name,
        amountPaise: Math.round(rupees * 100),
        paymentDate: dateInput,
        paymentMode: modeInput,
        referenceNumber: refInput,
        notes: `Purchase ${purchase.purchase_number}`,
      },
    });
    setBusy(false);
    if (res.ok) {
      setRecordingKey(null);
      setNotice({
        type: "success",
        text: `Recorded ${formatINR(Math.round(rupees * 100))} paid to ${purchase.supplier_name}.`,
      });
      void load();
    } else {
      setNotice({ type: "error", text: res.message });
    }
  }

  async function handleAddExpense(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const rupees = Number(fd.get("amount") ?? 0);
    if (!Number.isFinite(rupees) || rupees <= 0) {
      setNotice({ type: "error", text: "Enter a valid expense amount." });
      return;
    }
    setBusy(true);
    const res = await createExpenseFn({
      data: {
        expenseDate: String(fd.get("expenseDate") ?? new Date().toISOString().slice(0, 10)),
        category: String(fd.get("category") ?? "Other") as (typeof EXPENSE_CATEGORIES)[number],
        description: String(fd.get("description") ?? ""),
        amountPaise: Math.round(rupees * 100),
        paymentMode: String(fd.get("paymentMode") ?? "Bank Transfer") as (typeof PAYMENT_MODES)[number],
        referenceNumber: String(fd.get("referenceNumber") ?? ""),
        notes: String(fd.get("notes") ?? ""),
      },
    });
    setBusy(false);
    if (res.ok) {
      setShowExpenseForm(false);
      setNotice({ type: "success", text: "Expense recorded." });
      void load();
    } else {
      setNotice({ type: "error", text: res.message });
    }
  }

  async function handleCreateInvoice(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const orderId = String(fd.get("orderId") ?? "");
    if (!orderId) return;
    setBusy(true);
    const res = await createInvoiceFromOrderFn({
      data: {
        orderId,
        invoiceDate: String(fd.get("invoiceDate") ?? new Date().toISOString().slice(0, 10)),
        paymentDueDate: String(fd.get("paymentDueDate") ?? "") || undefined,
        notes: String(fd.get("notes") ?? ""),
      },
    });
    setBusy(false);
    if (res.ok) {
      setShowInvoiceForm(false);
      setNotice({
        type: "success",
        text: `GST Tax Invoice ${res.data.invoiceNumber} created.`,
      });
      void load();
    } else {
      setNotice({ type: "error", text: res.message });
    }
  }

  async function handleRecordRefund(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const fd = new FormData(form);
    const orderId = String(fd.get("orderId") ?? "");
    const order = orders.find((o) => o.id === orderId);
    if (!order) {
      setNotice({ type: "error", text: "Select an order to refund." });
      return;
    }
    const rupees = Number(fd.get("amount") ?? 0);
    if (!Number.isFinite(rupees) || rupees <= 0) {
      setNotice({ type: "error", text: "Enter a valid refund amount greater than zero." });
      return;
    }
    const amountPaise = Math.round(rupees * 100);
    if (amountPaise > order.paid_paise) {
      setNotice({
        type: "error",
        text: `Refund cannot exceed the paid amount (${formatINR(order.paid_paise)}).`,
      });
      return;
    }
    const reason = String(fd.get("reason") ?? "").trim();
    setBusy(true);
    const res = await recordPaymentTransactionFn({
      data: {
        direction: "paid",
        orderId: order.id,
        partyName: order.customer_name,
        amountPaise,
        paymentDate: String(fd.get("paymentDate") ?? new Date().toISOString().slice(0, 10)),
        paymentMode: String(fd.get("paymentMode") ?? "Bank Transfer") as (typeof PAYMENT_MODES)[number],
        referenceNumber: String(fd.get("referenceNumber") ?? ""),
        notes: reason ? `Refund: ${reason}` : `Refund for ${order.order_number}`,
      },
    });
    setBusy(false);
    if (res.ok) {
      form.reset();
      setShowRefundForm(false);
      setNotice({
        type: "success",
        text: `Recorded refund of ${formatINR(amountPaise)} for ${order.order_number}.`,
      });
      void load();
    } else {
      setNotice({ type: "error", text: res.message });
    }
  }

  const refundableOrders = orders.filter((o) => o.paid_paise > 0);

  const tabs: { key: MoneyTab; label: string }[] = [
    { key: "collect", label: `Money Customers Owe (${toCollectOrders.length})` },
    { key: "suppliers", label: `Money We Owe Suppliers (${unpaidPurchases.length})` },
    { key: "expenses", label: `Business Expenses (${expenses.length})` },
    { key: "invoices", label: `GST Invoices (${invoices.length})` },
    { key: "history", label: `Payment History (${transactions.length})` },
  ];

  return (
    <div className="space-y-6">
      {notice && (
        <AdminAlert
          type={notice.type}
          message={notice.text}
          onDismiss={() => setNotice(null)}
        />
      )}

      {/* 4 Headline Financial Figures */}
      <div className="grid gap-3.5 sm:grid-cols-2 xl:grid-cols-4">
        <div className="admin-card min-w-0 overflow-hidden rounded-xl !border-primary/30 px-4 py-3.5">
          <p className="text-xs font-medium text-muted-foreground">Money Customers Owe</p>
          <p className="mt-2 break-words text-xl sm:text-2xl font-semibold leading-tight tracking-tight tabular-nums text-primary">
            {formatINR(totalToCollectPaise)}
          </p>
          <p className="mt-1 text-[11px] text-muted-foreground">
            {toCollectOrders.length} unpaid {toCollectOrders.length === 1 ? "order" : "orders"}
          </p>
        </div>

        <div className="admin-card min-w-0 overflow-hidden rounded-xl px-4 py-3.5">
          <p className="text-xs font-medium text-muted-foreground">Payments Received</p>
          <p className="mt-2 break-words text-xl sm:text-2xl font-semibold leading-tight tracking-tight tabular-nums text-emerald-300">
            {formatINR(totalReceivedPaise)}
          </p>
          <p className="mt-1 text-[11px] text-muted-foreground">From customer orders</p>
        </div>

        <div className="admin-card min-w-0 overflow-hidden rounded-xl px-4 py-3.5">
          <p className="text-xs font-medium text-muted-foreground">Money We Owe Suppliers</p>
          <p className="mt-2 break-words text-xl sm:text-2xl font-semibold leading-tight tracking-tight tabular-nums text-foreground">
            {formatINR(totalSupplierDuePaise)}
          </p>
          <p className="mt-1 text-[11px] text-muted-foreground">
            {unpaidPurchases.length} unpaid {unpaidPurchases.length === 1 ? "purchase" : "purchases"}
          </p>
        </div>

        <div className="admin-card min-w-0 overflow-hidden rounded-xl px-4 py-3.5">
          <p className="text-xs font-medium text-muted-foreground">Business Expenses</p>
          <p className="mt-2 break-words text-xl sm:text-2xl font-semibold leading-tight tracking-tight tabular-nums text-foreground">
            {formatINR(totalExpensesPaise)}
          </p>
          <p className="mt-1 text-[11px] text-muted-foreground">
            {expenses.length} {expenses.length === 1 ? "entry" : "entries"}
          </p>
        </div>
      </div>

      {/* Money Tabs */}
      <div className="inline-flex max-w-full flex-wrap items-center gap-1 rounded-xl border border-white/[0.08] bg-white/[0.025] p-1">
        {tabs.map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => setTab(t.key)}
            className={`rounded-lg px-3 py-1.5 text-[13px] font-medium transition duration-150 cursor-pointer ${
              tab === t.key
                ? "bg-primary/[0.16] text-primary shadow-[inset_0_0_0_1px_oklch(80%_0.145_78/0.25)]"
                : "text-muted-foreground hover:bg-white/[0.04] hover:text-foreground"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* TAB 1: PAYMENTS TO COLLECT */}
      {tab === "collect" &&
        (toCollectOrders.length === 0 ? (
          <AdminEmpty
            title="No pending customer balances"
            description="All recorded customer orders are currently paid in full."
          />
        ) : (
          <div className="space-y-4">
            {toCollectOrders.map((order) => {
              const balancePaise = Math.max(0, order.total_paise - order.paid_paise);
              const isOpen = recordingKey === `ord:${order.id}`;
              return (
                <div
                  key={order.id}
                  id={`money-order-${order.id}`}
                  className={`rounded-2xl border bg-card p-5 space-y-4 ${
                    highlightOrderId === order.id
                      ? "border-primary ring-2 ring-primary/25"
                      : "border-border"
                  }`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-sm font-semibold text-primary">
                          {order.order_number}
                        </span>
                        <StatusBadge status={order.payment_status} />
                        <StatusBadge status={order.status} />
                      </div>
                      <h3 className="mt-1 font-display text-2xl">{order.customer_name}</h3>
                      <p className="text-xs text-muted-foreground">
                        Order Date: {formatDateIN(order.created_at)}
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="text-xs text-muted-foreground">Balance to Collect</p>
                      <p className="font-display text-3xl tabular-nums text-primary">
                        {formatINR(balancePaise)}
                      </p>
                      <p className="text-xs text-muted-foreground tabular-nums">
                        Total: {formatINR(order.total_paise)} · Paid: {formatINR(order.paid_paise)}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5 border-t border-border pt-3">
                    {canManage && !isOpen && (
                      <button
                        type="button"
                        onClick={() => openPaymentBox(`ord:${order.id}`, balancePaise)}
                        className={adminBtnPrimary}
                      >
                        <IndianRupee className="h-3.5 w-3.5" /> Record Payment Received
                      </button>
                    )}
                    {order.quotation_id && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={async () => {
                          setBusy(true);
                          const res = await downloadQuotationPdfFn({
                            data: { id: order.quotation_id! },
                          });
                          setBusy(false);
                          if (res.ok) {
                            downloadBase64File(
                              res.data.base64,
                              res.data.fileName,
                              "application/pdf",
                            );
                          }
                        }}
                        className={adminBtnSecondary}
                      >
                        <FileDown className="h-3.5 w-3.5" /> Price Offer PDF
                      </button>
                    )}
                  </div>

                  {isOpen && (
                    <form
                      onSubmit={(e) => void submitOrderPayment(e, order)}
                      className="grid gap-3 rounded-xl border border-primary/25 bg-background/60 p-4 sm:grid-cols-4 items-end"
                    >
                      <label className="text-xs font-medium">
                        Amount Received (₹) *
                        <input
                          type="number"
                          step="0.01"
                          min="0.01"
                          max={(balancePaise / 100).toFixed(2)}
                          required
                          value={amountInput}
                          onChange={(e) => setAmountInput(e.target.value)}
                          className={`${adminInput} mt-1`}
                        />
                      </label>
                      <label className="text-xs font-medium">
                        Payment Mode
                        <select
                          value={modeInput}
                          onChange={(e) =>
                            setModeInput(e.target.value as (typeof PAYMENT_MODES)[number])
                          }
                          className={`${adminInput} mt-1`}
                        >
                          {PAYMENT_MODES.map((m) => (
                            <option key={m}>{m}</option>
                          ))}
                        </select>
                      </label>
                      <label className="text-xs font-medium">
                        Date
                        <input
                          type="date"
                          value={dateInput}
                          onChange={(e) => setDateInput(e.target.value)}
                          className={`${adminInput} mt-1`}
                        />
                      </label>
                      <label className="text-xs font-medium">
                        Reference / UTR No.
                        <input
                          value={refInput}
                          onChange={(e) => setRefInput(e.target.value)}
                          placeholder="Optional"
                          className={`${adminInput} mt-1`}
                        />
                      </label>
                      <div className="sm:col-span-4 flex gap-2">
                        <button type="submit" disabled={busy} className={adminBtnPrimary}>
                          <CheckCircle2 className="h-4 w-4" /> Save Payment
                        </button>
                        <button
                          type="button"
                          onClick={() => setRecordingKey(null)}
                          className={adminBtnSecondary}
                        >
                          Cancel
                        </button>
                      </div>
                    </form>
                  )}
                </div>
              );
            })}
          </div>
        ))}

      {/* TAB 2: SUPPLIER PAYMENTS */}
      {tab === "suppliers" &&
        (schemaPending ? (
          <MigrationNotice />
        ) : unpaidPurchases.length === 0 ? (
          <AdminEmpty
            title="No pending supplier payments"
            description="Unpaid raw material or packaging purchase bills will appear here."
          />
        ) : (
          <div className="space-y-4">
            {unpaidPurchases.map((p) => {
              const balancePaise = Math.max(0, p.total_paise - p.paid_paise);
              const isOpen = recordingKey === `pur:${p.id}`;
              return (
                <div key={p.id} className="rounded-2xl border border-border bg-card p-5 space-y-4">
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-sm font-semibold text-primary">
                          {p.purchase_number}
                        </span>
                        <StatusBadge status={p.payment_status} />
                      </div>
                      <h3 className="mt-1 font-display text-2xl">{p.supplier_name}</h3>
                      <p className="text-xs text-muted-foreground">
                        Date: {formatDateIN(p.purchase_date)}
                        {p.bill_number ? ` · Bill #${p.bill_number}` : ""}
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="text-xs text-muted-foreground">Balance to Pay</p>
                      <p className="font-display text-3xl tabular-nums text-foreground">
                        {formatINR(balancePaise)}
                      </p>
                      <p className="text-xs text-muted-foreground tabular-nums">
                        Total: {formatINR(p.total_paise)} · Paid: {formatINR(p.paid_paise)}
                      </p>
                    </div>
                  </div>

                  {canManage && !isOpen && (
                    <div className="border-t border-border pt-3">
                      <button
                        type="button"
                        onClick={() => openPaymentBox(`pur:${p.id}`, balancePaise)}
                        className={adminBtnPrimary}
                      >
                        <IndianRupee className="h-3.5 w-3.5" /> Record Supplier Payment
                      </button>
                    </div>
                  )}

                  {isOpen && (
                    <form
                      onSubmit={(e) => void submitSupplierPayment(e, p)}
                      className="grid gap-3 rounded-xl border border-primary/25 bg-background/60 p-4 sm:grid-cols-4 items-end"
                    >
                      <label className="text-xs font-medium">
                        Amount Paid (₹) *
                        <input
                          type="number"
                          step="0.01"
                          min="0.01"
                          max={(balancePaise / 100).toFixed(2)}
                          required
                          value={amountInput}
                          onChange={(e) => setAmountInput(e.target.value)}
                          className={`${adminInput} mt-1`}
                        />
                      </label>
                      <label className="text-xs font-medium">
                        Payment Mode
                        <select
                          value={modeInput}
                          onChange={(e) =>
                            setModeInput(e.target.value as (typeof PAYMENT_MODES)[number])
                          }
                          className={`${adminInput} mt-1`}
                        >
                          {PAYMENT_MODES.map((m) => (
                            <option key={m}>{m}</option>
                          ))}
                        </select>
                      </label>
                      <label className="text-xs font-medium">
                        Date
                        <input
                          type="date"
                          value={dateInput}
                          onChange={(e) => setDateInput(e.target.value)}
                          className={`${adminInput} mt-1`}
                        />
                      </label>
                      <label className="text-xs font-medium">
                        Reference / UTR No.
                        <input
                          value={refInput}
                          onChange={(e) => setRefInput(e.target.value)}
                          placeholder="Optional"
                          className={`${adminInput} mt-1`}
                        />
                      </label>
                      <div className="sm:col-span-4 flex gap-2">
                        <button type="submit" disabled={busy} className={adminBtnPrimary}>
                          <CheckCircle2 className="h-4 w-4" /> Save Payment
                        </button>
                        <button
                          type="button"
                          onClick={() => setRecordingKey(null)}
                          className={adminBtnSecondary}
                        >
                          Cancel
                        </button>
                      </div>
                    </form>
                  )}
                </div>
              );
            })}
          </div>
        ))}

      {/* TAB 3: EXPENSES */}
      {tab === "expenses" &&
        (schemaPending ? (
          <MigrationNotice />
        ) : (
          <div className="space-y-5">
            {canManage && (
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => setShowExpenseForm((v) => !v)}
                  className={adminBtnPrimary}
                >
                  <Plus className="h-4 w-4" /> {showExpenseForm ? "Close Form" : "Add Expense"}
                </button>
              </div>
            )}

            {showExpenseForm && canManage && (
              <form
                onSubmit={handleAddExpense}
                className="grid gap-4 rounded-2xl border border-border bg-card p-6 sm:grid-cols-3"
              >
                <h3 className="sm:col-span-3 text-base font-semibold">Record Business Expense</h3>
                <label className="text-xs font-medium">
                  Category
                  <select name="category" className={`${adminInput} mt-1`}>
                    {EXPENSE_CATEGORIES.map((c) => (
                      <option key={c}>{c}</option>
                    ))}
                  </select>
                </label>
                <label className="text-xs font-medium">
                  Amount (₹) *
                  <input
                    name="amount"
                    type="number"
                    step="0.01"
                    min="0.01"
                    required
                    className={`${adminInput} mt-1`}
                  />
                </label>
                <label className="text-xs font-medium">
                  Date
                  <input
                    name="expenseDate"
                    type="date"
                    defaultValue={new Date().toISOString().slice(0, 10)}
                    className={`${adminInput} mt-1`}
                  />
                </label>
                <label className="text-xs font-medium sm:col-span-2">
                  Description *
                  <input
                    name="description"
                    required
                    placeholder="e.g. Monthly factory electricity bill"
                    className={`${adminInput} mt-1`}
                  />
                </label>
                <label className="text-xs font-medium">
                  Payment Mode
                  <select name="paymentMode" className={`${adminInput} mt-1`}>
                    {PAYMENT_MODES.map((m) => (
                      <option key={m}>{m}</option>
                    ))}
                  </select>
                </label>
                <label className="text-xs font-medium">
                  Reference / Bill No.
                  <input name="referenceNumber" className={`${adminInput} mt-1`} />
                </label>
                <label className="text-xs font-medium sm:col-span-2">
                  Notes
                  <input name="notes" className={`${adminInput} mt-1`} />
                </label>
                <div className="sm:col-span-3">
                  <button type="submit" disabled={busy} className={adminBtnPrimary}>
                    Save Expense
                  </button>
                </div>
              </form>
            )}

            {expenses.length === 0 ? (
              <AdminEmpty
                title="No business expenses recorded yet"
                description="Track electricity, labour, transport, maintenance, and other factory expenses here."
              />
            ) : (
              <div className="overflow-hidden rounded-2xl border border-border bg-card">
                <div className="overflow-x-auto">
                  <table className="responsive-table w-full text-left text-sm">
                    <thead className="border-b border-border bg-background/40 text-[11px] uppercase tracking-wider text-muted-foreground">
                      <tr>
                        <th className="px-5 py-3">Date</th>
                        <th className="px-4 py-3">Category</th>
                        <th className="px-4 py-3">Description</th>
                        <th className="px-4 py-3">Mode</th>
                        <th className="px-5 py-3 text-right">Amount</th>
                        {canManage && <th className="px-4 py-3 text-right" />}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {expenses.map((ex) => (
                        <tr key={ex.id}>
                          <td data-label="Date" className="px-5 py-3 text-xs text-muted-foreground whitespace-nowrap">
                            {formatDateIN(ex.expense_date)}
                          </td>
                          <td data-label="Category" className="px-4 py-3 text-xs font-medium">{ex.category}</td>
                          <td data-label="Description" className="px-4 py-3 text-foreground">{ex.description}</td>
                          <td data-label="Mode" className="px-4 py-3 text-xs text-muted-foreground">
                            {ex.payment_mode}
                          </td>
                          <td data-label="Amount" className="px-5 py-3 text-right font-semibold tabular-nums">
                            {formatINR(ex.amount_paise)}
                          </td>
                          {canManage && (
                            <td data-label="Action" className="px-4 py-3 text-right">
                              <button
                                type="button"
                                onClick={async () => {
                                  if (!window.confirm("Delete this expense record?")) return;
                                  await deleteExpenseFn({ data: { id: ex.id } });
                                  void load();
                                }}
                                className={adminBtnDanger}
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </td>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        ))}

      {/* TAB 4: GST TAX INVOICES */}
      {tab === "invoices" &&
        (schemaPending ? (
          <MigrationNotice />
        ) : (
          <div className="space-y-5">
            {canManage && (
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => setShowInvoiceForm((v) => !v)}
                  className={adminBtnPrimary}
                >
                  <Receipt className="h-4 w-4" />{" "}
                  {showInvoiceForm ? "Close Form" : "Create GST Invoice"}
                </button>
              </div>
            )}

            {showInvoiceForm && canManage && (
              <form
                onSubmit={handleCreateInvoice}
                className="grid gap-4 rounded-2xl border border-border bg-card p-6 sm:grid-cols-3"
              >
                <h3 className="sm:col-span-3 text-base font-semibold">
                  Create GST Invoice
                </h3>
                {ordersWithoutInvoice.length === 0 ? (
                  <p className="sm:col-span-3 text-sm text-muted-foreground">
                    All active orders already have a GST invoice generated.
                  </p>
                ) : (
                  <>
                    <label className="text-xs font-medium sm:col-span-3">
                      Select Order *
                      <select name="orderId" required className={`${adminInput} mt-1`}>
                        <option value="">Choose an order…</option>
                        {ordersWithoutInvoice.map((o) => (
                          <option key={o.id} value={o.id}>
                            {o.order_number} — {o.customer_name} ({formatINR(o.total_paise)})
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="text-xs font-medium">
                      Invoice Date
                      <input
                        name="invoiceDate"
                        type="date"
                        defaultValue={new Date().toISOString().slice(0, 10)}
                        className={`${adminInput} mt-1`}
                      />
                    </label>
                    <label className="text-xs font-medium">
                      Payment Due Date (optional)
                      <input name="paymentDueDate" type="date" className={`${adminInput} mt-1`} />
                    </label>
                    <label className="text-xs font-medium">
                      Notes
                      <input name="notes" className={`${adminInput} mt-1`} />
                    </label>
                    <div className="sm:col-span-3">
                      <button type="submit" disabled={busy} className={adminBtnPrimary}>
                        Create Invoice
                      </button>
                    </div>
                  </>
                )}
              </form>
            )}

            {invoices.length === 0 ? (
              <AdminEmpty
                title="No GST invoices generated yet"
                description="Generate a formal GST Tax Invoice from any confirmed customer order above."
              />
            ) : (
              <div className="space-y-4">
                {invoices.map((inv) => (
                  <div
                    key={inv.id}
                    className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-border bg-card p-5"
                  >
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-sm font-semibold text-primary">
                          {inv.invoice_number}
                        </span>
                        <StatusBadge status={inv.payment_status} />
                        {inv.order_number && (
                          <span className="text-xs text-muted-foreground">
                            Order {inv.order_number}
                          </span>
                        )}
                      </div>
                      <h4 className="mt-1 font-display text-2xl">{inv.customer_name}</h4>
                      <p className="text-xs text-muted-foreground">
                        Invoice Date: {formatDateIN(inv.invoice_date)}
                        {inv.payment_due_date
                          ? ` · Due: ${formatDateIN(inv.payment_due_date)}`
                          : ""}
                      </p>
                    </div>
                    <div className="flex items-center gap-4">
                      <div className="text-right">
                        <p className="font-display text-2xl tabular-nums">
                          {formatINR(inv.total_paise)}
                        </p>
                        <p className="text-xs text-muted-foreground tabular-nums">
                          Paid: {formatINR(inv.paid_paise)}
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={async () => {
                          setBusy(true);
                          const res = await downloadInvoicePdfFn({ data: { id: inv.id } });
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
                        <FileText className="h-3.5 w-3.5" /> Invoice PDF
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        ))}

      {/* TAB 5: PAYMENT HISTORY LEDGER */}
      {tab === "history" &&
        (schemaPending ? (
          <MigrationNotice />
        ) : (
          <div className="space-y-4">
            {canManage && refundableOrders.length > 0 && (
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => setShowRefundForm((v) => !v)}
                  className={adminBtnSecondary}
                >
                  <Plus className="h-3.5 w-3.5" />{" "}
                  {showRefundForm ? "Close Refund Form" : "Record Customer Refund"}
                </button>
              </div>
            )}

            {showRefundForm && canManage && (
              <form
                onSubmit={handleRecordRefund}
                className="grid gap-4 rounded-2xl border border-border bg-card p-5 sm:grid-cols-3"
              >
                <h3 className="sm:col-span-3 text-sm font-semibold">Record Customer Refund</h3>
                <label className="text-xs font-medium sm:col-span-2">
                  Order *
                  <select name="orderId" required className={`${adminInput} mt-1`}>
                    <option value="">Choose a paid order…</option>
                    {refundableOrders.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.order_number} — {o.customer_name} (Paid: {formatINR(o.paid_paise)})
                      </option>
                    ))}
                  </select>
                </label>
                <label className="text-xs font-medium">
                  Refund Amount (₹) *
                  <input
                    name="amount"
                    type="number"
                    min="0.01"
                    step="0.01"
                    required
                    className={`${adminInput} mt-1 tabular-nums`}
                  />
                </label>
                <label className="text-xs font-medium">
                  Refund Date
                  <input
                    name="paymentDate"
                    type="date"
                    defaultValue={new Date().toISOString().slice(0, 10)}
                    className={`${adminInput} mt-1`}
                  />
                </label>
                <label className="text-xs font-medium">
                  Refund Mode
                  <select name="paymentMode" defaultValue="Bank Transfer" className={`${adminInput} mt-1`}>
                    {PAYMENT_MODES.map((m) => (
                      <option key={m}>{m}</option>
                    ))}
                  </select>
                </label>
                <label className="text-xs font-medium">
                  UTR / Reference No.
                  <input name="referenceNumber" className={`${adminInput} mt-1`} />
                </label>
                <label className="text-xs font-medium sm:col-span-3">
                  Reason / Notes
                  <input name="reason" placeholder="e.g. Cancelled before dispatch / quantity adjustment" className={`${adminInput} mt-1`} />
                </label>
                <div className="sm:col-span-3 flex gap-2">
                  <button type="submit" disabled={busy} className={adminBtnPrimary}>
                    Save Refund
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowRefundForm(false)}
                    className={adminBtnSecondary}
                  >
                    Cancel
                  </button>
                </div>
              </form>
            )}

            {transactions.length === 0 ? (
              <AdminEmpty
                title="No payment transactions logged yet"
                description="Every buyer payment received, refund issued, and supplier payment made will appear here with date, mode, and reference number."
              />
            ) : (
              <div className="overflow-hidden rounded-2xl border border-border bg-card">
                <div className="overflow-x-auto">
                  <table className="responsive-table w-full text-left text-sm">
                    <thead className="border-b border-border bg-background/40 text-[11px] uppercase tracking-wider text-muted-foreground">
                      <tr>
                        <th className="px-5 py-3">Date</th>
                        <th className="px-4 py-3">Type</th>
                        <th className="px-4 py-3">Party</th>
                        <th className="px-4 py-3">Mode &amp; Reference</th>
                        <th className="px-4 py-3 text-right">Amount</th>
                        <th className="px-5 py-3 text-right">Receipt</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {transactions.map((tx) => {
                        const isRefund = tx.direction === "paid" && Boolean(tx.order_id);
                        return (
                          <tr key={tx.id}>
                            <td data-label="Date" className="px-5 py-3 text-xs text-muted-foreground whitespace-nowrap">
                              {formatDateIN(tx.payment_date)}
                            </td>
                            <td data-label="Type" className="px-4 py-3">
                              <span
                                className={`rounded-full border px-2.5 py-0.5 text-xs font-medium ${
                                  tx.direction === "received"
                                    ? "border-emerald-500/25 bg-emerald-500/15 text-emerald-300"
                                    : isRefund
                                      ? "border-rose-500/25 bg-rose-500/15 text-rose-300"
                                      : "border-amber-500/25 bg-amber-500/15 text-amber-300"
                                }`}
                              >
                                {tx.direction === "received"
                                  ? "Received"
                                  : isRefund
                                    ? "Refund"
                                    : "Paid Out"}
                              </span>
                            </td>
                            <td data-label="Party" className="px-4 py-3 font-medium text-foreground">{tx.party_name}</td>
                            <td data-label="Mode &amp; Reference" className="px-4 py-3 text-xs text-muted-foreground">
                              {tx.payment_mode}
                              {tx.reference_number ? ` · Ref: ${tx.reference_number}` : ""}
                            </td>
                            <td data-label="Amount"
                              className={`px-4 py-3 text-right font-semibold tabular-nums ${
                                tx.direction === "received" ? "text-emerald-300" : "text-foreground"
                              }`}
                            >
                              {tx.direction === "received" ? "+" : "−"}
                              {formatINR(tx.amount_paise)}
                            </td>
                            <td data-label="Receipt" className="px-5 py-3 text-right whitespace-nowrap">
                              <button
                                type="button"
                                disabled={busy}
                                onClick={async () => {
                                  setBusy(true);
                                  const res = await downloadPaymentReceiptPdfFn({ data: { id: tx.id } });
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
                                <FileText className="h-3.5 w-3.5" /> PDF
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        ))}
    </div>
  );
}
