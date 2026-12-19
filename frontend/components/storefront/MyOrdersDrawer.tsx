import { useEffect, useState, type FormEvent } from "react";
import {
  CheckCircle2,
  ChevronDown,
  HelpCircle,
  LogOut,
  MapPin,
  MessageSquare,
  Package,
  Plus,
  RefreshCw,
  RotateCcw,
  Send,
  Trash2,
  Truck,
  X,
  XCircle,
} from "lucide-react";
import {
  addMyOrderMessageFn,
  cancelMyOrderFn,
  clearGuestTrackingSessionFn,
  confirmMyOrderFn,
  customerSignOutFn,
  deleteMyAddressFn,
  fetchMyAddressesFn,
  fetchMyOrdersFn,
  getGuestTrackedOrdersFn,
  requestBuyerAuthOtpFn,
  requestLinkGuestOrdersOtpFn,
  respondGuestOrderQuotationFn,
  respondMyOrderQuotationFn,
  saveMyAddressFn,
  updateMyProfileFn,
  verifyAndLinkGuestOrdersFn,
  verifyBuyerLoginOtpFn,
  verifyBuyerSignUpOtpFn,
} from "@backend/routes/customer.routes";
import type {
  CustomerOrderRecord,
  CustomerPrincipal,
} from "@backend/services/customer-portal.server";
import type { TrackedOrderRecord } from "@backend/services/order-workflow.server";
import {
  formatDateIN,
  formatINR,
  type CustomerAddressRecord,
} from "@backend/models/types";
import { INDIAN_STATES } from "@backend/models/pricing";
import { formatQty } from "@frontend/services/cart";
import { OrderProgressTracker } from "./OrderProgressTracker";

const btnGold =
  "inline-flex items-center justify-center gap-2 rounded-lg bg-gold px-4 py-2 text-xs sm:text-sm font-medium text-primary-foreground shadow-gold transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-60 cursor-pointer";
const btnGhost =
  "inline-flex items-center justify-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-xs font-medium text-foreground transition hover:border-primary hover:text-primary cursor-pointer";
const fieldCls =
  "mt-1.5 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm text-foreground outline-none focus:border-primary";

const STATUS_BADGE_MAP: Record<string, string> = {
  "Request Received": "border-amber-500/35 bg-amber-500/10 text-amber-300",
  "Under Review": "border-sky-500/35 bg-sky-500/10 text-sky-300",
  "Price Confirmation Pending": "border-amber-500/35 bg-amber-500/10 text-amber-300",
  "Awaiting Customer Confirmation": "border-primary/45 bg-primary/15 text-primary",
  Pending: "border-amber-500/35 bg-amber-500/10 text-amber-300",
  Confirmed: "border-emerald-500/35 bg-emerald-500/10 text-emerald-300",
  Processing: "border-indigo-500/35 bg-indigo-500/10 text-indigo-300",
  "Ready for Dispatch": "border-purple-500/35 bg-purple-500/10 text-purple-300",
  Dispatched: "border-teal-500/35 bg-teal-500/10 text-teal-300",
  Delivered: "border-emerald-500/45 bg-emerald-500/15 text-emerald-300",
  Cancelled: "border-rose-500/35 bg-rose-500/10 text-rose-300",
};

const REV_BADGE: Record<string, string> = {
  Sent: "border-primary/50 bg-primary/15 text-primary",
  Accepted: "border-emerald-500/50 bg-emerald-500/15 text-emerald-400",
  "Changes Requested": "border-amber-500/50 bg-amber-500/15 text-amber-400",
  Rejected: "border-rose-500/50 bg-rose-500/15 text-rose-400",
  Superseded: "border-border bg-muted/40 text-muted-foreground",
};

/**
 * Formats an order address into a concise single-line location without repeating
 * city, state, or PIN segments that already appear earlier in the address string.
 */
function formatCompactAddress(raw: string | null | undefined): string {
  if (!raw) return "—";
  const parts = raw
    .split(/[,\n]+/)
    .map((p) => p.trim())
    .filter(Boolean);
  const kept: string[] = [];
  for (const part of parts) {
    const lower = part.toLowerCase();
    const alreadyCovered = kept.some((existing) => {
      const exLower = existing.toLowerCase();
      return exLower === lower || exLower.includes(lower);
    });
    if (!alreadyCovered) kept.push(part);
  }
  return kept.join(", ") || "—";
}

const CANCELLABLE_ORDER_STATUSES = new Set<string>([
  "Request Received",
  "Under Review",
  "Price Confirmation Pending",
  "Awaiting Customer Confirmation",
  "Pending",
  "Confirmed",
]);

const REORDERABLE_ORDER_STATUSES = new Set<string>([
  "Confirmed",
  "Processing",
  "Ready for Dispatch",
  "Dispatched",
  "Delivered",
  "Completed",
  "Cancelled",
]);

type OrdersSectionTab = "orders" | "support";

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "B";
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return `${parts[0]![0] ?? ""}${parts[1]![0] ?? ""}`.toUpperCase();
}

export function MyOrdersDrawer({
  open,
  mode = "orders",
  onClose,
  customer,
  onAuthChange,
  onReorder,
  initialOrderRef,
  onNotificationsChanged,
  supportContact,
}: {
  open: boolean;
  mode?: "orders" | "account" | undefined;
  onClose: () => void;
  customer: CustomerPrincipal | null;
  onAuthChange: (nextCustomer: CustomerPrincipal | null) => void;
  onReorder?: (order: CustomerOrderRecord) => void;
  initialOrderRef?: string | null | undefined;
  onNotificationsChanged?: (() => void) | undefined;
  supportContact?:
    | {
        email?: string | undefined;
        phone?: string | undefined;
        phoneHref?: string | undefined;
      }
    | undefined;
}) {
  const [authMode, setAuthMode] = useState<"signin" | "signup">("signin");
  const [authOtpStage, setAuthOtpStage] = useState<"input" | "verify">("input");
  const [editingAccount, setEditingAccount] = useState(false);
  const [linkSectionOpen, setLinkSectionOpen] = useState(false);
  const [confirmLogoutOpen, setConfirmLogoutOpen] = useState(false);
  const [authEmail, setAuthEmail] = useState("");
  const [authOtpCode, setAuthOtpCode] = useState("");
  const [signUpDetails, setSignUpDetails] = useState({
    businessName: "",
    contactPerson: "",
    phone: "",
    gstin: "",
  });
  const [authOtpMeta, setAuthOtpMeta] = useState<{
    maskedEmail: string;
    deliveredViaProvider: boolean;
    devPreviewOtp?: string | undefined;
  } | null>(null);
  const [activeTab, setActiveTab] = useState<OrdersSectionTab>("orders");
  const [orders, setOrders] = useState<CustomerOrderRecord[]>([]);
  const [guestOrders, setGuestOrders] = useState<TrackedOrderRecord[]>([]);
  const [guestContactLabel, setGuestContactLabel] = useState("");
  const [guestVerified, setGuestVerified] = useState(false);
  const [loadingGuestOrders, setLoadingGuestOrders] = useState(false);
  const [showOptionalAuth, setShowOptionalAuth] = useState(false);
  const [addresses, setAddresses] = useState<CustomerAddressRecord[]>([]);
  const [loadingOrders, setLoadingOrders] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  // Quotation response, messages & cancel controls
  const [expandedOrderId, setExpandedOrderId] = useState<string | null>(null);
  const [collapsedOrderIds, setCollapsedOrderIds] = useState<string[]>([]);
  const [openMessagesOrderId, setOpenMessagesOrderId] = useState<string | null>(null);
  const [confirmCancelOrderId, setConfirmCancelOrderId] = useState<string | null>(null);
  const [changeOrderId, setChangeOrderId] = useState<string | null>(null);
  const [changeMode, setChangeMode] = useState<"request_changes" | "reject">("request_changes");
  const [changeNote, setChangeNote] = useState("");
  const [messageDrafts, setMessageDrafts] = useState<Record<string, string>>({});

  // Address form
  const [showAddrForm, setShowAddrForm] = useState(false);
  const [addrForm, setAddrForm] = useState({
    id: "",
    addressType: "shipping" as "billing" | "shipping",
    line1: "",
    line2: "",
    city: "",
    state: "",
    postalCode: "",
    isDefault: true,
  });

  // Profile form
  const [profileForm, setProfileForm] = useState({
    businessName: "",
    contactPerson: "",
    phone: "",
    gstin: "",
  });

  // Guest order link OTP state (Email primary, mobile fallback for older orders)
  const [linkBy, setLinkBy] = useState<"email" | "phone">("email");
  const [linkEmail, setLinkEmail] = useState("");
  const [linkPhone, setLinkPhone] = useState("");
  const [linkOtp, setLinkOtp] = useState("");
  const [linkStage, setLinkStage] = useState<"contact" | "otp">("contact");
  const [linkOtpMeta, setLinkOtpMeta] = useState<{
    linkableCount: number;
    maskedEmail: string;
    maskedPhone: string;
    deliveredViaProvider: boolean;
    devPreviewOtp?: string | undefined;
  } | null>(null);

  async function loadDashboardData() {
    setLoadingOrders(true);
    setError("");
    const [ordRes, addrRes] = await Promise.all([
      fetchMyOrdersFn(),
      fetchMyAddressesFn(),
    ]);
    if (ordRes.ok) {
      setOrders(ordRes.data);
    } else {
      setError(ordRes.message);
    }
    if (addrRes.ok) {
      setAddresses(addrRes.data);
    }
    setLoadingOrders(false);
  }

  async function loadGuestOrders() {
    setLoadingGuestOrders(true);
    try {
      const res = await getGuestTrackedOrdersFn();
      if (res.ok && res.data.verified) {
        setGuestVerified(true);
        setGuestContactLabel(res.data.emailMasked || res.data.phoneMasked);
        setGuestOrders(res.data.orders);
      } else {
        setGuestVerified(false);
        setGuestContactLabel("");
        setGuestOrders([]);
      }
    } catch {
      setGuestVerified(false);
      setGuestOrders([]);
    } finally {
      setLoadingGuestOrders(false);
    }
  }

  useEffect(() => {
    if (open && customer) {
      setProfileForm({
        businessName: customer.businessName,
        contactPerson: customer.contactPerson,
        phone: customer.phone,
        gstin: customer.gstin,
      });
      setLinkEmail((prev) => prev || customer.email);
      setLinkPhone((prev) => prev || customer.phone);
      void loadDashboardData();
    } else if (open && !customer) {
      setOrders([]);
      setAddresses([]);
      void loadGuestOrders();
    } else if (!customer) {
      setOrders([]);
      setAddresses([]);
    }
  }, [open, customer?.id]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  async function handleRequestAuthOtp(e: FormEvent) {
    e.preventDefault();
    setError("");
    setNotice("");
    const cleanEmail = authEmail.trim();
    if (!cleanEmail) {
      setError("Enter your business email address.");
      return;
    }
    if (authMode === "signup") {
      if (!signUpDetails.businessName.trim()) {
        setError("Enter your business or company name.");
        return;
      }
      if (signUpDetails.contactPerson.trim().length < 2) {
        setError("Enter your full name (at least 2 characters).");
        return;
      }
    }
    setBusy(true);
    try {
      const res = await requestBuyerAuthOtpFn({
        data: { email: cleanEmail, mode: authMode },
      });
      if (!res.ok) {
        setError(res.message);
        return;
      }
      setAuthOtpMeta({
        maskedEmail: res.data.maskedEmail,
        deliveredViaProvider: res.data.deliveredViaProvider,
        devPreviewOtp: res.data.devPreviewOtp,
      });
      setAuthOtpCode("");
      setAuthOtpStage("verify");
    } catch (err) {
      setError(
        err instanceof Error && err.message
          ? err.message
          : "Could not send verification code. Please try again.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleVerifyAuthOtp(e: FormEvent) {
    e.preventDefault();
    setError("");
    setNotice("");
    setBusy(true);
    try {
      if (authMode === "signin") {
        const res = await verifyBuyerLoginOtpFn({
          data: { email: authEmail.trim(), otp: authOtpCode.trim() },
        });
        if (!res.ok) {
          setError(res.message);
          return;
        }
        setAuthOtpStage("input");
        setAuthOtpCode("");
        setAuthOtpMeta(null);
        if (res.data.linkedGuestOrdersCount > 0) {
          setNotice(
            `Signed in! Linked ${res.data.linkedGuestOrdersCount} guest order(s) matching your verified email.`,
          );
        }
        onAuthChange(res.data.customer);
        onNotificationsChanged?.();
        return;
      }

      const res = await verifyBuyerSignUpOtpFn({
        data: {
          email: authEmail.trim(),
          otp: authOtpCode.trim(),
          businessName: signUpDetails.businessName.trim(),
          contactPerson: signUpDetails.contactPerson.trim(),
          phone: signUpDetails.phone.trim(),
          gstin: signUpDetails.gstin.trim().toUpperCase(),
        },
      });
      if (!res.ok) {
        setError(res.message);
        return;
      }
      setAuthOtpStage("input");
      setAuthOtpCode("");
      setAuthOtpMeta(null);
      if (res.data.linkedGuestOrdersCount > 0) {
        setNotice(
          `Account created! Linked ${res.data.linkedGuestOrdersCount} previous guest order(s) to your account.`,
        );
      } else {
        setNotice("Account verified and created! Welcome to Prime Fresh.");
      }
      onAuthChange(res.data.customer);
      onNotificationsChanged?.();
    } catch (err) {
      setError(
        err instanceof Error && err.message
          ? err.message
          : "Verification failed. Please check the 6-digit OTP and try again.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleSignOut() {
    setBusy(true);
    await customerSignOutFn();
    setBusy(false);
    setConfirmLogoutOpen(false);
    setEditingAccount(false);
    setOrders([]);
    setAddresses([]);
    setAuthOtpStage("input");
    setAuthOtpCode("");
    setAuthOtpMeta(null);
    onAuthChange(null);
    onNotificationsChanged?.();
  }

  async function handleLegacyConfirm(orderId: string) {
    setBusy(true);
    setError("");
    setNotice("");
    const res = await confirmMyOrderFn({ data: { orderId } });
    setBusy(false);
    if (!res.ok) {
      setError(res.message);
      return;
    }
    setNotice("Order confirmed! Our team will proceed with processing and dispatch.");
    void loadDashboardData();
  }

  async function handleCancelOrder(order: CustomerOrderRecord) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const res = await cancelMyOrderFn({ data: { orderId: order.id } });
      if (!res.ok) {
        setError(res.message);
        return;
      }
      setConfirmCancelOrderId(null);
      setNotice(`Order ${order.orderNumber} has been cancelled.`);
      onNotificationsChanged?.();
      void loadDashboardData();
    } catch (err) {
      setError(
        err instanceof Error && err.message
          ? err.message
          : "Could not cancel order. Please try again.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleGuestQuotationDecision(
    order: TrackedOrderRecord,
    versionNumber: number,
    decision: "accept" | "request_changes" | "reject",
    note = "",
  ) {
    setBusy(true);
    setError("");
    setNotice("");
    const res = await respondGuestOrderQuotationFn({
      data: { orderId: order.id, versionNumber, decision, note },
    });
    setBusy(false);
    if (!res.ok) {
      setError(res.message);
      return;
    }
    setChangeOrderId(null);
    setChangeNote("");
    setNotice(
      decision === "accept"
        ? `Quotation v${versionNumber} accepted — Order ${order.orderNumber} is now Confirmed.`
        : decision === "request_changes"
          ? `Change request logged on Quotation v${versionNumber}. Our mill team will send an updated quotation.`
          : `Quotation v${versionNumber} rejected — Order ${order.orderNumber} has been cancelled.`,
    );
    onNotificationsChanged?.();
    void loadGuestOrders();
  }

  async function handleClearGuestSession() {
    setBusy(true);
    await clearGuestTrackingSessionFn();
    setBusy(false);
    setGuestVerified(false);
    setGuestContactLabel("");
    setGuestOrders([]);
    setNotice("");
    onNotificationsChanged?.();
  }

  async function handleQuotationDecision(
    order: CustomerOrderRecord,
    versionNumber: number,
    decision: "accept" | "request_changes" | "reject",
    note = "",
  ) {
    setBusy(true);
    setError("");
    setNotice("");
    const res = await respondMyOrderQuotationFn({
      data: { orderId: order.id, versionNumber, decision, note },
    });
    setBusy(false);
    if (!res.ok) {
      setError(res.message);
      return;
    }
    setChangeOrderId(null);
    setChangeNote("");
    setNotice(
      decision === "accept"
        ? `Quotation v${versionNumber} accepted! Order ${order.orderNumber} is now Confirmed.`
        : decision === "request_changes"
          ? `Change request submitted on Quotation v${versionNumber}.`
          : `Order ${order.orderNumber} has been cancelled.`,
    );
    onNotificationsChanged?.();
    void loadDashboardData();
  }

  async function handleSendOrderMessage(orderId: string) {
    const body = (messageDrafts[orderId] ?? "").trim();
    if (!body) return;
    setBusy(true);
    setError("");
    const res = await addMyOrderMessageFn({ data: { orderId, body } });
    setBusy(false);
    if (!res.ok) {
      setError(res.message);
      return;
    }
    setMessageDrafts((prev) => ({ ...prev, [orderId]: "" }));
    void loadDashboardData();
  }

  async function handleSaveAddress(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    const res = await saveMyAddressFn({
      data: {
        id: addrForm.id || undefined,
        addressType: addrForm.addressType,
        line1: addrForm.line1,
        line2: addrForm.line2,
        city: addrForm.city,
        state: addrForm.state,
        postalCode: addrForm.postalCode,
        country: "India",
        isDefault: addrForm.isDefault,
      },
    });
    setBusy(false);
    if (!res.ok) {
      setError(res.message);
      return;
    }
    setShowAddrForm(false);
    setAddrForm({
      id: "",
      addressType: "shipping",
      line1: "",
      line2: "",
      city: "",
      state: "",
      postalCode: "",
      isDefault: true,
    });
    setNotice("Saved address updated.");
    void loadDashboardData();
  }

  async function handleDeleteAddress(addressId: string) {
    setBusy(true);
    setError("");
    const res = await deleteMyAddressFn({ data: { addressId } });
    setBusy(false);
    if (!res.ok) {
      setError(res.message);
      return;
    }
    setNotice("Address removed.");
    void loadDashboardData();
  }

  async function handleUpdateProfile(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    const res = await updateMyProfileFn({ data: profileForm });
    setBusy(false);
    if (!res.ok) {
      setError(res.message);
      return;
    }
    onAuthChange(res.data);
    setEditingAccount(false);
    setNotice("Account details saved.");
  }

  async function handleRequestLinkOtp(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const payload =
        linkBy === "email"
          ? { email: linkEmail.trim() }
          : { phone: linkPhone.trim() };
      const res = await requestLinkGuestOrdersOtpFn({ data: payload });
      if (!res.ok) {
        setError(res.message);
        return;
      }
      setLinkOtpMeta({
        linkableCount: res.data.linkableCount,
        maskedEmail: res.data.maskedEmail,
        maskedPhone: res.data.maskedPhone,
        deliveredViaProvider: res.data.deliveredViaProvider,
        devPreviewOtp: res.data.devPreviewOtp,
      });
      setLinkStage("otp");
      setLinkOtp("");
    } catch (err) {
      setError(
        err instanceof Error && err.message
          ? err.message
          : "Could not send verification OTP. Please try again.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleVerifyLinkOtp(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const payload =
        linkBy === "email"
          ? { email: linkEmail.trim(), otp: linkOtp.trim() }
          : { phone: linkPhone.trim(), otp: linkOtp.trim() };
      const res = await verifyAndLinkGuestOrdersFn({
        data: payload,
      });
      if (!res.ok) {
        setError(res.message);
        return;
      }
      setLinkStage("contact");
      setLinkOtp("");
      setLinkOtpMeta(null);
      setNotice(
        `Linked ${res.data.linkedOrderCount} guest order(s) (${res.data.linkedOrderNumbers.join(", ")}) to your account!`,
      );
      setActiveTab("orders");
      setLinkSectionOpen(false);
      onNotificationsChanged?.();
      void loadDashboardData();
    } catch (err) {
      setError(
        err instanceof Error && err.message
          ? err.message
          : "Verification failed. Please check the 6-digit OTP and try again.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="my-orders-title"
      className="fixed inset-0 z-50 flex justify-end"
    >
      <div
        className="fixed inset-0 bg-background/75 backdrop-blur-sm"
        onClick={onClose}
        aria-hidden="true"
      />

      <aside className="relative z-10 flex h-full w-full max-w-2xl flex-col border-l border-border bg-card shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-border px-4 sm:px-5 py-3">
          <div className="min-w-0">
            <p className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground/80">
              {mode === "account"
                ? "Buyer Account"
                : customer
                  ? "Orders & Support"
                  : guestVerified
                    ? "Guest Orders"
                    : "Orders & Account"}
            </p>
            <h2 id="my-orders-title" className="font-display text-xl sm:text-2xl leading-tight">
              {mode === "account" ? "My Account" : "My Orders"}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close My Orders"
            className="rounded-full border border-border p-2 text-muted-foreground transition hover:border-primary hover:text-foreground cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto overflow-x-hidden px-4 sm:px-6 py-5">
          {!customer ? (
            <div className="space-y-5 py-2">
              {loadingGuestOrders ? (
                <div className="rounded-xl border border-border bg-background/60 p-6 text-center text-xs text-muted-foreground">
                  Checking for recent guest orders…
                </div>
              ) : guestVerified && guestOrders.length > 0 ? (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-primary/35 bg-primary/5 px-4 py-3 text-xs">
                    <div className="min-w-0">
                      <p className="font-semibold text-foreground break-all">
                        Guest Session ({guestContactLabel})
                      </p>
                      <p className="text-muted-foreground">
                        Showing {guestOrders.length}{" "}
                        {guestOrders.length === 1 ? "order" : "orders"} — no account required.
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void loadGuestOrders()}
                        className={btnGhost}
                      >
                        <RefreshCw className="h-3.5 w-3.5" /> Refresh
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleClearGuestSession()}
                        disabled={busy}
                        className={btnGhost}
                      >
                        <LogOut className="h-3.5 w-3.5" /> Clear
                      </button>
                    </div>
                  </div>

                  {error && (
                    <p
                      role="alert"
                      className="rounded-lg border border-destructive/40 bg-destructive/10 px-3.5 py-2.5 text-xs text-destructive"
                    >
                      {error}
                    </p>
                  )}
                  {notice && (
                    <p
                      role="status"
                      className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3.5 py-2.5 text-xs text-emerald-300"
                    >
                      {notice}
                    </p>
                  )}

                  {guestOrders.map((ord) => {
                    const latestRev = ord.revisions[0] ?? null;
                    const awaitingApproval =
                      ord.status === "Awaiting Customer Confirmation" && latestRev !== null;
                    const isHighlighted = Boolean(
                      initialOrderRef &&
                        ord.orderNumber.toLowerCase() === initialOrderRef.toLowerCase(),
                    );
                    const statusCls =
                      STATUS_BADGE_MAP[ord.status] ??
                      "border-border bg-muted/40 text-muted-foreground";

                    return (
                      <article
                        key={ord.id}
                        className={`rounded-xl border bg-background/60 p-4 space-y-3 ${
                          isHighlighted
                            ? "border-primary ring-2 ring-primary/50"
                            : "border-border"
                        }`}
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div>
                            <div className="flex items-center gap-2">
                              <span className="font-mono text-sm font-semibold text-foreground">
                                {ord.orderNumber}
                              </span>
                              <span
                                className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${statusCls}`}
                              >
                                {ord.status}
                              </span>
                            </div>
                            <p className="mt-0.5 text-[11px] text-muted-foreground">
                              {ord.businessName} · Submitted {formatDateIN(ord.createdAt)}
                            </p>
                          </div>
                          <a
                            href={`/track?ref=${encodeURIComponent(ord.orderNumber)}`}
                            className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
                          >
                            Full Details
                          </a>
                        </div>

                        <ul className="divide-y divide-border rounded-lg border border-border/80 bg-card/50 px-3 text-xs">
                          {ord.items.map((it) => (
                            <li
                              key={it.id}
                              className="flex items-center justify-between gap-2 py-2"
                            >
                              <div className="min-w-0">
                                <p className="font-medium text-foreground">{it.productName}</p>
                                {it.packaging && (
                                  <p className="text-[11px] text-muted-foreground">
                                    {it.packaging}
                                  </p>
                                )}
                              </div>
                              <span className="shrink-0 font-semibold tabular-nums text-foreground">
                                {formatQty(it.quantity)} {it.unit}
                              </span>
                            </li>
                          ))}
                        </ul>

                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                          <span className="text-muted-foreground">
                            {ord.pricingConfirmed
                              ? `Final Payable: `
                              : `Estimated Subtotal (excl. pending charges): `}
                            <strong className="text-foreground tabular-nums">
                              {ord.totalPaise > 0
                                ? formatINR(ord.totalPaise)
                                : "Awaiting Mill Quotation"}
                            </strong>
                          </span>
                          {ord.deliveryAddress && (
                            <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground">
                              <MapPin className="h-3 w-3 shrink-0 text-primary" />
                              <span className="truncate max-w-[220px]">
                                {formatCompactAddress(ord.deliveryAddress)}
                              </span>
                            </span>
                          )}
                        </div>

                        {latestRev && (
                          <div className="rounded-lg border border-primary/30 bg-primary/5 p-3 text-xs space-y-2">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="font-semibold text-foreground">
                                Quotation v{latestRev.versionNumber} ·{" "}
                                {formatINR(latestRev.totalPaise)}
                              </span>
                              <span
                                className={`rounded-full border px-2 py-0.5 text-[10px] font-medium ${
                                  REV_BADGE[latestRev.status] ??
                                  "border-border bg-muted/40 text-muted-foreground"
                                }`}
                              >
                                {latestRev.status}
                              </span>
                            </div>
                            {awaitingApproval && (
                              <div className="space-y-2 pt-1">
                                <div className="flex flex-wrap gap-2">
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() =>
                                      void handleGuestQuotationDecision(
                                        ord,
                                        latestRev.versionNumber,
                                        "accept",
                                      )
                                    }
                                    className={btnGold}
                                  >
                                    <CheckCircle2 className="h-3.5 w-3.5" /> Accept Quotation
                                  </button>
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => {
                                      setChangeOrderId(ord.id);
                                      setChangeMode("request_changes");
                                      setChangeNote("");
                                    }}
                                    className={btnGhost}
                                  >
                                    Request Changes
                                  </button>
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => {
                                      setChangeOrderId(ord.id);
                                      setChangeMode("reject");
                                      setChangeNote("");
                                    }}
                                    className="inline-flex items-center gap-1 rounded-lg border border-rose-500/40 px-3 py-1.5 text-xs font-medium text-rose-400 hover:bg-rose-500/10 cursor-pointer"
                                  >
                                    <XCircle className="h-3.5 w-3.5" /> Reject
                                  </button>
                                </div>

                                {changeOrderId === ord.id && (
                                  <div className="space-y-2 rounded-lg border border-border bg-background p-3">
                                    <textarea
                                      rows={2}
                                      value={changeNote}
                                      onChange={(e) => setChangeNote(e.target.value)}
                                      placeholder={
                                        changeMode === "request_changes"
                                          ? "Describe the price, packaging, or quantity changes you need…"
                                          : "Optional reason for rejecting this quotation…"
                                      }
                                      className="w-full rounded-lg border border-input bg-card px-2.5 py-1.5 text-xs text-foreground outline-none focus:border-primary"
                                    />
                                    <div className="flex items-center gap-2">
                                      <button
                                        type="button"
                                        disabled={busy}
                                        onClick={() =>
                                          void handleGuestQuotationDecision(
                                            ord,
                                            latestRev.versionNumber,
                                            changeMode,
                                            changeNote,
                                          )
                                        }
                                        className={btnGold}
                                      >
                                        Submit
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setChangeOrderId(null)}
                                        className={btnGhost}
                                      >
                                        Cancel
                                      </button>
                                    </div>
                                  </div>
                                )}
                              </div>
                            )}
                          </div>
                        )}

                        {ord.dispatches.length > 0 && (
                          <div className="rounded-lg border border-teal-500/30 bg-teal-500/5 px-3 py-2 text-[11px] text-teal-200 flex items-center gap-2">
                            <Truck className="h-3.5 w-3.5 shrink-0" />
                            <span>
                              Dispatch {ord.dispatches[0]!.dispatchNumber}:{" "}
                              {ord.dispatches[0]!.status}
                              {ord.dispatches[0]!.lrNumber
                                ? ` · LR ${ord.dispatches[0]!.lrNumber}`
                                : ""}
                            </span>
                          </div>
                        )}
                      </article>
                    );
                  })}

                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-4 text-xs">
                    <a href="/track" className={btnGhost}>
                      Track Another Order via OTP
                    </a>
                    <button
                      type="button"
                      onClick={() => setShowOptionalAuth((v) => !v)}
                      className="text-primary hover:underline cursor-pointer"
                    >
                      {showOptionalAuth
                        ? "Hide Optional Buyer Account"
                        : "Have a Buyer Account? Sign in / Register"}
                    </button>
                  </div>
                </div>
              ) : null}

              {(!guestVerified || guestOrders.length === 0 || showOptionalAuth) && (
                <div className="mx-auto max-w-md space-y-4 py-1">
                  {/* Compact Guest Order Tracking section */}
                  {(!guestVerified || guestOrders.length === 0) && (
                    <div className="flex flex-col gap-2 rounded-lg border border-primary/30 bg-primary/5 px-3 py-2.5 sm:flex-row sm:items-center sm:justify-between">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-foreground">Track a Guest Order</p>
                        <p className="text-[11px] leading-snug text-muted-foreground/80">
                          Order Reference + Email OTP
                        </p>
                      </div>
                      <a href="/track" className={`${btnGold} shrink-0 text-center`}>
                        Track Order
                      </a>
                    </div>
                  )}

                  {/* Buyer Account heading + concise subtitle */}
                  <div>
                    <h3 className="text-base font-semibold text-foreground">Buyer Account</h3>
                    <p className="mt-0.5 text-[11px] leading-snug text-muted-foreground/80">
                      Email OTP sign-in — order updates &amp; quotations are emailed to you.
                    </p>
                  </div>

                  <div className="grid grid-cols-2 gap-1 rounded-lg border border-border bg-background p-1 text-xs font-medium">
                    <button
                      type="button"
                      onClick={() => {
                        setError("");
                        setNotice("");
                        setAuthMode("signin");
                        setAuthOtpStage("input");
                        setAuthOtpMeta(null);
                      }}
                      className={`rounded-md py-2 transition cursor-pointer ${
                        authMode === "signin"
                          ? "bg-primary text-primary-foreground"
                          : "text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      Sign In
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setError("");
                        setNotice("");
                        setAuthMode("signup");
                        setAuthOtpStage("input");
                        setAuthOtpMeta(null);
                      }}
                      className={`rounded-md py-2 transition cursor-pointer ${
                        authMode === "signup"
                          ? "bg-primary text-primary-foreground"
                          : "text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      Create Account
                    </button>
                  </div>

                  {error && (
                    <p
                      role="alert"
                      className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive"
                    >
                      {error}
                    </p>
                  )}

                  {authMode === "signin" ? (
                    authOtpStage === "input" ? (
                      <form onSubmit={handleRequestAuthOtp} className="space-y-3">
                        <label className="block text-xs text-muted-foreground">
                          Email Address *
                          <input
                            name="email"
                            type="email"
                            required
                            autoComplete="email"
                            value={authEmail}
                            onChange={(e) => setAuthEmail(e.target.value)}
                            placeholder="procurement@company.com"
                            className={fieldCls}
                          />
                        </label>
                        <button type="submit" disabled={busy} className={`${btnGold} w-full`}>
                          {busy ? "Sending Email OTP…" : "Send Email Login OTP"}
                        </button>
                      </form>
                    ) : (
                      <form onSubmit={handleVerifyAuthOtp} className="space-y-3">
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="text-muted-foreground">
                            Code for{" "}
                            <strong className="text-foreground break-all">
                              {authOtpMeta?.maskedEmail || authEmail}
                            </strong>
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              setAuthOtpStage("input");
                              setError("");
                            }}
                            className="shrink-0 text-primary hover:underline cursor-pointer"
                          >
                            Change email
                          </button>
                        </div>

                        {authOtpMeta?.deliveredViaProvider ? (
                          <div className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-2 text-[11px] text-emerald-300">
                            Code emailed to {authOtpMeta.maskedEmail} (valid 10 min).
                          </div>
                        ) : (
                          <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-2.5 py-2 text-[11px] text-amber-300 space-y-1">
                            <p>Live email delivery is not configured on this local server.</p>
                            {import.meta.env.DEV && authOtpMeta?.devPreviewOtp && (
                              <p>
                                Local verification code:{" "}
                                <strong className="font-mono text-primary">
                                  {authOtpMeta.devPreviewOtp}
                                </strong>
                              </p>
                            )}
                          </div>
                        )}

                        <label className="block text-xs text-muted-foreground">
                          6-Digit Email OTP *
                          <input
                            required
                            inputMode="numeric"
                            maxLength={6}
                            autoComplete="one-time-code"
                            value={authOtpCode}
                            onChange={(e) =>
                              setAuthOtpCode(e.target.value.replace(/\D/g, "").slice(0, 6))
                            }
                            placeholder="Enter 6-digit code"
                            className={`${fieldCls} text-center font-mono text-base tracking-[0.35em]`}
                          />
                        </label>
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="submit"
                            disabled={busy || authOtpCode.length !== 6}
                            className={`${btnGold} flex-1`}
                          >
                            {busy ? "Verifying…" : "Verify & Sign In"}
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={(e) => void handleRequestAuthOtp(e as unknown as FormEvent)}
                            className={btnGhost}
                          >
                            Resend OTP
                          </button>
                        </div>
                      </form>
                    )
                  ) : authOtpStage === "input" ? (
                    <form onSubmit={handleRequestAuthOtp} className="space-y-3">
                      <label className="block text-xs text-muted-foreground">
                        Business / Company Name *
                        <input
                          name="businessName"
                          required
                          value={signUpDetails.businessName}
                          onChange={(e) =>
                            setSignUpDetails((d) => ({ ...d, businessName: e.target.value }))
                          }
                          placeholder="e.g. Sharma Foods Pvt. Ltd."
                          className={fieldCls}
                        />
                      </label>
                      <label className="block text-xs text-muted-foreground">
                        Full Name *
                        <input
                          name="contactPerson"
                          required
                          value={signUpDetails.contactPerson}
                          onChange={(e) =>
                            setSignUpDetails((d) => ({ ...d, contactPerson: e.target.value }))
                          }
                          placeholder="Your name"
                          className={fieldCls}
                        />
                      </label>
                      <label className="block text-xs text-muted-foreground">
                        Email Address *
                        <input
                          name="email"
                          type="email"
                          required
                          autoComplete="email"
                          value={authEmail}
                          onChange={(e) => setAuthEmail(e.target.value)}
                          placeholder="you@company.com"
                          className={fieldCls}
                        />
                      </label>
                      <details className="rounded-lg border border-border bg-background/40 px-3 py-2 text-xs">
                        <summary className="cursor-pointer font-medium text-muted-foreground hover:text-foreground">
                          Optional: Phone &amp; GSTIN
                        </summary>
                        <div className="mt-2.5 grid gap-2.5 sm:grid-cols-2">
                          <label className="block text-xs text-muted-foreground">
                            Phone (optional)
                            <input
                              name="phone"
                              type="tel"
                              value={signUpDetails.phone}
                              onChange={(e) =>
                                setSignUpDetails((d) => ({ ...d, phone: e.target.value }))
                              }
                              placeholder="10-digit mobile"
                              className={fieldCls}
                            />
                          </label>
                          <label className="block text-xs text-muted-foreground">
                            GSTIN (optional)
                            <input
                              name="gstin"
                              maxLength={15}
                              value={signUpDetails.gstin}
                              onChange={(e) =>
                                setSignUpDetails((d) => ({ ...d, gstin: e.target.value.toUpperCase() }))
                              }
                              placeholder="15-character GSTIN"
                              className={`${fieldCls} font-mono uppercase`}
                            />
                          </label>
                        </div>
                      </details>
                      <button type="submit" disabled={busy} className={`${btnGold} w-full`}>
                        {busy ? "Sending OTP…" : "Send OTP"}
                      </button>
                    </form>
                  ) : (
                    <form onSubmit={handleVerifyAuthOtp} className="space-y-3">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="text-muted-foreground">
                          Verify{" "}
                          <strong className="text-foreground break-all">
                            {authOtpMeta?.maskedEmail || authEmail}
                          </strong>
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setAuthOtpStage("input");
                            setError("");
                          }}
                          className="shrink-0 text-primary hover:underline cursor-pointer"
                        >
                          Edit details
                        </button>
                      </div>

                      {authOtpMeta?.deliveredViaProvider ? (
                        <div className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-2 text-[11px] text-emerald-300">
                          Code emailed to {authOtpMeta.maskedEmail}. Enter it below to finish.
                        </div>
                      ) : (
                        <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-2.5 py-2 text-[11px] text-amber-300 space-y-1">
                          <p>Live email delivery is not configured on this local server.</p>
                          {import.meta.env.DEV && authOtpMeta?.devPreviewOtp && (
                            <p>
                              Local verification code:{" "}
                              <strong className="font-mono text-primary">
                                {authOtpMeta.devPreviewOtp}
                              </strong>
                            </p>
                          )}
                        </div>
                      )}

                      <label className="block text-xs text-muted-foreground">
                        6-Digit Email OTP *
                        <input
                          required
                          inputMode="numeric"
                          maxLength={6}
                          autoComplete="one-time-code"
                          value={authOtpCode}
                          onChange={(e) =>
                            setAuthOtpCode(e.target.value.replace(/\D/g, "").slice(0, 6))
                          }
                          placeholder="Enter 6-digit code"
                          className={`${fieldCls} text-center font-mono text-base tracking-[0.35em]`}
                        />
                      </label>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="submit"
                          disabled={busy || authOtpCode.length !== 6}
                          className={`${btnGold} flex-1`}
                        >
                          {busy ? "Creating Account…" : "Verify Email & Create Account"}
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={(e) => void handleRequestAuthOtp(e as unknown as FormEvent)}
                          className={btnGhost}
                        >
                          Resend OTP
                        </button>
                      </div>
                    </form>
                  )}
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-3.5">
              {/* My Orders mode: ONLY two main sections (My Orders + Help & Support) */}
              {mode === "orders" && (
                <nav
                  aria-label="My Orders navigation"
                  className="grid grid-cols-2 gap-1 rounded-xl border border-border bg-background p-1 text-xs font-medium"
                >
                  <button
                    type="button"
                    onClick={() => {
                      setActiveTab("orders");
                      setError("");
                      setNotice("");
                    }}
                    className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-2 py-2 transition cursor-pointer ${
                      activeTab === "orders"
                        ? "bg-primary text-primary-foreground"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    <Package className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">My Orders</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveTab("support");
                      setError("");
                      setNotice("");
                    }}
                    className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-2 py-2 transition cursor-pointer ${
                      activeTab === "support"
                        ? "bg-primary text-primary-foreground"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    <HelpCircle className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">Help &amp; Support</span>
                  </button>
                </nav>
              )}

              {error && (
                <p
                  role="alert"
                  className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive"
                >
                  {error}
                </p>
              )}
              {notice && (
                <p
                  role="status"
                  className="flex items-center gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-300"
                >
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                  <span>{notice}</span>
                </p>
              )}

              {/* SECTION 1 (MY ORDERS MODE): ORDERS & QUOTATION APPROVALS */}
              {mode === "orders" && activeTab === "orders" && (
                <div className="space-y-3">
                  <h3 className="text-sm font-semibold text-foreground">Your Orders</h3>
                  {loadingOrders ? (
                    <p className="py-8 text-center text-sm text-muted-foreground">
                      Loading your orders…
                    </p>
                  ) : orders.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-border py-8 px-4 text-center">
                      <p className="text-sm font-medium text-foreground">No orders yet</p>
                      <p className="mx-auto mt-1 max-w-xs text-xs text-muted-foreground">
                        Add products to your cart to place a bulk order, or expand Link Guest Orders
                        above.
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {orders.map((order) => {
                        const revs = order.revisions ?? [];
                        const msgs = order.messages ?? [];
                        const latestRev = revs[0] ?? null;
                        const olderRevs = revs.slice(1);
                        const awaitingQuotationAction =
                          order.status === "Awaiting Customer Confirmation";
                        const isHighlighted = Boolean(
                          initialOrderRef &&
                            order.orderNumber.toLowerCase() === initialOrderRef.toLowerCase(),
                        );
                        const isManuallyCollapsed = collapsedOrderIds.includes(order.id);
                        const isExpanded =
                          expandedOrderId === order.id ||
                          (!isManuallyCollapsed && (isHighlighted || awaitingQuotationAction));
                        const toggleOrderAccordion = () => {
                          if (isExpanded) {
                            setExpandedOrderId((cur) => (cur === order.id ? null : cur));
                            if (isHighlighted || awaitingQuotationAction) {
                              setCollapsedOrderIds((prev) =>
                                prev.includes(order.id) ? prev : [...prev, order.id],
                              );
                            }
                          } else {
                            setCollapsedOrderIds((prev) => prev.filter((id) => id !== order.id));
                            setExpandedOrderId(order.id);
                          }
                        };
                        const collapseOrderAccordion = () => {
                          setExpandedOrderId((cur) => (cur === order.id ? null : cur));
                          if (isHighlighted || awaitingQuotationAction) {
                            setCollapsedOrderIds((prev) =>
                              prev.includes(order.id) ? prev : [...prev, order.id],
                            );
                          }
                        };
                        const primaryItem = order.items[0];
                        const extraItemsCount = Math.max(0, order.items.length - 1);

                        const canCancel = CANCELLABLE_ORDER_STATUSES.has(order.status);
                        const canReorder = Boolean(
                          onReorder &&
                            order.items.length > 0 &&
                            REORDERABLE_ORDER_STATUSES.has(order.status),
                        );
                        const messagesOpen = openMessagesOrderId === order.id;

                        return (
                          <article
                            key={order.id}
                            className={`rounded-xl border bg-background/60 p-2.5 sm:p-3 space-y-2 transition ${
                              isExpanded
                                ? "border-primary/70"
                                : isHighlighted
                                  ? "border-primary ring-2 ring-primary/50"
                                  : "border-border hover:border-primary/40"
                            }`}
                          >
                            <div
                              onClick={toggleOrderAccordion}
                              className="w-full text-left cursor-pointer"
                            >
                              <div className="flex items-start justify-between gap-2">
                                <div className="min-w-0 flex-1">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <p className="font-mono text-sm font-semibold text-primary">
                                      {order.orderNumber}
                                    </p>
                                    <span
                                      className={`rounded-full border px-2 py-0.5 text-[11px] font-medium ${
                                        STATUS_BADGE_MAP[order.status] ??
                                        "border-border bg-card text-foreground"
                                      }`}
                                    >
                                      {order.status}
                                    </span>
                                  </div>
                                  {primaryItem && (
                                    <p className="mt-0.5 text-sm sm:text-[15px] font-medium text-foreground leading-snug">
                                      {primaryItem.productName}{" "}
                                      <span className="font-normal text-foreground/90">
                                        ({formatQty(primaryItem.quantity)} {primaryItem.unit})
                                      </span>
                                      {extraItemsCount > 0 ? (
                                        <span className="text-xs text-muted-foreground">
                                          {" "}
                                          + {extraItemsCount} more
                                        </span>
                                      ) : null}
                                    </p>
                                  )}
                                  <p className="mt-0.5 text-[11px] text-muted-foreground/80">
                                    {formatDateIN(order.createdAt)}
                                    {order.pricingConfirmed && order.totalPaise > 0 ? (
                                      <>
                                        {" · "}
                                        <span className="text-xs font-semibold text-foreground tabular-nums">
                                          {formatINR(order.totalPaise)}
                                        </span>
                                      </>
                                    ) : (
                                      " · Quote pending"
                                    )}
                                    {order.paymentStatus && order.paymentStatus !== "Unpaid"
                                      ? ` · ${order.paymentStatus}`
                                      : ""}
                                  </p>
                                </div>
                                <button
                                  type="button"
                                  aria-expanded={isExpanded}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    toggleOrderAccordion();
                                  }}
                                  className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-border px-2 py-1 text-[11px] font-medium text-muted-foreground hover:border-primary hover:text-foreground cursor-pointer"
                                >
                                  {isExpanded ? "Close" : "View Details"}
                                  <ChevronDown
                                    className={`h-3.5 w-3.5 transition-transform duration-200 ${
                                      isExpanded ? "rotate-180 text-primary" : ""
                                    }`}
                                  />
                                </button>
                              </div>
                            </div>

                            <OrderProgressTracker status={order.status} />

                            {isExpanded && (
                              <div className="space-y-2 border-t border-border/70 pt-2">
                                <div className="flex items-center justify-between gap-2">
                                  <span className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                                    Order Details
                                  </span>
                                  <button
                                    type="button"
                                    onClick={collapseOrderAccordion}
                                    className="inline-flex items-center gap-1 rounded-md border border-border px-2 py-0.5 text-[11px] font-medium text-muted-foreground hover:border-primary hover:text-foreground cursor-pointer"
                                  >
                                    <X className="h-3 w-3" />
                                    Back / Close
                                  </button>
                                </div>

                                {/* Requested Products */}
                                <div className="divide-y divide-border rounded-lg border border-border bg-card/70">
                                  {order.items.map((item) => (
                                    <div
                                      key={item.id}
                                      className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5 text-xs"
                                    >
                                      <div className="min-w-0">
                                        <p className="font-medium text-foreground">
                                          {item.productName}
                                        </p>
                                        {item.packaging && (
                                          <p className="text-[11px] text-muted-foreground/80">
                                            {item.packaging}
                                          </p>
                                        )}
                                      </div>
                                      <div className="text-right tabular-nums">
                                        <p className="font-medium text-foreground">
                                          {formatQty(item.quantity)} {item.unit}
                                        </p>
                                        {order.pricingConfirmed && item.unitPricePaise > 0 && (
                                          <p className="text-[11px] text-muted-foreground/80">
                                            {formatINR(item.unitPricePaise)}/{item.unit} ={" "}
                                            <strong className="text-foreground">
                                              {formatINR(item.lineTotalPaise)}
                                            </strong>
                                          </p>
                                        )}
                                      </div>
                                    </div>
                                  ))}
                                </div>

                                {/* Versioned Quotation Panel (only when quoted or priced) */}
                                {latestRev ? (
                                  <div className="rounded-lg border border-primary/30 bg-primary/5 p-2.5 text-xs space-y-1.5">
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                      <span className="font-semibold text-primary">
                                        Formal Quotation v{latestRev.versionNumber}
                                      </span>
                                      <span
                                        className={`rounded-full border px-2 py-0.5 text-[10px] font-medium ${
                                          REV_BADGE[latestRev.status] ??
                                          "border-border text-muted-foreground"
                                        }`}
                                      >
                                        {latestRev.status}
                                      </span>
                                    </div>
                                    <div className="space-y-0.5 text-[11px] text-muted-foreground">
                                      <div className="flex justify-between">
                                        <span>Goods Subtotal</span>
                                        <span className="tabular-nums">
                                          {formatINR(latestRev.subtotalPaise)}
                                        </span>
                                      </div>
                                      {latestRev.packagingPaise > 0 && (
                                        <div className="flex justify-between">
                                          <span>Packaging</span>
                                          <span className="tabular-nums">
                                            {formatINR(latestRev.packagingPaise)}
                                          </span>
                                        </div>
                                      )}
                                      {latestRev.otherChargesPaise > 0 && (
                                        <div className="flex justify-between">
                                          <span>Other Charges</span>
                                          <span className="tabular-nums">
                                            {formatINR(latestRev.otherChargesPaise)}
                                          </span>
                                        </div>
                                      )}
                                      {latestRev.discountPaise > 0 && (
                                        <div className="flex justify-between text-emerald-400">
                                          <span>Discount</span>
                                          <span className="tabular-nums">
                                            −{formatINR(latestRev.discountPaise)}
                                          </span>
                                        </div>
                                      )}
                                      <div className="flex justify-between">
                                        <span>GST</span>
                                        <span className="tabular-nums">
                                          {formatINR(latestRev.taxPaise)}
                                        </span>
                                      </div>
                                      <div className="flex justify-between">
                                        <span>Freight</span>
                                        <span className="tabular-nums">
                                          {formatINR(latestRev.freightPaise)}
                                        </span>
                                      </div>
                                      <div className="flex justify-between border-t border-border pt-1 text-sm font-semibold text-foreground">
                                        <span>Quotation Total (v{latestRev.versionNumber})</span>
                                        <span className="tabular-nums text-primary">
                                          {formatINR(latestRev.totalPaise)}
                                        </span>
                                      </div>
                                    </div>

                                    {latestRev.notes && (
                                      <p className="text-[11px] text-muted-foreground/80">
                                        <strong className="text-foreground">Mill Notes:</strong>{" "}
                                        {latestRev.notes}
                                      </p>
                                    )}

                                    {awaitingQuotationAction && latestRev.status === "Sent" && (
                                      <div className="space-y-2 border-t border-primary/20 pt-2">
                                        <div className="flex flex-wrap gap-1.5">
                                          <button
                                            type="button"
                                            disabled={busy}
                                            onClick={() =>
                                              void handleQuotationDecision(
                                                order,
                                                latestRev.versionNumber,
                                                "accept",
                                              )
                                            }
                                            className={btnGold}
                                          >
                                            <CheckCircle2 className="h-3.5 w-3.5" />
                                            Accept Quotation (v{latestRev.versionNumber})
                                          </button>
                                          <button
                                            type="button"
                                            disabled={busy}
                                            onClick={() => {
                                              setChangeOrderId(order.id);
                                              setChangeMode("request_changes");
                                              setChangeNote("");
                                            }}
                                            className="rounded-lg border border-amber-500/50 bg-amber-500/10 px-2.5 py-1.5 text-xs font-medium text-amber-300 cursor-pointer"
                                          >
                                            Request Changes
                                          </button>
                                          <button
                                            type="button"
                                            disabled={busy}
                                            onClick={() => {
                                              setChangeOrderId(order.id);
                                              setChangeMode("reject");
                                              setChangeNote("");
                                            }}
                                            className="inline-flex items-center gap-1 rounded-lg border border-rose-500/40 bg-rose-500/10 px-2.5 py-1.5 text-xs font-medium text-rose-300 cursor-pointer"
                                          >
                                            <XCircle className="h-3.5 w-3.5" />
                                            Reject
                                          </button>
                                        </div>

                                        {changeOrderId === order.id && (
                                          <div className="rounded-lg border border-border bg-card p-2.5 space-y-2">
                                            <textarea
                                              rows={2}
                                              value={changeNote}
                                              onChange={(e) => setChangeNote(e.target.value)}
                                              placeholder={
                                                changeMode === "request_changes"
                                                  ? "Describe the changes requested…"
                                                  : "Reason for rejecting (optional)…"
                                              }
                                              className="w-full rounded-lg border border-input bg-background px-2.5 py-1.5 text-xs text-foreground outline-none focus:border-primary"
                                            />
                                            <div className="flex gap-2">
                                              <button
                                                type="button"
                                                disabled={
                                                  busy ||
                                                  (changeMode === "request_changes" &&
                                                    changeNote.trim().length < 3)
                                                }
                                                onClick={() =>
                                                  void handleQuotationDecision(
                                                    order,
                                                    latestRev.versionNumber,
                                                    changeMode,
                                                    changeNote,
                                                  )
                                                }
                                                className={btnGold}
                                              >
                                                Submit
                                              </button>
                                              <button
                                                type="button"
                                                onClick={() => setChangeOrderId(null)}
                                                className={btnGhost}
                                              >
                                                Cancel
                                              </button>
                                            </div>
                                          </div>
                                        )}
                                      </div>
                                    )}

                                    {olderRevs.length > 0 && (
                                      <div className="border-t border-border/60 pt-1.5 space-y-0.5">
                                        <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground/80">
                                          Earlier Revisions ({olderRevs.length})
                                        </p>
                                        {olderRevs.map((rev) => (
                                          <div
                                            key={rev.id}
                                            className="flex items-center justify-between text-[11px] text-muted-foreground/80"
                                          >
                                            <span>
                                              v{rev.versionNumber} · {formatDateIN(rev.createdAt)} ·{" "}
                                              {formatINR(rev.totalPaise)}
                                            </span>
                                            <span>{rev.status}</span>
                                          </div>
                                        ))}
                                      </div>
                                    )}
                                  </div>
                                ) : order.pricingConfirmed ? (
                                  <div className="rounded-lg border border-primary/25 bg-primary/5 px-2.5 py-2 text-xs space-y-1">
                                    <div className="flex justify-between font-semibold text-foreground">
                                      <span>Confirmed Total</span>
                                      <span className="tabular-nums text-primary">
                                        {formatINR(order.totalPaise)}
                                      </span>
                                    </div>
                                    {awaitingQuotationAction && (
                                      <button
                                        type="button"
                                        disabled={busy}
                                        onClick={() => void handleLegacyConfirm(order.id)}
                                        className={`${btnGold} mt-1.5 w-full`}
                                      >
                                        Confirm Order
                                      </button>
                                    )}
                                  </div>
                                ) : null}

                                {/* Short Delivery Location only */}
                                {order.deliveryAddress && (
                                  <p className="truncate text-[11px] text-muted-foreground/80">
                                    <span className="font-medium text-foreground/90">
                                      Delivery:
                                    </span>{" "}
                                    {formatCompactAddress(order.deliveryAddress)}
                                  </p>
                                )}

                                {/* Dispatch updates */}
                                {order.dispatches.length > 0 && (
                                  <div className="space-y-0.5 rounded-lg border border-border bg-card/70 px-2.5 py-1.5 text-[11px]">
                                    <p className="flex items-center gap-1 font-medium text-foreground">
                                      <Truck className="h-3 w-3 text-primary" /> Dispatch
                                    </p>
                                    {order.dispatches.map((d) => (
                                      <p key={d.id} className="text-muted-foreground">
                                        <span className="font-mono text-foreground">
                                          {d.dispatchNumber}
                                        </span>{" "}
                                        · {d.status}
                                        {d.transporterName ? ` · ${d.transporterName}` : ""}
                                        {d.lrNumber ? ` · LR ${d.lrNumber}` : ""}
                                      </p>
                                    ))}
                                  </div>
                                )}

                                {/* Compact Action Row (Messages, conditional Reorder, conditional Cancel Order) */}
                                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-2">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <button
                                      type="button"
                                      aria-expanded={messagesOpen}
                                      onClick={() =>
                                        setOpenMessagesOrderId((cur) =>
                                          cur === order.id ? null : order.id,
                                        )
                                      }
                                      className={btnGhost}
                                    >
                                      <MessageSquare className="h-3.5 w-3.5 text-primary" />
                                      Messages{msgs.length > 0 ? ` (${msgs.length})` : ""}
                                    </button>
                                    {canReorder && onReorder && (
                                      <button
                                        type="button"
                                        onClick={() => onReorder(order)}
                                        className={btnGhost}
                                      >
                                        <RotateCcw className="h-3.5 w-3.5 text-primary" />
                                        Reorder
                                      </button>
                                    )}
                                  </div>
                                  {canCancel && (
                                    <button
                                      type="button"
                                      disabled={busy}
                                      onClick={() =>
                                        setConfirmCancelOrderId((cur) =>
                                          cur === order.id ? null : order.id,
                                        )
                                      }
                                      className="inline-flex items-center justify-center rounded-lg border border-rose-500/40 px-2.5 py-1.5 text-xs font-medium text-rose-300 transition hover:bg-rose-500/10 disabled:opacity-50 cursor-pointer"
                                    >
                                      Cancel Order
                                    </button>
                                  )}
                                </div>

                                {/* Inline Cancel Confirmation */}
                                {confirmCancelOrderId === order.id && canCancel && (
                                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-rose-500/35 bg-rose-500/10 px-2.5 py-2 text-xs">
                                    <span className="text-rose-200">
                                      Cancel order {order.orderNumber}?
                                    </span>
                                    <div className="flex items-center gap-1.5">
                                      <button
                                        type="button"
                                        disabled={busy}
                                        onClick={() => void handleCancelOrder(order)}
                                        className="rounded-md bg-rose-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-rose-500 disabled:opacity-50 cursor-pointer"
                                      >
                                        {busy ? "Cancelling…" : "Confirm Cancel"}
                                      </button>
                                      <button
                                        type="button"
                                        disabled={busy}
                                        onClick={() => setConfirmCancelOrderId(null)}
                                        className={btnGhost}
                                      >
                                        Keep Order
                                      </button>
                                    </div>
                                  </div>
                                )}

                                {/* On-demand Messages Panel */}
                                {messagesOpen && (
                                  <div className="space-y-1.5 rounded-lg border border-border bg-card/50 p-2.5">
                                    {msgs.length > 0 && (
                                      <div className="space-y-1">
                                        {msgs.slice(-4).map((m) => (
                                          <div
                                            key={m.id}
                                            className="rounded border border-border/70 bg-background/70 px-2.5 py-1 text-[11px]"
                                          >
                                            <span className="font-semibold text-foreground">
                                              {m.senderRole === "admin" ? "Prime Fresh" : "You"}:
                                            </span>{" "}
                                            <span className="text-muted-foreground">{m.body}</span>
                                          </div>
                                        ))}
                                      </div>
                                    )}
                                    <div className="flex gap-1.5">
                                      <input
                                        type="text"
                                        value={messageDrafts[order.id] ?? ""}
                                        onChange={(e) =>
                                          setMessageDrafts((prev) => ({
                                            ...prev,
                                            [order.id]: e.target.value,
                                          }))
                                        }
                                        placeholder="Message Prime Fresh…"
                                        className="flex-1 min-w-0 rounded-lg border border-input bg-background px-2.5 py-1.5 text-xs text-foreground outline-none focus:border-primary"
                                      />
                                      <button
                                        type="button"
                                        aria-label="Send message"
                                        disabled={busy || !(messageDrafts[order.id] ?? "").trim()}
                                        onClick={() => void handleSendOrderMessage(order.id)}
                                        className={btnGhost}
                                      >
                                        <Send className="h-3.5 w-3.5" />
                                      </button>
                                    </div>
                                  </div>
                                )}
                              </div>
                            )}
                          </article>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {/* ACCOUNT MODE (opened from upper-left Account icon): MINIMAL MY ACCOUNT */}
              {mode === "account" && (
                <div className="space-y-3">
                  {/* 1. Compact Profile Card (no duplicate pencil button, no separate Account Info accordion) */}
                  <div className="flex items-center gap-3 rounded-xl border border-border/70 bg-background/60 px-3.5 py-3">
                    <div
                      aria-hidden="true"
                      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-primary/35 bg-primary/15 text-xs font-semibold text-primary"
                    >
                      {getInitials(customer.contactPerson || customer.businessName)}
                    </div>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-foreground">
                        {customer.contactPerson || customer.businessName}
                      </p>
                      <p className="truncate text-xs text-muted-foreground">
                        {customer.email}
                      </p>
                    </div>
                  </div>

                  {!editingAccount ? (
                    <>
                      {/* 3. Compact Business Details (only populated fields, GSTIN only if provided) */}
                      <div className="rounded-xl border border-border/70 bg-background/50 px-3.5 py-3 space-y-2">
                        <p className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground/75">
                          Business Details
                        </p>
                        <dl className="grid gap-y-2 gap-x-4 text-xs sm:grid-cols-2">
                          {customer.businessName && (
                            <div>
                              <dt className="text-[11px] text-muted-foreground/75">
                                Business / Company Name
                              </dt>
                              <dd className="font-medium text-foreground">
                                {customer.businessName}
                              </dd>
                            </div>
                          )}
                          {customer.contactPerson && (
                            <div>
                              <dt className="text-[11px] text-muted-foreground/75">
                                Contact Person
                              </dt>
                              <dd className="font-medium text-foreground">
                                {customer.contactPerson}
                              </dd>
                            </div>
                          )}
                          {customer.phone && (
                            <div>
                              <dt className="text-[11px] text-muted-foreground/75">
                                Mobile Number
                              </dt>
                              <dd className="font-medium text-foreground">{customer.phone}</dd>
                            </div>
                          )}
                          {customer.gstin && (
                            <div>
                              <dt className="text-[11px] text-muted-foreground/75">GSTIN</dt>
                              <dd className="font-mono font-medium text-foreground">
                                {customer.gstin}
                              </dd>
                            </div>
                          )}
                        </dl>
                      </div>

                      {/* 4. Compact Delivery Address (default address cleanly, no repeated DELIVERY/DEFAULT labels) */}
                      {(() => {
                        const shippingAddresses = addresses.filter(
                          (a) => a.addressType !== "billing",
                        );
                        const primaryAddress =
                          shippingAddresses.find((a) => a.isDefault) ??
                          shippingAddresses[0] ??
                          addresses.find((a) => a.isDefault) ??
                          addresses[0] ??
                          null;
                        const extraAddressCount = Math.max(0, addresses.length - 1);

                        return (
                          <div className="rounded-xl border border-border/70 bg-background/50 px-3.5 py-3 space-y-1.5">
                            <div className="flex items-center justify-between gap-2">
                              <p className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground/75">
                                Delivery Address
                              </p>
                              {extraAddressCount > 0 && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingAccount(true);
                                    setError("");
                                    setNotice("");
                                  }}
                                  className="text-[11px] font-medium text-primary hover:underline cursor-pointer"
                                >
                                  +{extraAddressCount} more · Manage
                                </button>
                              )}
                            </div>
                            {primaryAddress ? (
                              <p className="text-xs leading-relaxed text-foreground">
                                {formatCompactAddress(
                                  [
                                    primaryAddress.line1,
                                    primaryAddress.line2,
                                    primaryAddress.city,
                                    primaryAddress.state,
                                    primaryAddress.postalCode,
                                  ]
                                    .filter(Boolean)
                                    .join(", "),
                                )}
                              </p>
                            ) : (
                              <p className="text-xs text-muted-foreground">
                                No saved delivery address yet.
                              </p>
                            )}
                          </div>
                        );
                      })()}

                      {/* 5. Single Prominent Edit Details Button */}
                      <button
                        type="button"
                        onClick={() => {
                          setEditingAccount(true);
                          setError("");
                          setNotice("");
                        }}
                        className={`${btnGold} w-full`}
                      >
                        Edit Details
                      </button>

                      {/* Collapsible Link Guest Orders inside My Account */}
                      <div className="rounded-xl border border-border bg-background/50">
                        <button
                          type="button"
                          aria-expanded={linkSectionOpen}
                          onClick={() => setLinkSectionOpen((v) => !v)}
                          className="flex w-full items-center justify-between gap-2 px-3.5 py-2.5 text-left text-xs cursor-pointer"
                        >
                          <span className="font-medium text-foreground">Link Guest Orders</span>
                          <ChevronDown
                            className={`h-3.5 w-3.5 shrink-0 text-muted-foreground transition-transform ${
                              linkSectionOpen ? "rotate-180" : ""
                            }`}
                          />
                        </button>
                        {linkSectionOpen && (
                          <div className="border-t border-border/70 px-3.5 py-2.5 space-y-2.5">
                            <p className="text-[11px] text-muted-foreground/80">
                              Import previous guest orders via OTP.
                            </p>
                            {linkStage === "contact" ? (
                              <form onSubmit={handleRequestLinkOtp} className="space-y-2.5">
                                <div className="grid grid-cols-2 gap-1 rounded-lg border border-border bg-card p-1 text-xs font-medium">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setLinkBy("email");
                                      setError("");
                                    }}
                                    className={`rounded-md py-1.5 transition cursor-pointer ${
                                      linkBy === "email"
                                        ? "bg-primary text-primary-foreground"
                                        : "text-muted-foreground hover:text-foreground"
                                    }`}
                                  >
                                    By Email
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setLinkBy("phone");
                                      setError("");
                                    }}
                                    className={`rounded-md py-1.5 transition cursor-pointer ${
                                      linkBy === "phone"
                                        ? "bg-primary text-primary-foreground"
                                        : "text-muted-foreground hover:text-foreground"
                                    }`}
                                  >
                                    By Mobile (Legacy)
                                  </button>
                                </div>
                                {linkBy === "email" ? (
                                  <label className="block text-xs text-muted-foreground">
                                    Email Address *
                                    <input
                                      required
                                      type="email"
                                      value={linkEmail}
                                      onChange={(e) => setLinkEmail(e.target.value)}
                                      placeholder="orders@company.com"
                                      className={fieldCls}
                                    />
                                  </label>
                                ) : (
                                  <label className="block text-xs text-muted-foreground">
                                    Mobile Number *
                                    <input
                                      required
                                      type="tel"
                                      value={linkPhone}
                                      onChange={(e) => setLinkPhone(e.target.value)}
                                      placeholder="+91 98XXXXXXXX"
                                      className={fieldCls}
                                    />
                                  </label>
                                )}
                                <button type="submit" disabled={busy} className={btnGold}>
                                  {busy ? "Checking…" : "Send Verification OTP"}
                                </button>
                              </form>
                            ) : (
                              <form onSubmit={handleVerifyLinkOtp} className="space-y-2.5">
                                <p className="text-xs text-muted-foreground">
                                  Found{" "}
                                  <strong className="text-foreground">
                                    {linkOtpMeta?.linkableCount} guest order(s)
                                  </strong>{" "}
                                  for{" "}
                                  <strong className="text-foreground break-all">
                                    {linkOtpMeta?.maskedEmail || linkOtpMeta?.maskedPhone}
                                  </strong>
                                  .
                                </p>
                                <label className="block text-xs text-muted-foreground">
                                  6-Digit Verification OTP *
                                  <input
                                    required
                                    inputMode="numeric"
                                    maxLength={6}
                                    value={linkOtp}
                                    onChange={(e) =>
                                      setLinkOtp(e.target.value.replace(/\D/g, "").slice(0, 6))
                                    }
                                    placeholder="Enter 6-digit OTP"
                                    className={`${fieldCls} text-center font-mono tracking-[0.3em]`}
                                  />
                                </label>
                                <div className="flex flex-wrap gap-2">
                                  <button
                                    type="submit"
                                    disabled={busy || linkOtp.length !== 6}
                                    className={btnGold}
                                  >
                                    {busy ? "Linking…" : "Verify & Link Guest Orders"}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setLinkStage("contact")}
                                    className={btnGhost}
                                  >
                                    Back
                                  </button>
                                </div>
                              </form>
                            )}
                          </div>
                        )}
                      </div>
                    </>
                  ) : (
                    /* Unified Edit Details View (Business Details + Saved Delivery Addresses) */
                    <div className="space-y-3">
                      <form
                        onSubmit={handleUpdateProfile}
                        className="rounded-xl border border-border bg-background/60 p-3.5 space-y-3"
                      >
                        <div className="grid gap-2.5 sm:grid-cols-2">
                          <label className="text-xs text-muted-foreground sm:col-span-2">
                            Business Name *
                            <input
                              required
                              value={profileForm.businessName}
                              onChange={(e) =>
                                setProfileForm((f) => ({ ...f, businessName: e.target.value }))
                              }
                              className={fieldCls}
                            />
                          </label>
                          <label className="text-xs text-muted-foreground">
                            Contact Person *
                            <input
                              required
                              value={profileForm.contactPerson}
                              onChange={(e) =>
                                setProfileForm((f) => ({ ...f, contactPerson: e.target.value }))
                              }
                              className={fieldCls}
                            />
                          </label>
                          <label className="text-xs text-muted-foreground">
                            Mobile Number
                            <input
                              type="tel"
                              value={profileForm.phone}
                              onChange={(e) =>
                                setProfileForm((f) => ({ ...f, phone: e.target.value }))
                              }
                              className={fieldCls}
                            />
                          </label>
                          <label className="text-xs text-muted-foreground">
                            GSTIN (Optional)
                            <input
                              maxLength={15}
                              value={profileForm.gstin}
                              onChange={(e) =>
                                setProfileForm((f) => ({
                                  ...f,
                                  gstin: e.target.value.toUpperCase(),
                                }))
                              }
                              className={`${fieldCls} font-mono uppercase`}
                            />
                          </label>
                          <label className="text-xs text-muted-foreground">
                            Email
                            <input
                              disabled
                              value={customer.email}
                              className={`${fieldCls} opacity-60 cursor-not-allowed`}
                            />
                          </label>
                        </div>
                        <div className="flex flex-wrap gap-2">
                          <button type="submit" disabled={busy} className={btnGold}>
                            {busy ? "Saving…" : "Save Changes"}
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingAccount(false)}
                            className={btnGhost}
                          >
                            Cancel
                          </button>
                        </div>
                      </form>

                      {/* Saved Delivery Addresses Editor */}
                      <div className="rounded-xl border border-border bg-background/60 p-3.5 space-y-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-xs font-semibold text-foreground">
                            Saved Delivery Addresses
                          </p>
                          <button
                            type="button"
                            onClick={() => {
                              setShowAddrForm((v) => !v);
                              setAddrForm({
                                id: "",
                                addressType: "shipping",
                                line1: "",
                                line2: "",
                                city: "",
                                state: "",
                                postalCode: "",
                                isDefault: true,
                              });
                            }}
                            className={btnGhost}
                          >
                            <Plus className="h-3.5 w-3.5 text-primary" />
                            {showAddrForm ? "Close" : "Add Address"}
                          </button>
                        </div>

                        {showAddrForm && (
                          <form
                            onSubmit={handleSaveAddress}
                            className="rounded-lg border border-primary/30 bg-card/70 p-3 space-y-2.5"
                          >
                            <div className="grid gap-2 sm:grid-cols-2">
                              <label className="text-xs text-muted-foreground">
                                Type
                                <select
                                  value={addrForm.addressType}
                                  onChange={(e) =>
                                    setAddrForm((f) => ({
                                      ...f,
                                      addressType: e.target.value as "billing" | "shipping",
                                    }))
                                  }
                                  className={fieldCls}
                                >
                                  <option value="shipping">Delivery Address</option>
                                  <option value="billing">Billing Address</option>
                                </select>
                              </label>
                              <label className="text-xs text-muted-foreground">
                                PIN Code
                                <input
                                  type="text"
                                  maxLength={6}
                                  value={addrForm.postalCode}
                                  onChange={(e) =>
                                    setAddrForm((f) => ({
                                      ...f,
                                      postalCode: e.target.value.replace(/\D/g, "").slice(0, 6),
                                    }))
                                  }
                                  placeholder="6-digit PIN"
                                  className={fieldCls}
                                />
                              </label>
                              <label className="text-xs text-muted-foreground sm:col-span-2">
                                Address Line 1 *
                                <input
                                  required
                                  value={addrForm.line1}
                                  onChange={(e) =>
                                    setAddrForm((f) => ({ ...f, line1: e.target.value }))
                                  }
                                  placeholder="Plot / street, industrial area"
                                  className={fieldCls}
                                />
                              </label>
                              <label className="text-xs text-muted-foreground">
                                City
                                <input
                                  value={addrForm.city}
                                  onChange={(e) =>
                                    setAddrForm((f) => ({ ...f, city: e.target.value }))
                                  }
                                  placeholder="City"
                                  className={fieldCls}
                                />
                              </label>
                              <label className="text-xs text-muted-foreground">
                                State
                                <select
                                  value={addrForm.state}
                                  onChange={(e) =>
                                    setAddrForm((f) => ({ ...f, state: e.target.value }))
                                  }
                                  className={fieldCls}
                                >
                                  <option value="">Select state…</option>
                                  {INDIAN_STATES.map((st) => (
                                    <option key={st} value={st}>
                                      {st}
                                    </option>
                                  ))}
                                </select>
                              </label>
                            </div>
                            <label className="flex items-center gap-2 text-xs text-foreground cursor-pointer">
                              <input
                                type="checkbox"
                                checked={addrForm.isDefault}
                                onChange={(e) =>
                                  setAddrForm((f) => ({ ...f, isDefault: e.target.checked }))
                                }
                                className="accent-[var(--primary)]"
                              />
                              Set as default
                            </label>
                            <button type="submit" disabled={busy} className={btnGold}>
                              {busy ? "Saving…" : "Save Address"}
                            </button>
                          </form>
                        )}

                        {addresses.length === 0 ? (
                          <p className="text-[11px] text-muted-foreground/80">
                            No saved addresses yet.
                          </p>
                        ) : (
                          <div className="space-y-2">
                            {addresses.map((addr) => (
                              <div
                                key={addr.id}
                                className="flex items-start justify-between gap-2 rounded-lg border border-border bg-card/60 p-2.5 text-xs"
                              >
                                <div className="min-w-0">
                                  <span className="text-[10px] font-semibold uppercase text-primary">
                                    {addr.addressType === "billing" ? "Billing" : "Delivery"}
                                    {addr.isDefault ? " · Default" : ""}
                                  </span>
                                  <p className="mt-0.5 text-foreground">
                                    {formatCompactAddress(
                                      [
                                        addr.line1,
                                        addr.line2,
                                        addr.city,
                                        addr.state,
                                        addr.postalCode,
                                      ]
                                        .filter(Boolean)
                                        .join(", "),
                                    )}
                                  </p>
                                </div>
                                <button
                                  type="button"
                                  disabled={busy}
                                  aria-label="Delete address"
                                  onClick={() => void handleDeleteAddress(addr.id)}
                                  className="shrink-0 rounded-md p-1 text-muted-foreground hover:bg-destructive/10 hover:text-destructive cursor-pointer"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Logout at Bottom of Account Section with Confirmation Dialog */}
                  <div className="border-t border-border/70 pt-3">
                    {!confirmLogoutOpen ? (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => setConfirmLogoutOpen(true)}
                        className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-rose-500/40 px-3 py-2 text-xs font-medium text-rose-300 transition hover:bg-rose-500/10 disabled:opacity-50 cursor-pointer"
                      >
                        <LogOut className="h-3.5 w-3.5" />
                        Log Out
                      </button>
                    ) : (
                      <div
                        role="alertdialog"
                        aria-modal="false"
                        aria-labelledby="logout-confirm-title"
                        className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-3.5 space-y-2.5 text-xs"
                      >
                        <p id="logout-confirm-title" className="font-semibold text-foreground">
                          Do you want to log out?
                        </p>
                        <div className="flex gap-2">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleSignOut()}
                            className="flex-1 rounded-lg bg-rose-600 px-3 py-2 text-xs font-medium text-white hover:bg-rose-500 disabled:opacity-50 cursor-pointer"
                          >
                            {busy ? "Logging out…" : "Yes"}
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => setConfirmLogoutOpen(false)}
                            className={`${btnGhost} flex-1`}
                          >
                            No
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* SECTION 2 (MY ORDERS MODE): HELP & SUPPORT */}
              {mode === "orders" && activeTab === "support" && (
                <div className="rounded-xl border border-border bg-background/60 p-4 space-y-3 text-xs">
                  <h3 className="text-sm font-semibold text-foreground">Help &amp; Support</h3>
                  <p className="text-muted-foreground">
                    Need help with an order, quotation, or delivery? Reach our team directly.
                  </p>
                  <div className="space-y-2">
                    {supportContact?.email && (
                      <div className="flex items-center justify-between rounded-lg border border-border/70 bg-card/60 px-3 py-2">
                        <span className="text-muted-foreground">Email Support</span>
                        <a
                          href={`mailto:${supportContact.email}`}
                          className="font-medium text-primary hover:underline"
                        >
                          {supportContact.email}
                        </a>
                      </div>
                    )}
                    {supportContact?.phone && (
                      <div className="flex items-center justify-between rounded-lg border border-border/70 bg-card/60 px-3 py-2">
                        <span className="text-muted-foreground">Phone Support</span>
                        <a
                          href={supportContact.phoneHref || `tel:${supportContact.phone}`}
                          className="font-medium text-foreground hover:text-primary"
                        >
                          {supportContact.phone}
                        </a>
                      </div>
                    )}
                    <div className="flex items-center justify-between rounded-lg border border-border/70 bg-card/60 px-3 py-2">
                      <span className="text-muted-foreground">Guest Order Tracking</span>
                      <a href="/track" className="font-medium text-primary hover:underline">
                        Track Order →
                      </a>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}
