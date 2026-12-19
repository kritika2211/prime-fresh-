import { useEffect, useState, type FormEvent } from "react";
import { AlertCircle, Edit3, Factory, Phone, Plus, ShoppingBag, Trash2 } from "lucide-react";
import {
  createProductionBatchFn,
  createPurchaseFn,
  deleteProductionBatchFn,
  deletePurchaseFn,
  deleteSupplierFn,
  fetchProductionBatchesFn,
  fetchPurchasesFn,
  fetchSuppliersFn,
  saveSupplierFn,
} from "@backend/routes/factory-money.routes";
import { hasPermission } from "@backend/middlewares/rbac";
import {
  QUANTITY_UNITS,
  formatDateIN,
  formatINR,
  type QuantityUnit,
  type StaffPrincipal,
} from "@backend/models/types";
import {
  AdminAlert,
  AdminEmpty,
  AdminLoading,
  StatusBadge,
  adminBtnDanger,
  adminBtnPrimary,
  adminBtnSecondary,
  adminInput,
} from "./admin-ui";

type SupplierRow = Extract<
  Awaited<ReturnType<typeof fetchSuppliersFn>>,
  { ok: true }
>["data"]["rows"][number];
type PurchaseRow = Extract<
  Awaited<ReturnType<typeof fetchPurchasesFn>>,
  { ok: true }
>["data"]["rows"][number];
type BatchRow = Extract<
  Awaited<ReturnType<typeof fetchProductionBatchesFn>>,
  { ok: true }
>["data"]["rows"][number];

const SUPPLIER_TYPES = ["Raw Seeds", "Packaging", "Transport", "Other"] as const;

function SchemaSetupNotice() {
  return (
    <div className="rounded-xl lg:rounded-2xl border border-amber-500/35 bg-amber-500/10 p-3.5 sm:p-6 space-y-2">
      <p className="flex items-center gap-2 text-sm font-semibold text-amber-300">
        <AlertCircle className="h-4 w-4 shrink-0" /> One-Time Database Setup Needed
      </p>
      <p className="text-xs sm:text-sm text-amber-100/90">
        To activate Suppliers, Raw Material Purchases, Production Records, Expenses, Payment
        History, and GST Invoices, run{" "}
        <code className="break-all rounded bg-black/30 px-1.5 py-0.5 text-xs">
          database/migrations/004_factory_operations_and_accounting.sql
        </code>{" "}
        once in your Supabase SQL Editor, then refresh this page.
      </p>
    </div>
  );
}

export function FactoryOpsModule({
  principal,
  section,
  initialOpenForm,
}: {
  principal: StaffPrincipal;
  section: "suppliers" | "purchases" | "production";
  initialOpenForm?: boolean | undefined;
}) {
  const [schemaPending, setSchemaPending] = useState(false);
  const [suppliers, setSuppliers] = useState<SupplierRow[]>([]);
  const [purchases, setPurchases] = useState<PurchaseRow[]>([]);
  const [batches, setBatches] = useState<BatchRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ type: "success" | "error"; text: string } | null>(null);
  const [showForm, setShowForm] = useState(Boolean(initialOpenForm));
  const [editingSupplier, setEditingSupplier] = useState<SupplierRow | null>(null);

  // Purchase line items
  const [purchaseLines, setPurchaseLines] = useState<
    {
      itemName: string;
      itemType: "product" | "packaging";
      quantity: number;
      unit: QuantityUnit;
      rateRupees: string;
      gstPercent: number;
    }[]
  >([
    {
      itemName: "Yellow Mustard Seeds",
      itemType: "product",
      quantity: 1000,
      unit: "kg",
      rateRupees: "",
      gstPercent: 5,
    },
  ]);

  const canManage = hasPermission(principal.permissions, "inventory.manage");

  async function load() {
    setLoading(true);
    setSchemaPending(false);
    if (section === "suppliers") {
      const res = await fetchSuppliersFn();
      if (res.ok) {
        setSchemaPending(res.data.schemaPending);
        setSuppliers(res.data.rows);
      } else {
        setNotice({ type: "error", text: res.message });
      }
    } else if (section === "purchases") {
      const [pRes, sRes] = await Promise.all([fetchPurchasesFn(), fetchSuppliersFn()]);
      if (pRes.ok) {
        setSchemaPending(pRes.data.schemaPending);
        setPurchases(pRes.data.rows);
      }
      if (sRes.ok) setSuppliers(sRes.data.rows);
    } else {
      const res = await fetchProductionBatchesFn();
      if (res.ok) {
        setSchemaPending(res.data.schemaPending);
        setBatches(res.data.rows);
      } else {
        setNotice({ type: "error", text: res.message });
      }
    }
    setLoading(false);
  }

  useEffect(() => {
    setShowForm(Boolean(initialOpenForm));
    setEditingSupplier(null);
    setNotice(null);
    void load();
  }, [section, initialOpenForm]);

  if (loading) return <AdminLoading label={`Loading ${section}…`} />;
  if (schemaPending) return <SchemaSetupNotice />;

  // ==========================================================================
  // 1. SUPPLIERS
  // ==========================================================================
  if (section === "suppliers") {
    async function handleSaveSupplier(e: FormEvent<HTMLFormElement>) {
      e.preventDefault();
      const fd = new FormData(e.currentTarget);
      setBusy(true);
      const res = await saveSupplierFn({
        data: {
          ...(editingSupplier ? { id: editingSupplier.id } : {}),
          name: String(fd.get("name") ?? ""),
          contactPerson: String(fd.get("contactPerson") ?? ""),
          phone: String(fd.get("phone") ?? ""),
          email: String(fd.get("email") ?? ""),
          gstin: String(fd.get("gstin") ?? ""),
          address: String(fd.get("address") ?? ""),
          supplyType: String(
            fd.get("supplyType") ?? "Raw Seeds",
          ) as (typeof SUPPLIER_TYPES)[number],
          notes: String(fd.get("notes") ?? ""),
        },
      });
      setBusy(false);
      if (res.ok) {
        setShowForm(false);
        setEditingSupplier(null);
        setNotice({
          type: "success",
          text: editingSupplier ? "Supplier updated." : "Supplier saved.",
        });
        void load();
      } else {
        setNotice({ type: "error", text: res.message });
      }
    }

    return (
      <div className="space-y-4 lg:space-y-6">
        {notice && (
          <AdminAlert type={notice.type} message={notice.text} onDismiss={() => setNotice(null)} />
        )}

        <div className="flex flex-wrap items-center justify-between gap-2.5 sm:gap-3">
          <p className="text-xs sm:text-sm text-muted-foreground">
            Seed, packaging, and transport suppliers for your factory.
          </p>
          {canManage && (
            <button
              type="button"
              onClick={() => {
                setEditingSupplier(null);
                setShowForm((v) => !v);
              }}
              className={adminBtnPrimary}
            >
              <Plus className="h-4 w-4" /> {showForm ? "Close Form" : "Add Supplier"}
            </button>
          )}
        </div>

        {showForm && canManage && (
          <form
            key={editingSupplier?.id ?? "new-supplier"}
            onSubmit={handleSaveSupplier}
            className="grid gap-3 sm:gap-4 rounded-xl lg:rounded-2xl border border-border bg-card p-3.5 sm:p-5 lg:p-6 sm:grid-cols-2"
          >
            <h3 className="sm:col-span-2 text-base font-semibold">
              {editingSupplier ? `Edit Supplier — ${editingSupplier.name}` : "New Supplier"}
            </h3>
            <label className="text-xs font-medium">
              Supplier Name *
              <input
                name="name"
                required
                defaultValue={editingSupplier?.name ?? ""}
                className={`${adminInput} mt-1`}
              />
            </label>
            <label className="text-xs font-medium">
              Supplies
              <select
                name="supplyType"
                defaultValue={editingSupplier?.supply_type ?? "Raw Seeds"}
                className={`${adminInput} mt-1`}
              >
                {SUPPLIER_TYPES.map((t) => (
                  <option key={t}>{t}</option>
                ))}
              </select>
            </label>
            <label className="text-xs font-medium">
              Contact Person
              <input
                name="contactPerson"
                defaultValue={editingSupplier?.contact_person ?? ""}
                className={`${adminInput} mt-1`}
              />
            </label>
            <label className="text-xs font-medium">
              Phone
              <input
                name="phone"
                defaultValue={editingSupplier?.phone ?? ""}
                className={`${adminInput} mt-1`}
              />
            </label>
            <label className="text-xs font-medium">
              Email
              <input
                name="email"
                type="email"
                defaultValue={editingSupplier?.email ?? ""}
                className={`${adminInput} mt-1`}
              />
            </label>
            <label className="text-xs font-medium">
              GSTIN
              <input
                name="gstin"
                defaultValue={editingSupplier?.gstin ?? ""}
                className={`${adminInput} mt-1 uppercase`}
              />
            </label>
            <label className="text-xs font-medium sm:col-span-2">
              Address
              <input
                name="address"
                defaultValue={editingSupplier?.address ?? ""}
                className={`${adminInput} mt-1`}
              />
            </label>
            <label className="text-xs font-medium sm:col-span-2">
              Notes
              <input
                name="notes"
                defaultValue={editingSupplier?.notes ?? ""}
                className={`${adminInput} mt-1`}
              />
            </label>
            <div className="sm:col-span-2 flex gap-2">
              <button type="submit" disabled={busy} className={adminBtnPrimary}>
                {editingSupplier ? "Update Supplier" : "Save Supplier"}
              </button>
              {editingSupplier && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingSupplier(null);
                    setShowForm(false);
                  }}
                  className={adminBtnSecondary}
                >
                  Cancel
                </button>
              )}
            </div>
          </form>
        )}

        {suppliers.filter((s) => s.is_active).length === 0 ? (
          <AdminEmpty
            title="No suppliers added yet"
            description="Add your raw seed, tin/drum packaging, or transport suppliers here."
          />
        ) : (
          <div className="grid gap-3 sm:gap-4 md:grid-cols-2">
            {suppliers
              .filter((s) => s.is_active)
              .map((s) => (
                <div
                  key={s.id}
                  className="rounded-xl lg:rounded-2xl border border-border bg-card p-3.5 sm:p-4 lg:p-5 space-y-2"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-mono text-xs text-primary">{s.supplier_code}</p>
                      <h4 className="mt-0.5 text-base font-semibold text-foreground">{s.name}</h4>
                    </div>
                    <span className="shrink-0 rounded-full border border-border bg-secondary/60 px-2.5 py-0.5 text-xs">
                      {s.supply_type}
                    </span>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {[s.contact_person, s.phone, s.email].filter(Boolean).join(" · ") ||
                      "No contact details recorded"}
                  </p>
                  {s.gstin && (
                    <p className="text-xs text-muted-foreground">
                      GSTIN: <span className="font-mono text-foreground">{s.gstin}</span>
                    </p>
                  )}
                  {s.address && <p className="text-xs text-muted-foreground">{s.address}</p>}
                  <div className="flex flex-wrap gap-2 border-t border-border pt-3 mt-2">
                    {s.phone && (
                      <a
                        href={`tel:${s.phone.replace(/[^+\d]/g, "")}`}
                        className={adminBtnSecondary}
                      >
                        <Phone className="h-3.5 w-3.5" /> Call
                      </a>
                    )}
                    {canManage && (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingSupplier(s);
                            setShowForm(true);
                          }}
                          className={adminBtnSecondary}
                        >
                          <Edit3 className="h-3.5 w-3.5" /> Edit
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={async () => {
                            if (!window.confirm(`Remove supplier "${s.name}"?`)) return;
                            setBusy(true);
                            const res = await deleteSupplierFn({ data: { id: s.id } });
                            setBusy(false);
                            if (res.ok) {
                              setNotice({
                                type: "success",
                                text: res.data.archived
                                  ? `${s.name} archived (linked to past purchases).`
                                  : `${s.name} deleted.`,
                              });
                              void load();
                            } else {
                              setNotice({ type: "error", text: res.message });
                            }
                          }}
                          className={adminBtnDanger}
                        >
                          <Trash2 className="h-3.5 w-3.5" /> Remove
                        </button>
                      </>
                    )}
                  </div>
                </div>
              ))}
          </div>
        )}
      </div>
    );
  }

  // ==========================================================================
  // 2. RAW MATERIAL PURCHASES
  // ==========================================================================
  if (section === "purchases") {
    async function handleCreatePurchase(e: FormEvent<HTMLFormElement>) {
      e.preventDefault();
      const fd = new FormData(e.currentTarget);
      const supplierId = String(fd.get("supplierId") ?? "");
      if (!supplierId) {
        setNotice({ type: "error", text: "Please select a supplier first." });
        return;
      }
      setBusy(true);
      const res = await createPurchaseFn({
        data: {
          supplierId,
          billNumber: String(fd.get("billNumber") ?? ""),
          purchaseDate: String(fd.get("purchaseDate") ?? new Date().toISOString().slice(0, 10)),
          warehouse: String(fd.get("warehouse") ?? "Jaipur Main Mill"),
          updateStock: fd.has("updateStock"),
          notes: String(fd.get("notes") ?? ""),
          items: purchaseLines.map((l) => ({
            itemName: l.itemName,
            itemType: l.itemType,
            quantity: Number(l.quantity),
            unit: l.unit,
            unitPricePaise: Math.round(Number(l.rateRupees || 0) * 100),
            gstRateBps: Math.round(Number(l.gstPercent || 0) * 100),
          })),
        },
      });
      setBusy(false);
      if (res.ok) {
        setShowForm(false);
        setNotice({
          type: "success",
          text: `Purchase ${res.data.purchaseNumber} recorded.`,
        });
        void load();
      } else {
        setNotice({ type: "error", text: res.message });
      }
    }

    return (
      <div className="space-y-4 lg:space-y-6">
        {notice && (
          <AdminAlert type={notice.type} message={notice.text} onDismiss={() => setNotice(null)} />
        )}

        <div className="flex flex-wrap items-center justify-between gap-2.5 sm:gap-3">
          <p className="text-xs sm:text-sm text-muted-foreground">
            Record incoming raw seed and packaging purchases from suppliers.
          </p>
          {canManage && (
            <button
              type="button"
              onClick={() => setShowForm((v) => !v)}
              className={adminBtnPrimary}
            >
              <ShoppingBag className="h-4 w-4" /> {showForm ? "Close Form" : "Record Purchase"}
            </button>
          )}
        </div>

        {showForm && canManage && (
          <form
            onSubmit={handleCreatePurchase}
            className="space-y-4 lg:space-y-5 rounded-xl lg:rounded-2xl border border-border bg-card p-3.5 sm:p-5 lg:p-6"
          >
            <h3 className="text-base font-semibold">Record Purchase</h3>
            {suppliers.length === 0 ? (
              <p className="text-sm text-amber-300">
                Add at least one supplier in the Suppliers tab before recording a purchase.
              </p>
            ) : (
              <>
                <div className="grid gap-3 sm:gap-4 sm:grid-cols-4">
                  <label className="text-xs font-medium sm:col-span-2">
                    Supplier *
                    <select name="supplierId" required className={`${adminInput} mt-1`}>
                      <option value="">Select supplier…</option>
                      {suppliers.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name} ({s.supply_type})
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="text-xs font-medium">
                    Supplier Bill No.
                    <input name="billNumber" className={`${adminInput} mt-1`} />
                  </label>
                  <label className="text-xs font-medium">
                    Purchase Date
                    <input
                      name="purchaseDate"
                      type="date"
                      defaultValue={new Date().toISOString().slice(0, 10)}
                      className={`${adminInput} mt-1`}
                    />
                  </label>
                </div>

                <div className="space-y-3">
                  <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    Items Purchased
                  </p>
                  {purchaseLines.map((line, idx) => (
                    <div
                      key={idx}
                      className="grid grid-cols-2 gap-2.5 sm:gap-3 rounded-xl border border-border bg-background/40 p-2.5 sm:p-3 sm:grid-cols-3 lg:grid-cols-6 items-end"
                    >
                      <label className="text-xs col-span-2">
                        Item Name *
                        <input
                          required
                          value={line.itemName}
                          onChange={(e) =>
                            setPurchaseLines(
                              purchaseLines.map((l, i) =>
                                i === idx ? { ...l, itemName: e.target.value } : l,
                              ),
                            )
                          }
                          className={`${adminInput} mt-1`}
                        />
                      </label>
                      <label className="text-xs">
                        Quantity *
                        <input
                          type="number"
                          step="0.001"
                          min="0.001"
                          required
                          value={line.quantity}
                          onChange={(e) =>
                            setPurchaseLines(
                              purchaseLines.map((l, i) =>
                                i === idx ? { ...l, quantity: Number(e.target.value) } : l,
                              ),
                            )
                          }
                          className={`${adminInput} mt-1`}
                        />
                      </label>
                      <label className="text-xs">
                        Unit
                        <select
                          value={line.unit}
                          onChange={(e) =>
                            setPurchaseLines(
                              purchaseLines.map((l, i) =>
                                i === idx ? { ...l, unit: e.target.value as QuantityUnit } : l,
                              ),
                            )
                          }
                          className={`${adminInput} mt-1`}
                        >
                          {QUANTITY_UNITS.map((u) => (
                            <option key={u}>{u}</option>
                          ))}
                        </select>
                      </label>
                      <label className="text-xs">
                        Rate (₹ / unit)
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          required
                          value={line.rateRupees}
                          onChange={(e) =>
                            setPurchaseLines(
                              purchaseLines.map((l, i) =>
                                i === idx ? { ...l, rateRupees: e.target.value } : l,
                              ),
                            )
                          }
                          className={`${adminInput} mt-1`}
                        />
                      </label>
                      <div className="flex items-end gap-1.5">
                        <label className="text-xs flex-1">
                          GST %
                          <input
                            type="number"
                            min="0"
                            max="100"
                            value={line.gstPercent}
                            onChange={(e) =>
                              setPurchaseLines(
                                purchaseLines.map((l, i) =>
                                  i === idx ? { ...l, gstPercent: Number(e.target.value) } : l,
                                ),
                              )
                            }
                            className={`${adminInput} mt-1`}
                          />
                        </label>
                        {purchaseLines.length > 1 && (
                          <button
                            type="button"
                            onClick={() =>
                              setPurchaseLines(purchaseLines.filter((_, i) => i !== idx))
                            }
                            className={adminBtnDanger}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                  <button
                    type="button"
                    onClick={() =>
                      setPurchaseLines([
                        ...purchaseLines,
                        {
                          itemName: "",
                          itemType: "product",
                          quantity: 100,
                          unit: "kg",
                          rateRupees: "",
                          gstPercent: 5,
                        },
                      ])
                    }
                    className={adminBtnSecondary}
                  >
                    <Plus className="h-3.5 w-3.5" /> Add Another Item
                  </button>
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <label className="text-xs font-medium">
                    Godown / Warehouse
                    <input
                      name="warehouse"
                      defaultValue="Jaipur Main Mill"
                      className={`${adminInput} mt-1`}
                    />
                  </label>
                  <label className="text-xs font-medium">
                    Notes
                    <input name="notes" className={`${adminInput} mt-1`} />
                  </label>
                </div>

                <label className="inline-flex items-center gap-2 text-sm text-foreground">
                  <input type="checkbox" name="updateStock" defaultChecked />
                  Automatically add purchased quantities to Stock
                </label>

                <div>
                  <button type="submit" disabled={busy} className={adminBtnPrimary}>
                    Save Purchase
                  </button>
                </div>
              </>
            )}
          </form>
        )}

        {purchases.length === 0 ? (
          <AdminEmpty
            title="No purchases recorded yet"
            description="Record raw seed and packaging purchases to track incoming stock and supplier balances."
          />
        ) : (
          <div className="space-y-3 lg:space-y-4">
            {purchases.map((p) => (
              <div
                key={p.id}
                className="rounded-xl lg:rounded-2xl border border-border bg-card p-3.5 sm:p-4 lg:p-5 space-y-2.5 lg:space-y-3"
              >
                <div className="flex flex-wrap items-start justify-between gap-2.5 sm:gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-sm font-semibold text-primary">
                        {p.purchase_number}
                      </span>
                      <StatusBadge status={p.payment_status} />
                      {p.stock_updated && (
                        <span className="rounded-full border border-emerald-500/25 bg-emerald-500/15 px-2.5 py-0.5 text-[11px] text-emerald-300">
                          Added to Stock
                        </span>
                      )}
                    </div>
                    <h4 className="mt-1 text-base font-semibold text-foreground">
                      {p.supplier_name}
                    </h4>
                    <p className="text-xs text-muted-foreground">
                      Date: {formatDateIN(p.purchase_date)}
                      {p.bill_number ? ` · Bill #${p.bill_number}` : ""} · {p.warehouse}
                    </p>
                  </div>
                  <div className="w-full sm:w-auto flex items-baseline justify-between gap-2 border-t border-border/60 pt-2 sm:block sm:border-0 sm:pt-0 sm:text-right">
                    <p className="text-lg sm:text-xl font-semibold tabular-nums text-foreground">
                      {formatINR(p.total_paise)}
                    </p>
                    <p className="text-xs text-muted-foreground tabular-nums">
                      Paid: {formatINR(p.paid_paise)} · Balance:{" "}
                      {formatINR(Math.max(0, p.total_paise - p.paid_paise))}
                    </p>
                  </div>
                </div>
                <div className="border-t border-border pt-3 text-xs space-y-1">
                  {p.items.map((item) => (
                    <p key={item.id}>
                      <strong>{item.item_name}</strong> · {item.quantity} {item.unit} ×{" "}
                      {formatINR(item.unit_price_paise)} = {formatINR(item.line_total_paise)}
                    </p>
                  ))}
                </div>
                {canManage && p.paid_paise === 0 && (
                  <div className="flex justify-end border-t border-border pt-2">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={async () => {
                        if (!window.confirm(`Delete purchase ${p.purchase_number}?`)) return;
                        setBusy(true);
                        const res = await deletePurchaseFn({ data: { id: p.id } });
                        setBusy(false);
                        if (res.ok) {
                          setNotice({
                            type: "success",
                            text: `Purchase ${p.purchase_number} deleted.`,
                          });
                          void load();
                        } else {
                          setNotice({ type: "error", text: res.message });
                        }
                      }}
                      className={adminBtnDanger}
                    >
                      <Trash2 className="h-3.5 w-3.5" /> Delete
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }

  // ==========================================================================
  // 3. PRODUCTION / CRUSHING RECORDS
  // ==========================================================================
  async function handleCreateBatch(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    setBusy(true);
    const res = await createProductionBatchFn({
      data: {
        batchDate: String(fd.get("batchDate") ?? new Date().toISOString().slice(0, 10)),
        warehouse: String(fd.get("warehouse") ?? "Jaipur Main Mill"),
        rawMaterialName: String(fd.get("rawMaterialName") ?? ""),
        rawQuantity: Number(fd.get("rawQuantity") ?? 0),
        rawUnit: String(fd.get("rawUnit") ?? "kg") as QuantityUnit,
        oilProductName: String(fd.get("oilProductName") ?? ""),
        oilQuantity: Number(fd.get("oilQuantity") ?? 0),
        oilUnit: String(fd.get("oilUnit") ?? "litres") as QuantityUnit,
        cakeProductName: String(fd.get("cakeProductName") ?? ""),
        cakeQuantity: Number(fd.get("cakeQuantity") ?? 0),
        cakeUnit: String(fd.get("cakeUnit") ?? "kg") as QuantityUnit,
        updateStock: fd.has("updateStock"),
        notes: String(fd.get("notes") ?? ""),
      },
    });
    setBusy(false);
    if (res.ok) {
      setShowForm(false);
      setNotice({ type: "success", text: `Production batch ${res.data.batchNumber} recorded.` });
      void load();
    } else {
      setNotice({ type: "error", text: res.message });
    }
  }

  return (
    <div className="space-y-4 lg:space-y-6">
      {notice && (
        <AdminAlert type={notice.type} message={notice.text} onDismiss={() => setNotice(null)} />
      )}

      <div className="flex flex-wrap items-center justify-between gap-2.5 sm:gap-3">
        <p className="text-xs sm:text-sm text-muted-foreground">
          Record daily seed crushing — raw seeds used and finished oil &amp; de-oiled cake produced.
        </p>
        {canManage && (
          <button type="button" onClick={() => setShowForm((v) => !v)} className={adminBtnPrimary}>
            <Factory className="h-4 w-4" /> {showForm ? "Close Form" : "Record Production"}
          </button>
        )}
      </div>

      {showForm && canManage && (
        <form
          onSubmit={handleCreateBatch}
          className="space-y-4 lg:space-y-5 rounded-xl lg:rounded-2xl border border-border bg-card p-3.5 sm:p-5 lg:p-6"
        >
          <h3 className="text-base font-semibold">Record Production</h3>
          <div className="grid gap-3 sm:gap-4 sm:grid-cols-2">
            <label className="text-xs font-medium">
              Date
              <input
                name="batchDate"
                type="date"
                defaultValue={new Date().toISOString().slice(0, 10)}
                className={`${adminInput} mt-1`}
              />
            </label>
            <label className="text-xs font-medium">
              Godown / Mill
              <input
                name="warehouse"
                defaultValue="Jaipur Main Mill"
                className={`${adminInput} mt-1`}
              />
            </label>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:gap-4 rounded-xl border border-border bg-background/40 p-3 sm:p-4 sm:grid-cols-3">
            <label className="text-xs font-medium col-span-2 sm:col-span-1">
              Raw Seeds Used *
              <input
                name="rawMaterialName"
                required
                defaultValue="Yellow Mustard Seeds"
                className={`${adminInput} mt-1`}
              />
            </label>
            <label className="text-xs font-medium">
              Quantity Used *
              <input
                name="rawQuantity"
                type="number"
                step="0.001"
                min="0.001"
                required
                className={`${adminInput} mt-1`}
              />
            </label>
            <label className="text-xs font-medium">
              Unit
              <select name="rawUnit" defaultValue="kg" className={`${adminInput} mt-1`}>
                {QUANTITY_UNITS.map((u) => (
                  <option key={u}>{u}</option>
                ))}
              </select>
            </label>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:gap-4 rounded-xl border border-border bg-background/40 p-3 sm:p-4 sm:grid-cols-3">
            <label className="text-xs font-medium col-span-2 sm:col-span-1">
              Finished Oil Produced *
              <input
                name="oilProductName"
                required
                defaultValue="Yellow Mustard Oil"
                className={`${adminInput} mt-1`}
              />
            </label>
            <label className="text-xs font-medium">
              Oil Quantity *
              <input
                name="oilQuantity"
                type="number"
                step="0.001"
                min="0"
                required
                className={`${adminInput} mt-1`}
              />
            </label>
            <label className="text-xs font-medium">
              Unit
              <select name="oilUnit" defaultValue="litres" className={`${adminInput} mt-1`}>
                {QUANTITY_UNITS.map((u) => (
                  <option key={u}>{u}</option>
                ))}
              </select>
            </label>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:gap-4 rounded-xl border border-border bg-background/40 p-3 sm:p-4 sm:grid-cols-3">
            <label className="text-xs font-medium col-span-2 sm:col-span-1">
              De-oiled Cake Produced (optional)
              <input
                name="cakeProductName"
                defaultValue="Yellow Mustard Cake"
                className={`${adminInput} mt-1`}
              />
            </label>
            <label className="text-xs font-medium">
              Cake Quantity
              <input
                name="cakeQuantity"
                type="number"
                step="0.001"
                min="0"
                defaultValue="0"
                className={`${adminInput} mt-1`}
              />
            </label>
            <label className="text-xs font-medium">
              Unit
              <select name="cakeUnit" defaultValue="kg" className={`${adminInput} mt-1`}>
                {QUANTITY_UNITS.map((u) => (
                  <option key={u}>{u}</option>
                ))}
              </select>
            </label>
          </div>

          <label className="block text-xs font-medium">
            Notes (shift, machine, remarks)
            <input name="notes" className={`${adminInput} mt-1`} />
          </label>

          <label className="inline-flex items-center gap-2 text-sm text-foreground">
            <input type="checkbox" name="updateStock" defaultChecked />
            Automatically update Stock (deduct raw seeds, add oil &amp; cake produced)
          </label>

          <div>
            <button type="submit" disabled={busy} className={adminBtnPrimary}>
              Save Production Batch
            </button>
          </div>
        </form>
      )}

      {batches.length === 0 ? (
        <AdminEmpty
          title="No production batches recorded yet"
          description="Log daily crushing batches to track raw seeds used and oil & cake produced."
        />
      ) : (
        <div className="space-y-3 lg:space-y-4">
          {batches.map((b) => (
            <div
              key={b.id}
              className="rounded-xl lg:rounded-2xl border border-border bg-card p-3.5 sm:p-4 lg:p-5 space-y-2.5 lg:space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-sm font-semibold text-primary">
                    {b.batch_number}
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {formatDateIN(b.batch_date)} · {b.warehouse}
                  </span>
                </div>
                {b.stock_updated && (
                  <span className="rounded-full border border-emerald-500/25 bg-emerald-500/15 px-2.5 py-0.5 text-[11px] text-emerald-300">
                    Stock Updated
                  </span>
                )}
              </div>
              <div className="grid gap-2 sm:gap-3 text-xs sm:grid-cols-3">
                <div className="rounded-lg sm:rounded-xl bg-background/40 p-2.5 sm:p-3">
                  <p className="text-muted-foreground">Raw Material Used</p>
                  <p className="mt-1 font-semibold text-foreground">
                    {b.raw_material_name}: {b.raw_quantity} {b.raw_unit}
                  </p>
                </div>
                <div className="rounded-lg sm:rounded-xl bg-background/40 p-2.5 sm:p-3">
                  <p className="text-muted-foreground">Oil Produced</p>
                  <p className="mt-1 font-semibold text-primary">
                    {b.oil_product_name}: {b.oil_quantity} {b.oil_unit}
                  </p>
                </div>
                <div className="rounded-lg sm:rounded-xl bg-background/40 p-2.5 sm:p-3">
                  <p className="text-muted-foreground">Cake Produced</p>
                  <p className="mt-1 font-semibold text-foreground">
                    {b.cake_product_name && b.cake_quantity > 0
                      ? `${b.cake_product_name}: ${b.cake_quantity} ${b.cake_unit}`
                      : "—"}
                  </p>
                </div>
              </div>
              {b.notes && <p className="text-xs text-muted-foreground">{b.notes}</p>}
              {canManage && (
                <div className="flex justify-end border-t border-border pt-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={async () => {
                      if (!window.confirm(`Delete production batch ${b.batch_number}?`)) return;
                      setBusy(true);
                      const res = await deleteProductionBatchFn({ data: { id: b.id } });
                      setBusy(false);
                      if (res.ok) {
                        setNotice({ type: "success", text: `Batch ${b.batch_number} deleted.` });
                        void load();
                      } else {
                        setNotice({ type: "error", text: res.message });
                      }
                    }}
                    className={adminBtnDanger}
                  >
                    <Trash2 className="h-3.5 w-3.5" /> Delete
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
