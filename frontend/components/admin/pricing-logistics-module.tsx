import { useEffect, useState, type FormEvent } from "react";
import { ChevronDown, ChevronUp, Eye, EyeOff, History, Plus, Save, Trash2 } from "lucide-react";
import {
  deleteAdminPackagingFn,
  fetchAdminCatalog,
  fetchAdminPricingLogisticsFn,
  saveAdminPackagingFn,
  saveAdminPricingLogisticsFn,
  saveAdminProductFn,
  toggleAdminProductFn,
} from "@backend/routes/admin.routes";
import { hasPermission } from "@backend/middlewares/rbac";
import {
  formatDateIN,
  formatINR,
  type ProductCategoryRow,
  type ProductDetail,
  type StaffPrincipal,
} from "@backend/models/types";
import {
  DEFAULT_PRICING_LOGISTICS,
  EDIBLE_OIL_MOQ_LITRES,
  EX_FACTORY_PRICING_NOTE,
  INDIAN_STATES,
  getProductPricingRule,
  type DeliveryZoneRule,
  type OtherChargeMode,
  type OtherChargeRule,
  type PricingLogisticsConfig,
  type ProductAvailabilityStatus,
  type ProductPricingRule,
  type ZonePricingMode,
} from "@backend/models/pricing";
import { mapCategoryToFamily } from "@frontend/services/cart";
import {
  AdminAlert,
  AdminLoading,
  AdminSegmentedTabs,
  adminBtnCompact,
  adminBtnDanger,
  adminBtnPrimary,
  adminBtnSecondary,
  adminInput,
} from "./admin-ui";

type PricingTab = "products" | "transport" | "delivery" | "history";

function rupeesToPaiseOrNull(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const n = Number(trimmed);
  if (!Number.isFinite(n) || n < 0) return null;
  return Math.round(n * 100);
}

function rupeesToPaise(raw: string): number {
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.round(n * 100);
}

function paiseToRupeesStr(paise: number | null | undefined): string {
  if (paise === null || paise === undefined) return "";
  return String(Number((paise / 100).toFixed(2)));
}

function bpsToPercentStr(bps: number | null | undefined): string {
  if (bps === null || bps === undefined) return "";
  return String(Number((bps / 100).toFixed(2)));
}

export function PricingLogisticsModule({
  principal,
  onAddProduct,
}: {
  principal: StaffPrincipal;
  onAddProduct?: () => void;
}) {
  const [tab, setTab] = useState<PricingTab>("products");
  const [products, setProducts] = useState<ProductDetail[]>([]);
  const [categories, setCategories] = useState<ProductCategoryRow[]>([]);
  const [config, setConfig] = useState<PricingLogisticsConfig>(DEFAULT_PRICING_LOGISTICS);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ type: "success" | "error"; text: string } | null>(null);
  const [addingPackFor, setAddingPackFor] = useState<string | null>(null);
  const [expandedProductId, setExpandedProductId] = useState<string | null>(null);
  const [showAddProduct, setShowAddProduct] = useState(false);

  const canManage = hasPermission(principal.permissions, "products.manage");

  async function load() {
    setLoading(true);
    const [catRes, cfgRes] = await Promise.all([
      fetchAdminCatalog(),
      fetchAdminPricingLogisticsFn(),
    ]);
    if (catRes.ok) {
      setProducts(catRes.data.products.filter((p) => !p.archived_at));
      setCategories(catRes.data.categories);
    } else {
      setNotice({ type: "error", text: catRes.message });
    }
    if (cfgRes.ok) {
      setConfig(cfgRes.data);
    } else {
      setNotice({ type: "error", text: cfgRes.message });
    }
    setLoading(false);
  }

  useEffect(() => {
    void load();
  }, []);

  function updateProductRule(
    product: ProductDetail,
    updater: (cur: ProductPricingRule) => ProductPricingRule,
  ) {
    const family = mapCategoryToFamily(product.category_slug, product.category_name);
    setConfig((prev) => {
      const current = getProductPricingRule(prev, product.id, product.name, family);
      return {
        ...prev,
        productPricing: {
          ...prev.productPricing,
          [product.id]: updater(current),
        },
      };
    });
  }

  async function persistConfig(nextConfig: PricingLogisticsConfig, successMessage: string) {
    setSaving(true);
    setNotice(null);
    const res = await saveAdminPricingLogisticsFn({ data: nextConfig });
    setSaving(false);
    if (res.ok) {
      setConfig(res.data);
      setNotice({ type: "success", text: successMessage });
    } else {
      setNotice({ type: "error", text: res.message });
    }
  }

  async function handleAddNewProduct(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const fd = new FormData(form);
    const name = String(fd.get("name") ?? "").trim();
    const categoryId = String(fd.get("categoryId") ?? "");
    const shortDescription = String(fd.get("shortDescription") ?? "").trim();
    const ratePaise = rupeesToPaiseOrNull(String(fd.get("baseRate") ?? ""));
    const rateUnit = (String(fd.get("rateUnit") ?? "litres") === "kg" ? "kg" : "litres") as
      "litres" | "kg";
    const rateUnitConfirmed = fd.has("rateUnitConfirmed");
    const minQtyRaw = String(fd.get("minOrderQty") ?? "").trim();
    const minOrderQty = minQtyRaw && Number(minQtyRaw) > 0 ? Number(minQtyRaw) : null;
    if (!name || !categoryId) return;

    const chosenCat = categories.find((c) => c.id === categoryId);
    const family = mapCategoryToFamily(chosenCat?.slug ?? "", chosenCat?.name ?? "");
    const effectiveMinQty = minOrderQty ?? (family === "Oils" ? EDIBLE_OIL_MOQ_LITRES : null);

    setSaving(true);
    const prodRes = await saveAdminProductFn({
      data: {
        name,
        categoryId,
        shortDescription: shortDescription || `${name} — ex-factory wholesale supply.`,
        description:
          shortDescription ||
          `${name} supplied ex-factory for wholesale buyers and commercial brands.`,
        mainImageUrl: "",
        moq: effectiveMinQty ? `${effectiveMinQty} ${rateUnit}` : "",
        applications: [],
        datasheetUrl: "",
        isActive: true,
        isFeatured: false,
        additionalImages: [],
        specifications: [],
        packagingVariants: [],
      },
    });

    if (!prodRes.ok) {
      setSaving(false);
      setNotice({ type: "error", text: prodRes.message });
      return;
    }

    const nextConfig: PricingLogisticsConfig = {
      ...config,
      productPricing: {
        ...config.productPricing,
        [prodRes.data.id]: {
          ratePerUnitPaise: ratePaise,
          rateUnit,
          rateUnitConfirmed,
          gstRateBps: null,
          minOrderQty: effectiveMinQty,
          availability: "available",
          deliveryDaysOverride: null,
          restrictedStates: [],
          packagingChargesPaise: {},
        },
      },
    };
    await persistConfig(nextConfig, `Added "${name}" and synced it to the public catalogue.`);
    form.reset();
    setShowAddProduct(false);
    void load();
  }

  async function handleToggleProductActive(product: ProductDetail) {
    setBusyId(product.id);
    const res = await toggleAdminProductFn({
      data: { id: product.id, isActive: product.is_active === 0 },
    });
    setBusyId(null);
    if (res.ok) {
      setNotice({
        type: "success",
        text: `${product.name} ${product.is_active === 0 ? "enabled" : "disabled"} on website.`,
      });
      void load();
    } else {
      setNotice({ type: "error", text: res.message });
    }
  }

  async function handleAddPackagingOption(e: FormEvent<HTMLFormElement>, product: ProductDetail) {
    e.preventDefault();
    const form = e.currentTarget;
    const fd = new FormData(form);
    const name = String(fd.get("name") ?? "").trim();
    const packSize = String(fd.get("packSize") ?? "").trim();
    const unit = String(fd.get("unit") ?? "").trim();
    const material = String(fd.get("material") ?? "").trim();
    const chargePaise = rupeesToPaiseOrNull(String(fd.get("packCharge") ?? ""));
    if (!name) return;

    setBusyId(product.id);
    const res = await saveAdminPackagingFn({
      data: {
        productId: product.id,
        name,
        packSize,
        unit,
        material,
        notes: "",
        isActive: true,
      },
    });
    setBusyId(null);

    if (!res.ok) {
      setNotice({ type: "error", text: res.message });
      return;
    }

    const variantId = res.data.id;
    const family = mapCategoryToFamily(product.category_slug, product.category_name);
    const curRule = getProductPricingRule(config, product.id, product.name, family);
    const nextConfig: PricingLogisticsConfig = {
      ...config,
      productPricing: {
        ...config.productPricing,
        [product.id]: {
          ...curRule,
          packagingChargesPaise: {
            ...curRule.packagingChargesPaise,
            [variantId]: chargePaise,
          },
        },
      },
    };
    await persistConfig(nextConfig, `Added "${name}" packaging option for ${product.name}.`);
    form.reset();
    setAddingPackFor(null);
    void load();
  }

  async function handleTogglePackaging(
    product: ProductDetail,
    variant: ProductDetail["packaging"][number],
  ) {
    setBusyId(variant.id);
    const res = await saveAdminPackagingFn({
      data: {
        id: variant.id,
        productId: product.id,
        name: variant.name,
        packSize: variant.pack_size,
        unit: variant.unit,
        material: variant.material,
        notes: variant.notes,
        isActive: variant.is_active === 0,
      },
    });
    setBusyId(null);
    if (res.ok) {
      setNotice({
        type: "success",
        text: `${variant.name} ${variant.is_active === 0 ? "enabled" : "disabled"} on website.`,
      });
      void load();
    } else {
      setNotice({ type: "error", text: res.message });
    }
  }

  async function handleRemovePackaging(
    product: ProductDetail,
    variant: ProductDetail["packaging"][number],
  ) {
    if (!window.confirm(`Remove packaging option "${variant.name}" from ${product.name}?`)) return;
    setBusyId(variant.id);
    const res = await deleteAdminPackagingFn({ data: { id: variant.id } });
    setBusyId(null);
    if (res.ok) {
      setNotice({ type: "success", text: `Removed "${variant.name}".` });
      void load();
    } else {
      setNotice({ type: "error", text: res.message });
    }
  }

  function addDeliveryZone() {
    const newZone: DeliveryZoneRule = {
      id: `zone-${Date.now()}`,
      name: "New Delivery Zone",
      states: ["Rajasthan"],
      pincodePrefixes: [],
      pricingMode: "per_unit",
      baseChargePaise: 0,
      ratePerUnitPaise: 0,
      ratePerPackPaise: 0,
      freeDeliveryThresholdPaise: null,
      estimatedDays: config.defaultDeliveryDays || 7,
      isServiceable: true,
      isActive: true,
    };
    setConfig((prev) => ({ ...prev, deliveryZones: [...prev.deliveryZones, newZone] }));
  }

  function updateZone(id: string, patch: Partial<DeliveryZoneRule>) {
    setConfig((prev) => ({
      ...prev,
      deliveryZones: prev.deliveryZones.map((z) => (z.id === id ? { ...z, ...patch } : z)),
    }));
  }

  function removeZone(id: string) {
    setConfig((prev) => ({
      ...prev,
      deliveryZones: prev.deliveryZones.filter((z) => z.id !== id),
    }));
  }

  function addOtherCharge() {
    const next: OtherChargeRule = {
      id: `chg-${Date.now()}`,
      label: "Loading / Handling Charge",
      mode: "flat",
      amountPaise: 0,
      enabled: true,
    };
    setConfig((prev) => ({ ...prev, otherCharges: [...prev.otherCharges, next] }));
  }

  function updateOtherCharge(id: string, patch: Partial<OtherChargeRule>) {
    setConfig((prev) => ({
      ...prev,
      otherCharges: prev.otherCharges.map((c) => (c.id === id ? { ...c, ...patch } : c)),
    }));
  }

  function removeOtherCharge(id: string) {
    setConfig((prev) => ({
      ...prev,
      otherCharges: prev.otherCharges.filter((c) => c.id !== id),
    }));
  }

  if (loading) return <AdminLoading label="Loading vendor pricing & delivery settings…" />;

  return (
    <div className="space-y-4 lg:space-y-6">
      {notice && (
        <AdminAlert type={notice.type} message={notice.text} onDismiss={() => setNotice(null)} />
      )}

      {/* Clean Top Controls */}
      <div className="flex flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:gap-3">
        <AdminSegmentedTabs
          ariaLabel="Pricing sections"
          variant="chips"
          active={tab}
          onChange={setTab}
          tabs={[
            { key: "products", label: "Product Rates" },
            { key: "transport", label: "Zones" },
            { key: "delivery", label: "GST & Delivery" },
            ...(config.pricingChangeLog.length > 0
              ? [
                  {
                    key: "history" as const,
                    label: "History",
                    count: config.pricingChangeLog.length,
                  },
                ]
              : []),
          ]}
        />

        <div
          className={`grid gap-2 w-full sm:flex sm:w-auto sm:flex-wrap sm:items-center sm:justify-end ${
            canManage && tab === "products" ? "grid-cols-2" : "grid-cols-1"
          }`}
        >
          {canManage && tab === "products" && (
            <button
              type="button"
              onClick={() => (onAddProduct ? onAddProduct() : setShowAddProduct((v) => !v))}
              className={`${adminBtnSecondary} w-full sm:w-auto`}
            >
              <Plus className="h-4 w-4" />
              {showAddProduct && !onAddProduct ? "Close" : "Add Product"}
            </button>
          )}
          {canManage && tab !== "history" && (
            <button
              type="button"
              disabled={saving}
              onClick={() =>
                void persistConfig(
                  config,
                  "Pricing & delivery settings saved and synced live to the website.",
                )
              }
              className={`${adminBtnPrimary} w-full sm:w-auto px-3 sm:px-4`}
            >
              <Save className="h-4 w-4" />
              {saving ? (
                "Saving…"
              ) : (
                <>
                  <span className="min-[360px]:hidden">Save</span>
                  <span className="hidden min-[360px]:inline">Save Changes</span>
                </>
              )}
            </button>
          )}
        </div>
      </div>

      {/* TAB 1: PRODUCT PRICING & PACKAGING */}
      {tab === "products" && (
        <div className="space-y-4">
          {/* Quick Add New Oil / Seed Product Form */}
          {showAddProduct && canManage && (
            <form
              onSubmit={handleAddNewProduct}
              className="rounded-xl border border-primary/35 bg-card p-3.5 sm:p-5 grid gap-3 sm:gap-4 sm:grid-cols-2 lg:grid-cols-3"
            >
              <h3 className="sm:col-span-2 lg:col-span-3 text-base font-semibold text-foreground">
                Add New Oil or Seed Product
              </h3>
              <label className="text-xs font-medium">
                Product Name *
                <input
                  name="name"
                  required
                  placeholder="e.g. Refined Groundnut Oil"
                  className={`${adminInput} mt-1`}
                />
              </label>
              <label className="text-xs font-medium">
                Category *
                <select name="categoryId" required className={`${adminInput} mt-1`}>
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-xs font-medium">
                Ex-Factory Base Rate (₹)
                <input
                  name="baseRate"
                  type="number"
                  min="0"
                  step="0.01"
                  placeholder="Optional"
                  className={`${adminInput} mt-1 tabular-nums`}
                />
              </label>
              <label className="text-xs font-medium">
                Measurement Unit
                <select name="rateUnit" className={`${adminInput} mt-1`}>
                  <option value="litres">Per Litre</option>
                  <option value="kg">Per Kg</option>
                </select>
              </label>
              <label className="text-xs font-medium">
                Minimum Order Quantity (Optional)
                <input
                  name="minOrderQty"
                  type="number"
                  min="0"
                  step="any"
                  placeholder="100 for oils"
                  className={`${adminInput} mt-1 tabular-nums`}
                />
              </label>
              <label className="text-xs font-medium">
                Short Description
                <input
                  name="shortDescription"
                  placeholder="Brief wholesale description"
                  className={`${adminInput} mt-1`}
                />
              </label>
              <div className="sm:col-span-2 lg:col-span-3 flex flex-wrap items-center justify-between gap-3">
                <label className="inline-flex items-center gap-2 text-xs text-muted-foreground cursor-pointer">
                  <input type="checkbox" name="rateUnitConfirmed" />
                  Measurement unit confirmed by vendor
                </label>
                <button type="submit" disabled={saving} className={adminBtnPrimary}>
                  <Plus className="h-4 w-4" /> Add Product to Catalogue
                </button>
              </div>
            </form>
          )}

          <div className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
            {products.map((product) => {
              const family = mapCategoryToFamily(product.category_slug, product.category_name);
              const rule = getProductPricingRule(config, product.id, product.name, family);
              const isAddingPack = addingPackFor === product.id;
              const isExpanded = expandedProductId === product.id;

              return (
                <div key={product.id} className={product.is_active === 0 ? "opacity-70" : ""}>
                  <button
                    type="button"
                    onClick={() => setExpandedProductId(isExpanded ? null : product.id)}
                    className="flex w-full flex-wrap items-center justify-between gap-2.5 px-4 py-3.5 text-left hover:bg-white/[0.02] cursor-pointer"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-[15px] font-semibold text-foreground">
                          {product.name}
                        </h3>
                        <span className="text-xs text-muted-foreground">
                          ·{" "}
                          {family === "Oils"
                            ? "Edible Oils"
                            : family === "Seeds"
                              ? "Raw Seeds"
                              : product.category_name}
                        </span>
                        {product.is_active === 0 && (
                          <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] text-muted-foreground">
                            Hidden
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex w-full sm:w-auto flex-wrap items-center justify-between sm:justify-end gap-2 sm:gap-3">
                      <span className="text-sm font-semibold tabular-nums text-primary">
                        {rule.ratePerUnitPaise && rule.ratePerUnitPaise > 0
                          ? `${formatINR(rule.ratePerUnitPaise)} / ${rule.rateUnit === "litres" ? "litre" : "kg"}`
                          : "Rate not set"}
                      </span>
                      <div className="flex items-center gap-2">
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${
                            rule.availability === "out_of_stock"
                              ? "bg-rose-500/15 text-rose-300"
                              : rule.availability === "limited"
                                ? "bg-amber-500/15 text-amber-300"
                                : "bg-emerald-500/15 text-emerald-300"
                          }`}
                        >
                          {rule.availability === "out_of_stock"
                            ? "Out of Stock"
                            : rule.availability === "limited"
                              ? "Limited"
                              : "Available"}
                        </span>
                        <span className="inline-flex items-center gap-1 rounded-lg border border-white/[0.1] bg-white/[0.04] px-2.5 py-1 text-xs font-medium text-foreground">
                          {isExpanded ? (
                            <>
                              Close <ChevronUp className="h-3.5 w-3.5" />
                            </>
                          ) : (
                            <>
                              Edit <ChevronDown className="h-3.5 w-3.5" />
                            </>
                          )}
                        </span>
                      </div>
                    </div>
                  </button>

                  {isExpanded && (
                    <div className="border-t border-border/70 bg-background/40 px-3.5 py-3.5 lg:px-5 lg:py-4 space-y-3.5 lg:space-y-4">
                      {/* Essential Product Pricing Fields */}
                      <div className="grid grid-cols-2 gap-2.5 sm:gap-3.5 sm:grid-cols-2 lg:grid-cols-5">
                        <label className="text-xs font-medium">
                          Price (₹)
                          <input
                            type="number"
                            min="0"
                            step="0.01"
                            disabled={!canManage}
                            placeholder="Not set"
                            value={paiseToRupeesStr(rule.ratePerUnitPaise)}
                            onChange={(e) =>
                              updateProductRule(product, (cur) => ({
                                ...cur,
                                ratePerUnitPaise: rupeesToPaiseOrNull(e.target.value),
                              }))
                            }
                            className={`${adminInput} mt-1 tabular-nums`}
                          />
                        </label>

                        <label className="text-xs font-medium">
                          Unit
                          <select
                            disabled={!canManage}
                            value={rule.rateUnit}
                            onChange={(e) =>
                              updateProductRule(product, (cur) => ({
                                ...cur,
                                rateUnit: e.target.value as "litres" | "kg",
                              }))
                            }
                            className={`${adminInput} mt-1`}
                          >
                            <option value="litres">Per Litre</option>
                            <option value="kg">Per Kg</option>
                          </select>
                        </label>

                        <label className="text-xs font-medium">
                          GST (%)
                          <input
                            type="number"
                            min="0"
                            max="100"
                            step="0.5"
                            disabled={!canManage}
                            placeholder="To be confirmed"
                            value={bpsToPercentStr(rule.gstRateBps)}
                            onChange={(e) => {
                              const raw = e.target.value.trim();
                              const pct = Number(raw);
                              updateProductRule(product, (cur) => ({
                                ...cur,
                                gstRateBps:
                                  raw && Number.isFinite(pct) && pct >= 0
                                    ? Math.round(pct * 100)
                                    : null,
                              }));
                            }}
                            className={`${adminInput} mt-1 tabular-nums`}
                          />
                        </label>

                        <label className="text-xs font-medium">
                          Min. Order ({rule.rateUnit})
                          <input
                            type="number"
                            min="0"
                            step="any"
                            disabled={!canManage}
                            placeholder={family === "Oils" ? "100" : "No min."}
                            value={rule.minOrderQty ?? ""}
                            onChange={(e) => {
                              const v = e.target.value.trim();
                              const n = Number(v);
                              updateProductRule(product, (cur) => ({
                                ...cur,
                                minOrderQty: v && Number.isFinite(n) && n > 0 ? n : null,
                              }));
                            }}
                            className={`${adminInput} mt-1 tabular-nums`}
                          />
                        </label>

                        <label className="text-xs font-medium col-span-2 lg:col-span-1">
                          Availability
                          <select
                            disabled={!canManage}
                            value={rule.availability}
                            onChange={(e) =>
                              updateProductRule(product, (cur) => ({
                                ...cur,
                                availability: e.target.value as ProductAvailabilityStatus,
                              }))
                            }
                            className={`${adminInput} mt-1`}
                          >
                            <option value="available">Available</option>
                            <option value="limited">Limited Stock</option>
                            <option value="out_of_stock">Out of Stock</option>
                          </select>
                        </label>
                      </div>

                      {/* Packaging Options & Per-Pack Charges */}
                      <div className="space-y-2.5 border-t border-border/70 pt-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="text-xs font-semibold text-foreground">
                            Packaging Options ({product.packaging.length})
                          </p>
                          {canManage && (
                            <button
                              type="button"
                              onClick={() => setAddingPackFor(isAddingPack ? null : product.id)}
                              className={adminBtnSecondary}
                            >
                              <Plus className="h-3.5 w-3.5" />
                              {isAddingPack ? "Cancel" : "Add Packaging"}
                            </button>
                          )}
                        </div>

                        {product.packaging.length === 0 ? (
                          <p className="text-xs text-muted-foreground">
                            No packaging options added yet.
                          </p>
                        ) : (
                          <div className="divide-y divide-border/70 rounded-lg border border-border bg-card/60">
                            {product.packaging.map((pk) => {
                              const pkCharge = rule.packagingChargesPaise[pk.id];
                              return (
                                <div
                                  key={pk.id}
                                  className="flex flex-wrap items-center justify-between gap-2 sm:gap-3 px-3 py-2 sm:px-3.5 sm:py-2.5 text-xs"
                                >
                                  <div className="min-w-0">
                                    <p className="font-medium text-foreground">
                                      {pk.name}
                                      {pk.is_active === 0 && (
                                        <span className="ml-2 text-muted-foreground">
                                          (Disabled)
                                        </span>
                                      )}
                                    </p>
                                  </div>

                                  <div className="flex w-full sm:w-auto flex-wrap items-center justify-between sm:justify-end gap-2">
                                    <label className="flex items-center gap-1.5 text-muted-foreground">
                                      <span>Pack Price (₹):</span>
                                      <input
                                        type="number"
                                        min="0"
                                        step="0.01"
                                        disabled={!canManage}
                                        placeholder="TBC"
                                        value={paiseToRupeesStr(pkCharge)}
                                        onChange={(e) =>
                                          updateProductRule(product, (cur) => ({
                                            ...cur,
                                            packagingChargesPaise: {
                                              ...cur.packagingChargesPaise,
                                              [pk.id]: rupeesToPaiseOrNull(e.target.value),
                                            },
                                          }))
                                        }
                                        className="w-20 sm:w-24 rounded-md border border-input bg-card px-2 py-1 text-xs text-foreground tabular-nums outline-none focus:border-primary"
                                      />
                                    </label>

                                    {canManage && (
                                      <>
                                        <button
                                          type="button"
                                          disabled={busyId === pk.id}
                                          onClick={() => void handleTogglePackaging(product, pk)}
                                          className={adminBtnCompact}
                                        >
                                          {pk.is_active === 0 ? "Enable" : "Disable"}
                                        </button>
                                        <button
                                          type="button"
                                          aria-label={`Remove ${pk.name}`}
                                          disabled={busyId === pk.id}
                                          onClick={() => void handleRemovePackaging(product, pk)}
                                          className={`${adminBtnDanger} !min-h-10 px-2.5`}
                                        >
                                          <Trash2 className="h-3.5 w-3.5" />
                                        </button>
                                      </>
                                    )}
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        )}

                        {isAddingPack && canManage && (
                          <form
                            onSubmit={(e) => void handleAddPackagingOption(e, product)}
                            className="grid grid-cols-2 gap-2.5 sm:gap-3 rounded-lg border border-primary/30 bg-primary/[0.04] p-3 sm:p-3.5 sm:grid-cols-5"
                          >
                            <label className="text-xs font-medium col-span-2 sm:col-span-1">
                              Packaging Name *
                              <input
                                name="name"
                                required
                                placeholder="e.g. 15 Litre Tin"
                                className={`${adminInput} mt-1`}
                              />
                            </label>
                            <label className="text-xs font-medium">
                              Capacity *
                              <input
                                name="packSize"
                                required
                                placeholder="e.g. 15"
                                className={`${adminInput} mt-1`}
                              />
                            </label>
                            <label className="text-xs font-medium">
                              Unit *
                              <select
                                name="unit"
                                defaultValue={family === "Oils" ? "litres" : "kg"}
                                className={`${adminInput} mt-1`}
                              >
                                <option value="litres">litres</option>
                                <option value="kg">kg</option>
                              </select>
                            </label>
                            <label className="text-xs font-medium">
                              Material
                              <input
                                name="material"
                                placeholder="Tin / Jar / Bag"
                                className={`${adminInput} mt-1`}
                              />
                            </label>
                            <label className="text-xs font-medium">
                              Price / Pack (₹)
                              <input
                                name="packCharge"
                                type="number"
                                min="0"
                                step="0.01"
                                placeholder="Optional"
                                className={`${adminInput} mt-1 tabular-nums`}
                              />
                            </label>
                            <div className="col-span-2 sm:col-span-5 flex justify-end">
                              <button
                                type="submit"
                                disabled={busyId === product.id}
                                className={adminBtnPrimary}
                              >
                                <Plus className="h-3.5 w-3.5" /> Save Option
                              </button>
                            </div>
                          </form>
                        )}
                      </div>

                      {/* Rare / Optional Settings tucked cleanly out of sight */}
                      <details className="rounded-lg border border-border/70 px-3.5 py-2.5 text-xs">
                        <summary className="cursor-pointer font-medium text-muted-foreground hover:text-foreground">
                          Advanced options
                        </summary>
                        <div className="mt-3 grid gap-3 sm:grid-cols-3 items-end">
                          <label className="font-medium">
                            Delivery Days Override
                            <input
                              type="number"
                              min="1"
                              max="90"
                              disabled={!canManage}
                              placeholder={`Default (${config.defaultDeliveryDays}d)`}
                              value={rule.deliveryDaysOverride ?? ""}
                              onChange={(e) => {
                                const v = e.target.value.trim();
                                const n = Math.round(Number(v));
                                updateProductRule(product, (cur) => ({
                                  ...cur,
                                  deliveryDaysOverride:
                                    v && Number.isFinite(n) && n >= 1 ? n : null,
                                }));
                              }}
                              className={`${adminInput} mt-1 tabular-nums`}
                            />
                          </label>
                          <label className="font-medium">
                            Restricted States
                            <input
                              disabled={!canManage}
                              placeholder="e.g. Ladakh"
                              value={rule.restrictedStates.join(", ")}
                              onChange={(e) =>
                                updateProductRule(product, (cur) => ({
                                  ...cur,
                                  restrictedStates: e.target.value
                                    .split(",")
                                    .map((s) => s.trim())
                                    .filter(Boolean),
                                }))
                              }
                              className={`${adminInput} mt-1`}
                            />
                          </label>
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <label className="inline-flex items-center gap-2 text-foreground cursor-pointer">
                              <input
                                type="checkbox"
                                disabled={!canManage}
                                checked={rule.rateUnitConfirmed}
                                onChange={(e) =>
                                  updateProductRule(product, (cur) => ({
                                    ...cur,
                                    rateUnitConfirmed: e.target.checked,
                                  }))
                                }
                              />
                              <span>Unit confirmed</span>
                            </label>
                            {canManage && (
                              <button
                                type="button"
                                disabled={busyId === product.id}
                                onClick={() => void handleToggleProductActive(product)}
                                className={adminBtnSecondary}
                              >
                                {product.is_active === 0 ? (
                                  <>
                                    <Eye className="h-3.5 w-3.5" /> Show on Website
                                  </>
                                ) : (
                                  <>
                                    <EyeOff className="h-3.5 w-3.5" /> Hide
                                  </>
                                )}
                              </button>
                            )}
                          </div>
                        </div>
                      </details>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* TAB 2: TRANSPORTATION ZONES & OTHER CHARGES */}
      {tab === "transport" && (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-foreground">
                Delivery Zones &amp; Transportation Rates
              </h2>
              <p className="text-[13px] text-muted-foreground">
                Match by PIN prefix, state name, or <code>*</code> for rest of India.
              </p>
            </div>
            {canManage && (
              <button type="button" onClick={addDeliveryZone} className={adminBtnSecondary}>
                <Plus className="h-4 w-4" /> Add Delivery Zone
              </button>
            )}
          </div>

          {config.deliveryZones.length === 0 ? (
            <div className="rounded-xl border border-border bg-card p-6 text-sm text-muted-foreground">
              No transportation zones configured yet. The website will display{" "}
              <strong>Transportation charges to be confirmed.</strong> until you add rates here.
            </div>
          ) : (
            <div className="space-y-4">
              {config.deliveryZones.map((zone) => (
                <div
                  key={zone.id}
                  className="rounded-xl border border-border bg-card p-3.5 sm:p-5 space-y-3 sm:space-y-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/70 pb-3">
                    <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2.5 sm:gap-3">
                      <input
                        disabled={!canManage}
                        value={zone.name}
                        onChange={(e) => updateZone(zone.id, { name: e.target.value })}
                        className="w-full sm:w-auto min-w-0 sm:flex-none rounded-lg border border-input bg-background px-3 py-1.5 text-sm font-semibold text-foreground outline-none focus:border-primary"
                      />
                      <label className="inline-flex items-center gap-1.5 text-xs text-muted-foreground cursor-pointer">
                        <input
                          type="checkbox"
                          disabled={!canManage}
                          checked={zone.isServiceable}
                          onChange={(e) => updateZone(zone.id, { isServiceable: e.target.checked })}
                        />
                        Delivery Serviceable
                      </label>
                      <label className="inline-flex items-center gap-1.5 text-xs text-muted-foreground cursor-pointer">
                        <input
                          type="checkbox"
                          disabled={!canManage}
                          checked={zone.isActive}
                          onChange={(e) => updateZone(zone.id, { isActive: e.target.checked })}
                        />
                        Active
                      </label>
                    </div>

                    {canManage && (
                      <button
                        type="button"
                        onClick={() => removeZone(zone.id)}
                        className={adminBtnDanger}
                      >
                        <Trash2 className="h-3.5 w-3.5" /> Remove
                      </button>
                    )}
                  </div>

                  <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
                    <label className="text-xs font-medium sm:col-span-2">
                      States (comma-separated, or <code>*</code> for all other states)
                      <input
                        disabled={!canManage}
                        list="pf-indian-states"
                        placeholder="e.g. Rajasthan, Haryana, Delhi"
                        value={zone.states.join(", ")}
                        onChange={(e) =>
                          updateZone(zone.id, {
                            states: e.target.value
                              .split(",")
                              .map((s) => s.trim())
                              .filter(Boolean),
                          })
                        }
                        className={`${adminInput} mt-1`}
                      />
                    </label>

                    <label className="text-xs font-medium sm:col-span-2">
                      PIN Code Prefixes (optional, comma-separated)
                      <input
                        disabled={!canManage}
                        placeholder="e.g. 302, 303"
                        value={zone.pincodePrefixes.join(", ")}
                        onChange={(e) =>
                          updateZone(zone.id, {
                            pincodePrefixes: e.target.value
                              .split(",")
                              .map((s) => s.replace(/\D/g, ""))
                              .filter(Boolean),
                          })
                        }
                        className={`${adminInput} mt-1 tabular-nums`}
                      />
                    </label>

                    <label className="text-xs font-medium">
                      Calculation Rule
                      <select
                        disabled={!canManage}
                        value={zone.pricingMode}
                        onChange={(e) =>
                          updateZone(zone.id, {
                            pricingMode: e.target.value as ZonePricingMode,
                          })
                        }
                        className={`${adminInput} mt-1`}
                      >
                        <option value="per_unit">Per Litre / Kg</option>
                        <option value="base_plus_per_unit">Base Fee + Per Litre / Kg</option>
                        <option value="per_pack">Per Package</option>
                        <option value="flat">Flat Charge</option>
                      </select>
                    </label>

                    {(zone.pricingMode === "flat" || zone.pricingMode === "base_plus_per_unit") && (
                      <label className="text-xs font-medium">
                        Base / Flat Charge (₹)
                        <input
                          type="number"
                          min="0"
                          step="1"
                          disabled={!canManage}
                          value={paiseToRupeesStr(zone.baseChargePaise)}
                          onChange={(e) =>
                            updateZone(zone.id, { baseChargePaise: rupeesToPaise(e.target.value) })
                          }
                          className={`${adminInput} mt-1 tabular-nums`}
                        />
                      </label>
                    )}

                    {(zone.pricingMode === "per_unit" ||
                      zone.pricingMode === "base_plus_per_unit") && (
                      <label className="text-xs font-medium">
                        Rate per Litre / Kg (₹)
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          disabled={!canManage}
                          value={paiseToRupeesStr(zone.ratePerUnitPaise)}
                          onChange={(e) =>
                            updateZone(zone.id, {
                              ratePerUnitPaise: rupeesToPaise(e.target.value),
                            })
                          }
                          className={`${adminInput} mt-1 tabular-nums`}
                        />
                      </label>
                    )}

                    {zone.pricingMode === "per_pack" && (
                      <label className="text-xs font-medium">
                        Rate per Package (₹)
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          disabled={!canManage}
                          value={paiseToRupeesStr(zone.ratePerPackPaise)}
                          onChange={(e) =>
                            updateZone(zone.id, {
                              ratePerPackPaise: rupeesToPaise(e.target.value),
                            })
                          }
                          className={`${adminInput} mt-1 tabular-nums`}
                        />
                      </label>
                    )}

                    <label className="text-xs font-medium">
                      Free Delivery Above (₹, optional)
                      <input
                        type="number"
                        min="0"
                        step="1"
                        disabled={!canManage}
                        placeholder="No free threshold"
                        value={paiseToRupeesStr(zone.freeDeliveryThresholdPaise)}
                        onChange={(e) =>
                          updateZone(zone.id, {
                            freeDeliveryThresholdPaise: rupeesToPaiseOrNull(e.target.value),
                          })
                        }
                        className={`${adminInput} mt-1 tabular-nums`}
                      />
                    </label>

                    <label className="text-xs font-medium">
                      Estimated Delivery Days
                      <input
                        type="number"
                        min="1"
                        max="90"
                        disabled={!canManage}
                        value={zone.estimatedDays}
                        onChange={(e) => {
                          const d = Math.max(1, Math.round(Number(e.target.value) || 7));
                          updateZone(zone.id, { estimatedDays: d });
                        }}
                        className={`${adminInput} mt-1 tabular-nums`}
                      />
                    </label>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Optional Other Applicable Charges */}
          <div className="space-y-3 border-t border-border pt-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-foreground">
                  Other Applicable Charges (Optional)
                </h3>
                <p className="text-xs text-muted-foreground">
                  e.g. Loading, Handling, or Weighbridge charge. Hidden on website when none are
                  enabled.
                </p>
              </div>
              {canManage && (
                <button type="button" onClick={addOtherCharge} className={adminBtnSecondary}>
                  <Plus className="h-3.5 w-3.5" /> Add Charge
                </button>
              )}
            </div>

            {config.otherCharges.map((chg) => (
              <div
                key={chg.id}
                className="grid gap-2.5 sm:gap-3 rounded-xl border border-border bg-card p-3.5 sm:p-4 sm:grid-cols-[1.5fr_1fr_1fr_auto_auto]"
              >
                <input
                  disabled={!canManage}
                  value={chg.label}
                  onChange={(e) => updateOtherCharge(chg.id, { label: e.target.value })}
                  placeholder="Charge name"
                  className={adminInput}
                />
                <select
                  disabled={!canManage}
                  value={chg.mode}
                  onChange={(e) =>
                    updateOtherCharge(chg.id, { mode: e.target.value as OtherChargeMode })
                  }
                  className={adminInput}
                >
                  <option value="flat">Flat per Order</option>
                  <option value="per_unit">Per Litre / Kg</option>
                  <option value="per_pack">Per Package</option>
                </select>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  disabled={!canManage}
                  value={paiseToRupeesStr(chg.amountPaise)}
                  onChange={(e) =>
                    updateOtherCharge(chg.id, { amountPaise: rupeesToPaise(e.target.value) })
                  }
                  placeholder="Amount (₹)"
                  className={`${adminInput} tabular-nums`}
                />
                <label className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                  <input
                    type="checkbox"
                    disabled={!canManage}
                    checked={chg.enabled}
                    onChange={(e) => updateOtherCharge(chg.id, { enabled: e.target.checked })}
                  />
                  Enabled
                </label>
                {canManage && (
                  <button
                    type="button"
                    onClick={() => removeOtherCharge(chg.id)}
                    className={adminBtnDanger}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            ))}
          </div>

          <datalist id="pf-indian-states">
            {INDIAN_STATES.map((s) => (
              <option key={s} value={s} />
            ))}
          </datalist>
        </div>
      )}

      {/* TAB 3: DEFAULT DELIVERY WINDOW & GST */}
      {tab === "delivery" && (
        <div className="rounded-xl border border-border bg-card p-3.5 sm:p-6 space-y-4 sm:space-y-5 max-w-2xl">
          <div>
            <h2 className="text-base font-semibold text-foreground">
              Default Delivery Window &amp; GST Settings
            </h2>
            <p className="mt-1 text-[13px] text-muted-foreground">
              Leave Default GST blank if you prefer to show <strong>To be confirmed</strong> on the
              website.
            </p>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <label className="text-xs font-medium">
              Default Delivery Window (Days)
              <input
                type="number"
                min="1"
                max="90"
                disabled={!canManage}
                value={config.defaultDeliveryDays}
                onChange={(e) => {
                  const days = Math.max(1, Math.round(Number(e.target.value) || 7));
                  setConfig((prev) => ({
                    ...prev,
                    defaultDeliveryDays: days,
                    defaultDeliveryNote: `Within ${days} ${days === 1 ? "day" : "days"}`,
                  }));
                }}
                className={`${adminInput} mt-1 tabular-nums`}
              />
            </label>

            <label className="text-xs font-medium">
              Default GST Rate (%) — blank = TBC
              <input
                type="number"
                min="0"
                max="100"
                step="0.5"
                disabled={!canManage}
                placeholder="To be confirmed"
                value={bpsToPercentStr(config.defaultGstRateBps)}
                onChange={(e) => {
                  const raw = e.target.value.trim();
                  const pct = Number(raw);
                  setConfig((prev) => ({
                    ...prev,
                    defaultGstRateBps:
                      raw && Number.isFinite(pct) && pct >= 0 ? Math.round(pct * 100) : null,
                  }));
                }}
                className={`${adminInput} mt-1 tabular-nums`}
              />
            </label>

            <label className="text-xs font-medium sm:col-span-2">
              Default Delivery Promise Text
              <input
                disabled={!canManage}
                value={config.defaultDeliveryNote}
                onChange={(e) =>
                  setConfig((prev) => ({ ...prev, defaultDeliveryNote: e.target.value }))
                }
                placeholder="Within 7 days"
                className={`${adminInput} mt-1`}
              />
            </label>
          </div>
        </div>
      )}

      {/* TAB 4: PRICING CHANGE HISTORY */}
      {tab === "history" && (
        <div className="rounded-xl border border-border bg-card p-3.5 sm:p-6 space-y-3 sm:space-y-4">
          <div className="flex items-center gap-2">
            <History className="h-4 w-4 text-primary" />
            <h2 className="text-base font-semibold text-foreground">Pricing Change History</h2>
          </div>

          {config.pricingChangeLog.length === 0 ? (
            <p className="text-sm text-muted-foreground">No pricing changes recorded yet.</p>
          ) : (
            <div className="divide-y divide-border/70">
              {config.pricingChangeLog.map((entry) => (
                <div
                  key={entry.id}
                  className="flex flex-wrap items-start justify-between gap-2 py-3 text-sm"
                >
                  <div>
                    <p className="font-medium text-foreground">{entry.summary}</p>
                    <p className="mt-0.5 text-xs text-muted-foreground">By {entry.changedBy}</p>
                  </div>
                  <span className="text-xs text-muted-foreground">
                    {formatDateIN(entry.changedAt)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
