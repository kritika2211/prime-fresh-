import { useBusiness } from "@frontend/services/business-context";
import { useEffect, useState } from "react";
import {
  AlertTriangle,
  Check,
  ExternalLink,
  MapPin,
  Minus,
  Package,
  Plus,
  ShoppingBag,
  Truck,
  X,
  Zap,
} from "lucide-react";
import { formatINR, type ProductDetail, type ProductFamily } from "@backend/models/types";
import {
  DEFAULT_PRICING_LOGISTICS,
  EX_FACTORY_PRICING_NOTE,
  INDIAN_STATES,
  PACKAGING_TBC_MESSAGE,
  PENDING_CHARGES_NOTICE,
  TRANSPORT_TBC_MESSAGE,
  calculateOrderEstimate,
  formatRateUnitBadge,
  getProductPricingRule,
  type DeliveryLocationInput,
  type PricingLineInput,
  type PricingLogisticsConfig,
  type PublicStockSnapshot,
} from "@backend/models/pricing";
import {
  FAMILY_PACK_OPTIONS,
  buildPackCartItem,
  formatQty,
  getStandardOptionsForProduct,
  parseConfiguredVariant,
  type CartItem,
} from "@frontend/services/cart";

export type StorefrontProductView = {
  id: string;
  slug: string;
  name: string;
  note: string;
  description: string;
  cat: ProductFamily;
  imgUrl?: string | undefined;
  best?: boolean | undefined;
  moq: string;
  applications: string[];
  datasheetUrl: string;
  packaging: ProductDetail["packaging"];
  specifications: ProductDetail["specifications"];
  images?: ProductDetail["images"];
};

const CAT_LABEL: Record<ProductFamily, string> = {
  Oils: "Edible Oils",
  Seeds: "Raw Seeds",
  Cakes: "De-oiled Cakes",
};

const btnGold =
  "inline-flex items-center justify-center gap-2 rounded-lg bg-gold px-5 py-2.5 text-sm font-medium text-primary-foreground shadow-gold transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-55 cursor-pointer";
const btnGhost =
  "inline-flex items-center justify-center gap-2 rounded-lg border border-border px-4 py-2.5 text-sm font-medium text-foreground transition hover:border-primary hover:text-primary cursor-pointer";

export function ProductDetailModal({
  product,
  pricingConfig = DEFAULT_PRICING_LOGISTICS,
  stockAvailability = [],
  deliveryLocation = {},
  onDeliveryLocationChange,
  onClose,
  onAddToCart,
  onBuyNow,
  onOpenBasket,
}: {
  product: StorefrontProductView | null;
  pricingConfig?: PricingLogisticsConfig | undefined;
  stockAvailability?: PublicStockSnapshot[] | undefined;
  deliveryLocation?: DeliveryLocationInput | undefined;
  onDeliveryLocationChange?: ((next: DeliveryLocationInput) => void) | undefined;
  onClose: () => void;
  onAddToCart: (item: CartItem) => void;
  onBuyNow?: ((item: CartItem) => void) | undefined;
  onOpenBasket: () => void;
}) {
  const business = useBusiness();
  const activeVariants = (product?.packaging ?? []).filter((v) => v.is_active !== 0);
  const standardOptions = product
    ? getStandardOptionsForProduct(product.cat, activeVariants.length)
    : [];

  const [selectedKey, setSelectedKey] = useState("");
  const [packCountStr, setPackCountStr] = useState("10");
  const [packSizeStr, setPackSizeStr] = useState("");
  const [bulkQtyStr, setBulkQtyStr] = useState("100");
  const [error, setError] = useState("");
  const [addedFeedback, setAddedFeedback] = useState("");

  useEffect(() => {
    if (!product) return;
    setError("");
    setAddedFeedback("");
    const variants = product.packaging.filter((v) => v.is_active !== 0);
    if (variants.length > 0) {
      // For edible oils, prefer 15L tin as initial selection if available so default meets 100L MOQ cleanly
      const preferred =
        product.cat === "Oils"
          ? (variants.find((v) => v.pack_size === "15" || /15\s*l/i.test(v.name)) ?? variants[0]!)
          : variants[0]!;
      const parsed = parseConfiguredVariant(preferred, product.cat);
      const minOilPacks =
        product.cat === "Oils" && parsed.packSize && parsed.packSize > 0
          ? Math.max(10, Math.ceil(100 / parsed.packSize))
          : 10;
      setSelectedKey(`variant:${preferred.id}`);
      setPackCountStr(String(minOilPacks));
      setPackSizeStr("");
    } else {
      const opts = FAMILY_PACK_OPTIONS[product.cat];
      // Default Oils to 15L Tin if available for instant practical pack math, else first option
      const first =
        product.cat === "Oils" ? (opts.find((o) => o.key === "pack:tins") ?? opts[0]!) : opts[0]!;
      setSelectedKey(first.key);
      setPackCountStr("10");
      setPackSizeStr(first.suggestedPackSize ? String(first.suggestedPackSize) : "");
      setBulkQtyStr(product.cat === "Oils" ? "100" : "500");
    }
  }, [product?.id, product?.name]);

  useEffect(() => {
    if (!product) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [product, onClose]);

  if (!product) return null;

  const productRule = getProductPricingRule(pricingConfig, product.id, product.name, product.cat);
  const isOutOfStock = productRule.availability === "out_of_stock";

  const selectedVariant = selectedKey.startsWith("variant:")
    ? activeVariants.find((v) => `variant:${v.id}` === selectedKey)
    : undefined;
  const selectedStd = !selectedVariant
    ? (standardOptions.find((o) => o.key === selectedKey) ?? standardOptions[0]!)
    : undefined;

  // Build live PricingLineInput for instant dynamic price calculator
  let activeLineInput: PricingLineInput | null = null;
  let selectedPackLabelShort = "";
  const currentPackCountNum = Number(packCountStr);
  const currentBulkQtyNum = Number(bulkQtyStr);

  if (selectedVariant) {
    const parsed = parseConfiguredVariant(selectedVariant, product.cat);
    const cnt =
      Number.isFinite(currentPackCountNum) && currentPackCountNum > 0 ? currentPackCountNum : 0;
    selectedPackLabelShort = parsed.displayName;
    if (cnt > 0) {
      const totalQty = parsed.packSize ? Math.round(cnt * parsed.packSize * 1000) / 1000 : cnt;
      activeLineInput = {
        lineKey: `preview::${product.id}::${selectedVariant.id}`,
        productId: product.id,
        productName: product.name,
        categoryFamily: product.cat,
        packagingVariantId: selectedVariant.id,
        packagingMode: "configured",
        packagingLabel: parsed.packSize
          ? `${formatQty(cnt)} ${parsed.displayName} × ${formatQty(parsed.packSize)} ${parsed.baseUnit}`
          : `${formatQty(cnt)} ${parsed.displayName}`,
        packCount: cnt,
        packSize: parsed.packSize ?? undefined,
        baseUnit: parsed.baseUnit,
        totalQuantity: totalQty,
      };
    }
  } else if (selectedStd) {
    if (selectedStd.mode === "pack") {
      const cnt =
        Number.isFinite(currentPackCountNum) && currentPackCountNum > 0 ? currentPackCountNum : 0;
      const sz = Number(packSizeStr);
      selectedPackLabelShort =
        Number.isFinite(sz) && sz > 0
          ? `${formatQty(sz)} ${selectedStd.baseUnit} ${selectedStd.packUnitLabel ?? "pack"}`
          : selectedStd.label;
      if (cnt > 0 && Number.isFinite(sz) && sz > 0) {
        const totalQty = Math.round(cnt * sz * 1000) / 1000;
        activeLineInput = {
          lineKey: `preview::${product.id}::${selectedStd.key}`,
          productId: product.id,
          productName: product.name,
          categoryFamily: product.cat,
          packagingMode: "pack",
          packagingLabel: `${formatQty(cnt)} ${selectedStd.packUnitLabel ?? "packs"} × ${formatQty(sz)} ${selectedStd.baseUnit}`,
          packCount: cnt,
          packSize: sz,
          baseUnit: selectedStd.baseUnit,
          totalQuantity: totalQty,
        };
      }
    } else {
      const q = Number.isFinite(currentBulkQtyNum) && currentBulkQtyNum > 0 ? currentBulkQtyNum : 0;
      selectedPackLabelShort = `Bulk (${selectedStd.baseUnit})`;
      if (q > 0) {
        activeLineInput = {
          lineKey: `preview::${product.id}::${selectedStd.key}`,
          productId: product.id,
          productName: product.name,
          categoryFamily: product.cat,
          packagingMode: "bulk",
          packagingLabel: `Bulk (${selectedStd.baseUnit})`,
          baseUnit: selectedStd.baseUnit,
          totalQuantity: q,
        };
      }
    }
  }

  const liveEstimate = activeLineInput
    ? calculateOrderEstimate({
        lines: [activeLineInput],
        config: pricingConfig,
        location: deliveryLocation,
        stock: stockAvailability,
      })
    : null;
  const liveLine = liveEstimate?.lines[0] ?? null;

  const displayedMoq =
    product.moq ||
    (productRule.minOrderQty
      ? `${formatQty(productRule.minOrderQty)} ${productRule.rateUnit}`
      : "");

  function handleOptionChange(nextKey: string) {
    setSelectedKey(nextKey);
    setError("");
    setAddedFeedback("");
    if (!nextKey.startsWith("variant:")) {
      const opt = standardOptions.find((o) => o.key === nextKey);
      if (opt?.mode === "pack") {
        setPackSizeStr(opt.suggestedPackSize ? String(opt.suggestedPackSize) : "");
      }
    }
  }

  function stepPackCount(delta: number) {
    const cur = Number(packCountStr);
    const next = Math.max(1, (Number.isFinite(cur) && cur > 0 ? Math.floor(cur) : 0) + delta);
    setPackCountStr(String(next));
    setError("");
    setAddedFeedback("");
  }

  function stepBulkQty(delta: number) {
    const cur = Number(bulkQtyStr);
    const step = selectedStd?.baseUnit === "tonnes" ? 1 : 10;
    const next = Math.max(1, (Number.isFinite(cur) && cur > 0 ? cur : 0) + delta * step);
    setBulkQtyStr(String(next));
    setError("");
    setAddedFeedback("");
  }

  function buildValidatedItem(): { item: CartItem; feedback: string } | null {
    if (!product) return null;
    setError("");
    if (isOutOfStock) {
      setError(`${product.name} is currently out of stock.`);
      return null;
    }
    if (liveLine && !liveLine.moqMet) {
      setError(
        liveLine.moqMessage ||
          `Minimum order quantity for ${product.name} is ${formatQty(liveLine.minOrderQty ?? 0)} ${liveLine.rateUnit}.`,
      );
      return null;
    }
    if (liveLine?.restrictedInState) {
      setError(`${product.name} cannot be delivered to ${deliveryLocation.state}.`);
      return null;
    }

    if (selectedVariant) {
      const cnt = Number(packCountStr);
      if (!Number.isFinite(cnt) || cnt <= 0) {
        setError("Enter a valid number of packages greater than zero.");
        return null;
      }
      const parsed = parseConfiguredVariant(selectedVariant, product.cat);
      const item = buildPackCartItem({
        productId: product.id,
        productName: product.name,
        categoryFamily: product.cat,
        imgUrl: product.imgUrl,
        packagingVariantId: selectedVariant.id,
        packagingMode: "configured",
        packName: parsed.displayName,
        packUnitLabel: parsed.displayName,
        packCount: cnt,
        packSize: parsed.packSize ?? undefined,
        baseUnit: parsed.baseUnit,
      });
      return { item, feedback: `Added ${item.packagingLabel} to your cart.` };
    }

    if (!selectedStd) return null;
    if (selectedStd.mode === "pack") {
      const cnt = Number(packCountStr);
      const sz = Number(packSizeStr);
      if (!Number.isFinite(cnt) || cnt <= 0) {
        setError(`Enter a valid number of ${selectedStd.packUnitLabel}.`);
        return null;
      }
      if (!Number.isFinite(sz) || sz <= 0) {
        setError(`Enter the ${selectedStd.sizeUnitLabel} to calculate total quantity.`);
        return null;
      }
      const item = buildPackCartItem({
        productId: product.id,
        productName: product.name,
        categoryFamily: product.cat,
        imgUrl: product.imgUrl,
        packagingMode: "pack",
        packUnitLabel: selectedStd.packUnitLabel,
        packCount: cnt,
        packSize: sz,
        baseUnit: selectedStd.baseUnit,
      });
      return {
        item,
        feedback: `Added ${formatQty(item.totalQuantity)} ${item.baseUnit} (${item.packagingLabel}) to your cart.`,
      };
    }

    const q = Number(bulkQtyStr);
    if (!Number.isFinite(q) || q <= 0) {
      setError(`Enter a valid quantity in ${selectedStd.baseUnit}.`);
      return null;
    }
    const item = buildPackCartItem({
      productId: product.id,
      productName: product.name,
      categoryFamily: product.cat,
      imgUrl: product.imgUrl,
      packagingMode: "bulk",
      baseUnit: selectedStd.baseUnit,
      directQuantity: q,
    });
    return {
      item,
      feedback: `Added ${formatQty(item.totalQuantity)} ${item.baseUnit} to your cart.`,
    };
  }

  function handleAdd() {
    const built = buildValidatedItem();
    if (!built) return;
    onAddToCart(built.item);
    setAddedFeedback(built.feedback);
  }

  function handleBuyNow() {
    const built = buildValidatedItem();
    if (!built) return;
    if (onBuyNow) {
      onBuyNow(built.item);
    } else {
      onAddToCart(built.item);
      onClose();
      onOpenBasket();
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="product-modal-title"
      className="storefront-dialog fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6"
    >
      <div
        className="fixed inset-0 bg-background/80 backdrop-blur-sm"
        onClick={onClose}
        aria-hidden="true"
      />
      <div className="relative z-10 max-h-[92vh] w-full max-w-4xl overflow-y-auto rounded-2xl border border-border bg-card shadow-2xl">
        <button
          type="button"
          onClick={onClose}
          aria-label="Close product details"
          className="absolute right-4 top-4 z-10 rounded-full border border-border bg-background/85 p-2 text-muted-foreground transition hover:border-primary hover:text-foreground cursor-pointer"
        >
          <X className="h-4 w-4" />
        </button>

        <div className="grid md:grid-cols-[0.82fr_1.18fr]">
          {/* Left Column: Product Visual + Specifications */}
          <div className="flex flex-col border-b border-border bg-background/40 md:border-b-0 md:border-r">
            <div className="relative aspect-[4/3] w-full overflow-hidden bg-muted md:aspect-auto md:h-64">
              {product.imgUrl ? (
                <img
                  src={product.imgUrl}
                  alt={product.name}
                  className="h-full w-full object-cover"
                />
              ) : (
                <div className="flex h-full min-h-[200px] items-center justify-center bg-accent px-6 font-display text-5xl text-gold">
                  {product.name.split(" ")[0]}
                </div>
              )}
            </div>

            {!!product.images?.length && (
              <div className="grid grid-cols-3 gap-2 p-3">
                {product.images.map((img) => (
                  <a key={img.id} href={img.image_url} target="_blank" rel="noreferrer">
                    <img
                      loading="lazy"
                      className="aspect-square w-full rounded object-cover"
                      src={img.image_url}
                      alt={img.alt_text || product.name}
                    />
                  </a>
                ))}
              </div>
            )}
            <div className="flex flex-1 flex-col space-y-4 p-5 sm:p-6">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="eyebrow">{CAT_LABEL[product.cat]}</span>
                  {product.best && (
                    <span className="rounded-full border border-primary/40 bg-primary/10 px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-widest text-primary">
                      Bestseller
                    </span>
                  )}
                  {isOutOfStock ? (
                    <span className="rounded-full border border-destructive/40 bg-destructive/15 px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-widest text-destructive">
                      Out of Stock
                    </span>
                  ) : productRule.availability === "limited" ? (
                    <span className="rounded-full border border-amber-500/40 bg-amber-500/15 px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-widest text-amber-300">
                      Limited Stock
                    </span>
                  ) : null}
                </div>

                <h3
                  id="product-modal-title"
                  className="mt-2 font-display text-3xl leading-tight sm:text-4xl"
                >
                  {product.name}
                </h3>

                {/* Base Ex-Factory Rate */}
                <div className="mt-3 space-y-1">
                  <div className="flex flex-wrap items-baseline gap-2">
                    {productRule.ratePerUnitPaise !== null && productRule.ratePerUnitPaise > 0 ? (
                      <>
                        <span className="text-xl font-semibold text-primary tabular-nums">
                          {formatINR(productRule.ratePerUnitPaise)}
                        </span>
                        <span className="text-xs text-muted-foreground">
                          {formatRateUnitBadge(productRule)}
                        </span>
                      </>
                    ) : (
                      <span className="text-xs font-medium text-muted-foreground">
                        Commercial rate confirmed by Prime Fresh on request
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] leading-relaxed text-muted-foreground">
                    {EX_FACTORY_PRICING_NOTE}
                  </p>
                </div>

                <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
                  {product.description || product.note}
                </p>
              </div>

              {/* Delivery Timeline Banner */}
              {liveEstimate && (
                <div
                  className={`rounded-xl border px-3.5 py-3 text-xs ${
                    liveEstimate.deliveryTimeline.canPromiseWindow
                      ? "border-primary/25 bg-primary/5 text-foreground"
                      : "border-amber-500/35 bg-amber-500/10 text-amber-100"
                  }`}
                >
                  <p className="flex items-center gap-1.5 font-semibold">
                    <Truck className="h-3.5 w-3.5 shrink-0 text-primary" />
                    <span>Estimated Delivery: {liveEstimate.deliveryTimeline.label}</span>
                  </p>
                  <p className="mt-1 text-muted-foreground">
                    {liveEstimate.deliveryTimeline.detail}
                  </p>
                </div>
              )}

              {/* Configured Database Metadata */}
              {(displayedMoq ||
                product.specifications.length > 0 ||
                product.applications.length > 0 ||
                product.datasheetUrl) && (
                <div className="space-y-3 border-t border-border pt-4 text-xs">
                  {displayedMoq && (
                    <div className="flex items-center justify-between gap-2">
                      <span className="uppercase tracking-widest text-muted-foreground">
                        Minimum Order Quantity
                      </span>
                      <span className="font-medium text-foreground">{displayedMoq}</span>
                    </div>
                  )}

                  {product.specifications.length > 0 && (
                    <div>
                      <p className="mb-1.5 uppercase tracking-widest text-muted-foreground">
                        Specifications &amp; Grades
                      </p>
                      <dl className="divide-y divide-border rounded-lg border border-border bg-background/50">
                        {product.specifications.map((spec) => (
                          <div
                            key={spec.id}
                            className="flex items-center justify-between gap-3 px-3 py-1.5"
                          >
                            <dt className="text-muted-foreground">{spec.spec_key}</dt>
                            <dd className="font-medium text-foreground">
                              {spec.spec_value}
                              {spec.unit ? ` ${spec.unit}` : ""}
                            </dd>
                          </div>
                        ))}
                      </dl>
                    </div>
                  )}

                  {product.applications.length > 0 && (
                    <div>
                      <p className="mb-1.5 uppercase tracking-widest text-muted-foreground">
                        Applications
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {product.applications.map((app) => (
                          <span
                            key={app}
                            className="rounded-full border border-border bg-background/60 px-2.5 py-0.5 text-foreground"
                          >
                            {app}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}

                  {product.datasheetUrl && (
                    <a
                      href={product.datasheetUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 text-primary hover:underline"
                    >
                      View Product Datasheet <ExternalLink className="h-3 w-3" />
                    </a>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Right Column: Dynamic Packaging, Quantity, Transport & Live Price Breakdown */}
          <div className="flex flex-col p-5 sm:p-7 space-y-4">
            <div className="pr-8">
              <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-widest text-primary">
                <Package className="h-3.5 w-3.5" /> Select Packaging &amp; Quantity
              </p>
            </div>

            {/* 1. Packaging Selector */}
            <label className="block text-xs text-muted-foreground">
              Packaging Type
              <select
                aria-label="Packaging or unit format"
                value={selectedKey}
                onChange={(e) => handleOptionChange(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-input bg-background px-3 py-2.5 text-sm text-foreground outline-none focus:border-primary"
              >
                {activeVariants.length > 0 && (
                  <optgroup label="Product Packaging Options">
                    {activeVariants.map((v) => {
                      const parsed = parseConfiguredVariant(v, product.cat);
                      const packRate = productRule.packagingChargesPaise[v.id];
                      const chargeNote =
                        packRate !== undefined && packRate !== null
                          ? packRate === 0
                            ? " · No extra pack charge"
                            : ` · +${formatINR(packRate)}/pack`
                          : "";
                      return (
                        <option key={v.id} value={`variant:${v.id}`}>
                          {parsed.displayName}
                          {v.material ? ` (${v.material})` : ""}
                          {chargeNote}
                        </option>
                      );
                    })}
                  </optgroup>
                )}
                <optgroup
                  label={
                    activeVariants.length > 0
                      ? "Other Standard Packaging / Bulk"
                      : `Packaging Options (${CAT_LABEL[product.cat]})`
                  }
                >
                  {standardOptions.map((opt) => (
                    <option key={opt.key} value={opt.key}>
                      {opt.label}
                    </option>
                  ))}
                </optgroup>
              </select>
              {liveLine && liveLine.packCount > 0 && liveLine.packagingRatePaise === null && (
                <span className="mt-1.5 block text-[11px] text-amber-300/90">
                  Packaging availability and per-pack charges are provisional and will be confirmed
                  by {business.tradeName} in your quotation.
                </span>
              )}
            </label>

            {/* 2. Quantity Selector with + / - and Manual Entry */}
            {selectedVariant ? (
              <div>
                <span className="block text-xs text-muted-foreground">Number of Packages</span>
                <div className="mt-1.5 flex items-center gap-2">
                  <button
                    type="button"
                    aria-label="Decrease packages"
                    onClick={() => stepPackCount(-1)}
                    className="rounded-lg border border-border bg-background p-2.5 text-foreground transition hover:border-primary cursor-pointer"
                  >
                    <Minus className="h-4 w-4" />
                  </button>
                  <input
                    type="number"
                    min="1"
                    step="1"
                    aria-label="Number of packs"
                    value={packCountStr}
                    onChange={(e) => {
                      setPackCountStr(e.target.value);
                      setError("");
                      setAddedFeedback("");
                    }}
                    className="w-full rounded-lg border border-input bg-background px-3 py-2 text-center text-sm font-medium text-foreground outline-none focus:border-primary tabular-nums"
                  />
                  <button
                    type="button"
                    aria-label="Increase packages"
                    onClick={() => stepPackCount(1)}
                    className="rounded-lg border border-border bg-background p-2.5 text-foreground transition hover:border-primary cursor-pointer"
                  >
                    <Plus className="h-4 w-4" />
                  </button>
                </div>
              </div>
            ) : selectedStd?.mode === "pack" ? (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="modal-pack-count" className="block text-xs text-muted-foreground">
                    Number of {selectedStd.packUnitLabel}
                  </label>
                  <div className="mt-1.5 flex items-center gap-1.5">
                    <button
                      type="button"
                      aria-label={`Decrease ${selectedStd.packUnitLabel}`}
                      onClick={() => stepPackCount(-1)}
                      className="rounded-lg border border-border bg-background p-2.5 text-foreground transition hover:border-primary cursor-pointer"
                    >
                      <Minus className="h-3.5 w-3.5" />
                    </button>
                    <input
                      id="modal-pack-count"
                      type="number"
                      min="1"
                      step="1"
                      value={packCountStr}
                      onChange={(e) => {
                        setPackCountStr(e.target.value);
                        setError("");
                        setAddedFeedback("");
                      }}
                      className="w-full rounded-lg border border-input bg-background px-2.5 py-2 text-center text-sm font-medium text-foreground outline-none focus:border-primary tabular-nums"
                    />
                    <button
                      type="button"
                      aria-label={`Increase ${selectedStd.packUnitLabel}`}
                      onClick={() => stepPackCount(1)}
                      className="rounded-lg border border-border bg-background p-2.5 text-foreground transition hover:border-primary cursor-pointer"
                    >
                      <Plus className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
                <label className="block text-xs text-muted-foreground">
                  Size ({selectedStd.sizeUnitLabel})
                  <input
                    type="number"
                    min="0.5"
                    step="any"
                    value={packSizeStr}
                    onChange={(e) => {
                      setPackSizeStr(e.target.value);
                      setError("");
                      setAddedFeedback("");
                    }}
                    className="mt-1.5 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm text-foreground outline-none focus:border-primary tabular-nums"
                  />
                </label>
              </div>
            ) : (
              <div>
                <label htmlFor="modal-bulk-qty" className="block text-xs text-muted-foreground">
                  Quantity ({selectedStd?.baseUnit ?? "litres"})
                </label>
                <div className="mt-1.5 flex items-center gap-2">
                  <button
                    type="button"
                    aria-label="Decrease quantity"
                    onClick={() => stepBulkQty(-1)}
                    className="rounded-lg border border-border bg-background p-2.5 text-foreground transition hover:border-primary cursor-pointer"
                  >
                    <Minus className="h-4 w-4" />
                  </button>
                  <input
                    id="modal-bulk-qty"
                    type="number"
                    min="1"
                    step="any"
                    value={bulkQtyStr}
                    onChange={(e) => {
                      setBulkQtyStr(e.target.value);
                      setError("");
                      setAddedFeedback("");
                    }}
                    className="w-full rounded-lg border border-input bg-background px-3 py-2 text-center text-sm font-medium text-foreground outline-none focus:border-primary tabular-nums"
                  />
                  <button
                    type="button"
                    aria-label="Increase quantity"
                    onClick={() => stepBulkQty(1)}
                    className="rounded-lg border border-border bg-background p-2.5 text-foreground transition hover:border-primary cursor-pointer"
                  >
                    <Plus className="h-4 w-4" />
                  </button>
                </div>
              </div>
            )}

            {/* 3. Delivery Location Estimator (updates transport & delivery window instantly) */}
            {onDeliveryLocationChange && (
              <div className="rounded-xl border border-border bg-background/50 p-3.5 space-y-2.5">
                <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-widest text-muted-foreground">
                  <MapPin className="h-3.5 w-3.5 text-primary" /> Delivery Location (for Transport
                  &amp; Timeline Estimate)
                </p>
                <div className="grid gap-2.5 sm:grid-cols-2">
                  <label className="text-xs text-muted-foreground">
                    State
                    <select
                      aria-label="Delivery state"
                      value={deliveryLocation.state ?? ""}
                      onChange={(e) =>
                        onDeliveryLocationChange({
                          ...deliveryLocation,
                          state: e.target.value,
                        })
                      }
                      className="mt-1 w-full rounded-lg border border-input bg-card px-2.5 py-2 text-xs text-foreground outline-none focus:border-primary"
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
                      aria-label="Delivery PIN code"
                      placeholder="e.g. 302013"
                      value={deliveryLocation.pincode ?? ""}
                      onChange={(e) =>
                        onDeliveryLocationChange({
                          ...deliveryLocation,
                          pincode: e.target.value.replace(/\D/g, "").slice(0, 6),
                        })
                      }
                      className="mt-1 w-full rounded-lg border border-input bg-card px-2.5 py-2 text-xs text-foreground outline-none focus:border-primary tabular-nums"
                    />
                  </label>
                </div>
              </div>
            )}

            {/* 4. Estimated Order Summary & Transparent Price Breakdown */}
            {liveEstimate && liveLine && (
              <div className="rounded-xl border border-primary/25 bg-primary/[0.04] p-4 space-y-3 text-xs">
                <div className="flex items-center justify-between gap-2 border-b border-border/80 pb-2">
                  <p className="font-semibold uppercase tracking-widest text-primary">
                    Estimated Order Summary
                  </p>
                  <span className="font-semibold text-foreground tabular-nums">
                    {formatQty(liveLine.totalQuantity)} {liveLine.baseUnit}
                  </span>
                </div>

                {/* Quantity & Packaging Recap */}
                <dl className="space-y-1.5 text-muted-foreground">
                  <div className="flex justify-between gap-2">
                    <dt>Packaging</dt>
                    <dd className="text-right font-medium text-foreground">
                      {selectedPackLabelShort}
                    </dd>
                  </div>
                  {liveLine.packCount > 0 && (
                    <div className="flex justify-between gap-2">
                      <dt>Number of Packages</dt>
                      <dd className="font-medium text-foreground tabular-nums">
                        {formatQty(liveLine.packCount)}
                      </dd>
                    </div>
                  )}
                  <div className="flex justify-between gap-2">
                    <dt>Total {product.cat === "Oils" ? "Oil" : "Product"} Quantity</dt>
                    <dd className="font-semibold text-foreground tabular-nums">
                      {formatQty(liveLine.totalQuantity)} {liveLine.baseUnit}
                    </dd>
                  </div>
                </dl>

                {/* Price Breakdown */}
                <dl className="space-y-1.5 border-t border-border/80 pt-2.5 text-muted-foreground">
                  <div className="flex justify-between gap-2">
                    <dt>
                      Product Base Price{" "}
                      {liveLine.rateUnitConfirmed
                        ? `(per ${liveLine.rateUnit === "litres" ? "litre" : "kg"})`
                        : "(ex-factory; unit pending)"}
                    </dt>
                    <dd className="font-medium text-foreground tabular-nums">
                      {liveLine.unitRatePaise !== null && liveLine.unitRatePaise > 0
                        ? formatINR(liveLine.unitRatePaise)
                        : "Requires confirmation"}
                    </dd>
                  </div>

                  <div className="flex justify-between gap-2">
                    <dt>Base Product Cost</dt>
                    <dd className="font-medium text-foreground tabular-nums">
                      {liveLine.productCostPaise !== null
                        ? formatINR(liveLine.productCostPaise)
                        : "Requires confirmation"}
                    </dd>
                  </div>

                  <div className="flex justify-between gap-2">
                    <dt>GST (5%)</dt>
                    <dd className="font-medium text-foreground tabular-nums">
                      {liveLine.gstPaise !== null
                        ? formatINR(liveLine.gstPaise)
                        : "Requires confirmation"}
                    </dd>
                  </div>

                  <div className="flex justify-between gap-2">
                    <dt>Packaging Charges</dt>
                    <dd className="font-medium text-foreground tabular-nums">
                      {liveLine.packagingCostPaise !== null ? (
                        formatINR(liveLine.packagingCostPaise)
                      ) : (
                        <span className="text-amber-300">{PACKAGING_TBC_MESSAGE}</span>
                      )}
                    </dd>
                  </div>

                  <div className="flex justify-between gap-2">
                    <dt>
                      Transportation
                      {liveEstimate.transportZoneName ? ` (${liveEstimate.transportZoneName})` : ""}
                    </dt>
                    <dd className="text-right font-medium text-foreground tabular-nums">
                      {liveEstimate.transportStatus === "free" ? (
                        "Free"
                      ) : liveEstimate.transportStatus === "estimated" &&
                        liveEstimate.transportChargePaise !== null ? (
                        formatINR(liveEstimate.transportChargePaise)
                      ) : liveEstimate.transportStatus === "unserviceable" ? (
                        "Unavailable"
                      ) : (
                        <span className="text-amber-300">{TRANSPORT_TBC_MESSAGE}</span>
                      )}
                    </dd>
                  </div>

                  {liveEstimate.otherCharges.map((chg) => (
                    <div key={chg.id} className="flex justify-between gap-2">
                      <dt>{chg.label}</dt>
                      <dd className="font-medium text-foreground tabular-nums">
                        {formatINR(chg.amountPaise)}
                      </dd>
                    </div>
                  ))}

                  <div className="flex items-start justify-between gap-2 border-t border-border/80 pt-2 text-sm">
                    <dt className="font-semibold text-foreground">
                      <span>
                        {liveEstimate.hasPendingCharges
                          ? "Estimated Subtotal (incl. 5% GST)"
                          : "Estimated Grand Total (incl. 5% GST)"}
                      </span>
                      {liveEstimate.hasPendingCharges &&
                        liveEstimate.pendingChargeLabels.length > 0 && (
                          <span className="mt-0.5 block text-[11px] font-normal text-muted-foreground">
                            Excluding pending {liveEstimate.pendingChargeLabels.join(" & ")} charges
                          </span>
                        )}
                    </dt>
                    <dd className="font-semibold text-primary tabular-nums shrink-0">
                      {liveEstimate.estimatedGrandTotalPaise !== null
                        ? formatINR(liveEstimate.estimatedGrandTotalPaise)
                        : "Price Confirmation Required"}
                    </dd>
                  </div>
                </dl>

                <p className="rounded-lg border border-amber-500/25 bg-amber-500/10 px-2.5 py-2 text-[11px] leading-relaxed text-amber-200">
                  {PENDING_CHARGES_NOTICE}
                </p>

                <p className="text-[11px] leading-relaxed text-muted-foreground">
                  {EX_FACTORY_PRICING_NOTE}
                </p>
              </div>
            )}

            {/* MOQ / Stock / Restriction Warning */}
            {liveLine && !liveLine.moqMet && liveLine.moqMessage && (
              <p
                className="flex items-center gap-1.5 text-xs font-medium text-amber-300"
                role="alert"
              >
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                {liveLine.moqMessage}
              </p>
            )}

            {error && (
              <p className="text-xs text-destructive" role="alert">
                {error}
              </p>
            )}

            {addedFeedback && (
              <div
                role="status"
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-200"
              >
                <span className="inline-flex items-center gap-1.5">
                  <Check className="h-3.5 w-3.5 shrink-0" /> {addedFeedback}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenBasket();
                  }}
                  className="font-semibold text-primary underline cursor-pointer"
                >
                  Open Cart
                </button>
              </div>
            )}

            <div className="product-detail-actions mt-auto flex flex-wrap gap-2.5 pt-1">
              <button
                type="button"
                disabled={isOutOfStock}
                onClick={handleAdd}
                className={`${btnGhost} flex-1 border-primary/50`}
              >
                <ShoppingBag className="h-4 w-4 text-primary" />
                {isOutOfStock ? "Currently Out of Stock" : "Add to Cart"}
              </button>
              <button
                type="button"
                disabled={isOutOfStock}
                onClick={handleBuyNow}
                className={`${btnGold} flex-1`}
              >
                <Zap className="h-4 w-4" />
                Buy Now
              </button>
              <button type="button" onClick={onClose} className={btnGhost}>
                Close
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
