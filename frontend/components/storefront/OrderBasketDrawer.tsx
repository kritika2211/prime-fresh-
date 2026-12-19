import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  MapPin,
  Minus,
  Plus,
  ShoppingBag,
  Trash2,
  Truck,
  X,
} from "lucide-react";
import { fetchMyAddressesFn, submitPublicBulkOrderFn } from "@backend/routes/customer.routes";
import type { CustomerPrincipal } from "@backend/services/customer-portal.server";
import { formatINR, type CustomerAddressRecord } from "@backend/models/types";
import {
  DEFAULT_PRICING_LOGISTICS,
  EX_FACTORY_PRICING_NOTE,
  INDIAN_STATES,
  PACKAGING_TBC_MESSAGE,
  PENDING_CHARGES_NOTICE,
  TRANSPORT_TBC_MESSAGE,
  calculateOrderEstimate,
  type DeliveryLocationInput,
  type DeliveryTimelineResult,
  type OrderPricingEstimate,
  type PricingLogisticsConfig,
  type PublicStockSnapshot,
} from "@backend/models/pricing";
import {
  FAMILY_PACK_OPTIONS,
  buildPackCartItem,
  formatQty,
  parseConfiguredVariant,
  summarizeCartByUnit,
  toBulkOrderPayloadItems,
  toPricingLineInputs,
  type CartItem,
} from "@frontend/services/cart";
import type { StorefrontProductView } from "./ProductDetailModal";

const btnGold =
  "inline-flex items-center justify-center gap-2 rounded-lg bg-gold px-5 py-2.5 text-sm font-medium text-primary-foreground shadow-gold transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-60 cursor-pointer";
const btnGhost =
  "inline-flex items-center justify-center gap-2 rounded-lg border border-border px-4 py-2 text-sm font-medium text-foreground transition hover:border-primary hover:text-primary cursor-pointer";
const fieldCls =
  "mt-1.5 w-full rounded-lg border border-input bg-background px-3 py-2.5 text-sm text-foreground outline-none focus:border-primary";

function createRequestId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === "x" ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

function getCurrentPackSelectKey(item: CartItem): string {
  if (item.packagingMode === "configured" && item.packagingVariantId) {
    return `variant:${item.packagingVariantId}`;
  }
  if (item.packagingMode === "bulk") {
    return `bulk:${item.baseUnit}`;
  }
  const opts = FAMILY_PACK_OPTIONS[item.categoryFamily];
  const matched = opts.find(
    (o) => o.mode === "pack" && o.packUnitLabel === item.packUnitLabel,
  );
  return matched?.key ?? opts[0]?.key ?? `bulk:${item.baseUnit}`;
}

export function OrderBasketDrawer({
  open,
  initialStep = "basket",
  onClose,
  items,
  products = [],
  pricingConfig = DEFAULT_PRICING_LOGISTICS,
  stockAvailability = [],
  deliveryLocation = {},
  onDeliveryLocationChange,
  customer,
  onUpdateQty,
  onReplaceItem,
  onRemoveItem,
  onClearCart,
  onOrderSubmitted,
  onOpenMyOrders,
}: {
  open: boolean;
  initialStep?: "basket" | "checkout" | undefined;
  onClose: () => void;
  items: CartItem[];
  products?: StorefrontProductView[] | undefined;
  pricingConfig?: PricingLogisticsConfig | undefined;
  stockAvailability?: PublicStockSnapshot[] | undefined;
  deliveryLocation?: DeliveryLocationInput | undefined;
  onDeliveryLocationChange?: ((next: DeliveryLocationInput) => void) | undefined;
  customer: CustomerPrincipal | null;
  onUpdateQty: (lineKey: string, nextVal: number) => void;
  onReplaceItem?: ((oldLineKey: string, nextItem: CartItem) => void) | undefined;
  onRemoveItem: (lineKey: string) => void;
  onClearCart: () => void;
  onOrderSubmitted: (signedInNow: boolean) => void;
  onOpenMyOrders: () => void;
}) {
  const [step, setStep] = useState<"basket" | "checkout" | "success">(initialStep);
  const [businessName, setBusinessName] = useState("");
  const [contactPerson, setContactPerson] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [gstin, setGstin] = useState("");
  const [billingSameAsDelivery, setBillingSameAsDelivery] = useState(true);
  const [billingAddress, setBillingAddress] = useState("");
  const [deliveryAddress, setDeliveryAddress] = useState(deliveryLocation.address ?? "");
  const [deliveryState, setDeliveryState] = useState(deliveryLocation.state ?? "");
  const [deliveryPincode, setDeliveryPincode] = useState(deliveryLocation.pincode ?? "");
  const [specialInstructions, setSpecialInstructions] = useState("");
  const [createAccount, setCreateAccount] = useState(false);
  const [password, setPassword] = useState("");
  const [acceptedPolicies, setAcceptedPolicies] = useState(false);
  const [savedAddresses, setSavedAddresses] = useState<CustomerAddressRecord[]>([]);

  const [submitting, setSubmitting] = useState(false);
  const submittingRef = useRef(false);
  const [error, setError] = useState("");
  const [requestId, setRequestId] = useState(createRequestId);
  const [submittedRef, setSubmittedRef] = useState<{
    orderNumber: string;
    status: string;
    signedIn: boolean;
    pricingEstimate?: OrderPricingEstimate | undefined;
    deliveryTimeline?: DeliveryTimelineResult | undefined;
  } | null>(null);

  useEffect(() => {
    if (deliveryLocation.state !== undefined && deliveryLocation.state !== deliveryState) {
      setDeliveryState(deliveryLocation.state);
    }
    if (deliveryLocation.pincode !== undefined && deliveryLocation.pincode !== deliveryPincode) {
      setDeliveryPincode(deliveryLocation.pincode);
    }
    if (deliveryLocation.address !== undefined && !deliveryAddress && deliveryLocation.address) {
      setDeliveryAddress(deliveryLocation.address);
    }
  }, [deliveryLocation.state, deliveryLocation.pincode, deliveryLocation.address]);

  useEffect(() => {
    if (customer) {
      setBusinessName((prev) => prev || customer.businessName);
      setContactPerson((prev) => prev || customer.contactPerson);
      setPhone((prev) => prev || customer.phone.replace(/\D/g, "").slice(-10));
      setEmail((prev) => prev || customer.email);
      setGstin((prev) => prev || customer.gstin);
      setCreateAccount(false);
      setPassword("");
      fetchMyAddressesFn()
        .then((res) => {
          if (!res.ok) return;
          setSavedAddresses(res.data);
          const defShip = res.data.find((a) => a.addressType === "shipping" && a.isDefault) ??
            res.data.find((a) => a.addressType === "shipping");
          if (defShip && !deliveryAddress) {
            const line = [defShip.line1, defShip.line2, defShip.city].filter(Boolean).join(", ");
            setDeliveryAddress(line);
            if (defShip.state) setDeliveryState(defShip.state);
            if (defShip.postalCode) setDeliveryPincode(defShip.postalCode);
          }
          const defBill = res.data.find((a) => a.addressType === "billing" && a.isDefault) ??
            res.data.find((a) => a.addressType === "billing");
          if (defBill && !billingAddress) {
            const billLine = [
              defBill.line1,
              defBill.line2,
              defBill.city,
              defBill.state,
              defBill.postalCode ? `PIN ${defBill.postalCode}` : "",
            ]
              .filter(Boolean)
              .join(", ");
            setBillingAddress(billLine);
          }
        })
        .catch(() => {});
    } else {
      setSavedAddresses([]);
    }
  }, [customer?.id]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  useEffect(() => {
    if (!open) return;
    if (items.length > 0) {
      if (initialStep === "checkout") {
        setStep("checkout");
        setSubmittedRef(null);
        setError("");
      } else if (step === "success") {
        setStep("basket");
        setSubmittedRef(null);
      }
    }
  }, [open, initialStep, items.length]);

  if (!open) return null;

  const activeLocation: DeliveryLocationInput = {
    state: deliveryState,
    pincode: deliveryPincode,
    address: deliveryAddress,
  };

  function updateLocation(patch: Partial<DeliveryLocationInput>) {
    const next: DeliveryLocationInput = {
      state: patch.state !== undefined ? patch.state : deliveryState,
      pincode: patch.pincode !== undefined ? patch.pincode : deliveryPincode,
      address: patch.address !== undefined ? patch.address : deliveryAddress,
    };
    if (patch.state !== undefined) setDeliveryState(patch.state);
    if (patch.pincode !== undefined) setDeliveryPincode(patch.pincode);
    if (patch.address !== undefined) setDeliveryAddress(patch.address);
    onDeliveryLocationChange?.(next);
  }

  const unitSummary = summarizeCartByUnit(items);
  const estimate =
    items.length > 0
      ? calculateOrderEstimate({
          lines: toPricingLineInputs(items),
          config: pricingConfig,
          location: activeLocation,
          stock: stockAvailability,
        })
      : null;

  function handlePackagingChange(item: CartItem, nextKey: string) {
    if (!onReplaceItem) return;
    const matchedProduct = products.find(
      (p) =>
        (item.productId && p.id === item.productId) ||
        p.name.toLowerCase() === item.productName.toLowerCase(),
    );
    const activeVariants = (matchedProduct?.packaging ?? []).filter((v) => v.is_active !== 0);
    const currentPackCount = item.packCount && item.packCount > 0 ? item.packCount : 10;

    if (nextKey.startsWith("variant:")) {
      const variant = activeVariants.find((v) => `variant:${v.id}` === nextKey);
      if (!variant) return;
      const parsed = parseConfiguredVariant(variant, item.categoryFamily);
      const next = buildPackCartItem({
        productId: item.productId,
        productName: item.productName,
        categoryFamily: item.categoryFamily,
        imgUrl: item.imgUrl,
        packagingVariantId: variant.id,
        packagingMode: "configured",
        packName: parsed.displayName,
        packUnitLabel: parsed.displayName,
        packCount: currentPackCount,
        packSize: parsed.packSize ?? undefined,
        baseUnit: parsed.baseUnit,
      });
      onReplaceItem(item.lineKey, next);
      return;
    }

    const std = FAMILY_PACK_OPTIONS[item.categoryFamily].find((o) => o.key === nextKey);
    if (!std) return;
    if (std.mode === "pack") {
      const next = buildPackCartItem({
        productId: item.productId,
        productName: item.productName,
        categoryFamily: item.categoryFamily,
        imgUrl: item.imgUrl,
        packagingMode: "pack",
        packUnitLabel: std.packUnitLabel,
        packCount: currentPackCount,
        packSize: std.suggestedPackSize ?? 15,
        baseUnit: std.baseUnit,
      });
      onReplaceItem(item.lineKey, next);
    } else {
      const next = buildPackCartItem({
        productId: item.productId,
        productName: item.productName,
        categoryFamily: item.categoryFamily,
        imgUrl: item.imgUrl,
        packagingMode: "bulk",
        baseUnit: std.baseUnit,
        directQuantity: Math.max(1, item.totalQuantity),
      });
      onReplaceItem(item.lineKey, next);
    }
  }

  async function handleCheckoutSubmit(e: FormEvent) {
    e.preventDefault();
    if (submittingRef.current || submitting) return;
    setError("");

    if (!items.length) {
      setError("Your order basket is empty.");
      return;
    }
    if (estimate && estimate.validationErrors.length > 0) {
      setError(estimate.validationErrors[0]!);
      return;
    }
    if (!businessName.trim()) {
      setError("Enter your business or company name.");
      return;
    }
    if (contactPerson.trim().length < 2) {
      setError("Enter the contact person's full name.");
      return;
    }
    const phoneDigits = phone.replace(/\D/g, "");
    if (phoneDigits.length !== 10) {
      setError("Enter a valid 10-digit mobile number.");
      return;
    }
    if (email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setError("Enter a valid email address if provided.");
      return;
    }
    if (!customer && createAccount && !email.trim()) {
      setError("Email address is required if you choose to create an optional buyer account.");
      return;
    }
    if (gstin.trim() && !/^[A-Z0-9]{15}$/i.test(gstin.trim())) {
      setError("GSTIN must be 15 alphanumeric characters if provided.");
      return;
    }
    if (deliveryAddress.trim().length < 2) {
      setError("Enter the complete delivery location / address.");
      return;
    }
    if (!billingSameAsDelivery && billingAddress.trim().length < 2) {
      setError("Enter your billing address or tick 'Same as delivery address'.");
      return;
    }
    if (deliveryPincode.trim() && !/^\d{6}$/.test(deliveryPincode.trim())) {
      setError("PIN code must be 6 digits.");
      return;
    }
    if (!customer && createAccount && password.length < 8) {
      setError("Buyer account password must be at least 8 characters.");
      return;
    }
    if (!acceptedPolicies) {
      setError("Please accept the Terms & Conditions and Privacy Policy before submitting.");
      return;
    }

    const composedLocation = [
      deliveryAddress.trim(),
      deliveryState.trim(),
      deliveryPincode.trim() ? `PIN ${deliveryPincode.trim()}` : "",
    ]
      .filter(Boolean)
      .join(", ");

    submittingRef.current = true;
    setSubmitting(true);
    try {
      const res = await submitPublicBulkOrderFn({
        data: {
          requestId,
          businessName: businessName.trim(),
          contactPerson: contactPerson.trim(),
          phone: phone.trim(),
          email: email.trim(),
          gstin: gstin.trim().toUpperCase(),
          billingSameAsDelivery,
          billingAddress: billingSameAsDelivery ? composedLocation : billingAddress.trim(),
          deliveryLocation: composedLocation,
          deliveryAddress: deliveryAddress.trim(),
          deliveryState: deliveryState.trim(),
          deliveryPincode: deliveryPincode.trim(),
          specialInstructions: specialInstructions.trim(),
          notes: specialInstructions.trim(),
          items: toBulkOrderPayloadItems(items),
          createAccountPassword: !customer && createAccount ? password : "",
          websiteHoneypot: "",
        },
      });
      if (!res.ok) {
        setError(res.message);
        return;
      }

      onClearCart();
      setSubmittedRef({
        orderNumber: res.data.orderNumber,
        status: res.data.status,
        signedIn: res.data.signedIn,
        pricingEstimate: res.data.pricingEstimate,
        deliveryTimeline: res.data.deliveryTimeline ?? estimate?.deliveryTimeline,
      });
      setRequestId(createRequestId());
      setSpecialInstructions("");
      setPassword("");
      setCreateAccount(false);
      setAcceptedPolicies(false);
      setStep("success");
      onOrderSubmitted(res.data.signedIn);
    } catch (err) {
      setError(
        err instanceof Error && err.message
          ? err.message
          : "Could not submit your bulk order request. Please try again.",
      );
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="basket-drawer-title"
      className="storefront-dialog fixed inset-0 z-50 flex justify-end"
    >
      <div
        className="fixed inset-0 bg-background/75 backdrop-blur-sm"
        onClick={onClose}
        aria-hidden="true"
      />

      <aside className="relative z-10 flex h-full w-full max-w-xl flex-col border-l border-border bg-card shadow-2xl">
        {/* Header */}
        <div className="basket-heading flex items-center justify-between border-b border-border px-6 py-4">
          <div className="flex items-center gap-2.5">
            {step === "checkout" && (
              <button
                type="button"
                aria-label="Back to order basket"
                onClick={() => {
                  setError("");
                  setStep("basket");
                }}
                className="rounded-lg border border-border p-1.5 text-muted-foreground hover:border-primary hover:text-foreground cursor-pointer"
              >
                <ArrowLeft className="h-4 w-4" />
              </button>
            )}
            <div>
              <p className="eyebrow">Bulk Procurement</p>
              <h2 id="basket-drawer-title" className="font-display text-2xl leading-tight">
                {step === "basket"
                  ? `Order Basket (${items.length})`
                  : step === "checkout"
                    ? "Submit Bulk Order Request"
                    : "Order Request Received"}
              </h2>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close order basket"
            className="rounded-full border border-border p-2 text-muted-foreground transition hover:border-primary hover:text-foreground cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="basket-body flex-1 overflow-y-auto px-6 py-5">
          {step === "success" && submittedRef ? (
            <div className="space-y-5 py-4 text-center">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full border border-emerald-500/30 bg-emerald-500/10 text-emerald-300">
                <CheckCircle2 className="h-6 w-6" />
              </div>
              <div>
                <p className="eyebrow">Reference {submittedRef.orderNumber}</p>
                <h3 className="mt-2 font-display text-3xl">Bulk order request submitted.</h3>
                <p className="mx-auto mt-2 max-w-md text-sm text-muted-foreground">
                  Saved with status{" "}
                  <strong className="text-foreground">{submittedRef.status}</strong>. The Prime
                  Fresh team will confirm final commercial pricing, transportation, and dispatch
                  schedule shortly.
                </p>
              </div>

              {submittedRef.deliveryTimeline && (
                <div className="mx-auto max-w-md rounded-xl border border-primary/25 bg-primary/5 px-4 py-3 text-left text-xs">
                  <p className="flex items-center gap-1.5 font-semibold text-foreground">
                    <Truck className="h-3.5 w-3.5 text-primary" />
                    Expected Delivery: {submittedRef.deliveryTimeline.label}
                  </p>
                  <p className="mt-1 text-muted-foreground">
                    {submittedRef.deliveryTimeline.detail}
                  </p>
                </div>
              )}

              {submittedRef.pricingEstimate && (
                <div className="mx-auto max-w-md rounded-xl border border-border bg-background/60 p-4 text-left text-xs space-y-1.5">
                  <p className="font-semibold uppercase tracking-widest text-primary">
                    Server-Verified Estimate
                  </p>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Base Product Cost</span>
                    <span className="font-medium tabular-nums">
                      {submittedRef.pricingEstimate.totalOilAndGoodsPaise !== null
                        ? formatINR(submittedRef.pricingEstimate.totalOilAndGoodsPaise)
                        : "To be confirmed"}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">GST (5%)</span>
                    <span className="font-medium tabular-nums">
                      {submittedRef.pricingEstimate.totalGstPaise !== null
                        ? formatINR(submittedRef.pricingEstimate.totalGstPaise)
                        : "To be confirmed"}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-muted-foreground">Packaging Charges</span>
                    <span className="text-right font-medium tabular-nums">
                      {submittedRef.pricingEstimate.packagingStatus === "confirmed"
                        ? formatINR(submittedRef.pricingEstimate.totalPackagingPaise)
                        : submittedRef.pricingEstimate.packagingStatus === "partial"
                          ? `${formatINR(submittedRef.pricingEstimate.totalPackagingPaise)} + ${PACKAGING_TBC_MESSAGE}`
                          : PACKAGING_TBC_MESSAGE}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-muted-foreground">Transportation</span>
                    <span className="text-right font-medium tabular-nums">
                      {submittedRef.pricingEstimate.transportStatus === "free"
                        ? "Free"
                        : submittedRef.pricingEstimate.transportChargePaise !== null
                          ? formatINR(submittedRef.pricingEstimate.transportChargePaise)
                          : TRANSPORT_TBC_MESSAGE}
                    </span>
                  </div>
                  <div className="flex items-start justify-between gap-2 border-t border-border pt-1.5 text-sm font-semibold">
                    <div>
                      <span>
                        {submittedRef.pricingEstimate.hasPendingCharges
                          ? "Estimated Subtotal (incl. 5% GST)"
                          : "Estimated Grand Total (incl. 5% GST)"}
                      </span>
                      {submittedRef.pricingEstimate.hasPendingCharges &&
                        submittedRef.pricingEstimate.pendingChargeLabels.length > 0 && (
                          <p className="text-[10px] font-normal text-muted-foreground">
                            Excluding pending{" "}
                            {submittedRef.pricingEstimate.pendingChargeLabels.join(" & ")} charges
                          </p>
                        )}
                    </div>
                    <span className="text-primary tabular-nums shrink-0">
                      {submittedRef.pricingEstimate.estimatedGrandTotalPaise !== null
                        ? formatINR(submittedRef.pricingEstimate.estimatedGrandTotalPaise)
                        : "Confirmation Pending"}
                    </span>
                  </div>
                  <p className="pt-1 text-[11px] leading-relaxed text-amber-300/90">
                    {PENDING_CHARGES_NOTICE}
                  </p>
                </div>
              )}

              <div className="flex flex-wrap justify-center gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenMyOrders();
                  }}
                  className={btnGold}
                >
                  View in My Orders
                </button>
                <a
                  href={`/track?ref=${encodeURIComponent(submittedRef.orderNumber)}`}
                  className={btnGhost}
                >
                  Track My Order
                </a>
                <button
                  type="button"
                  onClick={() => {
                    setStep("basket");
                    setSubmittedRef(null);
                    onClose();
                  }}
                  className={btnGhost}
                >
                  Continue Browsing
                </button>
              </div>
              {!submittedRef.signedIn && (
                <p className="text-[11px] text-muted-foreground">
                  Save reference <strong className="font-mono text-foreground">{submittedRef.orderNumber}</strong>.
                  Order confirmation, quotations, and delivery updates will be sent to your email.
                  View your order in <strong>My Orders</strong>, the{" "}
                  <strong>Notification Bell</strong>, or anytime at{" "}
                  <a
                    href={`/track?ref=${encodeURIComponent(submittedRef.orderNumber)}`}
                    className="text-primary hover:underline"
                  >
                    Track Order
                  </a>
                  .
                </p>
              )}
            </div>
          ) : items.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center py-12 text-center">
              <div className="flex h-12 w-12 items-center justify-center rounded-full border border-border bg-background text-muted-foreground">
                <ShoppingBag className="h-5 w-5" />
              </div>
              <h3 className="mt-4 font-display text-2xl">Your order basket is empty.</h3>
              <p className="mt-2 max-w-xs text-sm text-muted-foreground">
                Click any product in our catalog to select packaging, view instant pricing, and add
                bulk quantities to your cart.
              </p>
              <a href="#catalog" onClick={onClose} className={`${btnGold} mt-6`}>
                Explore Catalog
              </a>
            </div>
          ) : step === "basket" ? (
            <div className="space-y-4">
              {items.map((item, idx) => {
                const editableValue =
                  item.packagingMode !== "bulk" && item.packCount !== undefined
                    ? item.packCount
                    : item.totalQuantity;
                const editableLabel =
                  item.packagingMode !== "bulk" && item.packCount !== undefined
                    ? item.packUnitLabel || "packs"
                    : item.baseUnit;
                const lineCalc = estimate?.lines[idx];
                const matchedProd = products.find(
                  (p) =>
                    (item.productId && p.id === item.productId) ||
                    p.name.toLowerCase() === item.productName.toLowerCase(),
                );
                const activeVariants = (matchedProd?.packaging ?? []).filter(
                  (v) => v.is_active !== 0,
                );
                const stdOptions = FAMILY_PACK_OPTIONS[item.categoryFamily];

                return (
                  <div
                    key={item.lineKey}
                    className="rounded-xl border border-border bg-background/60 p-4 space-y-3"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-start gap-3 min-w-0">
                        {item.imgUrl ? (
                          <img
                            src={item.imgUrl}
                            alt={item.productName}
                            className="h-14 w-14 shrink-0 rounded-lg border border-border object-cover"
                          />
                        ) : (
                          <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-lg border border-border bg-accent font-display text-xl text-gold">
                            {item.productName.slice(0, 1)}
                          </div>
                        )}
                        <div className="min-w-0">
                          <p className="text-[11px] uppercase tracking-widest text-primary">
                            {item.categoryFamily === "Oils"
                              ? "Edible Oils"
                              : item.categoryFamily === "Seeds"
                                ? "Raw Seeds"
                                : "De-oiled Cakes"}
                          </p>
                          <h3 className="mt-0.5 font-display text-xl leading-snug text-foreground">
                            {item.productName}
                          </h3>
                          <p className="mt-0.5 text-xs text-muted-foreground">
                            {item.packagingLabel}
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        aria-label={`Remove ${item.productName}`}
                        onClick={() => onRemoveItem(item.lineKey)}
                        className="rounded-lg p-1.5 text-muted-foreground transition hover:bg-destructive/10 hover:text-destructive cursor-pointer"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>

                    {/* Inline Packaging Switcher */}
                    {onReplaceItem && (
                      <label className="block text-[11px] text-muted-foreground">
                        Packaging
                        <select
                          aria-label={`Packaging for ${item.productName}`}
                          value={getCurrentPackSelectKey(item)}
                          onChange={(e) => handlePackagingChange(item, e.target.value)}
                          className="mt-1 w-full rounded-lg border border-input bg-card px-2.5 py-1.5 text-xs text-foreground outline-none focus:border-primary"
                        >
                          {activeVariants.length > 0 && (
                            <optgroup label="Configured Packaging">
                              {activeVariants.map((v) => {
                                const parsed = parseConfiguredVariant(v, item.categoryFamily);
                                return (
                                  <option key={v.id} value={`variant:${v.id}`}>
                                    {parsed.displayName}
                                  </option>
                                );
                              })}
                            </optgroup>
                          )}
                          <optgroup label="Standard Options">
                            {stdOptions.map((opt) => (
                              <option key={opt.key} value={opt.key}>
                                {opt.label}
                              </option>
                            ))}
                          </optgroup>
                        </select>
                      </label>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-3">
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          aria-label={`Decrease quantity for ${item.productName}`}
                          onClick={() =>
                            onUpdateQty(item.lineKey, Math.max(1, editableValue - 1))
                          }
                          className="rounded-md border border-border bg-card p-1.5 text-foreground hover:border-primary cursor-pointer"
                        >
                          <Minus className="h-3.5 w-3.5" />
                        </button>
                        <input
                          type="number"
                          min="0.1"
                          step="any"
                          aria-label={`Quantity for ${item.productName}`}
                          value={editableValue}
                          onChange={(e) => {
                            const val = Number(e.target.value);
                            if (Number.isFinite(val) && val > 0) {
                              onUpdateQty(item.lineKey, val);
                            }
                          }}
                          className="w-20 rounded-md border border-input bg-card px-2 py-1 text-center text-sm text-foreground tabular-nums outline-none focus:border-primary"
                        />
                        <button
                          type="button"
                          aria-label={`Increase quantity for ${item.productName}`}
                          onClick={() => onUpdateQty(item.lineKey, editableValue + 1)}
                          className="rounded-md border border-border bg-card p-1.5 text-foreground hover:border-primary cursor-pointer"
                        >
                          <Plus className="h-3.5 w-3.5" />
                        </button>
                        <span className="ml-1 text-xs text-muted-foreground">{editableLabel}</span>
                      </div>

                      <div className="text-right">
                        <p className="text-[11px] uppercase tracking-wider text-muted-foreground">
                          Total
                        </p>
                        <p className="text-sm font-semibold text-foreground tabular-nums">
                          {formatQty(item.totalQuantity)} {item.baseUnit}
                        </p>
                      </div>
                    </div>

                    {/* Line Price Details */}
                    {lineCalc && (
                      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-2 text-[11px] text-muted-foreground">
                        <span>
                          {lineCalc.unitRatePaise !== null && lineCalc.unitRatePaise > 0
                            ? `Rate: ${formatINR(lineCalc.unitRatePaise)}${lineCalc.rateUnitConfirmed ? `/${lineCalc.rateUnit === "litres" ? "L" : "kg"}` : ""} · Base: ${formatINR(lineCalc.productCostPaise ?? 0)} · GST (5%): ${formatINR(lineCalc.gstPaise ?? 0)}`
                            : "Rate: Requires confirmation"}
                          {lineCalc.packagingCostPaise !== null
                            ? ` · Packaging: ${formatINR(lineCalc.packagingCostPaise)}`
                            : " · Packaging: To be confirmed"}
                        </span>
                        <span className="font-medium text-foreground tabular-nums">
                          {lineCalc.lineTotalPaise !== null
                            ? `${formatINR(lineCalc.lineTotalPaise)} (incl. 5% GST)`
                            : "Est. pending"}
                        </span>
                      </div>
                    )}

                    {lineCalc && !lineCalc.moqMet && lineCalc.moqMessage && (
                      <p className="text-[11px] font-medium text-amber-300" role="alert">
                        {lineCalc.moqMessage}
                      </p>
                    )}
                  </div>
                );
              })}

              {/* Quick Delivery Location in Cart for Live Transport Estimate */}
              <div className="rounded-xl border border-border bg-background/50 p-3.5 space-y-2">
                <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-widest text-muted-foreground">
                  <MapPin className="h-3.5 w-3.5 text-primary" /> Estimate Transportation
                </p>
                <div className="grid gap-2.5 sm:grid-cols-2">
                  <select
                    aria-label="Cart delivery state"
                    value={deliveryState}
                    onChange={(e) => updateLocation({ state: e.target.value })}
                    className="min-w-0 w-full rounded-lg border border-input bg-card px-2.5 py-2 text-xs text-foreground outline-none focus:border-primary"
                  >
                    <option value="">Select delivery state…</option>
                    {INDIAN_STATES.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    aria-label="Cart delivery PIN code"
                    placeholder="PIN code (e.g. 302013)"
                    value={deliveryPincode}
                    onChange={(e) =>
                      updateLocation({ pincode: e.target.value.replace(/\D/g, "").slice(0, 6) })
                    }
                    className="min-w-0 w-full rounded-lg border border-input bg-card px-2.5 py-2 text-xs text-foreground outline-none focus:border-primary tabular-nums"
                  />
                </div>
              </div>

              {/* Unit-Separated Quantity + Dynamic Price Summary */}
              {estimate && (
                <div className="rounded-xl border border-primary/25 bg-primary/5 p-4 space-y-3">
                  <p className="text-xs font-semibold uppercase tracking-widest text-primary">
                    Order Summary &amp; Price Estimate
                  </p>
                  <ul className="space-y-1 text-xs">
                    {unitSummary.map((row) => (
                      <li key={row.unit} className="flex items-center justify-between">
                        <span className="text-muted-foreground">
                          {row.lineCount} {row.lineCount === 1 ? "line" : "lines"} ({row.unit})
                        </span>
                        <span className="font-semibold text-foreground tabular-nums">
                          {formatQty(row.total)} {row.unit}
                        </span>
                      </li>
                    ))}
                  </ul>

                  <dl className="space-y-1.5 border-t border-border pt-2.5 text-xs">
                    <div className="flex justify-between">
                      <dt className="text-muted-foreground">Base Product Cost</dt>
                      <dd className="font-medium text-foreground tabular-nums">
                        {estimate.totalOilAndGoodsPaise !== null
                          ? formatINR(estimate.totalOilAndGoodsPaise)
                          : "Requires confirmation"}
                      </dd>
                    </div>
                    <div className="flex justify-between">
                      <dt className="text-muted-foreground">GST (5%)</dt>
                      <dd className="font-medium text-foreground tabular-nums">
                        {estimate.totalGstPaise !== null
                          ? formatINR(estimate.totalGstPaise)
                          : "Requires confirmation"}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt className="text-muted-foreground">Packaging Charges</dt>
                      <dd className="text-right font-medium text-foreground tabular-nums">
                        {estimate.packagingStatus === "confirmed" ? (
                          formatINR(estimate.totalPackagingPaise)
                        ) : estimate.packagingStatus === "partial" ? (
                          <span className="text-amber-300">
                            {formatINR(estimate.totalPackagingPaise)} + {PACKAGING_TBC_MESSAGE}
                          </span>
                        ) : (
                          <span className="text-amber-300">{PACKAGING_TBC_MESSAGE}</span>
                        )}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt className="text-muted-foreground">
                        Transportation
                        {estimate.transportZoneName ? ` (${estimate.transportZoneName})` : ""}
                      </dt>
                      <dd className="text-right font-medium text-foreground tabular-nums">
                        {estimate.transportStatus === "free" ? (
                          "Free"
                        ) : estimate.transportStatus === "estimated" &&
                          estimate.transportChargePaise !== null ? (
                          formatINR(estimate.transportChargePaise)
                        ) : estimate.transportStatus === "unserviceable" ? (
                          "Unavailable"
                        ) : (
                          <span className="text-amber-300">{TRANSPORT_TBC_MESSAGE}</span>
                        )}
                      </dd>
                    </div>
                    {estimate.otherCharges.map((chg) => (
                      <div key={chg.id} className="flex justify-between">
                        <dt className="text-muted-foreground">{chg.label}</dt>
                        <dd className="font-medium text-foreground tabular-nums">
                          {formatINR(chg.amountPaise)}
                        </dd>
                      </div>
                    ))}
                    <div className="flex items-start justify-between gap-2 border-t border-border pt-2 text-sm font-semibold">
                      <dt className="text-foreground">
                        <span>
                          {estimate.hasPendingCharges
                            ? "Estimated Subtotal (incl. 5% GST)"
                            : "Estimated Grand Total (incl. 5% GST)"}
                        </span>
                        {estimate.hasPendingCharges && estimate.pendingChargeLabels.length > 0 && (
                          <span className="mt-0.5 block text-[11px] font-normal text-muted-foreground">
                            Excluding pending {estimate.pendingChargeLabels.join(" & ")} charges
                          </span>
                        )}
                      </dt>
                      <dd className="text-primary tabular-nums shrink-0">
                        {estimate.estimatedGrandTotalPaise !== null
                          ? formatINR(estimate.estimatedGrandTotalPaise)
                          : "Confirmation Required"}
                      </dd>
                    </div>
                  </dl>

                  <p className="rounded-lg border border-amber-500/25 bg-amber-500/10 px-3 py-2 text-[11px] leading-relaxed text-amber-200">
                    {PENDING_CHARGES_NOTICE}
                  </p>

                  {/* Delivery Window */}
                  <div className="flex items-start gap-2 rounded-lg border border-border/80 bg-background/60 px-3 py-2 text-xs">
                    <Truck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
                    <div>
                      <p className="font-medium text-foreground">
                        Delivery: {estimate.deliveryTimeline.label}
                      </p>
                      <p className="text-[11px] text-muted-foreground">
                        {estimate.deliveryTimeline.detail}
                      </p>
                    </div>
                  </div>

                  {estimate.validationErrors.length > 0 && (
                    <p className="flex items-start gap-1.5 text-xs text-amber-300" role="alert">
                      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                      <span>{estimate.validationErrors[0]}</span>
                    </p>
                  )}

                  <p className="text-[11px] text-muted-foreground">{EX_FACTORY_PRICING_NOTE}</p>
                </div>
              )}
            </div>
          ) : (
            <form id="bulk-order-checkout-form" onSubmit={handleCheckoutSubmit} className="space-y-4">
              {/* Guest-first notice */}
              {!customer ? (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-primary/30 bg-primary/5 px-4 py-2.5 text-xs">
                  <span className="font-medium text-foreground">
                    Guest Checkout — No account or password required
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenMyOrders();
                    }}
                    className="text-primary hover:underline cursor-pointer"
                  >
                    Returning buyer? Sign in (optional)
                  </button>
                </div>
              ) : (
                savedAddresses.length > 0 && (
                  <div className="rounded-xl border border-border bg-background/50 p-3 space-y-2 text-xs">
                    <p className="font-medium text-foreground">Quick-fill from Saved Addresses</p>
                    <div className="flex flex-wrap gap-1.5">
                      {savedAddresses.map((addr) => {
                        const formatted = [addr.line1, addr.line2, addr.city]
                          .filter(Boolean)
                          .join(", ");
                        return (
                          <button
                            key={addr.id}
                            type="button"
                            onClick={() => {
                              if (addr.addressType === "shipping") {
                                updateLocation({
                                  address: formatted,
                                  state: addr.state || deliveryState,
                                  pincode: addr.postalCode || deliveryPincode,
                                });
                              } else {
                                setBillingSameAsDelivery(false);
                                setBillingAddress(
                                  [
                                    formatted,
                                    addr.state,
                                    addr.postalCode ? `PIN ${addr.postalCode}` : "",
                                  ]
                                    .filter(Boolean)
                                    .join(", "),
                                );
                              }
                            }}
                            className="rounded-lg border border-border bg-card px-2.5 py-1 text-[11px] text-muted-foreground hover:border-primary hover:text-foreground cursor-pointer"
                          >
                            {addr.addressType === "billing" ? "Billing: " : "Delivery: "}
                            {addr.line1.slice(0, 28)}
                            {addr.line1.length > 28 ? "…" : ""}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )
              )}

              {/* Complete Final Order Summary before submission */}
              <div className="rounded-xl border border-border bg-background/60 p-4 space-y-2.5">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-semibold uppercase tracking-widest text-primary">
                    Final Order Summary ({items.length} {items.length === 1 ? "product" : "products"})
                  </p>
                  <button
                    type="button"
                    onClick={() => setStep("basket")}
                    className="text-xs text-primary hover:underline cursor-pointer"
                  >
                    Edit items
                  </button>
                </div>
                <ul className="divide-y divide-border text-xs">
                  {items.map((item) => (
                    <li key={item.lineKey} className="flex items-center justify-between gap-2 py-1.5">
                      <div>
                        <p className="font-medium text-foreground">{item.productName}</p>
                        <p className="text-muted-foreground">{item.packagingLabel}</p>
                      </div>
                      <span className="shrink-0 font-semibold text-foreground tabular-nums">
                        {formatQty(item.totalQuantity)} {item.baseUnit}
                      </span>
                    </li>
                  ))}
                </ul>

                {estimate && (
                  <div className="space-y-1.5 border-t border-border pt-2 text-xs">
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">Base Product Cost</span>
                      <span className="font-medium tabular-nums">
                        {estimate.totalOilAndGoodsPaise !== null
                          ? formatINR(estimate.totalOilAndGoodsPaise)
                          : "To be confirmed"}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">GST (5%)</span>
                      <span className="font-medium tabular-nums">
                        {estimate.totalGstPaise !== null
                          ? formatINR(estimate.totalGstPaise)
                          : "To be confirmed"}
                      </span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="text-muted-foreground">Packaging Charges</span>
                      <span className="text-right font-medium tabular-nums">
                        {estimate.packagingStatus === "confirmed" ? (
                          formatINR(estimate.totalPackagingPaise)
                        ) : estimate.packagingStatus === "partial" ? (
                          <span className="text-amber-300">
                            {formatINR(estimate.totalPackagingPaise)} + {PACKAGING_TBC_MESSAGE}
                          </span>
                        ) : (
                          <span className="text-amber-300">{PACKAGING_TBC_MESSAGE}</span>
                        )}
                      </span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="text-muted-foreground">
                        Transportation
                        {estimate.transportZoneName ? ` (${estimate.transportZoneName})` : ""}
                      </span>
                      <span className="text-right font-medium tabular-nums">
                        {estimate.transportStatus === "free" ? (
                          "Free"
                        ) : estimate.transportChargePaise !== null ? (
                          formatINR(estimate.transportChargePaise)
                        ) : (
                          <span className="text-amber-300">{TRANSPORT_TBC_MESSAGE}</span>
                        )}
                      </span>
                    </div>
                    {estimate.otherCharges.map((chg) => (
                      <div key={chg.id} className="flex justify-between">
                        <span className="text-muted-foreground">{chg.label}</span>
                        <span className="font-medium tabular-nums">
                          {formatINR(chg.amountPaise)}
                        </span>
                      </div>
                    ))}
                    <div className="flex items-start justify-between gap-2 border-t border-border pt-1.5 text-sm font-semibold">
                      <div>
                        <span>
                          {estimate.hasPendingCharges
                            ? "Estimated Subtotal (incl. 5% GST)"
                            : "Estimated Grand Total (incl. 5% GST)"}
                        </span>
                        {estimate.hasPendingCharges && estimate.pendingChargeLabels.length > 0 && (
                          <p className="text-[10px] font-normal text-muted-foreground">
                            Excluding pending {estimate.pendingChargeLabels.join(" & ")} charges
                          </p>
                        )}
                      </div>
                      <span className="text-primary tabular-nums shrink-0">
                        {estimate.estimatedGrandTotalPaise !== null
                          ? formatINR(estimate.estimatedGrandTotalPaise)
                          : "Price Confirmation Pending"}
                      </span>
                    </div>
                    <p className="rounded-lg border border-amber-500/25 bg-amber-500/10 px-2.5 py-2 text-[11px] leading-relaxed text-amber-200">
                      {PENDING_CHARGES_NOTICE}
                    </p>
                    <p className="pt-0.5 text-[11px] text-muted-foreground">
                      <strong className="text-foreground">Delivery:</strong>{" "}
                      {estimate.deliveryTimeline.label}. {EX_FACTORY_PRICING_NOTE}
                    </p>
                  </div>
                )}
              </div>

              <div className="checkout-fields grid gap-3.5 sm:grid-cols-2">
                <label className="text-xs text-muted-foreground sm:col-span-2">
                  Business / Company Name *
                  <input
                    required
                    value={businessName}
                    onChange={(e) => setBusinessName(e.target.value)}
                    placeholder="e.g. Sharma Foods Pvt. Ltd."
                    className={fieldCls}
                  />
                </label>

                <label className="text-xs text-muted-foreground">
                  Contact Person *
                  <input
                    required
                    value={contactPerson}
                    onChange={(e) => setContactPerson(e.target.value)}
                    placeholder="Full name"
                    className={fieldCls}
                  />
                </label>

                <label className="text-xs text-muted-foreground">
                  Phone Number (10 Digits) *
                  <input
                    required
                    type="tel"
                    inputMode="numeric"
                    maxLength={10}
                    pattern="[0-9]{10}"
                    value={phone}
                    onKeyDown={(e) => {
                      if (
                        e.ctrlKey ||
                        e.metaKey ||
                        e.altKey ||
                        [
                          "Backspace",
                          "Delete",
                          "Tab",
                          "Escape",
                          "Enter",
                          "ArrowLeft",
                          "ArrowRight",
                          "Home",
                          "End",
                        ].includes(e.key)
                      ) {
                        return;
                      }
                      if (!/^\d$/.test(e.key)) {
                        e.preventDefault();
                      }
                    }}
                    onChange={(e) => setPhone(e.target.value.replace(/\D/g, "").slice(0, 10))}
                    placeholder="10-digit mobile number"
                    className={fieldCls}
                  />
                </label>

                <label className="text-xs text-muted-foreground">
                  Email Address *
                  <input
                    required
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="orders@company.com (updates emailed here)"
                    className={fieldCls}
                  />
                </label>

                <label className="text-xs text-muted-foreground">
                  Delivery State
                  <select
                    value={deliveryState}
                    onChange={(e) => updateLocation({ state: e.target.value })}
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

                <label className="text-xs text-muted-foreground">
                  PIN Code
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    value={deliveryPincode}
                    onChange={(e) =>
                      updateLocation({ pincode: e.target.value.replace(/\D/g, "").slice(0, 6) })
                    }
                    placeholder="e.g. 302013"
                    className={`${fieldCls} tabular-nums`}
                  />
                </label>

                <label className="text-xs text-muted-foreground sm:col-span-2">
                  Delivery Location / Complete Address *
                  <input
                    required
                    value={deliveryAddress}
                    onChange={(e) => updateLocation({ address: e.target.value })}
                    placeholder="Plot / street, industrial area, city"
                    className={fieldCls}
                  />
                </label>

                <details className="sm:col-span-2 rounded-xl border border-border bg-background/40 p-3 text-xs">
                  <summary className="cursor-pointer font-medium text-muted-foreground hover:text-foreground">
                    Optional: GSTIN, Billing Address &amp; Delivery Notes
                  </summary>
                  <div className="mt-3 space-y-3">
                    <label className="block text-xs text-muted-foreground">
                      GSTIN (Optional)
                      <input
                        value={gstin}
                        onChange={(e) => setGstin(e.target.value.toUpperCase())}
                        placeholder="15-character GSTIN"
                        maxLength={15}
                        className={`${fieldCls} font-mono uppercase`}
                      />
                    </label>
                    <label className="flex items-center gap-2 text-xs text-foreground cursor-pointer">
                      <input
                        type="checkbox"
                        checked={billingSameAsDelivery}
                        onChange={(e) => setBillingSameAsDelivery(e.target.checked)}
                        className="accent-[var(--primary)]"
                      />
                      <span>Billing address is the same as delivery address</span>
                    </label>
                    {!billingSameAsDelivery && (
                      <label className="block text-xs text-muted-foreground">
                        Billing Address *
                        <input
                          required
                          value={billingAddress}
                          onChange={(e) => setBillingAddress(e.target.value)}
                          placeholder="Registered office / billing street, city, state, PIN"
                          className={fieldCls}
                        />
                      </label>
                    )}
                    <label className="block text-xs text-muted-foreground">
                      Special Delivery Instructions / Notes (Optional)
                      <textarea
                        rows={2}
                        value={specialInstructions}
                        onChange={(e) => setSpecialInstructions(e.target.value)}
                        placeholder="Unloading hours, vehicle size limit, or dispatch notes"
                        className={fieldCls}
                      />
                    </label>
                  </div>
                </details>
              </div>

              {!customer && (
                <div className="rounded-xl border border-border bg-background/50 p-3.5 space-y-2.5">
                  <label className="flex items-start gap-2.5 text-xs text-foreground cursor-pointer">
                    <input
                      type="checkbox"
                      checked={createAccount}
                      onChange={(e) => setCreateAccount(e.target.checked)}
                      className="mt-0.5 accent-[var(--primary)]"
                    />
                    <span>
                      <strong>Optional: Create a Buyer Account</strong> (not required to place or
                      track orders — gives you saved addresses and 1-click reorders).
                    </span>
                  </label>
                  {createAccount && (
                    <label className="block text-xs text-muted-foreground">
                      Set Password (minimum 8 characters) *
                      <input
                        type="password"
                        required
                        minLength={8}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="Choose a secure password"
                        className={fieldCls}
                      />
                    </label>
                  )}
                </div>
              )}

              <div className="rounded-xl border border-border bg-background/40 p-3.5 space-y-2.5 text-xs">
                <p className="text-muted-foreground leading-relaxed">
                  <strong className="text-foreground">Payment Methods:</strong> No online payment
                  is charged now. After quotation approval, settle via{" "}
                  <strong className="text-foreground">NEFT / RTGS / Bank Transfer / UPI</strong> as
                  per your confirmed proforma invoice.
                </p>
                <label className="flex items-start gap-2.5 text-muted-foreground cursor-pointer">
                  <input
                    type="checkbox"
                    checked={acceptedPolicies}
                    onChange={(e) => setAcceptedPolicies(e.target.checked)}
                    className="mt-0.5 accent-[var(--primary)]"
                  />
                  <span>
                    I confirm these B2B order details and agree to the{" "}
                    <a
                      href="/terms"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-primary underline-offset-2 hover:underline"
                    >
                      Terms &amp; Conditions
                    </a>
                    ,{" "}
                    <a
                      href="/privacy"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-primary underline-offset-2 hover:underline"
                    >
                      Privacy Policy
                    </a>
                    , and{" "}
                    <a
                      href="/shipping"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-primary underline-offset-2 hover:underline"
                    >
                      Shipping Policy
                    </a>
                    .
                  </span>
                </label>
              </div>

              {error && (
                <p className="text-xs text-destructive" role="alert">
                  {error}
                </p>
              )}
            </form>
          )}
        </div>

        {/* Footer Actions */}
        {step !== "success" && items.length > 0 && (
          <div className="basket-actions border-t border-border bg-background/80 px-6 py-4">
            {step === "basket" ? (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={() => {
                    onClearCart();
                  }}
                  className="text-xs text-muted-foreground hover:text-destructive cursor-pointer"
                >
                  Clear Basket
                </button>
                <button
                  type="button"
                  disabled={Boolean(estimate && estimate.validationErrors.length > 0)}
                  onClick={() => {
                    setError("");
                    setStep("checkout");
                  }}
                  className={btnGold}
                >
                  Proceed to Order Request
                </button>
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={() => {
                    setError("");
                    setStep("basket");
                  }}
                  className={btnGhost}
                >
                  Back
                </button>
                <button
                  type="submit"
                  form="bulk-order-checkout-form"
                  disabled={submitting || Boolean(estimate && estimate.validationErrors.length > 0)}
                  className={btnGold}
                >
                  {submitting ? "Submitting..." : "Request Bulk Order"}
                </button>
              </div>
            )}
          </div>
        )}
      </aside>
    </div>
  );
}
