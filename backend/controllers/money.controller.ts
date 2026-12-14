import { requireStaff } from "@backend/middlewares/auth.middleware";
import * as factorySvc from "@backend/services/factory-accounting.server";

export const moneyController = {
  listPaymentTransactions: async () => {
    await requireStaff("orders.view");
    return factorySvc.listPaymentTransactions();
  },
  recordPaymentTransaction: async (
    input: Parameters<typeof factorySvc.recordPaymentTransaction>[1],
  ) => {
    const actor = await requireStaff("orders.manage");
    return factorySvc.recordPaymentTransaction(actor, input);
  },
  listExpenses: async () => {
    await requireStaff("reports.view");
    return factorySvc.listExpenses();
  },
  createExpense: async (input: Parameters<typeof factorySvc.createExpense>[1]) => {
    const actor = await requireStaff("orders.manage");
    return factorySvc.createExpense(actor, input);
  },
  deleteExpense: async (id: string) => {
    const actor = await requireStaff("orders.manage");
    await factorySvc.deleteExpense(actor, id);
    return true;
  },
  listInvoices: async () => {
    await requireStaff("orders.view");
    return factorySvc.listInvoices();
  },
  createInvoiceFromOrder: async (
    input: Parameters<typeof factorySvc.createInvoiceFromOrder>[1],
  ) => {
    const actor = await requireStaff("orders.manage");
    return factorySvc.createInvoiceFromOrder(actor, input);
  },
  downloadInvoicePdf: async (id: string) => {
    const actor = await requireStaff("orders.view");
    return factorySvc.generateInvoicePdf(actor, id);
  },
  downloadProformaInvoicePdf: async (orderId: string) => {
    const actor = await requireStaff("orders.view");
    return factorySvc.generateProformaInvoicePdf(actor, orderId);
  },
  downloadOrderConfirmationPdf: async (orderId: string) => {
    const actor = await requireStaff("orders.view");
    return factorySvc.generateOrderConfirmationPdf(actor, orderId);
  },
  downloadPaymentReceiptPdf: async (id: string) => {
    const actor = await requireStaff("orders.view");
    return factorySvc.generatePaymentReceiptPdf(actor, id);
  },
};
