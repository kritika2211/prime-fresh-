import type {
  BulkOrderItemInput,
  PackagingVariantRow,
  ProductDetail,
  ProductFamily,
  QuantityUnit,
} from "@backend/models/types";
import type { DeliveryLocationInput, PricingLineInput } from "@backend/models/pricing";

export const CART_STORAGE_KEY = "pf_b2b_order_basket_v1";
export const DELIVERY_LOC_STORAGE_KEY = "pf_b2b_delivery_loc_v1";

export type CartItem = {
  lineKey: string;
  productId: string;
  productName: string;
  categoryFamily: ProductFamily;
  imgUrl?: string | undefined;
  packagingVariantId?: string | undefined;
  packagingMode: "configured" | "pack" | "bulk";
  packagingLabel: string;
  packUnitLabel?: string | undefined;
  packCount?: number | undefined;
  packSize?: number | undefined;
  baseUnit: QuantityUnit;
  totalQuantity: number;
};

export type PackOptionDef = {
  key: string;
  mode: "pack" | "bulk";
  label: string;
  packUnitLabel?: string;
  baseUnit: QuantityUnit;
  sizeUnitLabel?: string;
  suggestedPackSize?: number;
};

export const FAMILY_PACK_OPTIONS: Record<ProductFamily, PackOptionDef[]> = {
  Oils: [
    {
      key: "bulk:litres",
      mode: "bulk",
      label: "Custom Bulk Quantity (Litres)",
      baseUnit: "litres",
    },
    {
      key: "pack:bottles",
      mode: "pack",
      label: "1 Litre Bottle (specify litres per bottle)",
      packUnitLabel: "bottles",
      baseUnit: "litres",
      sizeUnitLabel: "litres / bottle",
      suggestedPackSize: 1,
    },
    {
      key: "pack:cans",
      mode: "pack",
      label: "5 Litre Jar / Can (specify litres per jar)",
      packUnitLabel: "jars",
      baseUnit: "litres",
      sizeUnitLabel: "litres / jar",
      suggestedPackSize: 5,
    },
    {
      key: "pack:tins",
      mode: "pack",
      label: "15 Litre Tin (specify litres per tin)",
      packUnitLabel: "tins",
      baseUnit: "litres",
      sizeUnitLabel: "litres / tin",
      suggestedPackSize: 15,
    },
    {
      key: "pack:drums",
      mode: "pack",
      label: "Drums / Barrels (specify litres per drum)",
      packUnitLabel: "drums",
      baseUnit: "litres",
      sizeUnitLabel: "litres / drum",
      suggestedPackSize: 200,
    },
  ],
  Seeds: [
    {
      key: "pack:bags",
      mode: "pack",
      label: "50 kg Bulk Bags (specify kg per bag)",
      packUnitLabel: "bags",
      baseUnit: "kg",
      sizeUnitLabel: "kg / bag",
      suggestedPackSize: 50,
    },
    {
      key: "pack:containers",
      mode: "pack",
      label: "15 kg Container / Pack (specify kg per pack)",
      packUnitLabel: "containers",
      baseUnit: "kg",
      sizeUnitLabel: "kg / container",
      suggestedPackSize: 15,
    },
    { key: "bulk:kg", mode: "bulk", label: "Custom Bulk Quantity (Kilograms)", baseUnit: "kg" },
    { key: "bulk:tonnes", mode: "bulk", label: "Bulk Quantity (Tonnes)", baseUnit: "tonnes" },
  ],
  Cakes: [
    {
      key: "pack:bags",
      mode: "pack",
      label: "50 kg Bulk Bags (specify kg per bag)",
      packUnitLabel: "bags",
      baseUnit: "kg",
      sizeUnitLabel: "kg / bag",
      suggestedPackSize: 50,
    },
    { key: "bulk:kg", mode: "bulk", label: "Custom Bulk Quantity (Kilograms)", baseUnit: "kg" },
    { key: "bulk:tonnes", mode: "bulk", label: "Bulk Quantity (Tonnes)", baseUnit: "tonnes" },
  ],
};

export function getProductPackagingChoices(
  product: { cat: ProductFamily; packaging?: PackagingVariantRow[] | undefined } | null | undefined,
): { value: string; label: string }[] {
  if (!product) return [];
  const activeVariants = (product.packaging ?? []).filter((v) => v.is_active !== 0);
  const seen = new Set<string>();
  const choices: { value: string; label: string }[] = [];

  for (const v of activeVariants) {
    const parsed = parseConfiguredVariant(v, product.cat);
    const label = v.material ? `${parsed.displayName} (${v.material})` : parsed.displayName;
    const key = parsed.displayName.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      choices.push({ value: parsed.displayName, label });
    }
  }

  // If product has configured variants, only append family bulk-unit options (avoid duplicating pack sizes).
  // Otherwise, provide the full family-appropriate standard packaging options.
  const familyOptions =
    activeVariants.length > 0
      ? FAMILY_PACK_OPTIONS[product.cat].filter((o) => o.mode === "bulk")
      : FAMILY_PACK_OPTIONS[product.cat];

  for (const opt of familyOptions) {
    const cleanLabel = opt.label.replace(/\s*\(specify [^)]+\)/i, "").trim();
    const key = cleanLabel.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      choices.push({ value: cleanLabel, label: cleanLabel });
    }
  }

  return choices;
}

export function getStandardOptionsForProduct(
  family: ProductFamily,
  activeVariantsCount: number,
): PackOptionDef[] {
  const all = FAMILY_PACK_OPTIONS[family];
  if (activeVariantsCount > 0) {
    return all.filter((o) => o.mode === "bulk");
  }
  return all;
}

export function mapCategoryToFamily(slug: string, name: string): ProductFamily {
  const s = `${slug} ${name}`.toLowerCase();
  if (s.includes("cake")) return "Cakes";
  if (s.includes("seed")) return "Seeds";
  return "Oils";
}

export function normalizeQuantityUnit(raw: string, fallback: QuantityUnit): QuantityUnit {
  const s = raw.trim().toLowerCase();
  if (
    s === "l" ||
    s === "lt" ||
    s === "ltr" ||
    s === "ltrs" ||
    s === "litre" ||
    s === "litres" ||
    s === "liter" ||
    s === "liters"
  ) {
    return "litres";
  }
  if (s === "kg" || s === "kgs" || s === "kilo" || s === "kilogram" || s === "kilograms") {
    return "kg";
  }
  if (s === "mt" || s === "ton" || s === "tons" || s === "tonne" || s === "tonnes") {
    return "tonnes";
  }
  if (s === "tin" || s === "tins") return "tins";
  if (s === "can" || s === "cans" || s === "jar" || s === "jars") return "cans";
  if (s === "drum" || s === "drums" || s === "barrel" || s === "barrels") return "drums";
  if (s === "bag" || s === "bags" || s === "sack" || s === "sacks") return "bags";
  return fallback;
}

export function parseConfiguredVariant(
  variant: PackagingVariantRow,
  family: ProductFamily,
): { packSize: number | null; baseUnit: QuantityUnit; displayName: string } {
  const defaultBase: QuantityUnit = family === "Oils" ? "litres" : "kg";
  const combined = `${variant.pack_size} ${variant.unit}`.trim();
  const numMatch =
    variant.pack_size.match(/(\d+(?:\.\d+)?)/) ?? variant.name.match(/(\d+(?:\.\d+)?)/);
  const parsedSize = numMatch ? Number(numMatch[1]) : NaN;
  const packSize = Number.isFinite(parsedSize) && parsedSize > 0 ? parsedSize : null;
  const unitSource = variant.unit.trim() || combined.replace(/[\d.,\s]+/g, "").trim();
  const baseUnit = normalizeQuantityUnit(unitSource, defaultBase);
  const displayName =
    variant.pack_size && !variant.name.toLowerCase().includes(variant.pack_size.toLowerCase())
      ? `${variant.name} (${variant.pack_size}${variant.unit ? ` ${variant.unit}` : ""})`
      : variant.name;
  return { packSize, baseUnit, displayName };
}

export function roundQty(n: number): number {
  return Math.round(n * 1000) / 1000;
}

export function formatQty(n: number): string {
  return new Intl.NumberFormat("en-IN", { maximumFractionDigits: 3 }).format(n);
}

export function buildPackCartItem(params: {
  productId: string;
  productName: string;
  categoryFamily: ProductFamily;
  imgUrl?: string | undefined;
  packagingVariantId?: string | undefined;
  packagingMode: "configured" | "pack" | "bulk";
  packName?: string | undefined;
  packUnitLabel?: string | undefined;
  packCount?: number | undefined;
  packSize?: number | undefined;
  baseUnit: QuantityUnit;
  directQuantity?: number | undefined;
}): CartItem {
  let totalQuantity: number;
  let packagingLabel: string;
  let packCount: number | undefined;
  let packSize: number | undefined;

  if (params.packagingMode === "bulk") {
    totalQuantity = roundQty(Math.max(0.001, params.directQuantity ?? 1));
    packagingLabel = `Bulk (${params.baseUnit})`;
  } else {
    packCount = roundQty(Math.max(1, params.packCount ?? 1));
    if (params.packSize && params.packSize > 0) {
      packSize = roundQty(params.packSize);
      totalQuantity = roundQty(packCount * packSize);
      const unitWord = params.packName || params.packUnitLabel || "packs";
      packagingLabel = `${formatQty(packCount)} ${unitWord} × ${formatQty(packSize)} ${params.baseUnit}`;
    } else {
      totalQuantity = packCount;
      const unitWord = params.packName || params.packUnitLabel || params.baseUnit;
      packagingLabel = `${formatQty(packCount)} ${unitWord}`;
    }
  }

  const lineKey = [
    params.productId || params.productName.toLowerCase(),
    params.packagingVariantId || params.packagingMode,
    params.packUnitLabel || "",
    packSize ?? "",
    params.baseUnit,
  ].join("::");

  return {
    lineKey,
    productId: params.productId,
    productName: params.productName,
    categoryFamily: params.categoryFamily,
    imgUrl: params.imgUrl,
    packagingVariantId: params.packagingVariantId,
    packagingMode: params.packagingMode,
    packagingLabel,
    packUnitLabel: params.packUnitLabel,
    packCount,
    packSize,
    baseUnit: params.baseUnit,
    totalQuantity,
  };
}

export function upsertCartItem(items: CartItem[], incoming: CartItem): CartItem[] {
  const idx = items.findIndex((i) => i.lineKey === incoming.lineKey);
  if (idx === -1) return [...items, incoming];

  const existing = items[idx]!;
  let merged: CartItem;
  if (existing.packagingMode !== "bulk" && existing.packCount && incoming.packCount) {
    const nextCount = roundQty(existing.packCount + incoming.packCount);
    merged = buildPackCartItem({
      productId: existing.productId,
      productName: existing.productName,
      categoryFamily: existing.categoryFamily,
      imgUrl: existing.imgUrl,
      packagingVariantId: existing.packagingVariantId,
      packagingMode: existing.packagingMode,
      packUnitLabel: existing.packUnitLabel,
      packCount: nextCount,
      packSize: existing.packSize,
      baseUnit: existing.baseUnit,
    });
  } else {
    const nextTotal = roundQty(existing.totalQuantity + incoming.totalQuantity);
    merged = {
      ...existing,
      totalQuantity: nextTotal,
    };
  }
  return items.map((item, i) => (i === idx ? merged : item));
}

export function updateCartItemQuantity(
  items: CartItem[],
  lineKey: string,
  nextNumericValue: number,
): CartItem[] {
  if (!Number.isFinite(nextNumericValue) || nextNumericValue <= 0) return items;
  return items.map((item) => {
    if (item.lineKey !== lineKey) return item;
    if (item.packagingMode !== "bulk" && item.packCount !== undefined) {
      const nextCount = roundQty(nextNumericValue);
      const nextTotal = item.packSize ? roundQty(nextCount * item.packSize) : nextCount;
      const unitWord = item.packUnitLabel || "packs";
      const nextLabel = item.packSize
        ? `${formatQty(nextCount)} ${unitWord} × ${formatQty(item.packSize)} ${item.baseUnit}`
        : `${formatQty(nextCount)} ${unitWord}`;
      return {
        ...item,
        packCount: nextCount,
        totalQuantity: nextTotal,
        packagingLabel: nextLabel,
      };
    }
    return {
      ...item,
      totalQuantity: roundQty(nextNumericValue),
    };
  });
}

export function removeCartItem(items: CartItem[], lineKey: string): CartItem[] {
  return items.filter((item) => item.lineKey !== lineKey);
}

/**
 * Replaces an existing cart line (e.g. after switching packaging in the cart).
 * If the new packaging matches another existing line, merges them cleanly.
 */
export function replaceCartItem(
  items: CartItem[],
  oldLineKey: string,
  nextItem: CartItem,
): CartItem[] {
  const withoutOld = items.filter((item) => item.lineKey !== oldLineKey);
  if (withoutOld.some((item) => item.lineKey === nextItem.lineKey)) {
    return upsertCartItem(withoutOld, nextItem);
  }
  const idx = items.findIndex((item) => item.lineKey === oldLineKey);
  if (idx === -1) return [...items, nextItem];
  return items.map((item, i) => (i === idx ? nextItem : item));
}

export function toPricingLineInputs(items: CartItem[]): PricingLineInput[] {
  return items.map((item) => ({
    lineKey: item.lineKey,
    productId: item.productId,
    productName: item.productName,
    categoryFamily: item.categoryFamily,
    packagingVariantId: item.packagingVariantId,
    packagingMode: item.packagingMode,
    packagingLabel: item.packagingLabel,
    packCount: item.packCount,
    packSize: item.packSize,
    baseUnit: item.baseUnit,
    totalQuantity: item.totalQuantity,
  }));
}

/**
 * Strictly summarizes cart totals by compatible unit — NEVER mixes litres and kg.
 */
export function summarizeCartByUnit(
  items: CartItem[],
): { unit: QuantityUnit; total: number; lineCount: number }[] {
  const map = new Map<QuantityUnit, { total: number; lineCount: number }>();
  for (const item of items) {
    const cur = map.get(item.baseUnit) ?? { total: 0, lineCount: 0 };
    cur.total = roundQty(cur.total + item.totalQuantity);
    cur.lineCount += 1;
    map.set(item.baseUnit, cur);
  }
  return [...map.entries()].map(([unit, v]) => ({
    unit,
    total: v.total,
    lineCount: v.lineCount,
  }));
}

export function toBulkOrderPayloadItems(items: CartItem[]): BulkOrderItemInput[] {
  return items.map((item) => ({
    productId: item.productId || "",
    productName: item.productName,
    categoryFamily: item.categoryFamily,
    packaging: item.packagingLabel,
    packagingVariantId: item.packagingVariantId || "",
    ...(item.packCount ? { packCount: item.packCount } : {}),
    ...(item.packSize ? { packSize: item.packSize } : {}),
    quantity: item.totalQuantity,
    unit: item.baseUnit,
  }));
}

function isValidCartItem(raw: unknown): raw is CartItem {
  if (!raw || typeof raw !== "object") return false;
  const o = raw as Record<string, unknown>;
  return (
    typeof o["lineKey"] === "string" &&
    typeof o["productName"] === "string" &&
    (o["categoryFamily"] === "Oils" ||
      o["categoryFamily"] === "Seeds" ||
      o["categoryFamily"] === "Cakes") &&
    typeof o["packagingLabel"] === "string" &&
    typeof o["baseUnit"] === "string" &&
    typeof o["totalQuantity"] === "number" &&
    Number.isFinite(o["totalQuantity"]) &&
    o["totalQuantity"] > 0
  );
}

export function parseStoredCart(raw: unknown): CartItem[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter(isValidCartItem).slice(0, 50);
}

export function loadCartFromStorage(): CartItem[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(CART_STORAGE_KEY);
    if (!raw) return [];
    return parseStoredCart(JSON.parse(raw));
  } catch {
    return [];
  }
}

export function saveCartToStorage(items: CartItem[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(items));
  } catch {
    // Ignore storage quota / private-mode restrictions
  }
}

export function loadDeliveryLocation(): DeliveryLocationInput {
  if (typeof window === "undefined") return { state: "", pincode: "", address: "" };
  try {
    const raw = window.localStorage.getItem(DELIVERY_LOC_STORAGE_KEY);
    if (!raw) return { state: "", pincode: "", address: "" };
    const parsed = JSON.parse(raw) as DeliveryLocationInput;
    return {
      state: typeof parsed.state === "string" ? parsed.state : "",
      pincode: typeof parsed.pincode === "string" ? parsed.pincode : "",
      address: typeof parsed.address === "string" ? parsed.address : "",
    };
  } catch {
    return { state: "", pincode: "", address: "" };
  }
}

export function saveDeliveryLocation(loc: DeliveryLocationInput): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(DELIVERY_LOC_STORAGE_KEY, JSON.stringify(loc));
  } catch {
    // Ignore storage restrictions
  }
}

export function reconcileCartWithCatalog(items: CartItem[], products: ProductDetail[]): CartItem[] {
  const active = products.filter((product) => product.is_active && !product.archived_at);
  const byId = new Map(active.map((product) => [product.id, product]));
  const byName = new Map(active.map((product) => [product.name.toLowerCase(), product]));
  return items.flatMap((item) => {
    const matched = item.productId
      ? byId.get(item.productId)
      : byName.get(item.productName.toLowerCase());
    if (!matched) return [];
    return [
      {
        ...item,
        productId: matched.id,
        productName: matched.name,
        categoryFamily: mapCategoryToFamily(matched.category_slug, matched.category_name),
      },
    ];
  });
}
