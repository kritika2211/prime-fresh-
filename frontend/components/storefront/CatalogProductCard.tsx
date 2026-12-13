import { useMemo, useState } from "react";
import { Check, Minus, Plus, ShoppingBag, Zap } from "lucide-react";
import { formatINR, type QuantityUnit } from "@backend/models/types";
import {
  EDIBLE_OIL_MOQ_LITRES,
  EDIBLE_OIL_MOQ_MESSAGE,
  getProductPricingRule,
  type PricingLogisticsConfig,
} from "@backend/models/pricing";
import {
  FAMILY_PACK_OPTIONS,
  buildPackCartItem,
  formatQty,
  parseConfiguredVariant,
  type CartItem,
} from "@frontend/services/cart";
import type { StorefrontProductView } from "./ProductDetailModal";

const CAT_LABEL = {
  Oils: "Edible Oils",
  Seeds: "Raw Seeds",
  Cakes: "De-oiled Cakes",
} as const;

type CardPackChoice = {
  key: string;
  label: string;
  mode: "configured" | "pack" | "bulk";
  variantId?: string | undefined;
  packName?: string | undefined;
  packUnitLabel?: string | undefined;
  packSize: number | null;
  baseUnit: QuantityUnit;
};

function buildCardPackChoices(product: StorefrontProductView): CardPackChoice[] {
  const activeVariants = (product.packaging ?? []).filter((v) => v.is_active !== 0);
  const choices: CardPackChoice[] = [];

  for (const v of activeVariants) {
    const parsed = parseConfiguredVariant(v, product.cat);
    choices.push({
      key: `variant:${v.id}`,
      label: parsed.displayName,
      mode: "configured",
      variantId: v.id,
      packName: parsed.displayName,
      packUnitLabel: parsed.displayName,
      packSize: parsed.packSize,
      baseUnit: parsed.baseUnit,
    });
  }

  for (const std of FAMILY_PACK_OPTIONS[product.cat]) {
    if (std.mode === "pack") {
      const sz = std.suggestedPackSize ?? (product.cat === "Oils" ? 15 : 50);
      const shortLabel =
        std.packUnitLabel === "bottles"
          ? `${sz}L Bottle`
          : std.packUnitLabel === "jars"
            ? `${sz}L Jar`
            : std.packUnitLabel === "tins"
              ? `${sz}L Tin`
              : std.packUnitLabel === "drums"
                ? `${sz}L Drum`
                : std.packUnitLabel === "bags"
                  ? `${sz} kg Bag`
                  : `${sz} kg Container`;
      // Avoid duplicating an identical label if configured variant already covers it
      if (choices.some((c) => c.label.toLowerCase() === shortLabel.toLowerCase())) continue;
      choices.push({
        key: std.key,
        label: shortLabel,
        mode: "pack",
        packUnitLabel: std.packUnitLabel,
        packSize: sz,
        baseUnit: std.baseUnit,
      });
    } else {
      choices.push({
        key: std.key,
        label: `Bulk (${std.baseUnit})`,
        mode: "bulk",
        packSize: null,
        baseUnit: std.baseUnit,
      });
    }
  }

  return choices;
}

function defaultQtyForChoice(
  choice: CardPackChoice,
  minOrderQty: number | null,
  family: StorefrontProductView["cat"],
): number {
  const effectiveMin =
    minOrderQty ?? (family === "Oils" ? EDIBLE_OIL_MOQ_LITRES : null);
  if (choice.mode === "bulk") {
    if (choice.baseUnit === "tonnes") return 1;
    return effectiveMin ?? (family === "Oils" ? 100 : 50);
  }
  if (choice.packSize && choice.packSize > 0) {
    if (effectiveMin && effectiveMin > 0) {
      return Math.max(1, Math.ceil(effectiveMin / choice.packSize));
    }
    return 1;
  }
  return effectiveMin ?? 1;
}

export function CatalogProductCard({
  product,
  index,
  pricingConfig,
  onOpenDetails,
  onAddToCart,
  onBuyNow,
}: {
  product: StorefrontProductView;
  index: number;
  pricingConfig: PricingLogisticsConfig;
  onOpenDetails: (product: StorefrontProductView) => void;
  onAddToCart: (item: CartItem) => void;
  onBuyNow: (item: CartItem) => void;
}) {
  const pRule = getProductPricingRule(pricingConfig, product.id, product.name, product.cat);
  const isOutOfStock = pRule.availability === "out_of_stock";

  const choices = useMemo(() => buildCardPackChoices(product), [product]);

  // Prefer 15L tin / 50kg bag / first configured variant for a crisp default
  const initialChoice = useMemo(() => {
    if (product.cat === "Oils") {
      return (
        choices.find((c) => /15\s*l/i.test(c.label) || c.packSize === 15) ??
        choices[0]!
      );
    }
    return (
      choices.find((c) => c.packSize === 50 || c.packSize === 25) ??
      choices[0]!
    );
  }, [choices, product.cat]);

  const [selectedKey, setSelectedKey] = useState(initialChoice.key);
  const activeChoice = choices.find((c) => c.key === selectedKey) ?? initialChoice;

  const [qtyStr, setQtyStr] = useState(() =>
    String(defaultQtyForChoice(initialChoice, pRule.minOrderQty, product.cat)),
  );
  const [cardError, setCardError] = useState("");
  const [addedToast, setAddedToast] = useState(false);

  const qtyNum = Number(qtyStr);
  const validQty = Number.isFinite(qtyNum) && qtyNum > 0 ? qtyNum : 0;
  const totalBaseQty =
    activeChoice.mode === "bulk"
      ? validQty
      : activeChoice.packSize && activeChoice.packSize > 0
        ? Math.round(validQty * activeChoice.packSize * 1000) / 1000
        : validQty;

  const effectiveMoq =
    pRule.minOrderQty ?? (product.cat === "Oils" ? EDIBLE_OIL_MOQ_LITRES : null);
  const moqCheckQty =
    activeChoice.baseUnit === "tonnes" ? totalBaseQty * 1000 : totalBaseQty;
  const moqViolated =
    effectiveMoq !== null && effectiveMoq > 0 && validQty > 0 && moqCheckQty < effectiveMoq;

  const baseGoodsCostPaise =
    pRule.ratePerUnitPaise && pRule.ratePerUnitPaise > 0 && totalBaseQty > 0
      ? Math.round(
          (activeChoice.baseUnit === "tonnes" ? totalBaseQty * 1000 : totalBaseQty) *
            pRule.ratePerUnitPaise,
        )
      : null;

  const rateDisplay = isOutOfStock
    ? "Out of stock"
    : pRule.ratePerUnitPaise && pRule.ratePerUnitPaise > 0
      ? `${formatINR(pRule.ratePerUnitPaise)} / ${pRule.rateUnit === "litres" ? "litre" : "kg"} · Ex-factory`
      : "Ex-factory rate on request";

  function handlePackChange(nextKey: string) {
    setSelectedKey(nextKey);
    setCardError("");
    const nextChoice = choices.find((c) => c.key === nextKey);
    if (nextChoice) {
      setQtyStr(String(defaultQtyForChoice(nextChoice, pRule.minOrderQty, product.cat)));
    }
  }

  function stepQty(delta: number) {
    setCardError("");
    const cur = Number(qtyStr);
    const step = activeChoice.mode === "bulk" && activeChoice.baseUnit !== "tonnes" ? 10 : 1;
    const next = Math.max(1, (Number.isFinite(cur) && cur > 0 ? cur : 0) + delta * step);
    setQtyStr(String(next));
  }

  function buildValidatedCartItem(): CartItem | null {
    setCardError("");
    if (isOutOfStock) {
      setCardError(`${product.name} is currently out of stock.`);
      return null;
    }
    if (!(validQty > 0)) {
      setCardError("Enter a quantity greater than zero.");
      return null;
    }
    if (effectiveMoq !== null && effectiveMoq > 0 && moqCheckQty < effectiveMoq) {
      setCardError(
        product.cat === "Oils" && effectiveMoq === EDIBLE_OIL_MOQ_LITRES
          ? EDIBLE_OIL_MOQ_MESSAGE
          : `Minimum order quantity for ${product.name} is ${formatQty(effectiveMoq)} ${pRule.rateUnit}.`,
      );
      return null;
    }

    if (activeChoice.mode === "configured") {
      return buildPackCartItem({
        productId: product.id,
        productName: product.name,
        categoryFamily: product.cat,
        imgUrl: product.imgUrl,
        packagingVariantId: activeChoice.variantId,
        packagingMode: "configured",
        packName: activeChoice.packName,
        packUnitLabel: activeChoice.packUnitLabel,
        packCount: validQty,
        packSize: activeChoice.packSize ?? undefined,
        baseUnit: activeChoice.baseUnit,
      });
    }

    if (activeChoice.mode === "pack") {
      return buildPackCartItem({
        productId: product.id,
        productName: product.name,
        categoryFamily: product.cat,
        imgUrl: product.imgUrl,
        packagingMode: "pack",
        packUnitLabel: activeChoice.packUnitLabel,
        packCount: validQty,
        packSize: activeChoice.packSize ?? undefined,
        baseUnit: activeChoice.baseUnit,
      });
    }

    return buildPackCartItem({
      productId: product.id,
      productName: product.name,
      categoryFamily: product.cat,
      imgUrl: product.imgUrl,
      packagingMode: "bulk",
      baseUnit: activeChoice.baseUnit,
      directQuantity: validQty,
    });
  }

  function handleAddClick() {
    const item = buildValidatedCartItem();
    if (!item) return;
    onAddToCart(item);
    setAddedToast(true);
    window.setTimeout(() => setAddedToast(false), 2400);
  }

  function handleBuyNowClick() {
    const item = buildValidatedCartItem();
    if (!item) return;
    onBuyNow(item);
  }

  const unitWord =
    activeChoice.mode === "bulk"
      ? activeChoice.baseUnit
      : activeChoice.packUnitLabel || "packs";

  return (
    <article className="group flex h-full w-full flex-col overflow-hidden rounded-2xl border border-border bg-card transition hover:border-primary/50">
      {/* Clickable visual header -> opens full Product Details & Price Breakdown Modal */}
      <button
        type="button"
        onClick={() => onOpenDetails(product)}
        aria-label={`View details for ${product.name}`}
        className="block w-full text-left cursor-pointer"
      >
        <div className="aspect-[4/3] w-full overflow-hidden bg-muted">
          {product.imgUrl ? (
            <img
              src={product.imgUrl}
              alt={product.name}
              loading="lazy"
              className="h-full w-full object-cover transition duration-700 group-hover:scale-105"
            />
          ) : (
            <div className="flex h-full items-center justify-center bg-accent font-display text-5xl text-gold">
              {product.name.split(" ")[0]}
            </div>
          )}
        </div>
      </button>

      <div className="flex flex-1 flex-col p-5">
        <div className="flex items-center justify-between text-xs text-muted-foreground">
          <span>
            {String(index + 1).padStart(2, "0")} · {CAT_LABEL[product.cat]}
          </span>
          {product.best && <span className="eyebrow">Bestseller</span>}
        </div>

        <button
          type="button"
          onClick={() => onOpenDetails(product)}
          className="mt-2 text-left font-display text-2xl leading-snug text-foreground transition hover:text-primary cursor-pointer"
        >
          {product.name}
        </button>

        <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{product.note}</p>

        {/* Price + MOQ */}
        <div className="mt-3 space-y-0.5">
          <p
            className={`text-sm font-semibold tabular-nums ${
              isOutOfStock ? "text-destructive" : "text-primary"
            }`}
          >
            {rateDisplay}
          </p>
          {effectiveMoq !== null && effectiveMoq > 0 && (
            <p className="text-[11px] text-muted-foreground">
              MOQ: {formatQty(effectiveMoq)} {pRule.rateUnit}
            </p>
          )}
        </div>

        {/* Inline Packaging + Quantity Controls */}
        <div className="mt-4 space-y-2.5 border-t border-border pt-3.5">
          <label className="block text-[11px] text-muted-foreground">
            Packaging
            <select
              aria-label={`Packaging for ${product.name}`}
              value={activeChoice.key}
              onChange={(e) => handlePackChange(e.target.value)}
              disabled={isOutOfStock}
              className="mt-1 w-full rounded-lg border border-input bg-background px-2.5 py-2 text-xs text-foreground outline-none focus:border-primary disabled:opacity-50"
            >
              {choices.map((c) => (
                <option key={c.key} value={c.key}>
                  {c.label}
                </option>
              ))}
            </select>
          </label>

          <div>
            <div className="flex items-center justify-between text-[11px] text-muted-foreground">
              <span>Quantity ({unitWord})</span>
              {totalBaseQty > 0 && (
                <span className="font-medium text-foreground tabular-nums">
                  {formatQty(totalBaseQty)} {activeChoice.baseUnit}
                  {baseGoodsCostPaise !== null ? ` · ${formatINR(baseGoodsCostPaise)}` : ""}
                </span>
              )}
            </div>
            <div className="mt-1 flex items-center gap-1.5">
              <button
                type="button"
                disabled={isOutOfStock}
                aria-label={`Decrease quantity for ${product.name}`}
                onClick={() => stepQty(-1)}
                className="rounded-lg border border-border bg-background p-2 text-foreground transition hover:border-primary disabled:opacity-50 cursor-pointer"
              >
                <Minus className="h-3.5 w-3.5" />
              </button>
              <input
                type="number"
                min="1"
                step="any"
                disabled={isOutOfStock}
                aria-label={`Quantity for ${product.name}`}
                value={qtyStr}
                onChange={(e) => {
                  setQtyStr(e.target.value);
                  setCardError("");
                }}
                className="w-full rounded-lg border border-input bg-background px-2.5 py-1.5 text-center text-xs font-medium text-foreground outline-none focus:border-primary tabular-nums disabled:opacity-50"
              />
              <button
                type="button"
                disabled={isOutOfStock}
                aria-label={`Increase quantity for ${product.name}`}
                onClick={() => stepQty(1)}
                className="rounded-lg border border-border bg-background p-2 text-foreground transition hover:border-primary disabled:opacity-50 cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {(cardError || moqViolated) && (
            <p className="text-[11px] font-medium text-amber-300" role="alert">
              {cardError ||
                (product.cat === "Oils" && effectiveMoq === EDIBLE_OIL_MOQ_LITRES
                  ? EDIBLE_OIL_MOQ_MESSAGE
                  : `Minimum order quantity is ${formatQty(effectiveMoq ?? 0)} ${pRule.rateUnit}.`)}
            </p>
          )}
        </div>

        {/* Add to Cart + Buy Now Action Buttons */}
        <div className="mt-auto pt-4 space-y-2">
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              disabled={isOutOfStock}
              onClick={handleAddClick}
              aria-label={`Add to Cart — ${product.name}`}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-primary/50 bg-background px-3 py-2 text-xs font-semibold text-foreground transition hover:border-primary hover:bg-primary/10 disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
            >
              {addedToast ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-400" />
                  Added
                </>
              ) : (
                <>
                  <ShoppingBag className="h-3.5 w-3.5 text-primary" />
                  Add to Cart
                </>
              )}
            </button>
            <button
              type="button"
              disabled={isOutOfStock}
              onClick={handleBuyNowClick}
              aria-label={`Buy Now — ${product.name}`}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-gold px-3 py-2 text-xs font-semibold text-primary-foreground shadow-gold transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
            >
              <Zap className="h-3.5 w-3.5" />
              Buy Now
            </button>
          </div>
          <button
            type="button"
            onClick={() => onOpenDetails(product)}
            className="w-full text-center text-[11px] text-muted-foreground transition hover:text-primary cursor-pointer"
          >
            View full details &amp; price breakdown →
          </button>
        </div>
      </div>
    </article>
  );
}
