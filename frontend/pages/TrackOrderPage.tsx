import { useCallback, useEffect, useState } from "react";
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  ChevronDown,
  Download,
  FileText,
  KeyRound,
  Link2,
  Loader2,
  LogOut,
  MessageSquare,
  Package,
  RefreshCw,
  Send,
  ShieldCheck,
  Truck,
  XCircle,
} from "lucide-react";
import { useBusiness } from "@frontend/services/business-context";
import { formatDateIN, formatINR } from "@backend/models/types";
import type { TrackedOrderRecord } from "@backend/services/order-workflow.server";
import {
  addGuestOrderMessageFn,
  clearGuestTrackingSessionFn,
  downloadGuestOrderPdfFn,
  getCustomerAuthStateFn,
  getGuestTrackedOrdersFn,
  linkCurrentGuestSessionFn,
  requestBuyerAuthOtpFn,
  requestGuestOrderOtpFn,
  respondGuestOrderQuotationFn,
  verifyBuyerLoginOtpFn,
  verifyBuyerSignUpOtpFn,
  verifyGuestOrderOtpFn,
} from "@backend/routes/customer.routes";
import { OrderProgressTracker } from "@frontend/components/storefront/OrderProgressTracker";

const STATUS_BADGE: Record<string, string> = {
  "Request Received": "border-primary/40 bg-primary/10 text-primary",
  "Under Review": "border-sky-500/40 bg-sky-500/10 text-sky-400",
  "Price Confirmation Pending": "border-amber-500/40 bg-amber-500/10 text-amber-400",
  "Awaiting Customer Confirmation": "border-primary bg-primary/15 text-primary",
  Pending: "border-amber-500/40 bg-amber-500/10 text-amber-400",
  Confirmed: "border-emerald-500/40 bg-emerald-500/10 text-emerald-400",
  Processing: "border-sky-500/40 bg-sky-500/10 text-sky-400",
  "Ready for Dispatch": "border-indigo-500/40 bg-indigo-500/10 text-indigo-400",
  Dispatched: "border-violet-500/40 bg-violet-500/10 text-violet-400",
  Delivered: "border-emerald-500/50 bg-emerald-500/15 text-emerald-300",
  Cancelled: "border-destructive/40 bg-destructive/10 text-destructive",
};

const REV_BADGE: Record<string, string> = {
  Sent: "border-primary/50 bg-primary/15 text-primary",
  Accepted: "border-emerald-500/50 bg-emerald-500/15 text-emerald-400",
  "Changes Requested": "border-amber-500/50 bg-amber-500/15 text-amber-400",
  Rejected: "border-destructive/50 bg-destructive/15 text-destructive",
  Superseded: "border-border bg-muted/40 text-muted-foreground",
};

function normalizeAddress(addr: string | null | undefined): string {
  return (addr ?? "").trim().replace(/\s+/g, " ").toLowerCase();
}

function addressesDiffer(
  delivery: string | null | undefined,
  billing: string | null | undefined,
): boolean {
  const b = normalizeAddress(billing);
  if (!b) return false;
  return b !== normalizeAddress(delivery);
}

function formatOrderQuantity(items: TrackedOrderRecord["items"]): string {
  if (!items || items.length === 0) return "";
  const first = items[0]!;
  if (items.length === 1) {
    return `${first.quantity.toLocaleString("en-IN")} ${first.unit}`;
  }
  const sameUnit = items.every((i) => i.unit === first.unit);
  if (sameUnit) {
    const total = items.reduce((sum, i) => sum + i.quantity, 0);
    return `${total.toLocaleString("en-IN")} ${first.unit}`;
  }
  return `${items.length} items`;
}

export function TrackOrderPage() {
  const business = useBusiness();
  const [orderRef, setOrderRef] = useState("");
  const [lookupBy, setLookupBy] = useState<"email" | "phone">("email");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [otp, setOtp] = useState("");
  const [otpStage, setOtpStage] = useState<"lookup" | "verify">("lookup");
  const [otpMeta, setOtpMeta] = useState<{
    orderNumber: string;
    maskedEmail: string;
    maskedPhone: string;
    deliveredViaProvider: boolean;
    devPreviewOtp?: string | undefined;
    channels: { channel: string; status: string; errorMessage: string }[];
  } | null>(null);

  const [checkingSession, setCheckingSession] = useState(true);
  const [verified, setVerified] = useState(false);
  const [verifiedContact, setVerifiedContact] = useState("");
  const [orders, setOrders] = useState<TrackedOrderRecord[]>([]);
  const [downloadingPdfId, setDownloadingPdfId] = useState<string | null>(null);
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  // Quotation response state
  const [changeOrderId, setChangeOrderId] = useState<string | null>(null);
  const [changeMode, setChangeMode] = useState<"request_changes" | "reject">("request_changes");
  const [changeNote, setChangeNote] = useState("");
  const [respondingId, setRespondingId] = useState<string | null>(null);

  // Order message state
  const [messageDrafts, setMessageDrafts] = useState<Record<string, string>>({});
  const [sendingMsgId, setSendingMsgId] = useState<string | null>(null);

  // Optional account link state (Email OTP first!)
  const [linkPanelOpen, setLinkPanelOpen] = useState(false);
  const [linkMode, setLinkMode] = useState<"register" | "signin">("register");
  const [linkOtpStage, setLinkOtpStage] = useState<"details" | "otp">("details");
  const [linkOtpCode, setLinkOtpCode] = useState("");
  const [linkOtpMeta, setLinkOtpMeta] = useState<{
    maskedEmail: string;
    deliveredViaProvider: boolean;
    devPreviewOtp?: string | undefined;
  } | null>(null);
  const [signedInEmail, setSignedInEmail] = useState<string | null>(null);
  const [linkForm, setLinkForm] = useState({
    businessName: "",
    contactPerson: "",
    email: "",
    phone: "",
    gstin: "",
  });
  const [linkBusy, setLinkBusy] = useState(false);
  const [linkMsg, setLinkMsg] = useState("");
  const [linkErr, setLinkErr] = useState("");

  const loadTrackedOrders = useCallback(async (focusRef?: string) => {
    const res = await getGuestTrackedOrdersFn();
    if (res.ok && res.data.verified) {
      setVerified(true);
      setVerifiedContact(res.data.emailMasked || res.data.phoneMasked);
      setOrders(res.data.orders);
      if (res.data.orders.length > 0) {
        const refToFocus = focusRef?.trim().toLowerCase();
        const found = refToFocus
          ? res.data.orders.find((o) => o.orderNumber.toLowerCase() === refToFocus)
          : undefined;
        setSelectedOrderId((prev) => found?.id ?? prev ?? res.data.orders[0]!.id);
      }
    } else {
      setVerified(false);
      setOrders([]);
    }
  }, []);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const refParam = params.get("ref") ?? "";
    if (refParam) setOrderRef(refParam);

    Promise.all([
      loadTrackedOrders(refParam),
      getCustomerAuthStateFn().then((st) => {
        if (st.authenticated && st.customer) {
          setSignedInEmail(st.customer.email);
        }
      }),
    ])
      .catch(() => {})
      .finally(() => setCheckingSession(false));
  }, [loadTrackedOrders]);

  async function handleRequestOtp(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setNotice("");
    setBusy(true);
    try {
      const payload =
        lookupBy === "email"
          ? { orderNumber: orderRef.trim(), email: email.trim() }
          : { orderNumber: orderRef.trim(), phone: phone.trim() };
      const res = await requestGuestOrderOtpFn({
        data: payload,
      });
      if (!res.ok) {
        setError(res.message);
      } else {
        setOtpMeta({
          orderNumber: res.data.orderNumber,
          maskedEmail: res.data.maskedEmail,
          maskedPhone: res.data.maskedPhone,
          deliveredViaProvider: res.data.deliveredViaProvider,
          devPreviewOtp: res.data.devPreviewOtp,
          channels: res.data.channels,
        });
        setOtpStage("verify");
        setOtp("");
      }
    } catch {
      setError("Could not request verification OTP. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  async function handleVerifyOtp(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setNotice("");
    setBusy(true);
    try {
      const payload =
        lookupBy === "email"
          ? {
              orderNumber: otpMeta?.orderNumber || orderRef.trim(),
              email: email.trim(),
              otp: otp.trim(),
            }
          : {
              orderNumber: otpMeta?.orderNumber || orderRef.trim(),
              phone: phone.trim(),
              otp: otp.trim(),
            };
      const res = await verifyGuestOrderOtpFn({
        data: payload,
      });
      if (!res.ok) {
        setError(res.message);
      } else {
        setVerified(true);
        setVerifiedContact(res.data.emailMasked || res.data.phoneMasked);
        setOrders(res.data.orders);
        const focused = res.data.orders.find(
          (o) => o.orderNumber.toLowerCase() === res.data.focusedOrderNumber.toLowerCase(),
        );
        setSelectedOrderId(focused?.id ?? res.data.orders[0]?.id ?? null);
        setOtpStage("lookup");
        setOtp("");
        setNotice("Verification succeeded. Showing your Prime Fresh orders.");
      }
    } catch {
      setError("Verification failed. Please retry.");
    } finally {
      setBusy(false);
    }
  }

  async function handleEndSession() {
    await clearGuestTrackingSessionFn();
    setVerified(false);
    setOrders([]);
    setSelectedOrderId(null);
    setOtpMeta(null);
    setOtpStage("lookup");
    setNotice("Verification session cleared.");
  }

  async function handleQuotationDecision(
    order: TrackedOrderRecord,
    versionNumber: number,
    decision: "accept" | "request_changes" | "reject",
    note = "",
  ) {
    setError("");
    setNotice("");
    setRespondingId(order.id);
    try {
      const res = await respondGuestOrderQuotationFn({
        data: {
          orderId: order.id,
          versionNumber,
          decision,
          note,
        },
      });
      if (!res.ok) {
        setError(res.message);
      } else {
        setChangeOrderId(null);
        setChangeNote("");
        await loadTrackedOrders(order.orderNumber);
        setNotice(
          decision === "accept"
            ? `Quotation v${versionNumber} accepted! Order ${order.orderNumber} is now Confirmed.`
            : decision === "request_changes"
              ? `Your change request on Quotation v${versionNumber} was sent to ${business.tradeName}.`
              : `Order ${order.orderNumber} has been cancelled as requested.`,
        );
      }
    } catch {
      setError("Could not submit your response. Please retry.");
    } finally {
      setRespondingId(null);
    }
  }

  async function handleDownloadOrderPdf(orderId: string) {
    setError("");
    setDownloadingPdfId(orderId);
    try {
      const res = await downloadGuestOrderPdfFn({ data: { orderId } });
      if (!res.ok) {
        setError(res.message);
        return;
      }
      const binary = atob(res.data.base64);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
      const blob = new Blob([bytes], { type: "application/pdf" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = res.data.fileName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch {
      setError("Could not download PDF document. Please retry.");
    } finally {
      setDownloadingPdfId(null);
    }
  }

  async function handleSendMessage(orderId: string) {
    const body = (messageDrafts[orderId] ?? "").trim();
    if (!body) return;
    setError("");
    setSendingMsgId(orderId);
    try {
      const res = await addGuestOrderMessageFn({ data: { orderId, body } });
      if (!res.ok) {
        setError(res.message);
      } else {
        setMessageDrafts((prev) => ({ ...prev, [orderId]: "" }));
        await loadTrackedOrders();
      }
    } catch {
      setError("Could not send message.");
    } finally {
      setSendingMsgId(null);
    }
  }

  async function handleLinkToSignedInAccount() {
    setLinkErr("");
    setLinkMsg("");
    setLinkBusy(true);
    try {
      const res = await linkCurrentGuestSessionFn();
      if (!res.ok) {
        setLinkErr(res.message);
      } else {
        setLinkMsg(
          res.data.linkedOrderCount > 0
            ? `Linked ${res.data.linkedOrderCount} guest order(s) (${res.data.linkedOrderNumbers.join(", ")}) to your buyer account.`
            : "All orders for this verified mobile number are already linked to an account.",
        );
        await loadTrackedOrders();
      }
    } catch (err) {
      setLinkErr(
        err instanceof Error && err.message
          ? err.message
          : "Verification failed. Please check the 6-digit OTP and try again.",
      );
    } finally {
      setLinkBusy(false);
    }
  }

  async function handleRequestAccountLinkOtp(e: React.FormEvent) {
    e.preventDefault();
    setLinkErr("");
    setLinkMsg("");
    setLinkBusy(true);
    try {
      const res = await requestBuyerAuthOtpFn({
        data: {
          email: linkForm.email.trim(),
          mode: linkMode === "register" ? "signup" : "signin",
        },
      });
      if (!res.ok) {
        setLinkErr(res.message);
        return;
      }
      setLinkOtpMeta({
        maskedEmail: res.data.maskedEmail,
        deliveredViaProvider: res.data.deliveredViaProvider,
        devPreviewOtp: res.data.devPreviewOtp,
      });
      setLinkOtpCode("");
      setLinkOtpStage("otp");
    } catch (err) {
      setLinkErr(
        err instanceof Error && err.message
          ? err.message
          : "Could not send verification OTP. Please try again.",
      );
    } finally {
      setLinkBusy(false);
    }
  }

  async function handleVerifyAccountLinkOtp(e: React.FormEvent) {
    e.preventDefault();
    setLinkErr("");
    setLinkMsg("");
    setLinkBusy(true);
    try {
      if (linkMode === "register") {
        const firstOrder = orders[0];
        const signUpRes = await verifyBuyerSignUpOtpFn({
          data: {
            businessName: linkForm.businessName.trim() || firstOrder?.businessName || "",
            contactPerson: linkForm.contactPerson.trim() || firstOrder?.contactPerson || "",
            phone: linkForm.phone.trim() || phone.trim() || "9829000000",
            email: linkForm.email.trim(),
            gstin: linkForm.gstin.trim().toUpperCase(),
            otp: linkOtpCode.trim(),
          },
        });
        if (!signUpRes.ok) {
          setLinkErr(signUpRes.message);
          return;
        }
        setSignedInEmail(signUpRes.data.customer.email);
      } else {
        const signInRes = await verifyBuyerLoginOtpFn({
          data: { email: linkForm.email.trim(), otp: linkOtpCode.trim() },
        });
        if (!signInRes.ok) {
          setLinkErr(signInRes.message);
          return;
        }
        setSignedInEmail(signInRes.data.customer.email);
      }

      const linkRes = await linkCurrentGuestSessionFn();
      setLinkOtpStage("details");
      setLinkOtpCode("");
      setLinkOtpMeta(null);
      if (!linkRes.ok) {
        setLinkErr(linkRes.message);
      } else {
        setLinkMsg(
          linkRes.data.linkedOrderCount > 0
            ? `Account ready! Linked ${linkRes.data.linkedOrderCount} previous guest order(s) to your account.`
            : "Account verified and signed in! Your verified orders are linked.",
        );
        await loadTrackedOrders();
      }
    } catch (err) {
      setLinkErr(
        err instanceof Error && err.message
          ? err.message
          : "Verification failed. Please check the 6-digit OTP and try again.",
      );
    } finally {
      setLinkBusy(false);
    }
  }

  const hasGuestOrders = orders.some((o) => o.isGuestOrder);
  const selectedOrder = selectedOrderId
    ? (orders.find((o) => o.id === selectedOrderId) ?? null)
    : null;

  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="sticky top-0 z-40 border-b border-border bg-background/85 backdrop-blur-md">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-3 px-4 sm:px-6 py-3">
          <a href="/" aria-label={business.tradeName + " home"} className="shrink-0">
            <img src="/images/emblem.png" alt="" className="size-9" />
          </a>
          <a
            href="/"
            className="inline-flex items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-xs font-medium text-foreground transition hover:border-primary hover:text-primary"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Storefront
          </a>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-3.5 sm:px-6 py-4 sm:py-8 overflow-x-hidden">
        <div className="max-w-2xl">
          <p className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground/80">
            Order Tracking &amp; Quotations
          </p>
          <h1 className="mt-1 font-display text-xl sm:text-3xl leading-tight">
            {verified ? (
              <>
                Order <em className="text-gold">History &amp; Tracking</em>
              </>
            ) : (
              <>
                Track Your <em className="text-gold">Bulk Order.</em>
              </>
            )}
          </h1>
          {!verified && (
            <p className="mt-1 text-xs text-muted-foreground/80 leading-snug">
              Verify with Email OTP to view order status, quotations, and dispatch updates.
            </p>
          )}
        </div>

        {error && (
          <div className="mt-4 flex items-start gap-2 rounded-xl border border-destructive/40 bg-destructive/10 px-3.5 py-2.5 text-xs sm:text-sm text-destructive">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {notice && (
          <div className="mt-4 flex items-start gap-2 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3.5 py-2.5 text-xs sm:text-sm text-emerald-400">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{notice}</span>
          </div>
        )}

        {checkingSession ? (
          <div className="mt-10 flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin text-primary" />
            Checking tracking session…
          </div>
        ) : !verified ? (
          <div className="mt-8 grid gap-6 lg:grid-cols-[1.2fr_0.8fr]">
            <div className="rounded-2xl border border-border bg-card p-5 sm:p-8">
              {otpStage === "lookup" ? (
                <form onSubmit={handleRequestOtp} className="space-y-4">
                  <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
                    <ShieldCheck className="h-4 w-4 text-primary shrink-0" />
                    Step 1 — Verify Order Reference &amp; Email
                  </div>

                  <div className="grid grid-cols-2 gap-1 rounded-lg border border-border bg-background p-1 text-xs font-medium">
                    <button
                      type="button"
                      onClick={() => {
                        setLookupBy("email");
                        setError("");
                      }}
                      className={`rounded-md py-1.5 transition cursor-pointer ${
                        lookupBy === "email"
                          ? "bg-primary text-primary-foreground"
                          : "text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      Verify via Email
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setLookupBy("phone");
                        setError("");
                      }}
                      className={`rounded-md py-1.5 transition cursor-pointer ${
                        lookupBy === "phone"
                          ? "bg-primary text-primary-foreground"
                          : "text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      Older Order (Mobile)
                    </button>
                  </div>

                  <label className="block text-sm text-muted-foreground">
                    Order Reference Number *
                    <input
                      type="text"
                      required
                      value={orderRef}
                      onChange={(e) => setOrderRef(e.target.value)}
                      placeholder="e.g. PF-ORD-2026-0001"
                      className="mt-1.5 w-full rounded-lg border border-input bg-background px-3.5 py-2.5 text-sm text-foreground uppercase outline-none focus:border-primary"
                    />
                  </label>

                  {lookupBy === "email" ? (
                    <label className="block text-sm text-muted-foreground">
                      Order Email Address *
                      <input
                        type="email"
                        required
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="orders@company.com used during checkout"
                        className="mt-1.5 w-full rounded-lg border border-input bg-background px-3.5 py-2.5 text-sm text-foreground outline-none focus:border-primary"
                      />
                    </label>
                  ) : (
                    <label className="block text-sm text-muted-foreground">
                      Registered Mobile Number *
                      <input
                        type="tel"
                        required
                        value={phone}
                        onChange={(e) => setPhone(e.target.value)}
                        placeholder="10-digit mobile number used during checkout"
                        className="mt-1.5 w-full rounded-lg border border-input bg-background px-3.5 py-2.5 text-sm text-foreground outline-none focus:border-primary"
                      />
                    </label>
                  )}

                  <button
                    type="submit"
                    disabled={busy}
                    className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-gold px-5 py-3 text-sm font-semibold text-primary-foreground shadow-gold transition hover:brightness-110 disabled:opacity-60 cursor-pointer"
                  >
                    {busy ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        Checking order &amp; emailing OTP…
                      </>
                    ) : (
                      <>
                        <KeyRound className="h-4 w-4" />
                        Send Email Verification OTP
                      </>
                    )}
                  </button>
                </form>
              ) : (
                <form onSubmit={handleVerifyOtp} className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="flex items-center gap-2 text-sm font-semibold text-foreground">
                      <KeyRound className="h-4 w-4 text-primary shrink-0" />
                      Step 2 — Enter 6-Digit Email Code
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setOtpStage("lookup");
                        setError("");
                      }}
                      className="text-xs text-primary hover:underline cursor-pointer"
                    >
                      Change Details
                    </button>
                  </div>

                  <p className="text-xs text-muted-foreground break-words">
                    Order Reference:{" "}
                    <strong className="text-foreground">{otpMeta?.orderNumber}</strong> · Email:{" "}
                    <strong className="text-foreground">
                      {otpMeta?.maskedEmail || otpMeta?.maskedPhone}
                    </strong>
                  </p>

                  {otpMeta?.deliveredViaProvider ? (
                    <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3 text-xs text-emerald-400">
                      A 6-digit verification code has been emailed to {otpMeta.maskedEmail}. Valid
                      for 10 minutes.
                    </div>
                  ) : (
                    <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-300 space-y-1.5">
                      <p className="font-medium text-amber-200">
                        Live email delivery is not yet configured on this server.
                      </p>
                      {import.meta.env.DEV && otpMeta?.devPreviewOtp ? (
                        <p>
                          Local verification code for testing:{" "}
                          <strong className="rounded bg-background/80 px-2 py-0.5 font-mono text-sm text-primary">
                            {otpMeta.devPreviewOtp}
                          </strong>
                        </p>
                      ) : (
                        <p>
                          Please contact {business.tradeName} at{" "}
                          <a href={`mailto:${business.email}`} className="underline">
                            {business.email}
                          </a>{" "}
                          for assistance while live email credentials are being configured.
                        </p>
                      )}
                    </div>
                  )}

                  <label className="block text-sm text-muted-foreground">
                    6-Digit OTP *
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={6}
                      required
                      value={otp}
                      onChange={(e) => setOtp(e.target.value.replace(/\D/g, "").slice(0, 6))}
                      placeholder="Enter 6-digit code"
                      className="mt-1.5 w-full rounded-lg border border-input bg-background px-3.5 py-2.5 text-center font-mono text-lg tracking-[0.35em] text-foreground outline-none focus:border-primary"
                    />
                  </label>

                  <div className="flex flex-wrap gap-3">
                    <button
                      type="submit"
                      disabled={busy || otp.length !== 6}
                      className="inline-flex flex-1 items-center justify-center gap-2 rounded-lg bg-gold px-5 py-3 text-sm font-semibold text-primary-foreground shadow-gold transition hover:brightness-110 disabled:opacity-60 cursor-pointer"
                    >
                      {busy ? (
                        <>
                          <Loader2 className="h-4 w-4 animate-spin" />
                          Verifying…
                        </>
                      ) : (
                        "Verify & Open Order"
                      )}
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={(e) => void handleRequestOtp(e as unknown as React.FormEvent)}
                      className="rounded-lg border border-border px-4 py-3 text-xs font-medium text-muted-foreground hover:border-primary hover:text-foreground cursor-pointer"
                    >
                      Resend OTP
                    </button>
                  </div>
                </form>
              )}
            </div>

            <div className="rounded-2xl border border-border bg-card/60 p-6 space-y-4">
              <p className="eyebrow">How Guest Tracking Works</p>
              <ul className="space-y-3 text-sm text-muted-foreground">
                <li className="flex items-start gap-2.5">
                  <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                  <span>
                    <strong className="text-foreground">Private by default:</strong> Only the email
                    address (or contact) registered on the order can access its details and
                    quotations via Email OTP.
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <FileText className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                  <span>
                    <strong className="text-foreground">Quotation review &amp; revisions:</strong>{" "}
                    View exact mill rates, GST, packaging &amp; transport, and Accept, Request
                    Changes, or Reject directly.
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <Truck className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                  <span>
                    <strong className="text-foreground">Delivery target:</strong> Within 7 days,
                    subject to stock availability, location, and logistics confirmation.
                  </span>
                </li>
              </ul>
              <div className="border-t border-border pt-4 text-xs text-muted-foreground">
                Need help with an order? Call{" "}
                <a href={business.phoneHref} className="text-primary hover:underline">
                  {business.phone}
                </a>{" "}
                or email{" "}
                <a href={`mailto:${business.email}`} className="text-primary hover:underline">
                  {business.email}
                </a>
                .
              </div>
            </div>
          </div>
        ) : (
          <div className="mt-4 space-y-4">
            {/* Verified session bar */}
            <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-border/80 bg-card px-3.5 py-2.5">
              <div className="flex items-center gap-2 min-w-0">
                <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-400" />
                <p className="text-xs text-foreground truncate">
                  <span className="font-mono">{verifiedContact}</span>
                  <span className="text-muted-foreground">
                    {" "}
                    · {orders.length} order{orders.length === 1 ? "" : "s"}
                  </span>
                </p>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => void loadTrackedOrders(selectedOrder?.orderNumber)}
                  className="inline-flex items-center gap-1 rounded-lg border border-border px-2.5 py-1 text-[11px] font-medium text-muted-foreground hover:border-primary hover:text-foreground cursor-pointer"
                >
                  <RefreshCw className="h-3 w-3" />
                  Refresh
                </button>
                <button
                  type="button"
                  onClick={() => void handleEndSession()}
                  className="inline-flex items-center gap-1 rounded-lg border border-border px-2.5 py-1 text-[11px] font-medium text-muted-foreground hover:border-destructive hover:text-destructive cursor-pointer"
                >
                  <LogOut className="h-3 w-3" />
                  Sign Out
                </button>
              </div>
            </div>

            {/* Optional guest-to-account linking callout */}
            {hasGuestOrders && (
              <div className="rounded-xl border border-primary/25 bg-primary/5 px-3.5 py-3">
                <div className="flex flex-wrap items-center justify-between gap-2.5">
                  <div className="flex items-center gap-2 min-w-0">
                    <Link2 className="h-4 w-4 shrink-0 text-primary" />
                    <p className="text-xs text-foreground">
                      Save guest orders to a Buyer Account{" "}
                      <span className="text-muted-foreground">(optional)</span>
                    </p>
                  </div>
                  {signedInEmail ? (
                    <button
                      type="button"
                      disabled={linkBusy}
                      onClick={() => void handleLinkToSignedInAccount()}
                      className="rounded-lg bg-gold px-3 py-1.5 text-[11px] font-semibold text-primary-foreground shadow-gold hover:brightness-110 disabled:opacity-60 cursor-pointer"
                    >
                      {linkBusy ? "Linking…" : `Link to ${signedInEmail}`}
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setLinkPanelOpen((v) => !v);
                        setLinkErr("");
                        setLinkMsg("");
                        if (orders[0] && !linkForm.businessName) {
                          setLinkForm((prev) => ({
                            ...prev,
                            businessName: orders[0]!.businessName,
                            contactPerson: orders[0]!.contactPerson,
                            email: orders[0]!.email,
                            gstin: orders[0]!.gstin,
                            phone: phone || prev.phone,
                          }));
                        }
                      }}
                      className="rounded-lg border border-primary/40 bg-background px-3 py-1.5 text-[11px] font-medium text-primary hover:bg-primary/10 cursor-pointer"
                    >
                      {linkPanelOpen ? "Close" : "Link Account"}
                    </button>
                  )}
                </div>

                {linkMsg && <p className="mt-3 text-xs font-medium text-emerald-400">{linkMsg}</p>}
                {linkErr && <p className="mt-3 text-xs font-medium text-destructive">{linkErr}</p>}

                {linkPanelOpen &&
                  !signedInEmail &&
                  (linkOtpStage === "details" ? (
                    <form
                      onSubmit={handleRequestAccountLinkOtp}
                      className="mt-4 space-y-3 border-t border-border pt-4"
                    >
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setLinkMode("register");
                            setLinkErr("");
                          }}
                          className={`rounded-lg px-3 py-1.5 text-xs font-medium cursor-pointer ${
                            linkMode === "register"
                              ? "bg-gold text-primary-foreground"
                              : "border border-border text-muted-foreground"
                          }`}
                        >
                          Create New Account
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setLinkMode("signin");
                            setLinkErr("");
                          }}
                          className={`rounded-lg px-3 py-1.5 text-xs font-medium cursor-pointer ${
                            linkMode === "signin"
                              ? "bg-gold text-primary-foreground"
                              : "border border-border text-muted-foreground"
                          }`}
                        >
                          Link to Existing Account
                        </button>
                      </div>

                      <div className="grid gap-3 sm:grid-cols-2">
                        {linkMode === "register" && (
                          <>
                            <input
                              type="text"
                              required
                              value={linkForm.businessName}
                              onChange={(e) =>
                                setLinkForm((f) => ({ ...f, businessName: e.target.value }))
                              }
                              placeholder="Company / Business Name *"
                              className="rounded-lg border border-input bg-background px-3 py-2 text-xs text-foreground outline-none focus:border-primary"
                            />
                            <input
                              type="text"
                              required
                              value={linkForm.contactPerson}
                              onChange={(e) =>
                                setLinkForm((f) => ({ ...f, contactPerson: e.target.value }))
                              }
                              placeholder="Contact Person *"
                              className="rounded-lg border border-input bg-background px-3 py-2 text-xs text-foreground outline-none focus:border-primary"
                            />
                            <input
                              type="tel"
                              required
                              value={linkForm.phone}
                              onChange={(e) =>
                                setLinkForm((f) => ({ ...f, phone: e.target.value }))
                              }
                              placeholder="Mobile Number *"
                              className="rounded-lg border border-input bg-background px-3 py-2 text-xs text-foreground outline-none focus:border-primary"
                            />
                            <input
                              type="text"
                              value={linkForm.gstin}
                              onChange={(e) =>
                                setLinkForm((f) => ({ ...f, gstin: e.target.value.toUpperCase() }))
                              }
                              placeholder="GSTIN (Optional)"
                              className="rounded-lg border border-input bg-background px-3 py-2 text-xs uppercase text-foreground outline-none focus:border-primary"
                            />
                          </>
                        )}
                        <input
                          type="email"
                          required
                          value={linkForm.email}
                          onChange={(e) => setLinkForm((f) => ({ ...f, email: e.target.value }))}
                          placeholder="Email Address *"
                          className="rounded-lg border border-input bg-background px-3 py-2 text-xs text-foreground outline-none focus:border-primary sm:col-span-2"
                        />
                      </div>
                      <button
                        type="submit"
                        disabled={linkBusy}
                        className="inline-flex items-center gap-2 rounded-lg bg-gold px-4 py-2 text-xs font-semibold text-primary-foreground shadow-gold hover:brightness-110 disabled:opacity-60 cursor-pointer"
                      >
                        {linkBusy ? "Sending Email OTP…" : "Send Email OTP & Continue"}
                      </button>
                    </form>
                  ) : (
                    <form
                      onSubmit={handleVerifyAccountLinkOtp}
                      className="mt-4 space-y-3 border-t border-border pt-4"
                    >
                      <p className="text-xs text-muted-foreground">
                        Enter the 6-digit Email OTP sent to{" "}
                        <strong className="text-foreground">
                          {linkOtpMeta?.maskedEmail || linkForm.email}
                        </strong>
                        .
                      </p>
                      {import.meta.env.DEV &&
                        linkOtpMeta &&
                        !linkOtpMeta.deliveredViaProvider &&
                        linkOtpMeta.devPreviewOtp && (
                          <p className="text-xs text-amber-300">
                            Local verification code:{" "}
                            <strong className="font-mono text-primary">
                              {linkOtpMeta.devPreviewOtp}
                            </strong>
                          </p>
                        )}
                      <input
                        type="text"
                        inputMode="numeric"
                        maxLength={6}
                        required
                        value={linkOtpCode}
                        onChange={(e) =>
                          setLinkOtpCode(e.target.value.replace(/\D/g, "").slice(0, 6))
                        }
                        placeholder="Enter 6-digit Email OTP"
                        className="w-full max-w-xs rounded-lg border border-input bg-background px-3 py-2 text-center font-mono text-sm tracking-[0.3em] text-foreground outline-none focus:border-primary"
                      />
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="submit"
                          disabled={linkBusy || linkOtpCode.length !== 6}
                          className="inline-flex items-center gap-2 rounded-lg bg-gold px-4 py-2 text-xs font-semibold text-primary-foreground shadow-gold hover:brightness-110 disabled:opacity-60 cursor-pointer"
                        >
                          {linkBusy ? "Verifying & Linking…" : "Verify OTP & Link Orders"}
                        </button>
                        <button
                          type="button"
                          onClick={() => setLinkOtpStage("details")}
                          className="rounded-lg border border-border px-3 py-2 text-xs text-muted-foreground hover:text-foreground cursor-pointer"
                        >
                          Back
                        </button>
                      </div>
                    </form>
                  ))}
              </div>
            )}

            {orders.length === 0 ? (
              <div className="rounded-xl border border-border bg-card p-6 text-center text-xs text-muted-foreground">
                No orders found for this verified session.
              </div>
            ) : (
              <div className="space-y-2.5">
                <p className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                  Order History ({orders.length})
                </p>
                <div className="space-y-2.5">
                  {orders.map((ord) => {
                    const isExpanded = ord.id === selectedOrder?.id;
                    const qtySummary = formatOrderQuantity(ord.items);
                    const isConfirmedStage =
                      ord.status === "Confirmed" ||
                      ord.status === "Processing" ||
                      ord.status === "Ready for Dispatch" ||
                      ord.status === "Dispatched" ||
                      ord.status === "Delivered";
                    const pdfAvailable = ord.revisions.length > 0 || isConfirmedStage;
                    const showSeparateBilling = addressesDiffer(
                      ord.deliveryAddress,
                      ord.billingAddress,
                    );

                    return (
                      <article
                        key={ord.id}
                        className={`rounded-xl border transition ${
                          isExpanded
                            ? "border-primary/70 bg-card"
                            : "border-border/80 bg-card hover:border-primary/40"
                        }`}
                      >
                        {/* Accordion Trigger (Order Summary Row) */}
                        <button
                          type="button"
                          aria-expanded={isExpanded}
                          onClick={() =>
                            setSelectedOrderId((prev) => (prev === ord.id ? null : ord.id))
                          }
                          className="w-full p-3 sm:p-3.5 text-left cursor-pointer"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="font-mono text-xs sm:text-sm font-semibold text-primary truncate">
                                  {ord.orderNumber}
                                </span>
                                <span
                                  className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-medium ${
                                    STATUS_BADGE[ord.status] ??
                                    "border-border bg-background text-muted-foreground"
                                  }`}
                                >
                                  {ord.status}
                                </span>
                              </div>
                              <p className="mt-1 text-xs sm:text-sm font-medium text-foreground truncate">
                                {ord.items[0]?.productName ?? "Bulk Order"}
                                {ord.items.length > 1 ? ` + ${ord.items.length - 1} more` : ""}
                                {qtySummary ? (
                                  <span className="font-normal text-muted-foreground">
                                    {" "}
                                    · {qtySummary}
                                  </span>
                                ) : null}
                              </p>
                              <div className="mt-1 flex items-center justify-between gap-2 text-[11px]">
                                <span className="text-muted-foreground">
                                  {formatDateIN(ord.createdAt)}
                                  {ord.expectedDeliveryDate
                                    ? ` · Est. ${formatDateIN(ord.expectedDeliveryDate)}`
                                    : ""}
                                </span>
                                <span className="font-semibold text-foreground">
                                  {ord.pricingConfirmed && ord.totalPaise > 0
                                    ? formatINR(ord.totalPaise)
                                    : "Pending Quote"}
                                </span>
                              </div>
                            </div>
                            <ChevronDown
                              className={`mt-0.5 h-4 w-4 shrink-0 text-muted-foreground transition-transform duration-200 ${
                                isExpanded ? "rotate-180 text-primary" : ""
                              }`}
                            />
                          </div>
                        </button>

                        {/* Inline Accordion Body (Expands Directly Below Order Card) */}
                        {isExpanded && (
                          <div className="border-t border-border/70 px-3 pb-3.5 pt-3 sm:px-4 sm:pb-4 space-y-3">
                            {/* Top Action Row: Order Heading + PDF + Back/Close */}
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex flex-wrap items-center gap-2">
                                <h2 className="font-mono text-xs sm:text-sm font-semibold text-primary">
                                  {ord.orderNumber}
                                </h2>
                                {pdfAvailable && (
                                  <button
                                    type="button"
                                    disabled={downloadingPdfId === ord.id}
                                    onClick={() => void handleDownloadOrderPdf(ord.id)}
                                    className="inline-flex items-center gap-1 rounded-lg border border-primary/40 bg-primary/10 px-2.5 py-1 text-[11px] font-medium text-primary hover:bg-primary/20 disabled:opacity-50 cursor-pointer"
                                  >
                                    <Download className="h-3 w-3" />
                                    {downloadingPdfId === ord.id
                                      ? "Preparing PDF…"
                                      : isConfirmedStage
                                        ? "Order Confirmation PDF"
                                        : "Quotation PDF"}
                                  </button>
                                )}
                              </div>
                              <button
                                type="button"
                                onClick={() => setSelectedOrderId(null)}
                                className="inline-flex items-center gap-1 rounded-lg border border-border px-2.5 py-1 text-[11px] font-medium text-muted-foreground hover:border-primary hover:text-foreground cursor-pointer"
                              >
                                <ArrowLeft className="h-3 w-3" />
                                Close
                              </button>
                            </div>

                            {/* 5-Step Horizontal Progress Tracker */}
                            <div className="rounded-lg border border-border/70 bg-background/50 px-2.5 py-2.5">
                              <OrderProgressTracker status={ord.status} />
                            </div>

                            {/* Latest Quotation & Approval Action Box */}
                            {ord.revisions.length > 0 &&
                              (() => {
                                const latest = ord.revisions[0]!;
                                const older = ord.revisions.slice(1);
                                const awaitingApproval =
                                  ord.status === "Awaiting Customer Confirmation" &&
                                  latest.status === "Sent";

                                return (
                                  <div className="rounded-xl border border-primary/35 bg-primary/5 p-3 sm:p-4 space-y-3">
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                      <div>
                                        <p className="text-xs font-semibold text-primary">
                                          Formal Quotation — Version v{latest.versionNumber}
                                        </p>
                                        <p className="text-[11px] text-muted-foreground">
                                          {formatDateIN(latest.createdAt)}
                                          {latest.validityDate
                                            ? ` · Valid until ${formatDateIN(latest.validityDate)}`
                                            : ""}
                                        </p>
                                      </div>
                                      <span
                                        className={`rounded-full border px-2 py-0.5 text-[10px] font-medium ${
                                          REV_BADGE[latest.status] ??
                                          "border-border bg-background text-muted-foreground"
                                        }`}
                                      >
                                        {latest.status}
                                      </span>
                                    </div>

                                    {/* Quoted Items */}
                                    <div className="space-y-1.5 text-xs">
                                      {latest.items.map((line, i) => (
                                        <div
                                          key={`${line.productName}-${i}`}
                                          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border/60 bg-background/70 px-2.5 py-2"
                                        >
                                          <div className="min-w-0">
                                            <span className="font-medium text-foreground">
                                              {line.productName}
                                            </span>
                                            {line.packaging && (
                                              <span className="text-muted-foreground">
                                                {" "}
                                                · {line.packaging}
                                              </span>
                                            )}
                                            <span className="block text-[11px] text-muted-foreground">
                                              {line.quantity.toLocaleString("en-IN")} {line.unit} ×{" "}
                                              {formatINR(line.unitPricePaise)} +{" "}
                                              {(line.gstRateBps / 100)
                                                .toFixed(2)
                                                .replace(/\.00$/, "")}
                                              % GST
                                            </span>
                                          </div>
                                          <span className="font-semibold text-foreground shrink-0">
                                            {formatINR(line.lineTotalPaise)}
                                          </span>
                                        </div>
                                      ))}
                                    </div>

                                    {/* Breakdown */}
                                    <div className="rounded-lg border border-border/70 bg-background/80 p-2.5 text-[11px] space-y-1">
                                      <div className="flex justify-between text-muted-foreground">
                                        <span>Product Subtotal</span>
                                        <span>{formatINR(latest.subtotalPaise)}</span>
                                      </div>
                                      <div className="flex justify-between text-muted-foreground">
                                        <span>GST</span>
                                        <span>{formatINR(latest.taxPaise)}</span>
                                      </div>
                                      <div className="flex justify-between text-muted-foreground">
                                        <span>Packaging</span>
                                        <span>{formatINR(latest.packagingPaise)}</span>
                                      </div>
                                      <div className="flex justify-between text-muted-foreground">
                                        <span>Freight</span>
                                        <span>{formatINR(latest.freightPaise)}</span>
                                      </div>
                                      {latest.otherChargesPaise > 0 && (
                                        <div className="flex justify-between text-muted-foreground">
                                          <span>Other Charges</span>
                                          <span>{formatINR(latest.otherChargesPaise)}</span>
                                        </div>
                                      )}
                                      {latest.discountPaise > 0 && (
                                        <div className="flex justify-between text-emerald-400">
                                          <span>Discount</span>
                                          <span>− {formatINR(latest.discountPaise)}</span>
                                        </div>
                                      )}
                                      <div className="flex justify-between border-t border-border pt-1.5 text-xs font-semibold text-foreground">
                                        <span>Final Payable (v{latest.versionNumber})</span>
                                        <span className="text-primary">
                                          {formatINR(latest.totalPaise)}
                                        </span>
                                      </div>
                                    </div>

                                    {(latest.paymentTerms || latest.notes) && (
                                      <div className="text-[11px] text-muted-foreground space-y-0.5">
                                        {latest.paymentTerms && (
                                          <p>
                                            <strong className="text-foreground">Terms:</strong>{" "}
                                            {latest.paymentTerms}
                                          </p>
                                        )}
                                        {latest.notes && (
                                          <p>
                                            <strong className="text-foreground">Notes:</strong>{" "}
                                            {latest.notes}
                                          </p>
                                        )}
                                      </div>
                                    )}

                                    {/* Approval Actions */}
                                    {awaitingApproval && (
                                      <div className="space-y-2.5 border-t border-primary/20 pt-2.5">
                                        <div className="flex flex-wrap gap-2">
                                          <button
                                            type="button"
                                            disabled={respondingId === ord.id}
                                            onClick={() =>
                                              void handleQuotationDecision(
                                                ord,
                                                latest.versionNumber,
                                                "accept",
                                              )
                                            }
                                            className="inline-flex items-center gap-1.5 rounded-lg bg-gold px-3.5 py-1.5 text-xs font-semibold text-primary-foreground shadow-gold hover:brightness-110 disabled:opacity-60 cursor-pointer"
                                          >
                                            <CheckCircle2 className="h-3.5 w-3.5" />
                                            Accept Quotation (v{latest.versionNumber})
                                          </button>
                                          <button
                                            type="button"
                                            disabled={respondingId === ord.id}
                                            onClick={() => {
                                              setChangeOrderId(ord.id);
                                              setChangeMode("request_changes");
                                              setChangeNote("");
                                            }}
                                            className="inline-flex items-center gap-1 rounded-lg border border-amber-500/45 bg-amber-500/10 px-3 py-1.5 text-xs font-medium text-amber-300 hover:bg-amber-500/20 cursor-pointer"
                                          >
                                            Request Changes
                                          </button>
                                          <button
                                            type="button"
                                            disabled={respondingId === ord.id}
                                            onClick={() => {
                                              setChangeOrderId(ord.id);
                                              setChangeMode("reject");
                                              setChangeNote("");
                                            }}
                                            className="inline-flex items-center gap-1 rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-1.5 text-xs font-medium text-destructive hover:bg-destructive/20 cursor-pointer"
                                          >
                                            <XCircle className="h-3.5 w-3.5" />
                                            Reject Order
                                          </button>
                                        </div>

                                        {changeOrderId === ord.id && (
                                          <div className="rounded-lg border border-border bg-background p-3 space-y-2">
                                            <label className="block text-[11px] font-medium text-foreground">
                                              {changeMode === "request_changes"
                                                ? "Requested changes *"
                                                : "Reason for rejecting (optional)"}
                                              <textarea
                                                rows={2}
                                                value={changeNote}
                                                onChange={(e) => setChangeNote(e.target.value)}
                                                placeholder={
                                                  changeMode === "request_changes"
                                                    ? "e.g. Revise freight rate or packaging..."
                                                    : "e.g. Requirement postponed"
                                                }
                                                className="mt-1 w-full rounded-lg border border-input bg-card px-2.5 py-1.5 text-xs text-foreground outline-none focus:border-primary"
                                              />
                                            </label>
                                            <div className="flex gap-2">
                                              <button
                                                type="button"
                                                disabled={
                                                  respondingId === ord.id ||
                                                  (changeMode === "request_changes" &&
                                                    changeNote.trim().length < 3)
                                                }
                                                onClick={() =>
                                                  void handleQuotationDecision(
                                                    ord,
                                                    latest.versionNumber,
                                                    changeMode,
                                                    changeNote,
                                                  )
                                                }
                                                className="rounded-lg bg-gold px-3 py-1.5 text-xs font-semibold text-primary-foreground disabled:opacity-50 cursor-pointer"
                                              >
                                                {changeMode === "request_changes"
                                                  ? "Submit Request"
                                                  : "Confirm Rejection"}
                                              </button>
                                              <button
                                                type="button"
                                                onClick={() => setChangeOrderId(null)}
                                                className="rounded-lg border border-border px-3 py-1.5 text-xs text-muted-foreground cursor-pointer"
                                              >
                                                Cancel
                                              </button>
                                            </div>
                                          </div>
                                        )}
                                      </div>
                                    )}

                                    {latest.customerResponseNote && (
                                      <p className="text-[11px] text-muted-foreground border-t border-border/60 pt-2">
                                        <strong className="text-foreground">Your Note:</strong>{" "}
                                        {latest.customerResponseNote}
                                      </p>
                                    )}

                                    {/* Previous Versions History */}
                                    {older.length > 0 && (
                                      <div className="border-t border-border/70 pt-2.5 space-y-1.5">
                                        <p className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
                                          Previous Quotation Versions ({older.length})
                                        </p>
                                        {older.map((rev) => (
                                          <div
                                            key={rev.id}
                                            className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border/70 bg-background/50 px-2.5 py-1.5 text-[11px]"
                                          >
                                            <div>
                                              <span className="font-mono font-semibold text-foreground">
                                                v{rev.versionNumber}
                                              </span>
                                              <span className="text-muted-foreground">
                                                {" "}
                                                · {formatDateIN(rev.createdAt)} ·{" "}
                                                {formatINR(rev.totalPaise)}
                                              </span>
                                              {rev.customerResponseNote && (
                                                <span className="block text-[10px] text-muted-foreground">
                                                  Note: {rev.customerResponseNote}
                                                </span>
                                              )}
                                            </div>
                                            <span
                                              className={`rounded-full border px-2 py-0.5 text-[10px] ${
                                                REV_BADGE[rev.status] ??
                                                "border-border text-muted-foreground"
                                              }`}
                                            >
                                              {rev.status}
                                            </span>
                                          </div>
                                        ))}
                                      </div>
                                    )}
                                  </div>
                                );
                              })()}

                            {/* Products List (when no quotation revision yet) */}
                            {ord.revisions.length === 0 && (
                              <div className="space-y-1.5">
                                <p className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                                  <Package className="h-3.5 w-3.5 text-primary" />
                                  Items
                                </p>
                                {ord.items.map((item) => (
                                  <div
                                    key={item.id}
                                    className="flex items-center justify-between gap-2 rounded-lg border border-border/70 bg-background/50 px-3 py-2 text-xs"
                                  >
                                    <div className="min-w-0 truncate">
                                      <span className="font-medium text-foreground">
                                        {item.productName}
                                      </span>
                                      {item.packaging && (
                                        <span className="text-muted-foreground">
                                          {" "}
                                          · {item.packaging}
                                        </span>
                                      )}
                                    </div>
                                    <span className="shrink-0 font-semibold text-foreground">
                                      {item.quantity.toLocaleString("en-IN")} {item.unit}
                                    </span>
                                  </div>
                                ))}
                              </div>
                            )}

                            {/* Compact Address Section (Billing shown only when different) */}
                            {(ord.deliveryAddress || showSeparateBilling) && (
                              <div className="rounded-lg border border-border/70 bg-background/50 px-3 py-2.5 text-xs space-y-1.5">
                                <div>
                                  <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                                    Delivery Address
                                  </span>
                                  <p className="mt-0.5 text-foreground leading-snug">
                                    {ord.deliveryAddress || "—"}
                                  </p>
                                </div>
                                {showSeparateBilling && (
                                  <div className="border-t border-border/60 pt-1.5">
                                    <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                                      Billing Address
                                    </span>
                                    <p className="mt-0.5 text-foreground leading-snug">
                                      {ord.billingAddress}
                                    </p>
                                  </div>
                                )}
                              </div>
                            )}

                            {/* Dispatch Updates */}
                            {ord.dispatches.length > 0 && (
                              <div className="rounded-lg border border-border/70 bg-background/50 p-3 space-y-1.5">
                                <p className="flex items-center gap-1.5 text-[11px] font-semibold text-foreground">
                                  <Truck className="h-3.5 w-3.5 text-primary" />
                                  Dispatch Updates
                                </p>
                                {ord.dispatches.map((d) => (
                                  <div
                                    key={d.id}
                                    className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border/70 bg-card px-2.5 py-1.5 text-[11px]"
                                  >
                                    <div className="min-w-0">
                                      <span className="font-mono font-semibold text-primary">
                                        {d.dispatchNumber}
                                      </span>
                                      {d.transporterName && (
                                        <span className="text-muted-foreground">
                                          {" "}
                                          · {d.transporterName}
                                        </span>
                                      )}
                                      {d.vehicleNumber && (
                                        <span className="text-muted-foreground">
                                          {" "}
                                          · {d.vehicleNumber}
                                        </span>
                                      )}
                                      {d.lrNumber && (
                                        <span className="text-muted-foreground">
                                          {" "}
                                          · LR {d.lrNumber}
                                        </span>
                                      )}
                                    </div>
                                    <span className="font-medium text-emerald-400">{d.status}</span>
                                  </div>
                                ))}
                              </div>
                            )}

                            {/* Compact Messages Chat */}
                            <div className="rounded-lg border border-border/70 bg-background/50 p-3 space-y-2">
                              <div className="flex items-center justify-between gap-2">
                                <p className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                                  <MessageSquare className="h-3.5 w-3.5 text-primary" />
                                  Messages
                                </p>
                                {ord.messages.length > 0 && (
                                  <span className="text-[10px] text-muted-foreground">
                                    {ord.messages.length}
                                  </span>
                                )}
                              </div>

                              {ord.messages.length === 0 ? (
                                <p className="text-[11px] text-muted-foreground">
                                  No messages yet.
                                </p>
                              ) : (
                                <div className="space-y-1.5 max-h-44 overflow-y-auto pr-0.5">
                                  {ord.messages.map((m) => (
                                    <div
                                      key={m.id}
                                      className={`rounded-lg border px-2.5 py-1.5 text-[11px] ${
                                        m.senderRole === "admin"
                                          ? "border-primary/30 bg-primary/10"
                                          : "border-border/80 bg-card"
                                      }`}
                                    >
                                      <div className="flex items-center justify-between gap-2 text-[10px] text-muted-foreground">
                                        <span className="font-medium text-foreground">
                                          {m.senderRole === "admin"
                                            ? m.senderName || "Prime Fresh"
                                            : "You"}
                                        </span>
                                        <span>{formatDateIN(m.createdAt)}</span>
                                      </div>
                                      <p className="mt-0.5 text-foreground leading-snug">
                                        {m.body}
                                      </p>
                                    </div>
                                  ))}
                                </div>
                              )}

                              <div className="flex items-center gap-1.5">
                                <input
                                  type="text"
                                  value={messageDrafts[ord.id] ?? ""}
                                  onChange={(e) =>
                                    setMessageDrafts((prev) => ({
                                      ...prev,
                                      [ord.id]: e.target.value,
                                    }))
                                  }
                                  onKeyDown={(e) => {
                                    if (e.key === "Enter" && !e.shiftKey) {
                                      e.preventDefault();
                                      void handleSendMessage(ord.id);
                                    }
                                  }}
                                  placeholder="Message Prime Fresh…"
                                  className="min-w-0 flex-1 rounded-lg border border-input bg-card px-2.5 py-1.5 text-xs text-foreground outline-none focus:border-primary"
                                />
                                <button
                                  type="button"
                                  disabled={
                                    sendingMsgId === ord.id || !(messageDrafts[ord.id] ?? "").trim()
                                  }
                                  onClick={() => void handleSendMessage(ord.id)}
                                  className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-gold px-3 py-1.5 text-xs font-semibold text-primary-foreground disabled:opacity-50 cursor-pointer"
                                >
                                  <Send className="h-3 w-3" />
                                  Send
                                </button>
                              </div>
                            </div>
                          </div>
                        )}
                      </article>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}
      </main>
    </div>
  );
}
