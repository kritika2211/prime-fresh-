import { useEffect, useState, type FormEvent } from "react";
import {
  Bell,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  FileDown,
  FileText,
  History,
  IndianRupee,
  Mail,
  MessageSquare,
  Phone,
  Plus,
  Search,
  Send,
  Trash2,
  Truck,
} from "lucide-react";
import {
  addAdminOrderMessageFn,
  createManualOrderFn,
  downloadQuotationPdfFn,
  fetchAdminCatalog,
  fetchAdminCustomers,
  fetchAdminOrders,
  reviewAdminOrderFn,
  sendAdminOrderQuotationFn,
  updateAdminOrderFn,
  updateAdminOrderPricingFn,
} from "@backend/routes/admin.routes";
import {
  downloadOrderConfirmationPdfFn,
  downloadProformaInvoicePdfFn,
} from "@backend/routes/factory-money.routes";
import { hasPermission } from "@backend/middlewares/rbac";
import {
  ORDER_STATUSES,
  QUANTITY_UNITS,
  calculateQuotationTotals,
  formatDateIN,
  formatINR,
  type OrderStatus,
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
  formatStatusLabel,
} from "./admin-ui";

type OrderRow = Extract<Awaited<ReturnType<typeof fetchAdminOrders>>, { ok: true }>["data"][number];

type PricingDraft = {
  items: {
    id: string;
    productId: string;
    productName: string;
    packaging: string;
    quantity: number;
    unit: string;
    unitPriceRupees: string;
    gstPercent: string;
  }[];
  packagingRupees: string;
  otherChargesRupees: string;
  discountRupees: string;
  freightRupees: string;
  paymentTerms: string;
  validityDate: string;
  expectedDeliveryDate: string;
  notes: string;
  nextStatus: OrderStatus;
};

type OrderFilterGroup = "all" | "review" | "progress" | "completed" | "cancelled";

const REVIEW_STATUSES: ReadonlySet<OrderStatus> = new Set([
  "Request Received",
  "Under Review",
  "Price Confirmation Pending",
  "Awaiting Customer Confirmation",
  "Pending",
]);
const PROGRESS_STATUSES: ReadonlySet<OrderStatus> = new Set([
  "Confirmed",
  "Processing",
  "Ready for Dispatch",
  "Dispatched",
]);

function nextStepHintForOrder(o: OrderRow): string | null {
  if (o.status === "Cancelled" || o.status === "Delivered") return null;
  const latestRev = o.revisions?.[0];
  if (latestRev?.status === "Changes Requested") {
    return `Customer requested changes on Quotation v${latestRev.versionNumber}${latestRev.customerResponseNote ? `: "${latestRev.customerResponseNote}"` : ""}. Click "Send Revised Quotation" to issue v${latestRev.versionNumber + 1}.`;
  }
  if (!o.pricing_confirmed || o.current_quotation_version === 0) {
    return "Next step: Click “Send Quotation” below to finalise rates, packaging, GST & transport and send to the buyer.";
  }
  if (o.status === "Awaiting Customer Confirmation") {
    return `Quotation v${o.current_quotation_version} sent — waiting for buyer to accept online at /track, or click “Send Revised Quotation” if rates change.`;
  }
  if (o.status === "Confirmed" || o.status === "Processing") {
    return "Next step: Prepare the order and click “Dispatch Order” when ready to dispatch.";
  }
  if (o.status === "Ready for Dispatch") {
    return "Next step: Click “Dispatch Order” to enter transporter / LR details.";
  }
  return null;
}

export function OrdersModule({
  principal,
  highlightOrderId,
  initialOpenForm,
  onOpenDispatch,
  onRecordPayment,
}: {
  principal: StaffPrincipal;
  highlightOrderId?: string | undefined;
  initialOpenForm?: boolean | undefined;
  onOpenDispatch: (orderId?: string) => void;
  onRecordPayment?: (orderId: string) => void;
}) {
  const [allRows, setAllRows] = useState<OrderRow[]>([]);
  const [customers, setCustomers] = useState<{ id: string; business_name: string }[]>([]);
  const [products, setProducts] = useState<{ id: string; name: string }[]>([]);
  const [loading, setLoading] = useState(true);
  const [filterGroup, setFilterGroup] = useState<OrderFilterGroup>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [dateFilter, setDateFilter] = useState("");
  const [page, setPage] = useState(1);
  const ORDERS_PAGE_SIZE = 25;
  const [creating, setCreating] = useState(Boolean(initialOpenForm));
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ type: "success" | "error"; text: string } | null>(null);

  const [pricingOrderId, setPricingOrderId] = useState<string | null>(null);
  const [pricingDraft, setPricingDraft] = useState<PricingDraft | null>(null);
  const [expandedHistoryOrderId, setExpandedHistoryOrderId] = useState<string | null>(null);
  const [expandedCommsOrderId, setExpandedCommsOrderId] = useState<string | null>(null);
  const [messageDrafts, setMessageDrafts] = useState<Record<string, string>>({});

  const [lines, setLines] = useState<QuotationLineInput[]>([
    {
      productId: "",
      productName: "Yellow Mustard Oil",
      packaging: "",
      quantity: 100,
      unit: "litres",
      unitPricePaise: 0,
      gstRateBps: 500,
    },
  ]);

  const canManage = hasPermission(principal.permissions, "orders.manage");

  async function loadAll() {
    setLoading(true);
    const [oRes, cRes, pRes] = await Promise.all([
      fetchAdminOrders({ data: {} }),
      fetchAdminCustomers({ data: {} }),
      fetchAdminCatalog(),
    ]);
    if (oRes.ok) setAllRows(oRes.data);
    if (cRes.ok) setCustomers(cRes.data.map((c) => ({ id: c.id, business_name: c.business_name })));
    if (pRes.ok) {
      setProducts(
        pRes.data.products.filter((p) => p.is_active && !p.archived_at).map((p) => ({ id: p.id, name: p.name })),
      );
    }
    setLoading(false);
  }

  useEffect(() => {
    void loadAll();
  }, []);

  useEffect(() => {
    if (initialOpenForm) setCreating(true);
  }, [initialOpenForm]);

  const allOrdersForHistory = allRows;
  const reviewCount = allRows.filter((o) => (o.intake_decision !== "Ignored" && REVIEW_STATUSES.has(o.status))).length;
  const progressCount = allRows.filter((o) => PROGRESS_STATUSES.has(o.status)).length;
  const completedCount = allRows.filter((o) => o.status === "Delivered").length;
  const cancelledCount = allRows.filter((o) => o.status === "Cancelled").length;

  const rows = allRows.filter((o) => {
    const matchesGroup =
      filterGroup === "all"
        ? true
        : filterGroup === "review"
          ? (o.intake_decision !== "Ignored" && REVIEW_STATUSES.has(o.status))
          : filterGroup === "progress"
            ? PROGRESS_STATUSES.has(o.status)
            : filterGroup === "completed"
              ? o.status === "Delivered"
              : o.status === "Cancelled";
    if (!matchesGroup) return false;
    if (dateFilter && !String(o.created_at ?? "").startsWith(dateFilter)) return false;
    const needle = searchQuery.trim().toLowerCase();
    if (needle) {
      const hay = [
        o.order_number,
        o.customer_name,
        o.customer_contact,
        o.customer_phone,
        o.delivery_address,
        ...o.items.map((i) => i.product_name),
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      if (!hay.includes(needle)) return false;
    }
    return true;
  });

  const totalPages = Math.max(1, Math.ceil(rows.length / ORDERS_PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pagedRows = rows.slice(
    (safePage - 1) * ORDERS_PAGE_SIZE,
    safePage * ORDERS_PAGE_SIZE,
  );

  useEffect(() => {
    setPage(1);
  }, [filterGroup, searchQuery, dateFilter]);

  function validatePricingDraft(draft: PricingDraft): string | null {
    for (const it of draft.items) {
      const rate = Number(it.unitPriceRupees);
      const gst = Number(it.gstPercent);
      if (!Number.isFinite(it.quantity) || it.quantity <= 0) {
        return `Quantity for ${it.productName} must be greater than zero.`;
      }
      if (it.unitPriceRupees.trim() !== "" && (!Number.isFinite(rate) || rate < 0)) {
        return `Unit rate for ${it.productName} cannot be negative.`;
      }
      if (it.gstPercent.trim() !== "" && (!Number.isFinite(gst) || gst < 0 || gst > 100)) {
        return `GST % for ${it.productName} must be between 0% and 100%.`;
      }
    }
    const chargeFields: [string, string][] = [
      ["Packaging charges", draft.packagingRupees],
      ["Other charges", draft.otherChargesRupees],
      ["Discount", draft.discountRupees],
      ["Transportation / freight", draft.freightRupees],
    ];
    for (const [label, raw] of chargeFields) {
      if (raw.trim() !== "") {
        const val = Number(raw);
        if (!Number.isFinite(val) || val < 0) {
          return `${label} cannot be negative.`;
        }
      }
    }
    return null;
  }

  useEffect(() => {
    if (!highlightOrderId || loading) return;
    const el = document.getElementById(`order-card-${highlightOrderId}`);
    if (el) el.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [highlightOrderId, loading]);

  function openPricingEditor(o: OrderRow) {
    if (pricingOrderId === o.id) {
      setPricingOrderId(null);
      setPricingDraft(null);
      return;
    }
    const latestRev = o.revisions?.[0];
    const suggestedStatus: OrderStatus =
      o.status === "Request Received" ||
      o.status === "Under Review" ||
      o.status === "Price Confirmation Pending"
        ? "Awaiting Customer Confirmation"
        : o.status;
    setPricingOrderId(o.id);
    setPricingDraft({
      items: o.items.map((item) => ({
        id: item.id,
        productId: item.product_id ?? "",
        productName: item.product_name,
        packaging: item.packaging,
        quantity: item.quantity,
        unit: item.unit,
        unitPriceRupees: item.unit_price_paise > 0 ? String(item.unit_price_paise / 100) : "",
        gstPercent: String(item.gst_rate_bps > 0 ? item.gst_rate_bps / 100 : 5),
      })),
      packagingRupees: latestRev ? String(latestRev.packagingPaise / 100) : "0",
      otherChargesRupees: latestRev ? String(latestRev.otherChargesPaise / 100) : "0",
      discountRupees: o.discount_paise > 0 ? String(o.discount_paise / 100) : "0",
      freightRupees: o.freight_paise > 0 ? String(o.freight_paise / 100) : "0",
      paymentTerms: latestRev?.paymentTerms || "",
      validityDate: latestRev?.validityDate || "",
      expectedDeliveryDate: o.expected_delivery_date ?? "",
      notes: latestRev?.notes || o.notes || "",
      nextStatus: suggestedStatus,
    });
  }

  async function handleSendQuotation(e: FormEvent, order: OrderRow) {
    e.preventDefault();
    if (!pricingDraft) return;
    const validationErr = validatePricingDraft(pricingDraft);
    if (validationErr) {
      setNotice({ type: "error", text: validationErr });
      return;
    }
    setBusy(true);
    setNotice(null);
    const res = await sendAdminOrderQuotationFn({
      data: {
        orderId: order.id,
        items: pricingDraft.items.map((it) => ({
          id: it.id,
          productId: it.productId || "",
          productName: it.productName,
          packaging: it.packaging,
          quantity: it.quantity,
          unit: it.unit,
          unitPricePaise: Math.round((Number(it.unitPriceRupees) || 0) * 100),
          gstRateBps: Math.round((Number(it.gstPercent) || 0) * 100),
        })),
        packagingPaise: Math.round((Number(pricingDraft.packagingRupees) || 0) * 100),
        otherChargesPaise: Math.round((Number(pricingDraft.otherChargesRupees) || 0) * 100),
        discountPaise: Math.round((Number(pricingDraft.discountRupees) || 0) * 100),
        freightPaise: Math.round((Number(pricingDraft.freightRupees) || 0) * 100),
        paymentTerms: pricingDraft.paymentTerms,
        validityDate: pricingDraft.validityDate || null,
        expectedDeliveryDate: pricingDraft.expectedDeliveryDate || null,
        notes: pricingDraft.notes,
      },
    });
    setBusy(false);
    if (res.ok) {
      const externalSentChannels = res.data.notifications
        .filter((n) => n.channel !== "in_app" && n.status === "sent")
        .map((n) => n.channel.toUpperCase());
      const notifNote =
        externalSentChannels.length > 0
          ? `Website Notification Bell updated and external alert sent via ${externalSentChannels.join(", ")}.`
          : "Website Notification Bell updated. External WhatsApp/SMS/Email providers are not configured yet (logged in Notifications tab) — customer can review immediately in My Orders or /track.";
      setPricingOrderId(null);
      setPricingDraft(null);
      setNotice({
        type: "success",
        text: `Quotation v${res.data.revision.versionNumber} saved for ${order.order_number} (Total: ${formatINR(res.data.revision.totalPaise)}). ${notifNote}`,
      });
      void loadAll();
    } else {
      setNotice({ type: "error", text: res.message });
    }
  }

  async function handleSaveDraftPricing(order: OrderRow) {
    if (!pricingDraft) return;
    const validationErr = validatePricingDraft(pricingDraft);
    if (validationErr) {
      setNotice({ type: "error", text: validationErr });
      return;
    }
    setBusy(true);
    setNotice(null);
    const res = await updateAdminOrderPricingFn({
      data: {
        orderId: order.id,
        items: pricingDraft.items.map((it) => ({
          id: it.id,
          unitPricePaise: Math.round((Number(it.unitPriceRupees) || 0) * 100),
          gstRateBps: Math.round((Number(it.gstPercent) || 0) * 100),
          packaging: it.packaging,
          quantity: it.quantity,
        })),
        packagingPaise: Math.round((Number(pricingDraft.packagingRupees) || 0) * 100),
        otherChargesPaise: Math.round((Number(pricingDraft.otherChargesRupees) || 0) * 100),
        discountPaise: Math.round((Number(pricingDraft.discountRupees) || 0) * 100),
        freightPaise: Math.round((Number(pricingDraft.freightRupees) || 0) * 100),
        expectedDeliveryDate: pricingDraft.expectedDeliveryDate || null,
        notes: pricingDraft.notes,
        status: pricingDraft.nextStatus,
      },
    });
    setBusy(false);
    if (res.ok) {
      setPricingOrderId(null);
      setPricingDraft(null);
      setNotice({
        type: "success",
        text: `Draft pricing saved for ${order.order_number} (Total: ${formatINR(res.data.totalPaise)}).`,
      });
      void loadAll();
    } else {
      setNotice({ type: "error", text: res.message });
    }
  }

  async function handleSendAdminMessage(orderId: string) {
    const body = (messageDrafts[orderId] ?? "").trim();
    if (!body) return;
    setBusy(true);
    const res = await addAdminOrderMessageFn({ data: { orderId, body } });
    setBusy(false);
    if (res.ok) {
      setMessageDrafts((prev) => ({ ...prev, [orderId]: "" }));
      void loadAll();
    } else {
      setNotice({ type: "error", text: res.message });
    }
  }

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
      setNotice({ type: "success", text: `Order ${res.data.orderNumber} recorded.` });
      void loadAll();
    } else {
      setNotice({ type: "error", text: res.message });
    }
  }

  // Live preview of pricing calculation inside editor
  let pricingPreview: {
    baseSubtotalPaise: number;
    gstPaise: number;
    packagingPaise: number;
    freightPaise: number;
    otherChargesPaise: number;
    discountPaise: number;
    finalPayablePaise: number;
  } | null = null;
  if (pricingDraft && pricingDraft.items.length > 0) {
    try {
      const discountPaise = Math.max(0, Math.round((Number(pricingDraft.discountRupees) || 0) * 100));
      const freightPaise = Math.max(0, Math.round((Number(pricingDraft.freightRupees) || 0) * 100));
      const packagingPaise = Math.max(
        0,
        Math.round((Number(pricingDraft.packagingRupees) || 0) * 100),
      );
      const otherChargesPaise = Math.max(
        0,
        Math.round((Number(pricingDraft.otherChargesRupees) || 0) * 100),
      );
      const calc = calculateQuotationTotals(
        pricingDraft.items.map((it) => ({
          productId: "",
          productName: it.productName,
          packaging: it.packaging,
          quantity: Math.max(0.001, it.quantity),
          unit: it.unit,
          unitPricePaise: Math.max(0, Math.round((Number(it.unitPriceRupees) || 0) * 100)),
          gstRateBps: Math.max(0, Math.min(10000, Math.round((Number(it.gstPercent) || 0) * 100))),
        })),
        discountPaise,
        freightPaise,
      );
      pricingPreview = {
        baseSubtotalPaise: calc.subtotalPaise,
        gstPaise: calc.taxPaise,
        packagingPaise,
        freightPaise,
        otherChargesPaise,
        discountPaise,
        finalPayablePaise: calc.totalPaise + packagingPaise + otherChargesPaise,
      };
    } catch {
      pricingPreview = null;
    }
  }
  const pricingPreviewTotal = pricingPreview?.finalPayablePaise ?? null;

  return (
    <div className="space-y-5">
      {notice && (
        <AdminAlert
          type={notice.type}
          message={notice.text}
          onDismiss={() => setNotice(null)}
        />
      )}

      <div className="admin-card space-y-3 rounded-xl p-3.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { key: "all" as const, label: "All Orders", count: allRows.length },
                { key: "review" as const, label: "Needs Price / Review", count: reviewCount, highlight: true },
                { key: "progress" as const, label: "In Progress", count: progressCount },
                { key: "completed" as const, label: "Completed", count: completedCount },
                ...(cancelledCount > 0
                  ? [{ key: "cancelled" as const, label: "Cancelled", count: cancelledCount }]
                  : []),
              ]
            ).map((tab) => (
              <button
                key={tab.key}
                type="button"
                onClick={() => setFilterGroup(tab.key)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition cursor-pointer ${
                  filterGroup === tab.key
                    ? "bg-primary/15 text-primary ring-1 ring-primary/30"
                    : "text-muted-foreground hover:bg-white/[0.05] hover:text-foreground"
                }`}
              >
                <span>{tab.label}</span>
                {tab.count > 0 && (
                  <span
                    className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold tabular-nums ${
                      "highlight" in tab && tab.highlight
                        ? "bg-primary/20 text-primary"
                        : "bg-white/[0.07] text-muted-foreground"
                    }`}
                  >
                    {tab.count}
                  </span>
                )}
              </button>
            ))}
          </div>
          {canManage && (
            <button type="button" onClick={() => setCreating((v) => !v)} className={adminBtnPrimary}>
              <Plus className="h-3.5 w-3.5" /> {creating ? "Close Form" : "Add Order"}
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search order no., customer, phone, or product…"
              className={`${adminInput} pl-9`}
            />
          </div>
          <input
            type="date"
            aria-label="Filter orders by date"
            value={dateFilter}
            onChange={(e) => setDateFilter(e.target.value)}
            className={`${adminInput} w-auto`}
          />
          {(searchQuery || dateFilter) && (
            <button
              type="button"
              onClick={() => {
                setSearchQuery("");
                setDateFilter("");
              }}
              className={adminBtnSecondary}
            >
              Clear
            </button>
          )}
        </div>
      </div>

      {creating && canManage && (
        <form onSubmit={handleManualOrder} className="admin-card rounded-xl p-6 space-y-4">
          <h3 className="text-lg font-semibold tracking-tight">Record New Order</h3>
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
              <div
                key={idx}
                className="grid gap-2 sm:grid-cols-6 items-end rounded-lg border border-border p-3"
              >
                <label className="text-xs sm:col-span-2">
                  Product
                  <select
                    value={line.productName}
                    onChange={(e) =>
                      setLines(
                        lines.map((l, i) => (i === idx ? { ...l, productName: e.target.value } : l)),
                      )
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
                      setLines(
                        lines.map((l, i) =>
                          i === idx ? { ...l, quantity: Number(e.target.value) } : l,
                        ),
                      )
                    }
                    className={`${adminInput} mt-1`}
                  />
                </label>
                <label className="text-xs">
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
                          i === idx
                            ? { ...l, unitPricePaise: Math.round(Number(e.target.value) * 100) }
                            : l,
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
              <input
                name="discount"
                type="number"
                min="0"
                step="0.01"
                defaultValue="0"
                className={`${adminInput} mt-1`}
              />
            </label>
            <label className="text-xs font-medium">
              Freight (₹)
              <input
                name="freight"
                type="number"
                min="0"
                step="0.01"
                defaultValue="0"
                className={`${adminInput} mt-1`}
              />
            </label>
            <label className="text-xs font-medium">
              Notes
              <input name="notes" className={`${adminInput} mt-1`} />
            </label>
          </div>

          <button type="submit" disabled={busy} className={adminBtnPrimary}>
            Save Order
          </button>
        </form>
      )}

      {loading ? (
        <AdminLoading label="Loading orders…" />
      ) : rows.length === 0 ? (
        <AdminEmpty
          title="No orders match this filter"
          description="Incoming website bulk order requests, converted price offers, and manually recorded orders will appear here."
        />
      ) : (
        <div className="space-y-4">
          {pagedRows.map((o) => {
            const previousOrders = allOrdersForHistory.filter(
              (other) => other.customer_id === o.customer_id && other.id !== o.id,
            );
            const isPricingOpen = pricingOrderId === o.id && pricingDraft !== null;
            const isHistoryOpen = expandedHistoryOrderId === o.id;
            const nextStepHint = nextStepHintForOrder(o);

            return (
              <div
                key={o.id}
                id={`order-card-${o.id}`}
                className={`admin-card rounded-xl p-5 space-y-4 transition ${
                  highlightOrderId === o.id ? "!border-primary ring-2 ring-primary/25" : ""
                }`}
              >
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  {o.intake_decision ? (
                    <p><strong>{o.intake_decision}</strong> by {o.reviewed_by} · {new Date(o.reviewed_at!).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })} IST</p>
                  ) : canManage && (["Accepted", "Ignored"] as const).map((decision) => (
                    <button key={decision} type="button" disabled={busy}
                      className={decision === "Accepted" ? adminBtnPrimary : adminBtnSecondary}
                      onClick={async () => {
                        setBusy(true);
                        try {
                          const result = await reviewAdminOrderFn({ data: { id: o.id, decision } });
                          setNotice(result.ok ? { type: "success", text: decision + " order " + o.order_number } : { type: "error", text: result.message });
                          await loadAll();
                        } finally { setBusy(false); }
                      }}>
                      {decision === "Accepted" ? "Accept order" : "Ignore order"}
                    </button>
                  ))}
                </div>
                {nextStepHint && o.intake_decision !== "Ignored" && canManage && (
                  <p className="rounded-lg border border-primary/20 bg-primary/[0.06] px-3 py-2 text-xs text-foreground/90">
                    {nextStepHint}
                  </p>
                )}
                <details className="rounded-lg border border-border px-3 py-2 text-xs">
                  <summary className="cursor-pointer font-semibold">Order history</summary>
                  <ol className="mt-2 space-y-1">
                    {[
                      { at: o.created_at, label: "Order received" },
                      ...(o.reviewed_at ? [{ at: o.reviewed_at, label: o.intake_decision + " by " + o.reviewed_by }] : []),
                      ...o.revisions.map(rev => ({ at: rev.createdAt, label: "Quotation v" + rev.versionNumber + " · " + rev.status })),
                      ...o.history.map(entry => ({ at: entry.created_at, label: entry.action.replaceAll("_", " ") + (entry.status ? " · " + entry.status : "") })),
                    ].sort((a,b) => Date.parse(a.at) - Date.parse(b.at)).map((event,i) => (
                      <li key={i}>{formatDateIN(event.at)} · {event.label}</li>
                    ))}
                  </ol>
                </details>
                {/* Header: Order Number, Badges, Customer Info, Financial Total */}
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-sm font-bold text-primary">
                        {o.order_number}
                      </span>
                      <StatusBadge status={o.status} />
                      {o.pricing_confirmed ? (
                        <StatusBadge status={o.payment_status} />
                      ) : (
                        <span className="inline-flex items-center rounded-full border border-amber-500/30 bg-amber-500/10 px-2.5 py-0.5 text-[11px] font-medium text-amber-200">
                          Pricing Pending
                        </span>
                      )}
                      {(o.source === "Website Bulk Order" || o.source === "Guest Website Order") && (
                        <span className="inline-flex items-center rounded-full border border-primary/25 bg-primary/10 px-2.5 py-0.5 text-[11px] font-medium text-primary">
                          {o.is_guest_order ? "Guest Order" : "Registered Buyer Order"}
                        </span>
                      )}
                      {o.current_quotation_version > 0 && (
                        <span className="inline-flex items-center rounded-full border border-sky-500/30 bg-sky-500/10 px-2.5 py-0.5 text-[11px] font-medium text-sky-300">
                          Quotation v{o.current_quotation_version}
                          {o.approved_quotation_version === o.current_quotation_version
                            ? " (Accepted)"
                            : ""}
                        </span>
                      )}
                      {o.customer_confirmed_at && (
                        <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 text-[11px] font-medium text-emerald-300">
                          <CheckCircle2 className="h-3 w-3" /> Customer Confirmed{" "}
                          {formatDateIN(o.customer_confirmed_at)}
                        </span>
                      )}
                      {o.quotation_number && (
                        <span className="text-xs text-muted-foreground">
                          From {o.quotation_number}
                        </span>
                      )}
                    </div>

                    <h4 className="text-lg font-semibold tracking-tight text-foreground">
                      {o.customer_name}
                    </h4>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
                      {o.customer_contact && <span>Contact: {o.customer_contact}</span>}
                      {o.customer_phone && (
                        <a
                          href={`tel:${o.customer_phone}`}
                          className="inline-flex items-center gap-1 text-foreground/85 hover:text-primary"
                        >
                          <Phone className="h-3 w-3" /> {o.customer_phone}
                        </a>
                      )}
                      {o.customer_email && (
                        <a
                          href={`mailto:${o.customer_email}`}
                          className="inline-flex items-center gap-1 text-foreground/85 hover:text-primary"
                        >
                          <Mail className="h-3 w-3" /> {o.customer_email}
                        </a>
                      )}
                      {o.customer_gstin && <span>GSTIN: {o.customer_gstin}</span>}
                    </div>

                    <p className="text-xs text-muted-foreground">
                      Submitted {formatDateIN(o.created_at)} at {new Date(o.created_at.includes("T") ? o.created_at : o.created_at.replace(" ", "T") + "Z").toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata" })} IST
                      {o.delivery_address ? ` · Delivery: ${o.delivery_address}` : ""}
                      {o.billing_address && o.billing_address !== o.delivery_address
                        ? ` · Billing: ${o.billing_address}`
                        : ""}
                      {o.expected_delivery_date
                        ? ` · Expected by ${formatDateIN(o.expected_delivery_date)}`
                        : ""}
                    </p>
                    {o.notes && (
                      <p className="text-xs text-foreground/80">Notes: {o.notes}</p>
                    )}
                  </div>

                  <div className="text-right">
                    {o.pricing_confirmed ? (
                      <>
                        <p className="text-2xl font-semibold tracking-tight tabular-nums text-foreground">
                          {formatINR(o.total_paise)}
                        </p>
                        <p className="text-xs text-muted-foreground tabular-nums">
                          Paid: {formatINR(o.paid_paise)} · Balance:{" "}
                          {formatINR(Math.max(0, o.total_paise - o.paid_paise))}
                        </p>
                      </>
                    ) : (
                      <>
                        <p className="text-sm font-semibold text-amber-300">Awaiting Price</p>
                        <p className="text-xs text-muted-foreground">
                          Click “Set Pricing” below
                        </p>
                      </>
                    )}
                  </div>
                </div>

                {/* Product Lines with Packaging & Quantities */}
                <div className="divide-y divide-border rounded-lg border border-border bg-background/40">
                  {o.items.map((i) => (
                    <div
                      key={i.id}
                      className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-xs"
                    >
                      <div>
                        <p className="font-semibold text-foreground">{i.product_name}</p>
                        {i.packaging && (
                          <p className="text-muted-foreground">Packaging: {i.packaging}</p>
                        )}
                      </div>
                      <div className="text-right tabular-nums">
                        <p className="font-medium text-foreground">
                          {i.quantity} {i.unit}
                        </p>
                        <p className="text-muted-foreground">
                          {i.unit_price_paise > 0
                            ? `${formatINR(i.unit_price_paise)}/${i.unit} (+${i.gst_rate_bps / 100}% GST) = ${formatINR(i.line_total_paise)}`
                            : "Price pending"}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>

                {/* Inline Versioned Quotation & Pricing Editor */}
                {isPricingOpen && canManage && (
                  <form
                    onSubmit={(e) => void handleSendQuotation(e, o)}
                    className="rounded-xl border border-primary/30 bg-background/70 p-4 space-y-4"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h5 className="text-sm font-semibold text-foreground">
                          {o.current_quotation_version > 0
                            ? `Prepare Revised Quotation (v${o.current_quotation_version + 1}) — ${o.order_number}`
                            : `Create & Send Formal Quotation (v1) — ${o.order_number}`}
                        </h5>
                        {o.current_quotation_version > 0 && (
                          <p className="text-[11px] text-amber-300">
                            Sending v{o.current_quotation_version + 1} will archive v
                            {o.current_quotation_version} as Superseded and require fresh customer
                            approval before confirmation.
                          </p>
                        )}
                      </div>
                      {pricingPreviewTotal !== null && (
                        <span className="text-xs font-semibold text-primary tabular-nums">
                          Final Quotation Total: {formatINR(pricingPreviewTotal)}
                        </span>
                      )}
                    </div>

                    <div className="space-y-2.5">
                      {pricingDraft.items.map((it, idx) => (
                        <div
                          key={it.id}
                          className="grid gap-2.5 rounded-lg border border-border bg-card/60 p-3 sm:grid-cols-6"
                        >
                          <div className="sm:col-span-2">
                            <p className="text-xs font-semibold text-foreground">
                              {it.productName}
                            </p>
                            <input
                              value={it.packaging}
                              onChange={(e) =>
                                setPricingDraft({
                                  ...pricingDraft,
                                  items: pricingDraft.items.map((line, i) =>
                                    i === idx ? { ...line, packaging: e.target.value } : line,
                                  ),
                                })
                              }
                              placeholder="Packaging details"
                              className={`${adminInput} mt-1 py-1 text-xs`}
                            />
                          </div>
                          <label className="text-[11px] text-muted-foreground">
                            Qty ({it.unit})
                            <input
                              type="number"
                              min="0.001"
                              step="any"
                              value={it.quantity}
                              onChange={(e) =>
                                setPricingDraft({
                                  ...pricingDraft,
                                  items: pricingDraft.items.map((line, i) =>
                                    i === idx
                                      ? { ...line, quantity: Number(e.target.value) || 0 }
                                      : line,
                                  ),
                                })
                              }
                              className={`${adminInput} mt-1 py-1 text-xs`}
                            />
                          </label>
                          <label className="text-[11px] text-muted-foreground sm:col-span-2">
                            Rate per {it.unit} (₹) *
                            <input
                              type="number"
                              min="0"
                              step="0.01"
                              required
                              placeholder="e.g. 240"
                              value={it.unitPriceRupees}
                              onChange={(e) =>
                                setPricingDraft({
                                  ...pricingDraft,
                                  items: pricingDraft.items.map((line, i) =>
                                    i === idx ? { ...line, unitPriceRupees: e.target.value } : line,
                                  ),
                                })
                              }
                              className={`${adminInput} mt-1 py-1 text-xs`}
                            />
                          </label>
                          <label className="text-[11px] text-muted-foreground">
                            GST %
                            <input
                              type="number"
                              min="0"
                              max="100"
                              step="0.1"
                              value={it.gstPercent}
                              onChange={(e) =>
                                setPricingDraft({
                                  ...pricingDraft,
                                  items: pricingDraft.items.map((line, i) =>
                                    i === idx ? { ...line, gstPercent: e.target.value } : line,
                                  ),
                                })
                              }
                              className={`${adminInput} mt-1 py-1 text-xs`}
                            />
                          </label>
                        </div>
                      ))}
                    </div>

                    <div className="grid gap-3 sm:grid-cols-4">
                      <label className="text-xs text-muted-foreground">
                        Packaging Charges (₹)
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          value={pricingDraft.packagingRupees}
                          onChange={(e) =>
                            setPricingDraft({ ...pricingDraft, packagingRupees: e.target.value })
                          }
                          className={`${adminInput} mt-1 py-1.5 text-xs`}
                        />
                      </label>
                      <label className="text-xs text-muted-foreground">
                        Transportation / Freight (₹)
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          value={pricingDraft.freightRupees}
                          onChange={(e) =>
                            setPricingDraft({ ...pricingDraft, freightRupees: e.target.value })
                          }
                          className={`${adminInput} mt-1 py-1.5 text-xs`}
                        />
                      </label>
                      <label className="text-xs text-muted-foreground">
                        Other Charges (₹)
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          value={pricingDraft.otherChargesRupees}
                          onChange={(e) =>
                            setPricingDraft({ ...pricingDraft, otherChargesRupees: e.target.value })
                          }
                          className={`${adminInput} mt-1 py-1.5 text-xs`}
                        />
                      </label>
                      <label className="text-xs text-muted-foreground">
                        Discount (₹)
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          value={pricingDraft.discountRupees}
                          onChange={(e) =>
                            setPricingDraft({ ...pricingDraft, discountRupees: e.target.value })
                          }
                          className={`${adminInput} mt-1 py-1.5 text-xs`}
                        />
                      </label>
                    </div>

                    <div className="grid gap-3 sm:grid-cols-3">
                      <label className="text-xs text-muted-foreground">
                        Payment Terms
                        <input
                          value={pricingDraft.paymentTerms}
                          onChange={(e) =>
                            setPricingDraft({ ...pricingDraft, paymentTerms: e.target.value })
                          }
                          placeholder="e.g. 50% advance, balance before dispatch"
                          className={`${adminInput} mt-1 py-1.5 text-xs`}
                        />
                      </label>
                      <label className="text-xs text-muted-foreground">
                        Quote Valid Until
                        <input
                          type="date"
                          value={pricingDraft.validityDate}
                          onChange={(e) =>
                            setPricingDraft({ ...pricingDraft, validityDate: e.target.value })
                          }
                          className={`${adminInput} mt-1 py-1.5 text-xs`}
                        />
                      </label>
                      <label className="text-xs text-muted-foreground">
                        Expected Delivery
                        <input
                          type="date"
                          value={pricingDraft.expectedDeliveryDate}
                          onChange={(e) =>
                            setPricingDraft({
                              ...pricingDraft,
                              expectedDeliveryDate: e.target.value,
                            })
                          }
                          className={`${adminInput} mt-1 py-1.5 text-xs`}
                        />
                      </label>
                    </div>

                    <label className="block text-xs text-muted-foreground">
                      Message / Notes for Customer
                      <input
                        value={pricingDraft.notes}
                        onChange={(e) =>
                          setPricingDraft({ ...pricingDraft, notes: e.target.value })
                        }
                        placeholder="Add quotation notes, packaging confirmation, or delivery remark"
                        className={`${adminInput} mt-1 py-1.5 text-xs`}
                      />
                    </label>

                    {pricingPreview && (
                      <div className="rounded-lg border border-primary/25 bg-primary/[0.05] px-3.5 py-2.5 text-xs space-y-1">
                        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-muted-foreground">
                          <span>Base: <strong className="text-foreground tabular-nums">{formatINR(pricingPreview.baseSubtotalPaise)}</strong></span>
                          <span>GST: <strong className="text-foreground tabular-nums">{formatINR(pricingPreview.gstPaise)}</strong></span>
                          <span>Packaging: <strong className="text-foreground tabular-nums">{formatINR(pricingPreview.packagingPaise)}</strong></span>
                          <span>Transportation: <strong className="text-foreground tabular-nums">{formatINR(pricingPreview.freightPaise)}</strong></span>
                          {pricingPreview.otherChargesPaise > 0 && (
                            <span>Other: <strong className="text-foreground tabular-nums">{formatINR(pricingPreview.otherChargesPaise)}</strong></span>
                          )}
                          {pricingPreview.discountPaise > 0 && (
                            <span>Discount: <strong className="text-emerald-400 tabular-nums">− {formatINR(pricingPreview.discountPaise)}</strong></span>
                          )}
                        </div>
                        <div className="flex items-center justify-between border-t border-border/70 pt-1.5 font-semibold">
                          <span className="text-foreground">Recalculated Final Payable Amount</span>
                          <span className="text-sm text-primary tabular-nums">
                            {formatINR(pricingPreview.finalPayablePaise)}
                          </span>
                        </div>
                      </div>
                    )}

                    <div className="flex flex-wrap gap-2">
                      <button type="submit" disabled={busy} className={adminBtnPrimary}>
                        <Send className="h-3.5 w-3.5" />
                        {o.current_quotation_version > 0
                          ? `Send Revised Quotation (v${o.current_quotation_version + 1})`
                          : "Send Quotation (v1) to Customer"}
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleSaveDraftPricing(o)}
                        className={adminBtnSecondary}
                      >
                        Save Pricing Without New Version
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setPricingOrderId(null);
                          setPricingDraft(null);
                        }}
                        className={adminBtnSecondary}
                      >
                        Cancel
                      </button>
                    </div>
                  </form>
                )}

                {/* Quotation Revision History */}
                {o.revisions && o.revisions.length > 0 && (
                  <div className="rounded-lg border border-border bg-background/50 p-3.5 space-y-2 text-xs">
                    <p className="flex items-center gap-1.5 font-semibold text-foreground">
                      <FileText className="h-3.5 w-3.5 text-primary" />
                      Quotation History ({o.revisions.length}{" "}
                      {o.revisions.length === 1 ? "version" : "versions"})
                    </p>
                    <div className="divide-y divide-border">
                      {o.revisions.map((rev) => (
                        <div
                          key={rev.id}
                          className="flex flex-wrap items-center justify-between gap-2 py-2"
                        >
                          <div>
                            <span className="font-mono font-semibold text-primary">
                              v{rev.versionNumber}
                            </span>
                            <span className="text-muted-foreground">
                              {" "}
                              · {formatDateIN(rev.createdAt)} · Goods {formatINR(rev.subtotalPaise)}
                              {rev.packagingPaise > 0
                                ? ` + Pack ${formatINR(rev.packagingPaise)}`
                                : ""}
                              {rev.freightPaise > 0
                                ? ` + Freight ${formatINR(rev.freightPaise)}`
                                : ""}
                              {rev.taxPaise > 0 ? ` + GST ${formatINR(rev.taxPaise)}` : ""}
                            </span>
                            {rev.customerResponseNote && (
                              <span className="block text-amber-300 mt-0.5">
                                Customer note: “{rev.customerResponseNote}”
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-2">
                            <span className="font-semibold tabular-nums text-foreground">
                              {formatINR(rev.totalPaise)}
                            </span>
                            <StatusBadge status={rev.status} />
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Collapsible Messages & Notification Log */}
                {expandedCommsOrderId === o.id && (
                  <div className="grid gap-3 rounded-xl border border-border bg-background/60 p-4 lg:grid-cols-2 text-xs">
                    <div className="space-y-2">
                      <p className="flex items-center gap-1.5 font-semibold text-foreground">
                        <MessageSquare className="h-3.5 w-3.5 text-primary" />
                        Customer Messages ({o.messages?.length ?? 0})
                      </p>
                      {(o.messages ?? []).length === 0 ? (
                        <p className="text-muted-foreground">No messages exchanged yet.</p>
                      ) : (
                        <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
                          {(o.messages ?? []).map((m) => (
                            <div
                              key={m.id}
                              className="rounded-lg border border-border bg-card px-2.5 py-2"
                            >
                              <div className="flex justify-between text-[10px] text-muted-foreground">
                                <strong className="text-foreground">
                                  {m.senderName} ({m.senderRole === "admin" ? "Staff" : "Customer"})
                                </strong>
                                <span>{formatDateIN(m.createdAt)}</span>
                              </div>
                              <p className="mt-1 text-foreground/90">{m.body}</p>
                            </div>
                          ))}
                        </div>
                      )}
                      {canManage && (
                        <div className="flex gap-1.5 pt-1">
                          <input
                            type="text"
                            value={messageDrafts[o.id] ?? ""}
                            onChange={(e) =>
                              setMessageDrafts((prev) => ({ ...prev, [o.id]: e.target.value }))
                            }
                            placeholder="Send note to customer…"
                            className={`${adminInput} py-1.5 text-xs flex-1`}
                          />
                          <button
                            type="button"
                            disabled={busy || !(messageDrafts[o.id] ?? "").trim()}
                            onClick={() => void handleSendAdminMessage(o.id)}
                            className={adminBtnPrimary}
                          >
                            <Send className="h-3 w-3" /> Send
                          </button>
                        </div>
                      )}
                    </div>

                    <div className="space-y-2">
                      <p className="flex items-center gap-1.5 font-semibold text-foreground">
                        <Bell className="h-3.5 w-3.5 text-primary" />
                        Notification Log ({o.notifications?.length ?? 0})
                      </p>
                      {(o.notifications ?? []).length === 0 ? (
                        <p className="text-muted-foreground">No notifications logged yet.</p>
                      ) : (
                        <div className="space-y-1.5 max-h-56 overflow-y-auto pr-1">
                          {(o.notifications ?? []).slice(0, 15).map((n) => (
                            <div
                              key={n.id}
                              className="rounded-lg border border-border bg-card px-2.5 py-2 space-y-0.5"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-medium text-foreground uppercase text-[10px]">
                                  {n.eventType.replace(/_/g, " ")} · {n.channel}
                                </span>
                                <span
                                  className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                                    n.status === "sent"
                                      ? "bg-emerald-500/15 text-emerald-300"
                                      : n.status === "failed"
                                        ? "bg-rose-500/15 text-rose-300"
                                        : "bg-amber-500/15 text-amber-300"
                                  }`}
                                >
                                  {n.status === "sent"
                                    ? "Sent"
                                    : n.status === "failed"
                                      ? "Failed"
                                      : "Not Configured"}
                                </span>
                              </div>
                              <p className="text-[11px] text-muted-foreground">
                                To: {n.recipient || "—"} · {formatDateIN(n.createdAt)}
                              </p>
                              {n.errorMessage && (
                                <p className="text-[10px] text-amber-300/90">{n.errorMessage}</p>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* Dispatch Info */}
                {o.dispatches.length > 0 && (
                  <div className="rounded-lg border border-border bg-secondary/40 px-3.5 py-2.5 text-xs space-y-1">
                    {o.dispatches.map((d) => (
                      <p key={d.id}>
                        Delivery <strong>{d.dispatch_number}</strong> ·{" "}
                        {d.transporter_name || "Transporter TBD"}{" "}
                        {d.lr_number ? `· LR #${d.lr_number}` : ""} · <strong>{d.status}</strong>
                      </p>
                    ))}
                  </div>
                )}

                {/* Previous Orders from Same Customer */}
                {isHistoryOpen && previousOrders.length > 0 && (
                  <div className="rounded-lg border border-border bg-background/50 p-3.5 space-y-2 text-xs">
                    <p className="font-semibold text-foreground">
                      Previous Orders from {o.customer_name} ({previousOrders.length})
                    </p>
                    <ul className="divide-y divide-border">
                      {previousOrders.map((prev) => (
                        <li
                          key={prev.id}
                          className="flex flex-wrap items-center justify-between gap-2 py-2"
                        >
                          <div>
                            <span className="font-mono font-semibold text-primary">
                              {prev.order_number}
                            </span>{" "}
                            <span className="text-muted-foreground">
                              · {formatDateIN(prev.created_at)} · {prev.items.length}{" "}
                              {prev.items.length === 1 ? "item" : "items"}
                            </span>
                          </div>
                          <div className="flex items-center gap-2">
                            <span className="font-medium tabular-nums">
                              {prev.pricing_confirmed ? formatINR(prev.total_paise) : "Unpriced"}
                            </span>
                            <StatusBadge status={prev.status} />
                          </div>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {/* Owner Action Controls */}
                {canManage && (
                  <div className="flex flex-wrap items-end gap-2.5 border-t border-border pt-3">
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
                            setNotice({
                              type: "success",
                              text: `Order ${o.order_number} updated to ${e.target.value}.`,
                            });
                            void loadAll();
                          } else {
                            setNotice({ type: "error", text: res.message });
                          }
                        }}
                        className={`${adminInput} mt-1 w-auto py-1.5 text-xs`}
                      >
                        {ORDER_STATUSES.map((st) => (
                          <option key={st} value={st}>
                            {formatStatusLabel(st)}
                          </option>
                        ))}
                      </select>
                    </label>

                    <button
                      type="button"
                      onClick={() => openPricingEditor(o)}
                      className={
                        !o.pricing_confirmed || o.current_quotation_version === 0
                          ? adminBtnPrimary
                          : adminBtnSecondary
                      }
                    >
                      <IndianRupee className="h-3.5 w-3.5" />
                      {isPricingOpen
                        ? "Close Quotation Form"
                        : o.current_quotation_version > 0
                          ? `Revise Quotation (v${o.current_quotation_version + 1})`
                          : "Send Quotation"}
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        setExpandedCommsOrderId(expandedCommsOrderId === o.id ? null : o.id)
                      }
                      className={adminBtnSecondary}
                    >
                      <MessageSquare className="h-3.5 w-3.5" />
                      Messages &amp; Alerts ({(o.messages?.length ?? 0) + (o.notifications?.length ?? 0)})
                    </button>

                    {!o.customer_confirmed_at &&
                      (o.status === "Awaiting Customer Confirmation" ||
                        o.status === "Price Confirmation Pending") && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={async () => {
                            setBusy(true);
                            const res = await updateAdminOrderFn({
                              data: { id: o.id, customerConfirmed: true, status: "Confirmed" },
                            });
                            setBusy(false);
                            if (res.ok) {
                              setNotice({
                                type: "success",
                                text: `Recorded customer confirmation for ${o.order_number}.`,
                              });
                              void loadAll();
                            } else {
                              setNotice({ type: "error", text: res.message });
                            }
                          }}
                          className={adminBtnSecondary}
                        >
                          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" /> Mark Confirmed
                        </button>
                      )}

                    {o.pricing_confirmed && o.status !== "Cancelled" && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={async () => {
                          setBusy(true);
                          const res = await downloadProformaInvoicePdfFn({
                            data: { orderId: o.id },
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
                        <FileDown className="h-3.5 w-3.5" /> Proforma PDF
                      </button>
                    )}

                    {(o.status === "Confirmed" ||
                      o.status === "Processing" ||
                      o.status === "Ready for Dispatch" ||
                      o.status === "Dispatched" ||
                      o.status === "Delivered") && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={async () => {
                          setBusy(true);
                          const res = await downloadOrderConfirmationPdfFn({
                            data: { orderId: o.id },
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
                        <FileDown className="h-3.5 w-3.5" /> Confirmation PDF
                      </button>
                    )}

                    {o.pricing_confirmed &&
                      o.status !== "Cancelled" &&
                      o.total_paise - o.paid_paise > 0 &&
                      onRecordPayment && (
                        <button
                          type="button"
                          onClick={() => onRecordPayment(o.id)}
                          className={adminBtnSecondary}
                        >
                          <IndianRupee className="h-3.5 w-3.5 text-emerald-400" /> Record Payment
                        </button>
                      )}

                    <button
                      type="button"
                      onClick={() => onOpenDispatch(o.id)}
                      className={adminBtnSecondary}
                    >
                      <Truck className="h-3.5 w-3.5" /> Dispatch Order
                    </button>

                    {previousOrders.length > 0 && (
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedHistoryOrderId(isHistoryOpen ? null : o.id)
                        }
                        className={adminBtnSecondary}
                      >
                        <History className="h-3.5 w-3.5" />
                        Previous Orders ({previousOrders.length})
                        {isHistoryOpen ? (
                          <ChevronUp className="h-3.5 w-3.5" />
                        ) : (
                          <ChevronDown className="h-3.5 w-3.5" />
                        )}
                      </button>
                    )}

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
            );
          })}

          {totalPages > 1 && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card/60 px-4 py-3 text-xs">
              <span className="text-muted-foreground">
                Showing {(safePage - 1) * ORDERS_PAGE_SIZE + 1}–
                {Math.min(safePage * ORDERS_PAGE_SIZE, rows.length)} of {rows.length} orders
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={safePage <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className={adminBtnSecondary}
                >
                  Previous
                </button>
                <span className="px-2 font-medium tabular-nums">
                  Page {safePage} / {totalPages}
                </span>
                <button
                  type="button"
                  disabled={safePage >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  className={adminBtnSecondary}
                >
                  Next
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
