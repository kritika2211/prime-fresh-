import { useMemo, useState } from "react";
import { Check, Info, ShoppingBag, Zap } from "lucide-react";
import { formatINR, type QuantityUnit } from "@backend/models/types";
import {
  EDIBLE_OIL_MOQ_LITRES,
  getProductPricingRule,
  type PricingLogisticsConfig,
} from "@backend/models/pricing";
import {
  FAMILY_PACK_OPTIONS,
  buildPackCartItem,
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
  const effectiveMin = minOrderQty ?? (family === "Oils" ? EDIBLE_OIL_MOQ_LITRES : null);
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

  // MOQ-compliant default packaging choice for direct Add to Cart / Buy Now actions
  const defaultChoice = useMemo(() => {
    if (product.cat === "Oils") {
      return choices.find((c) => /15\s*l/i.test(c.label) || c.packSize === 15) ?? choices[0]!;
    }
    return choices.find((c) => c.packSize === 50 || c.packSize === 25) ?? choices[0]!;
  }, [choices, product.cat]);

  const [addedToast, setAddedToast] = useState(false);

  function buildDefaultCartItem(): CartItem | null {
    if (isOutOfStock) return null;
    const qty = defaultQtyForChoice(defaultChoice, pRule.minOrderQty, product.cat);

    if (defaultChoice.mode === "configured") {
      return buildPackCartItem({
        productId: product.id,
        productName: product.name,
        categoryFamily: product.cat,
        imgUrl: product.imgUrl,
        packagingVariantId: defaultChoice.variantId,
        packagingMode: "configured",
        packName: defaultChoice.packName,
        packUnitLabel: defaultChoice.packUnitLabel,
        packCount: qty,
        packSize: defaultChoice.packSize ?? undefined,
        baseUnit: defaultChoice.baseUnit,
      });
    }

    if (defaultChoice.mode === "pack") {
      return buildPackCartItem({
        productId: product.id,
        productName: product.name,
        categoryFamily: product.cat,
        imgUrl: product.imgUrl,
        packagingMode: "pack",
        packUnitLabel: defaultChoice.packUnitLabel,
        packCount: qty,
        packSize: defaultChoice.packSize ?? undefined,
        baseUnit: defaultChoice.baseUnit,
      });
    }

    return buildPackCartItem({
      productId: product.id,
      productName: product.name,
      categoryFamily: product.cat,
      imgUrl: product.imgUrl,
      packagingMode: "bulk",
      baseUnit: defaultChoice.baseUnit,
      directQuantity: qty,
    });
  }

  function handleAddClick() {
    const item = buildDefaultCartItem();
    if (!item) return;
    onAddToCart(item);
    setAddedToast(true);
    window.setTimeout(() => setAddedToast(false), 2400);
  }

  function handleBuyNowClick() {
    const item = buildDefaultCartItem();
    if (!item) return;
    onBuyNow(item);
  }

  return (
    <article className="catalog-card group flex h-full w-full flex-col overflow-hidden rounded-2xl border border-border bg-card transition hover:border-primary/50">
      {/* Clickable product image -> opens full product details modal */}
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

      <div className="catalog-card-content flex flex-1 flex-col p-5">
        <div className="catalog-card-meta flex items-center justify-between text-xs text-muted-foreground">
          <span>
            {String(index + 1).padStart(2, "0")} · {CAT_LABEL[product.cat]}
          </span>
          {isOutOfStock ? (
            <span className="text-[11px] font-medium text-destructive">Out of stock</span>
          ) : product.best ? (
            <span className="eyebrow">Bestseller</span>
          ) : null}
        </div>

        <button
          type="button"
          onClick={() => onOpenDetails(product)}
          className="catalog-card-title mt-2 text-left font-display text-2xl leading-snug text-foreground transition hover:text-primary cursor-pointer"
        >
          {product.name}
        </button>

        <p className="catalog-card-price hidden">
          {pRule.ratePerUnitPaise !== null && pRule.ratePerUnitPaise > 0 ? (
            <>
              {formatINR(pRule.ratePerUnitPaise)}{" "}
              <span>/ {pRule.rateUnit === "litres" ? "litre" : "kg"}</span>
            </>
          ) : (
            "Price on request"
          )}
        </p>
        {/* Clean action buttons only on first sight: Know More, Add to Cart, Buy Now */}
        <div className="catalog-card-actions mt-auto space-y-2 pt-5">
          <button
            type="button"
            onClick={() => onOpenDetails(product)}
            aria-label={`Know More — ${product.name}`}
            className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-border bg-background/60 px-3 py-2 text-xs font-medium text-foreground transition hover:border-primary hover:text-primary cursor-pointer"
          >
            <Info className="h-3.5 w-3.5 text-primary" />
            Know More
          </button>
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
        </div>
      </div>
    </article>
  );
}
