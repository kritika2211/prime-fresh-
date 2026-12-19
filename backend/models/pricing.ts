import { z } from "zod";
import type { ProductFamily, QuantityUnit } from "./types";

export const EX_FACTORY_PRICING_NOTE =
  "Prices mentioned are ex-factory rates. GST, packaging and transportation charges are additional.";

export const FIXED_GST_RATE_BPS = 500; // 5% fixed GST
export const FIXED_GST_PERCENT = 5;

export const EDIBLE_OIL_MOQ_LITRES = 100;
export const EDIBLE_OIL_MOQ_MESSAGE = "Minimum order quantity for edible oils is 100 litres.";

export const PACKAGING_TBC_MESSAGE = "To be confirmed";
export const TRANSPORT_TBC_MESSAGE = "To be confirmed";
export const PENDING_CHARGES_NOTICE =
  "Final payable amount will be confirmed by the admin after packaging and transportation charges are finalised.";

export const INDIAN_STATES = [
  "Andhra Pradesh",
  "Arunachal Pradesh",
  "Assam",
  "Bihar",
  "Chandigarh",
  "Chhattisgarh",
  "Dadra and Nagar Haveli and Daman and Diu",
  "Delhi",
  "Goa",
  "Gujarat",
  "Haryana",
  "Himachal Pradesh",
  "Jammu and Kashmir",
  "Jharkhand",
  "Karnataka",
  "Kerala",
  "Ladakh",
  "Madhya Pradesh",
  "Maharashtra",
  "Manipur",
  "Meghalaya",
  "Mizoram",
  "Nagaland",
  "Odisha",
  "Puducherry",
  "Punjab",
  "Rajasthan",
  "Sikkim",
  "Tamil Nadu",
  "Telangana",
  "Tripura",
  "Uttar Pradesh",
  "Uttarakhand",
  "West Bengal",
] as const;

export const PRODUCT_AVAILABILITY_STATUSES = ["available", "limited", "out_of_stock"] as const;
export type ProductAvailabilityStatus = (typeof PRODUCT_AVAILABILITY_STATUSES)[number];

export const ZONE_PRICING_MODES = ["flat", "per_unit", "per_pack", "base_plus_per_unit"] as const;
export type ZonePricingMode = (typeof ZONE_PRICING_MODES)[number];

export const OTHER_CHARGE_MODES = ["flat", "per_unit", "per_pack"] as const;
export type OtherChargeMode = (typeof OTHER_CHARGE_MODES)[number];

export const productPricingRuleSchema = z.object({
  ratePerUnitPaise: z.number().int().min(0).max(1_000_000_000).nullable().default(null),
  rateUnit: z.enum(["litres", "kg"]).default("litres"),
  rateUnitConfirmed: z.boolean().default(false),
  gstRateBps: z.number().int().min(0).max(10000).nullable().default(null),
  minOrderQty: z.number().finite().positive().max(10_000_000).nullable().default(null),
  availability: z.enum(PRODUCT_AVAILABILITY_STATUSES).default("available"),
  deliveryDaysOverride: z.number().int().min(1).max(90).nullable().default(null),
  restrictedStates: z.array(z.string().trim().min(1).max(80)).max(50).default([]),
  packagingChargesPaise: z
    .record(z.string(), z.number().int().min(0).max(100_000_000).nullable())
    .default({}),
});
export type ProductPricingRule = z.infer<typeof productPricingRuleSchema>;

export const deliveryZoneRuleSchema = z.object({
  id: z.string().trim().min(1).max(80),
  name: z.string().trim().min(1, "Zone name is required.").max(120),
  states: z.array(z.string().trim().min(1).max(80)).max(50).default([]),
  pincodePrefixes: z.array(z.string().trim().min(1).max(12)).max(100).default([]),
  pricingMode: z.enum(ZONE_PRICING_MODES).default("per_unit"),
  baseChargePaise: z.number().int().min(0).max(1_000_000_000).default(0),
  ratePerUnitPaise: z.number().int().min(0).max(100_000_000).default(0),
  ratePerPackPaise: z.number().int().min(0).max(100_000_000).default(0),
  freeDeliveryThresholdPaise: z.number().int().min(0).max(10_000_000_000).nullable().default(null),
  estimatedDays: z.number().int().min(1).max(90).default(7),
  isServiceable: z.boolean().default(true),
  isActive: z.boolean().default(true),
});
export type DeliveryZoneRule = z.infer<typeof deliveryZoneRuleSchema>;

export const otherChargeRuleSchema = z.object({
  id: z.string().trim().min(1).max(80),
  label: z.string().trim().min(1, "Charge label is required.").max(120),
  mode: z.enum(OTHER_CHARGE_MODES).default("flat"),
  amountPaise: z.number().int().min(0).max(1_000_000_000).default(0),
  enabled: z.boolean().default(true),
});
export type OtherChargeRule = z.infer<typeof otherChargeRuleSchema>;

export const pricingChangeLogEntrySchema = z.object({
  id: z.string().trim().min(1).max(80),
  changedAt: z.string().trim().min(1).max(60),
  changedBy: z.string().trim().min(1).max(160),
  summary: z.string().trim().min(1).max(400),
});
export type PricingChangeLogEntry = z.infer<typeof pricingChangeLogEntrySchema>;

export const pricingLogisticsConfigSchema = z.object({
  defaultDeliveryDays: z.number().int().min(1).max(90).default(7),
  defaultDeliveryNote: z.string().trim().max(240).default("Within 7 days"),
  defaultGstRateBps: z.number().int().min(0).max(10000).nullable().default(null),
  productPricing: z.record(z.string(), productPricingRuleSchema).default({}),
  deliveryZones: z.array(deliveryZoneRuleSchema).max(60).default([]),
  otherCharges: z.array(otherChargeRuleSchema).max(20).default([]),
  pricingChangeLog: z.array(pricingChangeLogEntrySchema).max(100).default([]),
});
export type PricingLogisticsConfig = z.infer<typeof pricingLogisticsConfigSchema>;

/**
 * Confirmed vendor-supplied ex-factory base rates:
 * - Edible oils: per litre (MOQ: 100 litres)
 * - Raw seeds: per kg (no 100-litre MOQ)
 * Editable in Admin -> Pricing & Delivery.
 * GST rates, packaging charges, and transportation rates are NEVER fabricated (null / empty).
 */
export const VENDOR_BASE_RATES: Record<
  string,
  {
    ratePerUnitPaise: number;
    rateUnit: "litres" | "kg";
    rateUnitConfirmed: boolean;
    minOrderQty: number | null;
  }
> = {
  "yellow mustard oil": {
    ratePerUnitPaise: 24000, // ₹240 / litre
    rateUnit: "litres",
    rateUnitConfirmed: true,
    minOrderQty: EDIBLE_OIL_MOQ_LITRES,
  },
  "black mustard oil": {
    ratePerUnitPaise: 21000, // ₹210 / litre
    rateUnit: "litres",
    rateUnitConfirmed: true,
    minOrderQty: EDIBLE_OIL_MOQ_LITRES,
  },
  "groundnut oil": {
    ratePerUnitPaise: 23000, // ₹230 / litre
    rateUnit: "litres",
    rateUnitConfirmed: true,
    minOrderQty: EDIBLE_OIL_MOQ_LITRES,
  },
  "white sesame seed oil": {
    ratePerUnitPaise: 35500, // ₹355 / litre
    rateUnit: "litres",
    rateUnitConfirmed: true,
    minOrderQty: EDIBLE_OIL_MOQ_LITRES,
  },
  "yellow mustard seeds": {
    ratePerUnitPaise: 10700, // ₹107 / kg
    rateUnit: "kg",
    rateUnitConfirmed: true,
    minOrderQty: null,
  },
  "black mustard seeds": {
    ratePerUnitPaise: 9600, // ₹96 / kg
    rateUnit: "kg",
    rateUnitConfirmed: true,
    minOrderQty: null,
  },
  "groundnut seeds": {
    ratePerUnitPaise: 11500, // ₹115 / kg
    rateUnit: "kg",
    rateUnitConfirmed: true,
    minOrderQty: null,
  },
  "white sesame seeds": {
    ratePerUnitPaise: 17000, // ₹170 / kg
    rateUnit: "kg",
    rateUnitConfirmed: true,
    minOrderQty: null,
  },
  "black sesame seeds": {
    ratePerUnitPaise: 16000, // ₹160 / kg
    rateUnit: "kg",
    rateUnitConfirmed: true,
    minOrderQty: null,
  },
  "yellow mustard cake": {
    ratePerUnitPaise: 3700, // ₹37 / kg
    rateUnit: "kg",
    rateUnitConfirmed: true,
    minOrderQty: null,
  },
  "black mustard cake": {
    ratePerUnitPaise: 4000, // ₹40 / kg
    rateUnit: "kg",
    rateUnitConfirmed: true,
    minOrderQty: null,
  },
};

export const DEFAULT_PRICING_LOGISTICS: PricingLogisticsConfig = {
  defaultDeliveryDays: 7,
  defaultDeliveryNote: "Within 7 days",
  defaultGstRateBps: FIXED_GST_RATE_BPS,
  productPricing: {},
  deliveryZones: [],
  otherCharges: [],
  pricingChangeLog: [],
};

export function buildVendorSeedPricingConfig(
  products: { id: string; name: string; family: ProductFamily }[],
): PricingLogisticsConfig {
  const productPricing: Record<string, ProductPricingRule> = {};
  for (const p of products) {
    const key = p.name.trim().toLowerCase();
    const vendor = VENDOR_BASE_RATES[key];
    if (vendor) {
      productPricing[p.id] = {
        ratePerUnitPaise: vendor.ratePerUnitPaise,
        rateUnit: vendor.rateUnit,
        rateUnitConfirmed: vendor.rateUnitConfirmed,
        gstRateBps: FIXED_GST_RATE_BPS,
        minOrderQty: vendor.minOrderQty,
        availability: "available",
        deliveryDaysOverride: null,
        restrictedStates: [],
        packagingChargesPaise: {},
      };
    } else if (p.family === "Oils") {
      productPricing[p.id] = {
        ratePerUnitPaise: null,
        rateUnit: "litres",
        rateUnitConfirmed: false,
        gstRateBps: FIXED_GST_RATE_BPS,
        minOrderQty: EDIBLE_OIL_MOQ_LITRES,
        availability: "available",
        deliveryDaysOverride: null,
        restrictedStates: [],
        packagingChargesPaise: {},
      };
    }
  }
  return {
    ...DEFAULT_PRICING_LOGISTICS,
    productPricing,
  };
}

export type PublicStockSnapshot = {
  productName: string;
  quantity: number;
  unit: string;
};

export type DeliveryLocationInput = {
  state?: string | undefined;
  pincode?: string | undefined;
  address?: string | undefined;
};

export type PricingLineInput = {
  lineKey?: string | undefined;
  productId: string;
  productName: string;
  categoryFamily: ProductFamily;
  packagingVariantId?: string | undefined;
  packagingMode: "configured" | "pack" | "bulk";
  packagingLabel: string;
  packCount?: number | undefined;
  packSize?: number | undefined;
  baseUnit: QuantityUnit;
  totalQuantity: number;
};

export type LinePricingBreakdown = {
  lineKey: string;
  productId: string;
  productName: string;
  categoryFamily: ProductFamily;
  packagingLabel: string;
  packCount: number;
  packSize: number | null;
  baseUnit: QuantityUnit;
  totalQuantity: number;
  rateUnit: "litres" | "kg";
  rateUnitConfirmed: boolean;
  comparableQuantity: number | null;
  unitRatePaise: number | null;
  productCostPaise: number | null;
  packagingRatePaise: number | null;
  packagingCostPaise: number | null;
  gstRateBps: number | null;
  gstPaise: number | null;
  lineSubtotalPaise: number | null;
  lineTotalPaise: number | null;
  availability: ProductAvailabilityStatus;
  minOrderQty: number | null;
  moqMet: boolean;
  moqMessage: string | null;
  restrictedInState: boolean;
  stockShortfall: boolean;
  availableStockQty: number | null;
  availableStockUnit: string | null;
  priceRequiresConfirmation: boolean;
  packagingRequiresConfirmation: boolean;
  gstRequiresConfirmation: boolean;
};

export type TransportStatus = "estimated" | "free" | "to_be_confirmed" | "unserviceable";
export type PackagingStatus = "confirmed" | "partial" | "to_be_confirmed";

export type DeliveryTimelineResult = {
  canPromiseWindow: boolean;
  estimatedDays: number | null;
  label: string;
  detail: string;
  zoneName: string | null;
  isRestricted: boolean;
  isUnserviceable: boolean;
  hasStockConstraint: boolean;
};

export type OrderPricingEstimate = {
  lines: LinePricingBreakdown[];
  gstRateBps: number;
  totalOilAndGoodsPaise: number | null;
  packagingStatus: PackagingStatus;
  totalPackagingPaise: number;
  confirmedPackagingPaise: number | null;
  hasUnpricedItems: boolean;
  hasUnpricedPackaging: boolean;
  hasUnconfiguredGst: boolean;
  hasUnconfirmedRateUnit: boolean;
  transportStatus: TransportStatus;
  transportChargePaise: number | null;
  transportZoneName: string | null;
  freeDeliveryApplied: boolean;
  freeDeliveryThresholdPaise: number | null;
  otherCharges: { id: string; label: string; amountPaise: number }[];
  totalOtherChargesPaise: number;
  totalGstPaise: number | null;
  estimatedGrandTotalPaise: number | null;
  hasPendingCharges: boolean;
  pendingChargeLabels: string[];
  requiresConfirmation: boolean;
  deliveryTimeline: DeliveryTimelineResult;
  validationErrors: string[];
};

export function defaultRateUnitForFamily(family: ProductFamily): "litres" | "kg" {
  return family === "Oils" ? "litres" : "kg";
}

export function getProductPricingRule(
  config: PricingLogisticsConfig,
  productId: string,
  productName: string,
  family: ProductFamily,
): ProductPricingRule {
  const byId = productId ? config.productPricing[productId] : undefined;
  const byName = config.productPricing[productName.trim().toLowerCase()];
  const raw = byId ?? byName;
  const fallbackUnit = defaultRateUnitForFamily(family);
  const defaultMinQty = family === "Oils" ? EDIBLE_OIL_MOQ_LITRES : null;

  if (!raw) {
    return {
      ratePerUnitPaise: null,
      rateUnit: fallbackUnit,
      rateUnitConfirmed: false,
      gstRateBps: FIXED_GST_RATE_BPS,
      minOrderQty: defaultMinQty,
      availability: "available",
      deliveryDaysOverride: null,
      restrictedStates: [],
      packagingChargesPaise: {},
    };
  }
  return {
    ratePerUnitPaise: raw.ratePerUnitPaise ?? null,
    rateUnit: raw.rateUnit || fallbackUnit,
    rateUnitConfirmed: raw.rateUnitConfirmed ?? false,
    gstRateBps: FIXED_GST_RATE_BPS,
    minOrderQty: raw.minOrderQty !== undefined ? raw.minOrderQty : defaultMinQty,
    availability: raw.availability ?? "available",
    deliveryDaysOverride: raw.deliveryDaysOverride ?? null,
    restrictedStates: Array.isArray(raw.restrictedStates) ? raw.restrictedStates : [],
    packagingChargesPaise: raw.packagingChargesPaise ?? {},
  };
}

export function formatRateUnitBadge(
  rule: Pick<ProductPricingRule, "rateUnit" | "rateUnitConfirmed">,
): string {
  if (rule.rateUnitConfirmed) {
    return rule.rateUnit === "litres" ? "per litre" : "per kg";
  }
  return "ex-factory (unit pending confirmation)";
}

/**
 * Converts a line quantity to the product's rate unit ONLY when units are compatible.
 * Never converts litres to kg or vice-versa.
 */
export function toComparableUnitQuantity(
  quantity: number,
  unit: string,
  targetUnit: "litres" | "kg",
): number | null {
  const u = unit.trim().toLowerCase();
  if (targetUnit === "litres") {
    if (u === "litres" || u === "litre" || u === "l" || u === "lt" || u === "ltr") {
      return quantity;
    }
    return null;
  }
  if (targetUnit === "kg") {
    if (u === "kg" || u === "kgs" || u === "kilogram" || u === "kilograms") {
      return quantity;
    }
    if (u === "tonnes" || u === "tonne" || u === "mt" || u === "ton" || u === "tons") {
      return Math.round(quantity * 1000 * 1000) / 1000;
    }
    return null;
  }
  return null;
}

export function matchDeliveryZone(
  config: PricingLogisticsConfig,
  location?: DeliveryLocationInput,
): DeliveryZoneRule | null {
  const activeZones = (config.deliveryZones ?? []).filter((z) => z.isActive);
  if (activeZones.length === 0) return null;

  const pin = (location?.pincode ?? "").replace(/\D/g, "");
  const state = (location?.state ?? "").trim().toLowerCase();

  // 1. Longest matching PIN code prefix takes highest precedence
  if (pin.length >= 3) {
    let bestZone: DeliveryZoneRule | null = null;
    let bestLen = 0;
    for (const z of activeZones) {
      for (const rawPrefix of z.pincodePrefixes ?? []) {
        const prefix = rawPrefix.replace(/\D/g, "");
        if (prefix.length > 0 && pin.startsWith(prefix) && prefix.length > bestLen) {
          bestZone = z;
          bestLen = prefix.length;
        }
      }
    }
    if (bestZone) return bestZone;
  }

  // 2. Exact case-insensitive state match
  if (state) {
    const stateMatch = activeZones.find((z) =>
      (z.states ?? []).some((s) => s.trim().toLowerCase() === state),
    );
    if (stateMatch) return stateMatch;
  }

  // 3. Wildcard fallback zone ("*" or "All India") when at least a state or PIN was provided
  if (state || pin.length >= 6) {
    const wildcard = activeZones.find((z) =>
      (z.states ?? []).some((s) => {
        const v = s.trim().toLowerCase();
        return v === "*" || v === "all india" || v === "rest of india";
      }),
    );
    if (wildcard) return wildcard;
  }

  return null;
}

function findMatchingStock(
  stock: PublicStockSnapshot[] | undefined,
  productName: string,
  targetUnit: "litres" | "kg",
): { quantity: number; unit: string; comparable: number | null } | null {
  if (!stock || stock.length === 0) return null;
  const target = productName.trim().toLowerCase();
  const rows = stock.filter((s) => s.productName.trim().toLowerCase() === target);
  if (rows.length === 0) return null;

  let totalComparable = 0;
  let anyComparable = false;
  for (const r of rows) {
    const c = toComparableUnitQuantity(r.quantity, r.unit, targetUnit);
    if (c !== null) {
      totalComparable += c;
      anyComparable = true;
    }
  }
  const first = rows[0]!;
  return {
    quantity: anyComparable ? Math.round(totalComparable * 1000) / 1000 : first.quantity,
    unit: anyComparable ? targetUnit : first.unit,
    comparable: anyComparable ? Math.round(totalComparable * 1000) / 1000 : null,
  };
}

export function calculateOrderEstimate(params: {
  lines: PricingLineInput[];
  config: PricingLogisticsConfig;
  location?: DeliveryLocationInput | undefined;
  stock?: PublicStockSnapshot[] | undefined;
}): OrderPricingEstimate {
  const { lines, config, location, stock } = params;
  const stateLower = (location?.state ?? "").trim().toLowerCase();
  const validationErrors: string[] = [];

  let totalGoodsAcc = 0;
  let totalPackagingAcc = 0;
  let confirmedPackagingLineCount = 0;
  let totalGstAcc = 0;
  let hasUnpricedItems = false;
  let hasUnpricedPackaging = false;
  const hasUnconfiguredGst = false;
  let hasUnconfirmedRateUnit = false;
  let totalUnitsForTransport = 0;
  let totalPacksForTransport = 0;
  let maxProductDeliveryDays = 0;
  let anyLimited = false;
  let anyOutOfStock = false;
  let anyStockShortfall = false;
  let anyRestricted = false;

  const calculatedLines: LinePricingBreakdown[] = lines.map((line, index) => {
    const rule = getProductPricingRule(
      config,
      line.productId,
      line.productName,
      line.categoryFamily,
    );
    const packCount =
      line.packagingMode !== "bulk" && line.packCount && line.packCount > 0 ? line.packCount : 0;
    const packSize = line.packSize && line.packSize > 0 ? line.packSize : null;
    const totalQuantity =
      packCount > 0 && packSize
        ? Math.round(packCount * packSize * 1000) / 1000
        : line.totalQuantity;

    const comparableQuantity = toComparableUnitQuantity(
      totalQuantity,
      line.baseUnit,
      rule.rateUnit,
    );
    // If rate unit is still pending confirmation, allow multiplying by base numeric quantity when units match family default
    const effectiveQty = comparableQuantity ?? (!rule.rateUnitConfirmed ? totalQuantity : null);

    // Base product cost (ex-factory)
    let productCostPaise: number | null = null;
    if (rule.ratePerUnitPaise !== null && rule.ratePerUnitPaise > 0 && effectiveQty !== null) {
      productCostPaise = Math.round(rule.ratePerUnitPaise * effectiveQty);
      if (!rule.rateUnitConfirmed) hasUnconfirmedRateUnit = true;
    } else {
      hasUnpricedItems = true;
    }

    // Packaging cost — NEVER treat unconfirmed packaging as confirmed ₹0.
    // Only priced when an explicit packaging charge is configured by the admin for the selected variant.
    let packagingRatePaise: number | null = null;
    let packagingCostPaise: number | null = null;
    if (
      packCount > 0 &&
      line.packagingVariantId &&
      Object.prototype.hasOwnProperty.call(rule.packagingChargesPaise, line.packagingVariantId)
    ) {
      const configuredRate = rule.packagingChargesPaise[line.packagingVariantId] ?? null;
      if (configuredRate !== null) {
        packagingRatePaise = configuredRate;
        packagingCostPaise = Math.round(configuredRate * packCount);
        confirmedPackagingLineCount += 1;
      } else {
        hasUnpricedPackaging = true;
      }
    } else {
      hasUnpricedPackaging = true;
    }

    // Applicable taxable subtotal: base product cost (+ confirmed packaging charge only if finalised)
    const lineSubtotalPaise =
      productCostPaise !== null ? productCostPaise + (packagingCostPaise ?? 0) : null;

    // GST is fixed at 5% (500 bps) on the applicable taxable amount
    const effectiveGstBps = FIXED_GST_RATE_BPS;
    const gstPaise =
      lineSubtotalPaise !== null ? Math.round((lineSubtotalPaise * effectiveGstBps) / 10000) : null;
    const gstRequiresConfirmation = false;

    const lineTotalPaise =
      lineSubtotalPaise !== null && gstPaise !== null ? lineSubtotalPaise + gstPaise : null;

    if (productCostPaise !== null) totalGoodsAcc += productCostPaise;
    if (packagingCostPaise !== null) totalPackagingAcc += packagingCostPaise;
    if (gstPaise !== null) totalGstAcc += gstPaise;

    // Transport shipment quantity/weight accumulator
    if (comparableQuantity !== null) {
      totalUnitsForTransport += comparableQuantity;
    } else {
      totalUnitsForTransport += totalQuantity;
    }
    totalPacksForTransport += packCount;

    // MOQ enforcement — exact vendor rule for edible oils (100 litres), independent for seeds
    const moqCheckQty =
      line.categoryFamily === "Oils"
        ? toComparableUnitQuantity(totalQuantity, line.baseUnit, "litres")
        : comparableQuantity;
    const moqMet =
      rule.minOrderQty === null || moqCheckQty === null || moqCheckQty >= rule.minOrderQty;
    let moqMessage: string | null = null;
    if (!moqMet && rule.minOrderQty !== null) {
      moqMessage =
        line.categoryFamily === "Oils" && rule.minOrderQty === EDIBLE_OIL_MOQ_LITRES
          ? EDIBLE_OIL_MOQ_MESSAGE
          : `Minimum order quantity for ${line.productName} is ${rule.minOrderQty} ${rule.rateUnit}.`;
      validationErrors.push(moqMessage);
    }

    if (rule.availability === "out_of_stock") {
      anyOutOfStock = true;
      validationErrors.push(`${line.productName} is currently out of stock.`);
    } else if (rule.availability === "limited") {
      anyLimited = true;
    }

    const restrictedInState =
      Boolean(stateLower) &&
      rule.restrictedStates.some((s) => s.trim().toLowerCase() === stateLower);
    if (restrictedInState) {
      anyRestricted = true;
      validationErrors.push(
        `${line.productName} is currently restricted for delivery to ${location?.state}.`,
      );
    }

    if (rule.deliveryDaysOverride && rule.deliveryDaysOverride > maxProductDeliveryDays) {
      maxProductDeliveryDays = rule.deliveryDaysOverride;
    }

    const stockMatch = findMatchingStock(stock, line.productName, rule.rateUnit);
    const stockShortfall = Boolean(
      stockMatch &&
      stockMatch.comparable !== null &&
      comparableQuantity !== null &&
      comparableQuantity > stockMatch.comparable,
    );
    if (stockShortfall) {
      anyStockShortfall = true;
    }

    return {
      lineKey: line.lineKey || `${line.productId || line.productName}::${index}`,
      productId: line.productId,
      productName: line.productName,
      categoryFamily: line.categoryFamily,
      packagingLabel: line.packagingLabel,
      packCount,
      packSize,
      baseUnit: line.baseUnit,
      totalQuantity,
      rateUnit: rule.rateUnit,
      rateUnitConfirmed: rule.rateUnitConfirmed,
      comparableQuantity,
      unitRatePaise: rule.ratePerUnitPaise,
      productCostPaise,
      packagingRatePaise,
      packagingCostPaise,
      gstRateBps: effectiveGstBps,
      gstPaise,
      lineSubtotalPaise,
      lineTotalPaise,
      availability: rule.availability,
      minOrderQty: rule.minOrderQty,
      moqMet,
      moqMessage,
      restrictedInState,
      stockShortfall,
      availableStockQty: stockMatch ? stockMatch.quantity : null,
      availableStockUnit: stockMatch ? stockMatch.unit : null,
      priceRequiresConfirmation: productCostPaise === null,
      packagingRequiresConfirmation: packagingCostPaise === null,
      gstRequiresConfirmation,
    };
  });

  // Transportation calculation based on delivery zone & shipment weight/quantity
  const matchedZone = matchDeliveryZone(config, location);
  let transportStatus: TransportStatus = "to_be_confirmed";
  let transportChargePaise: number | null = null;
  let freeDeliveryApplied = false;
  const goodsAndPackagingPaise = totalGoodsAcc + totalPackagingAcc;

  if (matchedZone) {
    if (!matchedZone.isServiceable) {
      transportStatus = "unserviceable";
      transportChargePaise = null;
      validationErrors.push(
        `Direct delivery is currently unavailable for ${matchedZone.name}. Please contact Prime Fresh for custom freight arrangements.`,
      );
    } else if (
      !hasUnpricedItems &&
      matchedZone.freeDeliveryThresholdPaise !== null &&
      matchedZone.freeDeliveryThresholdPaise > 0 &&
      goodsAndPackagingPaise >= matchedZone.freeDeliveryThresholdPaise
    ) {
      transportStatus = "free";
      transportChargePaise = 0;
      freeDeliveryApplied = true;
    } else {
      let computed = 0;
      if (matchedZone.pricingMode === "flat") {
        computed = matchedZone.baseChargePaise;
      } else if (matchedZone.pricingMode === "per_unit") {
        computed = Math.round(matchedZone.ratePerUnitPaise * totalUnitsForTransport);
      } else if (matchedZone.pricingMode === "per_pack") {
        const packs = totalPacksForTransport > 0 ? totalPacksForTransport : lines.length;
        computed = Math.round(matchedZone.ratePerPackPaise * packs);
      } else {
        computed =
          matchedZone.baseChargePaise +
          Math.round(matchedZone.ratePerUnitPaise * totalUnitsForTransport);
      }
      transportStatus = "estimated";
      transportChargePaise = Math.max(0, computed);
    }
  }

  // Other configured applicable charges (only enabled charges with > 0)
  const otherCharges = (config.otherCharges ?? [])
    .filter((c) => c.enabled && c.amountPaise > 0)
    .map((c) => {
      let amountPaise = c.amountPaise;
      if (c.mode === "per_unit") {
        amountPaise = Math.round(c.amountPaise * totalUnitsForTransport);
      } else if (c.mode === "per_pack") {
        amountPaise = Math.round(c.amountPaise * Math.max(1, totalPacksForTransport));
      }
      return { id: c.id, label: c.label, amountPaise };
    });
  const totalOtherChargesPaise = otherCharges.reduce((s, c) => s + c.amountPaise, 0);

  // Delivery timeline evaluation — never promises 7-day delivery if location or stock doesn't support it
  const deliveryTimeline = evaluateDeliveryTimeline({
    config,
    matchedZone,
    maxProductDeliveryDays,
    anyOutOfStock,
    anyLimited,
    anyStockShortfall,
    anyRestricted,
    hasLocationInput: Boolean(
      (location?.state ?? "").trim() || (location?.pincode ?? "").replace(/\D/g, "").length >= 6,
    ),
  });

  const packagingStatus: PackagingStatus =
    lines.length > 0 && !hasUnpricedPackaging
      ? "confirmed"
      : confirmedPackagingLineCount > 0
        ? "partial"
        : "to_be_confirmed";
  const confirmedPackagingPaise = packagingStatus === "to_be_confirmed" ? null : totalPackagingAcc;

  const totalOilAndGoodsPaise = !hasUnpricedItems && lines.length > 0 ? totalGoodsAcc : null;
  const totalGstPaise = !hasUnpricedItems && lines.length > 0 ? totalGstAcc : null;

  const estimatedGrandTotalPaise =
    totalOilAndGoodsPaise !== null
      ? totalOilAndGoodsPaise +
        (confirmedPackagingPaise ?? 0) +
        (transportChargePaise ?? 0) +
        totalOtherChargesPaise +
        (totalGstPaise ?? 0)
      : null;

  const pendingChargeLabels: string[] = [];
  if (packagingStatus !== "confirmed") pendingChargeLabels.push("packaging");
  if (transportStatus === "to_be_confirmed" || transportStatus === "unserviceable") {
    pendingChargeLabels.push("transportation");
  }
  const hasPendingCharges = pendingChargeLabels.length > 0 || hasUnpricedItems;

  const requiresConfirmation =
    hasUnpricedItems ||
    hasUnpricedPackaging ||
    hasUnconfirmedRateUnit ||
    transportStatus === "to_be_confirmed" ||
    transportStatus === "unserviceable";

  return {
    lines: calculatedLines,
    gstRateBps: FIXED_GST_RATE_BPS,
    totalOilAndGoodsPaise,
    packagingStatus,
    totalPackagingPaise: totalPackagingAcc,
    confirmedPackagingPaise,
    hasUnpricedItems,
    hasUnpricedPackaging,
    hasUnconfiguredGst,
    hasUnconfirmedRateUnit,
    transportStatus,
    transportChargePaise,
    transportZoneName: matchedZone?.name ?? null,
    freeDeliveryApplied,
    freeDeliveryThresholdPaise: matchedZone?.freeDeliveryThresholdPaise ?? null,
    otherCharges,
    totalOtherChargesPaise,
    totalGstPaise,
    estimatedGrandTotalPaise,
    hasPendingCharges,
    pendingChargeLabels,
    requiresConfirmation,
    deliveryTimeline,
    validationErrors,
  };
}

function evaluateDeliveryTimeline(params: {
  config: PricingLogisticsConfig;
  matchedZone: DeliveryZoneRule | null;
  maxProductDeliveryDays: number;
  anyOutOfStock: boolean;
  anyLimited: boolean;
  anyStockShortfall: boolean;
  anyRestricted: boolean;
  hasLocationInput: boolean;
}): DeliveryTimelineResult {
  const {
    config,
    matchedZone,
    maxProductDeliveryDays,
    anyOutOfStock,
    anyLimited,
    anyStockShortfall,
    anyRestricted,
    hasLocationInput,
  } = params;

  if (anyOutOfStock) {
    return {
      canPromiseWindow: false,
      estimatedDays: null,
      label: "Currently unavailable",
      detail: "One or more selected products are currently out of stock.",
      zoneName: matchedZone?.name ?? null,
      isRestricted: anyRestricted,
      isUnserviceable: false,
      hasStockConstraint: true,
    };
  }

  if (anyRestricted) {
    return {
      canPromiseWindow: false,
      estimatedDays: null,
      label: "Delivery restricted for this state",
      detail: "Selected product has delivery restrictions for this location.",
      zoneName: matchedZone?.name ?? null,
      isRestricted: true,
      isUnserviceable: false,
      hasStockConstraint: false,
    };
  }

  if (matchedZone && !matchedZone.isServiceable) {
    return {
      canPromiseWindow: false,
      estimatedDays: null,
      label: "Delivery not available to this location",
      detail: `Direct delivery is not currently enabled for ${matchedZone.name}. Contact Prime Fresh for custom dispatch.`,
      zoneName: matchedZone.name,
      isRestricted: false,
      isUnserviceable: true,
      hasStockConstraint: false,
    };
  }

  if (anyStockShortfall || anyLimited) {
    return {
      canPromiseWindow: false,
      estimatedDays: null,
      label: "Delivery timeline to be confirmed",
      detail: anyStockShortfall
        ? "Requested quantity exceeds current ready stock — dispatch schedule will be confirmed by the mill."
        : "Selected item currently has limited stock — exact dispatch timeline will be confirmed before confirmation.",
      zoneName: matchedZone?.name ?? null,
      isRestricted: false,
      isUnserviceable: false,
      hasStockConstraint: true,
    };
  }

  const baseDays = matchedZone ? matchedZone.estimatedDays : config.defaultDeliveryDays || 7;
  const effectiveDays = Math.max(baseDays, maxProductDeliveryDays || 0);

  if (matchedZone) {
    return {
      canPromiseWindow: true,
      estimatedDays: effectiveDays,
      label: `Within ${effectiveDays} ${effectiveDays === 1 ? "day" : "days"}`,
      detail: `Estimated dispatch & delivery to ${matchedZone.name} (subject to location, stock & logistics confirmation).`,
      zoneName: matchedZone.name,
      isRestricted: false,
      isUnserviceable: false,
      hasStockConstraint: false,
    };
  }

  if (hasLocationInput && (config.deliveryZones ?? []).some((z) => z.isActive)) {
    return {
      canPromiseWindow: false,
      estimatedDays: null,
      label: "Delivery timeline to be confirmed",
      detail:
        "Location is outside standard delivery zones — our logistics desk will confirm transit time.",
      zoneName: null,
      isRestricted: false,
      isUnserviceable: false,
      hasStockConstraint: false,
    };
  }

  const defaultLabel =
    effectiveDays === (config.defaultDeliveryDays || 7) && config.defaultDeliveryNote.trim()
      ? config.defaultDeliveryNote.trim()
      : `Within ${effectiveDays} ${effectiveDays === 1 ? "day" : "days"}`;

  return {
    canPromiseWindow: true,
    estimatedDays: effectiveDays,
    label: defaultLabel,
    detail: "Subject to location, stock, and logistics availability.",
    zoneName: null,
    isRestricted: false,
    isUnserviceable: false,
    hasStockConstraint: false,
  };
}

export type ReservedOrderLine = {
  productName: string;
  quantity: number;
  unit: string;
};

/**
 * Sums reserved quantities from active Confirmed / Processing / Ready for Dispatch orders
 * for a given product and inventory unit without ever mixing incompatible units (e.g. litres vs kg).
 */
export function computeReservedQuantityForUnit(
  lines: ReservedOrderLine[],
  productName: string,
  inventoryUnit: string,
): number {
  const targetName = productName.trim().toLowerCase();
  const targetUnitRaw = inventoryUnit.trim().toLowerCase();
  const targetNorm: "litres" | "kg" | null =
    targetUnitRaw === "litres" ||
    targetUnitRaw === "litre" ||
    targetUnitRaw === "l" ||
    targetUnitRaw === "lt" ||
    targetUnitRaw === "ltr"
      ? "litres"
      : targetUnitRaw === "kg" ||
          targetUnitRaw === "kgs" ||
          targetUnitRaw === "kilogram" ||
          targetUnitRaw === "kilograms"
        ? "kg"
        : null;

  let total = 0;
  for (const line of lines) {
    if (line.productName.trim().toLowerCase() !== targetName) continue;
    if (!(line.quantity > 0)) continue;
    if (targetNorm) {
      const converted = toComparableUnitQuantity(line.quantity, line.unit, targetNorm);
      if (converted !== null) total += converted;
    } else if (line.unit.trim().toLowerCase() === targetUnitRaw) {
      total += line.quantity;
    }
  }
  return Math.round(total * 1000) / 1000;
}
