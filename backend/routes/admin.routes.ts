import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import {
  DISPATCH_STATUSES,
  DOCUMENT_CATEGORIES,
  ENQUIRY_STATUSES,
  ORDER_STATUSES,
  PAYMENT_STATUSES,
  QUOTATION_STATUSES,
  orderMessageSchema,
  quotationLineSchema,
  sendOrderQuotationSchema,
  updateOrderPricingSchema,
  businessSettingsSchema,
  homepageCmsSchema,
} from "@backend/models/types";
import { pricingLogisticsConfigSchema } from "@backend/models/pricing";

function extractErrorMessage(err: unknown): string {
  if (err instanceof Error && err.message) return err.message;
  if (
    err &&
    typeof err === "object" &&
    "message" in err &&
    typeof (err as { message?: unknown }).message === "string" &&
    (err as { message: string }).message.trim()
  ) {
    return (err as { message: string }).message.trim();
  }
  return "Operation failed. Please try again.";
}

async function wrap<T>(
  fn: () => Promise<T>,
): Promise<{ ok: true; data: T } | { ok: false; message: string }> {
  try {
    const data = await fn();
    return { ok: true, data };
  } catch (err) {
    return {
      ok: false,
      message: extractErrorMessage(err),
    };
  }
}

// ============================================================================
// AUTHENTICATION ROUTES
// ============================================================================

export const getAdminAuthState = createServerFn({ method: "POST" }).handler(async () => {
  const { authController } = await import("@backend/controllers/auth.controller");
  return authController.getState();
});

export const setupInitialSuperAdmin = createServerFn({ method: "POST" })
  .validator(
    z.object({
      fullName: z.string().trim().min(2).max(120),
      email: z.string().trim().email().max(254),
      phone: z.string().trim().max(30).default(""),
      password: z.string().min(12, "Password must be at least 12 characters.").max(128),
      setupKey: z.string().max(512).default(""),
    }),
  )
  .handler(async ({ data }) =>
    wrap(async () => {
      const [{ authController }, { enforceRateLimit }] = await Promise.all([
        import("@backend/controllers/auth.controller"),
        import("@backend/middlewares/rate-limit.server"),
      ]);
      enforceRateLimit({ scope: "admin_bootstrap", maxRequests: 8, windowMs: 15 * 60_000 });
      return authController.bootstrap(data);
    }),
  );

export const staffSignIn = createServerFn({ method: "POST" })
  .validator(
    z.object({
      email: z.string().trim().email().max(254),
      password: z.string().min(1).max(128),
    }),
  )
  .handler(async ({ data }) =>
    wrap(async () => {
      const [{ authController }, { enforceRateLimit }] = await Promise.all([
        import("@backend/controllers/auth.controller"),
        import("@backend/middlewares/rate-limit.server"),
      ]);
      enforceRateLimit({
        scope: "staff_sign_in",
        maxRequests: 10,
        windowMs: 15 * 60_000,
        message: "Too many sign-in attempts. Please wait 15 minutes and try again.",
      });
      return authController.signIn(data);
    }),
  );

export const ownerKeySignIn = createServerFn({ method: "POST" })
  .validator(z.object({ key: z.string().min(1).max(512) }))
  .handler(async ({ data }) =>
    wrap(async () => {
      const [{ authController }, { enforceRateLimit }] = await Promise.all([
        import("@backend/controllers/auth.controller"),
        import("@backend/middlewares/rate-limit.server"),
      ]);
      enforceRateLimit({
        scope: "owner_key_sign_in",
        maxRequests: 8,
        windowMs: 15 * 60_000,
        message: "Too many sign-in attempts. Please wait 15 minutes and try again.",
      });
      return authController.ownerKeySignIn(data.key);
    }),
  );

export const staffSignOut = createServerFn({ method: "POST" }).handler(async () =>
  wrap(async () => {
    const { authController } = await import("@backend/controllers/auth.controller");
    return authController.signOut();
  }),
);

// ============================================================================
// DASHBOARD & SALES ROUTES (ENQUIRIES, CUSTOMERS, QUOTATIONS, ORDERS)
// ============================================================================

export const fetchAdminDashboard = createServerFn({ method: "POST" }).handler(async () =>
  wrap(async () => {
    const { salesController } = await import("@backend/controllers/sales.controller");
    return salesController.getDashboard();
  }),
);

export const markNotificationsReadFn = createServerFn({ method: "POST" }).handler(async () =>
  wrap(async () => {
    const { salesController } = await import("@backend/controllers/sales.controller");
    return salesController.markNotificationsRead();
  }),
);

export const fetchAdminEnquiries = createServerFn({ method: "POST" })
  .validator(
    z.object({
      search: z.string().optional(),
      status: z.string().optional(),
      assignedTo: z.string().optional(),
      sortBy: z.enum(["newest", "oldest", "company", "quantity"]).optional(),
      page: z.number().int().min(1).optional(),
      pageSize: z.number().int().min(5).max(100).optional(),
    }),
  )
  .handler(async ({ data }) =>
    wrap(async () => {
      const { salesController } = await import("@backend/controllers/sales.controller");
      return salesController.listEnquiries(data);
    }),
  );

export const fetchAdminEnquiryDetail = createServerFn({ method: "POST" })
  .validator(z.object({ id: z.string().uuid() }))
  .handler(async ({ data }) =>
    wrap(async () => {
      const { salesController } = await import("@backend/controllers/sales.controller");
      return salesController.getEnquiryDetail(data.id);
    }),
  );

export const updateAdminEnquiryFn = createServerFn({ method: "POST" })
  .validator(
    z.object({
      id: z.string().uuid(),
      fullName: z.string().trim().min(1).max(120).optional(),
      companyName: z.string().trim().max(160).optional(),
      email: z.string().trim().max(254).optional(),
      phone: z.string().trim().max(30).optional(),
      gstin: z.string().trim().max(20).optional(),
      buyerCategory: z.string().trim().max(100).optional(),
      productName: z.string().trim().max(160).optional(),
      quantity: z.number().positive().optional(),
      unit: z.string().trim().max(40).optional(),
      packagingPreference: z.string().trim().max(160).optional(),
      deliveryLocation: z.string().trim().max(200).optional(),
      requirements: z.string().trim().max(3000).optional(),
      status: z.enum(ENQUIRY_STATUSES).optional(),
      lostReason: z.string().trim().max(500).optional(),
      assignedTo: z.string().uuid().nullable().optional(),
      nextFollowUpAt: z.string().nullable().optional(),
    }),
  )
  .handler(async ({ data }) =>
    wrap(async () => {
      const { salesController } = await import("@backend/controllers/sales.controller");
      return salesController.updateEnquiry(data);
    }),
  );

export const addEnquiryNoteFn = createServerFn({ method: "POST" })
  .validator(z.object({ enquiryId: z.string().uuid(), note: z.string().trim().min(1).max(2000) }))
  .handler(async ({ data }) =>
    wrap(async () => {
      const { salesController } = await import("@backend/controllers/sales.controller");
      return salesController.addEnquiryNote(data.enquiryId, data.note);
    }),
  );

export const scheduleFollowUpFn = createServerFn({ method: "POST" })
  .validator(
    z.object({
      enquiryId: z.string().uuid(),
      scheduledAt: z.string().min(4).max(60),
      summary: z.string().trim().min(1).max(500),
      assignedTo: z.string().uuid().nullable().optional(),
    }),
  )
  .handler(async ({ data }) =>
    wrap(async () => {
      const { salesController } = await import("@backend/controllers/sales.controller");
      return salesController.scheduleFollowUp(data);
    }),
  );

export const updateFollowUpStatusFn = createServerFn({ method: "POST" })
  .validator(
    z.object({
      id: z.string().uuid(),
      status: z.enum(["Pending", "Completed", "Cancelled"]),
    }),
  )
  .handler(async ({ data }) =>
    wrap(async () => {
      const { salesController } = await import("@backend/controllers/sales.controller");
      return salesController.updateFollowUpStatus(data.id, data.status);
    }),
  );

export const confirmDirectWholesaleOrderFn = createServerFn({ method: "POST" })
  .validator(
    z.object({
      enquiryId: z.string().uuid(),
      unitPricePaise: z.number().int().min(0).max(1_000_000_000),
      gstRateBps: z.number().int().min(0).max(10000),
      discountPaise: z.number().int().min(0),
      freightPaise: z.number().int().min(0),
      deliveryAddress: z.string().trim().max(500),
      expectedDeliveryDate: z.string().max(30).optional(),
      notes: z.string().trim().max(2000),
    }),
  )
  .handler(async ({ data }) =>
    wrap(async () => {
      const { salesController } = await import("@backend/controllers/sales.controller");
      return salesController.confirmDirectWholesaleOrder(data);
    }),
  );

export const convertEnquiryToCustomerFn = createServerFn({ method: "POST" })
  .validator(z.object({ enquiryId: z.string().uuid() }))
  .handler(async ({ data }) =>
    wrap(async () => {
      const { salesController } = await import("@backend/controllers/sales.controller");
      return salesController.convertEnquiryToCustomer(data.enquiryId);
    }),
  );

export const fetchAdminCustomers = createServerFn({ method: "POST" })
  .validator(z.object({ search: z.string().optional() }))
  .handler(async ({ data }) =>
    wrap(async () => {
      const { salesController } = await import("@backend/controllers/sales.controller");
      return salesController.listCustomers(data.search);
    }),
  );

export const fetchAdminCustomerDetail = createServerFn({ method: "POST" })
  .validator(z.object({ id: z.string().uuid() }))
  .handler(async ({ data }) =>
    wrap(async () => {
      const { salesController } = await import("@backend/controllers/sales.controller");
      return salesController.getCustomerDetail(data.id);
    }),
  );

export const saveAdminCustomerFn = createServerFn({ method: "POST" })
  .validator(
    z.object({
      id: z.string().uuid().optional(),
      businessName: z.string().trim().min(1).max(160),
      contactPerson: z.string().trim().min(1).max(120),
      email: z.string().trim().max(254),
      phone: z.string().trim().min(7).max(30),
      gstin: z.string().trim().max(20),
      category: z.string().trim().max(100),
      notes: z.string().trim().max(3000),
      billingAddress: z.string().trim().max(500).optional(),
      shippingAddress: z.string().trim().max(500).optional(),
    }),
  )
  .handler(async ({ data }) =>
    wrap(async () => {
      const { salesController } = await import("@backend/controllers/sales.controller");
      return salesController.saveCustomer(data);
    }),
  );

export const archiveAdminCustomerFn = createServerFn({ method: "POST" })
  .validator(z.object({ id: z.string().uuid() }))
  .handler(async ({ data }) =>
    wrap(async () => {
      const { salesController } = await import("@backend/controllers/sales.controller");
      return salesController.archiveCustomer(data.id);
    }),
  );

export const fetchAdminQuotations = createServerFn({ method: "POST" })
  .validator(z.object({ search: z.string().optional(), status: z.string().optional() }))
  .handler(async ({ data }) =>
    wrap(async () => {
      const { salesController } = await import("@backend/controllers/sales.controller");
      return salesController.listQuotations(data);
    }),
  );

export const createAdminQuotationFn = createServerFn({ method: "POST" })
  .validator(
    z.object({
      customerId: z.string().uuid(),
      enquiryId: z.string().uuid().nullable().optional(),
      status: z.enum(QUOTATION_STATUSES),
      items: z.array(quotationLineSchema).min(1).max(50),
      discountPaise: z.number().int().min(0),
      freightPaise: z.number().int().min(0),
      paymentTerms: z.string().trim().max(1000),
      validityDate: z.string().min(8).max(30),
      notes: z.string().trim().max(2000),
    }),
  )
  .handler(async ({ data }) =>
    wrap(async () => {
      const { salesController } = await import("@backend/controllers/sales.controller");
      return salesController.createQuotation(data);
    }),
  );

export const updateQuotationStatusFn = createServerFn({ method: "POST" })
  .validator(z.object({ id: z.string().uuid(), status: z.enum(QUOTATION_STATUSES) }))
  .handler(async ({ data }) =>
    wrap(async () => {
      const { salesController } = await import("@backend/controllers/sales.controller");
      return salesController.updateQuotationStatus(data.id, data.status);
    }),
  );

export const downloadQuotationPdfFn = createServerFn({ method: "POST" })
  .validator(z.object({ id: z.string().uuid() }))
  .handler(async ({ data }) =>
    wrap(async () => {
      const { salesController } = await import("@backend/controllers/sales.controller");
      return salesController.downloadQuotationPdf(data.id);
    }),
  );

export const fetchAdminOrders = createServerFn({ method: "POST" })
  .validator(z.object({ search: z.string().optional(), status: z.string().optional() }))
  .handler(async ({ data }) =>
    wrap(async () => {
      const { salesController } = await import("@backend/controllers/sales.controller");
      return salesController.listOrders(data);
    }),
  );

export const convertQuotationToOrderFn = createServerFn({ method: "POST" })
  .validator(
    z.object({
      quotationId: z.string().uuid(),
      deliveryAddress: z.string().trim().max(500).optional(),
      expectedDeliveryDate: z.string().max(30).optional(),
      notes: z.string().trim().max(2000).optional(),
    }),
  )
  .handler(async ({ data }) =>
    wrap(async () => {
      const { salesController } = await import("@backend/controllers/sales.controller");
      return salesController.convertQuotationToOrder(data);
    }),
  );

export const createManualOrderFn = createServerFn({ method: "POST" })
  .validator(
    z.object({
      customerId: z.string().uuid(),
      items: z.array(quotationLineSchema).min(1).max(50),
      discountPaise: z.number().int().min(0),
      freightPaise: z.number().int().min(0),
      deliveryAddress: z.string().trim().max(500),
      expectedDeliveryDate: z.string().max(30).optional(),
      notes: z.string().trim().max(2000),
    }),
  )
  .handler(async ({ data }) =>
    wrap(async () => {
      const { salesController } = await import("@backend/controllers/sales.controller");
      return salesController.createManualOrder(data);
    }),
  );

export const reviewAdminOrderFn = createServerFn({ method: "POST" })
  .validator(z.object({ id: z.string().uuid(), decision: z.enum(["Accepted", "Ignored"]) }))
  .handler(async ({ data }) =>
    wrap(async () => {
      const { salesController } = await import("@backend/controllers/sales.controller");
      return salesController.reviewOrder(data.id, data.decision);
    }),
  );

export const updateAdminOrderFn = createServerFn({ method: "POST" })
  .validator(
    z.object({
      id: z.string().uuid(),
      status: z.enum(ORDER_STATUSES).optional(),
      paymentStatus: z.enum(PAYMENT_STATUSES).optional(),
      paidPaise: z.number().int().min(0).optional(),
      deliveryAddress: z.string().trim().max(500).optional(),
      expectedDeliveryDate: z.string().max(30).nullable().optional(),
      notes: z.string().trim().max(2000).optional(),
      customerConfirmed: z.boolean().optional(),
    }),
  )
  .handler(async ({ data }) =>
    wrap(async () => {
      const { salesController } = await import("@backend/controllers/sales.controller");
      return salesController.updateOrder(data);
    }),
  );

export const updateAdminOrderPricingFn = createServerFn({ method: "POST" })
  .validator(updateOrderPricingSchema)
  .handler(async ({ data }) =>
    wrap(async () => {
      const { salesController } = await import("@backend/controllers/sales.controller");
      return salesController.updateOrderPricing(data);
    }),
  );

export const sendAdminOrderQuotationFn = createServerFn({ method: "POST" })
  .validator(sendOrderQuotationSchema)
  .handler(async ({ data }) =>
    wrap(async () => {
      const { salesController } = await import("@backend/controllers/sales.controller");
      return salesController.sendOrderQuotation(data);
    }),
  );

export const addAdminOrderMessageFn = createServerFn({ method: "POST" })
  .validator(orderMessageSchema)
  .handler(async ({ data }) =>
    wrap(async () => {
      const { salesController } = await import("@backend/controllers/sales.controller");
      return salesController.addAdminOrderMessage(data);
    }),
  );

export const fetchNotificationProviderStatusFn = createServerFn({ method: "POST" }).handler(
  async () =>
    wrap(async () => {
      const { salesController } = await import("@backend/controllers/sales.controller");
      return salesController.getNotificationProviderStatus();
    }),
);

// ============================================================================
// FACTORY & CATALOG ROUTES (PRODUCTS, STOCK, DELIVERIES)
// ============================================================================

export const fetchAdminCatalog = createServerFn({ method: "POST" }).handler(async () =>
  wrap(async () => {
    const { factoryController } = await import("@backend/controllers/factory.controller");
    return factoryController.listCatalog();
  }),
);

const catalogAssetUrl = z
  .string()
  .trim()
  .max(2048)
  .refine((value) => {
    if (!value) return true;
    if (/^[a-z\d_.-]+$/i.test(value)) return true;
    if (value.startsWith("/") && !value.startsWith("//") && !value.includes("\\")) return true;
    try {
      return ["http:", "https:"].includes(new URL(value).protocol);
    } catch {
      return false;
    }
  }, "Enter an image filename, a local path, or an HTTP(S) URL.");

export const saveAdminProductFn = createServerFn({ method: "POST" })
  .validator(
    z.object({
      id: z.string().uuid().optional(),
      name: z.string().trim().min(1).max(160),
      categoryId: z.string().uuid(),
      shortDescription: z.string().trim().max(500),
      description: z.string().trim().max(5000),
      mainImageUrl: catalogAssetUrl,
      moq: z.string().trim().max(160),
      applications: z.array(z.string().max(160)).max(25),
      datasheetUrl: catalogAssetUrl,
      isActive: z.boolean(),
      isFeatured: z.boolean(),
      additionalImages: z
        .array(z.object({ imageUrl: catalogAssetUrl, altText: z.string().max(200) }))
        .max(12),
      specifications: z
        .array(
          z.object({
            specKey: z.string().max(120),
            specValue: z.string().max(200),
            unit: z.string().max(60),
          }),
        )
        .max(40),
      packagingVariants: z
        .array(
          z.object({
            id: z.string().uuid().optional(),
            isActive: z.boolean().optional(),
            name: z.string().max(120),
            packSize: z.string().max(60),
            unit: z.string().max(40),
            material: z.string().max(100),
            notes: z.string().max(300),
          }),
        )
        .max(25),
    }),
  )
  .handler(async ({ data }) =>
    wrap(async () => {
      const { factoryController } = await import("@backend/controllers/factory.controller");
      return factoryController.saveProduct(data);
    }),
  );

export const deleteAdminProductFn = createServerFn({ method: "POST" })
  .validator(z.object({ id: z.string().uuid() }))
  .handler(async ({ data }) =>
    wrap(async () => {
      const { factoryController } = await import("@backend/controllers/factory.controller");
      return factoryController.deleteProduct(data.id);
    }),
  );

export const toggleAdminProductFn = createServerFn({ method: "POST" })
  .validator(
    z.object({
      id: z.string().uuid(),
      isActive: z.boolean().optional(),
      isFeatured: z.boolean().optional(),
      archived: z.boolean().optional(),
    }),
  )
  .handler(async ({ data }) =>
    wrap(async () => {
      const { factoryController } = await import("@backend/controllers/factory.controller");
      return factoryController.toggleProduct(data);
    }),
  );

export const saveAdminCategoryFn = createServerFn({ method: "POST" })
  .validator(
    z.object({
      id: z.string().uuid().optional(),
      name: z.string().trim().min(1).max(120),
      description: z.string().trim().max(500),
      imageUrl: z.string().trim().max(300),
      sortOrder: z.number().int().min(0).max(999),
      isActive: z.boolean(),
    }),
  )
  .handler(async ({ data }) =>
    wrap(async () => {
      const { factoryController } = await import("@backend/controllers/factory.controller");
      return factoryController.saveCategory(data);
    }),
  );

export const deleteAdminCategoryFn = createServerFn({ method: "POST" })
  .validator(z.object({ id: z.string().uuid() }))
  .handler(async ({ data }) =>
    wrap(async () => {
      const { factoryController } = await import("@backend/controllers/factory.controller");
      return factoryController.deleteCategory(data.id);
    }),
  );

export const saveAdminPackagingFn = createServerFn({ method: "POST" })
  .validator(
    z.object({
      id: z.string().uuid().optional(),
      productId: z.string().uuid(),
      name: z.string().trim().min(1).max(120),
      packSize: z.string().trim().max(60),
      unit: z.string().trim().max(40),
      material: z.string().trim().max(100),
      notes: z.string().trim().max(300),
      isActive: z.boolean(),
    }),
  )
  .handler(async ({ data }) =>
    wrap(async () => {
      const { factoryController } = await import("@backend/controllers/factory.controller");
      return factoryController.savePackaging(data);
    }),
  );

export const deleteAdminPackagingFn = createServerFn({ method: "POST" })
  .validator(z.object({ id: z.string().uuid() }))
  .handler(async ({ data }) =>
    wrap(async () => {
      const { factoryController } = await import("@backend/controllers/factory.controller");
      return factoryController.deletePackaging(data.id);
    }),
  );

export const fetchAdminInventory = createServerFn({ method: "POST" }).handler(async () =>
  wrap(async () => {
    const { factoryController } = await import("@backend/controllers/factory.controller");
    return factoryController.getInventory();
  }),
);

export const recordStockMovementFn = createServerFn({ method: "POST" })
  .validator(
    z.object({
      warehouse: z.string().trim().min(1).max(120),
      productId: z.string().uuid().nullable().optional(),
      productName: z.string().trim().min(1).max(160),
      itemType: z.enum(["product", "packaging"]),
      unit: z.string().trim().min(1).max(40),
      quantityDelta: z
        .number()
        .finite()
        .refine((n) => n !== 0, "Quantity change cannot be zero."),
      movementType: z.enum(["receipt", "adjustment", "dispatch", "return"]),
      reorderLevel: z.number().min(0).optional(),
      reference: z.string().trim().max(160),
      notes: z.string().trim().max(500),
    }),
  )
  .handler(async ({ data }) =>
    wrap(async () => {
      const { factoryController } = await import("@backend/controllers/factory.controller");
      await factoryController.recordStockMovement(data);
      return true;
    }),
  );

export const fetchAdminDispatches = createServerFn({ method: "POST" }).handler(async () =>
  wrap(async () => {
    const { factoryController } = await import("@backend/controllers/factory.controller");
    return factoryController.listDispatches();
  }),
);

export const saveAdminDispatchFn = createServerFn({ method: "POST" })
  .validator(
    z.object({
      id: z.string().uuid().optional(),
      orderId: z.string().uuid(),
      warehouse: z.string().trim().max(120),
      transporterName: z.string().trim().max(160),
      vehicleNumber: z.string().trim().max(60),
      lrNumber: z.string().trim().max(100),
      dispatchDate: z.string().min(8).max(30),
      expectedArrival: z.string().max(30).optional(),
      deliveryNotes: z.string().trim().max(1000),
      documentUrl: z.string().trim().max(300),
      status: z.enum(DISPATCH_STATUSES),
      deductStock: z.boolean().optional(),
    }),
  )
  .handler(async ({ data }) =>
    wrap(async () => {
      const { factoryController } = await import("@backend/controllers/factory.controller");
      return factoryController.saveDispatch(data);
    }),
  );

// ============================================================================
// SYSTEM, CMS, DOCUMENTS, REPORTS, STAFF & SETTINGS ROUTES
// ============================================================================

export const fetchAdminCms = createServerFn({ method: "POST" }).handler(async () =>
  wrap(async () => {
    const { systemController } = await import("@backend/controllers/system.controller");
    return systemController.getCmsData();
  }),
);

export const saveAdminHomepageFn = createServerFn({ method: "POST" })
  .validator(homepageCmsSchema)
  .handler(async ({ data }) =>
    wrap(async () => {
      const { systemController } = await import("@backend/controllers/system.controller");
      return systemController.saveHomepage(data);
    }),
  );

export const saveAdminWebsitePageFn = createServerFn({ method: "POST" })
  .validator(
    z.object({
      slug: z.string().min(1).max(80),
      title: z.string().trim().min(1).max(160),
      eyebrow: z.string().trim().max(80),
      subtitle: z.string().trim().max(400),
      sections: z
        .array(z.object({ heading: z.string().max(160), body: z.string().max(10000) }))
        .max(20),
      metaTitle: z.string().trim().max(160),
      metaDescription: z.string().trim().max(400),
      ogTitle: z.string().trim().max(160),
      ogDescription: z.string().trim().max(400),
      isPublished: z.boolean(),
    }),
  )
  .handler(async ({ data }) =>
    wrap(async () => {
      const { systemController } = await import("@backend/controllers/system.controller");
      return systemController.saveWebsitePage(data);
    }),
  );

export const uploadMediaFileFn = createServerFn({ method: "POST" })
  .validator(
    z.object({
      originalName: z.string().min(1).max(200),
      mimeType: z.string().min(1).max(100),
      base64Data: z.string().min(1).max(14_100_000, "File is too large."),
      altText: z.string().max(200),
      folder: z.string().max(60),
    }),
  )
  .handler(async ({ data }) =>
    wrap(async () => {
      const { systemController } = await import("@backend/controllers/system.controller");
      return systemController.uploadMediaFile(data);
    }),
  );

export const deleteMediaAssetFn = createServerFn({ method: "POST" })
  .validator(z.object({ id: z.string().uuid() }))
  .handler(async ({ data }) =>
    wrap(async () => {
      const { systemController } = await import("@backend/controllers/system.controller");
      return systemController.deleteMediaAsset(data.id);
    }),
  );

export const saveTestimonialFn = createServerFn({ method: "POST" })
  .validator(
    z.object({
      id: z.string().uuid().optional(),
      authorName: z.string().trim().min(1).max(120),
      companyName: z.string().trim().max(160),
      roleTitle: z.string().trim().max(120),
      quote: z.string().trim().min(5).max(1500),
      isPublished: z.boolean(),
      sortOrder: z.number().int().min(0).max(999),
    }),
  )
  .handler(async ({ data }) =>
    wrap(async () => {
      const { systemController } = await import("@backend/controllers/system.controller");
      return systemController.saveTestimonial(data);
    }),
  );

export const deleteTestimonialFn = createServerFn({ method: "POST" })
  .validator(z.object({ id: z.string().uuid() }))
  .handler(async ({ data }) =>
    wrap(async () => {
      const { systemController } = await import("@backend/controllers/system.controller");
      return systemController.deleteTestimonial(data.id);
    }),
  );

export const saveFaqFn = createServerFn({ method: "POST" })
  .validator(
    z.object({
      id: z.string().uuid().optional(),
      question: z.string().trim().min(3).max(300),
      answer: z.string().trim().min(3).max(3000),
      category: z.string().trim().max(80),
      isPublished: z.boolean(),
      sortOrder: z.number().int().min(0).max(999),
    }),
  )
  .handler(async ({ data }) =>
    wrap(async () => {
      const { systemController } = await import("@backend/controllers/system.controller");
      return systemController.saveFaq(data);
    }),
  );

export const deleteFaqFn = createServerFn({ method: "POST" })
  .validator(z.object({ id: z.string().uuid() }))
  .handler(async ({ data }) =>
    wrap(async () => {
      const { systemController } = await import("@backend/controllers/system.controller");
      return systemController.deleteFaq(data.id);
    }),
  );

export const fetchAdminDocuments = createServerFn({ method: "POST" }).handler(async () =>
  wrap(async () => {
    const { systemController } = await import("@backend/controllers/system.controller");
    return systemController.listDocuments();
  }),
);

export const uploadDocumentFn = createServerFn({ method: "POST" })
  .validator(
    z.object({
      title: z.string().trim().min(1).max(180),
      category: z.enum(DOCUMENT_CATEGORIES),
      originalName: z.string().min(1).max(200),
      mimeType: z.string().min(1).max(100),
      base64Data: z.string().min(1).max(14_100_000, "File is too large."),
      isConfidential: z.boolean(),
      productId: z.string().uuid().optional().or(z.literal("")),
      notes: z.string().trim().max(1000),
    }),
  )
  .handler(async ({ data }) =>
    wrap(async () => {
      const { systemController } = await import("@backend/controllers/system.controller");
      return systemController.uploadDocument({
        ...data,
        productId: data.productId || undefined,
      });
    }),
  );

export const downloadDocumentFn = createServerFn({ method: "POST" })
  .validator(z.object({ id: z.string().uuid() }))
  .handler(async ({ data }) =>
    wrap(async () => {
      const { systemController } = await import("@backend/controllers/system.controller");
      return systemController.downloadDocument(data.id);
    }),
  );

export const deleteDocumentFn = createServerFn({ method: "POST" })
  .validator(z.object({ id: z.string().uuid() }))
  .handler(async ({ data }) =>
    wrap(async () => {
      const { systemController } = await import("@backend/controllers/system.controller");
      return systemController.deleteDocument(data.id);
    }),
  );

export const fetchAdminReports = createServerFn({ method: "POST" }).handler(async () =>
  wrap(async () => {
    const { systemController } = await import("@backend/controllers/system.controller");
    return systemController.getReports();
  }),
);

export const fetchAdminStaff = createServerFn({ method: "POST" }).handler(async () =>
  wrap(async () => {
    const { systemController } = await import("@backend/controllers/system.controller");
    return systemController.listStaffAndRoles();
  }),
);

export const createStaffMemberFn = createServerFn({ method: "POST" })
  .validator(
    z.object({
      fullName: z.string().trim().min(2).max(120),
      email: z.string().trim().email().max(254),
      phone: z.string().trim().max(30),
      roleId: z.string().uuid(),
      password: z.string().min(12).max(128),
    }),
  )
  .handler(async ({ data }) =>
    wrap(async () => {
      const { systemController } = await import("@backend/controllers/system.controller");
      return systemController.createStaffMember(data);
    }),
  );

export const updateStaffMemberFn = createServerFn({ method: "POST" })
  .validator(
    z.object({
      id: z.string().uuid(),
      fullName: z.string().trim().min(2).max(120),
      phone: z.string().trim().max(30),
      roleId: z.string().uuid(),
      isActive: z.boolean(),
    }),
  )
  .handler(async ({ data }) =>
    wrap(async () => {
      const { systemController } = await import("@backend/controllers/system.controller");
      return systemController.updateStaffMember(data);
    }),
  );

export const resetStaffPasswordFn = createServerFn({ method: "POST" })
  .validator(z.object({ id: z.string().uuid(), password: z.string().min(12).max(128) }))
  .handler(async ({ data }) =>
    wrap(async () => {
      const { systemController } = await import("@backend/controllers/system.controller");
      return systemController.resetStaffPassword(data.id, data.password);
    }),
  );

export const updateRolePermissionsFn = createServerFn({ method: "POST" })
  .validator(z.object({ roleId: z.string().uuid(), permissionIds: z.array(z.string().uuid()) }))
  .handler(async ({ data }) =>
    wrap(async () => {
      const { systemController } = await import("@backend/controllers/system.controller");
      return systemController.updateRolePermissions(data.roleId, data.permissionIds);
    }),
  );

export const fetchAdminSettings = createServerFn({ method: "POST" }).handler(async () =>
  wrap(async () => {
    const { systemController } = await import("@backend/controllers/system.controller");
    return systemController.getSettings();
  }),
);

export const saveAdminSettingsFn = createServerFn({ method: "POST" })
  .validator(businessSettingsSchema)
  .handler(async ({ data }) =>
    wrap(async () => {
      const { systemController } = await import("@backend/controllers/system.controller");
      return systemController.saveSettings(data);
    }),
  );

export const fetchAdminPricingLogisticsFn = createServerFn({ method: "POST" }).handler(async () =>
  wrap(async () => {
    const { factoryController } = await import("@backend/controllers/factory.controller");
    return factoryController.getPricingLogistics();
  }),
);

export const saveAdminPricingLogisticsFn = createServerFn({ method: "POST" })
  .validator(pricingLogisticsConfigSchema)
  .handler(async ({ data }) =>
    wrap(async () => {
      const { factoryController } = await import("@backend/controllers/factory.controller");
      return factoryController.savePricingLogistics(data);
    }),
  );

export const fetchAdminAuditLogs = createServerFn({ method: "POST" }).handler(async () =>
  wrap(async () => {
    const { systemController } = await import("@backend/controllers/system.controller");
    return systemController.getAuditLogs();
  }),
);
