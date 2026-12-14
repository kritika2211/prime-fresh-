import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { QUANTITY_UNITS } from "@backend/models/types";

async function wrap<T>(
  fn: () => Promise<T>,
): Promise<{ ok: true; data: T } | { ok: false; message: string }> {
  try {
    const data = await fn();
    return { ok: true, data };
  } catch (err) {
    return {
      ok: false,
      message: err instanceof Error ? err.message : "Operation failed. Please try again.",
    };
  }
}

const SUPPLIER_TYPES = ["Raw Seeds", "Packaging", "Transport", "Other"] as const;
const PAYMENT_MODES = ["UPI", "NEFT/RTGS", "Bank Transfer", "Cash", "Cheque"] as const;
const EXPENSE_CATEGORIES = [
  "Electricity",
  "Labour",
  "Transport",
  "Maintenance",
  "Packaging",
  "Rent",
  "Other",
] as const;

// ============================================================================
// SUPPLIERS, PURCHASES & PRODUCTION ROUTES
// ============================================================================

export const fetchSuppliersFn = createServerFn({ method: "POST" }).handler(async () =>
  wrap(async () => {
    const { factoryController } = await import("@backend/controllers/factory.controller");
    return factoryController.listSuppliers();
  }),
);

export const saveSupplierFn = createServerFn({ method: "POST" })
  .validator(
    z.object({
      id: z.string().uuid().optional(),
      name: z.string().trim().min(2).max(160),
      contactPerson: z.string().trim().max(120).default(""),
      phone: z.string().trim().max(30).default(""),
      email: z.string().trim().max(254).default(""),
      gstin: z.string().trim().max(20).default(""),
      address: z.string().trim().max(400).default(""),
      supplyType: z.enum(SUPPLIER_TYPES).default("Raw Seeds"),
      notes: z.string().trim().max(1000).default(""),
    }),
  )
  .handler(async ({ data }) =>
    wrap(async () => {
      const { factoryController } = await import("@backend/controllers/factory.controller");
      return factoryController.saveSupplier(data);
    }),
  );

export const deleteSupplierFn = createServerFn({ method: "POST" })
  .validator(z.object({ id: z.string().uuid() }))
  .handler(async ({ data }) =>
    wrap(async () => {
      const { factoryController } = await import("@backend/controllers/factory.controller");
      return factoryController.deleteSupplier(data.id);
    }),
  );

export const fetchPurchasesFn = createServerFn({ method: "POST" }).handler(async () =>
  wrap(async () => {
    const { factoryController } = await import("@backend/controllers/factory.controller");
    return factoryController.listPurchases();
  }),
);

export const createPurchaseFn = createServerFn({ method: "POST" })
  .validator(
    z.object({
      supplierId: z.string().uuid(),
      billNumber: z.string().trim().max(80).default(""),
      purchaseDate: z.string().trim().max(20).default(""),
      warehouse: z.string().trim().min(1).max(120).default("Jaipur Main Mill"),
      updateStock: z.boolean().default(true),
      notes: z.string().trim().max(1000).default(""),
      items: z
        .array(
          z.object({
            itemName: z.string().trim().min(1).max(160),
            itemType: z.enum(["product", "packaging"]).default("product"),
            quantity: z.number().finite().positive().max(10_000_000),
            unit: z.enum(QUANTITY_UNITS),
            unitPricePaise: z.number().int().min(0).max(1_000_000_000),
            gstRateBps: z.number().int().min(0).max(10000).default(500),
          }),
        )
        .min(1),
    }),
  )
  .handler(async ({ data }) =>
    wrap(async () => {
      const { factoryController } = await import("@backend/controllers/factory.controller");
      return factoryController.createPurchase(data);
    }),
  );

export const deletePurchaseFn = createServerFn({ method: "POST" })
  .validator(z.object({ id: z.string().uuid() }))
  .handler(async ({ data }) =>
    wrap(async () => {
      const { factoryController } = await import("@backend/controllers/factory.controller");
      return factoryController.deletePurchase(data.id);
    }),
  );

export const fetchProductionBatchesFn = createServerFn({ method: "POST" }).handler(async () =>
  wrap(async () => {
    const { factoryController } = await import("@backend/controllers/factory.controller");
    return factoryController.listProductionBatches();
  }),
);

export const createProductionBatchFn = createServerFn({ method: "POST" })
  .validator(
    z.object({
      batchDate: z.string().trim().max(20).default(""),
      warehouse: z.string().trim().min(1).max(120).default("Jaipur Main Mill"),
      rawMaterialName: z.string().trim().min(1).max(160),
      rawQuantity: z.number().finite().positive().max(10_000_000),
      rawUnit: z.enum(QUANTITY_UNITS),
      oilProductName: z.string().trim().min(1).max(160),
      oilQuantity: z.number().finite().min(0).max(10_000_000),
      oilUnit: z.enum(QUANTITY_UNITS),
      cakeProductName: z.string().trim().max(160).default(""),
      cakeQuantity: z.number().finite().min(0).max(10_000_000).default(0),
      cakeUnit: z.enum(QUANTITY_UNITS).default("kg"),
      updateStock: z.boolean().default(true),
      notes: z.string().trim().max(1000).default(""),
    }),
  )
  .handler(async ({ data }) =>
    wrap(async () => {
      const { factoryController } = await import("@backend/controllers/factory.controller");
      return factoryController.createProductionBatch(data);
    }),
  );

export const deleteProductionBatchFn = createServerFn({ method: "POST" })
  .validator(z.object({ id: z.string().uuid() }))
  .handler(async ({ data }) =>
    wrap(async () => {
      const { factoryController } = await import("@backend/controllers/factory.controller");
      return factoryController.deleteProductionBatch(data.id);
    }),
  );

// ============================================================================
// MONEY, PAYMENTS, EXPENSES & GST INVOICES ROUTES
// ============================================================================

export const fetchPaymentTransactionsFn = createServerFn({ method: "POST" }).handler(async () =>
  wrap(async () => {
    const { moneyController } = await import("@backend/controllers/money.controller");
    return moneyController.listPaymentTransactions();
  }),
);

export const recordPaymentTransactionFn = createServerFn({ method: "POST" })
  .validator(
    z.object({
      direction: z.enum(["received", "paid"]),
      orderId: z.string().uuid().optional(),
      purchaseId: z.string().uuid().optional(),
      partyName: z.string().trim().min(1).max(160),
      amountPaise: z.number().int().positive().max(10_000_000_000),
      paymentDate: z.string().trim().max(20).default(""),
      paymentMode: z.enum(PAYMENT_MODES).default("Bank Transfer"),
      referenceNumber: z.string().trim().max(120).default(""),
      notes: z.string().trim().max(500).default(""),
    }),
  )
  .handler(async ({ data }) =>
    wrap(async () => {
      const { moneyController } = await import("@backend/controllers/money.controller");
      return moneyController.recordPaymentTransaction(data);
    }),
  );

export const fetchExpensesFn = createServerFn({ method: "POST" }).handler(async () =>
  wrap(async () => {
    const { moneyController } = await import("@backend/controllers/money.controller");
    return moneyController.listExpenses();
  }),
);

export const createExpenseFn = createServerFn({ method: "POST" })
  .validator(
    z.object({
      expenseDate: z.string().trim().max(20).default(""),
      category: z.enum(EXPENSE_CATEGORIES).default("Other"),
      description: z.string().trim().min(2).max(240),
      amountPaise: z.number().int().positive().max(10_000_000_000),
      paymentMode: z.enum(PAYMENT_MODES).default("Bank Transfer"),
      referenceNumber: z.string().trim().max(120).default(""),
      notes: z.string().trim().max(500).default(""),
    }),
  )
  .handler(async ({ data }) =>
    wrap(async () => {
      const { moneyController } = await import("@backend/controllers/money.controller");
      return moneyController.createExpense(data);
    }),
  );

export const deleteExpenseFn = createServerFn({ method: "POST" })
  .validator(z.object({ id: z.string().uuid() }))
  .handler(async ({ data }) =>
    wrap(async () => {
      const { moneyController } = await import("@backend/controllers/money.controller");
      return moneyController.deleteExpense(data.id);
    }),
  );

export const fetchInvoicesFn = createServerFn({ method: "POST" }).handler(async () =>
  wrap(async () => {
    const { moneyController } = await import("@backend/controllers/money.controller");
    return moneyController.listInvoices();
  }),
);

export const createInvoiceFromOrderFn = createServerFn({ method: "POST" })
  .validator(
    z.object({
      orderId: z.string().uuid(),
      invoiceDate: z.string().trim().max(20).default(""),
      paymentDueDate: z.string().trim().max(20).optional(),
      notes: z.string().trim().max(1000).default(""),
    }),
  )
  .handler(async ({ data }) =>
    wrap(async () => {
      const { moneyController } = await import("@backend/controllers/money.controller");
      return moneyController.createInvoiceFromOrder(data);
    }),
  );

export const downloadInvoicePdfFn = createServerFn({ method: "POST" })
  .validator(z.object({ id: z.string().uuid() }))
  .handler(async ({ data }) =>
    wrap(async () => {
      const { moneyController } = await import("@backend/controllers/money.controller");
      return moneyController.downloadInvoicePdf(data.id);
    }),
  );

export const downloadProformaInvoicePdfFn = createServerFn({ method: "POST" })
  .validator(z.object({ orderId: z.string().uuid() }))
  .handler(async ({ data }) =>
    wrap(async () => {
      const { moneyController } = await import("@backend/controllers/money.controller");
      return moneyController.downloadProformaInvoicePdf(data.orderId);
    }),
  );

export const downloadOrderConfirmationPdfFn = createServerFn({ method: "POST" })
  .validator(z.object({ orderId: z.string().uuid() }))
  .handler(async ({ data }) =>
    wrap(async () => {
      const { moneyController } = await import("@backend/controllers/money.controller");
      return moneyController.downloadOrderConfirmationPdf(data.orderId);
    }),
  );

export const downloadPaymentReceiptPdfFn = createServerFn({ method: "POST" })
  .validator(z.object({ id: z.string().uuid() }))
  .handler(async ({ data }) =>
    wrap(async () => {
      const { moneyController } = await import("@backend/controllers/money.controller");
      return moneyController.downloadPaymentReceiptPdf(data.id);
    }),
  );

export const downloadDeliveryChallanPdfFn = createServerFn({ method: "POST" })
  .validator(z.object({ id: z.string().uuid() }))
  .handler(async ({ data }) =>
    wrap(async () => {
      const { factoryController } = await import("@backend/controllers/factory.controller");
      return factoryController.downloadDeliveryChallanPdf(data.id);
    }),
  );
