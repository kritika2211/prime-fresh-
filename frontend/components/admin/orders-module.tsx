import { useEffect, useState, type FormEvent } from "react";
import {
  ArrowLeft,
  Bell,
  Calendar,
  CheckCircle2,
  ChevronRight,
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
  X,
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
  getValidNextOrderStatuses,
  humanizeActionLabel,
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

type OrderFilterGroup = "review" | "progress" | "all" | "history";
type HistorySubFilter = "all" | "delivered" | "cancelled";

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
    return `Buyer requested changes on Quote v${latestRev.versionNumber}${latestRev.customerResponseNote ? `: "${latestRev.customerResponseNote}"` : ""}.`;
  }
  if (!o.pricing_confirmed || o.current_quotation_version === 0) {
    return "Enter rates and charges to send a price quote to the buyer.";
  }
  if (o.status === "Awaiting Customer Confirmation") {
    return `Quote v${o.current_quotation_version} sent — waiting for buyer to confirm.`;
  }
  if (o.status === "Confirmed" || o.status === "Processing") {
    return "Order confirmed. Mark ready or dispatch when truck is loaded.";
  }
  if (o.status === "Ready for Dispatch") {
    return "Order is ready. Dispatch and add truck / LR details.";
  }
  if (o.status === "Dispatched") {
    return "Order is on the way. Mark delivered once received by the buyer.";
  }
  return null;
}

const PROGRESS_STEPS: { key: string; label: string }[] = [
  { key: "received", label: "Received" },
  { key: "confirmed", label: "Confirmed" },
  { key: "processing", label: "Processing" },
  { key: "dispatched", label: "Dispatched" },
  { key: "delivered", label: "Delivered" },
];

function orderStepIndex(status: OrderStatus): number {
  if (
    status === "Request Received" ||
    status === "Under Review" ||
    status === "Price Confirmation Pending" ||
    status === "Awaiting Customer Confirmation" ||
    status === "Pending"
  ) {
    return 0;
  }
  if (status === "Confirmed") return 1;
  if (status === "Processing" || status === "Ready for Dispatch") return 2;
  if (status === "Dispatched") return 3;
  if (status === "Delivered") return 4;
  return -1;
}

function OrderProgressStepper({ status }: { status: OrderStatus }) {
  if (status === "Cancelled") {
    return (
      <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs font-medium text-rose-200">
        Order Cancelled
      </div>
    );
  }
  const currentIdx = orderStepIndex(status);
  return (
    <div aria-label="Order progress" className="grid grid-cols-5 gap-0.5 min-[360px]:gap-1 pt-1">
      {PROGRESS_STEPS.map((step, idx) => {
        const completed = idx < currentIdx;
        const active = idx === currentIdx;
        return (
          <div key={step.key} className="min-w-0">
            <div
              className={`h-1.5 rounded-full transition ${
                completed
                  ? "bg-emerald-400"
                  : active
                    ? "bg-primary"
                    : "bg-white/[0.1]"
              }`}
            />
            <p
              className={`mt-1.5 truncate text-center text-[10px] min-[360px]:text-[11px] tracking-tight min-[360px]:tracking-normal leading-tight ${
                active
                  ? "font-semibold text-primary"
                  : completed
                    ? "font-medium text-emerald-300"
                    : "text-muted-foreground"
              }`}
            >
              {step.label}
            </p>
          </div>
        );
      })}
    </div>
  );
}

export function OrdersModule({
  principal,
  highlightOrderId,
  initialOpenForm,
  initialFilter = "all",
  historyOnly = false,
  onOpenDispatch,
  onRecordPayment,
}: {
  principal: StaffPrincipal;
  highlightOrderId?: string | undefined;
  initialOpenForm?: boolean | undefined;
  initialFilter?: OrderFilterGroup | undefined;
  historyOnly?: boolean | undefined;
  onOpenDispatch: (orderId?: string) => void;
  onRecordPayment?: (orderId: string) => void;
}) {
  const [allRows, setAllRows] = useState<OrderRow[]>([]);
  const [customers, setCustomers] = useState<{ id: string; business_name: string }[]>([]);
  const [products, setProducts] = useState<{ id: string; name: string }[]>([]);
  const [loading, setLoading] = useState(true);
  const [filterGroup, setFilterGroup] = useState<OrderFilterGroup>(initialFilter);
  const [historySubFilter, setHistorySubFilter] = useState<HistorySubFilter>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [dateFilter, setDateFilter] = useState("");
  const [showDateFilter, setShowDateFilter] = useState(false);
  const [page, setPage] = useState(1);
  const ORDERS_PAGE_SIZE = 25;
  const [creating, setCreating] = useState(Boolean(initialOpenForm));
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(highlightOrderId ?? null);
  const [busy, setBusy] = useState(false);
  const [reviewingState, setReviewingState] = useState<{
    orderId: string;
    decision: "Accepted" | "Ignored";
  } | null>(null);
  const [notice, setNotice] = useState<{ type: "success" | "error"; text: string } | null>(null);

  const [pricingOrderId, setPricingOrderId] = useState<string | null>(null);
  const [pricingDraft, setPricingDraft] = useState<PricingDraft | null>(null);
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
        pRes.data.products
          .filter((p) => p.is_active && !p.archived_at)
          .map((p) => ({ id: p.id, name: p.name })),
      );
    }
    setLoading(false);
  }

  useEffect(() => {
    void loadAll();
  }, []);

  useEffect(() => {
    setFilterGroup(initialFilter);
  }, [initialFilter]);

  useEffect(() => {
    if (initialOpenForm) {
      setCreating(true);
      setSelectedOrderId(null);
    }
  }, [initialOpenForm]);

  useEffect(() => {
    if (highlightOrderId) {
      setSelectedOrderId(highlightOrderId);
      setCreating(false);
    }
  }, [highlightOrderId]);

  const reviewCount = allRows.filter(
    (o) => o.intake_decision !== "Ignored" && REVIEW_STATUSES.has(o.status),
  ).length;
  const progressCount = allRows.filter((o) => PROGRESS_STATUSES.has(o.status)).length;
  const historyRows = allRows.filter(
    (o) => o.status === "Delivered" || o.status === "Cancelled",
  );
  const deliveredCount = historyRows.filter((o) => o.status === "Delivered").length;
  const cancelledCount = historyRows.filter((o) => o.status === "Cancelled").length;

  const rows = allRows.filter((o) => {
    const matchesGroup =
      filterGroup === "all"
        ? true
        : filterGroup === "review"
          ? o.intake_decision !== "Ignored" && REVIEW_STATUSES.has(o.status)
          : filterGroup === "progress"
            ? PROGRESS_STATUSES.has(o.status)
            : historySubFilter === "delivered"
              ? o.status === "Delivered"
              : historySubFilter === "cancelled"
                ? o.status === "Cancelled"
                : o.status === "Delivered" || o.status === "Cancelled";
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
  }, [filterGroup, historySubFilter, searchQuery, dateFilter]);

  function validatePricingDraft(draft: PricingDraft): string | null {
    for (const it of draft.items) {
      const rate = Number(it.unitPriceRupees);
      const gst = Number(it.gstPercent);
      if (!Number.isFinite(it.quantity) || it.quantity <= 0) {
        return `Quantity for ${it.productName} must be greater than zero.`;
      }
      if (it.unitPriceRupees.trim() !== "" && (!Number.isFinite(rate) || rate < 0)) {
        return `Rate for ${it.productName} cannot be negative.`;
      }
      if (it.gstPercent.trim() !== "" && (!Number.isFinite(gst) || gst < 0 || gst > 100)) {
        return `GST % for ${it.productName} must be between 0% and 100%.`;
      }
    }
    const chargeFields: [string, string][] = [
      ["Packaging charges", draft.packagingRupees],
      ["Other charges", draft.otherChargesRupees],
      ["Discount", draft.discountRupees],
      ["Transport", draft.freightRupees],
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

  function openPricingEditor(o: OrderRow, forceOpen = false) {
    if (!forceOpen && pricingOrderId === o.id) {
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
      setPricingOrderId(null);
      setPricingDraft(null);
      setNotice({
        type: "success",
        text: `Quote v${res.data.revision.versionNumber} sent for ${order.order_number} (${formatINR(res.data.revision.totalPaise)}).`,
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
        text: `Saved rates for ${order.order_number} (${formatINR(res.data.totalPaise)}).`,
      });
      void loadAll();
    } else {
      setNotice({ type: "error", text: res.message });
    }
  }

  async function handleStatusUpdate(order: OrderRow, nextStatus: OrderStatus, customerConfirmed?: boolean) {
    setBusy(true);
    const res = await updateAdminOrderFn({
      data: {
        id: order.id,
        status: nextStatus,
        ...(customerConfirmed !== undefined ? { customerConfirmed } : {}),
      },
    });
    setBusy(false);
    if (res.ok) {
      setNotice({
        type: "success",
        text: `${order.order_number} updated to ${formatStatusLabel(nextStatus)}.`,
      });
      void loadAll();
    } else {
      setNotice({ type: "error", text: res.message });
    }
  }

  async function handleReviewOrder(order: OrderRow, decision: "Accepted" | "Ignored") {
    if (reviewingState || busy) return;
    setBusy(true);
    setReviewingState({ orderId: order.id, decision });
    setNotice(null);
    try {
      const result = await reviewAdminOrderFn({
        data: { id: order.id, decision },
      });
      if (result.ok) {
        setNotice({
          type: "success",
          text: `${decision === "Accepted" ? "Accepted" : "Ignored"} ${order.order_number}.`,
        });
        await loadAll();
      } else {
        setNotice({
          type: "error",
          text: result.message || `Could not ${decision === "Accepted" ? "accept" : "ignore"} ${order.order_number}.`,
        });
      }
    } catch (err) {
      setNotice({
        type: "error",
        text:
          err instanceof Error && err.message
            ? err.message
            : `Could not ${decision === "Accepted" ? "accept" : "ignore"} ${order.order_number}. Please try again.`,
      });
    } finally {
      setReviewingState(null);
      setBusy(false);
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
      setNotice({ type: "success", text: `Order ${res.data.orderNumber} created.` });
      void loadAll();
    } else {
      setNotice({ type: "error", text: res.message });
    }
  }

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

  const selectedOrder = selectedOrderId
    ? allRows.find((o) => o.id === selectedOrderId) ?? null
    : null;

  // FOCUSED ORDER DETAIL SCREEN
  if (!loading && selectedOrder) {
    const o = selectedOrder;
    const isPricingOpen = pricingOrderId === o.id && pricingDraft !== null;
    const nextStepHint = nextStepHintForOrder(o);
    const previousOrders = allRows.filter(
      (other) => other.customer_id === o.customer_id && other.id !== o.id,
    );
    const balancePaise = Math.max(0, o.total_paise - o.paid_paise);
    const cleanPhone = (o.customer_phone || "").replace(/[^\d]/g, "");
    const waNumber = cleanPhone.length === 10 ? `91${cleanPhone}` : cleanPhone;
    const hasCustomerApproval = Boolean(
      o.customer_confirmed_at || o.revisions?.some((r) => r.status === "Accepted"),
    );
    const validNextStatuses = getValidNextOrderStatuses(o.status, hasCustomerApproval);
    const hasOptionalQuoteCharges = Boolean(
      pricingDraft &&
        (Number(pricingDraft.freightRupees) > 0 ||
          Number(pricingDraft.packagingRupees) > 0 ||
          Number(pricingDraft.otherChargesRupees) > 0 ||
          Number(pricingDraft.discountRupees) > 0 ||
          pricingDraft.paymentTerms ||
          pricingDraft.validityDate ||
          pricingDraft.expectedDeliveryDate ||
          pricingDraft.notes),
    );

    const timelineEvents = [
      { at: o.created_at, label: "Order received" },
      ...(o.reviewed_at
        ? [{ at: o.reviewed_at, label: `${o.intake_decision} by ${o.reviewed_by}` }]
        : []),
      ...o.revisions.map((rev) => ({
        at: rev.createdAt,
        label: `Quote v${rev.versionNumber} · ${formatStatusLabel(rev.status)} (${formatINR(rev.totalPaise)})`,
      })),
      ...o.history.map((entry) => ({
        at: entry.created_at,
        label:
          humanizeActionLabel(entry.action) +
          (entry.status ? ` · ${formatStatusLabel(entry.status)}` : ""),
      })),
    ].sort((a, b) => Date.parse(a.at) - Date.parse(b.at));

    return (
      <div className="space-y-3">
        {notice && (
          <AdminAlert
            type={notice.type}
            message={notice.text}
            onDismiss={() => setNotice(null)}
          />
        )}

        {/* Top Detail Header */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => {
              setSelectedOrderId(null);
              setPricingOrderId(null);
              setPricingDraft(null);
            }}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/[0.1] bg-white/[0.045] px-2.5 text-xs font-medium text-foreground transition hover:border-white/[0.18] cursor-pointer"
          >
            <ArrowLeft className="h-3.5 w-3.5" />{" "}
            {initialFilter === "history" ? "Order History" : "All Orders"}
          </button>
          <div className="flex items-center gap-1.5">
            <span className="font-mono text-xs font-bold text-primary">{o.order_number}</span>
            <StatusBadge status={o.status} />
          </div>
        </div>

        {/* Card 1: Order Summary, Stepper & Primary Action */}
        <div className="admin-card rounded-xl p-3 sm:p-4 space-y-3">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <h2 className="text-base font-semibold leading-snug text-foreground truncate">
                {o.customer_name}
              </h2>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {formatDateIN(o.created_at)}
                {o.quotation_number ? ` · ${o.quotation_number}` : ""}
              </p>
            </div>
            {o.pricing_confirmed ? (
              <StatusBadge status={o.payment_status} />
            ) : (
              <span className="shrink-0 rounded-full border border-amber-400/30 bg-amber-500/12 px-2 py-0.5 text-[11px] font-semibold text-amber-200">
                Needs Quote
              </span>
            )}
          </div>

          <OrderProgressStepper status={o.status} />

          {/* Compact Payment Summary */}
          {o.pricing_confirmed && (
            <div className="border-t border-border/70 pt-2.5 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <p className="text-[11px] font-medium text-muted-foreground">Balance Due</p>
                  <p
                    className={`text-lg font-semibold tabular-nums leading-tight ${
                      balancePaise === 0 ? "text-emerald-300" : "text-primary"
                    }`}
                  >
                    {balancePaise === 0 ? "Paid in Full" : formatINR(balancePaise)}
                  </p>
                </div>
                {canManage && o.status !== "Cancelled" && balancePaise > 0 && onRecordPayment && (
                  <button
                    type="button"
                    onClick={() => onRecordPayment(o.id)}
                    className="inline-flex h-8 items-center gap-1 rounded-lg border border-white/[0.1] bg-white/[0.045] px-2.5 text-xs font-medium text-foreground transition hover:border-white/[0.18] cursor-pointer"
                  >
                    <IndianRupee className="h-3.5 w-3.5 text-primary" /> Record Payment
                  </button>
                )}
              </div>
              <div className="flex items-center justify-between border-t border-border/50 pt-2 text-xs tabular-nums">
                <span className="text-muted-foreground">
                  Total: <strong className="text-foreground">{formatINR(o.total_paise)}</strong>
                </span>
                <span className="text-muted-foreground">
                  Paid: <strong className="text-emerald-300">{formatINR(o.paid_paise)}</strong>
                </span>
              </div>
            </div>
          )}

          {/* Contextual Primary Step */}
          {canManage && !o.intake_decision && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-primary/25 bg-primary/[0.06] p-2.5">
              <p className="text-xs font-medium text-foreground">New order review</p>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleReviewOrder(o, "Accepted")}
                  className="inline-flex h-8 items-center justify-center rounded-lg bg-primary px-3 text-xs font-semibold text-primary-foreground transition hover:brightness-105 disabled:opacity-50 cursor-pointer"
                >
                  {reviewingState?.orderId === o.id && reviewingState.decision === "Accepted"
                    ? "Accepting…"
                    : "Accept Order"}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleReviewOrder(o, "Ignored")}
                  className="inline-flex h-8 items-center justify-center rounded-lg border border-white/[0.12] bg-white/[0.05] px-3 text-xs font-medium text-foreground transition hover:bg-white/[0.09] disabled:opacity-50 cursor-pointer"
                >
                  {reviewingState?.orderId === o.id && reviewingState.decision === "Ignored"
                    ? "Ignoring…"
                    : "Ignore"}
                </button>
              </div>
            </div>
          )}

          {nextStepHint && o.intake_decision && o.intake_decision !== "Ignored" && canManage && (
            <div className="flex flex-wrap items-center gap-2 rounded-lg border border-primary/25 bg-primary/[0.06] p-2.5">
              {(!o.pricing_confirmed || o.current_quotation_version === 0) && !isPricingOpen && (
                <button
                  type="button"
                  onClick={() => openPricingEditor(o, true)}
                  className="inline-flex h-8 items-center gap-1 rounded-lg bg-primary px-3 text-xs font-semibold text-primary-foreground transition hover:brightness-105 cursor-pointer"
                >
                  <IndianRupee className="h-3.5 w-3.5" /> Send Price Quote
                </button>
              )}
              {o.status === "Awaiting Customer Confirmation" && !o.customer_confirmed_at && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleStatusUpdate(o, "Confirmed", true)}
                  className="inline-flex h-8 items-center gap-1 rounded-lg bg-primary px-3 text-xs font-semibold text-primary-foreground transition hover:brightness-105 disabled:opacity-50 cursor-pointer"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" /> Mark Buyer Confirmed
                </button>
              )}
              {(o.status === "Confirmed" ||
                o.status === "Processing" ||
                o.status === "Ready for Dispatch") && (
                <button
                  type="button"
                  onClick={() => onOpenDispatch(o.id)}
                  className="inline-flex h-8 items-center gap-1 rounded-lg bg-primary px-3 text-xs font-semibold text-primary-foreground transition hover:brightness-105 cursor-pointer"
                >
                  <Truck className="h-3.5 w-3.5" /> Dispatch Order
                </button>
              )}
              {(o.status === "Confirmed" || o.status === "Processing") && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleStatusUpdate(o, "Ready for Dispatch")}
                  className="inline-flex h-8 items-center rounded-lg border border-white/[0.12] bg-white/[0.05] px-3 text-xs font-medium text-foreground transition hover:bg-white/[0.09] disabled:opacity-50 cursor-pointer"
                >
                  Mark Ready
                </button>
              )}
              {o.status === "Dispatched" && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleStatusUpdate(o, "Delivered")}
                  className="inline-flex h-8 items-center gap-1 rounded-lg bg-primary px-3 text-xs font-semibold text-primary-foreground transition hover:brightness-105 disabled:opacity-50 cursor-pointer"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" /> Mark Delivered
                </button>
              )}
            </div>
          )}

          {/* Quick Contact Row */}
          {(o.customer_phone || waNumber || o.customer_email) && (
            <div className="flex flex-wrap gap-1.5 border-t border-border/70 pt-2.5">
              {o.customer_phone && (
                <a
                  href={`tel:${o.customer_phone}`}
                  className="inline-flex h-8 items-center gap-1 rounded-lg border border-white/[0.1] bg-white/[0.04] px-2.5 text-xs font-medium text-foreground hover:border-white/[0.18]"
                >
                  <Phone className="h-3 w-3" /> Call
                </a>
              )}
              {waNumber && (
                <a
                  href={`https://wa.me/${waNumber}?text=${encodeURIComponent(
                    `Hello ${o.customer_contact || o.customer_name}, regarding your order ${o.order_number} with Prime Fresh Oil Mills.`,
                  )}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex h-8 items-center gap-1 rounded-lg border border-white/[0.1] bg-white/[0.04] px-2.5 text-xs font-medium text-foreground hover:border-white/[0.18]"
                >
                  WhatsApp
                </a>
              )}
              {o.customer_email && (
                <a
                  href={`mailto:${o.customer_email}`}
                  className="inline-flex h-8 items-center gap-1 rounded-lg border border-white/[0.1] bg-white/[0.04] px-2.5 text-xs font-medium text-foreground hover:border-white/[0.18]"
                >
                  <Mail className="h-3 w-3" /> Email
                </a>
              )}
            </div>
          )}
        </div>

        {/* Card 2: Ordered Items & Mobile-First Price Quote Builder */}
        <div className="admin-card rounded-2xl p-4 sm:p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-[15px] font-semibold text-foreground">
              Items ({o.items.length})
            </h3>
            {canManage && o.status !== "Delivered" && o.status !== "Cancelled" && (
              <button
                type="button"
                onClick={() => openPricingEditor(o)}
                className={isPricingOpen ? adminBtnCompact : adminBtnPrimary}
              >
                <IndianRupee className="h-3.5 w-3.5" />
                {isPricingOpen
                  ? "Close Quote"
                  : o.current_quotation_version > 0
                    ? `Revise Quote (v${o.current_quotation_version + 1})`
                    : "Set Rates & Quote"}
              </button>
            )}
          </div>

          <div className="divide-y divide-border/70 border-t border-border/70">
            {o.items.map((i) => (
              <div
                key={i.id}
                className="flex items-start justify-between gap-3 py-3 text-[13px]"
              >
                <div className="min-w-0">
                  <p className="font-semibold text-foreground">{i.product_name}</p>
                  <p className="mt-0.5 text-muted-foreground">
                    {i.quantity} {i.unit}
                    {i.packaging ? ` · ${i.packaging}` : ""}
                  </p>
                </div>
                <div className="shrink-0 text-right tabular-nums">
                  {i.unit_price_paise > 0 ? (
                    <>
                      <p className="font-semibold text-foreground">
                        {formatINR(i.line_total_paise)}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {formatINR(i.unit_price_paise)}/{i.unit} +{i.gst_rate_bps / 100}%
                      </p>
                    </>
                  ) : (
                    <span className="text-xs font-semibold text-amber-300">Rate needed</span>
                  )}
                </div>
              </div>
            ))}
          </div>

          {isPricingOpen && canManage && (
            <form
              onSubmit={(e) => void handleSendQuotation(e, o)}
              className="border-t border-primary/30 pt-3.5 space-y-3.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-[15px] font-semibold text-foreground">
                  {o.current_quotation_version > 0
                    ? `Revise Quote (v${o.current_quotation_version + 1})`
                    : "Send Price Quote"}
                </h4>
                {pricingPreviewTotal !== null && (
                  <span className="text-sm font-semibold text-primary tabular-nums whitespace-nowrap">
                    Total: {formatINR(pricingPreviewTotal)}
                  </span>
                )}
              </div>

              <div className="divide-y divide-border/70">
                {pricingDraft.items.map((it, idx) => (
                  <div
                    key={it.id}
                    className="py-3 first:pt-0 last:pb-0 space-y-2.5"
                  >
                    <p className="text-sm font-semibold text-foreground">{it.productName}</p>
                    <div className="grid grid-cols-2 gap-2.5">
                      <label className="text-xs font-medium text-muted-foreground">
                        Rate / {it.unit} (₹) *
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
                          className={`${adminInput} mt-1 tabular-nums`}
                        />
                      </label>
                      <label className="text-xs font-medium text-muted-foreground">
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
                          className={`${adminInput} mt-1 tabular-nums`}
                        />
                      </label>
                      <label className="text-xs font-medium text-muted-foreground">
                        Packaging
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
                          placeholder="Optional"
                          className={`${adminInput} mt-1`}
                        />
                      </label>
                      <label className="text-xs font-medium text-muted-foreground">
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
                          className={`${adminInput} mt-1 tabular-nums`}
                        />
                      </label>
                    </div>
                  </div>
                ))}
              </div>

              <AdminExpandable
                title="Transport, Discount & Terms"
                defaultOpen={hasOptionalQuoteCharges}
                className="!bg-card/50 !p-3.5"
              >
                <div className="space-y-3">
                  <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                    <label className="text-xs font-medium text-muted-foreground">
                      Transport (₹)
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={pricingDraft.freightRupees}
                        onChange={(e) =>
                          setPricingDraft({ ...pricingDraft, freightRupees: e.target.value })
                        }
                        className={`${adminInput} mt-1 tabular-nums`}
                      />
                    </label>
                    <label className="text-xs font-medium text-muted-foreground">
                      Packaging (₹)
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={pricingDraft.packagingRupees}
                        onChange={(e) =>
                          setPricingDraft({ ...pricingDraft, packagingRupees: e.target.value })
                        }
                        className={`${adminInput} mt-1 tabular-nums`}
                      />
                    </label>
                    <label className="text-xs font-medium text-muted-foreground">
                      Other (₹)
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={pricingDraft.otherChargesRupees}
                        onChange={(e) =>
                          setPricingDraft({ ...pricingDraft, otherChargesRupees: e.target.value })
                        }
                        className={`${adminInput} mt-1 tabular-nums`}
                      />
                    </label>
                    <label className="text-xs font-medium text-muted-foreground">
                      Discount (₹)
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={pricingDraft.discountRupees}
                        onChange={(e) =>
                          setPricingDraft({ ...pricingDraft, discountRupees: e.target.value })
                        }
                        className={`${adminInput} mt-1 tabular-nums`}
                      />
                    </label>
                  </div>

                  <div className="grid gap-2.5 sm:grid-cols-3">
                    <label className="text-xs font-medium text-muted-foreground">
                      Payment Terms
                      <input
                        value={pricingDraft.paymentTerms}
                        onChange={(e) =>
                          setPricingDraft({ ...pricingDraft, paymentTerms: e.target.value })
                        }
                        placeholder="e.g. 50% advance"
                        className={`${adminInput} mt-1`}
                      />
                    </label>
                    <label className="text-xs font-medium text-muted-foreground">
                      Valid Until
                      <input
                        type="date"
                        value={pricingDraft.validityDate}
                        onChange={(e) =>
                          setPricingDraft({ ...pricingDraft, validityDate: e.target.value })
                        }
                        className={`${adminInput} mt-1`}
                      />
                    </label>
                    <label className="text-xs font-medium text-muted-foreground">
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
                        className={`${adminInput} mt-1`}
                      />
                    </label>
                  </div>

                  <label className="block text-xs font-medium text-muted-foreground">
                    Note for Buyer
                    <input
                      value={pricingDraft.notes}
                      onChange={(e) => setPricingDraft({ ...pricingDraft, notes: e.target.value })}
                      placeholder="Optional remark…"
                      className={`${adminInput} mt-1`}
                    />
                  </label>
                </div>
              </AdminExpandable>

              {pricingPreview && (
                <div className="rounded-xl border border-primary/25 bg-primary/[0.06] px-3.5 py-3 text-[13px] space-y-1.5">
                  <div className="flex flex-wrap justify-between gap-x-3 gap-y-1 text-xs text-muted-foreground">
                    <span>
                      Goods:{" "}
                      <strong className="text-foreground tabular-nums">
                        {formatINR(pricingPreview.baseSubtotalPaise)}
                      </strong>
                    </span>
                    <span>
                      GST:{" "}
                      <strong className="text-foreground tabular-nums">
                        {formatINR(pricingPreview.gstPaise)}
                      </strong>
                    </span>
                    {pricingPreview.freightPaise > 0 && (
                      <span>
                        Transport:{" "}
                        <strong className="text-foreground tabular-nums">
                          {formatINR(pricingPreview.freightPaise)}
                        </strong>
                      </span>
                    )}
                    {pricingPreview.packagingPaise > 0 && (
                      <span>
                        Pack:{" "}
                        <strong className="text-foreground tabular-nums">
                          {formatINR(pricingPreview.packagingPaise)}
                        </strong>
                      </span>
                    )}
                    {pricingPreview.discountPaise > 0 && (
                      <span>
                        Discount:{" "}
                        <strong className="text-emerald-400 tabular-nums">
                          −{formatINR(pricingPreview.discountPaise)}
                        </strong>
                      </span>
                    )}
                  </div>
                  <div className="flex items-center justify-between border-t border-border/70 pt-2 font-semibold">
                    <span>Final Payable</span>
                    <span className="text-base text-primary tabular-nums">
                      {formatINR(pricingPreview.finalPayablePaise)}
                    </span>
                  </div>
                </div>
              )}

              <div className="flex flex-col sm:flex-row gap-2">
                <button type="submit" disabled={busy} className={`${adminBtnPrimary} flex-1`}>
                  <Send className="h-4 w-4" />
                  {o.current_quotation_version > 0
                    ? `Send Quote v${o.current_quotation_version + 1}`
                    : "Send Quote to Buyer"}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleSaveDraftPricing(o)}
                  className={adminBtnSecondary}
                >
                  Save Draft
                </button>
              </div>
            </form>
          )}
        </div>

        {/* Card 3: Buyer & Delivery Details */}
        <div className="admin-card rounded-2xl p-4 sm:p-5 space-y-2.5 text-[13px]">
          <h3 className="text-[15px] font-semibold text-foreground">Delivery &amp; Buyer Info</h3>
          <div className="space-y-1.5 text-muted-foreground">
            {o.customer_contact && (
              <p>
                Contact: <span className="font-medium text-foreground">{o.customer_contact}</span>
              </p>
            )}
            {o.delivery_address && (
              <p>
                Address: <span className="text-foreground">{o.delivery_address}</span>
              </p>
            )}
            {o.customer_gstin && (
              <p>
                GSTIN: <span className="font-mono text-foreground">{o.customer_gstin}</span>
              </p>
            )}
            {o.expected_delivery_date && (
              <p>
                Expected by:{" "}
                <span className="text-foreground">{formatDateIN(o.expected_delivery_date)}</span>
              </p>
            )}
            {o.notes && (
              <p>
                Notes: <span className="text-foreground">{o.notes}</span>
              </p>
            )}
          </div>

          {o.dispatches.length > 0 && (
            <div className="border-t border-border/70 pt-2.5 space-y-1">
              {o.dispatches.map((d) => (
                <p key={d.id} className="text-foreground/90">
                  Delivery <strong>{d.dispatch_number}</strong> ·{" "}
                  {d.transporter_name || "Transporter TBD"}
                  {d.lr_number ? ` · LR #${d.lr_number}` : ""} ·{" "}
                  <strong className="text-primary">{formatStatusLabel(d.status)}</strong>
                </p>
              ))}
            </div>
          )}
        </div>

        {/* Card 4: Documents & PDFs */}
        {(o.pricing_confirmed || o.quotation_id) && (
          <AdminExpandable
            title={
              <span className="flex items-center gap-2">
                <FileDown className="h-4 w-4 text-primary" />
                Documents &amp; PDFs
              </span>
            }
          >
            <div className="flex flex-wrap gap-2">
              {o.pricing_confirmed && o.status !== "Cancelled" && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={async () => {
                    setBusy(true);
                    const res = await downloadProformaInvoicePdfFn({ data: { orderId: o.id } });
                    setBusy(false);
                    if (res.ok) {
                      downloadBase64File(res.data.base64, res.data.fileName, "application/pdf");
                    } else {
                      setNotice({ type: "error", text: res.message });
                    }
                  }}
                  className={adminBtnCompact}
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
                    const res = await downloadOrderConfirmationPdfFn({ data: { orderId: o.id } });
                    setBusy(false);
                    if (res.ok) {
                      downloadBase64File(res.data.base64, res.data.fileName, "application/pdf");
                    } else {
                      setNotice({ type: "error", text: res.message });
                    }
                  }}
                  className={adminBtnCompact}
                >
                  <FileDown className="h-3.5 w-3.5" /> Confirmation PDF
                </button>
              )}

              {o.quotation_id && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={async () => {
                    setBusy(true);
                    const res = await downloadQuotationPdfFn({ data: { id: o.quotation_id! } });
                    setBusy(false);
                    if (res.ok) {
                      downloadBase64File(res.data.base64, res.data.fileName, "application/pdf");
                    } else {
                      setNotice({ type: "error", text: res.message });
                    }
                  }}
                  className={adminBtnCompact}
                >
                  <FileDown className="h-3.5 w-3.5" /> Quote PDF
                </button>
              )}
            </div>
          </AdminExpandable>
        )}

        {/* Card 5: Buyer Messages */}
        <AdminExpandable
          title={
            <span className="flex items-center gap-2">
              <MessageSquare className="h-4 w-4 text-primary" />
              Messages
            </span>
          }
          badge={o.messages?.length ?? 0}
        >
          <div className="space-y-3 text-[13px]">
            {(o.messages ?? []).length === 0 ? (
              <p className="text-muted-foreground">No messages yet.</p>
            ) : (
              <div className="space-y-2 max-h-52 overflow-y-auto">
                {(o.messages ?? []).map((m) => (
                  <div key={m.id} className="rounded-xl border border-border bg-background/50 p-3">
                    <div className="flex justify-between text-xs text-muted-foreground">
                      <strong className="text-foreground">
                        {m.senderName} ({m.senderRole === "admin" ? "Staff" : "Buyer"})
                      </strong>
                      <span>{formatDateIN(m.createdAt)}</span>
                    </div>
                    <p className="mt-1 text-foreground/95">{m.body}</p>
                  </div>
                ))}
              </div>
            )}
            {canManage && (
              <div className="flex gap-2">
                <input
                  type="text"
                  value={messageDrafts[o.id] ?? ""}
                  onChange={(e) =>
                    setMessageDrafts((prev) => ({ ...prev, [o.id]: e.target.value }))
                  }
                  placeholder="Write message to buyer…"
                  className={`${adminInput} flex-1`}
                />
                <button
                  type="button"
                  disabled={busy || !(messageDrafts[o.id] ?? "").trim()}
                  onClick={() => void handleSendAdminMessage(o.id)}
                  className={adminBtnPrimary}
                >
                  <Send className="h-4 w-4" /> Send
                </button>
              </div>
            )}
          </div>
        </AdminExpandable>

        {/* Card 6: Order & Quote History */}
        <AdminExpandable
          title={
            <span className="flex items-center gap-2">
              <History className="h-4 w-4 text-primary" />
              History &amp; Alerts
            </span>
          }
          badge={timelineEvents.length}
        >
          <div className="space-y-4 text-[13px]">
            {o.revisions && o.revisions.length > 0 && (
              <div className="space-y-2">
                <p className="flex items-center gap-1.5 font-semibold text-foreground">
                  <FileText className="h-3.5 w-3.5 text-primary" /> Quote Versions
                </p>
                {o.revisions.map((rev) => (
                  <div
                    key={rev.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-background/40 px-3 py-2.5"
                  >
                    <div>
                      <span className="font-mono font-semibold text-primary">
                        v{rev.versionNumber}
                      </span>
                      <span className="text-muted-foreground"> · {formatDateIN(rev.createdAt)}</span>
                      {rev.customerResponseNote && (
                        <span className="block text-amber-300 mt-0.5">
                          Buyer note: “{rev.customerResponseNote}”
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold tabular-nums">{formatINR(rev.totalPaise)}</span>
                      <StatusBadge status={rev.status} />
                    </div>
                  </div>
                ))}
              </div>
            )}

            <ol className="space-y-1.5 border-t border-border/70 pt-3">
              {timelineEvents.map((event, i) => (
                <li key={i} className="text-muted-foreground">
                  <span className="font-medium text-foreground">{formatDateIN(event.at)}</span> ·{" "}
                  {event.label}
                </li>
              ))}
            </ol>

            {(o.notifications ?? []).length > 0 && (
              <div className="space-y-2 border-t border-border/70 pt-3">
                <p className="flex items-center gap-1.5 font-semibold text-foreground">
                  <Bell className="h-3.5 w-3.5 text-primary" />
                  Alerts Sent ({o.notifications.length})
                </p>
                <div className="space-y-1.5 max-h-44 overflow-y-auto">
                  {o.notifications.slice(0, 10).map((n) => (
                    <div
                      key={n.id}
                      className="flex items-center justify-between gap-2 rounded-xl border border-border bg-background/40 px-3 py-2 text-xs"
                    >
                      <span className="truncate text-foreground/90">
                        {humanizeActionLabel(n.eventType)} · {n.channel.toUpperCase()}
                      </span>
                      <span
                        className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium ${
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
                            : "Queued"}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {previousOrders.length > 0 && (
              <div className="space-y-2 border-t border-border/70 pt-3">
                <p className="font-semibold text-foreground">
                  Past Orders from {o.customer_name} ({previousOrders.length})
                </p>
                {previousOrders.map((prev) => (
                  <button
                    key={prev.id}
                    type="button"
                    onClick={() => setSelectedOrderId(prev.id)}
                    className="flex w-full items-center justify-between gap-2 rounded-xl border border-border bg-background/40 px-3 py-2.5 text-left hover:bg-white/[0.03] cursor-pointer"
                  >
                    <div>
                      <span className="font-mono font-semibold text-primary">
                        {prev.order_number}
                      </span>
                      <span className="ml-2 text-muted-foreground">
                        {formatDateIN(prev.created_at)}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium tabular-nums">
                        {prev.pricing_confirmed ? formatINR(prev.total_paise) : "Needs Quote"}
                      </span>
                      <StatusBadge status={prev.status} />
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        </AdminExpandable>

        {/* Card 7: Status Change & Cancellation */}
        {canManage && validNextStatuses.length > 0 && (
          <AdminExpandable title="Change Status or Cancel Order">
            <div className="space-y-3">
              <div className="grid gap-2.5 sm:grid-cols-2 items-end">
                <label className="text-xs font-medium text-muted-foreground">
                  Order Stage
                  <select
                    disabled={busy}
                    value={o.status}
                    onChange={(e) => void handleStatusUpdate(o, e.target.value as OrderStatus)}
                    className={`${adminInput} mt-1`}
                  >
                    <option value={o.status}>{formatStatusLabel(o.status)} (Current)</option>
                    {validNextStatuses
                      .filter((st) => st !== "Cancelled")
                      .map((st) => (
                        <option key={st} value={st}>
                          {formatStatusLabel(st)}
                        </option>
                      ))}
                  </select>
                </label>

                <button
                  type="button"
                  onClick={() => onOpenDispatch(o.id)}
                  className={adminBtnSecondary}
                >
                  <Truck className="h-4 w-4" /> Dispatch / Delivery
                </button>
              </div>

              {validNextStatuses.includes("Cancelled") && (
                <div className="border-t border-border/70 pt-3">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      if (!window.confirm(`Cancel order ${o.order_number}?`)) return;
                      void handleStatusUpdate(o, "Cancelled");
                    }}
                    className={adminBtnDanger}
                  >
                    Cancel Order
                  </button>
                </div>
              )}
            </div>
          </AdminExpandable>
        )}
      </div>
    );
  }

  // ORDERS LIST / ORDER HISTORY VIEW
  return (
    <div className="space-y-3">
      {notice && (
        <AdminAlert
          type={notice.type}
          message={notice.text}
          onDismiss={() => setNotice(null)}
        />
      )}

      {/* Compact Filter Pills + Search & New Order */}
      <div className="space-y-2">
        {!historyOnly && (
          <AdminSegmentedTabs
            ariaLabel="Order status filter"
            variant="chips"
            active={filterGroup}
            onChange={setFilterGroup}
            tabs={[
              { key: "review", label: "Needs Action", count: reviewCount, highlight: true },
              { key: "progress", label: "Active", count: progressCount },
              { key: "all", label: "All", count: allRows.length },
              { key: "history", label: "History", count: historyRows.length },
            ]}
          />
        )}

        {(historyOnly || filterGroup === "history") && historyRows.length > 0 && (
          <AdminSegmentedTabs
            ariaLabel="Past order filter"
            variant="chips"
            active={historySubFilter}
            onChange={setHistorySubFilter}
            tabs={[
              { key: "all", label: "All Past", count: historyRows.length },
              { key: "delivered", label: "Completed", count: deliveredCount },
              { key: "cancelled", label: "Cancelled", count: cancelledCount },
            ]}
          />
        )}

        <div className="flex items-center gap-1.5">
          <div className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search orders…"
              className="w-full min-w-0 h-9 rounded-lg border border-input bg-[#0D0C0A] pl-8 pr-3 text-xs sm:text-sm text-foreground placeholder:text-muted-foreground/55 outline-none transition focus:border-primary/70 focus:ring-2 focus:ring-primary/20"
            />
          </div>
          <button
            type="button"
            aria-label="Filter by date"
            onClick={() => setShowDateFilter((v) => !v)}
            className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border bg-white/[0.045] text-foreground transition hover:bg-white/[0.08] cursor-pointer ${
              dateFilter ? "border-primary/50 text-primary" : "border-white/[0.1]"
            }`}
          >
            <Calendar className="h-3.5 w-3.5" />
          </button>
          {canManage && filterGroup !== "history" && (
            <button
              type="button"
              onClick={() => setCreating((v) => !v)}
              className="inline-flex h-9 shrink-0 items-center justify-center gap-1 rounded-lg bg-primary px-3 text-xs font-semibold text-primary-foreground transition hover:brightness-105 cursor-pointer"
            >
              {creating ? (
                <>
                  <X className="h-3.5 w-3.5" /> Close
                </>
              ) : (
                <>
                  <Plus className="h-3.5 w-3.5" /> <span className="sm:hidden">New</span>
                  <span className="hidden sm:inline">Add Order</span>
                </>
              )}
            </button>
          )}
        </div>

        {(showDateFilter || dateFilter) && (
          <div className="flex items-center gap-2 rounded-xl border border-border bg-card p-2.5">
            <input
              type="date"
              aria-label="Filter orders by date"
              value={dateFilter}
              onChange={(e) => setDateFilter(e.target.value)}
              className={`${adminInput} flex-1`}
            />
            {dateFilter && (
              <button
                type="button"
                onClick={() => {
                  setDateFilter("");
                  setShowDateFilter(false);
                }}
                className={adminBtnCompact}
              >
                Clear
              </button>
            )}
          </div>
        )}
      </div>

      {/* Create New Manual Order Form */}
      {creating && canManage && (
        <form
          onSubmit={handleManualOrder}
          className="admin-card rounded-2xl p-4 sm:p-5 space-y-3.5"
        >
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-base font-semibold">New Order</h3>
            <button type="button" onClick={() => setCreating(false)} className={adminBtnCompact}>
              Cancel
            </button>
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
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
              Delivery Date
              <input type="date" name="expectedDeliveryDate" className={`${adminInput} mt-1`} />
            </label>
            <label className="text-xs font-medium">
              Delivery Address *
              <input name="deliveryAddress" required className={`${adminInput} mt-1`} />
            </label>
          </div>

          <div className="space-y-2.5">
            {lines.map((line, idx) => (
              <div
                key={idx}
                className="rounded-xl border border-border bg-background/40 p-3 space-y-2.5"
              >
                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-6 items-end">
                  <label className="text-xs col-span-2">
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
                  <div className="flex items-end gap-1.5">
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
                        aria-label="Remove product line"
                        onClick={() => setLines(lines.filter((_, i) => i !== idx))}
                        className={adminBtnDanger}
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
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
              className={adminBtnCompact}
            >
              <Plus className="h-3.5 w-3.5" /> Add Product
            </button>
          </div>

          <AdminExpandable title="Discount, Transport & Notes" className="!bg-card/50 !p-3.5">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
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
                Transport (₹)
                <input
                  name="freight"
                  type="number"
                  min="0"
                  step="0.01"
                  defaultValue="0"
                  className={`${adminInput} mt-1`}
                />
              </label>
              <label className="text-xs font-medium col-span-2 sm:col-span-1">
                Notes
                <input name="notes" className={`${adminInput} mt-1`} />
              </label>
            </div>
          </AdminExpandable>

          <button type="submit" disabled={busy} className={`${adminBtnPrimary} w-full sm:w-auto`}>
            Save Order
          </button>
        </form>
      )}

      {loading ? (
        <AdminLoading label="Loading orders…" />
      ) : rows.length === 0 ? (
        <AdminEmpty
          title={filterGroup === "history" ? "No past orders yet" : "No matching orders"}
          description={
            filterGroup === "history"
              ? "Delivered and cancelled orders will appear here."
              : "Website orders, accepted quotes, and manual orders appear here."
          }
        />
      ) : (
        <div className="space-y-2">
          {pagedRows.map((o) => {
            const balancePaise = Math.max(0, o.total_paise - o.paid_paise);
            const itemsSummary = o.items
              .map((i) => `${i.product_name} (${i.quantity} ${i.unit})`)
              .join(", ");

            const needsIntake = canManage && !o.intake_decision;
            const needsQuote =
              canManage &&
              o.intake_decision &&
              o.intake_decision !== "Ignored" &&
              !o.pricing_confirmed;
            const canDispatch =
              canManage &&
              (o.status === "Confirmed" ||
                o.status === "Processing" ||
                o.status === "Ready for Dispatch");
            const canMarkDelivered = canManage && o.status === "Dispatched";
            const hasQuickActions = needsIntake || needsQuote || canDispatch || canMarkDelivered;

            return (
              <div
                key={o.id}
                id={`order-card-${o.id}`}
                role="button"
                tabIndex={0}
                onClick={() => setSelectedOrderId(o.id)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    setSelectedOrderId(o.id);
                  }
                }}
                className="admin-card-interactive rounded-xl p-3 space-y-1.5 cursor-pointer"
              >
                {/* Row 1: Order # & Date | Status + Chevron */}
                <div className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-1.5">
                    <span className="font-mono text-xs font-bold text-primary">
                      {o.order_number}
                    </span>
                    <span className="truncate text-[11px] text-muted-foreground">
                      · {formatDateIN(o.created_at)}
                    </span>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <StatusBadge status={o.status} />
                    <ChevronRight className="h-3.5 w-3.5 text-muted-foreground" />
                  </div>
                </div>

                {/* Row 2: Customer Name | Amount */}
                <div className="flex items-baseline justify-between gap-2">
                  <h3 className="min-w-0 truncate text-sm font-semibold text-foreground">
                    {o.customer_name}
                  </h3>
                  {o.pricing_confirmed ? (
                    <span className="shrink-0 text-sm font-semibold tabular-nums text-foreground">
                      {formatINR(o.total_paise)}
                    </span>
                  ) : (
                    <span className="shrink-0 text-[11px] font-semibold text-amber-300">
                      Needs Quote
                    </span>
                  )}
                </div>

                {/* Row 3: Items Summary & Payment Pill */}
                <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                  <p className="min-w-0 flex-1 truncate">{itemsSummary || "No items"}</p>
                  {o.pricing_confirmed && (
                    <span
                      className={`shrink-0 text-[11px] font-semibold tabular-nums ${
                        balancePaise === 0 ? "text-emerald-300" : "text-primary"
                      }`}
                    >
                      {balancePaise === 0 ? "Paid" : `Due ${formatINR(balancePaise)}`}
                    </span>
                  )}
                </div>

                {/* Row 4: Compact Quick Actions */}
                {hasQuickActions && (
                  <div
                    onClick={(e) => e.stopPropagation()}
                    onKeyDown={(e) => e.stopPropagation()}
                    className="flex flex-wrap items-center gap-1.5 border-t border-border/60 pt-2"
                  >
                    {needsIntake && (
                      <>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleReviewOrder(o, "Accepted")}
                          className="inline-flex h-8 flex-1 sm:flex-none items-center justify-center rounded-lg bg-primary px-3 text-xs font-semibold text-primary-foreground transition hover:brightness-105 disabled:opacity-50 cursor-pointer"
                        >
                          {reviewingState?.orderId === o.id &&
                          reviewingState.decision === "Accepted"
                            ? "Accepting…"
                            : "Accept"}
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleReviewOrder(o, "Ignored")}
                          className="inline-flex h-8 flex-1 sm:flex-none items-center justify-center rounded-lg border border-white/[0.12] bg-white/[0.045] px-3 text-xs font-medium text-foreground transition hover:bg-white/[0.08] disabled:opacity-50 cursor-pointer"
                        >
                          {reviewingState?.orderId === o.id &&
                          reviewingState.decision === "Ignored"
                            ? "Ignoring…"
                            : "Ignore"}
                        </button>
                      </>
                    )}

                    {needsQuote && (
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedOrderId(o.id);
                          openPricingEditor(o, true);
                        }}
                        className="inline-flex h-8 items-center gap-1 rounded-lg bg-primary px-3 text-xs font-semibold text-primary-foreground transition hover:brightness-105 cursor-pointer"
                      >
                        <IndianRupee className="h-3 w-3" /> Send Quote
                      </button>
                    )}

                    {canDispatch && (
                      <button
                        type="button"
                        onClick={() => onOpenDispatch(o.id)}
                        className="inline-flex h-8 items-center gap-1 rounded-lg border border-white/[0.1] bg-white/[0.045] px-2.5 text-xs font-medium text-foreground transition hover:bg-white/[0.08] cursor-pointer"
                      >
                        <Truck className="h-3 w-3 text-primary" /> Dispatch
                      </button>
                    )}

                    {canMarkDelivered && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleStatusUpdate(o, "Delivered")}
                        className="inline-flex h-8 items-center gap-1 rounded-lg border border-white/[0.1] bg-white/[0.045] px-2.5 text-xs font-medium text-foreground transition hover:bg-white/[0.08] disabled:opacity-50 cursor-pointer"
                      >
                        <CheckCircle2 className="h-3 w-3 text-emerald-400" /> Mark Delivered
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })}

          {totalPages > 1 && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-border bg-card/60 px-4 py-3 text-[13px]">
              <span className="text-muted-foreground">
                Page {safePage} of {totalPages} ({rows.length} orders)
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={safePage <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className={adminBtnCompact}
                >
                  Previous
                </button>
                <button
                  type="button"
                  disabled={safePage >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  className={adminBtnCompact}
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
