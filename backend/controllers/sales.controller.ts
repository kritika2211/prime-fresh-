import { requireStaff } from "@backend/middlewares/auth.middleware";
import * as store from "@backend/services/b2b-store.server";
import * as workflow from "@backend/services/order-workflow.server";
import type { OrderMessageInput, SendOrderQuotationInput } from "@backend/models/types";

export const salesController = {
  reviewOrder: async (id: string, decision: "Accepted" | "Ignored") =>
    store.reviewAdminOrder(await requireStaff("orders.manage"), id, decision),
  getDashboard: async () => {
    await requireStaff("dashboard.view");
    return store.getAdminDashboard();
  },
  markNotificationsRead: async () => {
    const actor = await requireStaff("dashboard.view");
    await store.markAllNotificationsRead(actor);
    return true;
  },
  listEnquiries: async (filters: Parameters<typeof store.listAdminEnquiries>[0]) => {
    await requireStaff("enquiries.view");
    return store.listAdminEnquiries(filters);
  },
  getEnquiryDetail: async (id: string) => {
    await requireStaff("enquiries.view");
    return store.getAdminEnquiryDetail(id);
  },
  updateEnquiry: async (input: Parameters<typeof store.updateAdminEnquiry>[1]) => {
    const perm = input.assignedTo !== undefined ? "enquiries.assign" : "enquiries.manage";
    const actor = await requireStaff(perm);
    await store.updateAdminEnquiry(actor, input);
    return true;
  },
  addEnquiryNote: async (enquiryId: string, note: string) => {
    const actor = await requireStaff("enquiries.manage");
    return store.addAdminEnquiryNote(actor, enquiryId, note);
  },
  scheduleFollowUp: async (input: Parameters<typeof store.scheduleEnquiryFollowUp>[1]) => {
    const actor = await requireStaff("enquiries.manage");
    return store.scheduleEnquiryFollowUp(actor, input);
  },
  updateFollowUpStatus: async (id: string, status: "Pending" | "Completed" | "Cancelled") => {
    const actor = await requireStaff("enquiries.manage");
    await store.updateFollowUpStatus(actor, id, status);
    return true;
  },
  confirmDirectWholesaleOrder: async (
    input: Parameters<typeof store.confirmDirectWholesaleOrder>[1],
  ) => {
    const actor = await requireStaff("orders.manage");
    return store.confirmDirectWholesaleOrder(actor, input);
  },
  convertEnquiryToCustomer: async (enquiryId: string) => {
    const actor = await requireStaff("customers.manage");
    return store.convertEnquiryToCustomer(actor, enquiryId);
  },
  listCustomers: async (search?: string) => {
    await requireStaff("customers.view");
    return store.listAdminCustomers(search);
  },
  getCustomerDetail: async (id: string) => {
    await requireStaff("customers.view");
    return store.getAdminCustomerDetail(id);
  },
  saveCustomer: async (input: Parameters<typeof store.saveAdminCustomer>[1]) => {
    const actor = await requireStaff("customers.manage");
    return store.saveAdminCustomer(actor, input);
  },
  archiveCustomer: async (id: string) => {
    const actor = await requireStaff("customers.manage");
    await store.archiveAdminCustomer(actor, id);
    return true;
  },
  listQuotations: async (filters?: Parameters<typeof store.listAdminQuotations>[0]) => {
    await requireStaff("quotations.view");
    return store.listAdminQuotations(filters);
  },
  createQuotation: async (input: Parameters<typeof store.createAdminQuotation>[1]) => {
    const actor = await requireStaff("quotations.manage");
    return store.createAdminQuotation(actor, input);
  },
  updateQuotationStatus: async (
    id: string,
    status: Parameters<typeof store.updateAdminQuotationStatus>[2],
  ) => {
    const actor = await requireStaff("quotations.manage");
    await store.updateAdminQuotationStatus(actor, id, status);
    return true;
  },
  downloadQuotationPdf: async (id: string) => {
    const actor = await requireStaff("quotations.view");
    return store.generateAdminQuotationPdf(actor, id);
  },
  listOrders: async (filters?: Parameters<typeof store.listAdminOrders>[0]) => {
    await requireStaff("orders.view");
    return store.listAdminOrders(filters);
  },
  convertQuotationToOrder: async (input: Parameters<typeof store.convertQuotationToOrder>[1]) => {
    const actor = await requireStaff("orders.manage");
    return store.convertQuotationToOrder(actor, input);
  },
  createManualOrder: async (input: Parameters<typeof store.createManualOrder>[1]) => {
    const actor = await requireStaff("orders.manage");
    return store.createManualOrder(actor, input);
  },
  updateOrder: async (input: Parameters<typeof store.updateAdminOrder>[1]) => {
    const actor = await requireStaff("orders.manage");
    await store.updateAdminOrder(actor, input);
    return true;
  },
  updateOrderPricing: async (input: Parameters<typeof store.updateAdminOrderPricing>[1]) => {
    const actor = await requireStaff("orders.manage");
    return store.updateAdminOrderPricing(actor, input);
  },
  sendOrderQuotation: async (input: SendOrderQuotationInput) => {
    const actor = await requireStaff("orders.manage");
    return workflow.sendOrderQuotationRevision(actor, input);
  },
  addAdminOrderMessage: async (input: OrderMessageInput) => {
    const actor = await requireStaff("orders.manage");
    return workflow.addOrderMessage({
      orderId: input.orderId,
      body: input.body,
      actor: { type: "admin", staff: actor },
    });
  },
  getNotificationProviderStatus: async () => {
    await requireStaff("orders.view");
    return workflow.getNotificationProviderStatus();
  },
};
