import { withB2BDb } from "@backend/config/database.server";
import { getSupabaseAdmin, isSupabaseConfigured } from "@backend/config/supabase.server";
import { recordAuditLog } from "@backend/middlewares/auth.middleware";
import { sbRecordAuditLog } from "@backend/services/supabase-auth.server";
import {
  DEFAULT_PRICING_LOGISTICS,
  calculateOrderEstimate,
  computeReservedQuantityForUnit,
  pricingLogisticsConfigSchema,
  type DeliveryLocationInput,
  type OrderPricingEstimate,
  type PricingLineInput,
  type PricingLogisticsConfig,
  type PublicStockSnapshot,
  type ReservedOrderLine,
} from "@backend/models/pricing";
import type { BulkOrderItemInput, ProductFamily, StaffPrincipal } from "@backend/models/types";

const SETTING_KEY = "pricing_logistics";
const CAKE_RATE_MIGRATION_ID = "chg-2026-12-18-mustard-cake-rates-37-40";
const CAKE_TARGET_RATES: Record<string, number> = {
  "yellow-mustard-cake": 3700,
  "black-mustard-cake": 4000,
};

function normalizeConfig(raw: unknown): PricingLogisticsConfig {
  const parsed = pricingLogisticsConfigSchema.safeParse(raw);
  if (parsed.success) return parsed.data;
  return { ...DEFAULT_PRICING_LOGISTICS };
}

function mapCategoryToFamily(slug: string, name: string): ProductFamily {
  const s = `${slug} ${name}`.toLowerCase();
  if (s.includes("cake")) return "Cakes";
  if (s.includes("seed")) return "Seeds";
  return "Oils";
}

export async function getPricingLogisticsConfig(): Promise<PricingLogisticsConfig> {
  if (isSupabaseConfigured()) {
    const sb = getSupabaseAdmin();
    const { data } = await sb
      .from("business_settings")
      .select("value_json")
      .eq("setting_key", SETTING_KEY)
      .maybeSingle();
    if (!data?.value_json) return { ...DEFAULT_PRICING_LOGISTICS };
    const config = normalizeConfig(data.value_json);

    const alreadyMigrated = config.pricingChangeLog.some((e) => e.id === CAKE_RATE_MIGRATION_ID);
    if (!alreadyMigrated) {
      const { data: cakeProducts } = await sb
        .from("products")
        .select("id, slug, name")
        .in("slug", Object.keys(CAKE_TARGET_RATES));

      const nextProductPricing = { ...config.productPricing };
      for (const product of cakeProducts ?? []) {
        const targetPaise = CAKE_TARGET_RATES[product.slug];
        if (targetPaise === undefined) continue;
        const existingById = nextProductPricing[product.id];
        nextProductPricing[product.id] = {
          gstRateBps: null,
          minOrderQty: null,
          availability: "available",
          deliveryDaysOverride: null,
          restrictedStates: [],
          packagingChargesPaise: {},
          ...existingById,
          ratePerUnitPaise: targetPaise,
          rateUnit: "kg",
          rateUnitConfirmed: true,
        };
        const nameKey = product.name.trim().toLowerCase();
        if (nextProductPricing[nameKey]) {
          nextProductPricing[nameKey] = {
            ...nextProductPricing[nameKey],
            ratePerUnitPaise: targetPaise,
            rateUnit: "kg",
            rateUnitConfirmed: true,
          };
        }
      }

      const nowIso = new Date().toISOString();
      const migrated: PricingLogisticsConfig = {
        ...config,
        productPricing: nextProductPricing,
        pricingChangeLog: [
          {
            id: CAKE_RATE_MIGRATION_ID,
            changedAt: nowIso,
            changedBy: "System",
            summary: "Updated base rates: Yellow Mustard Cake ₹37/kg, Black Mustard Cake ₹40/kg",
          },
          ...config.pricingChangeLog,
        ].slice(0, 100),
      };

      try {
        await sb
          .from("business_settings")
          .upsert(
            { setting_key: SETTING_KEY, value_json: migrated, updated_at: nowIso },
            { onConflict: "setting_key" },
          );
      } catch {
        // Still return migrated rates even if upsert fails transiently.
      }
      return migrated;
    }

    return config;
  }

  return withB2BDb(async (db) => {
    const row = await db.get<{ value_json: string }>(
      "SELECT value_json FROM business_settings WHERE setting_key = ?",
      [SETTING_KEY],
    );
    if (!row?.value_json) return { ...DEFAULT_PRICING_LOGISTICS };
    try {
      return normalizeConfig(JSON.parse(row.value_json));
    } catch {
      return { ...DEFAULT_PRICING_LOGISTICS };
    }
  });
}

function summarizeConfigChanges(
  prev: PricingLogisticsConfig,
  next: PricingLogisticsConfig,
): string {
  const parts: string[] = [];
  const allProdIds = new Set([
    ...Object.keys(prev.productPricing),
    ...Object.keys(next.productPricing),
  ]);
  let rateChanges = 0;
  let unitChanges = 0;
  let packChanges = 0;
  let moqOrAvailChanges = 0;

  for (const id of allProdIds) {
    const a = prev.productPricing[id];
    const b = next.productPricing[id];
    if (a?.ratePerUnitPaise !== b?.ratePerUnitPaise) rateChanges += 1;
    if (a?.rateUnit !== b?.rateUnit || a?.rateUnitConfirmed !== b?.rateUnitConfirmed) {
      unitChanges += 1;
    }
    if (
      JSON.stringify(a?.packagingChargesPaise ?? {}) !==
      JSON.stringify(b?.packagingChargesPaise ?? {})
    ) {
      packChanges += 1;
    }
    if (
      a?.minOrderQty !== b?.minOrderQty ||
      a?.availability !== b?.availability ||
      a?.gstRateBps !== b?.gstRateBps
    ) {
      moqOrAvailChanges += 1;
    }
  }

  if (rateChanges > 0) parts.push(`Updated base rate for ${rateChanges} product(s)`);
  if (unitChanges > 0) parts.push(`Updated unit settings for ${unitChanges} product(s)`);
  if (packChanges > 0) parts.push(`Updated packaging prices for ${packChanges} product(s)`);
  if (moqOrAvailChanges > 0)
    parts.push(`Updated MOQ / GST / availability for ${moqOrAvailChanges} product(s)`);
  if (JSON.stringify(prev.deliveryZones) !== JSON.stringify(next.deliveryZones)) {
    parts.push(`Updated transportation zones (${next.deliveryZones.length} configured)`);
  }
  if (JSON.stringify(prev.otherCharges) !== JSON.stringify(next.otherCharges)) {
    parts.push(`Updated other charges (${next.otherCharges.length} configured)`);
  }
  if (
    prev.defaultDeliveryDays !== next.defaultDeliveryDays ||
    prev.defaultDeliveryNote !== next.defaultDeliveryNote ||
    prev.defaultGstRateBps !== next.defaultGstRateBps
  ) {
    parts.push(`Updated default delivery window (${next.defaultDeliveryDays}d) / GST defaults`);
  }
  return parts.length > 0 ? parts.join("; ") : "Saved pricing & delivery configuration";
}

export async function savePricingLogisticsConfig(
  actor: StaffPrincipal,
  input: PricingLogisticsConfig,
): Promise<PricingLogisticsConfig> {
  const prev = await getPricingLogisticsConfig();
  const parsed = pricingLogisticsConfigSchema.parse(input);
  const nowIso = new Date().toISOString();
  const changeSummary = summarizeConfigChanges(prev, parsed);
  const priorLog = Array.isArray(prev.pricingChangeLog) ? prev.pricingChangeLog : [];
  const validated: PricingLogisticsConfig = {
    ...parsed,
    pricingChangeLog: [
      {
        id: `chg-${Date.now()}`,
        changedAt: nowIso,
        changedBy: actor.fullName || actor.email || "Admin",
        summary: changeSummary,
      },
      ...priorLog,
    ].slice(0, 100),
  };

  if (isSupabaseConfigured()) {
    const sb = getSupabaseAdmin();
    const { error } = await sb.from("business_settings").upsert(
      {
        setting_key: SETTING_KEY,
        value_json: validated,
        updated_by: actor.isOwnerKey ? null : actor.id,
        updated_at: nowIso,
      },
      { onConflict: "setting_key" },
    );
    if (error) throw new Error(error.message);
    await sbRecordAuditLog(actor, "update_pricing_logistics", "settings", SETTING_KEY, {
      summary: changeSummary,
      productsConfigured: Object.keys(validated.productPricing).length,
      deliveryZones: validated.deliveryZones.length,
      defaultDeliveryDays: validated.defaultDeliveryDays,
    });
    return validated;
  }

  return withB2BDb(async (db) => {
    await db.run(
      `INSERT INTO business_settings (setting_key, value_json, updated_by, updated_at)
       VALUES (?, ?, ?, CURRENT_TIMESTAMP)
       ON CONFLICT(setting_key) DO UPDATE SET
         value_json = excluded.value_json,
         updated_by = excluded.updated_by,
         updated_at = CURRENT_TIMESTAMP`,
      [SETTING_KEY, JSON.stringify(validated), actor.isOwnerKey ? null : actor.id],
    );
    await recordAuditLog(db, actor, "update_pricing_logistics", "settings", SETTING_KEY, {
      summary: changeSummary,
      productsConfigured: Object.keys(validated.productPricing).length,
      deliveryZones: validated.deliveryZones.length,
      defaultDeliveryDays: validated.defaultDeliveryDays,
    });
    return validated;
  });
}

const RESERVED_ORDER_STATUSES = ["Confirmed", "Processing", "Ready for Dispatch"] as const;

/**
 * Loads order line items belonging to Confirmed / Processing / Ready for Dispatch orders
 * whose stock has NOT yet been deducted via a dispatch stock movement.
 */
export async function getActiveReservedOrderLines(): Promise<ReservedOrderLine[]> {
  if (isSupabaseConfigured()) {
    const sb = getSupabaseAdmin();
    const [{ data: activeOrders }, { data: deductedMovements }] = await Promise.all([
      sb
        .from("orders")
        .select("id, order_number")
        .in("status", [...RESERVED_ORDER_STATUSES]),
      sb.from("stock_movements").select("reference").eq("movement_type", "dispatch"),
    ]);
    const deductedRefs = new Set(
      ((deductedMovements ?? []) as { reference?: string }[])
        .map((m) => String(m.reference ?? "").trim())
        .filter(Boolean),
    );
    const undeductedOrderIds = ((activeOrders ?? []) as { id: string; order_number: string }[])
      .filter((o) => !deductedRefs.has(String(o.order_number ?? "").trim()))
      .map((o) => String(o.id));
    if (undeductedOrderIds.length === 0) return [];
    const { data: items } = await sb
      .from("order_items")
      .select("product_name, quantity, unit")
      .in("order_id", undeductedOrderIds);
    return ((items ?? []) as Record<string, unknown>[]).map((i) => ({
      productName: String(i["product_name"] ?? ""),
      quantity: Number(i["quantity"] ?? 0),
      unit: String(i["unit"] ?? ""),
    }));
  }

  return withB2BDb(async (db) => {
    const rows = await db.all<{ product_name: string; quantity: number; unit: string }>(
      `SELECT oi.product_name, oi.quantity, oi.unit
       FROM order_items oi
       JOIN orders o ON o.id = oi.order_id
       WHERE o.status IN ('Confirmed', 'Processing', 'Ready for Dispatch')
         AND NOT EXISTS (
           SELECT 1 FROM stock_movements sm
           WHERE sm.movement_type = 'dispatch' AND sm.reference = o.order_number
         )`,
    );
    return rows.map((r) => ({
      productName: r.product_name,
      quantity: Number(r.quantity ?? 0),
      unit: r.unit,
    }));
  });
}

/**
 * Returns minimal public net-available stock quantities (on-hand minus reserved on confirmed
 * undelivered orders) solely for stock-aware delivery timeline evaluation.
 */
export async function getPublicStockAvailability(): Promise<PublicStockSnapshot[]> {
  const reservedLines = await getActiveReservedOrderLines();
  const applyReservations = (
    rawRows: { productName: string; quantity: number; unit: string }[],
  ): PublicStockSnapshot[] => {
    const deductedByProductUnit = new Map<string, number>();
    return rawRows.map((row) => {
      const key = `${row.productName.trim().toLowerCase()}::${row.unit.trim().toLowerCase()}`;
      const alreadyApplied = deductedByProductUnit.get(key) ?? 0;
      const totalReserved = computeReservedQuantityForUnit(
        reservedLines,
        row.productName,
        row.unit,
      );
      const remainingToReserve = Math.max(0, totalReserved - alreadyApplied);
      const takenHere = Math.min(row.quantity, remainingToReserve);
      deductedByProductUnit.set(key, alreadyApplied + takenHere);
      return {
        productName: row.productName,
        quantity: Math.max(0, Math.round((row.quantity - takenHere) * 1000) / 1000),
        unit: row.unit,
      };
    });
  };

  if (isSupabaseConfigured()) {
    const sb = getSupabaseAdmin();
    const { data } = await sb
      .from("inventory")
      .select("product_name, quantity_milliunits, unit")
      .eq("item_type", "product");
    return applyReservations(
      ((data ?? []) as Record<string, unknown>[]).map((row) => ({
        productName: String(row["product_name"] ?? ""),
        quantity: Math.max(0, Number(row["quantity_milliunits"] ?? 0) / 1000),
        unit: String(row["unit"] ?? ""),
      })),
    );
  }

  return withB2BDb(async (db) => {
    const rows = await db.all<{ product_name: string; quantity_milliunits: number; unit: string }>(
      "SELECT product_name, quantity_milliunits, unit FROM inventory WHERE item_type = 'product'",
    );
    return applyReservations(
      rows.map((r) => ({
        productName: r.product_name,
        quantity: Math.max(0, Number(r.quantity_milliunits ?? 0) / 1000),
        unit: r.unit,
      })),
    );
  });
}

/**
 * Authoritative server-side pricing estimator for Cart & Checkout.
 * Always reads product catalog, active packaging variants, pricing rules, and stock from the DB.
 */
export async function estimatePublicOrderPricing(input: {
  items: BulkOrderItemInput[];
  location?: DeliveryLocationInput | undefined;
}): Promise<OrderPricingEstimate> {
  const [config, stock] = await Promise.all([
    getPricingLogisticsConfig(),
    getPublicStockAvailability(),
  ]);

  let dbProducts: { id: string; name: string; family: ProductFamily }[] = [];
  let activeVariantIds = new Set<string>();

  if (isSupabaseConfigured()) {
    const sb = getSupabaseAdmin();
    const [{ data: prods }, { data: vars }] = await Promise.all([
      sb
        .from("products")
        .select("id, name, product_categories(slug, name)")
        .eq("is_active", true)
        .is("archived_at", null),
      sb.from("packaging_variants").select("id").eq("is_active", true),
    ]);
    dbProducts = ((prods ?? []) as Record<string, unknown>[]).map((p) => {
      const catRel = p["product_categories"] as
        { slug?: string; name?: string } | { slug?: string; name?: string }[] | null;
      const cat = Array.isArray(catRel) ? catRel[0] : catRel;
      return {
        id: String(p["id"]),
        name: String(p["name"]),
        family: mapCategoryToFamily(cat?.slug ?? "", cat?.name ?? ""),
      };
    });
    activeVariantIds = new Set(((vars ?? []) as { id: string }[]).map((v) => String(v.id)));
  } else {
    await withB2BDb(async (db) => {
      const prods = await db.all<{ id: string; name: string; cat_slug: string; cat_name: string }>(
        `SELECT p.id, p.name, c.slug AS cat_slug, c.name AS cat_name
         FROM products p JOIN product_categories c ON c.id = p.category_id
         WHERE p.is_active = 1 AND p.archived_at IS NULL`,
      );
      const vars = await db.all<{ id: string }>(
        "SELECT id FROM packaging_variants WHERE is_active = 1",
      );
      dbProducts = prods.map((p) => ({
        id: p.id,
        name: p.name,
        family: mapCategoryToFamily(p.cat_slug, p.cat_name),
      }));
      activeVariantIds = new Set(vars.map((v) => v.id));
    });
  }

  const byId = new Map(dbProducts.map((p) => [p.id, p]));
  const byName = new Map(dbProducts.map((p) => [p.name.toLowerCase(), p]));

  const lines: PricingLineInput[] = input.items.map((item, idx) => {
    const matched =
      (item.productId ? byId.get(item.productId) : undefined) ??
      byName.get(item.productName.trim().toLowerCase());
    const hasVariant = Boolean(
      item.packagingVariantId && activeVariantIds.has(item.packagingVariantId),
    );
    const packagingMode: "configured" | "pack" | "bulk" = hasVariant
      ? "configured"
      : item.packCount && item.packCount > 0
        ? "pack"
        : "bulk";

    return {
      lineKey: `${matched?.id ?? item.productName}::${idx}`,
      productId: matched?.id ?? item.productId ?? "",
      productName: matched?.name ?? item.productName,
      categoryFamily: matched?.family ?? item.categoryFamily ?? "Oils",
      packagingVariantId: hasVariant ? item.packagingVariantId : undefined,
      packagingMode,
      packagingLabel: item.packaging,
      packCount: item.packCount,
      packSize: item.packSize,
      baseUnit: item.unit,
      totalQuantity:
        item.packCount && item.packSize
          ? Math.round(item.packCount * item.packSize * 1000) / 1000
          : item.quantity,
    };
  });

  return calculateOrderEstimate({
    lines,
    config,
    location: input.location,
    stock,
  });
}
