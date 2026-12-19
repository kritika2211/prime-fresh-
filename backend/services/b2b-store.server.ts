import { isUuid } from "@backend/utils/query";
import { publicBusiness } from "@backend/utils/business";
import {
  DEFAULT_BUSINESS_PROFILE,
  DEFAULT_HOMEPAGE_CMS,
  DEFAULT_INTEGRATIONS,
  nextSequenceNumber,
  slugify,
  withB2BDb,
} from "@backend/config/database.server";
import type { DbClient } from "@backend/config/sqlite-driver.server";
import { isSupabaseConfigured, verifySupabaseConnection } from "@backend/config/supabase.server";
import { hashPassword, recordAuditLog } from "@backend/middlewares/auth.middleware";
import { generateQuotationPdfBytes } from "@backend/services/pdf.server";
import {
  dispatchAdminNewActivityAlert,
  dispatchCustomerAccountEmail,
  getNotificationProviderStatus,
  listRecentNotificationDeliveryLogs,
} from "@backend/services/notifications.server";
import { removeStoredFileIfLocal } from "@backend/services/uploads.server";
import * as sbStore from "@backend/services/supabase-store.server";
import {
  getActiveReservedOrderLines,
  getPricingLogisticsConfig,
  getPublicStockAvailability,
} from "@backend/services/pricing-logistics.server";
import { computeReservedQuantityForUnit } from "@backend/models/pricing";
import {
  getBulkOrderWorkflowMapWithDb,
  notifyOrderEvent,
  notifyOrderStatusTransition,
} from "@backend/services/order-workflow.server";
import {
  calculateQuotationTotals,
  formatDateIN,
  validateOrderStatusTransition,
  type BusinessProfile,
  type DispatchStatus,
  type DocumentRow,
  type EnquiryRequestType,
  type EnquiryStatus,
  type FaqRow,
  type HomepageCms,
  type IntegrationsConfig,
  type MediaAssetRow,
  type OrderStatus,
  type PackagingVariantRow,
  type PaymentStatus,
  type ProductCategoryRow,
  type ProductDetail,
  type ProductImageRow,
  type ProductSpecRow,
  type PublicEnquiryInput,
  type QuotationLineInput,
  type QuotationStatus,
  type StaffPrincipal,
  type TestimonialRow,
  type WebsitePageRow,
} from "@backend/models/types";

async function readSetting<T>(db: DbClient, key: string, fallback: T): Promise<T> {
  const row = await db.get<{ value_json: string }>(
    "SELECT value_json FROM business_settings WHERE setting_key = ?",
    [key],
  );
  if (!row) return fallback;
  try {
    return { ...fallback, ...(JSON.parse(row.value_json) as Partial<T>) };
  } catch {
    return fallback;
  }
}

async function hydrateProducts(
  db: DbClient,
  whereClause: string,
  params: (string | number)[] = [],
): Promise<ProductDetail[]> {
  const rows = await db.all<{
    id: string;
    slug: string;
    name: string;
    category_id: string;
    category_name: string;
    category_slug: string;
    short_description: string;
    description: string;
    main_image_url: string;
    moq: string;
    applications_json: string;
    datasheet_url: string;
    is_active: number;
    is_featured: number;
    archived_at: string | null;
    created_at: string;
    updated_at: string;
  }>(
    `SELECT p.*, c.name AS category_name, c.slug AS category_slug
     FROM products p
     JOIN product_categories c ON c.id = p.category_id
     ${whereClause}
     ORDER BY p.is_featured DESC, c.sort_order ASC, p.name ASC`,
    params,
  );
  if (!rows.length) return [];

  const [images, packaging, specs] = await Promise.all([
    db.all<ProductImageRow>("SELECT * FROM product_images ORDER BY sort_order ASC, created_at ASC"),
    db.all<PackagingVariantRow>("SELECT * FROM packaging_variants ORDER BY created_at ASC"),
    db.all<ProductSpecRow>(
      "SELECT * FROM product_specifications ORDER BY sort_order ASC, created_at ASC",
    ),
  ]);

  return rows.map((row) => {
    let applications: string[] = [];
    try {
      const parsed = JSON.parse(row.applications_json);
      if (Array.isArray(parsed)) applications = parsed.map(String).filter(Boolean);
    } catch {
      applications = [];
    }
    return {
      id: row.id,
      slug: row.slug,
      name: row.name,
      category_id: row.category_id,
      category_name: row.category_name,
      category_slug: row.category_slug,
      short_description: row.short_description,
      description: row.description,
      main_image_url: row.main_image_url,
      moq: row.moq,
      applications,
      datasheet_url: row.datasheet_url,
      is_active: row.is_active,
      is_featured: row.is_featured,
      archived_at: row.archived_at,
      created_at: row.created_at,
      updated_at: row.updated_at,
      images: images.filter((i) => i.product_id === row.id),
      packaging: packaging.filter((pk) => pk.product_id === row.id),
      specifications: specs.filter((s) => s.product_id === row.id),
    };
  });
}

function parsePageRow(row: {
  id: string;
  slug: string;
  title: string;
  eyebrow: string;
  subtitle: string;
  content_json: string;
  meta_title: string;
  meta_description: string;
  og_title: string;
  og_description: string;
  is_published: number;
  updated_at: string;
}): WebsitePageRow {
  let sections: { heading: string; body: string }[] = [];
  try {
    const parsed = JSON.parse(row.content_json) as {
      sections?: { heading: string; body: string }[];
    };
    if (Array.isArray(parsed.sections)) sections = parsed.sections;
  } catch {
    sections = [];
  }
  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    eyebrow: row.eyebrow,
    subtitle: row.subtitle,
    sections,
    meta_title: row.meta_title,
    meta_description: row.meta_description,
    og_title: row.og_title,
    og_description: row.og_description,
    is_published: row.is_published,
    updated_at: row.updated_at,
  };
}

// ============================================================================
// PUBLIC WEBSITE SERVICES
// ============================================================================

export async function getPublicContact() {
  if (isSupabaseConfigured()) return sbStore.sbGetPublicContact();
  return withB2BDb(async (db) => {
    const business = await readSetting<BusinessProfile>(
      db,
      "business_profile",
      DEFAULT_BUSINESS_PROFILE,
    );
    const integrations = await readSetting<IntegrationsConfig>(
      db,
      "integrations",
      DEFAULT_INTEGRATIONS,
    );
    return publicBusiness(business, integrations.maps.searchUrl);
  });
}

export async function getPublicSiteData() {
  if (isSupabaseConfigured()) return sbStore.sbGetPublicSiteData();
  const [pricingLogistics, stockAvailability] = await Promise.all([
    getPricingLogisticsConfig(),
    getPublicStockAvailability(),
  ]);
  return withB2BDb(async (db) => {
    const [business, homepage, integrations, categories, products, testimonials, faqs, publicDocs] =
      await Promise.all([
        readSetting<BusinessProfile>(db, "business_profile", DEFAULT_BUSINESS_PROFILE),
        readSetting<HomepageCms>(db, "homepage_cms", DEFAULT_HOMEPAGE_CMS),
        readSetting<IntegrationsConfig>(db, "integrations", DEFAULT_INTEGRATIONS),
        db.all<ProductCategoryRow>(
          `SELECT c.*, (SELECT COUNT(*) FROM products p WHERE p.category_id = c.id AND p.is_active = 1 AND p.archived_at IS NULL) AS product_count
           FROM product_categories c WHERE c.is_active = 1 ORDER BY c.sort_order ASC, c.name ASC`,
        ),
        hydrateProducts(db, "WHERE p.is_active = 1 AND p.archived_at IS NULL"),
        db.all<TestimonialRow>(
          "SELECT * FROM testimonials WHERE is_published = 1 ORDER BY sort_order ASC, created_at DESC",
        ),
        db.all<FaqRow>(
          "SELECT * FROM faqs WHERE is_published = 1 ORDER BY sort_order ASC, created_at ASC",
        ),
        db.all<DocumentRow>(
          "SELECT * FROM documents WHERE is_confidential = 0 ORDER BY created_at DESC",
        ),
      ]);

    return {
      business,
      homepage,
      pricingLogistics,
      stockAvailability,
      maps: integrations.maps,
      analytics: integrations.analytics.enabled ? integrations.analytics : null,
      categories,
      products,
      featuredProducts: products.filter((p) => p.is_featured === 1),
      testimonials,
      faqs,
      publicDocuments: publicDocs,
    };
  });
}

export async function getPublicProductDetail(slug: string) {
  if (isSupabaseConfigured()) return sbStore.sbGetPublicProductDetail(slug);
  return withB2BDb(async (db) => {
    const [business, found] = await Promise.all([
      readSetting<BusinessProfile>(db, "business_profile", DEFAULT_BUSINESS_PROFILE),
      hydrateProducts(db, "WHERE p.slug = ? AND p.is_active = 1 AND p.archived_at IS NULL", [slug]),
    ]);
    const product = found[0] ?? null;
    if (!product) return null;
    const related = await hydrateProducts(
      db,
      "WHERE p.category_id = ? AND p.id != ? AND p.is_active = 1 AND p.archived_at IS NULL",
      [product.category_id, product.id],
    );
    return { business, product, related: related.slice(0, 4) };
  });
}

export async function getPublicCmsPage(slug: string) {
  if (isSupabaseConfigured()) return sbStore.sbGetPublicCmsPage(slug);
  return withB2BDb(async (db) => {
    const [business, integrations, row, publicDocs] = await Promise.all([
      readSetting<BusinessProfile>(db, "business_profile", DEFAULT_BUSINESS_PROFILE),
      readSetting<IntegrationsConfig>(db, "integrations", DEFAULT_INTEGRATIONS),
      db.get<Parameters<typeof parsePageRow>[0]>(
        "SELECT * FROM website_pages WHERE slug = ? AND is_published = 1",
        [slug],
      ),
      slug === "quality"
        ? db.all<DocumentRow>(
            "SELECT * FROM documents WHERE is_confidential = 0 ORDER BY created_at DESC",
          )
        : Promise.resolve([] as DocumentRow[]),
    ]);
    return {
      business,
      maps: integrations.maps,
      page: row ? parsePageRow(row) : null,
      publicDocuments: publicDocs,
    };
  });
}

export async function submitPublicEnquiry(input: PublicEnquiryInput) {
  if (isSupabaseConfigured()) return sbStore.sbSubmitPublicEnquiry(input);
  // Honeypot spam protection
  if (input.websiteHoneypot && input.websiteHoneypot.trim().length > 0) {
    throw new Error("Unable to process submission.");
  }

  return withB2BDb(async (db) => {
    // Idempotent duplicate protection via requestId
    const existing = await db.get<{ id: string; enquiry_code: string }>(
      "SELECT id, enquiry_code FROM enquiries WHERE request_id = ?",
      [input.requestId],
    );
    if (existing) {
      return {
        enquiryId: existing.id,
        enquiryCode: existing.enquiry_code,
        duplicate: true,
        emailNotified: false,
      };
    }

    const business = await readSetting<BusinessProfile>(
      db,
      "business_profile",
      DEFAULT_BUSINESS_PROFILE,
    );
    const integrations = await readSetting<IntegrationsConfig>(
      db,
      "integrations",
      DEFAULT_INTEGRATIONS,
    );

    let productId: string | null = input.productId || null;
    if (!productId) {
      const prod = await db.get<{ id: string }>(
        "SELECT id FROM products WHERE LOWER(name) = LOWER(?) LIMIT 1",
        [input.productName],
      );
      productId = prod?.id ?? null;
    }

    const id = crypto.randomUUID();
    const reqType: EnquiryRequestType = input.requestType ?? "rfq";
    const enquiryCode = await nextSequenceNumber(
      db,
      reqType === "direct_order" ? "direct_order" : "enquiry",
      reqType === "direct_order" ? "PF-WOR" : business.enquiryPrefix || "PF-ENQ",
    );

    await db.run(
      `INSERT INTO enquiries (
        id, enquiry_code, request_id, request_type, full_name, company_name, email, phone, gstin,
        buyer_category, product_id, product_name, quantity, unit, packaging_preference,
        delivery_location, requirements, source, status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'New')`,
      [
        id,
        enquiryCode,
        input.requestId,
        reqType,
        input.fullName,
        input.companyName,
        input.email,
        input.phone,
        input.gstin,
        input.buyerCategory,
        productId,
        input.productName,
        input.quantity,
        input.unit,
        input.packagingPreference,
        input.deliveryLocation,
        input.requirements,
        reqType === "direct_order" ? "Website Direct Order" : "Website RFQ",
      ],
    );

    const deliverySuffix =
      input.deliveryLocation && !/^to be confirmed$/i.test(input.deliveryLocation.trim())
        ? ` · Delivery: ${input.deliveryLocation}`
        : "";

    await db.run(
      `INSERT INTO notifications (id, title, body, kind, entity_type, entity_id)
       VALUES (?, ?, ?, ?, 'enquiry', ?)`,
      [
        crypto.randomUUID(),
        reqType === "direct_order"
          ? `New Direct Order ${enquiryCode} — ${input.companyName}`
          : `New Enquiry ${enquiryCode} — ${input.companyName}`,
        `${input.productName} (${input.quantity} ${input.unit})${deliverySuffix}`,
        reqType === "direct_order" ? "order_request" : "enquiry",
        id,
      ],
    );

    const adminAlert = await dispatchAdminNewActivityAlert({
      kind: "new_enquiry",
      referenceCode: enquiryCode,
      companyName: input.companyName,
      contactName: input.fullName,
      phone: input.phone,
      summary: `${input.productName} (${input.quantity} ${input.unit})${deliverySuffix}`,
      notifyEmail: integrations.email.enabled
        ? integrations.email.notifyAdminEmail || business.email
        : undefined,
    });

    return {
      enquiryId: id,
      enquiryCode,
      duplicate: false,
      emailNotified: adminAlert.emailDelivered,
      customerEmail: input.email,
      companyName: input.companyName,
      phone: input.phone,
      summary: `${input.productName} (${input.quantity} ${input.unit})${deliverySuffix}`,
    };
  }).then(async (res) => {
    if (!res.duplicate && "customerEmail" in res && res.customerEmail?.trim()) {
      try {
        await dispatchCustomerAccountEmail({
          customerId: null,
          businessName: res.companyName,
          email: res.customerEmail,
          phone: res.phone,
          eventType: "enquiry_received",
          referenceCode: res.enquiryCode,
          note: `Product: ${res.summary}`,
        });
      } catch {
        // Non-blocking customer enquiry acknowledgement email
      }
    }
    return {
      enquiryId: res.enquiryId,
      enquiryCode: res.enquiryCode,
      duplicate: res.duplicate,
      emailNotified: res.emailNotified,
    };
  });
}

// ============================================================================
// ADMIN DASHBOARD & ANALYTICS
// ============================================================================

export async function getAdminDashboard() {
  if (isSupabaseConfigured()) return sbStore.sbGetAdminDashboard();
  return withB2BDb(async (db) => {
    const [
      enqCountRow,
      newEnqRow,
      wonEnqRow,
      pendingQuoteRow,
      confirmedOrdersRow,
      awaitingDispatchRow,
      customersRow,
      salesTotalRow,
      monthlyEnquiries,
      monthlyOrders,
      topProducts,
      conversionStages,
      recentEnquiries,
      pendingFollowUps,
      recentActivity,
      notifications,
    ] = await Promise.all([
      db.get<{ n: number }>("SELECT COUNT(*) AS n FROM enquiries"),
      db.get<{ n: number }>("SELECT COUNT(*) AS n FROM enquiries WHERE status = 'New'"),
      db.get<{ n: number }>("SELECT COUNT(*) AS n FROM enquiries WHERE status = 'Won'"),
      db.get<{ n: number }>(
        "SELECT COUNT(*) AS n FROM quotations WHERE status IN ('Draft', 'Sent')",
      ),
      db.get<{ n: number }>(
        "SELECT COUNT(*) AS n FROM orders WHERE status IN ('Confirmed','Processing','Ready for Dispatch','Dispatched','Delivered')",
      ),
      db.get<{ n: number }>(
        "SELECT COUNT(*) AS n FROM orders WHERE status IN ('Confirmed','Processing','Ready for Dispatch')",
      ),
      db.get<{ n: number }>("SELECT COUNT(*) AS n FROM customers WHERE archived_at IS NULL"),
      db.get<{ total: number }>("SELECT COALESCE(SUM(total_paise), 0) AS total FROM orders"),
      db.all<{ month: string; count: number }>(
        `SELECT strftime('%Y-%m', created_at) AS month, COUNT(*) AS count
         FROM enquiries GROUP BY month ORDER BY month ASC LIMIT 12`,
      ),
      db.all<{ month: string; count: number; sales_paise: number }>(
        `SELECT strftime('%Y-%m', created_at) AS month, COUNT(*) AS count, COALESCE(SUM(total_paise), 0) AS sales_paise
         FROM orders GROUP BY month ORDER BY month ASC LIMIT 12`,
      ),
      db.all<{ product_name: string; count: number }>(
        `SELECT product_name, COUNT(*) AS count FROM enquiries
         GROUP BY product_name ORDER BY count DESC LIMIT 6`,
      ),
      db.all<{ status: string; count: number }>(
        `SELECT status, COUNT(*) AS count FROM enquiries GROUP BY status`,
      ),
      db.all<{
        id: string;
        enquiry_code: string;
        company_name: string;
        full_name: string;
        product_name: string;
        quantity: number;
        unit: string;
        status: EnquiryStatus;
        created_at: string;
      }>(
        `SELECT id, enquiry_code, company_name, full_name, product_name, quantity, unit, status, created_at
         FROM enquiries ORDER BY created_at DESC LIMIT 6`,
      ),
      db.all<{
        id: string;
        enquiry_id: string;
        enquiry_code: string;
        company_name: string;
        scheduled_at: string;
        summary: string;
        assigned_name: string | null;
      }>(
        `SELECT f.id, f.enquiry_id, e.enquiry_code, e.company_name, f.scheduled_at, f.summary, p.full_name AS assigned_name
         FROM follow_ups f
         JOIN enquiries e ON e.id = f.enquiry_id
         LEFT JOIN profiles p ON p.id = f.assigned_to
         WHERE f.status = 'Pending'
         ORDER BY f.scheduled_at ASC LIMIT 8`,
      ),
      db.all<{
        id: string;
        actor_email: string;
        action: string;
        entity_type: string;
        entity_id: string;
        created_at: string;
      }>("SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT 10"),
      db.all<{
        id: string;
        title: string;
        body: string;
        kind: string;
        entity_type: string;
        entity_id: string;
        is_read: number;
        created_at: string;
      }>("SELECT * FROM notifications ORDER BY created_at DESC LIMIT 15"),
    ]);

    const totalEnquiries = Number(enqCountRow?.n ?? 0);
    const wonEnquiries = Number(wonEnqRow?.n ?? 0);
    const conversionRate =
      totalEnquiries > 0 ? Number(((wonEnquiries / totalEnquiries) * 100).toFixed(1)) : 0;

    return {
      metrics: {
        totalEnquiries,
        newEnquiries: Number(newEnqRow?.n ?? 0),
        pendingQuotations: Number(pendingQuoteRow?.n ?? 0),
        confirmedOrders: Number(confirmedOrdersRow?.n ?? 0),
        ordersAwaitingDispatch: Number(awaitingDispatchRow?.n ?? 0),
        totalCustomers: Number(customersRow?.n ?? 0),
        salesRecordedPaise: Number(salesTotalRow?.total ?? 0),
        conversionRate,
      },
      charts: {
        monthlyEnquiries,
        monthlyOrders: monthlyOrders.map((m) => ({
          month: m.month,
          orders: m.count,
          salesRupees: Math.round(m.sales_paise / 100),
        })),
        topProducts,
        conversionStages,
      },
      recentEnquiries,
      pendingFollowUps,
      recentActivity,
      notifications,
      unreadNotifications: notifications.filter((n) => !n.is_read).length,
    };
  });
}

// ============================================================================
// ADMIN ENQUIRIES / RFQS
// ============================================================================

export async function listAdminEnquiries(filters: {
  search?: string | undefined;
  status?: string | undefined;
  assignedTo?: string | undefined;
  sortBy?: "newest" | "oldest" | "company" | "quantity" | undefined;
  page?: number | undefined;
  pageSize?: number | undefined;
}) {
  if (isSupabaseConfigured()) return sbStore.sbListAdminEnquiries(filters);
  return withB2BDb(async (db) => {
    const where: string[] = [];
    const params: (string | number)[] = [];

    if (filters.status && filters.status !== "All") {
      where.push("e.status = ?");
      params.push(filters.status);
    }
    if (filters.assignedTo && filters.assignedTo !== "All") {
      if (filters.assignedTo === "Unassigned") {
        where.push("e.assigned_to IS NULL");
      } else {
        where.push("e.assigned_to = ?");
        params.push(filters.assignedTo);
      }
    }
    if (filters.search?.trim()) {
      const q = `%${filters.search.trim().toLowerCase()}%`;
      where.push(
        `(LOWER(e.enquiry_code) LIKE ? OR LOWER(e.company_name) LIKE ? OR LOWER(e.full_name) LIKE ? OR LOWER(e.product_name) LIKE ? OR LOWER(e.delivery_location) LIKE ? OR LOWER(e.phone) LIKE ? OR LOWER(e.email) LIKE ?)`,
      );
      params.push(q, q, q, q, q, q, q);
    }

    const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : "";
    const orderSql =
      filters.sortBy === "oldest"
        ? "ORDER BY e.created_at ASC"
        : filters.sortBy === "company"
          ? "ORDER BY e.company_name ASC"
          : filters.sortBy === "quantity"
            ? "ORDER BY e.quantity DESC"
            : "ORDER BY e.created_at DESC";

    const pageSize = Math.min(Math.max(filters.pageSize ?? 20, 5), 100);
    const page = Math.max(filters.page ?? 1, 1);
    const offset = (page - 1) * pageSize;

    const totalRow = await db.get<{ n: number }>(
      `SELECT COUNT(*) AS n FROM enquiries e ${whereSql}`,
      params,
    );
    const rows = await db.all<{
      id: string;
      enquiry_code: string;
      request_type: EnquiryRequestType;
      full_name: string;
      company_name: string;
      email: string;
      phone: string;
      gstin: string;
      buyer_category: string;
      product_id: string | null;
      product_name: string;
      quantity: number;
      unit: string;
      packaging_preference: string;
      delivery_location: string;
      requirements: string;
      source: string;
      status: EnquiryStatus;
      lost_reason: string;
      assigned_to: string | null;
      assigned_name: string | null;
      customer_id: string | null;
      next_follow_up_at: string | null;
      created_at: string;
      updated_at: string;
      notes_count: number;
      quotations_count: number;
    }>(
      `SELECT e.*, p.full_name AS assigned_name,
         (SELECT COUNT(*) FROM enquiry_notes n WHERE n.enquiry_id = e.id) AS notes_count,
         (SELECT COUNT(*) FROM quotations q WHERE q.enquiry_id = e.id) AS quotations_count
       FROM enquiries e
       LEFT JOIN profiles p ON p.id = e.assigned_to
       ${whereSql}
       ${orderSql}
       LIMIT ? OFFSET ?`,
      [...params, pageSize, offset],
    );

    const staffOptions = await db.all<{ id: string; full_name: string; email: string }>(
      "SELECT id, full_name, email FROM profiles WHERE is_active = 1 ORDER BY full_name ASC",
    );

    return {
      rows,
      total: Number(totalRow?.n ?? 0),
      page,
      pageSize,
      staffOptions,
    };
  });
}

export async function getAdminEnquiryDetail(id: string) {
  if (isSupabaseConfigured()) return sbStore.sbGetAdminEnquiryDetail(id);
  return withB2BDb(async (db) => {
    const enquiry = await db.get<{
      id: string;
      enquiry_code: string;
      request_type: EnquiryRequestType;
      full_name: string;
      company_name: string;
      email: string;
      phone: string;
      gstin: string;
      buyer_category: string;
      product_id: string | null;
      product_name: string;
      quantity: number;
      unit: string;
      packaging_preference: string;
      delivery_location: string;
      requirements: string;
      source: string;
      status: EnquiryStatus;
      lost_reason: string;
      assigned_to: string | null;
      assigned_name: string | null;
      customer_id: string | null;
      next_follow_up_at: string | null;
      created_at: string;
      updated_at: string;
    }>(
      `SELECT e.*, p.full_name AS assigned_name
       FROM enquiries e LEFT JOIN profiles p ON p.id = e.assigned_to WHERE e.id = ?`,
      [id],
    );
    if (!enquiry) throw new Error("Enquiry not found.");
    const [notes, followUps, quotations] = await Promise.all([
      db.all<{ id: string; author_name: string; note: string; created_at: string }>(
        "SELECT id, author_name, note, created_at FROM enquiry_notes WHERE enquiry_id = ? ORDER BY created_at DESC",
        [id],
      ),
      db.all<{
        id: string;
        scheduled_at: string;
        summary: string;
        status: string;
        assigned_name: string | null;
        created_at: string;
      }>(
        `SELECT f.id, f.scheduled_at, f.summary, f.status, p.full_name AS assigned_name, f.created_at
         FROM follow_ups f LEFT JOIN profiles p ON p.id = f.assigned_to
         WHERE f.enquiry_id = ? ORDER BY f.scheduled_at DESC`,
        [id],
      ),
      db.all<{
        id: string;
        quotation_number: string;
        status: string;
        total_paise: number;
        created_at: string;
      }>(
        "SELECT id, quotation_number, status, total_paise, created_at FROM quotations WHERE enquiry_id = ? ORDER BY created_at DESC",
        [id],
      ),
    ]);
    return { enquiry, notes, followUps, quotations };
  });
}

export async function updateAdminEnquiry(
  actor: StaffPrincipal,
  input: {
    id: string;
    fullName?: string | undefined;
    companyName?: string | undefined;
    email?: string | undefined;
    phone?: string | undefined;
    gstin?: string | undefined;
    buyerCategory?: string | undefined;
    productName?: string | undefined;
    quantity?: number | undefined;
    unit?: string | undefined;
    packagingPreference?: string | undefined;
    deliveryLocation?: string | undefined;
    requirements?: string | undefined;
    status?: EnquiryStatus | undefined;
    lostReason?: string | undefined;
    assignedTo?: string | null | undefined;
    nextFollowUpAt?: string | null | undefined;
  },
) {
  if (isSupabaseConfigured()) return sbStore.sbUpdateAdminEnquiry(actor, input);
  return withB2BDb(async (db) => {
    const current = await db.get<{ id: string; enquiry_code: string; status: string }>(
      "SELECT id, enquiry_code, status FROM enquiries WHERE id = ?",
      [input.id],
    );
    if (!current) throw new Error("Enquiry not found.");
    if (input.status === "Lost" && !input.lostReason?.trim()) {
      throw new Error("Please provide a reason when marking an enquiry as Lost.");
    }

    const updates: string[] = ["updated_at = CURRENT_TIMESTAMP"];
    const params: (string | number | null)[] = [];
    const map: [keyof typeof input, string][] = [
      ["fullName", "full_name"],
      ["companyName", "company_name"],
      ["email", "email"],
      ["phone", "phone"],
      ["gstin", "gstin"],
      ["buyerCategory", "buyer_category"],
      ["productName", "product_name"],
      ["quantity", "quantity"],
      ["unit", "unit"],
      ["packagingPreference", "packaging_preference"],
      ["deliveryLocation", "delivery_location"],
      ["requirements", "requirements"],
      ["status", "status"],
      ["lostReason", "lost_reason"],
      ["assignedTo", "assigned_to"],
      ["nextFollowUpAt", "next_follow_up_at"],
    ];
    for (const [key, col] of map) {
      if (input[key] !== undefined) {
        updates.push(`${col} = ?`);
        params.push(input[key] as string | number | null);
      }
    }
    params.push(input.id);
    await db.run(`UPDATE enquiries SET ${updates.join(", ")} WHERE id = ?`, params);
    await recordAuditLog(db, actor, "update_enquiry", "enquiry", input.id, {
      enquiryCode: current.enquiry_code,
      status: input.status,
      assignedTo: input.assignedTo,
    });
  });
}

export async function addAdminEnquiryNote(actor: StaffPrincipal, enquiryId: string, note: string) {
  if (isSupabaseConfigured()) return sbStore.sbAddEnquiryNote(actor, enquiryId, note);
  return withB2BDb(async (db) => {
    const id = crypto.randomUUID();
    await db.run(
      "INSERT INTO enquiry_notes (id, enquiry_id, author_id, author_name, note) VALUES (?, ?, ?, ?, ?)",
      [id, enquiryId, actor.isOwnerKey ? null : actor.id, actor.fullName, note.trim()],
    );
    await recordAuditLog(db, actor, "add_enquiry_note", "enquiry", enquiryId);
    return { id };
  });
}

export async function scheduleEnquiryFollowUp(
  actor: StaffPrincipal,
  input: {
    enquiryId: string;
    scheduledAt: string;
    summary: string;
    assignedTo?: string | null | undefined;
  },
) {
  if (isSupabaseConfigured()) return sbStore.sbScheduleFollowUp(actor, input);
  return withB2BDb(async (db) => {
    const id = crypto.randomUUID();
    const assignee = input.assignedTo || (actor.isOwnerKey ? null : actor.id);
    await db.run(
      "INSERT INTO follow_ups (id, enquiry_id, assigned_to, scheduled_at, summary, status) VALUES (?, ?, ?, ?, ?, 'Pending')",
      [id, input.enquiryId, assignee, input.scheduledAt, input.summary.trim()],
    );
    await db.run(
      "UPDATE enquiries SET next_follow_up_at = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?",
      [input.scheduledAt, input.enquiryId],
    );
    await recordAuditLog(db, actor, "schedule_follow_up", "enquiry", input.enquiryId, {
      scheduledAt: input.scheduledAt,
    });
    return { id };
  });
}

export async function updateFollowUpStatus(
  actor: StaffPrincipal,
  followUpId: string,
  status: "Pending" | "Completed" | "Cancelled",
) {
  if (isSupabaseConfigured()) return sbStore.sbUpdateFollowUpStatus(actor, followUpId, status);
  return withB2BDb(async (db) => {
    await db.run(
      `UPDATE follow_ups SET status = ?, completed_at = CASE WHEN ? = 'Completed' THEN CURRENT_TIMESTAMP ELSE NULL END, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
      [status, status, followUpId],
    );
    await recordAuditLog(db, actor, "update_follow_up", "follow_up", followUpId, { status });
  });
}

export async function convertEnquiryToCustomer(actor: StaffPrincipal, enquiryId: string) {
  if (isSupabaseConfigured()) return sbStore.sbConvertEnquiryToCustomer(actor, enquiryId);
  return withB2BDb(async (db) => {
    const enq = await db.get<{
      id: string;
      enquiry_code: string;
      full_name: string;
      company_name: string;
      email: string;
      phone: string;
      gstin: string;
      buyer_category: string;
      delivery_location: string;
      customer_id: string | null;
    }>("SELECT * FROM enquiries WHERE id = ?", [enquiryId]);
    if (!enq) throw new Error("Enquiry not found.");
    if (enq.customer_id) {
      return { customerId: enq.customer_id, alreadyLinked: true };
    }

    const customerId = crypto.randomUUID();
    const code = await nextSequenceNumber(db, "customer", "PF-CUST");
    await db.run(
      `INSERT INTO customers (
        id, customer_code, business_name, contact_person, email, phone, gstin, category, notes, source_enquiry_id
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        customerId,
        code,
        enq.company_name || enq.full_name,
        enq.full_name,
        enq.email,
        enq.phone,
        enq.gstin,
        enq.buyer_category || "Wholesale Distributor",
        `Converted from enquiry ${enq.enquiry_code}`,
        enq.id,
      ],
    );

    if (enq.delivery_location) {
      await db.run(
        `INSERT INTO customer_addresses (id, customer_id, address_type, line1, is_default)
         VALUES (?, ?, 'shipping', ?, 1)`,
        [crypto.randomUUID(), customerId, enq.delivery_location],
      );
      await db.run(
        `INSERT INTO customer_addresses (id, customer_id, address_type, line1, is_default)
         VALUES (?, ?, 'billing', ?, 1)`,
        [crypto.randomUUID(), customerId, enq.delivery_location],
      );
    }

    await db.run(
      "UPDATE enquiries SET customer_id = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?",
      [customerId, enquiryId],
    );
    await recordAuditLog(db, actor, "convert_enquiry_to_customer", "customer", customerId, {
      enquiryCode: enq.enquiry_code,
    });
    return { customerId, alreadyLinked: false };
  });
}

export async function confirmDirectWholesaleOrder(
  actor: StaffPrincipal,
  input: {
    enquiryId: string;
    unitPricePaise: number;
    gstRateBps: number;
    discountPaise: number;
    freightPaise: number;
    deliveryAddress: string;
    expectedDeliveryDate?: string | undefined;
    notes: string;
  },
) {
  if (isSupabaseConfigured()) return sbStore.sbConfirmDirectWholesaleOrder(actor, input);
  const { customerId } = await convertEnquiryToCustomer(actor, input.enquiryId);
  return withB2BDb(async (db) => {
    const enq = await db.get<{
      id: string;
      enquiry_code: string;
      product_id: string | null;
      product_name: string;
      packaging_preference: string;
      quantity: number;
      unit: string;
      delivery_location: string;
    }>("SELECT * FROM enquiries WHERE id = ?", [input.enquiryId]);
    if (!enq) throw new Error("Wholesale order request not found.");

    const calc = calculateQuotationTotals(
      [
        {
          productId: enq.product_id ?? "",
          productName: enq.product_name,
          packaging: enq.packaging_preference ?? "",
          quantity: Number(enq.quantity),
          unit: enq.unit,
          unitPricePaise: input.unitPricePaise,
          gstRateBps: input.gstRateBps,
        },
      ],
      input.discountPaise,
      input.freightPaise,
    );

    const business = await readSetting<BusinessProfile>(
      db,
      "business_profile",
      DEFAULT_BUSINESS_PROFILE,
    );
    const orderId = crypto.randomUUID();
    const orderNumber = await nextSequenceNumber(db, "order", business.orderPrefix || "PF-ORD");

    await db.run(
      `INSERT INTO orders (
        id, order_number, customer_id, quotation_id, source_enquiry_id, status, payment_status, paid_paise,
        subtotal_paise, discount_paise, tax_paise, freight_paise, total_paise,
        delivery_address, expected_delivery_date, notes, created_by
      ) VALUES (?, ?, ?, NULL, ?, 'Confirmed', 'Unpaid', 0, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        orderId,
        orderNumber,
        customerId,
        enq.id,
        calc.subtotalPaise,
        calc.discountPaise,
        calc.taxPaise,
        calc.freightPaise,
        calc.totalPaise,
        input.deliveryAddress.trim() || enq.delivery_location,
        input.expectedDeliveryDate || null,
        input.notes.trim(),
        actor.isOwnerKey ? null : actor.id,
      ],
    );

    const item = calc.items[0]!;
    await db.run(
      `INSERT INTO order_items (
        id, order_id, product_id, product_name, packaging, quantity, unit,
        unit_price_paise, gst_rate_bps, line_total_paise
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        crypto.randomUUID(),
        orderId,
        item.productId || null,
        item.productName,
        item.packaging,
        item.quantity,
        item.unit,
        item.unitPricePaise,
        item.gstRateBps,
        item.lineTotalPaise,
      ],
    );

    await db.run(
      "UPDATE enquiries SET status = 'Won', updated_at = CURRENT_TIMESTAMP WHERE id = ?",
      [input.enquiryId],
    );
    await recordAuditLog(db, actor, "confirm_direct_wholesale_order", "order", orderId, {
      orderNumber,
      enquiryCode: enq.enquiry_code,
      totalPaise: calc.totalPaise,
    });
    return { id: orderId, orderNumber, totalPaise: calc.totalPaise };
  });
}

// ============================================================================
// ADMIN CUSTOMERS
// ============================================================================

export async function listAdminCustomers(search?: string) {
  if (isSupabaseConfigured()) return sbStore.sbListAdminCustomers(search);
  return withB2BDb(async (db) => {
    const params: string[] = [];
    let where = "WHERE c.archived_at IS NULL";
    if (search?.trim()) {
      const q = `%${search.trim().toLowerCase()}%`;
      where +=
        " AND (LOWER(c.business_name) LIKE ? OR LOWER(c.contact_person) LIKE ? OR LOWER(c.email) LIKE ? OR LOWER(c.phone) LIKE ? OR LOWER(c.gstin) LIKE ? OR LOWER(c.customer_code) LIKE ?)";
      params.push(q, q, q, q, q, q);
    }
    return db.all<{
      id: string;
      customer_code: string;
      business_name: string;
      contact_person: string;
      email: string;
      phone: string;
      gstin: string;
      category: string;
      notes: string;
      created_at: string;
      enquiries_count: number;
      quotations_count: number;
      orders_count: number;
      orders_total_paise: number;
    }>(
      `SELECT c.*,
         (SELECT COUNT(*) FROM enquiries e WHERE e.customer_id = c.id) AS enquiries_count,
         (SELECT COUNT(*) FROM quotations q WHERE q.customer_id = c.id) AS quotations_count,
         (SELECT COUNT(*) FROM orders o WHERE o.customer_id = c.id) AS orders_count,
         (SELECT COALESCE(SUM(o.total_paise), 0) FROM orders o WHERE o.customer_id = c.id) AS orders_total_paise
       FROM customers c
       ${where}
       ORDER BY c.created_at DESC`,
      params,
    );
  });
}

export async function getAdminCustomerDetail(id: string) {
  if (isSupabaseConfigured()) return sbStore.sbGetAdminCustomerDetail(id);
  return withB2BDb(async (db) => {
    const customer = await db.get<{
      id: string;
      customer_code: string;
      business_name: string;
      contact_person: string;
      email: string;
      phone: string;
      gstin: string;
      category: string;
      notes: string;
      created_at: string;
    }>("SELECT * FROM customers WHERE id = ?", [id]);
    if (!customer) throw new Error("Customer not found.");
    const [addresses, enquiries, quotations, orders] = await Promise.all([
      db.all<{
        id: string;
        address_type: string;
        line1: string;
        line2: string;
        city: string;
        state: string;
        postal_code: string;
        is_default: number;
      }>(
        "SELECT * FROM customer_addresses WHERE customer_id = ? ORDER BY address_type, is_default DESC",
        [id],
      ),
      db.all<{
        id: string;
        enquiry_code: string;
        product_name: string;
        quantity: number;
        unit: string;
        status: string;
        created_at: string;
      }>(
        "SELECT id, enquiry_code, product_name, quantity, unit, status, created_at FROM enquiries WHERE customer_id = ? ORDER BY created_at DESC",
        [id],
      ),
      db.all<{
        id: string;
        quotation_number: string;
        status: string;
        total_paise: number;
        validity_date: string;
        created_at: string;
      }>(
        "SELECT id, quotation_number, status, total_paise, validity_date, created_at FROM quotations WHERE customer_id = ? ORDER BY created_at DESC",
        [id],
      ),
      db.all<{
        id: string;
        order_number: string;
        status: string;
        payment_status: string;
        total_paise: number;
        paid_paise: number;
        created_at: string;
      }>(
        "SELECT id, order_number, status, payment_status, total_paise, paid_paise, created_at FROM orders WHERE customer_id = ? ORDER BY created_at DESC",
        [id],
      ),
    ]);
    return { customer, addresses, enquiries, quotations, orders };
  });
}

export async function saveAdminCustomer(
  actor: StaffPrincipal,
  input: {
    id?: string | undefined;
    businessName: string;
    contactPerson: string;
    email: string;
    phone: string;
    gstin: string;
    category: string;
    notes: string;
    billingAddress?: string | undefined;
    shippingAddress?: string | undefined;
  },
) {
  if (isSupabaseConfigured()) return sbStore.sbSaveAdminCustomer(actor, input);
  return withB2BDb(async (db) => {
    let customerId = input.id;
    if (customerId) {
      await db.run(
        `UPDATE customers SET business_name=?, contact_person=?, email=?, phone=?, gstin=?, category=?, notes=?, updated_at=CURRENT_TIMESTAMP WHERE id=?`,
        [
          input.businessName.trim(),
          input.contactPerson.trim(),
          input.email.trim(),
          input.phone.trim(),
          input.gstin.trim().toUpperCase(),
          input.category.trim(),
          input.notes.trim(),
          customerId,
        ],
      );
      await recordAuditLog(db, actor, "update_customer", "customer", customerId, {
        businessName: input.businessName.trim(),
      });
    } else {
      customerId = crypto.randomUUID();
      const code = await nextSequenceNumber(db, "customer", "PF-CUST");
      await db.run(
        `INSERT INTO customers (id, customer_code, business_name, contact_person, email, phone, gstin, category, notes)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          customerId,
          code,
          input.businessName.trim(),
          input.contactPerson.trim(),
          input.email.trim(),
          input.phone.trim(),
          input.gstin.trim().toUpperCase(),
          input.category.trim() || "Wholesale Distributor",
          input.notes.trim(),
        ],
      );
      await recordAuditLog(db, actor, "create_customer", "customer", customerId, {
        customerCode: code,
        businessName: input.businessName.trim(),
      });
    }

    for (const [type, value] of [
      ["billing", input.billingAddress],
      ["shipping", input.shippingAddress],
    ] as const) {
      if (value !== undefined) {
        await db.run(
          "DELETE FROM customer_addresses WHERE customer_id = ? AND address_type = ? AND is_default = 1",
          [customerId, type],
        );
        if (value.trim()) {
          await db.run(
            "INSERT INTO customer_addresses (id, customer_id, address_type, line1, is_default) VALUES (?, ?, ?, ?, 1)",
            [crypto.randomUUID(), customerId, type, value.trim()],
          );
        }
      }
    }

    return { customerId };
  });
}

export async function archiveAdminCustomer(actor: StaffPrincipal, id: string) {
  if (isSupabaseConfigured()) return sbStore.sbArchiveAdminCustomer(actor, id);
  return withB2BDb(async (db) => {
    await db.run(
      "UPDATE customers SET archived_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = ?",
      [id],
    );
    await recordAuditLog(db, actor, "archive_customer", "customer", id);
  });
}

// ============================================================================
// ADMIN QUOTATIONS & PDF
// ============================================================================

export async function listAdminQuotations(filters?: {
  search?: string | undefined;
  status?: string | undefined;
}) {
  if (isSupabaseConfigured()) return sbStore.sbListAdminQuotations(filters);
  return withB2BDb(async (db) => {
    const where: string[] = [];
    const params: string[] = [];
    if (filters?.status && filters.status !== "All") {
      where.push("q.status = ?");
      params.push(filters.status);
    }
    if (filters?.search?.trim()) {
      const q = `%${filters.search.trim().toLowerCase()}%`;
      where.push("(LOWER(q.quotation_number) LIKE ? OR LOWER(c.business_name) LIKE ?)");
      params.push(q, q);
    }
    const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : "";
    const rows = await db.all<{
      id: string;
      quotation_number: string;
      customer_id: string;
      customer_name: string;
      customer_gstin: string;
      enquiry_id: string | null;
      status: QuotationStatus;
      subtotal_paise: number;
      discount_paise: number;
      tax_paise: number;
      freight_paise: number;
      total_paise: number;
      payment_terms: string;
      validity_date: string;
      notes: string;
      created_at: string;
      order_id: string | null;
      order_number: string | null;
    }>(
      `SELECT q.*, c.business_name AS customer_name, c.gstin AS customer_gstin,
         o.id AS order_id, o.order_number
       FROM quotations q
       JOIN customers c ON c.id = q.customer_id
       LEFT JOIN orders o ON o.quotation_id = q.id
       ${whereSql}
       ORDER BY q.created_at DESC`,
      params,
    );
    const items = await db.all<{
      id: string;
      quotation_id: string;
      product_id: string | null;
      product_name: string;
      packaging: string;
      quantity: number;
      unit: string;
      unit_price_paise: number;
      gst_rate_bps: number;
      line_subtotal_paise: number;
      line_tax_paise: number;
      line_total_paise: number;
    }>("SELECT * FROM quotation_items");

    return rows.map((r) => ({
      ...r,
      items: items.filter((i) => i.quotation_id === r.id),
    }));
  });
}

export async function createAdminQuotation(
  actor: StaffPrincipal,
  input: {
    customerId: string;
    enquiryId?: string | null | undefined;
    status: QuotationStatus;
    items: QuotationLineInput[];
    discountPaise: number;
    freightPaise: number;
    paymentTerms: string;
    validityDate: string;
    notes: string;
  },
) {
  if (isSupabaseConfigured()) return sbStore.sbCreateAdminQuotation(actor, input);
  const calc = calculateQuotationTotals(input.items, input.discountPaise, input.freightPaise);

  return withB2BDb(async (db) => {
    const customer = await db.get<{
      id: string;
      business_name: string;
      email: string;
      phone: string;
    }>("SELECT id, business_name, email, phone FROM customers WHERE id = ?", [input.customerId]);
    if (!customer) throw new Error("Selected customer not found.");

    const business = await readSetting<BusinessProfile>(
      db,
      "business_profile",
      DEFAULT_BUSINESS_PROFILE,
    );
    const id = crypto.randomUUID();
    const quotationNumber = await nextSequenceNumber(
      db,
      "quotation",
      business.quotationPrefix || "PF-QT",
    );

    await db.run(
      `INSERT INTO quotations (
        id, quotation_number, customer_id, enquiry_id, status,
        subtotal_paise, discount_paise, tax_paise, freight_paise, total_paise,
        payment_terms, validity_date, notes, created_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        quotationNumber,
        input.customerId,
        input.enquiryId || null,
        input.status,
        calc.subtotalPaise,
        calc.discountPaise,
        calc.taxPaise,
        calc.freightPaise,
        calc.totalPaise,
        input.paymentTerms.trim(),
        input.validityDate,
        input.notes.trim(),
        actor.isOwnerKey ? null : actor.id,
      ],
    );

    for (const item of calc.items) {
      await db.run(
        `INSERT INTO quotation_items (
          id, quotation_id, product_id, product_name, packaging, quantity, unit,
          unit_price_paise, gst_rate_bps, line_subtotal_paise, line_tax_paise, line_total_paise
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          crypto.randomUUID(),
          id,
          item.productId || null,
          item.productName,
          item.packaging || "",
          item.quantity,
          item.unit,
          item.unitPricePaise,
          item.gstRateBps,
          item.lineSubtotalPaise,
          item.lineTaxPaise,
          item.lineTotalPaise,
        ],
      );
    }

    if (input.enquiryId && input.status === "Sent") {
      await db.run(
        "UPDATE enquiries SET status = 'Quotation Sent', customer_id = COALESCE(customer_id, ?), updated_at = CURRENT_TIMESTAMP WHERE id = ?",
        [input.customerId, input.enquiryId],
      );
    }

    await recordAuditLog(db, actor, "create_quotation", "quotation", id, {
      quotationNumber,
      customer: customer.business_name,
      totalPaise: calc.totalPaise,
    });

    return {
      id,
      quotationNumber,
      totalPaise: calc.totalPaise,
      notifyCustomer:
        input.status === "Sent"
          ? {
              customerId: customer.id,
              businessName: customer.business_name,
              email: customer.email,
              phone: customer.phone,
            }
          : null,
    };
  }).then(async ({ notifyCustomer, ...res }) => {
    if (notifyCustomer) {
      try {
        await dispatchCustomerAccountEmail({
          customerId: notifyCustomer.customerId,
          businessName: notifyCustomer.businessName,
          email: notifyCustomer.email,
          phone: notifyCustomer.phone,
          eventType: "quotation_sent",
          referenceCode: res.quotationNumber,
          totalPaise: res.totalPaise,
          note: input.validityDate ? `Valid until ${input.validityDate}.` : undefined,
        });
      } catch {
        // Non-blocking
      }
    }
    return res;
  });
}

export async function updateAdminQuotationStatus(
  actor: StaffPrincipal,
  quotationId: string,
  status: QuotationStatus,
) {
  if (isSupabaseConfigured()) return sbStore.sbUpdateQuotationStatus(actor, quotationId, status);
  return withB2BDb(async (db) => {
    const q = await db.get<{
      id: string;
      quotation_number: string;
      enquiry_id: string | null;
      customer_id: string;
      total_paise: number;
      validity_date: string;
    }>(
      "SELECT id, quotation_number, enquiry_id, customer_id, total_paise, validity_date FROM quotations WHERE id = ?",
      [quotationId],
    );
    if (!q) throw new Error("Quotation not found.");
    const customer = await db.get<{ business_name: string; email: string; phone: string }>(
      "SELECT business_name, email, phone FROM customers WHERE id = ?",
      [q.customer_id],
    );
    await db.run("UPDATE quotations SET status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?", [
      status,
      quotationId,
    ]);
    if (q.enquiry_id && status === "Sent") {
      await db.run(
        "UPDATE enquiries SET status = 'Quotation Sent', updated_at = CURRENT_TIMESTAMP WHERE id = ?",
        [q.enquiry_id],
      );
    }
    await recordAuditLog(db, actor, "update_quotation_status", "quotation", quotationId, {
      quotationNumber: q.quotation_number,
      status,
    });
    return { q, customer };
  }).then(async ({ q, customer }) => {
    if (status === "Sent" && customer) {
      try {
        await dispatchCustomerAccountEmail({
          customerId: q.customer_id,
          businessName: customer.business_name,
          email: customer.email,
          phone: customer.phone,
          eventType: "quotation_sent",
          referenceCode: q.quotation_number,
          totalPaise: q.total_paise,
          note: q.validity_date ? `Valid until ${q.validity_date}.` : undefined,
        });
      } catch {
        // Non-blocking
      }
    }
  });
}

export async function generateAdminQuotationPdf(actor: StaffPrincipal, quotationId: string) {
  if (isSupabaseConfigured()) return sbStore.sbGenerateQuotationPdf(actor, quotationId);
  const payload = await withB2BDb(async (db) => {
    const q = await db.get<{
      id: string;
      quotation_number: string;
      customer_id: string;
      status: string;
      subtotal_paise: number;
      discount_paise: number;
      tax_paise: number;
      freight_paise: number;
      total_paise: number;
      payment_terms: string;
      validity_date: string;
      notes: string;
      created_at: string;
    }>("SELECT * FROM quotations WHERE id = ?", [quotationId]);
    if (!q) throw new Error("Quotation not found.");

    const [business, customer, billingAddr, items] = await Promise.all([
      readSetting<BusinessProfile>(db, "business_profile", DEFAULT_BUSINESS_PROFILE),
      db.get<{
        business_name: string;
        contact_person: string;
        email: string;
        phone: string;
        gstin: string;
      }>("SELECT business_name, contact_person, email, phone, gstin FROM customers WHERE id = ?", [
        q.customer_id,
      ]),
      db.get<{ line1: string; line2: string; city: string; state: string; postal_code: string }>(
        "SELECT line1, line2, city, state, postal_code FROM customer_addresses WHERE customer_id = ? AND address_type = 'billing' ORDER BY is_default DESC LIMIT 1",
        [q.customer_id],
      ),
      db.all<{
        product_name: string;
        packaging: string;
        quantity: number;
        unit: string;
        unit_price_paise: number;
        gst_rate_bps: number;
        line_subtotal_paise: number;
        line_tax_paise: number;
        line_total_paise: number;
      }>("SELECT * FROM quotation_items WHERE quotation_id = ?", [quotationId]),
    ]);
    if (!customer) throw new Error("Customer record missing.");

    await recordAuditLog(db, actor, "generate_quotation_pdf", "quotation", quotationId, {
      quotationNumber: q.quotation_number,
    });

    const billingAddress = billingAddr
      ? [
          billingAddr.line1,
          billingAddr.line2,
          billingAddr.city,
          billingAddr.state,
          billingAddr.postal_code,
        ]
          .filter(Boolean)
          .join(", ")
      : "";

    return {
      quotationNumber: q.quotation_number,
      issueDate: formatDateIN(q.created_at),
      validityDate: q.validity_date,
      status: q.status,
      business,
      customer: {
        businessName: customer.business_name,
        contactPerson: customer.contact_person,
        email: customer.email,
        phone: customer.phone,
        gstin: customer.gstin,
        billingAddress,
      },
      items: items.map((i) => ({
        productName: i.product_name,
        packaging: i.packaging,
        quantity: i.quantity,
        unit: i.unit,
        unitPricePaise: i.unit_price_paise,
        gstRateBps: i.gst_rate_bps,
        lineSubtotalPaise: i.line_subtotal_paise,
        lineTaxPaise: i.line_tax_paise,
        lineTotalPaise: i.line_total_paise,
      })),
      subtotalPaise: q.subtotal_paise,
      discountPaise: q.discount_paise,
      taxPaise: q.tax_paise,
      freightPaise: q.freight_paise,
      totalPaise: q.total_paise,
      paymentTerms: q.payment_terms,
      notes: q.notes,
    };
  });

  const pdfBytes = generateQuotationPdfBytes(payload);
  return {
    fileName: `${payload.quotationNumber}.pdf`,
    base64: Buffer.from(pdfBytes).toString("base64"),
  };
}

// ============================================================================
// ADMIN ORDERS
// ============================================================================

export async function reviewAdminOrder(
  actor: StaffPrincipal,
  id: string,
  decision: "Accepted" | "Ignored",
) {
  if (isSupabaseConfigured()) return sbStore.sbReviewAdminOrder(actor, id, decision);
  const changed = await withB2BDb(async (db) => {
    const result = await db.run(
      "UPDATE orders SET intake_decision=?, reviewed_at=?, reviewed_by=? WHERE id=? AND intake_decision IS NULL",
      [decision, new Date().toISOString(), actor.fullName, id],
    );
    if (!result.changes) {
      const current = await db.get<{ intake_decision: string }>(
        "SELECT intake_decision FROM orders WHERE id=?",
        [id],
      );
      if (current?.intake_decision !== decision)
        throw new Error("Order is missing or already reviewed.");
      return false;
    }
    return true;
  });
  if (changed) {
    try {
      if (decision === "Accepted") {
        await notifyOrderEvent(id, "order_accepted");
      } else {
        await notifyOrderEvent(id, "order_cancelled", {
          note: "This order request could not be accepted by the mill desk. Please reach out if you would like to submit a revised requirement.",
        });
      }
    } catch (notifyErr) {
      console.error("[reviewAdminOrder] Notification dispatch failed after review:", notifyErr);
    }
  }
  return true;
}

export async function listAdminOrders(filters?: {
  search?: string | undefined;
  status?: string | undefined;
}) {
  if (isSupabaseConfigured()) return sbStore.sbListAdminOrders(filters);
  return withB2BDb(async (db) => {
    const where: string[] = [];
    const params: string[] = [];
    if (filters?.status && filters.status !== "All") {
      where.push("o.status = ?");
      params.push(filters.status);
    }
    if (filters?.search?.trim()) {
      const q = `%${filters.search.trim().toLowerCase()}%`;
      where.push("(LOWER(o.order_number) LIKE ? OR LOWER(c.business_name) LIKE ?)");
      params.push(q, q);
    }
    const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : "";
    const rows = await db.all<{
      id: string;
      order_number: string;
      customer_id: string;
      customer_name: string;
      customer_contact: string;
      customer_phone: string;
      customer_email: string;
      customer_gstin: string;
      customer_auth_user_id: string | null;
      intake_decision: "Accepted" | "Ignored" | null;
      reviewed_at: string | null;
      reviewed_by: string | null;
      quotation_id: string | null;
      quotation_number: string | null;
      status: OrderStatus;
      payment_status: PaymentStatus;
      pricing_confirmed: number;
      customer_confirmed_at: string | null;
      current_quotation_version: number;
      approved_quotation_version: number | null;
      source: string;
      paid_paise: number;
      subtotal_paise: number;
      discount_paise: number;
      tax_paise: number;
      freight_paise: number;
      total_paise: number;
      billing_address: string;
      delivery_address: string;
      expected_delivery_date: string | null;
      notes: string;
      created_at: string;
      updated_at: string;
    }>(
      `SELECT o.*, c.business_name AS customer_name, c.contact_person AS customer_contact,
              c.phone AS customer_phone, c.email AS customer_email, c.gstin AS customer_gstin,
              c.auth_user_id AS customer_auth_user_id,
              q.quotation_number
       FROM orders o
       JOIN customers c ON c.id = o.customer_id
       LEFT JOIN quotations q ON q.id = o.quotation_id
       ${whereSql}
       ORDER BY o.created_at DESC`,
      params,
    );
    const items = await db.all<{
      id: string;
      order_id: string;
      product_id: string | null;
      product_name: string;
      packaging: string;
      quantity: number;
      unit: string;
      unit_price_paise: number;
      gst_rate_bps: number;
      line_total_paise: number;
    }>("SELECT * FROM order_items");
    const dispatches = await db.all<{
      id: string;
      order_id: string;
      dispatch_number: string;
      transporter_name: string;
      lr_number: string;
      status: string;
    }>("SELECT id, order_id, dispatch_number, transporter_name, lr_number, status FROM dispatches");
    const history = await db.all<{
      entity_id: string;
      action: string;
      created_at: string;
      status: string | null;
    }>(
      "SELECT entity_id, action, created_at, json_extract(details_json, '$.status') AS status FROM audit_logs WHERE entity_type='order' ORDER BY created_at",
    );
    const workflowMap = await getBulkOrderWorkflowMapWithDb(
      db,
      rows.map((r) => r.id),
    );

    return rows.map((r) => {
      const wf = workflowMap.get(r.id);
      return {
        ...r,
        history: history.filter((event) => event.entity_id === r.id),
        is_guest_order: !r.customer_auth_user_id,
        billing_address: r.billing_address || wf?.billingAddress || "",
        current_quotation_version:
          Number(r.current_quotation_version ?? 0) || (wf?.currentQuotationVersion ?? 0),
        approved_quotation_version:
          r.approved_quotation_version ?? wf?.approvedQuotationVersion ?? null,
        pricing_confirmed: Boolean(r.pricing_confirmed),
        items: items.filter((i) => i.order_id === r.id),
        dispatches: dispatches.filter((d) => d.order_id === r.id),
        revisions: wf?.revisions ?? [],
        messages: wf?.messages ?? [],
        notifications: wf?.notifications ?? [],
      };
    });
  });
}

export async function convertQuotationToOrder(
  actor: StaffPrincipal,
  input: {
    quotationId: string;
    deliveryAddress?: string | undefined;
    expectedDeliveryDate?: string | undefined;
    notes?: string | undefined;
  },
) {
  if (isSupabaseConfigured()) return sbStore.sbConvertQuotationToOrder(actor, input);
  return withB2BDb(async (db) => {
    const q = await db.get<{
      id: string;
      quotation_number: string;
      customer_id: string;
      enquiry_id: string | null;
      status: QuotationStatus;
      subtotal_paise: number;
      discount_paise: number;
      tax_paise: number;
      freight_paise: number;
      total_paise: number;
      notes: string;
    }>("SELECT * FROM quotations WHERE id = ?", [input.quotationId]);
    if (!q) throw new Error("Quotation not found.");
    if (q.status !== "Accepted") {
      throw new Error("Only Accepted quotations can be converted into orders.");
    }

    const existing = await db.get<{ id: string; order_number: string }>(
      "SELECT id, order_number FROM orders WHERE quotation_id = ?",
      [q.id],
    );
    if (existing) {
      return { id: existing.id, orderNumber: existing.order_number, alreadyExisted: true };
    }

    const business = await readSetting<BusinessProfile>(
      db,
      "business_profile",
      DEFAULT_BUSINESS_PROFILE,
    );
    const orderId = crypto.randomUUID();
    const orderNumber = await nextSequenceNumber(db, "order", business.orderPrefix || "PF-ORD");

    let address = input.deliveryAddress?.trim() || "";
    if (!address) {
      const shipping = await db.get<{ line1: string }>(
        "SELECT line1 FROM customer_addresses WHERE customer_id = ? AND address_type = 'shipping' ORDER BY is_default DESC LIMIT 1",
        [q.customer_id],
      );
      address = shipping?.line1 ?? "";
    }

    await db.run(
      `INSERT INTO orders (
        id, order_number, customer_id, quotation_id, status, payment_status, paid_paise,
        subtotal_paise, discount_paise, tax_paise, freight_paise, total_paise,
        delivery_address, expected_delivery_date, notes, created_by
      ) VALUES (?, ?, ?, ?, 'Confirmed', 'Unpaid', 0, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        orderId,
        orderNumber,
        q.customer_id,
        q.id,
        q.subtotal_paise,
        q.discount_paise,
        q.tax_paise,
        q.freight_paise,
        q.total_paise,
        address,
        input.expectedDeliveryDate || null,
        input.notes?.trim() || q.notes,
        actor.isOwnerKey ? null : actor.id,
      ],
    );

    const qItems = await db.all<{
      product_id: string | null;
      product_name: string;
      packaging: string;
      quantity: number;
      unit: string;
      unit_price_paise: number;
      gst_rate_bps: number;
      line_total_paise: number;
    }>("SELECT * FROM quotation_items WHERE quotation_id = ?", [q.id]);

    for (const item of qItems) {
      await db.run(
        `INSERT INTO order_items (
          id, order_id, product_id, product_name, packaging, quantity, unit,
          unit_price_paise, gst_rate_bps, line_total_paise
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          crypto.randomUUID(),
          orderId,
          item.product_id,
          item.product_name,
          item.packaging,
          item.quantity,
          item.unit,
          item.unit_price_paise,
          item.gst_rate_bps,
          item.line_total_paise,
        ],
      );
    }

    if (q.enquiry_id) {
      await db.run(
        "UPDATE enquiries SET status = 'Won', updated_at = CURRENT_TIMESTAMP WHERE id = ?",
        [q.enquiry_id],
      );
    }

    await recordAuditLog(db, actor, "convert_quotation_to_order", "order", orderId, {
      orderNumber,
      quotationNumber: q.quotation_number,
    });

    return { id: orderId, orderNumber, alreadyExisted: false };
  }).then(async (res) => {
    if (!res.alreadyExisted) {
      await notifyOrderEvent(res.id, "order_confirmed");
    }
    return res;
  });
}

export async function createManualOrder(
  actor: StaffPrincipal,
  input: {
    customerId: string;
    items: QuotationLineInput[];
    discountPaise: number;
    freightPaise: number;
    deliveryAddress: string;
    expectedDeliveryDate?: string | undefined;
    notes: string;
  },
) {
  if (isSupabaseConfigured()) return sbStore.sbCreateManualOrder(actor, input);
  const calc = calculateQuotationTotals(input.items, input.discountPaise, input.freightPaise);
  return withB2BDb(async (db) => {
    const business = await readSetting<BusinessProfile>(
      db,
      "business_profile",
      DEFAULT_BUSINESS_PROFILE,
    );
    const orderId = crypto.randomUUID();
    const orderNumber = await nextSequenceNumber(db, "order", business.orderPrefix || "PF-ORD");

    await db.run(
      `INSERT INTO orders (
        id, order_number, customer_id, quotation_id, status, payment_status, paid_paise,
        subtotal_paise, discount_paise, tax_paise, freight_paise, total_paise,
        delivery_address, expected_delivery_date, notes, created_by
      ) VALUES (?, ?, ?, NULL, 'Pending', 'Unpaid', 0, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        orderId,
        orderNumber,
        input.customerId,
        calc.subtotalPaise,
        calc.discountPaise,
        calc.taxPaise,
        calc.freightPaise,
        calc.totalPaise,
        input.deliveryAddress.trim(),
        input.expectedDeliveryDate || null,
        input.notes.trim(),
        actor.isOwnerKey ? null : actor.id,
      ],
    );

    for (const item of calc.items) {
      await db.run(
        `INSERT INTO order_items (
          id, order_id, product_id, product_name, packaging, quantity, unit,
          unit_price_paise, gst_rate_bps, line_total_paise
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          crypto.randomUUID(),
          orderId,
          item.productId || null,
          item.productName,
          item.packaging || "",
          item.quantity,
          item.unit,
          item.unitPricePaise,
          item.gstRateBps,
          item.lineTotalPaise,
        ],
      );
    }

    await recordAuditLog(db, actor, "create_manual_order", "order", orderId, {
      orderNumber,
      totalPaise: calc.totalPaise,
    });
    return { id: orderId, orderNumber };
  }).then(async (res) => {
    await notifyOrderEvent(res.id, "order_received");
    return res;
  });
}

export async function updateAdminOrder(
  actor: StaffPrincipal,
  input: {
    id: string;
    status?: OrderStatus | undefined;
    paymentStatus?: PaymentStatus | undefined;
    paidPaise?: number | undefined;
    deliveryAddress?: string | undefined;
    expectedDeliveryDate?: string | null | undefined;
    notes?: string | undefined;
    customerConfirmed?: boolean | undefined;
  },
) {
  if (isSupabaseConfigured()) return sbStore.sbUpdateAdminOrder(actor, input);
  return withB2BDb(async (db) => {
    const order = await db.get<{
      id: string;
      order_number: string;
      total_paise: number;
      paid_paise: number;
      status: OrderStatus;
      customer_confirmed_at: string | null;
    }>(
      "SELECT id, order_number, total_paise, paid_paise, status, customer_confirmed_at FROM orders WHERE id = ?",
      [input.id],
    );
    if (!order) throw new Error("Order not found.");

    const previousStatus = order.status;
    const previousPaidPaise = Number(order.paid_paise ?? 0);
    const targetStatus: OrderStatus | undefined =
      input.status ?? (input.customerConfirmed ? "Confirmed" : undefined);
    if (targetStatus) {
      validateOrderStatusTransition(previousStatus, targetStatus, {
        customerConfirmed: input.customerConfirmed,
        hasCustomerApproval: Boolean(order.customer_confirmed_at),
      });
    }

    const updates: string[] = ["updated_at = CURRENT_TIMESTAMP"];
    const params: (string | number | null)[] = [];
    if (input.status !== undefined) {
      updates.push("status = ?");
      params.push(input.status);
    }
    if (input.paymentStatus !== undefined) {
      updates.push("payment_status = ?");
      params.push(input.paymentStatus);
    }
    if (input.paidPaise !== undefined) {
      if (input.paidPaise < 0 || input.paidPaise > order.total_paise) {
        throw new Error("Paid amount must be between ₹0 and the order total.");
      }
      updates.push("paid_paise = ?");
      params.push(input.paidPaise);
      if (input.paymentStatus === undefined) {
        const autoStatus: PaymentStatus =
          input.paidPaise === 0
            ? "Unpaid"
            : input.paidPaise >= order.total_paise
              ? "Paid"
              : "Partial";
        updates.push("payment_status = ?");
        params.push(autoStatus);
      }
    }
    if (input.deliveryAddress !== undefined) {
      updates.push("delivery_address = ?");
      params.push(input.deliveryAddress.trim());
    }
    if (input.expectedDeliveryDate !== undefined) {
      updates.push("expected_delivery_date = ?");
      params.push(input.expectedDeliveryDate || null);
    }
    if (input.notes !== undefined) {
      updates.push("notes = ?");
      params.push(input.notes.trim());
    }
    if (input.customerConfirmed) {
      updates.push("customer_confirmed_at = ?");
      params.push(new Date().toISOString());
      if (input.status === undefined) {
        updates.push("status = ?");
        params.push("Confirmed");
      }
    }
    params.push(input.id);

    await db.run(`UPDATE orders SET ${updates.join(", ")} WHERE id = ?`, params);
    await recordAuditLog(db, actor, "update_order", "order", input.id, {
      orderNumber: order.order_number,
      previousStatus,
      status: input.status,
      paymentStatus: input.paymentStatus,
      customerConfirmed: input.customerConfirmed,
    });
    return { previousStatus, previousPaidPaise, totalPaise: order.total_paise };
  }).then(async ({ previousStatus, previousPaidPaise, totalPaise }) => {
    const effectiveStatus = input.status ?? (input.customerConfirmed ? "Confirmed" : undefined);
    if (effectiveStatus && effectiveStatus !== previousStatus) {
      await notifyOrderStatusTransition(input.id, effectiveStatus);
    }
    if (input.paidPaise !== undefined && input.paidPaise > previousPaidPaise) {
      const receivedDelta = input.paidPaise - previousPaidPaise;
      const balanceRemaining = Math.max(0, totalPaise - input.paidPaise);
      await notifyOrderEvent(input.id, "payment_received", {
        totalPaise: receivedDelta,
        note:
          balanceRemaining === 0
            ? "Order payment is now settled in full."
            : `Remaining balance: ₹${(balanceRemaining / 100).toLocaleString("en-IN")}.`,
      });
    }
  });
}

export async function updateAdminOrderPricing(
  actor: StaffPrincipal,
  input: {
    orderId: string;
    items: {
      id: string;
      unitPricePaise: number;
      gstRateBps: number;
      packaging?: string | undefined;
      quantity?: number | undefined;
    }[];
    packagingPaise?: number | undefined;
    otherChargesPaise?: number | undefined;
    discountPaise: number;
    freightPaise: number;
    expectedDeliveryDate?: string | null | undefined;
    notes?: string | undefined;
    status?: OrderStatus | undefined;
  },
) {
  if (isSupabaseConfigured()) return sbStore.sbUpdateAdminOrderPricing(actor, input);
  return withB2BDb(async (db) => {
    const order = await db.get<{
      id: string;
      order_number: string;
      paid_paise: number;
      status: OrderStatus;
    }>("SELECT id, order_number, paid_paise, status FROM orders WHERE id = ?", [input.orderId]);
    if (!order) throw new Error("Order not found.");

    const existingItems = await db.all<{
      id: string;
      product_id: string | null;
      product_name: string;
      packaging: string;
      quantity: number;
      unit: string;
    }>(
      "SELECT id, product_id, product_name, packaging, quantity, unit FROM order_items WHERE order_id = ?",
      [input.orderId],
    );
    const byId = new Map(existingItems.map((i) => [i.id, i]));

    const calcInputs: QuotationLineInput[] = input.items.map((line) => {
      const existing = byId.get(line.id);
      if (!existing) throw new Error("Order item not found.");
      return {
        productId: existing.product_id ?? "",
        productName: existing.product_name,
        packaging: line.packaging !== undefined ? line.packaging.trim() : existing.packaging,
        quantity: line.quantity !== undefined ? line.quantity : existing.quantity,
        unit: existing.unit,
        unitPricePaise: line.unitPricePaise,
        gstRateBps: line.gstRateBps,
      };
    });

    const calc = calculateQuotationTotals(calcInputs, input.discountPaise, input.freightPaise);
    for (let i = 0; i < input.items.length; i++) {
      const reqLine = input.items[i]!;
      const calcLine = calc.items[i]!;
      await db.run(
        `UPDATE order_items
         SET packaging = ?, quantity = ?, unit_price_paise = ?, gst_rate_bps = ?, line_total_paise = ?
         WHERE id = ? AND order_id = ?`,
        [
          calcLine.packaging,
          calcLine.quantity,
          calcLine.unitPricePaise,
          calcLine.gstRateBps,
          calcLine.lineTotalPaise,
          reqLine.id,
          input.orderId,
        ],
      );
    }

    const packagingPaise = Math.max(0, input.packagingPaise ?? 0);
    const otherChargesPaise = Math.max(0, input.otherChargesPaise ?? 0);
    const combinedSubtotalPaise = calc.subtotalPaise + packagingPaise + otherChargesPaise;
    const grandTotalPaise = calc.totalPaise + packagingPaise + otherChargesPaise;

    const nextPayStatus: PaymentStatus =
      grandTotalPaise === 0
        ? "Unpaid"
        : order.paid_paise >= grandTotalPaise
          ? "Paid"
          : order.paid_paise > 0
            ? "Partial"
            : "Unpaid";

    const updates = [
      "subtotal_paise = ?",
      "discount_paise = ?",
      "tax_paise = ?",
      "freight_paise = ?",
      "total_paise = ?",
      "payment_status = ?",
      "pricing_confirmed = ?",
      "updated_at = CURRENT_TIMESTAMP",
    ];
    const params: (string | number | null)[] = [
      combinedSubtotalPaise,
      calc.discountPaise,
      calc.taxPaise,
      calc.freightPaise,
      grandTotalPaise,
      nextPayStatus,
      grandTotalPaise > 0 ? 1 : 0,
    ];
    if (input.status !== undefined) {
      updates.push("status = ?");
      params.push(input.status);
    }
    if (input.expectedDeliveryDate !== undefined) {
      updates.push("expected_delivery_date = ?");
      params.push(input.expectedDeliveryDate || null);
    }
    if (input.notes !== undefined) {
      updates.push("notes = ?");
      params.push(input.notes.trim());
    }
    params.push(input.orderId);

    await db.run(`UPDATE orders SET ${updates.join(", ")} WHERE id = ?`, params);
    await recordAuditLog(db, actor, "update_order_pricing", "order", input.orderId, {
      orderNumber: order.order_number,
      totalPaise: calc.totalPaise,
      status: input.status ?? order.status,
    });
    return { totalPaise: grandTotalPaise };
  });
}

// ============================================================================
// ADMIN PRODUCTS, CATEGORIES & PACKAGING
// ============================================================================

export async function listAdminCatalog() {
  if (isSupabaseConfigured()) return sbStore.sbListAdminCatalog();
  return withB2BDb(async (db) => {
    const [categories, products, packagingVariants] = await Promise.all([
      db.all<ProductCategoryRow>(
        `SELECT c.*, (SELECT COUNT(*) FROM products p WHERE p.category_id = c.id) AS product_count
         FROM product_categories c ORDER BY c.sort_order ASC, c.name ASC`,
      ),
      hydrateProducts(db, ""),
      db.all<PackagingVariantRow>(
        `SELECT pv.*, p.name AS product_name
         FROM packaging_variants pv JOIN products p ON p.id = pv.product_id
         ORDER BY p.name ASC, pv.name ASC`,
      ),
    ]);
    return { categories, products, packagingVariants };
  });
}

export async function saveAdminProduct(
  actor: StaffPrincipal,
  input: {
    id?: string | undefined;
    name: string;
    categoryId: string;
    shortDescription: string;
    description: string;
    mainImageUrl: string;
    moq: string;
    applications: string[];
    datasheetUrl: string;
    isActive: boolean;
    isFeatured: boolean;
    additionalImages: { imageUrl: string; altText: string }[];
    specifications: { specKey: string; specValue: string; unit: string }[];
    packagingVariants: {
      id?: string | undefined;
      isActive?: boolean | undefined;
      name: string;
      packSize: string;
      unit: string;
      material: string;
      notes: string;
    }[];
  },
) {
  if (isSupabaseConfigured()) return sbStore.sbSaveAdminProduct(actor, input);
  return withB2BDb(async (db) => {
    const baseSlug = slugify(input.name);
    if (!baseSlug) throw new Error("Enter a valid product name.");
    let productId = input.id;

    if (productId) {
      const result = await db.run(
        `UPDATE products SET
          name=?, slug=?, category_id=?, short_description=?, description=?, main_image_url=?,
          moq=?, applications_json=?, datasheet_url=?, is_active=?, is_featured=?, updated_at=CURRENT_TIMESTAMP
         WHERE id=?`,
        [
          input.name.trim(),
          baseSlug,
          input.categoryId,
          input.shortDescription.trim(),
          input.description.trim(),
          input.mainImageUrl.trim(),
          input.moq.trim(),
          JSON.stringify(input.applications.map((a) => a.trim()).filter(Boolean)),
          input.datasheetUrl.trim(),
          input.isActive ? 1 : 0,
          input.isFeatured ? 1 : 0,
          productId,
        ],
      );
      if (!result.changes) throw new Error("Product no longer exists.");
    } else {
      productId = crypto.randomUUID();
      await db.run(
        `INSERT INTO products (
          id, slug, name, category_id, short_description, description, main_image_url,
          moq, applications_json, datasheet_url, is_active, is_featured
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          productId,
          baseSlug,
          input.name.trim(),
          input.categoryId,
          input.shortDescription.trim(),
          input.description.trim(),
          input.mainImageUrl.trim(),
          input.moq.trim(),
          JSON.stringify(input.applications.map((a) => a.trim()).filter(Boolean)),
          input.datasheetUrl.trim(),
          input.isActive ? 1 : 0,
          input.isFeatured ? 1 : 0,
        ],
      );
    }

    await db.run("DELETE FROM product_images WHERE product_id = ?", [productId]);
    for (const [idx, img] of input.additionalImages.entries()) {
      if (!img.imageUrl.trim()) continue;
      await db.run(
        "INSERT INTO product_images (id, product_id, image_url, alt_text, sort_order) VALUES (?, ?, ?, ?, ?)",
        [crypto.randomUUID(), productId, img.imageUrl.trim(), img.altText.trim(), idx],
      );
    }

    await db.run("DELETE FROM product_specifications WHERE product_id = ?", [productId]);
    for (const [idx, spec] of input.specifications.entries()) {
      if (!spec.specKey.trim() || !spec.specValue.trim()) continue;
      await db.run(
        "INSERT INTO product_specifications (id, product_id, spec_key, spec_value, unit, sort_order) VALUES (?, ?, ?, ?, ?, ?)",
        [
          crypto.randomUUID(),
          productId,
          spec.specKey.trim(),
          spec.specValue.trim(),
          spec.unit.trim(),
          idx,
        ],
      );
    }

    await db.run("DELETE FROM packaging_variants WHERE product_id = ?", [productId]);
    for (const pk of input.packagingVariants) {
      if (!pk.name.trim()) continue;
      await db.run(
        "INSERT INTO packaging_variants (id, product_id, name, pack_size, unit, material, notes, is_active) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        [
          pk.id ?? crypto.randomUUID(),
          productId,
          pk.name.trim(),
          pk.packSize.trim(),
          pk.unit.trim(),
          pk.material.trim(),
          pk.notes.trim(),
          pk.isActive === false ? 0 : 1,
        ],
      );
    }

    await recordAuditLog(
      db,
      actor,
      input.id ? "update_product" : "create_product",
      "product",
      productId,
      {
        name: input.name.trim(),
        isActive: input.isActive,
      },
    );
    return { id: productId, slug: baseSlug };
  });
}

export async function deleteAdminProduct(actor: StaffPrincipal, id: string) {
  if (isSupabaseConfigured()) return sbStore.sbDeleteAdminProduct(actor, id);
  return withB2BDb(async (db) => {
    const result = await db.run("DELETE FROM products WHERE id=?", [id]);
    if (result.changes) await recordAuditLog(db, actor, "delete_product", "product", id, {});
    return true;
  });
}

export async function toggleAdminProduct(
  actor: StaffPrincipal,
  input: {
    id: string;
    isActive?: boolean | undefined;
    isFeatured?: boolean | undefined;
    archived?: boolean | undefined;
  },
) {
  if (isSupabaseConfigured()) return sbStore.sbToggleAdminProduct(actor, input);
  return withB2BDb(async (db) => {
    const updates: string[] = ["updated_at = CURRENT_TIMESTAMP"];
    const params: (string | number | null)[] = [];
    if (input.isActive !== undefined) {
      updates.push("is_active = ?");
      params.push(input.isActive ? 1 : 0);
    }
    if (input.isFeatured !== undefined) {
      updates.push("is_featured = ?");
      params.push(input.isFeatured ? 1 : 0);
    }
    if (input.archived !== undefined) {
      updates.push(
        input.archived ? "archived_at = CURRENT_TIMESTAMP, is_active = 0" : "archived_at = NULL",
      );
    }
    params.push(input.id);
    await db.run(`UPDATE products SET ${updates.join(", ")} WHERE id = ?`, params);
    await recordAuditLog(db, actor, "toggle_product", "product", input.id, input);
  });
}

export async function saveAdminCategory(
  actor: StaffPrincipal,
  input: {
    id?: string | undefined;
    name: string;
    description: string;
    imageUrl: string;
    sortOrder: number;
    isActive: boolean;
  },
) {
  if (isSupabaseConfigured()) return sbStore.sbSaveAdminCategory(actor, input);
  return withB2BDb(async (db) => {
    const slug = slugify(input.name);
    if (!slug) throw new Error("Category name is required.");
    const id = input.id || crypto.randomUUID();
    if (input.id) {
      await db.run(
        "UPDATE product_categories SET name=?, slug=?, description=?, image_url=?, sort_order=?, is_active=?, updated_at=CURRENT_TIMESTAMP WHERE id=?",
        [
          input.name.trim(),
          slug,
          input.description.trim(),
          input.imageUrl.trim(),
          input.sortOrder,
          input.isActive ? 1 : 0,
          id,
        ],
      );
    } else {
      await db.run(
        "INSERT INTO product_categories (id, slug, name, description, image_url, sort_order, is_active) VALUES (?, ?, ?, ?, ?, ?, ?)",
        [
          id,
          slug,
          input.name.trim(),
          input.description.trim(),
          input.imageUrl.trim(),
          input.sortOrder,
          input.isActive ? 1 : 0,
        ],
      );
    }
    await recordAuditLog(
      db,
      actor,
      input.id ? "update_category" : "create_category",
      "category",
      id,
      { name: input.name },
    );
    return { id };
  });
}

export async function deleteAdminCategory(actor: StaffPrincipal, id: string) {
  if (isSupabaseConfigured()) return sbStore.sbDeleteAdminCategory(actor, id);
  return withB2BDb(async (db) => {
    const count = await db.get<{ n: number }>(
      "SELECT COUNT(*) AS n FROM products WHERE category_id = ?",
      [id],
    );
    if (Number(count?.n ?? 0) > 0) {
      throw new Error(
        "Reassign all products, including archived products, before removing this category.",
      );
    }
    await db.run("DELETE FROM product_categories WHERE id = ?", [id]);
    await recordAuditLog(db, actor, "delete_category", "category", id);
  });
}

export async function saveAdminPackagingVariant(
  actor: StaffPrincipal,
  input: {
    id?: string | undefined;
    productId: string;
    name: string;
    packSize: string;
    unit: string;
    material: string;
    notes: string;
    isActive: boolean;
  },
) {
  if (isSupabaseConfigured()) return sbStore.sbSaveAdminPackagingVariant(actor, input);
  return withB2BDb(async (db) => {
    const id = input.id || crypto.randomUUID();
    if (input.id) {
      await db.run(
        "UPDATE packaging_variants SET product_id=?, name=?, pack_size=?, unit=?, material=?, notes=?, is_active=?, updated_at=CURRENT_TIMESTAMP WHERE id=?",
        [
          input.productId,
          input.name.trim(),
          input.packSize.trim(),
          input.unit.trim(),
          input.material.trim(),
          input.notes.trim(),
          input.isActive ? 1 : 0,
          id,
        ],
      );
    } else {
      await db.run(
        "INSERT INTO packaging_variants (id, product_id, name, pack_size, unit, material, notes, is_active) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        [
          id,
          input.productId,
          input.name.trim(),
          input.packSize.trim(),
          input.unit.trim(),
          input.material.trim(),
          input.notes.trim(),
          input.isActive ? 1 : 0,
        ],
      );
    }
    await recordAuditLog(db, actor, "save_packaging_variant", "packaging_variant", id, {
      name: input.name,
    });
    return { id };
  });
}

export async function deleteAdminPackagingVariant(actor: StaffPrincipal, id: string) {
  if (isSupabaseConfigured()) return sbStore.sbDeleteAdminPackagingVariant(actor, id);
  return withB2BDb(async (db) => {
    await db.run("DELETE FROM packaging_variants WHERE id = ?", [id]);
    await recordAuditLog(db, actor, "delete_packaging_variant", "packaging_variant", id);
  });
}

// ============================================================================
// INVENTORY & DISPATCH
// ============================================================================

export async function getAdminInventory() {
  if (isSupabaseConfigured()) return sbStore.sbGetAdminInventory();
  const reservedLines = await getActiveReservedOrderLines();
  return withB2BDb(async (db) => {
    const [items, movements, business] = await Promise.all([
      db.all<{
        id: string;
        warehouse: string;
        product_id: string | null;
        product_name: string;
        item_type: "product" | "packaging";
        unit: string;
        quantity_milliunits: number;
        reorder_level_milliunits: number;
        notes: string;
        updated_at: string;
      }>("SELECT * FROM inventory ORDER BY warehouse ASC, item_type ASC, product_name ASC"),
      db.all<{
        id: string;
        warehouse: string;
        product_name: string;
        unit: string;
        delta_milliunits: number;
        movement_type: string;
        reference: string;
        notes: string;
        created_at: string;
      }>("SELECT * FROM stock_movements ORDER BY created_at DESC LIMIT 100"),
      readSetting<BusinessProfile>(db, "business_profile", DEFAULT_BUSINESS_PROFILE),
    ]);
    const appliedReservedByKey = new Map<string, number>();
    return {
      items: items.map((i) => {
        const quantity = i.quantity_milliunits / 1000;
        let reservedQuantity = 0;
        if (i.item_type === "product") {
          const key = `${i.product_name.trim().toLowerCase()}::${i.unit.trim().toLowerCase()}`;
          const already = appliedReservedByKey.get(key) ?? 0;
          const totalReserved = computeReservedQuantityForUnit(
            reservedLines,
            i.product_name,
            i.unit,
          );
          reservedQuantity = Math.max(0, Math.round((totalReserved - already) * 1000) / 1000);
          appliedReservedByKey.set(key, already + reservedQuantity);
        }
        const netAvailableQuantity = Math.max(
          0,
          Math.round((quantity - reservedQuantity) * 1000) / 1000,
        );
        return {
          ...i,
          quantity,
          reservedQuantity,
          netAvailableQuantity,
          reorderLevel: i.reorder_level_milliunits / 1000,
          isLowStock:
            i.reorder_level_milliunits > 0 &&
            netAvailableQuantity * 1000 <= i.reorder_level_milliunits,
        };
      }),
      movements: movements.map((m) => ({ ...m, delta: m.delta_milliunits / 1000 })),
      workflowNote: business.inventoryWorkflowNote,
    };
  });
}

export async function recordAdminStockMovement(
  actor: StaffPrincipal,
  input: {
    warehouse: string;
    productId?: string | null | undefined;
    productName: string;
    itemType: "product" | "packaging";
    unit: string;
    quantityDelta: number;
    movementType: "receipt" | "adjustment" | "dispatch" | "return";
    reorderLevel?: number | undefined;
    reference: string;
    notes: string;
  },
) {
  if (isSupabaseConfigured()) return sbStore.sbRecordStockMovement(actor, input);
  return withB2BDb(async (db) => {
    const deltaMilli = Math.round(input.quantityDelta * 1000);
    const reorderMilli =
      input.reorderLevel !== undefined ? Math.round(input.reorderLevel * 1000) : undefined;

    let inv = await db.get<{ id: string; quantity_milliunits: number }>(
      "SELECT id, quantity_milliunits FROM inventory WHERE warehouse=? AND product_name=? AND item_type=? AND unit=?",
      [input.warehouse.trim(), input.productName.trim(), input.itemType, input.unit.trim()],
    );

    if (!inv) {
      if (deltaMilli < 0) {
        throw new Error("Cannot deduct stock for an item that has zero balance in this warehouse.");
      }
      const id = crypto.randomUUID();
      await db.run(
        `INSERT INTO inventory (id, warehouse, product_id, product_name, item_type, unit, quantity_milliunits, reorder_level_milliunits, notes)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          id,
          input.warehouse.trim(),
          input.productId || null,
          input.productName.trim(),
          input.itemType,
          input.unit.trim(),
          deltaMilli,
          Math.max(0, reorderMilli ?? 0),
          input.notes.trim(),
        ],
      );
      inv = { id, quantity_milliunits: deltaMilli };
    } else {
      const nextBalance = inv.quantity_milliunits + deltaMilli;
      if (nextBalance < 0) {
        throw new Error(
          `Insufficient stock in ${input.warehouse}. Current balance is ${inv.quantity_milliunits / 1000} ${input.unit}.`,
        );
      }
      await db.run(
        `UPDATE inventory SET quantity_milliunits = ?, reorder_level_milliunits = COALESCE(?, reorder_level_milliunits), updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
        [nextBalance, reorderMilli ?? null, inv.id],
      );
    }

    await db.run(
      `INSERT INTO stock_movements (id, inventory_id, warehouse, product_name, unit, delta_milliunits, movement_type, reference, notes, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        crypto.randomUUID(),
        inv.id,
        input.warehouse.trim(),
        input.productName.trim(),
        input.unit.trim(),
        deltaMilli,
        input.movementType,
        input.reference.trim(),
        input.notes.trim(),
        actor.isOwnerKey ? null : actor.id,
      ],
    );

    await recordAuditLog(db, actor, "stock_movement", "inventory", inv.id, {
      warehouse: input.warehouse,
      productName: input.productName,
      delta: input.quantityDelta,
      movementType: input.movementType,
    });
  });
}

export async function listAdminDispatches() {
  if (isSupabaseConfigured()) return sbStore.sbListAdminDispatches();
  return withB2BDb(async (db) => {
    return db.all<{
      id: string;
      dispatch_number: string;
      order_id: string;
      order_number: string;
      customer_name: string;
      warehouse: string;
      transporter_name: string;
      vehicle_number: string;
      lr_number: string;
      dispatch_date: string;
      expected_arrival: string | null;
      delivery_confirmed_at: string | null;
      delivery_notes: string;
      document_url: string;
      status: DispatchStatus;
      created_at: string;
    }>(
      `SELECT d.*, o.order_number, c.business_name AS customer_name
       FROM dispatches d
       JOIN orders o ON o.id = d.order_id
       JOIN customers c ON c.id = o.customer_id
       ORDER BY d.created_at DESC`,
    );
  });
}

export async function saveAdminDispatch(
  actor: StaffPrincipal,
  input: {
    id?: string | undefined;
    orderId: string;
    warehouse: string;
    transporterName: string;
    vehicleNumber: string;
    lrNumber: string;
    dispatchDate: string;
    expectedArrival?: string | undefined;
    deliveryNotes: string;
    documentUrl: string;
    status: DispatchStatus;
    deductStock?: boolean | undefined;
  },
) {
  if (isSupabaseConfigured()) return sbStore.sbSaveAdminDispatch(actor, input);
  return withB2BDb(async (db) => {
    const order = await db.get<{ id: string; order_number: string }>(
      "SELECT id, order_number FROM orders WHERE id = ?",
      [input.orderId],
    );
    if (!order) throw new Error("Order not found.");

    const wh = input.warehouse.trim() || "Jaipur Main Mill";
    let dispatchId = input.id;
    if (dispatchId) {
      await db.run(
        `UPDATE dispatches SET
          warehouse=?, transporter_name=?, vehicle_number=?, lr_number=?, dispatch_date=?,
          expected_arrival=?, delivery_notes=?, document_url=?, status=?,
          delivery_confirmed_at = CASE WHEN ? = 'Delivered' THEN COALESCE(delivery_confirmed_at, CURRENT_TIMESTAMP) ELSE delivery_confirmed_at END,
          updated_at = CURRENT_TIMESTAMP
         WHERE id = ?`,
        [
          wh,
          input.transporterName.trim(),
          input.vehicleNumber.trim(),
          input.lrNumber.trim(),
          input.dispatchDate,
          input.expectedArrival || null,
          input.deliveryNotes.trim(),
          input.documentUrl.trim(),
          input.status,
          input.status,
          dispatchId,
        ],
      );
    } else {
      const business = await readSetting<BusinessProfile>(
        db,
        "business_profile",
        DEFAULT_BUSINESS_PROFILE,
      );
      dispatchId = crypto.randomUUID();
      const num = await nextSequenceNumber(db, "dispatch", business.dispatchPrefix || "PF-DSP");
      await db.run(
        `INSERT INTO dispatches (
          id, dispatch_number, order_id, warehouse, transporter_name, vehicle_number, lr_number,
          dispatch_date, expected_arrival, delivery_confirmed_at, delivery_notes, document_url, status, created_by
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          dispatchId,
          num,
          input.orderId,
          wh,
          input.transporterName.trim(),
          input.vehicleNumber.trim(),
          input.lrNumber.trim(),
          input.dispatchDate,
          input.expectedArrival || null,
          input.status === "Delivered" ? new Date().toISOString() : null,
          input.deliveryNotes.trim(),
          input.documentUrl.trim(),
          input.status,
          actor.isOwnerKey ? null : actor.id,
        ],
      );
    }

    if (input.status === "In Transit") {
      await db.run(
        "UPDATE orders SET status = 'Dispatched', updated_at = CURRENT_TIMESTAMP WHERE id = ?",
        [input.orderId],
      );
    } else if (input.status === "Delivered") {
      await db.run(
        "UPDATE orders SET status = 'Delivered', updated_at = CURRENT_TIMESTAMP WHERE id = ?",
        [input.orderId],
      );
    }

    // Deduct dispatched items from available stock AT MOST ONCE per order (prevent double-counting)
    let stockDeductedCount = 0;
    if (
      input.deductStock !== false &&
      (input.status === "In Transit" || input.status === "Delivered")
    ) {
      const existingMov = await db.get<{ n: number }>(
        "SELECT COUNT(*) AS n FROM stock_movements WHERE movement_type = 'dispatch' AND reference = ?",
        [order.order_number],
      );
      if (Number(existingMov?.n ?? 0) === 0) {
        const orderItems = await db.all<{ product_name: string; quantity: number; unit: string }>(
          "SELECT product_name, quantity, unit FROM order_items WHERE order_id = ?",
          [input.orderId],
        );
        for (const item of orderItems) {
          const deltaMilli = -Math.round(Math.abs(item.quantity) * 1000);
          const inv = await db.get<{ id: string; quantity_milliunits: number }>(
            "SELECT id, quantity_milliunits FROM inventory WHERE warehouse = ? AND product_name = ? AND item_type = 'product' AND unit = ?",
            [wh, item.product_name, item.unit],
          );
          if (inv && inv.quantity_milliunits + deltaMilli >= 0) {
            await db.run(
              "UPDATE inventory SET quantity_milliunits = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?",
              [inv.quantity_milliunits + deltaMilli, inv.id],
            );
            await db.run(
              `INSERT INTO stock_movements (id, inventory_id, warehouse, product_name, unit, delta_milliunits, movement_type, reference, notes, created_by)
               VALUES (?, ?, ?, ?, ?, ?, 'dispatch', ?, ?, ?)`,
              [
                crypto.randomUUID(),
                inv.id,
                wh,
                item.product_name,
                item.unit,
                deltaMilli,
                order.order_number,
                `Dispatched for order ${order.order_number}`,
                actor.isOwnerKey ? null : actor.id,
              ],
            );
            stockDeductedCount += 1;
          }
        }
      }
    }

    await recordAuditLog(
      db,
      actor,
      input.id ? "update_dispatch" : "create_dispatch",
      "dispatch",
      dispatchId,
      {
        orderNumber: order.order_number,
        status: input.status,
        lrNumber: input.lrNumber,
        stockDeductedCount,
      },
    );
    return { id: dispatchId, stockDeductedCount };
  }).then(async (res) => {
    const dispatchNote = [
      input.transporterName?.trim() ? `Transporter: ${input.transporterName.trim()}` : "",
      input.vehicleNumber?.trim() ? `Vehicle: ${input.vehicleNumber.trim()}` : "",
      input.lrNumber?.trim() ? `LR: ${input.lrNumber.trim()}` : "",
      input.expectedArrival?.trim() ? `Expected arrival: ${input.expectedArrival.trim()}` : "",
    ]
      .filter(Boolean)
      .join(" · ");
    if (input.status === "Scheduled") {
      await notifyOrderEvent(input.orderId, "delivery_scheduled", { note: dispatchNote });
    } else if (input.status === "In Transit") {
      await notifyOrderStatusTransition(input.orderId, "Dispatched", dispatchNote);
    } else if (input.status === "Delivered") {
      await notifyOrderStatusTransition(input.orderId, "Delivered", dispatchNote);
    }
    return res;
  });
}

// ============================================================================
// WEBSITE CMS, MEDIA, TESTIMONIALS, FAQS, SEO, DOCUMENTS
// ============================================================================

export async function getAdminCmsData() {
  if (isSupabaseConfigured()) return sbStore.sbGetAdminCmsData();
  return withB2BDb(async (db) => {
    const [homepage, rawPages, media, testimonials, faqs] = await Promise.all([
      readSetting<HomepageCms>(db, "homepage_cms", DEFAULT_HOMEPAGE_CMS),
      db.all<Parameters<typeof parsePageRow>[0]>("SELECT * FROM website_pages ORDER BY slug ASC"),
      db.all<MediaAssetRow>("SELECT * FROM media_assets ORDER BY created_at DESC"),
      db.all<TestimonialRow>("SELECT * FROM testimonials ORDER BY sort_order ASC, created_at DESC"),
      db.all<FaqRow>("SELECT * FROM faqs ORDER BY sort_order ASC, created_at ASC"),
    ]);
    return {
      homepage,
      pages: rawPages.map(parsePageRow),
      media,
      testimonials,
      faqs,
    };
  });
}

export async function saveAdminHomepage(actor: StaffPrincipal, homepage: HomepageCms) {
  if (isSupabaseConfigured()) return sbStore.sbSaveAdminHomepage(actor, homepage);
  return withB2BDb(async (db) => {
    await db.run(
      `INSERT INTO business_settings (setting_key, value_json, updated_by, updated_at)
       VALUES ('homepage_cms', ?, ?, CURRENT_TIMESTAMP)
       ON CONFLICT(setting_key) DO UPDATE SET value_json=excluded.value_json, updated_by=excluded.updated_by, updated_at=CURRENT_TIMESTAMP`,
      [JSON.stringify(homepage), actor.isOwnerKey ? null : actor.id],
    );
    await recordAuditLog(db, actor, "update_homepage_cms", "website_settings", "homepage_cms");
  });
}

export async function saveAdminWebsitePage(
  actor: StaffPrincipal,
  input: {
    slug: string;
    title: string;
    eyebrow: string;
    subtitle: string;
    sections: { heading: string; body: string }[];
    metaTitle: string;
    metaDescription: string;
    ogTitle: string;
    ogDescription: string;
    isPublished: boolean;
  },
) {
  if (isSupabaseConfigured()) return sbStore.sbSaveAdminWebsitePage(actor, input);
  return withB2BDb(async (db) => {
    await db.run(
      `UPDATE website_pages SET
        title=?, eyebrow=?, subtitle=?, content_json=?, meta_title=?, meta_description=?,
        og_title=?, og_description=?, is_published=?, updated_by=?, updated_at=CURRENT_TIMESTAMP
       WHERE slug=?`,
      [
        input.title.trim(),
        input.eyebrow.trim(),
        input.subtitle.trim(),
        JSON.stringify({ sections: input.sections }),
        input.metaTitle.trim(),
        input.metaDescription.trim(),
        input.ogTitle.trim(),
        input.ogDescription.trim(),
        input.isPublished ? 1 : 0,
        actor.isOwnerKey ? null : actor.id,
        input.slug,
      ],
    );
    await recordAuditLog(db, actor, "update_website_page", "website_page", input.slug, {
      title: input.title,
    });
  });
}

export async function deleteAdminMediaAsset(actor: StaffPrincipal, id: string) {
  if (isSupabaseConfigured()) return sbStore.sbDeleteMediaAsset(actor, id);
  const row = await withB2BDb(async (db) => {
    const asset = await db.get<{ url: string; file_name: string }>(
      "SELECT url, file_name FROM media_assets WHERE id = ?",
      [id],
    );
    if (!asset) throw new Error("Media asset not found.");
    await db.run("DELETE FROM media_assets WHERE id = ?", [id]);
    await recordAuditLog(db, actor, "delete_media", "media_asset", id, {
      fileName: asset.file_name,
    });
    return asset;
  });
  removeStoredFileIfLocal(row.url);
}

export async function saveAdminTestimonial(
  actor: StaffPrincipal,
  input: {
    id?: string | undefined;
    authorName: string;
    companyName: string;
    roleTitle: string;
    quote: string;
    isPublished: boolean;
    sortOrder: number;
  },
) {
  if (isSupabaseConfigured()) return sbStore.sbSaveTestimonial(actor, input);
  return withB2BDb(async (db) => {
    const id = input.id || crypto.randomUUID();
    if (input.id) {
      await db.run(
        "UPDATE testimonials SET author_name=?, company_name=?, role_title=?, quote=?, is_published=?, sort_order=?, updated_at=CURRENT_TIMESTAMP WHERE id=?",
        [
          input.authorName.trim(),
          input.companyName.trim(),
          input.roleTitle.trim(),
          input.quote.trim(),
          input.isPublished ? 1 : 0,
          input.sortOrder,
          id,
        ],
      );
    } else {
      await db.run(
        "INSERT INTO testimonials (id, author_name, company_name, role_title, quote, is_published, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?)",
        [
          id,
          input.authorName.trim(),
          input.companyName.trim(),
          input.roleTitle.trim(),
          input.quote.trim(),
          input.isPublished ? 1 : 0,
          input.sortOrder,
        ],
      );
    }
    await recordAuditLog(db, actor, "save_testimonial", "testimonial", id);
    return { id };
  });
}

export async function deleteAdminTestimonial(actor: StaffPrincipal, id: string) {
  if (isSupabaseConfigured()) return sbStore.sbDeleteTestimonial(actor, id);
  return withB2BDb(async (db) => {
    await db.run("DELETE FROM testimonials WHERE id = ?", [id]);
    await recordAuditLog(db, actor, "delete_testimonial", "testimonial", id);
  });
}

export async function saveAdminFaq(
  actor: StaffPrincipal,
  input: {
    id?: string | undefined;
    question: string;
    answer: string;
    category: string;
    isPublished: boolean;
    sortOrder: number;
  },
) {
  if (isSupabaseConfigured()) return sbStore.sbSaveFaq(actor, input);
  return withB2BDb(async (db) => {
    const id = input.id || crypto.randomUUID();
    if (input.id) {
      await db.run(
        "UPDATE faqs SET question=?, answer=?, category=?, is_published=?, sort_order=?, updated_at=CURRENT_TIMESTAMP WHERE id=?",
        [
          input.question.trim(),
          input.answer.trim(),
          input.category.trim() || "General",
          input.isPublished ? 1 : 0,
          input.sortOrder,
          id,
        ],
      );
    } else {
      await db.run(
        "INSERT INTO faqs (id, question, answer, category, is_published, sort_order) VALUES (?, ?, ?, ?, ?, ?)",
        [
          id,
          input.question.trim(),
          input.answer.trim(),
          input.category.trim() || "General",
          input.isPublished ? 1 : 0,
          input.sortOrder,
        ],
      );
    }
    await recordAuditLog(db, actor, "save_faq", "faq", id);
    return { id };
  });
}

export async function deleteAdminFaq(actor: StaffPrincipal, id: string) {
  if (isSupabaseConfigured()) return sbStore.sbDeleteFaq(actor, id);
  return withB2BDb(async (db) => {
    await db.run("DELETE FROM faqs WHERE id = ?", [id]);
    await recordAuditLog(db, actor, "delete_faq", "faq", id);
  });
}

export async function listAdminDocuments() {
  if (isSupabaseConfigured()) return sbStore.sbListAdminDocuments();
  return withB2BDb(async (db) => {
    return db.all<DocumentRow>(
      `SELECT d.*, p.name AS product_name
       FROM documents d LEFT JOIN products p ON p.id = d.product_id
       ORDER BY d.created_at DESC`,
    );
  });
}

export async function deleteAdminDocument(actor: StaffPrincipal, id: string) {
  if (isSupabaseConfigured()) return sbStore.sbDeleteAdminDocument(actor, id);
  const row = await withB2BDb(async (db) => {
    const doc = await db.get<{ file_url: string; title: string }>(
      "SELECT file_url, title FROM documents WHERE id = ?",
      [id],
    );
    if (!doc) throw new Error("Document not found.");
    await db.run("DELETE FROM documents WHERE id = ?", [id]);
    await recordAuditLog(db, actor, "delete_document", "document", id, { title: doc.title });
    return doc;
  });
  removeStoredFileIfLocal(row.file_url);
}

// ============================================================================
// REPORTS & ANALYTICS
// ============================================================================

export async function getAdminReports() {
  if (isSupabaseConfigured()) return sbStore.sbGetAdminReports();
  return withB2BDb(async (db) => {
    const [
      monthlyEnquiries,
      conversionSummary,
      salesByProduct,
      salesByCustomer,
      lostReasons,
      outstandingPayments,
      staffPerformance,
    ] = await Promise.all([
      db.all<{ month: string; total: number; won: number; lost: number }>(
        `SELECT strftime('%Y-%m', created_at) AS month,
           COUNT(*) AS total,
           SUM(CASE WHEN status = 'Won' THEN 1 ELSE 0 END) AS won,
           SUM(CASE WHEN status = 'Lost' THEN 1 ELSE 0 END) AS lost
         FROM enquiries GROUP BY month ORDER BY month DESC`,
      ),
      db.get<{ total: number; won: number; lost: number; open: number }>(
        `SELECT COUNT(*) AS total,
           SUM(CASE WHEN status = 'Won' THEN 1 ELSE 0 END) AS won,
           SUM(CASE WHEN status = 'Lost' THEN 1 ELSE 0 END) AS lost,
           SUM(CASE WHEN status NOT IN ('Won','Lost') THEN 1 ELSE 0 END) AS open
         FROM enquiries`,
      ),
      db.all<{
        product_name: string;
        order_count: number;
        total_quantity: number;
        total_paise: number;
      }>(
        `SELECT product_name, COUNT(DISTINCT order_id) AS order_count,
           SUM(quantity) AS total_quantity, SUM(line_total_paise) AS total_paise
         FROM order_items GROUP BY product_name ORDER BY total_paise DESC`,
      ),
      db.all<{
        business_name: string;
        order_count: number;
        total_paise: number;
        paid_paise: number;
      }>(
        `SELECT c.business_name, COUNT(o.id) AS order_count,
           COALESCE(SUM(o.total_paise), 0) AS total_paise,
           COALESCE(SUM(o.paid_paise), 0) AS paid_paise
         FROM customers c JOIN orders o ON o.customer_id = c.id
         GROUP BY c.id ORDER BY total_paise DESC`,
      ),
      db.all<{ lost_reason: string; count: number }>(
        `SELECT COALESCE(NULLIF(lost_reason, ''), 'Unspecified') AS lost_reason, COUNT(*) AS count
         FROM enquiries WHERE status = 'Lost' GROUP BY lost_reason ORDER BY count DESC`,
      ),
      db.all<{
        order_number: string;
        business_name: string;
        total_paise: number;
        paid_paise: number;
        outstanding_paise: number;
        payment_status: string;
        created_at: string;
      }>(
        `SELECT o.order_number, c.business_name, o.total_paise, o.paid_paise,
           (o.total_paise - o.paid_paise) AS outstanding_paise, o.payment_status, o.created_at
         FROM orders o JOIN customers c ON c.id = o.customer_id
         WHERE o.total_paise > o.paid_paise ORDER BY outstanding_paise DESC`,
      ),
      db.all<{
        full_name: string;
        email: string;
        assigned_enquiries: number;
        won_enquiries: number;
        quotations_created: number;
      }>(
        `SELECT p.full_name, p.email,
           (SELECT COUNT(*) FROM enquiries e WHERE e.assigned_to = p.id) AS assigned_enquiries,
           (SELECT COUNT(*) FROM enquiries e WHERE e.assigned_to = p.id AND e.status = 'Won') AS won_enquiries,
           (SELECT COUNT(*) FROM quotations q WHERE q.created_by = p.id) AS quotations_created
         FROM profiles p ORDER BY won_enquiries DESC, assigned_enquiries DESC`,
      ),
    ]);

    return {
      monthlyEnquiries,
      conversionSummary: {
        total: Number(conversionSummary?.total ?? 0),
        won: Number(conversionSummary?.won ?? 0),
        lost: Number(conversionSummary?.lost ?? 0),
        open: Number(conversionSummary?.open ?? 0),
        rate:
          Number(conversionSummary?.total ?? 0) > 0
            ? Number(
                (
                  (Number(conversionSummary?.won ?? 0) / Number(conversionSummary?.total ?? 0)) *
                  100
                ).toFixed(1),
              )
            : 0,
      },
      salesByProduct,
      salesByCustomer,
      lostReasons,
      outstandingPayments,
      staffPerformance,
    };
  });
}

// ============================================================================
// STAFF & PERMISSIONS, SETTINGS, AUDIT LOGS
// ============================================================================

export async function getAdminStaffAndRoles() {
  if (isSupabaseConfigured()) return sbStore.sbGetAdminStaffAndRoles();
  return withB2BDb(async (db) => {
    const [profiles, roles, permissions, rolePerms] = await Promise.all([
      db.all<{
        id: string;
        email: string;
        full_name: string;
        phone: string;
        role_id: string;
        role_name: string;
        is_active: number;
        last_login_at: string | null;
        created_at: string;
      }>(
        `SELECT p.id, p.email, p.full_name, p.phone, p.role_id, r.name AS role_name, p.is_active, p.last_login_at, p.created_at
         FROM profiles p JOIN roles r ON r.id = p.role_id ORDER BY p.created_at ASC`,
      ),
      db.all<{ id: string; name: string; description: string; is_system: number }>(
        "SELECT * FROM roles ORDER BY name ASC",
      ),
      db.all<{ id: string; code: string; module: string; description: string }>(
        "SELECT * FROM permissions ORDER BY module ASC, code ASC",
      ),
      db.all<{ role_id: string; permission_id: string }>("SELECT * FROM role_permissions"),
    ]);
    return { profiles, roles, permissions, rolePerms };
  });
}

export async function createAdminStaffMember(
  actor: StaffPrincipal,
  input: { fullName: string; email: string; phone: string; roleId: string; password: string },
) {
  if (isSupabaseConfigured()) return sbStore.sbCreateStaffMember(actor, input);
  const email = input.email.trim().toLowerCase();
  const passwordHash = await hashPassword(input.password);
  return withB2BDb(async (db) => {
    const exists = await db.get<{ id: string }>("SELECT id FROM profiles WHERE email = ?", [email]);
    if (exists) throw new Error("A staff account with this email already exists.");
    const id = crypto.randomUUID();
    await db.run(
      "INSERT INTO profiles (id, email, full_name, phone, role_id, password_hash, is_active) VALUES (?, ?, ?, ?, ?, ?, 1)",
      [id, email, input.fullName.trim(), input.phone.trim(), input.roleId, passwordHash],
    );
    await recordAuditLog(db, actor, "create_staff", "profile", id, { email, roleId: input.roleId });
    return { id };
  });
}

export async function updateAdminStaffMember(
  actor: StaffPrincipal,
  input: { id: string; fullName: string; phone: string; roleId: string; isActive: boolean },
) {
  if (isSupabaseConfigured()) return sbStore.sbUpdateStaffMember(actor, input);
  return withB2BDb(async (db) => {
    if (input.id === actor.id && !input.isActive) {
      throw new Error("You cannot disable your own active administrator account.");
    }
    if (input.id === actor.id && input.roleId !== actor.roleId) {
      throw new Error("Use another Super Admin account to change your own role.");
    }
    await db.run(
      "UPDATE profiles SET full_name=?, phone=?, role_id=?, is_active=?, updated_at=CURRENT_TIMESTAMP WHERE id=?",
      [input.fullName.trim(), input.phone.trim(), input.roleId, input.isActive ? 1 : 0, input.id],
    );
    if (!input.isActive) {
      await db.run("DELETE FROM staff_sessions WHERE profile_id = ?", [input.id]);
    }
    await recordAuditLog(db, actor, "update_staff", "profile", input.id, {
      roleId: input.roleId,
      isActive: input.isActive,
    });
  });
}

export async function resetAdminStaffPassword(
  actor: StaffPrincipal,
  staffId: string,
  newPassword: string,
) {
  if (isSupabaseConfigured()) return sbStore.sbResetStaffPassword(actor, staffId, newPassword);
  const hash = await hashPassword(newPassword);
  return withB2BDb(async (db) => {
    await db.run("UPDATE profiles SET password_hash=?, updated_at=CURRENT_TIMESTAMP WHERE id=?", [
      hash,
      staffId,
    ]);
    await db.run("DELETE FROM staff_sessions WHERE profile_id = ?", [staffId]);
    await recordAuditLog(db, actor, "reset_staff_password", "profile", staffId);
  });
}

export async function updateAdminRolePermissions(
  actor: StaffPrincipal,
  roleId: string,
  permissionIds: string[],
) {
  if (isSupabaseConfigured()) return sbStore.sbUpdateRolePermissions(actor, roleId, permissionIds);
  return withB2BDb(async (db) => {
    const role = await db.get<{ name: string }>("SELECT name FROM roles WHERE id = ?", [roleId]);
    if (!role) throw new Error("Role not found.");
    if (role.name === "Super Admin") {
      throw new Error("Super Admin permissions cannot be restricted.");
    }
    await db.run("DELETE FROM role_permissions WHERE role_id = ?", [roleId]);
    for (const permId of permissionIds) {
      await db.run(
        "INSERT OR IGNORE INTO role_permissions (role_id, permission_id) VALUES (?, ?)",
        [roleId, permId],
      );
    }
    await recordAuditLog(db, actor, "update_role_permissions", "role", roleId, {
      roleName: role.name,
      permissionCount: permissionIds.length,
    });
  });
}

export async function getAdminSettings() {
  if (isSupabaseConfigured()) return sbStore.sbGetAdminSettings();
  const supabaseStatus = await verifySupabaseConnection();
  return withB2BDb(async (db) => {
    const [business, integrations] = await Promise.all([
      readSetting<BusinessProfile>(db, "business_profile", DEFAULT_BUSINESS_PROFILE),
      readSetting<IntegrationsConfig>(db, "integrations", DEFAULT_INTEGRATIONS),
    ]);
    const providers = getNotificationProviderStatus();
    return {
      business,
      integrations,
      envStatus: {
        emailCredentialsPresent: providers.email.configured,
        whatsappCredentialsPresent: providers.whatsapp.configured,
        smsCredentialsPresent: providers.sms.configured,
        supabaseConfigured: supabaseStatus.configured,
        supabaseStatus,
      },
    };
  });
}

export async function saveAdminSettings(
  actor: StaffPrincipal,
  input: { business: BusinessProfile; integrations: IntegrationsConfig },
) {
  if (isSupabaseConfigured()) return sbStore.sbSaveAdminSettings(actor, input);
  return withB2BDb(async (db) => {
    for (const [key, val] of [
      ["business_profile", input.business],
      ["integrations", input.integrations],
    ] as const) {
      await db.run(
        `INSERT INTO business_settings (setting_key, value_json, updated_by, updated_at)
         VALUES (?, ?, ?, CURRENT_TIMESTAMP)
         ON CONFLICT(setting_key) DO UPDATE SET value_json=excluded.value_json, updated_by=excluded.updated_by, updated_at=CURRENT_TIMESTAMP`,
        [key, JSON.stringify(val), actor.isOwnerKey ? null : actor.id],
      );
    }
    await recordAuditLog(db, actor, "update_settings", "business_settings", "all");
  });
}

export async function getAdminAuditLogs() {
  if (isSupabaseConfigured()) return sbStore.sbGetAdminAuditLogs();
  const notificationLogs = await listRecentNotificationDeliveryLogs(100);
  return withB2BDb(async (db) => {
    const [auditLogs, loginHistory] = await Promise.all([
      db.all<{
        id: string;
        actor_email: string;
        action: string;
        entity_type: string;
        entity_id: string;
        details_json: string;
        created_at: string;
      }>("SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT 200"),
      db.all<{
        id: string;
        email: string;
        succeeded: number;
        reason: string;
        created_at: string;
      }>("SELECT * FROM login_history ORDER BY created_at DESC LIMIT 100"),
    ]);
    return { auditLogs, loginHistory, notificationLogs };
  });
}

export async function markAllNotificationsRead(actor: StaffPrincipal) {
  if (isSupabaseConfigured()) return sbStore.sbMarkNotificationsRead(actor);
  return withB2BDb(async (db) => {
    await db.run("UPDATE notifications SET is_read = 1 WHERE is_read = 0");
    await recordAuditLog(db, actor, "mark_notifications_read", "notification", "all");
  });
}

function mapSqlitePublicQuoteStatus(
  quotationStatus?: string | null,
  enquiryStatus?: string | null,
): sbStore.PublicQuoteSummary["status"] {
  if (quotationStatus === "Accepted" || enquiryStatus === "Won") return "accepted";
  if (quotationStatus === "Rejected" || quotationStatus === "Expired" || enquiryStatus === "Lost")
    return "rejected";
  if (enquiryStatus === "Negotiation") return "changes_requested";
  if (quotationStatus === "Sent" || enquiryStatus === "Quotation Sent") return "quoted";
  return "new";
}

export async function getPublicQuoteByRef(ref: string): Promise<sbStore.PublicQuoteSummary | null> {
  if (isSupabaseConfigured()) return sbStore.sbGetPublicQuoteByRef(ref);
  const clean = ref.trim();
  // Public links carry the record's random UUID; sequential reference codes are guessable.
  if (!isUuid(clean)) return null;

  return withB2BDb(async (db) => {
    let enquiry = await db.get<Record<string, unknown>>(
      "SELECT * FROM enquiries WHERE id = ? OR LOWER(enquiry_code) = LOWER(?) LIMIT 1",
      [clean, clean],
    );
    let allQuotes: Record<string, unknown>[] = [];
    let quotation: Record<string, unknown> | undefined;

    if (enquiry) {
      allQuotes = await db.all<Record<string, unknown>>(
        "SELECT * FROM quotations WHERE enquiry_id = ? AND status != 'Draft' ORDER BY rowid DESC",
        [String(enquiry["id"])],
      );
      quotation = allQuotes[0];
    } else {
      quotation = await db.get<Record<string, unknown>>(
        "SELECT * FROM quotations WHERE id = ? OR LOWER(quotation_number) = LOWER(?) LIMIT 1",
        [clean, clean],
      );
      if (!quotation) return null;
      allQuotes = [quotation];
      if (quotation["enquiry_id"]) {
        enquiry = await db.get<Record<string, unknown>>(
          "SELECT * FROM enquiries WHERE id = ? LIMIT 1",
          [String(quotation["enquiry_id"])],
        );
        if (enquiry) {
          allQuotes = await db.all<Record<string, unknown>>(
            "SELECT * FROM quotations WHERE enquiry_id = ? AND status != 'Draft' ORDER BY rowid DESC",
            [String(enquiry["id"])],
          );
        }
      }
    }

    const qItems = quotation
      ? await db.all<Record<string, unknown>>(
          "SELECT * FROM quotation_items WHERE quotation_id = ?",
          [String(quotation["id"])],
        )
      : [];
    const items: sbStore.PublicQuoteItemSummary[] = qItems.map((i) => ({
      productName: String(i["product_name"] ?? ""),
      packaging: String(i["packaging"] ?? ""),
      quantity: Number(i["quantity"] ?? 0),
      unit: String(i["unit"] ?? ""),
      unitPricePaise: Number(i["unit_price_paise"] ?? 0),
      gstRateBps: Number(i["gst_rate_bps"] ?? 0),
      lineTotalPaise: Number(i["line_total_paise"] ?? 0),
    }));

    let customerChangeNote = "";
    if (enquiry) {
      const notesRows = await db.all<{ note: string }>(
        "SELECT note FROM enquiry_notes WHERE enquiry_id = ? ORDER BY rowid DESC LIMIT 5",
        [String(enquiry["id"])],
      );
      const found = notesRows.find((n) => n.note.startsWith("[Customer Change Request]"));
      if (found) customerChangeNote = found.note.replace(/^\[Customer Change Request\]\s*/, "");
    }

    const history: sbStore.PublicQuoteHistoryEntry[] = allQuotes.map((q) => ({
      quotationNumber: String(q["quotation_number"] ?? ""),
      status: String(q["status"] ?? "Sent"),
      totalPaise: Number(q["total_paise"] ?? 0),
      createdAt: String(q["created_at"] ?? ""),
      notes: String(q["notes"] ?? ""),
    }));

    if (!enquiry && quotation) {
      const cust = await db.get<{ business_name: string; contact_person: string }>(
        "SELECT business_name, contact_person FROM customers WHERE id = ?",
        [String(quotation["customer_id"])],
      );
      const first = items[0];
      const subtotalPaise = Number(quotation["subtotal_paise"] ?? 0);
      const discountPaise = Number(quotation["discount_paise"] ?? 0);
      const taxPaise = Number(quotation["tax_paise"] ?? 0);
      const freightPaise = Number(quotation["freight_paise"] ?? 0);
      return {
        id: String(quotation["quotation_number"]),
        quotationNumber: String(quotation["quotation_number"]),
        company: cust?.business_name ?? "Customer",
        contactPerson: cust?.contact_person ?? "",
        deliveryLocation: "",
        packagingPreference: first?.packaging ?? "",
        product: first?.productName ?? "Prime Fresh Product",
        quantity: first ? `${first.quantity} ${first.unit}` : "Bulk",
        status: mapSqlitePublicQuoteStatus(String(quotation["status"]), null),
        unitPrice: Math.round(subtotalPaise - discountPaise) / 100,
        discountRupees: discountPaise / 100,
        gstRupees: taxPaise / 100,
        packagingCharge: 0,
        transportCharge: freightPaise / 100,
        total: Number(quotation["total_paise"] ?? 0) / 100,
        paymentTerms: String(quotation["payment_terms"] ?? ""),
        validityDate: (quotation["validity_date"] as string | null) ?? null,
        notes: String(quotation["notes"] ?? ""),
        customerChangeNote: "",
        items,
        history,
      };
    }

    if (!enquiry) return null;
    const subtotalPaise = quotation ? Number(quotation["subtotal_paise"] ?? 0) : 0;
    const discountPaise = quotation ? Number(quotation["discount_paise"] ?? 0) : 0;
    const taxPaise = quotation ? Number(quotation["tax_paise"] ?? 0) : 0;
    const freightPaise = quotation ? Number(quotation["freight_paise"] ?? 0) : 0;

    return {
      id: String(enquiry["enquiry_code"]),
      quotationNumber: quotation ? String(quotation["quotation_number"] ?? "") : null,
      company: String(enquiry["company_name"] || "Customer"),
      contactPerson: String(enquiry["full_name"] || ""),
      deliveryLocation: String(enquiry["delivery_location"] || ""),
      packagingPreference: String(enquiry["packaging_preference"] || ""),
      product: String(enquiry["product_name"] || "Yellow Mustard Oil"),
      quantity: `${enquiry["quantity"]} ${enquiry["unit"]}`,
      status: mapSqlitePublicQuoteStatus(
        quotation ? String(quotation["status"]) : null,
        String(enquiry["status"]),
      ),
      unitPrice: quotation ? Math.round(subtotalPaise - discountPaise) / 100 : 0,
      discountRupees: discountPaise / 100,
      gstRupees: taxPaise / 100,
      packagingCharge: 0,
      transportCharge: freightPaise / 100,
      total: quotation ? Number(quotation["total_paise"] ?? 0) / 100 : 0,
      paymentTerms: quotation ? String(quotation["payment_terms"] ?? "") : "",
      validityDate: quotation ? ((quotation["validity_date"] as string | null) ?? null) : null,
      notes: quotation ? String(quotation["notes"] ?? "") : String(enquiry["requirements"] ?? ""),
      customerChangeNote,
      items,
      history,
    };
  });
}

export async function respondToPublicQuote(
  ref: string,
  decision: "accepted" | "rejected" | "changes_requested",
  note = "",
): Promise<sbStore.PublicQuoteSummary> {
  if (isSupabaseConfigured()) return sbStore.sbRespondToPublicQuote(ref, decision, note);
  const clean = ref.trim();
  const cleanNote = note.trim();
  if (decision === "changes_requested" && cleanNote.length < 3) {
    throw new Error("Please describe the pricing or packaging changes you are requesting.");
  }

  if (!isUuid(clean)) {
    throw new Error("No active sent quotation was found for this reference.");
  }

  await withB2BDb(async (db) => {
    let quotationId: string | null = null;
    let quotationNumber = "";
    let enquiryId: string | null = null;
    let companyName = "Customer";
    let refLabel = clean;

    const enq = await db.get<{ id: string; enquiry_code: string; company_name: string }>(
      "SELECT id, enquiry_code, company_name FROM enquiries WHERE id = ? OR LOWER(enquiry_code) = LOWER(?) LIMIT 1",
      [clean, clean],
    );
    if (enq) {
      enquiryId = enq.id;
      companyName = enq.company_name || "Customer";
      refLabel = enq.enquiry_code;
      const activeQ = await db.get<{ id: string; quotation_number: string }>(
        "SELECT id, quotation_number FROM quotations WHERE enquiry_id = ? AND status = 'Sent' ORDER BY rowid DESC LIMIT 1",
        [enquiryId],
      );
      if (activeQ) {
        quotationId = activeQ.id;
        quotationNumber = activeQ.quotation_number;
      }
    } else {
      const qt = await db.get<{
        id: string;
        quotation_number: string;
        enquiry_id: string | null;
        status: string;
      }>(
        "SELECT id, quotation_number, enquiry_id, status FROM quotations WHERE id = ? OR LOWER(quotation_number) = LOWER(?) LIMIT 1",
        [clean, clean],
      );
      if (qt) {
        if (qt.status !== "Sent") {
          throw new Error("This quotation is no longer awaiting a response.");
        }
        quotationId = qt.id;
        quotationNumber = qt.quotation_number;
        enquiryId = qt.enquiry_id;
        refLabel = qt.quotation_number;
      }
    }

    if (!quotationId) {
      throw new Error("No active sent quotation was found for this reference.");
    }

    if (decision === "changes_requested") {
      if (enquiryId) {
        await db.run(
          "UPDATE enquiries SET status = 'Negotiation', updated_at = CURRENT_TIMESTAMP WHERE id = ?",
          [enquiryId],
        );
        await db.run(
          "INSERT INTO enquiry_notes (id, enquiry_id, author_id, author_name, note) VALUES (?, ?, NULL, ?, ?)",
          [
            crypto.randomUUID(),
            enquiryId,
            `${companyName} (Customer)`,
            `[Customer Change Request] ${quotationNumber ? `(${quotationNumber}) ` : ""}${cleanNote}`,
          ],
        );
      }
      await db.run(
        "INSERT INTO notifications (id, title, body, kind, entity_type, entity_id) VALUES (?, ?, ?, 'quotation', 'quotation', ?)",
        [
          crypto.randomUUID(),
          `Changes Requested on Quotation — ${refLabel}`,
          `${companyName} requested changes: ${cleanNote}`,
          quotationId,
        ],
      );
    } else {
      const nextQtStatus = decision === "accepted" ? "Accepted" : "Rejected";
      const nextEnqStatus = decision === "accepted" ? "Won" : "Lost";
      await db.run(
        "UPDATE quotations SET status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?",
        [nextQtStatus, quotationId],
      );
      if (enquiryId) {
        await db.run(
          "UPDATE enquiries SET status = ?, lost_reason = CASE WHEN ? = 'rejected' AND ? != '' THEN ? ELSE lost_reason END, updated_at = CURRENT_TIMESTAMP WHERE id = ?",
          [nextEnqStatus, decision, cleanNote, cleanNote, enquiryId],
        );
        if (cleanNote) {
          await db.run(
            "INSERT INTO enquiry_notes (id, enquiry_id, author_id, author_name, note) VALUES (?, ?, NULL, ?, ?)",
            [
              crypto.randomUUID(),
              enquiryId,
              `${companyName} (Customer)`,
              `[Customer ${nextQtStatus}] ${cleanNote}`,
            ],
          );
        }
      }
      await db.run(
        "INSERT INTO notifications (id, title, body, kind, entity_type, entity_id) VALUES (?, ?, ?, 'quotation', 'quotation', ?)",
        [
          crypto.randomUUID(),
          `Quotation ${nextQtStatus} — ${refLabel}`,
          `${companyName} ${decision} quotation ${quotationNumber || refLabel}.`,
          quotationId,
        ],
      );
    }
  });

  const updated = await getPublicQuoteByRef(clean);
  if (!updated) throw new Error("Could not load updated quotation.");
  return updated;
}
