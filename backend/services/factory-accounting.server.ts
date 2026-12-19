import { DEFAULT_BUSINESS_PROFILE } from "@backend/config/database.server";
import { getSupabaseAdmin, isSupabaseConfigured } from "@backend/config/supabase.server";
import {
  generateDeliveryChallanPdfBytes,
  generatePaymentReceiptPdfBytes,
  generateQuotationPdfBytes,
} from "@backend/services/pdf.server";
import { sbRecordAuditLog } from "@backend/services/supabase-auth.server";
import { sbRecordStockMovement } from "@backend/services/supabase-store.server";
import { dispatchCustomerLifecycleNotification } from "@backend/services/notifications.server";
import {
  formatDateIN,
  type BusinessProfile,
  type PaymentStatus,
  type StaffPrincipal,
} from "@backend/models/types";

export const SUPPLIER_TYPES = ["Raw Seeds", "Packaging", "Transport", "Other"] as const;
export type SupplierType = (typeof SUPPLIER_TYPES)[number];

export const PAYMENT_MODES = ["UPI", "NEFT/RTGS", "Bank Transfer", "Cash", "Cheque"] as const;
export type PaymentMode = (typeof PAYMENT_MODES)[number];

export const EXPENSE_CATEGORIES = [
  "Electricity",
  "Labour",
  "Transport",
  "Maintenance",
  "Packaging",
  "Rent",
  "Other",
] as const;
export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number];

function isMissingTableError(
  error: { code?: string; message?: string } | null | undefined,
): boolean {
  if (!error) return false;
  return (
    error.code === "42P01" ||
    error.code === "PGRST205" ||
    String(error.message ?? "").includes("does not exist") ||
    String(error.message ?? "").includes("schema cache")
  );
}

async function nextSeq(seqKey: string, prefix: string): Promise<string> {
  const sb = getSupabaseAdmin();
  const { data, error } = await sb.rpc("next_sequence_number", {
    p_seq_key: seqKey,
    p_prefix: prefix,
  });
  if (!error && typeof data === "string" && data) return data;
  const year = new Date().getFullYear();
  return `${prefix}-${year}-${Date.now().toString().slice(-4)}`;
}

function actorProfileId(actor: StaffPrincipal): string | null {
  return actor.isOwnerKey || !actor.id || actor.id === "owner-key" ? null : actor.id;
}

// ============================================================================
// 1. SUPPLIERS
// ============================================================================

export type SupplierRow = {
  id: string;
  supplier_code: string;
  name: string;
  contact_person: string;
  phone: string;
  email: string;
  gstin: string;
  address: string;
  supply_type: SupplierType;
  notes: string;
  is_active: boolean;
  created_at: string;
};

export async function listSuppliers(): Promise<{ schemaPending: boolean; rows: SupplierRow[] }> {
  if (!isSupabaseConfigured()) return { schemaPending: true, rows: [] };
  const sb = getSupabaseAdmin();
  const { data, error } = await sb.from("suppliers").select("*").order("name", { ascending: true });
  if (error) {
    if (isMissingTableError(error)) return { schemaPending: true, rows: [] };
    throw new Error(error.message);
  }
  return {
    schemaPending: false,
    rows: ((data ?? []) as Record<string, unknown>[]).map((r) => ({
      id: String(r["id"]),
      supplier_code: String(r["supplier_code"]),
      name: String(r["name"]),
      contact_person: String(r["contact_person"] ?? ""),
      phone: String(r["phone"] ?? ""),
      email: String(r["email"] ?? ""),
      gstin: String(r["gstin"] ?? ""),
      address: String(r["address"] ?? ""),
      supply_type: String(r["supply_type"] ?? "Raw Seeds") as SupplierType,
      notes: String(r["notes"] ?? ""),
      is_active: Boolean(r["is_active"] ?? true),
      created_at: String(r["created_at"]),
    })),
  };
}

export async function saveSupplier(
  actor: StaffPrincipal,
  input: {
    id?: string | undefined;
    name: string;
    contactPerson: string;
    phone: string;
    email: string;
    gstin: string;
    address: string;
    supplyType: SupplierType;
    notes: string;
  },
) {
  const sb = getSupabaseAdmin();
  if (input.id) {
    const { error } = await sb
      .from("suppliers")
      .update({
        name: input.name.trim(),
        contact_person: input.contactPerson.trim(),
        phone: input.phone.trim(),
        email: input.email.trim(),
        gstin: input.gstin.trim().toUpperCase(),
        address: input.address.trim(),
        supply_type: input.supplyType,
        notes: input.notes.trim(),
        updated_at: new Date().toISOString(),
      })
      .eq("id", input.id);
    if (error) throw new Error(error.message);
    await sbRecordAuditLog(actor, "update_supplier", "supplier", input.id, { name: input.name });
    return { id: input.id };
  }

  const supplierCode = await nextSeq("supplier", "PF-SUP");
  const { data, error } = await sb
    .from("suppliers")
    .insert({
      supplier_code: supplierCode,
      name: input.name.trim(),
      contact_person: input.contactPerson.trim(),
      phone: input.phone.trim(),
      email: input.email.trim(),
      gstin: input.gstin.trim().toUpperCase(),
      address: input.address.trim(),
      supply_type: input.supplyType,
      notes: input.notes.trim(),
      created_by: actorProfileId(actor),
    })
    .select("id, supplier_code")
    .single();
  if (error || !data) throw new Error(error?.message || "Could not save supplier.");
  await sbRecordAuditLog(actor, "create_supplier", "supplier", String(data.id), {
    supplierCode,
    name: input.name,
  });
  return { id: String(data.id), supplierCode: String(data.supplier_code) };
}

export async function deleteSupplier(actor: StaffPrincipal, id: string) {
  const sb = getSupabaseAdmin();
  const { count } = await sb
    .from("purchases")
    .select("id", { count: "exact", head: true })
    .eq("supplier_id", id);
  if ((count ?? 0) > 0) {
    const { error } = await sb
      .from("suppliers")
      .update({ is_active: false, updated_at: new Date().toISOString() })
      .eq("id", id);
    if (error) throw new Error(error.message);
    await sbRecordAuditLog(actor, "archive_supplier", "supplier", id);
    return { archived: true };
  }
  const { error } = await sb.from("suppliers").delete().eq("id", id);
  if (error) throw new Error(error.message);
  await sbRecordAuditLog(actor, "delete_supplier", "supplier", id);
  return { archived: false };
}

// ============================================================================
// 2. RAW MATERIAL PURCHASES
// ============================================================================

export type PurchaseItemRow = {
  id: string;
  item_name: string;
  item_type: "product" | "packaging";
  quantity: number;
  unit: string;
  unit_price_paise: number;
  gst_rate_bps: number;
  line_subtotal_paise: number;
  line_tax_paise: number;
  line_total_paise: number;
};

export type PurchaseRow = {
  id: string;
  purchase_number: string;
  supplier_id: string;
  supplier_name: string;
  bill_number: string;
  purchase_date: string;
  warehouse: string;
  subtotal_paise: number;
  tax_paise: number;
  total_paise: number;
  paid_paise: number;
  payment_status: PaymentStatus;
  stock_updated: boolean;
  notes: string;
  created_at: string;
  items: PurchaseItemRow[];
};

export async function listPurchases(): Promise<{ schemaPending: boolean; rows: PurchaseRow[] }> {
  if (!isSupabaseConfigured()) return { schemaPending: true, rows: [] };
  const sb = getSupabaseAdmin();
  const [pRes, sRes, iRes] = await Promise.all([
    sb
      .from("purchases")
      .select("*")
      .order("purchase_date", { ascending: false })
      .order("created_at", { ascending: false })
      .limit(200),
    sb.from("suppliers").select("id, name"),
    sb.from("purchase_items").select("*"),
  ]);
  if (pRes.error) {
    if (isMissingTableError(pRes.error)) return { schemaPending: true, rows: [] };
    throw new Error(pRes.error.message);
  }
  const supName = new Map(
    ((sRes.data ?? []) as Record<string, unknown>[]).map((s) => [
      String(s["id"]),
      String(s["name"]),
    ]),
  );
  const itemsByPurchase = new Map<string, PurchaseItemRow[]>();
  for (const row of (iRes.data ?? []) as Record<string, unknown>[]) {
    const pid = String(row["purchase_id"]);
    const list = itemsByPurchase.get(pid) ?? [];
    list.push({
      id: String(row["id"]),
      item_name: String(row["item_name"]),
      item_type: String(row["item_type"] ?? "product") as "product" | "packaging",
      quantity: Number(row["quantity"] ?? 0),
      unit: String(row["unit"] ?? "kg"),
      unit_price_paise: Number(row["unit_price_paise"] ?? 0),
      gst_rate_bps: Number(row["gst_rate_bps"] ?? 0),
      line_subtotal_paise: Number(row["line_subtotal_paise"] ?? 0),
      line_tax_paise: Number(row["line_tax_paise"] ?? 0),
      line_total_paise: Number(row["line_total_paise"] ?? 0),
    });
    itemsByPurchase.set(pid, list);
  }

  return {
    schemaPending: false,
    rows: ((pRes.data ?? []) as Record<string, unknown>[]).map((r) => ({
      id: String(r["id"]),
      purchase_number: String(r["purchase_number"]),
      supplier_id: String(r["supplier_id"]),
      supplier_name: supName.get(String(r["supplier_id"])) ?? "Supplier",
      bill_number: String(r["bill_number"] ?? ""),
      purchase_date: String(r["purchase_date"]),
      warehouse: String(r["warehouse"] ?? "Jaipur Main Mill"),
      subtotal_paise: Number(r["subtotal_paise"] ?? 0),
      tax_paise: Number(r["tax_paise"] ?? 0),
      total_paise: Number(r["total_paise"] ?? 0),
      paid_paise: Number(r["paid_paise"] ?? 0),
      payment_status: String(r["payment_status"] ?? "Unpaid") as PaymentStatus,
      stock_updated: Boolean(r["stock_updated"]),
      notes: String(r["notes"] ?? ""),
      created_at: String(r["created_at"]),
      items: itemsByPurchase.get(String(r["id"])) ?? [],
    })),
  };
}

export async function createPurchase(
  actor: StaffPrincipal,
  input: {
    supplierId: string;
    billNumber: string;
    purchaseDate: string;
    warehouse: string;
    updateStock: boolean;
    notes: string;
    items: {
      itemName: string;
      itemType: "product" | "packaging";
      quantity: number;
      unit: string;
      unitPricePaise: number;
      gstRateBps: number;
    }[];
  },
) {
  const sb = getSupabaseAdmin();
  const purchaseNumber = await nextSeq("purchase", "PF-PUR");
  const calcItems = input.items.map((item) => {
    const sub = Math.round(item.quantity * item.unitPricePaise);
    const tax = Math.round((sub * item.gstRateBps) / 10000);
    return { ...item, sub, tax, total: sub + tax };
  });
  const subtotalPaise = calcItems.reduce((a, b) => a + b.sub, 0);
  const taxPaise = calcItems.reduce((a, b) => a + b.tax, 0);
  const totalPaise = subtotalPaise + taxPaise;

  const { data: created, error } = await sb
    .from("purchases")
    .insert({
      purchase_number: purchaseNumber,
      supplier_id: input.supplierId,
      bill_number: input.billNumber.trim(),
      purchase_date: input.purchaseDate || new Date().toISOString().slice(0, 10),
      warehouse: input.warehouse.trim() || "Jaipur Main Mill",
      subtotal_paise: subtotalPaise,
      tax_paise: taxPaise,
      total_paise: totalPaise,
      paid_paise: 0,
      payment_status: "Unpaid",
      stock_updated: input.updateStock,
      notes: input.notes.trim(),
      created_by: actorProfileId(actor),
    })
    .select("id")
    .single();
  if (error || !created) throw new Error(error?.message || "Could not record purchase.");
  const purchaseId = String(created.id);

  const { error: itemsErr } = await sb.from("purchase_items").insert(
    calcItems.map((i) => ({
      purchase_id: purchaseId,
      item_name: i.itemName.trim(),
      item_type: i.itemType,
      quantity: i.quantity,
      unit: i.unit,
      unit_price_paise: i.unitPricePaise,
      gst_rate_bps: i.gstRateBps,
      line_subtotal_paise: i.sub,
      line_tax_paise: i.tax,
      line_total_paise: i.total,
    })),
  );
  if (itemsErr) throw new Error(itemsErr.message);

  if (input.updateStock) {
    for (const i of calcItems) {
      await sbRecordStockMovement(actor, {
        warehouse: input.warehouse.trim() || "Jaipur Main Mill",
        productName: i.itemName.trim(),
        itemType: i.itemType,
        unit: i.unit,
        movementType: "receipt",
        quantityDelta: Math.abs(i.quantity),
        reference: purchaseNumber,
        notes: `Purchase ${purchaseNumber}${input.billNumber ? ` (Bill ${input.billNumber})` : ""}`,
      });
    }
  }

  await sbRecordAuditLog(actor, "create_purchase", "purchase", purchaseId, {
    purchaseNumber,
    totalPaise,
    stockUpdated: input.updateStock,
  });

  return { id: purchaseId, purchaseNumber };
}

export async function deletePurchase(actor: StaffPrincipal, id: string) {
  const sb = getSupabaseAdmin();
  const { data: row, error: fetchErr } = await sb
    .from("purchases")
    .select("id, paid_paise, purchase_number, warehouse, stock_updated")
    .eq("id", id)
    .single();
  if (fetchErr || !row) throw new Error("Purchase not found.");
  if (Number(row.paid_paise ?? 0) > 0) {
    throw new Error("Cannot delete a purchase that already has payments recorded.");
  }

  // Safely reverse stock receipts if this purchase added to stock
  if (row.stock_updated) {
    const { data: items } = await sb
      .from("purchase_items")
      .select("item_name, item_type, quantity, unit")
      .eq("purchase_id", id);
    const wh = String(row.warehouse || "Jaipur Main Mill");
    for (const item of (items ?? []) as Record<string, unknown>[]) {
      const qty = Number(item["quantity"] ?? 0);
      if (!(qty > 0)) continue;
      try {
        await sbRecordStockMovement(actor, {
          warehouse: wh,
          productName: String(item["item_name"]),
          itemType: String(item["item_type"] ?? "product") as "product" | "packaging",
          unit: String(item["unit"] ?? "kg"),
          movementType: "adjustment",
          quantityDelta: -Math.abs(qty),
          reference: String(row.purchase_number),
          notes: `Reversed deleted purchase ${row.purchase_number}`,
        });
      } catch {
        // Do not block deletion if stock was already consumed in production
      }
    }
  }

  const { error } = await sb.from("purchases").delete().eq("id", id);
  if (error) throw new Error(error.message);
  await sbRecordAuditLog(actor, "delete_purchase", "purchase", id, {
    purchaseNumber: row.purchase_number,
  });
}

// ============================================================================
// 3. PRODUCTION / CRUSHING BATCHES
// ============================================================================

export type ProductionBatchRow = {
  id: string;
  batch_number: string;
  batch_date: string;
  warehouse: string;
  raw_material_name: string;
  raw_quantity: number;
  raw_unit: string;
  oil_product_name: string;
  oil_quantity: number;
  oil_unit: string;
  cake_product_name: string;
  cake_quantity: number;
  cake_unit: string;
  stock_updated: boolean;
  notes: string;
  created_at: string;
};

export async function listProductionBatches(): Promise<{
  schemaPending: boolean;
  rows: ProductionBatchRow[];
}> {
  if (!isSupabaseConfigured()) return { schemaPending: true, rows: [] };
  const sb = getSupabaseAdmin();
  const { data, error } = await sb
    .from("production_batches")
    .select("*")
    .order("batch_date", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(200);
  if (error) {
    if (isMissingTableError(error)) return { schemaPending: true, rows: [] };
    throw new Error(error.message);
  }
  return {
    schemaPending: false,
    rows: ((data ?? []) as Record<string, unknown>[]).map((r) => ({
      id: String(r["id"]),
      batch_number: String(r["batch_number"]),
      batch_date: String(r["batch_date"]),
      warehouse: String(r["warehouse"] ?? "Jaipur Main Mill"),
      raw_material_name: String(r["raw_material_name"]),
      raw_quantity: Number(r["raw_quantity"] ?? 0),
      raw_unit: String(r["raw_unit"] ?? "kg"),
      oil_product_name: String(r["oil_product_name"]),
      oil_quantity: Number(r["oil_quantity"] ?? 0),
      oil_unit: String(r["oil_unit"] ?? "litres"),
      cake_product_name: String(r["cake_product_name"] ?? ""),
      cake_quantity: Number(r["cake_quantity"] ?? 0),
      cake_unit: String(r["cake_unit"] ?? "kg"),
      stock_updated: Boolean(r["stock_updated"]),
      notes: String(r["notes"] ?? ""),
      created_at: String(r["created_at"]),
    })),
  };
}

export async function createProductionBatch(
  actor: StaffPrincipal,
  input: {
    batchDate: string;
    warehouse: string;
    rawMaterialName: string;
    rawQuantity: number;
    rawUnit: string;
    oilProductName: string;
    oilQuantity: number;
    oilUnit: string;
    cakeProductName: string;
    cakeQuantity: number;
    cakeUnit: string;
    updateStock: boolean;
    notes: string;
  },
) {
  const sb = getSupabaseAdmin();
  const batchNumber = await nextSeq("production", "PF-PRD");
  const wh = input.warehouse.trim() || "Jaipur Main Mill";

  const { data, error } = await sb
    .from("production_batches")
    .insert({
      batch_number: batchNumber,
      batch_date: input.batchDate || new Date().toISOString().slice(0, 10),
      warehouse: wh,
      raw_material_name: input.rawMaterialName.trim(),
      raw_quantity: input.rawQuantity,
      raw_unit: input.rawUnit,
      oil_product_name: input.oilProductName.trim(),
      oil_quantity: input.oilQuantity,
      oil_unit: input.oilUnit,
      cake_product_name: input.cakeProductName.trim(),
      cake_quantity: input.cakeQuantity,
      cake_unit: input.cakeUnit,
      stock_updated: input.updateStock,
      notes: input.notes.trim(),
      created_by: actorProfileId(actor),
    })
    .select("id")
    .single();
  if (error || !data) throw new Error(error?.message || "Could not record production batch.");

  if (input.updateStock) {
    // Deduct raw seeds used (best-effort if stock exists, otherwise adjustment)
    try {
      await sbRecordStockMovement(actor, {
        warehouse: wh,
        productName: input.rawMaterialName.trim(),
        itemType: "product",
        unit: input.rawUnit,
        movementType: "dispatch",
        quantityDelta: -Math.abs(input.rawQuantity),
        reference: batchNumber,
        notes: `Used in production ${batchNumber}`,
      });
    } catch {
      // Allow recording production output even if raw material stock wasn't pre-entered
    }
    if (input.oilQuantity > 0) {
      await sbRecordStockMovement(actor, {
        warehouse: wh,
        productName: input.oilProductName.trim(),
        itemType: "product",
        unit: input.oilUnit,
        movementType: "receipt",
        quantityDelta: Math.abs(input.oilQuantity),
        reference: batchNumber,
        notes: `Produced in batch ${batchNumber}`,
      });
    }
    if (input.cakeProductName.trim() && input.cakeQuantity > 0) {
      await sbRecordStockMovement(actor, {
        warehouse: wh,
        productName: input.cakeProductName.trim(),
        itemType: "product",
        unit: input.cakeUnit,
        movementType: "receipt",
        quantityDelta: Math.abs(input.cakeQuantity),
        reference: batchNumber,
        notes: `Cake produced in batch ${batchNumber}`,
      });
    }
  }

  await sbRecordAuditLog(actor, "create_production_batch", "production_batch", String(data.id), {
    batchNumber,
    rawMaterialName: input.rawMaterialName,
    oilProductName: input.oilProductName,
  });
  return { id: String(data.id), batchNumber };
}

export async function deleteProductionBatch(actor: StaffPrincipal, id: string) {
  const sb = getSupabaseAdmin();
  const { error } = await sb.from("production_batches").delete().eq("id", id);
  if (error) throw new Error(error.message);
  await sbRecordAuditLog(actor, "delete_production_batch", "production_batch", id);
}

// ============================================================================
// 4. PAYMENT TRANSACTION LEDGER
// ============================================================================

export type PaymentTransactionRow = {
  id: string;
  direction: "received" | "paid";
  order_id: string | null;
  purchase_id: string | null;
  party_name: string;
  amount_paise: number;
  payment_date: string;
  payment_mode: PaymentMode;
  reference_number: string;
  notes: string;
  created_at: string;
};

export async function listPaymentTransactions(): Promise<{
  schemaPending: boolean;
  rows: PaymentTransactionRow[];
}> {
  if (!isSupabaseConfigured()) return { schemaPending: true, rows: [] };
  const sb = getSupabaseAdmin();
  const { data, error } = await sb
    .from("payment_transactions")
    .select("*")
    .order("payment_date", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(250);
  if (error) {
    if (isMissingTableError(error)) return { schemaPending: true, rows: [] };
    throw new Error(error.message);
  }
  return {
    schemaPending: false,
    rows: ((data ?? []) as Record<string, unknown>[]).map((r) => ({
      id: String(r["id"]),
      direction: String(r["direction"]) as "received" | "paid",
      order_id: r["order_id"] ? String(r["order_id"]) : null,
      purchase_id: r["purchase_id"] ? String(r["purchase_id"]) : null,
      party_name: String(r["party_name"]),
      amount_paise: Number(r["amount_paise"] ?? 0),
      payment_date: String(r["payment_date"]),
      payment_mode: String(r["payment_mode"] ?? "Bank Transfer") as PaymentMode,
      reference_number: String(r["reference_number"] ?? ""),
      notes: String(r["notes"] ?? ""),
      created_at: String(r["created_at"]),
    })),
  };
}

function assertPayable(totalPaise: number, paidPaise: number, amountPaise: number) {
  if (totalPaise <= 0) {
    throw new Error("Confirm the pricing before recording a payment against this record.");
  }
  const balancePaise = totalPaise - paidPaise;
  if (amountPaise > balancePaise) {
    throw new Error(
      `Payment exceeds the outstanding balance of ₹${(Math.max(0, balancePaise) / 100).toLocaleString("en-IN")}.`,
    );
  }
}

export async function recordPaymentTransaction(
  actor: StaffPrincipal,
  input: {
    direction: "received" | "paid";
    orderId?: string | undefined;
    purchaseId?: string | undefined;
    partyName: string;
    amountPaise: number;
    paymentDate: string;
    paymentMode: PaymentMode;
    referenceNumber: string;
    notes: string;
  },
) {
  const sb = getSupabaseAdmin();

  if (input.direction === "received" && input.orderId) {
    const { data: order, error: ordErr } = await sb
      .from("orders")
      .select("id, total_paise, paid_paise")
      .eq("id", input.orderId)
      .single();
    if (ordErr || !order) throw new Error("Order not found.");
    assertPayable(Number(order.total_paise), Number(order.paid_paise), input.amountPaise);
    const nextPaid = Number(order.paid_paise) + input.amountPaise;
    const nextStatus: PaymentStatus = nextPaid >= Number(order.total_paise) ? "Paid" : "Partial";
    const { error: updateErr } = await sb
      .from("orders")
      .update({
        paid_paise: nextPaid,
        payment_status: nextStatus,
        updated_at: new Date().toISOString(),
      })
      .eq("id", input.orderId);
    if (updateErr) throw new Error(updateErr.message);
  }

  if (input.direction === "paid" && input.orderId) {
    const { data: order, error: ordErr } = await sb
      .from("orders")
      .select("id, total_paise, paid_paise")
      .eq("id", input.orderId)
      .single();
    if (ordErr || !order) throw new Error("Order not found.");
    const currentPaid = Number(order.paid_paise ?? 0);
    if (input.amountPaise > currentPaid) {
      throw new Error("Refund amount cannot exceed the amount already paid on this order.");
    }
    const nextPaid = Math.max(0, currentPaid - input.amountPaise);
    const nextStatus: PaymentStatus =
      nextPaid <= 0 ? "Unpaid" : nextPaid >= Number(order.total_paise) ? "Paid" : "Partial";
    const { error: updateErr } = await sb
      .from("orders")
      .update({
        paid_paise: nextPaid,
        payment_status: nextStatus,
        updated_at: new Date().toISOString(),
      })
      .eq("id", input.orderId);
    if (updateErr) throw new Error(updateErr.message);
  }

  if (input.direction === "paid" && input.purchaseId) {
    const { data: pur, error: purErr } = await sb
      .from("purchases")
      .select("id, total_paise, paid_paise")
      .eq("id", input.purchaseId)
      .single();
    if (purErr || !pur) throw new Error("Purchase record not found.");
    assertPayable(Number(pur.total_paise), Number(pur.paid_paise), input.amountPaise);
    const nextPaid = Number(pur.paid_paise) + input.amountPaise;
    const nextStatus: PaymentStatus = nextPaid >= Number(pur.total_paise) ? "Paid" : "Partial";
    const { error: updateErr } = await sb
      .from("purchases")
      .update({
        paid_paise: nextPaid,
        payment_status: nextStatus,
        updated_at: new Date().toISOString(),
      })
      .eq("id", input.purchaseId);
    if (updateErr) throw new Error(updateErr.message);
  }

  // Insert into payment_transactions (gracefully skip only if table not migrated yet)
  const { data: tx, error: txErr } = await sb
    .from("payment_transactions")
    .insert({
      direction: input.direction,
      order_id: input.orderId || null,
      purchase_id: input.purchaseId || null,
      party_name: input.partyName.trim(),
      amount_paise: input.amountPaise,
      payment_date: input.paymentDate || new Date().toISOString().slice(0, 10),
      payment_mode: input.paymentMode,
      reference_number: input.referenceNumber.trim(),
      notes: input.notes.trim(),
      created_by: actorProfileId(actor),
    })
    .select("id")
    .single();
  if (txErr && !isMissingTableError(txErr)) {
    throw new Error(txErr.message);
  }

  await sbRecordAuditLog(actor, "record_payment_transaction", "payment", String(tx?.id ?? ""), {
    direction: input.direction,
    partyName: input.partyName,
    amountPaise: input.amountPaise,
    paymentMode: input.paymentMode,
  });

  if (input.direction === "received" && input.orderId) {
    try {
      const { data: ordRow } = await sb
        .from("orders")
        .select("id, order_number, customer_id, customers(business_name, phone, email)")
        .eq("id", input.orderId)
        .maybeSingle();
      if (ordRow) {
        const cust = ordRow.customers as {
          business_name?: string;
          phone?: string;
          email?: string;
        } | null;
        await dispatchCustomerLifecycleNotification({
          orderId: input.orderId,
          customerId: String(ordRow.customer_id),
          orderNumber: String(ordRow.order_number),
          businessName: cust?.business_name ?? input.partyName,
          phone: cust?.phone ?? "",
          email: cust?.email ?? "",
          eventType: "payment_received",
          totalPaise: input.amountPaise,
          note: `${input.paymentMode}${input.referenceNumber.trim() ? ` · Ref: ${input.referenceNumber.trim()}` : ""}`,
        });
      }
    } catch {
      // Non-blocking notification failure must never disrupt payment recording
    }
  }

  return { id: String(tx?.id ?? "") };
}

// ============================================================================
// 5. BUSINESS EXPENSES
// ============================================================================

export type ExpenseRow = {
  id: string;
  expense_date: string;
  category: ExpenseCategory;
  description: string;
  amount_paise: number;
  payment_mode: PaymentMode;
  reference_number: string;
  notes: string;
  created_at: string;
};

export async function listExpenses(): Promise<{ schemaPending: boolean; rows: ExpenseRow[] }> {
  if (!isSupabaseConfigured()) return { schemaPending: true, rows: [] };
  const sb = getSupabaseAdmin();
  const { data, error } = await sb
    .from("expenses")
    .select("*")
    .order("expense_date", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(250);
  if (error) {
    if (isMissingTableError(error)) return { schemaPending: true, rows: [] };
    throw new Error(error.message);
  }
  return {
    schemaPending: false,
    rows: ((data ?? []) as Record<string, unknown>[]).map((r) => ({
      id: String(r["id"]),
      expense_date: String(r["expense_date"]),
      category: String(r["category"] ?? "Other") as ExpenseCategory,
      description: String(r["description"]),
      amount_paise: Number(r["amount_paise"] ?? 0),
      payment_mode: String(r["payment_mode"] ?? "Bank Transfer") as PaymentMode,
      reference_number: String(r["reference_number"] ?? ""),
      notes: String(r["notes"] ?? ""),
      created_at: String(r["created_at"]),
    })),
  };
}

export async function createExpense(
  actor: StaffPrincipal,
  input: {
    expenseDate: string;
    category: ExpenseCategory;
    description: string;
    amountPaise: number;
    paymentMode: PaymentMode;
    referenceNumber: string;
    notes: string;
  },
) {
  const sb = getSupabaseAdmin();
  const { data, error } = await sb
    .from("expenses")
    .insert({
      expense_date: input.expenseDate || new Date().toISOString().slice(0, 10),
      category: input.category,
      description: input.description.trim(),
      amount_paise: input.amountPaise,
      payment_mode: input.paymentMode,
      reference_number: input.referenceNumber.trim(),
      notes: input.notes.trim(),
      created_by: actorProfileId(actor),
    })
    .select("id")
    .single();
  if (error || !data) throw new Error(error?.message || "Could not record expense.");
  await sbRecordAuditLog(actor, "create_expense", "expense", String(data.id), {
    category: input.category,
    amountPaise: input.amountPaise,
  });
  return { id: String(data.id) };
}

export async function deleteExpense(actor: StaffPrincipal, id: string) {
  const sb = getSupabaseAdmin();
  const { error } = await sb.from("expenses").delete().eq("id", id);
  if (error) throw new Error(error.message);
  await sbRecordAuditLog(actor, "delete_expense", "expense", id);
}

// ============================================================================
// 6. GST TAX INVOICES
// ============================================================================

export type InvoiceRow = {
  id: string;
  invoice_number: string;
  order_id: string;
  order_number: string;
  customer_id: string;
  customer_name: string;
  invoice_date: string;
  payment_due_date: string | null;
  subtotal_paise: number;
  discount_paise: number;
  tax_paise: number;
  freight_paise: number;
  total_paise: number;
  payment_status: PaymentStatus;
  paid_paise: number;
  notes: string;
  created_at: string;
};

export async function listInvoices(): Promise<{ schemaPending: boolean; rows: InvoiceRow[] }> {
  if (!isSupabaseConfigured()) return { schemaPending: true, rows: [] };
  const sb = getSupabaseAdmin();
  const [invRes, ordRes, custRes] = await Promise.all([
    sb
      .from("invoices")
      .select("*")
      .order("invoice_date", { ascending: false })
      .order("created_at", { ascending: false })
      .limit(200),
    sb.from("orders").select("id, order_number, payment_status, paid_paise"),
    sb.from("customers").select("id, business_name"),
  ]);
  if (invRes.error) {
    if (isMissingTableError(invRes.error)) return { schemaPending: true, rows: [] };
    throw new Error(invRes.error.message);
  }
  const orderMap = new Map(
    ((ordRes.data ?? []) as Record<string, unknown>[]).map((o) => [String(o["id"]), o]),
  );
  const custMap = new Map(
    ((custRes.data ?? []) as Record<string, unknown>[]).map((c) => [
      String(c["id"]),
      String(c["business_name"]),
    ]),
  );

  return {
    schemaPending: false,
    rows: ((invRes.data ?? []) as Record<string, unknown>[]).map((r) => {
      const ord = orderMap.get(String(r["order_id"]));
      return {
        id: String(r["id"]),
        invoice_number: String(r["invoice_number"]),
        order_id: String(r["order_id"]),
        order_number: String(ord?.["order_number"] ?? ""),
        customer_id: String(r["customer_id"]),
        customer_name: custMap.get(String(r["customer_id"])) ?? "Customer",
        invoice_date: String(r["invoice_date"]),
        payment_due_date: r["payment_due_date"] ? String(r["payment_due_date"]) : null,
        subtotal_paise: Number(r["subtotal_paise"] ?? 0),
        discount_paise: Number(r["discount_paise"] ?? 0),
        tax_paise: Number(r["tax_paise"] ?? 0),
        freight_paise: Number(r["freight_paise"] ?? 0),
        total_paise: Number(r["total_paise"] ?? 0),
        payment_status: String(ord?.["payment_status"] ?? "Unpaid") as PaymentStatus,
        paid_paise: Number(ord?.["paid_paise"] ?? 0),
        notes: String(r["notes"] ?? ""),
        created_at: String(r["created_at"]),
      };
    }),
  };
}

export async function createInvoiceFromOrder(
  actor: StaffPrincipal,
  input: {
    orderId: string;
    invoiceDate: string;
    paymentDueDate?: string | undefined;
    notes: string;
  },
) {
  const sb = getSupabaseAdmin();
  const { data: existing } = await sb
    .from("invoices")
    .select("id, invoice_number")
    .eq("order_id", input.orderId)
    .maybeSingle();
  if (existing) {
    return {
      id: String(existing.id),
      invoiceNumber: String(existing.invoice_number),
      existing: true,
    };
  }

  const { data: order, error: ordErr } = await sb
    .from("orders")
    .select("*")
    .eq("id", input.orderId)
    .single();
  if (ordErr || !order) throw new Error("Order not found.");

  const invoiceNumber = await nextSeq("invoice", "PF-INV");
  const { data: created, error } = await sb
    .from("invoices")
    .insert({
      invoice_number: invoiceNumber,
      order_id: input.orderId,
      customer_id: String(order.customer_id),
      invoice_date: input.invoiceDate || new Date().toISOString().slice(0, 10),
      payment_due_date: input.paymentDueDate || null,
      subtotal_paise: Number(order.subtotal_paise),
      discount_paise: Number(order.discount_paise),
      tax_paise: Number(order.tax_paise),
      freight_paise: Number(order.freight_paise),
      total_paise: Number(order.total_paise),
      notes: input.notes.trim(),
      created_by: actorProfileId(actor),
    })
    .select("id")
    .single();
  if (error || !created) throw new Error(error?.message || "Could not create invoice.");

  await sbRecordAuditLog(actor, "create_invoice", "invoice", String(created.id), {
    invoiceNumber,
    orderId: input.orderId,
  });
  return { id: String(created.id), invoiceNumber, existing: false };
}

export async function generateInvoicePdf(actor: StaffPrincipal, invoiceId: string) {
  const sb = getSupabaseAdmin();
  const { data: inv, error: invErr } = await sb
    .from("invoices")
    .select("*")
    .eq("id", invoiceId)
    .single();
  if (invErr || !inv) throw new Error("Invoice not found.");

  const [ordRes, itemsRes, custRes, addrRes, bizRes] = await Promise.all([
    sb.from("orders").select("*").eq("id", String(inv.order_id)).single(),
    sb.from("order_items").select("*").eq("order_id", String(inv.order_id)),
    sb.from("customers").select("*").eq("id", String(inv.customer_id)).single(),
    sb.from("customer_addresses").select("*").eq("customer_id", String(inv.customer_id)),
    sb
      .from("business_settings")
      .select("value_json")
      .eq("setting_key", "business_profile")
      .maybeSingle(),
  ]);

  const biz: BusinessProfile = {
    ...DEFAULT_BUSINESS_PROFILE,
    ...((bizRes.data?.value_json as Partial<BusinessProfile> | undefined) ?? {}),
  };
  const cust = (custRes.data ?? {}) as Record<string, unknown>;
  const addrs = (addrRes.data ?? []) as Record<string, unknown>[];
  const billing = addrs.find((a) => a["address_type"] === "billing") ?? addrs[0];
  const billingText = billing
    ? [
        billing["line1"],
        billing["line2"],
        billing["city"],
        billing["state"],
        billing["postal_code"],
      ]
        .filter(Boolean)
        .join(", ")
    : String(ordRes.data?.delivery_address ?? "");

  const bytes = generateQuotationPdfBytes({
    documentKind: "invoice",
    quotationNumber: String(inv.invoice_number),
    issueDate: formatDateIN(String(inv.invoice_date)),
    validityDate: inv.payment_due_date ? formatDateIN(String(inv.payment_due_date)) : "On Receipt",
    status: String(ordRes.data?.payment_status ?? "Unpaid"),
    business: biz,
    customer: {
      businessName: String(cust["business_name"] ?? "Customer"),
      contactPerson: String(cust["contact_person"] ?? ""),
      email: String(cust["email"] ?? ""),
      phone: String(cust["phone"] ?? ""),
      gstin: String(cust["gstin"] ?? ""),
      billingAddress: billingText,
    },
    items: ((itemsRes.data ?? []) as Record<string, unknown>[]).map((i) => ({
      productName: String(i["product_name"]),
      packaging: String(i["packaging"] ?? ""),
      quantity: Number(i["quantity"] ?? 0),
      unit: String(i["unit"] ?? ""),
      unitPricePaise: Number(i["unit_price_paise"] ?? 0),
      gstRateBps: Number(i["gst_rate_bps"] ?? 0),
      lineSubtotalPaise: Number(i["line_subtotal_paise"] ?? 0),
      lineTaxPaise: Number(i["line_tax_paise"] ?? 0),
      lineTotalPaise: Number(i["line_total_paise"] ?? 0),
    })),
    subtotalPaise: Number(inv.subtotal_paise),
    discountPaise: Number(inv.discount_paise),
    taxPaise: Number(inv.tax_paise),
    freightPaise: Number(inv.freight_paise),
    totalPaise: Number(inv.total_paise),
    paymentTerms: inv.payment_due_date
      ? `Due by ${formatDateIN(String(inv.payment_due_date))}`
      : "As agreed",
    notes: String(inv.notes ?? ""),
  });

  await sbRecordAuditLog(actor, "download_invoice_pdf", "invoice", invoiceId, {
    invoiceNumber: inv.invoice_number,
  });

  return {
    fileName: `${String(inv.invoice_number)}.pdf`,
    base64: Buffer.from(bytes).toString("base64"),
  };
}

export async function generateProformaInvoicePdf(actor: StaffPrincipal, orderId: string) {
  const sb = getSupabaseAdmin();
  const { data: order, error: ordErr } = await sb
    .from("orders")
    .select("*")
    .eq("id", orderId)
    .single();
  if (ordErr || !order) throw new Error("Order not found.");

  const [itemsRes, custRes, addrRes, bizRes] = await Promise.all([
    sb.from("order_items").select("*").eq("order_id", orderId),
    sb.from("customers").select("*").eq("id", String(order.customer_id)).single(),
    sb.from("customer_addresses").select("*").eq("customer_id", String(order.customer_id)),
    sb
      .from("business_settings")
      .select("value_json")
      .eq("setting_key", "business_profile")
      .maybeSingle(),
  ]);

  const biz: BusinessProfile = {
    ...DEFAULT_BUSINESS_PROFILE,
    ...((bizRes.data?.value_json as Partial<BusinessProfile> | undefined) ?? {}),
  };
  const cust = (custRes.data ?? {}) as Record<string, unknown>;
  const addrs = (addrRes.data ?? []) as Record<string, unknown>[];
  const billing = addrs.find((a) => a["address_type"] === "billing") ?? addrs[0];
  const billingText =
    String(order.billing_address ?? "").trim() ||
    (billing
      ? [
          billing["line1"],
          billing["line2"],
          billing["city"],
          billing["state"],
          billing["postal_code"],
        ]
          .filter(Boolean)
          .join(", ")
      : String(order.delivery_address ?? ""));

  const proformaNumber = `PF-PI-${String(order.order_number ?? orderId.slice(0, 8)).replace(/^PF-ORD-/i, "")}`;
  const validUntil = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10);

  const bytes = generateQuotationPdfBytes({
    documentKind: "proforma",
    quotationNumber: proformaNumber,
    issueDate: formatDateIN(new Date().toISOString()),
    validityDate: formatDateIN(validUntil),
    status: String(order.status ?? "Confirmed"),
    business: biz,
    customer: {
      businessName: String(cust["business_name"] ?? "Customer"),
      contactPerson: String(cust["contact_person"] ?? ""),
      email: String(cust["email"] ?? ""),
      phone: String(cust["phone"] ?? ""),
      gstin: String(cust["gstin"] ?? ""),
      billingAddress: billingText,
    },
    items: ((itemsRes.data ?? []) as Record<string, unknown>[]).map((i) => ({
      productName: String(i["product_name"]),
      packaging: String(i["packaging"] ?? ""),
      quantity: Number(i["quantity"] ?? 0),
      unit: String(i["unit"] ?? ""),
      unitPricePaise: Number(i["unit_price_paise"] ?? 0),
      gstRateBps: Number(i["gst_rate_bps"] ?? 0),
      lineSubtotalPaise: Number(i["line_subtotal_paise"] ?? 0),
      lineTaxPaise: Number(i["line_tax_paise"] ?? 0),
      lineTotalPaise: Number(i["line_total_paise"] ?? 0),
    })),
    subtotalPaise: Number(order.subtotal_paise ?? 0),
    discountPaise: Number(order.discount_paise ?? 0),
    taxPaise: Number(order.tax_paise ?? 0),
    freightPaise: Number(order.freight_paise ?? 0),
    totalPaise: Number(order.total_paise ?? 0),
    paymentTerms: biz.defaultPaymentTerms || "As per agreed commercial terms.",
    notes: String(order.notes ?? ""),
  });

  await sbRecordAuditLog(actor, "download_proforma_pdf", "order", orderId, {
    proformaNumber,
    orderNumber: order.order_number,
  });

  return {
    fileName: `${proformaNumber}.pdf`,
    base64: Buffer.from(bytes).toString("base64"),
  };
}

export async function generateOrderConfirmationPdf(actor: StaffPrincipal, orderId: string) {
  const sb = getSupabaseAdmin();
  const { data: order, error } = await sb.from("orders").select("*").eq("id", orderId).single();
  if (error || !order) throw new Error("Order not found.");

  const [itemsRes, custRes, addrRes, bizRes] = await Promise.all([
    sb.from("order_items").select("*").eq("order_id", orderId),
    sb.from("customers").select("*").eq("id", order.customer_id).single(),
    sb.from("customer_addresses").select("*").eq("customer_id", order.customer_id),
    sb
      .from("business_settings")
      .select("value_json")
      .eq("setting_key", "business_profile")
      .maybeSingle(),
  ]);

  const biz: BusinessProfile = {
    ...DEFAULT_BUSINESS_PROFILE,
    ...((bizRes.data?.value_json as Partial<BusinessProfile> | undefined) ?? {}),
  };
  const cust = (custRes.data ?? {}) as Record<string, unknown>;
  const addrs = (addrRes.data ?? []) as Record<string, unknown>[];
  const billing = addrs.find((a) => a["address_type"] === "billing") ?? addrs[0];
  const billingText =
    String(order.billing_address ?? "").trim() ||
    (billing
      ? [
          billing["line1"],
          billing["line2"],
          billing["city"],
          billing["state"],
          billing["postal_code"],
        ]
          .filter(Boolean)
          .join(", ")
      : String(order.delivery_address ?? ""));

  const orderNum = String(order.order_number ?? orderId.slice(0, 8));
  const deliveryLine = order.delivery_address
    ? `Delivery Address: ${String(order.delivery_address)}`
    : "";
  const combinedNotes = [deliveryLine, String(order.notes ?? "").trim()]
    .filter(Boolean)
    .join(" | ");

  const bytes = generateQuotationPdfBytes({
    documentKind: "confirmation",
    quotationNumber: orderNum,
    issueDate: formatDateIN(
      String(order.customer_confirmed_at ?? order.updated_at ?? order.created_at),
    ),
    validityDate: order.expected_delivery_date
      ? formatDateIN(String(order.expected_delivery_date))
      : "Within 7 days (subject to stock & logistics)",
    status: String(order.status ?? "Confirmed"),
    business: biz,
    customer: {
      businessName: String(cust["business_name"] ?? "Customer"),
      contactPerson: String(cust["contact_person"] ?? ""),
      email: String(cust["email"] ?? ""),
      phone: String(cust["phone"] ?? ""),
      gstin: String(cust["gstin"] ?? ""),
      billingAddress: billingText,
    },
    items: ((itemsRes.data ?? []) as Record<string, unknown>[]).map((i) => ({
      productName: String(i["product_name"]),
      packaging: String(i["packaging"] ?? ""),
      quantity: Number(i["quantity"] ?? 0),
      unit: String(i["unit"] ?? ""),
      unitPricePaise: Number(i["unit_price_paise"] ?? 0),
      gstRateBps: Number(i["gst_rate_bps"] ?? 0),
      lineSubtotalPaise: Number(i["line_subtotal_paise"] ?? 0),
      lineTaxPaise: Number(i["line_tax_paise"] ?? 0),
      lineTotalPaise: Number(i["line_total_paise"] ?? 0),
    })),
    subtotalPaise: Number(order.subtotal_paise ?? 0),
    discountPaise: Number(order.discount_paise ?? 0),
    taxPaise: Number(order.tax_paise ?? 0),
    freightPaise: Number(order.freight_paise ?? 0),
    totalPaise: Number(order.total_paise ?? 0),
    paymentTerms: biz.defaultPaymentTerms || "As per confirmed commercial quotation.",
    notes: combinedNotes,
  });

  await sbRecordAuditLog(actor, "download_order_confirmation_pdf", "order", orderId, {
    orderNumber: orderNum,
  });

  return {
    fileName: `${orderNum}-Confirmation.pdf`,
    base64: Buffer.from(bytes).toString("base64"),
  };
}

export async function generatePaymentReceiptPdf(actor: StaffPrincipal, transactionId: string) {
  const sb = getSupabaseAdmin();
  const { data: tx, error } = await sb
    .from("payment_transactions")
    .select("*")
    .eq("id", transactionId)
    .single();
  if (error || !tx) throw new Error("Payment record not found.");

  const [ordRes, purRes, bizRes] = await Promise.all([
    tx.order_id
      ? sb.from("orders").select("order_number").eq("id", String(tx.order_id)).maybeSingle()
      : Promise.resolve({ data: null }),
    tx.purchase_id
      ? sb
          .from("raw_material_purchases")
          .select("purchase_number")
          .eq("id", String(tx.purchase_id))
          .maybeSingle()
      : Promise.resolve({ data: null }),
    sb
      .from("business_settings")
      .select("value_json")
      .eq("setting_key", "business_profile")
      .maybeSingle(),
  ]);

  const biz: BusinessProfile = {
    ...DEFAULT_BUSINESS_PROFILE,
    ...((bizRes.data?.value_json as Partial<BusinessProfile> | undefined) ?? {}),
  };
  const receiptNumber = `PF-RCPT-${String(tx.id).slice(0, 8).toUpperCase()}`;

  const bytes = generatePaymentReceiptPdfBytes({
    receiptNumber,
    paymentDate: formatDateIN(String(tx.payment_date ?? tx.created_at)),
    direction: tx.direction === "paid" ? "paid" : "received",
    partyName: String(tx.party_name ?? "Customer"),
    amountPaise: Number(tx.amount_paise ?? 0),
    paymentMode: String(tx.payment_mode ?? "Bank Transfer"),
    referenceNumber: String(tx.reference_number ?? ""),
    orderNumber: ordRes.data?.order_number ? String(ordRes.data.order_number) : undefined,
    purchaseNumber: purRes.data?.purchase_number ? String(purRes.data.purchase_number) : undefined,
    notes: String(tx.notes ?? ""),
    business: biz,
  });

  await sbRecordAuditLog(
    actor,
    "download_payment_receipt_pdf",
    "payment_transaction",
    transactionId,
    {
      receiptNumber,
    },
  );

  return {
    fileName: `${receiptNumber}.pdf`,
    base64: Buffer.from(bytes).toString("base64"),
  };
}

function extractEwayBillFromNotes(rawNotes: string): {
  ewayBillNumber: string;
  cleanNotes: string;
} {
  const match = rawNotes.match(/E-Way Bill:\s*([A-Za-z0-9\-/]+)/i);
  if (!match) return { ewayBillNumber: "", cleanNotes: rawNotes.trim() };
  const cleanNotes = rawNotes
    .replace(match[0], "")
    .replace(/^\s*[·|,-]\s*|\s*[·|,-]\s*$/g, "")
    .trim();
  return { ewayBillNumber: match[1] ?? "", cleanNotes };
}

export async function generateDeliveryChallanPdf(actor: StaffPrincipal, dispatchId: string) {
  const sb = getSupabaseAdmin();
  const { data: d, error } = await sb.from("dispatches").select("*").eq("id", dispatchId).single();
  if (error || !d) throw new Error("Dispatch record not found.");

  const [ordRes, itemsRes, bizRes] = await Promise.all([
    sb.from("orders").select("*").eq("id", String(d.order_id)).single(),
    sb.from("order_items").select("*").eq("order_id", String(d.order_id)),
    sb
      .from("business_settings")
      .select("value_json")
      .eq("setting_key", "business_profile")
      .maybeSingle(),
  ]);
  const order = ordRes.data as Record<string, unknown> | null;
  const custRes = order?.["customer_id"]
    ? await sb.from("customers").select("*").eq("id", String(order["customer_id"])).maybeSingle()
    : { data: null };
  const cust = (custRes.data ?? {}) as Record<string, unknown>;

  const biz: BusinessProfile = {
    ...DEFAULT_BUSINESS_PROFILE,
    ...((bizRes.data?.value_json as Partial<BusinessProfile> | undefined) ?? {}),
  };
  const { ewayBillNumber, cleanNotes } = extractEwayBillFromNotes(String(d.delivery_notes ?? ""));

  const bytes = generateDeliveryChallanPdfBytes({
    dispatchNumber: String(d.dispatch_number ?? `PF-DSP-${String(d.id).slice(0, 6).toUpperCase()}`),
    orderNumber: String(order?.["order_number"] ?? ""),
    dispatchDate: formatDateIN(String(d.dispatch_date ?? d.created_at)),
    expectedArrival: d.expected_arrival ? formatDateIN(String(d.expected_arrival)) : "",
    status: String(d.status ?? "Scheduled"),
    warehouse: String(d.warehouse ?? "Jaipur Main Mill"),
    transporterName: String(d.transporter_name ?? ""),
    vehicleNumber: String(d.vehicle_number ?? ""),
    lrNumber: String(d.lr_number ?? ""),
    ewayBillNumber,
    deliveryNotes: cleanNotes,
    business: biz,
    customer: {
      businessName: String(cust["business_name"] ?? "Customer"),
      contactPerson: String(cust["contact_person"] ?? ""),
      phone: String(cust["phone"] ?? ""),
      gstin: String(cust["gstin"] ?? ""),
      deliveryAddress: String(order?.["delivery_address"] ?? ""),
    },
    items: ((itemsRes.data ?? []) as Record<string, unknown>[]).map((i) => ({
      productName: String(i["product_name"] ?? ""),
      packaging: String(i["packaging"] ?? ""),
      quantity: Number(i["quantity"] ?? 0),
      unit: String(i["unit"] ?? ""),
    })),
  });

  await sbRecordAuditLog(actor, "download_delivery_challan_pdf", "dispatch", dispatchId, {
    dispatchNumber: d.dispatch_number,
  });

  return {
    fileName: `${String(d.dispatch_number || "Delivery-Challan")}.pdf`,
    base64: Buffer.from(bytes).toString("base64"),
  };
}
