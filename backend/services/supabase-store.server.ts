import { escapeLikePattern, toSafeSearchTerm } from "@backend/utils/query";
import { publicBusiness } from "@backend/utils/business";
import {
  DEFAULT_BUSINESS_PROFILE,
  DEFAULT_HOMEPAGE_CMS,
  DEFAULT_INTEGRATIONS,
  STOREFRONT_FAQS,
  slugify,
} from "@backend/config/database.server";
import { getSupabaseAdmin, verifySupabaseConnection } from "@backend/config/supabase.server";
import { sbRecordAuditLog } from "@backend/services/supabase-auth.server";
import { generateQuotationPdfBytes } from "@backend/services/pdf.server";
import {
  dispatchAdminNewActivityAlert,
  dispatchCustomerAccountEmail,
  getNotificationProviderStatus,
  listRecentNotificationDeliveryLogs,
} from "@backend/services/notifications.server";
import { sbRemoveStorageObject } from "@backend/services/supabase-uploads.server";
import {
  getActiveReservedOrderLines,
  getPricingLogisticsConfig,
  getPublicStockAvailability,
} from "@backend/services/pricing-logistics.server";
import { computeReservedQuantityForUnit } from "@backend/models/pricing";
import {
  getBulkOrderWorkflowMap,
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

function boolNum(v: unknown): number {
  return v ? 1 : 0;
}

async function readSetting<T>(key: string, fallback: T): Promise<T> {
  const sb = getSupabaseAdmin();
  const { data } = await sb
    .from("business_settings")
    .select("value_json")
    .eq("setting_key", key)
    .maybeSingle();
  if (!data?.value_json) return fallback;
  return { ...fallback, ...(data.value_json as Partial<T>) };
}

async function nextSequence(seqKey: string, prefix: string): Promise<string> {
  const sb = getSupabaseAdmin();
  const { data, error } = await sb.rpc("next_sequence_number", {
    p_seq_key: seqKey,
    p_prefix: prefix,
  });
  if (!error && typeof data === "string") return data;
  // Fallback if RPC not created yet
  const year = new Date().getFullYear();
  return `${prefix}-${year}-${String(Math.floor(1000 + Math.random() * 9000))}`;
}

async function hydrateProducts(onlyActive: boolean, slugFilter?: string): Promise<ProductDetail[]> {
  const sb = getSupabaseAdmin();
  let query = sb
    .from("products")
    .select("*, product_categories(name, slug, sort_order)")
    .order("is_featured", { ascending: false })
    .order("name", { ascending: true });

  if (onlyActive) {
    query = query.eq("is_active", true).is("archived_at", null);
  }
  if (slugFilter) {
    query = query.eq("slug", slugFilter);
  }

  const [{ data: prodRows, error }, { data: imgs }, { data: packs }, { data: specs }] =
    await Promise.all([
      query,
      sb.from("product_images").select("*").order("sort_order", { ascending: true }),
      sb.from("packaging_variants").select("*").order("created_at", { ascending: true }),
      sb.from("product_specifications").select("*").order("sort_order", { ascending: true }),
    ]);

  if (error) throw new Error(`Supabase products query failed: ${error.message}`);
  const rows = (prodRows ?? []) as Record<string, unknown>[];
  const images = (imgs ?? []) as ProductImageRow[];
  const packaging = ((packs ?? []) as Record<string, unknown>[]).map((p) => ({
    ...p,
    is_active: boolNum(p["is_active"]),
  })) as PackagingVariantRow[];
  const specifications = (specs ?? []) as ProductSpecRow[];

  return rows.map((row) => {
    const catRel = row["product_categories"] as
      { name?: string; slug?: string } | { name?: string; slug?: string }[] | null;
    const cat = Array.isArray(catRel) ? catRel[0] : catRel;
    const apps = Array.isArray(row["applications"])
      ? (row["applications"] as unknown[]).map(String).filter(Boolean)
      : [];
    const id = String(row["id"]);
    return {
      id,
      slug: String(row["slug"]),
      name: String(row["name"]),
      category_id: String(row["category_id"]),
      category_name: cat?.name ?? "",
      category_slug: cat?.slug ?? "",
      short_description: String(row["short_description"] ?? ""),
      description: String(row["description"] ?? ""),
      main_image_url: String(row["main_image_url"] ?? ""),
      moq: String(row["moq"] ?? ""),
      applications: apps,
      datasheet_url: String(row["datasheet_url"] ?? ""),
      is_active: boolNum(row["is_active"]),
      is_featured: boolNum(row["is_featured"]),
      archived_at: (row["archived_at"] as string | null) ?? null,
      created_at: String(row["created_at"] ?? ""),
      updated_at: String(row["updated_at"] ?? ""),
      images: images.filter((i) => i.product_id === id),
      packaging: packaging.filter((pk) => pk.product_id === id),
      specifications: specifications.filter((s) => s.product_id === id),
    };
  });
}

function mapPageRow(row: Record<string, unknown>): WebsitePageRow {
  const content = (row["content_json"] ?? {}) as { sections?: { heading: string; body: string }[] };
  return {
    id: String(row["id"]),
    slug: String(row["slug"]),
    title: String(row["title"]),
    eyebrow: String(row["eyebrow"] ?? ""),
    subtitle: String(row["subtitle"] ?? ""),
    sections: Array.isArray(content.sections) ? content.sections : [],
    meta_title: String(row["meta_title"] ?? ""),
    meta_description: String(row["meta_description"] ?? ""),
    og_title: String(row["og_title"] ?? ""),
    og_description: String(row["og_description"] ?? ""),
    is_published: boolNum(row["is_published"]),
    updated_at: String(row["updated_at"] ?? ""),
  };
}

// ============================================================================
// PUBLIC WEBSITE
// ============================================================================

export async function sbGetPublicContact() {
  const [business, integrations] = await Promise.all([
    readSetting<BusinessProfile>("business_profile", DEFAULT_BUSINESS_PROFILE),
    readSetting<IntegrationsConfig>("integrations", DEFAULT_INTEGRATIONS),
  ]);
  return publicBusiness(business, integrations.maps.searchUrl);
}

async function readStorefrontFaqs() {
  const sb = getSupabaseAdmin();
  const published = await sb
    .from("faqs")
    .select("*")
    .eq("is_published", true)
    .order("sort_order", { ascending: true });
  if (published.error) return [];
  if (published.data.length) {
    return published.data.map((f) => ({ ...f, is_published: boolNum(f.is_published) })) as FaqRow[];
  }

  // Keep the original copy only until the first import. A draft or an empty
  // post-import table means the admin deliberately has no published FAQs.
  const [marker, existing] = await Promise.all([
    sb
      .from("business_settings")
      .select("setting_key")
      .eq("setting_key", "storefront_faq_import_v1"),
    sb.from("faqs").select("id").limit(1),
  ]);
  return marker.data?.length === 0 && existing.data?.length === 0 ? STOREFRONT_FAQS : [];
}

export async function sbGetPublicSiteData() {
  const sb = getSupabaseAdmin();
  const [
    business,
    homepage,
    integrations,
    pricingLogistics,
    stockAvailability,
    catRes,
    products,
    testRes,
    faqs,
    docRes,
  ] = await Promise.all([
    readSetting<BusinessProfile>("business_profile", DEFAULT_BUSINESS_PROFILE),
    readSetting<HomepageCms>("homepage_cms", DEFAULT_HOMEPAGE_CMS),
    readSetting<IntegrationsConfig>("integrations", DEFAULT_INTEGRATIONS),
    getPricingLogisticsConfig(),
    getPublicStockAvailability(),
    sb
      .from("product_categories")
      .select("*")
      .eq("is_active", true)
      .order("sort_order", { ascending: true }),
    hydrateProducts(true),
    sb
      .from("testimonials")
      .select("*")
      .eq("is_published", true)
      .order("sort_order", { ascending: true }),
    readStorefrontFaqs(),
    sb
      .from("documents")
      .select("*")
      .eq("is_confidential", false)
      .order("created_at", { ascending: false }),
  ]);

  const categories: ProductCategoryRow[] = ((catRes.data ?? []) as Record<string, unknown>[]).map(
    (c) => ({
      id: String(c["id"]),
      slug: String(c["slug"]),
      name: String(c["name"]),
      description: String(c["description"] ?? ""),
      image_url: String(c["image_url"] ?? ""),
      sort_order: Number(c["sort_order"] ?? 0),
      is_active: boolNum(c["is_active"]),
      product_count: products.filter((p) => p.category_id === String(c["id"])).length,
    }),
  );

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
    testimonials: ((testRes.data ?? []) as Record<string, unknown>[]).map((t) => ({
      ...t,
      is_published: boolNum(t["is_published"]),
    })) as TestimonialRow[],
    faqs,
    publicDocuments: ((docRes.data ?? []) as Record<string, unknown>[]).map((d) => ({
      ...d,
      is_confidential: boolNum(d["is_confidential"]),
    })) as DocumentRow[],
  };
}

export async function sbGetPublicProductDetail(slug: string) {
  const [business, found] = await Promise.all([
    readSetting<BusinessProfile>("business_profile", DEFAULT_BUSINESS_PROFILE),
    hydrateProducts(true, slug),
  ]);
  const product = found[0] ?? null;
  if (!product) return null;
  const all = await hydrateProducts(true);
  const related = all
    .filter((p) => p.category_id === product.category_id && p.id !== product.id)
    .slice(0, 4);
  return { business, product, related };
}

export async function sbGetPublicCmsPage(slug: string) {
  const sb = getSupabaseAdmin();
  const [business, integrations, pageRes, docRes] = await Promise.all([
    readSetting<BusinessProfile>("business_profile", DEFAULT_BUSINESS_PROFILE),
    readSetting<IntegrationsConfig>("integrations", DEFAULT_INTEGRATIONS),
    sb.from("website_pages").select("*").eq("slug", slug).eq("is_published", true).maybeSingle(),
    slug === "quality"
      ? sb
          .from("documents")
          .select("*")
          .eq("is_confidential", false)
          .order("created_at", { ascending: false })
      : Promise.resolve({ data: [] }),
  ]);

  return {
    business,
    maps: integrations.maps,
    page: pageRes.data ? mapPageRow(pageRes.data as Record<string, unknown>) : null,
    publicDocuments: ((docRes.data ?? []) as Record<string, unknown>[]).map((d) => ({
      ...d,
      is_confidential: boolNum(d["is_confidential"]),
    })) as DocumentRow[],
  };
}

export async function sbSubmitPublicEnquiry(input: PublicEnquiryInput) {
  if (input.websiteHoneypot && input.websiteHoneypot.trim().length > 0) {
    throw new Error("Unable to process submission.");
  }

  const sb = getSupabaseAdmin();
  const { data: existing } = await sb
    .from("enquiries")
    .select("id, enquiry_code")
    .eq("request_id", input.requestId)
    .maybeSingle();
  if (existing) {
    return {
      enquiryId: existing.id as string,
      enquiryCode: existing.enquiry_code as string,
      duplicate: true,
      emailNotified: false,
    };
  }

  const [business, integrations] = await Promise.all([
    readSetting<BusinessProfile>("business_profile", DEFAULT_BUSINESS_PROFILE),
    readSetting<IntegrationsConfig>("integrations", DEFAULT_INTEGRATIONS),
  ]);

  let productId: string | null = input.productId || null;
  if (!productId) {
    const { data: prod } = await sb
      .from("products")
      .select("id")
      .ilike("name", escapeLikePattern(input.productName))
      .limit(1)
      .maybeSingle();
    productId = (prod?.id as string | undefined) ?? null;
  }

  const reqType: EnquiryRequestType = input.requestType ?? "rfq";
  const prefix = reqType === "direct_order" ? "PF-WOR" : business.enquiryPrefix || "PF-ENQ";
  const enquiryCode = await nextSequence(
    reqType === "direct_order" ? "direct_order" : "enquiry",
    prefix,
  );

  const { data: inserted, error } = await sb
    .from("enquiries")
    .insert({
      enquiry_code: enquiryCode,
      request_id: input.requestId,
      request_type: reqType,
      full_name: input.fullName,
      company_name: input.companyName,
      email: input.email,
      phone: input.phone,
      gstin: input.gstin,
      buyer_category: input.buyerCategory,
      product_id: productId,
      product_name: input.productName,
      quantity: input.quantity,
      unit: input.unit,
      packaging_preference: input.packagingPreference,
      delivery_location: input.deliveryLocation,
      requirements: input.requirements,
      source: reqType === "direct_order" ? "Website Direct Order" : "Website RFQ",
      status: "New",
    })
    .select("id")
    .single();

  if (error || !inserted) throw new Error(error?.message || "Failed to save enquiry.");

  const deliverySuffix =
    input.deliveryLocation && !/^to be confirmed$/i.test(input.deliveryLocation.trim())
      ? ` · Delivery: ${input.deliveryLocation}`
      : "";

  await sb.from("notifications").insert({
    title:
      reqType === "direct_order"
        ? `New Direct Order ${enquiryCode} — ${input.companyName}`
        : `New Enquiry ${enquiryCode} — ${input.companyName}`,
    body: `${input.productName} (${input.quantity} ${input.unit})${deliverySuffix}`,
    kind: reqType === "direct_order" ? "order_request" : "enquiry",
    entity_type: "enquiry",
    entity_id: inserted.id,
  });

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

  if (input.email?.trim()) {
    try {
      await dispatchCustomerAccountEmail({
        customerId: null,
        businessName: input.companyName,
        email: input.email,
        phone: input.phone,
        eventType: "enquiry_received",
        referenceCode: enquiryCode,
        note: `Product: ${input.productName} (${input.quantity} ${input.unit})${deliverySuffix}`,
      });
    } catch {
      // Non-blocking customer enquiry confirmation email
    }
  }

  return {
    enquiryId: inserted.id as string,
    enquiryCode,
    duplicate: false,
    emailNotified: adminAlert.emailDelivered,
  };
}

// ============================================================================
// ADMIN DASHBOARD
// ============================================================================

export async function sbGetAdminDashboard() {
  const sb = getSupabaseAdmin();
  const [enqRes, quoteRes, orderRes, custRes, fuRes, auditRes, notifRes] = await Promise.all([
    sb
      .from("enquiries")
      .select(
        "id, enquiry_code, company_name, full_name, product_name, quantity, unit, status, request_type, created_at",
      )
      .order("created_at", { ascending: false }),
    sb.from("quotations").select("id, status"),
    sb.from("orders").select("id, status, total_paise, created_at"),
    sb.from("customers").select("id", { count: "exact", head: true }).is("archived_at", null),
    sb
      .from("follow_ups")
      .select(
        "id, enquiry_id, scheduled_at, summary, enquiries(enquiry_code, company_name), profiles(full_name)",
      )
      .eq("status", "Pending")
      .order("scheduled_at", { ascending: true })
      .limit(8),
    sb.from("audit_logs").select("*").order("created_at", { ascending: false }).limit(10),
    sb.from("notifications").select("*").order("created_at", { ascending: false }).limit(15),
  ]);

  const enquiries = (enqRes.data ?? []) as {
    id: string;
    enquiry_code: string;
    company_name: string;
    full_name: string;
    product_name: string;
    quantity: number;
    unit: string;
    status: EnquiryStatus;
    created_at: string;
  }[];
  const quotes = (quoteRes.data ?? []) as { id: string; status: string }[];
  const orders = (orderRes.data ?? []) as {
    id: string;
    status: string;
    total_paise: number;
    created_at: string;
  }[];

  const totalEnquiries = enquiries.length;
  const wonEnquiries = enquiries.filter((e) => e.status === "Won").length;
  const conversionRate =
    totalEnquiries > 0 ? Number(((wonEnquiries / totalEnquiries) * 100).toFixed(1)) : 0;

  const monthEnqMap = new Map<string, number>();
  const prodMap = new Map<string, number>();
  const stageMap = new Map<string, number>();
  for (const e of enquiries) {
    const m = e.created_at.slice(0, 7);
    monthEnqMap.set(m, (monthEnqMap.get(m) ?? 0) + 1);
    prodMap.set(e.product_name, (prodMap.get(e.product_name) ?? 0) + 1);
    stageMap.set(e.status, (stageMap.get(e.status) ?? 0) + 1);
  }

  const monthOrdMap = new Map<string, { orders: number; salesPaise: number }>();
  for (const o of orders) {
    const m = o.created_at.slice(0, 7);
    const cur = monthOrdMap.get(m) ?? { orders: 0, salesPaise: 0 };
    cur.orders += 1;
    cur.salesPaise += Number(o.total_paise ?? 0);
    monthOrdMap.set(m, cur);
  }

  const notifications = ((notifRes.data ?? []) as Record<string, unknown>[]).map((n) => ({
    id: String(n["id"]),
    title: String(n["title"]),
    body: String(n["body"] ?? ""),
    kind: String(n["kind"] ?? "info"),
    entity_type: String(n["entity_type"] ?? ""),
    entity_id: String(n["entity_id"] ?? ""),
    is_read: boolNum(n["is_read"]),
    created_at: String(n["created_at"]),
  }));

  return {
    metrics: {
      totalEnquiries,
      newEnquiries: enquiries.filter((e) => e.status === "New").length,
      pendingQuotations: quotes.filter((q) => q.status === "Draft" || q.status === "Sent").length,
      confirmedOrders: orders.filter((o) => o.status !== "Pending").length,
      ordersAwaitingDispatch: orders.filter((o) =>
        ["Confirmed", "Processing", "Ready for Dispatch"].includes(o.status),
      ).length,
      totalCustomers: custRes.count ?? 0,
      salesRecordedPaise: orders.reduce((s, o) => s + Number(o.total_paise ?? 0), 0),
      conversionRate,
    },
    charts: {
      monthlyEnquiries: [...monthEnqMap.entries()]
        .sort(([a], [b]) => a.localeCompare(b))
        .slice(-12)
        .map(([month, count]) => ({ month, count })),
      monthlyOrders: [...monthOrdMap.entries()]
        .sort(([a], [b]) => a.localeCompare(b))
        .slice(-12)
        .map(([month, v]) => ({
          month,
          orders: v.orders,
          salesRupees: Math.round(v.salesPaise / 100),
        })),
      topProducts: [...prodMap.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 6)
        .map(([product_name, count]) => ({ product_name, count })),
      conversionStages: [...stageMap.entries()].map(([status, count]) => ({ status, count })),
    },
    recentEnquiries: enquiries.slice(0, 6),
    pendingFollowUps: ((fuRes.data ?? []) as Record<string, unknown>[]).map((f) => {
      const enq = f["enquiries"] as { enquiry_code?: string; company_name?: string } | null;
      const prof = f["profiles"] as { full_name?: string } | null;
      return {
        id: String(f["id"]),
        enquiry_id: String(f["enquiry_id"]),
        enquiry_code: enq?.enquiry_code ?? "",
        company_name: enq?.company_name ?? "",
        scheduled_at: String(f["scheduled_at"]),
        summary: String(f["summary"]),
        assigned_name: prof?.full_name ?? null,
      };
    }),
    recentActivity: (auditRes.data ?? []) as {
      id: string;
      actor_email: string;
      action: string;
      entity_type: string;
      entity_id: string;
      created_at: string;
    }[],
    notifications,
    unreadNotifications: notifications.filter((n) => !n.is_read).length,
  };
}

// ============================================================================
// ENQUIRIES / RFQS & DIRECT WHOLESALE ORDER REQUESTS
// ============================================================================

export async function sbListAdminEnquiries(filters: {
  search?: string | undefined;
  status?: string | undefined;
  assignedTo?: string | undefined;
  sortBy?: "newest" | "oldest" | "company" | "quantity" | undefined;
  page?: number | undefined;
  pageSize?: number | undefined;
}) {
  const sb = getSupabaseAdmin();
  const pageSize = Math.min(Math.max(filters.pageSize ?? 20, 5), 100);
  const page = Math.max(filters.page ?? 1, 1);

  let q = sb.from("enquiries").select("*, profiles(full_name)", { count: "exact" });

  if (filters.status && filters.status !== "All") q = q.eq("status", filters.status);
  if (filters.assignedTo && filters.assignedTo !== "All") {
    if (filters.assignedTo === "Unassigned") q = q.is("assigned_to", null);
    else q = q.eq("assigned_to", filters.assignedTo);
  }
  if (filters.search?.trim()) {
    const s = toSafeSearchTerm(filters.search);
    q = q.or(
      `enquiry_code.ilike.%${s}%,company_name.ilike.%${s}%,full_name.ilike.%${s}%,product_name.ilike.%${s}%,delivery_location.ilike.%${s}%,phone.ilike.%${s}%,email.ilike.%${s}%`,
    );
  }

  if (filters.sortBy === "oldest") q = q.order("created_at", { ascending: true });
  else if (filters.sortBy === "company") q = q.order("company_name", { ascending: true });
  else if (filters.sortBy === "quantity") q = q.order("quantity", { ascending: false });
  else q = q.order("created_at", { ascending: false });

  const from = (page - 1) * pageSize;
  const [{ data, count, error }, { data: staffData }] = await Promise.all([
    q.range(from, from + pageSize - 1),
    sb.from("profiles").select("id, full_name, email").eq("is_active", true).order("full_name"),
  ]);
  if (error) throw new Error(error.message);

  const rows = ((data ?? []) as Record<string, unknown>[]).map((r) => {
    const prof = r["profiles"] as { full_name?: string } | null;
    return {
      id: String(r["id"]),
      enquiry_code: String(r["enquiry_code"]),
      request_type: String(r["request_type"] ?? "rfq") as EnquiryRequestType,
      full_name: String(r["full_name"]),
      company_name: String(r["company_name"] ?? ""),
      email: String(r["email"] ?? ""),
      phone: String(r["phone"]),
      gstin: String(r["gstin"] ?? ""),
      buyer_category: String(r["buyer_category"] ?? ""),
      product_id: (r["product_id"] as string | null) ?? null,
      product_name: String(r["product_name"]),
      quantity: Number(r["quantity"]),
      unit: String(r["unit"]),
      packaging_preference: String(r["packaging_preference"] ?? ""),
      delivery_location: String(r["delivery_location"]),
      requirements: String(r["requirements"] ?? ""),
      source: String(r["source"] ?? "Website"),
      status: r["status"] as EnquiryStatus,
      lost_reason: String(r["lost_reason"] ?? ""),
      assigned_to: (r["assigned_to"] as string | null) ?? null,
      assigned_name: prof?.full_name ?? null,
      customer_id: (r["customer_id"] as string | null) ?? null,
      next_follow_up_at: (r["next_follow_up_at"] as string | null) ?? null,
      created_at: String(r["created_at"]),
      updated_at: String(r["updated_at"]),
      notes_count: 0,
      quotations_count: 0,
    };
  });

  return {
    rows,
    total: count ?? rows.length,
    page,
    pageSize,
    staffOptions: (staffData ?? []) as { id: string; full_name: string; email: string }[],
  };
}

export async function sbGetAdminEnquiryDetail(id: string) {
  const sb = getSupabaseAdmin();
  const [enqRes, notesRes, fuRes, quotesRes] = await Promise.all([
    sb.from("enquiries").select("*, profiles(full_name)").eq("id", id).single(),
    sb
      .from("enquiry_notes")
      .select("id, author_name, note, created_at")
      .eq("enquiry_id", id)
      .order("created_at", { ascending: false }),
    sb
      .from("follow_ups")
      .select("id, scheduled_at, summary, status, created_at, profiles(full_name)")
      .eq("enquiry_id", id)
      .order("scheduled_at", { ascending: false }),
    sb
      .from("quotations")
      .select("id, quotation_number, status, total_paise, created_at")
      .eq("enquiry_id", id)
      .order("created_at", { ascending: false }),
  ]);
  if (enqRes.error || !enqRes.data) throw new Error("Enquiry not found.");
  const r = enqRes.data as Record<string, unknown>;
  const prof = r["profiles"] as { full_name?: string } | null;

  return {
    enquiry: {
      id: String(r["id"]),
      enquiry_code: String(r["enquiry_code"]),
      request_type: String(r["request_type"] ?? "rfq") as EnquiryRequestType,
      full_name: String(r["full_name"]),
      company_name: String(r["company_name"] ?? ""),
      email: String(r["email"] ?? ""),
      phone: String(r["phone"]),
      gstin: String(r["gstin"] ?? ""),
      buyer_category: String(r["buyer_category"] ?? ""),
      product_id: (r["product_id"] as string | null) ?? null,
      product_name: String(r["product_name"]),
      quantity: Number(r["quantity"]),
      unit: String(r["unit"]),
      packaging_preference: String(r["packaging_preference"] ?? ""),
      delivery_location: String(r["delivery_location"]),
      requirements: String(r["requirements"] ?? ""),
      source: String(r["source"] ?? "Website"),
      status: r["status"] as EnquiryStatus,
      lost_reason: String(r["lost_reason"] ?? ""),
      assigned_to: (r["assigned_to"] as string | null) ?? null,
      assigned_name: prof?.full_name ?? null,
      customer_id: (r["customer_id"] as string | null) ?? null,
      next_follow_up_at: (r["next_follow_up_at"] as string | null) ?? null,
      created_at: String(r["created_at"]),
      updated_at: String(r["updated_at"]),
    },
    notes: (notesRes.data ?? []) as {
      id: string;
      author_name: string;
      note: string;
      created_at: string;
    }[],
    followUps: ((fuRes.data ?? []) as Record<string, unknown>[]).map((f) => ({
      id: String(f["id"]),
      scheduled_at: String(f["scheduled_at"]),
      summary: String(f["summary"]),
      status: String(f["status"]),
      assigned_name: (f["profiles"] as { full_name?: string } | null)?.full_name ?? null,
      created_at: String(f["created_at"]),
    })),
    quotations: (quotesRes.data ?? []) as {
      id: string;
      quotation_number: string;
      status: string;
      total_paise: number;
      created_at: string;
    }[],
  };
}

export async function sbUpdateAdminEnquiry(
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
  const sb = getSupabaseAdmin();
  if (input.status === "Lost" && !input.lostReason?.trim()) {
    throw new Error("Please provide a reason when marking an enquiry as Lost.");
  }
  const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (input.fullName !== undefined) patch["full_name"] = input.fullName;
  if (input.companyName !== undefined) patch["company_name"] = input.companyName;
  if (input.email !== undefined) patch["email"] = input.email;
  if (input.phone !== undefined) patch["phone"] = input.phone;
  if (input.gstin !== undefined) patch["gstin"] = input.gstin;
  if (input.buyerCategory !== undefined) patch["buyer_category"] = input.buyerCategory;
  if (input.productName !== undefined) patch["product_name"] = input.productName;
  if (input.quantity !== undefined) patch["quantity"] = input.quantity;
  if (input.unit !== undefined) patch["unit"] = input.unit;
  if (input.packagingPreference !== undefined)
    patch["packaging_preference"] = input.packagingPreference;
  if (input.deliveryLocation !== undefined) patch["delivery_location"] = input.deliveryLocation;
  if (input.requirements !== undefined) patch["requirements"] = input.requirements;
  if (input.status !== undefined) patch["status"] = input.status;
  if (input.lostReason !== undefined) patch["lost_reason"] = input.lostReason;
  if (input.assignedTo !== undefined) patch["assigned_to"] = input.assignedTo;
  if (input.nextFollowUpAt !== undefined) patch["next_follow_up_at"] = input.nextFollowUpAt;

  const { error } = await sb.from("enquiries").update(patch).eq("id", input.id);
  if (error) throw new Error(error.message);
  await sbRecordAuditLog(actor, "update_enquiry", "enquiry", input.id, {
    status: input.status,
    assignedTo: input.assignedTo,
  });
}

export async function sbAddEnquiryNote(actor: StaffPrincipal, enquiryId: string, note: string) {
  const sb = getSupabaseAdmin();
  const { data, error } = await sb
    .from("enquiry_notes")
    .insert({
      enquiry_id: enquiryId,
      author_id: actor.isOwnerKey ? null : actor.id,
      author_name: actor.fullName,
      note: note.trim(),
    })
    .select("id")
    .single();
  if (error || !data) throw new Error(error?.message || "Failed to add note.");
  await sbRecordAuditLog(actor, "add_enquiry_note", "enquiry", enquiryId);
  return { id: data.id as string };
}

export async function sbScheduleFollowUp(
  actor: StaffPrincipal,
  input: {
    enquiryId: string;
    scheduledAt: string;
    summary: string;
    assignedTo?: string | null | undefined;
  },
) {
  const sb = getSupabaseAdmin();
  const { data, error } = await sb
    .from("follow_ups")
    .insert({
      enquiry_id: input.enquiryId,
      assigned_to: input.assignedTo || (actor.isOwnerKey ? null : actor.id),
      scheduled_at: input.scheduledAt,
      summary: input.summary.trim(),
      status: "Pending",
    })
    .select("id")
    .single();
  if (error || !data) throw new Error(error?.message || "Failed to schedule follow-up.");
  await sb
    .from("enquiries")
    .update({ next_follow_up_at: input.scheduledAt, updated_at: new Date().toISOString() })
    .eq("id", input.enquiryId);
  await sbRecordAuditLog(actor, "schedule_follow_up", "enquiry", input.enquiryId, {
    scheduledAt: input.scheduledAt,
  });
  return { id: data.id as string };
}

export async function sbUpdateFollowUpStatus(
  actor: StaffPrincipal,
  id: string,
  status: "Pending" | "Completed" | "Cancelled",
) {
  const sb = getSupabaseAdmin();
  const { error } = await sb
    .from("follow_ups")
    .update({
      status,
      completed_at: status === "Completed" ? new Date().toISOString() : null,
      updated_at: new Date().toISOString(),
    })
    .eq("id", id);
  if (error) throw new Error(error.message);
  await sbRecordAuditLog(actor, "update_follow_up", "follow_up", id, { status });
}

export async function sbConvertEnquiryToCustomer(actor: StaffPrincipal, enquiryId: string) {
  const sb = getSupabaseAdmin();
  const { data: enq, error } = await sb.from("enquiries").select("*").eq("id", enquiryId).single();
  if (error || !enq) throw new Error("Enquiry not found.");
  if (enq.customer_id) return { customerId: enq.customer_id as string, alreadyLinked: true };

  const code = await nextSequence("customer", "PF-CUST");
  const { data: cust, error: cErr } = await sb
    .from("customers")
    .insert({
      customer_code: code,
      business_name: enq.company_name || enq.full_name,
      contact_person: enq.full_name,
      email: enq.email,
      phone: enq.phone,
      gstin: enq.gstin,
      category: enq.buyer_category || "Wholesale Distributor",
      notes: `Converted from ${enq.enquiry_code}`,
      source_enquiry_id: enq.id,
    })
    .select("id")
    .single();
  if (cErr || !cust) throw new Error(cErr?.message || "Failed to create customer.");

  if (enq.delivery_location) {
    await sb.from("customer_addresses").insert([
      {
        customer_id: cust.id,
        address_type: "shipping",
        line1: enq.delivery_location,
        is_default: true,
      },
      {
        customer_id: cust.id,
        address_type: "billing",
        line1: enq.delivery_location,
        is_default: true,
      },
    ]);
  }
  await sb
    .from("enquiries")
    .update({ customer_id: cust.id, updated_at: new Date().toISOString() })
    .eq("id", enquiryId);
  await sbRecordAuditLog(actor, "convert_enquiry_to_customer", "customer", cust.id, {
    enquiryCode: enq.enquiry_code,
  });
  return { customerId: cust.id as string, alreadyLinked: false };
}

/**
 * WORKFLOW B — Direct Wholesale Order Request Confirmation:
 * Reviews product, quantity & confirmed commercial pricing, ensures customer profile exists,
 * creates a Confirmed order directly linked to the source enquiry, and marks the enquiry Won.
 */
export async function sbConfirmDirectWholesaleOrder(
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
  const sb = getSupabaseAdmin();
  const { data: enq, error } = await sb
    .from("enquiries")
    .select("*")
    .eq("id", input.enquiryId)
    .single();
  if (error || !enq) throw new Error("Wholesale order request not found.");

  const { customerId } = await sbConvertEnquiryToCustomer(actor, input.enquiryId);
  const calc = calculateQuotationTotals(
    [
      {
        productId: (enq.product_id as string | null) ?? "",
        productName: String(enq.product_name),
        packaging: String(enq.packaging_preference ?? ""),
        quantity: Number(enq.quantity),
        unit: String(enq.unit),
        unitPricePaise: input.unitPricePaise,
        gstRateBps: input.gstRateBps,
      },
    ],
    input.discountPaise,
    input.freightPaise,
  );

  const business = await readSetting<BusinessProfile>("business_profile", DEFAULT_BUSINESS_PROFILE);
  const orderNumber = await nextSequence("order", business.orderPrefix || "PF-ORD");

  const { data: order, error: oErr } = await sb
    .from("orders")
    .insert({
      order_number: orderNumber,
      customer_id: customerId,
      quotation_id: null,
      source_enquiry_id: enq.id,
      status: "Confirmed",
      payment_status: "Unpaid",
      paid_paise: 0,
      subtotal_paise: calc.subtotalPaise,
      discount_paise: calc.discountPaise,
      tax_paise: calc.taxPaise,
      freight_paise: calc.freightPaise,
      total_paise: calc.totalPaise,
      delivery_address: input.deliveryAddress.trim() || String(enq.delivery_location),
      expected_delivery_date: input.expectedDeliveryDate || null,
      notes: input.notes.trim(),
      created_by: actor.isOwnerKey ? null : actor.id,
    })
    .select("id")
    .single();
  if (oErr || !order) throw new Error(oErr?.message || "Failed to confirm wholesale order.");

  const item = calc.items[0]!;
  await sb.from("order_items").insert({
    order_id: order.id,
    product_id: item.productId || null,
    product_name: item.productName,
    packaging: item.packaging,
    quantity: item.quantity,
    unit: item.unit,
    unit_price_paise: item.unitPricePaise,
    gst_rate_bps: item.gstRateBps,
    line_total_paise: item.lineTotalPaise,
  });

  await sb
    .from("enquiries")
    .update({ status: "Won", updated_at: new Date().toISOString() })
    .eq("id", input.enquiryId);

  await sbRecordAuditLog(actor, "confirm_direct_wholesale_order", "order", order.id, {
    orderNumber,
    enquiryCode: enq.enquiry_code,
    totalPaise: calc.totalPaise,
  });

  return { id: order.id as string, orderNumber, totalPaise: calc.totalPaise };
}

// ============================================================================
// CUSTOMERS, QUOTATIONS, ORDERS
// ============================================================================

export async function sbListAdminCustomers(search?: string) {
  const sb = getSupabaseAdmin();
  let q = sb
    .from("customers")
    .select("*")
    .is("archived_at", null)
    .order("created_at", { ascending: false });
  if (search?.trim()) {
    const s = toSafeSearchTerm(search);
    q = q.or(
      `business_name.ilike.%${s}%,contact_person.ilike.%${s}%,email.ilike.%${s}%,phone.ilike.%${s}%,gstin.ilike.%${s}%,customer_code.ilike.%${s}%`,
    );
  }
  const [{ data: custs }, { data: enqs }, { data: quotes }, { data: orders }] = await Promise.all([
    q,
    sb.from("enquiries").select("customer_id"),
    sb.from("quotations").select("customer_id"),
    sb.from("orders").select("customer_id, total_paise"),
  ]);

  return ((custs ?? []) as Record<string, unknown>[]).map((c) => {
    const id = String(c["id"]);
    const cOrders = ((orders ?? []) as { customer_id: string; total_paise: number }[]).filter(
      (o) => o.customer_id === id,
    );
    return {
      id,
      customer_code: String(c["customer_code"]),
      business_name: String(c["business_name"]),
      contact_person: String(c["contact_person"]),
      email: String(c["email"] ?? ""),
      phone: String(c["phone"]),
      gstin: String(c["gstin"] ?? ""),
      category: String(c["category"] ?? ""),
      notes: String(c["notes"] ?? ""),
      created_at: String(c["created_at"]),
      enquiries_count: ((enqs ?? []) as { customer_id: string | null }[]).filter(
        (e) => e.customer_id === id,
      ).length,
      quotations_count: ((quotes ?? []) as { customer_id: string }[]).filter(
        (qRow) => qRow.customer_id === id,
      ).length,
      orders_count: cOrders.length,
      orders_total_paise: cOrders.reduce((s, o) => s + Number(o.total_paise ?? 0), 0),
    };
  });
}

export async function sbGetAdminCustomerDetail(id: string) {
  const sb = getSupabaseAdmin();
  const [cRes, aRes, eRes, qRes, oRes] = await Promise.all([
    sb.from("customers").select("*").eq("id", id).single(),
    sb.from("customer_addresses").select("*").eq("customer_id", id).order("address_type"),
    sb
      .from("enquiries")
      .select("id, enquiry_code, product_name, quantity, unit, status, created_at")
      .eq("customer_id", id)
      .order("created_at", { ascending: false }),
    sb
      .from("quotations")
      .select("id, quotation_number, status, total_paise, validity_date, created_at")
      .eq("customer_id", id)
      .order("created_at", { ascending: false }),
    sb
      .from("orders")
      .select("id, order_number, status, payment_status, total_paise, paid_paise, created_at")
      .eq("customer_id", id)
      .order("created_at", { ascending: false }),
  ]);
  if (cRes.error || !cRes.data) throw new Error("Customer not found.");
  return {
    customer: cRes.data as {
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
    },
    addresses: ((aRes.data ?? []) as Record<string, unknown>[]).map((a) => ({
      id: String(a["id"]),
      address_type: String(a["address_type"]),
      line1: String(a["line1"]),
      line2: String(a["line2"] ?? ""),
      city: String(a["city"] ?? ""),
      state: String(a["state"] ?? ""),
      postal_code: String(a["postal_code"] ?? ""),
      is_default: boolNum(a["is_default"]),
    })),
    enquiries: (eRes.data ?? []) as {
      id: string;
      enquiry_code: string;
      product_name: string;
      quantity: number;
      unit: string;
      status: string;
      created_at: string;
    }[],
    quotations: (qRes.data ?? []) as {
      id: string;
      quotation_number: string;
      status: string;
      total_paise: number;
      validity_date: string;
      created_at: string;
    }[],
    orders: (oRes.data ?? []) as {
      id: string;
      order_number: string;
      status: string;
      payment_status: string;
      total_paise: number;
      paid_paise: number;
      created_at: string;
    }[],
  };
}

export async function sbSaveAdminCustomer(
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
  const sb = getSupabaseAdmin();
  let customerId = input.id;
  if (customerId) {
    const { error } = await sb
      .from("customers")
      .update({
        business_name: input.businessName.trim(),
        contact_person: input.contactPerson.trim(),
        email: input.email.trim(),
        phone: input.phone.trim(),
        gstin: input.gstin.trim().toUpperCase(),
        category: input.category.trim(),
        notes: input.notes.trim(),
        updated_at: new Date().toISOString(),
      })
      .eq("id", customerId);
    if (error) throw new Error(error.message);
    await sbRecordAuditLog(actor, "update_customer", "customer", customerId);
  } else {
    const code = await nextSequence("customer", "PF-CUST");
    const { data, error } = await sb
      .from("customers")
      .insert({
        customer_code: code,
        business_name: input.businessName.trim(),
        contact_person: input.contactPerson.trim(),
        email: input.email.trim(),
        phone: input.phone.trim(),
        gstin: input.gstin.trim().toUpperCase(),
        category: input.category.trim() || "Wholesale Distributor",
        notes: input.notes.trim(),
      })
      .select("id")
      .single();
    if (error || !data) throw new Error(error?.message || "Failed to create customer.");
    customerId = data.id as string;
    await sbRecordAuditLog(actor, "create_customer", "customer", customerId, {
      customerCode: code,
    });
  }

  for (const [type, val] of [
    ["billing", input.billingAddress],
    ["shipping", input.shippingAddress],
  ] as const) {
    if (val !== undefined) {
      await sb
        .from("customer_addresses")
        .delete()
        .eq("customer_id", customerId)
        .eq("address_type", type)
        .eq("is_default", true);
      if (val.trim()) {
        await sb.from("customer_addresses").insert({
          customer_id: customerId,
          address_type: type,
          line1: val.trim(),
          is_default: true,
        });
      }
    }
  }
  return { customerId };
}

export async function sbArchiveAdminCustomer(actor: StaffPrincipal, id: string) {
  const sb = getSupabaseAdmin();
  await sb
    .from("customers")
    .update({ archived_at: new Date().toISOString(), updated_at: new Date().toISOString() })
    .eq("id", id);
  await sbRecordAuditLog(actor, "archive_customer", "customer", id);
}

export async function sbListAdminQuotations(filters?: {
  search?: string | undefined;
  status?: string | undefined;
}) {
  const sb = getSupabaseAdmin();
  let q = sb
    .from("quotations")
    .select("*, customers(business_name, gstin), orders(id, order_number)")
    .order("created_at", { ascending: false });
  if (filters?.status && filters.status !== "All") q = q.eq("status", filters.status);
  const [{ data: quotes, error }, { data: items }] = await Promise.all([
    q,
    sb.from("quotation_items").select("*"),
  ]);
  if (error) throw new Error(error.message);

  const search = filters?.search?.trim().toLowerCase() ?? "";
  return ((quotes ?? []) as Record<string, unknown>[])
    .map((r) => {
      const cust = r["customers"] as { business_name?: string; gstin?: string } | null;
      const ordRel = r["orders"] as
        { id?: string; order_number?: string } | { id?: string; order_number?: string }[] | null;
      const ord = Array.isArray(ordRel) ? ordRel[0] : ordRel;
      const id = String(r["id"]);
      return {
        id,
        quotation_number: String(r["quotation_number"]),
        customer_id: String(r["customer_id"]),
        customer_name: cust?.business_name ?? "",
        customer_gstin: cust?.gstin ?? "",
        enquiry_id: (r["enquiry_id"] as string | null) ?? null,
        status: r["status"] as QuotationStatus,
        subtotal_paise: Number(r["subtotal_paise"]),
        discount_paise: Number(r["discount_paise"]),
        tax_paise: Number(r["tax_paise"]),
        freight_paise: Number(r["freight_paise"]),
        total_paise: Number(r["total_paise"]),
        payment_terms: String(r["payment_terms"] ?? ""),
        validity_date: String(r["validity_date"]),
        notes: String(r["notes"] ?? ""),
        created_at: String(r["created_at"]),
        order_id: ord?.id ?? null,
        order_number: ord?.order_number ?? null,
        items: ((items ?? []) as Record<string, unknown>[])
          .filter((i) => String(i["quotation_id"]) === id)
          .map((i) => ({
            id: String(i["id"]),
            quotation_id: id,
            product_id: (i["product_id"] as string | null) ?? null,
            product_name: String(i["product_name"]),
            packaging: String(i["packaging"] ?? ""),
            quantity: Number(i["quantity"]),
            unit: String(i["unit"]),
            unit_price_paise: Number(i["unit_price_paise"]),
            gst_rate_bps: Number(i["gst_rate_bps"]),
            line_subtotal_paise: Number(i["line_subtotal_paise"]),
            line_tax_paise: Number(i["line_tax_paise"]),
            line_total_paise: Number(i["line_total_paise"]),
          })),
      };
    })
    .filter(
      (r) =>
        !search ||
        r.quotation_number.toLowerCase().includes(search) ||
        r.customer_name.toLowerCase().includes(search),
    );
}

export async function sbCreateAdminQuotation(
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
  const calc = calculateQuotationTotals(input.items, input.discountPaise, input.freightPaise);
  const sb = getSupabaseAdmin();
  const business = await readSetting<BusinessProfile>("business_profile", DEFAULT_BUSINESS_PROFILE);
  const quotationNumber = await nextSequence("quotation", business.quotationPrefix || "PF-QT");

  const { data: q, error } = await sb
    .from("quotations")
    .insert({
      quotation_number: quotationNumber,
      customer_id: input.customerId,
      enquiry_id: input.enquiryId || null,
      status: input.status,
      subtotal_paise: calc.subtotalPaise,
      discount_paise: calc.discountPaise,
      tax_paise: calc.taxPaise,
      freight_paise: calc.freightPaise,
      total_paise: calc.totalPaise,
      payment_terms: input.paymentTerms.trim(),
      validity_date: input.validityDate,
      notes: input.notes.trim(),
      created_by: actor.isOwnerKey ? null : actor.id,
    })
    .select("id")
    .single();
  if (error || !q) throw new Error(error?.message || "Failed to create quotation.");

  await sb.from("quotation_items").insert(
    calc.items.map((item) => ({
      quotation_id: q.id,
      product_id: item.productId || null,
      product_name: item.productName,
      packaging: item.packaging || "",
      quantity: item.quantity,
      unit: item.unit,
      unit_price_paise: item.unitPricePaise,
      gst_rate_bps: item.gstRateBps,
      line_subtotal_paise: item.lineSubtotalPaise,
      line_tax_paise: item.lineTaxPaise,
      line_total_paise: item.lineTotalPaise,
    })),
  );

  if (input.enquiryId && input.status === "Sent") {
    await sb
      .from("enquiries")
      .update({
        status: "Quotation Sent",
        customer_id: input.customerId,
        updated_at: new Date().toISOString(),
      })
      .eq("id", input.enquiryId);
  }

  await sbRecordAuditLog(actor, "create_quotation", "quotation", q.id, {
    quotationNumber,
    totalPaise: calc.totalPaise,
  });

  if (input.status === "Sent") {
    try {
      const { data: cust } = await sb
        .from("customers")
        .select("business_name, email, phone")
        .eq("id", input.customerId)
        .maybeSingle();
      if (cust) {
        await dispatchCustomerAccountEmail({
          customerId: input.customerId,
          businessName: String(cust.business_name ?? "Customer"),
          email: String(cust.email ?? ""),
          phone: String(cust.phone ?? ""),
          eventType: "quotation_sent",
          referenceCode: quotationNumber,
          totalPaise: calc.totalPaise,
          note: input.validityDate ? `Valid until ${input.validityDate}.` : undefined,
        });
      }
    } catch {
      // Non-blocking
    }
  }

  return { id: q.id as string, quotationNumber, totalPaise: calc.totalPaise };
}

export async function sbUpdateQuotationStatus(
  actor: StaffPrincipal,
  quotationId: string,
  status: QuotationStatus,
) {
  const sb = getSupabaseAdmin();
  const { data: q } = await sb
    .from("quotations")
    .select("id, quotation_number, enquiry_id, customer_id, total_paise, validity_date")
    .eq("id", quotationId)
    .single();
  if (!q) throw new Error("Quotation not found.");
  await sb
    .from("quotations")
    .update({ status, updated_at: new Date().toISOString() })
    .eq("id", quotationId);
  if (q.enquiry_id && status === "Sent") {
    await sb
      .from("enquiries")
      .update({ status: "Quotation Sent", updated_at: new Date().toISOString() })
      .eq("id", q.enquiry_id);
  }
  await sbRecordAuditLog(actor, "update_quotation_status", "quotation", quotationId, { status });

  if (status === "Sent") {
    try {
      const { data: cust } = await sb
        .from("customers")
        .select("business_name, email, phone")
        .eq("id", q.customer_id)
        .maybeSingle();
      if (cust) {
        await dispatchCustomerAccountEmail({
          customerId: String(q.customer_id),
          businessName: String(cust.business_name ?? "Customer"),
          email: String(cust.email ?? ""),
          phone: String(cust.phone ?? ""),
          eventType: "quotation_sent",
          referenceCode: String(q.quotation_number),
          totalPaise: Number(q.total_paise ?? 0),
          note: q.validity_date ? `Valid until ${q.validity_date}.` : undefined,
        });
      }
    } catch {
      // Non-blocking
    }
  }
}

export async function sbGenerateQuotationPdf(actor: StaffPrincipal, quotationId: string) {
  const sb = getSupabaseAdmin();
  const { data: q } = await sb.from("quotations").select("*").eq("id", quotationId).single();
  if (!q) throw new Error("Quotation not found.");

  const [business, custRes, addrRes, itemsRes] = await Promise.all([
    readSetting<BusinessProfile>("business_profile", DEFAULT_BUSINESS_PROFILE),
    sb
      .from("customers")
      .select("business_name, contact_person, email, phone, gstin")
      .eq("id", q.customer_id)
      .single(),
    sb
      .from("customer_addresses")
      .select("line1, line2, city, state, postal_code")
      .eq("customer_id", q.customer_id)
      .eq("address_type", "billing")
      .order("is_default", { ascending: false })
      .limit(1)
      .maybeSingle(),
    sb.from("quotation_items").select("*").eq("quotation_id", quotationId),
  ]);
  if (!custRes.data) throw new Error("Customer missing.");

  await sbRecordAuditLog(actor, "generate_quotation_pdf", "quotation", quotationId, {
    quotationNumber: q.quotation_number,
  });

  const addr = addrRes.data;
  const billingAddress = addr
    ? [addr.line1, addr.line2, addr.city, addr.state, addr.postal_code].filter(Boolean).join(", ")
    : "";

  const pdfBytes = generateQuotationPdfBytes({
    quotationNumber: q.quotation_number,
    issueDate: formatDateIN(q.created_at),
    validityDate: q.validity_date,
    status: q.status,
    business,
    customer: {
      businessName: custRes.data.business_name,
      contactPerson: custRes.data.contact_person,
      email: custRes.data.email ?? "",
      phone: custRes.data.phone,
      gstin: custRes.data.gstin ?? "",
      billingAddress,
    },
    items: ((itemsRes.data ?? []) as Record<string, unknown>[]).map((i) => ({
      productName: String(i["product_name"]),
      packaging: String(i["packaging"] ?? ""),
      quantity: Number(i["quantity"]),
      unit: String(i["unit"]),
      unitPricePaise: Number(i["unit_price_paise"]),
      gstRateBps: Number(i["gst_rate_bps"]),
      lineSubtotalPaise: Number(i["line_subtotal_paise"]),
      lineTaxPaise: Number(i["line_tax_paise"]),
      lineTotalPaise: Number(i["line_total_paise"]),
    })),
    subtotalPaise: Number(q.subtotal_paise),
    discountPaise: Number(q.discount_paise),
    taxPaise: Number(q.tax_paise),
    freightPaise: Number(q.freight_paise),
    totalPaise: Number(q.total_paise),
    paymentTerms: q.payment_terms ?? "",
    notes: q.notes ?? "",
  });

  return {
    fileName: `${q.quotation_number}.pdf`,
    base64: Buffer.from(pdfBytes).toString("base64"),
  };
}

function isMissingOrdersReviewColumnError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const code = String((err as { code?: unknown }).code ?? "");
  const message = String((err as { message?: unknown }).message ?? "").toLowerCase();
  if (code === "42703" || code === "PGRST204") {
    return (
      message.includes("intake_decision") ||
      message.includes("reviewed_by") ||
      message.includes("reviewed_at")
    );
  }
  return (
    (message.includes("does not exist") || message.includes("schema cache")) &&
    (message.includes("intake_decision") ||
      message.includes("reviewed_by") ||
      message.includes("reviewed_at"))
  );
}

export async function sbReviewAdminOrder(
  actor: StaffPrincipal,
  id: string,
  decision: "Accepted" | "Ignored",
) {
  const sb = getSupabaseAdmin();
  const reviewedAt = new Date().toISOString();
  const { data, error } = await sb
    .from("orders")
    .update({ intake_decision: decision, reviewed_by: actor.fullName, reviewed_at: reviewedAt })
    .eq("id", id)
    .is("intake_decision", null)
    .select("id")
    .maybeSingle();

  let newlyReviewed = Boolean(data);

  if (error) {
    if (isMissingOrdersReviewColumnError(error)) {
      // Fallback when migration 008 (intake_decision columns on orders) is not yet applied in Supabase:
      // verify order exists and persist the review decision in audit_logs (hydrated in sbListAdminOrders).
      const { data: orderRow, error: orderErr } = await sb
        .from("orders")
        .select("id")
        .eq("id", id)
        .maybeSingle();
      if (orderErr) throw new Error(orderErr.message || "Could not verify order.");
      if (!orderRow) throw new Error("Order not found.");

      const { data: existingLogs, error: logErr } = await sb
        .from("audit_logs")
        .select("details_json")
        .eq("entity_type", "order")
        .eq("entity_id", id)
        .eq("action", "order_reviewed")
        .order("created_at", { ascending: false })
        .limit(1);
      if (logErr) throw new Error(logErr.message || "Could not check order review history.");

      const prevDecision =
        existingLogs && existingLogs[0]
          ? ((existingLogs[0].details_json as Record<string, unknown> | null)?.[
              "intake_decision"
            ] as "Accepted" | "Ignored" | undefined)
          : undefined;
      if (prevDecision) {
        if (prevDecision !== decision) {
          throw new Error("Order is missing or already reviewed.");
        }
        return true;
      }

      await sbRecordAuditLog(actor, "order_reviewed", "order", id, {
        intake_decision: decision,
        reviewed_by: actor.fullName,
        reviewed_at: reviewedAt,
      });
      newlyReviewed = true;
    } else {
      throw new Error(error.message || "Could not update order review status.");
    }
  } else if (!data) {
    const { data: current, error: readError } = await sb
      .from("orders")
      .select("intake_decision")
      .eq("id", id)
      .maybeSingle();
    if (readError) throw new Error(readError.message || "Could not verify order review status.");
    if (current?.intake_decision !== decision) {
      throw new Error("Order is missing or already reviewed.");
    }
    return true;
  } else {
    await sbRecordAuditLog(
      actor,
      decision === "Accepted" ? "order_accepted" : "order_ignored",
      "order",
      id,
      {
        intake_decision: decision,
        reviewed_by: actor.fullName,
        reviewed_at: reviewedAt,
      },
    ).catch(() => {});
  }

  if (newlyReviewed) {
    try {
      if (decision === "Accepted") {
        await notifyOrderEvent(id, "order_accepted");
      } else {
        await notifyOrderEvent(id, "order_cancelled", {
          note: "This order request could not be accepted by the mill desk. Please reach out if you would like to submit a revised requirement.",
        });
      }
    } catch (notifyErr) {
      console.error("[sbReviewAdminOrder] Notification dispatch failed after review:", notifyErr);
    }
  }
  return true;
}

export async function sbListAdminOrders(filters?: {
  search?: string | undefined;
  status?: string | undefined;
}) {
  const sb = getSupabaseAdmin();
  let q = sb
    .from("orders")
    .select(
      "*, customers(business_name, contact_person, phone, email, gstin, auth_user_id), quotations(quotation_number)",
    )
    .order("created_at", { ascending: false });
  if (filters?.status && filters.status !== "All") q = q.eq("status", filters.status);

  const { data: orders } = await q;
  const orderRows = (orders ?? []) as Record<string, unknown>[];
  const orderIds = orderRows.map((o) => String(o["id"]));

  const [{ data: items }, { data: dispatches }, workflowMap] = await Promise.all([
    orderIds.length > 0
      ? sb.from("order_items").select("*").in("order_id", orderIds)
      : Promise.resolve({ data: [] as Record<string, unknown>[] }),
    orderIds.length > 0
      ? sb
          .from("dispatches")
          .select("id, order_id, dispatch_number, transporter_name, lr_number, status")
          .in("order_id", orderIds)
      : Promise.resolve({ data: [] as Record<string, unknown>[] }),
    getBulkOrderWorkflowMap(orderIds),
  ]);
  const audit = orderIds.length
    ? await sb
        .from("audit_logs")
        .select("entity_id, action, created_at, details_json")
        .eq("entity_type", "order")
        .in("entity_id", orderIds)
        .order("created_at")
    : { data: [], error: null };
  if (audit.error) throw new Error(audit.error.message);
  const history = (audit.data ?? []).map((entry) => ({
    entity_id: String(entry.entity_id),
    action: String(entry.action),
    created_at: String(entry.created_at),
    status:
      typeof entry.details_json?.status === "string" ? (entry.details_json.status as string) : null,
  }));
  const reviewFallbackMap = new Map<
    string,
    { intake_decision: "Accepted" | "Ignored"; reviewed_at: string; reviewed_by: string }
  >();
  for (const entry of audit.data ?? []) {
    if (
      entry.action === "order_reviewed" ||
      entry.action === "order_accepted" ||
      entry.action === "order_ignored"
    ) {
      const details = (entry.details_json ?? {}) as Record<string, unknown>;
      const rawDecision = details["intake_decision"];
      const dec =
        rawDecision === "Accepted" || rawDecision === "Ignored"
          ? rawDecision
          : entry.action === "order_accepted"
            ? "Accepted"
            : entry.action === "order_ignored"
              ? "Ignored"
              : null;
      if (dec) {
        const rawReviewedAt = details["reviewed_at"];
        const rawReviewedBy = details["reviewed_by"];
        reviewFallbackMap.set(String(entry.entity_id), {
          intake_decision: dec,
          reviewed_at: typeof rawReviewedAt === "string" ? rawReviewedAt : String(entry.created_at),
          reviewed_by: typeof rawReviewedBy === "string" ? rawReviewedBy : "Admin",
        });
      }
    }
  }
  const search = filters?.search?.trim().toLowerCase() ?? "";

  return orderRows
    .map((r) => {
      const cust = r["customers"] as {
        business_name?: string;
        contact_person?: string;
        phone?: string;
        email?: string;
        gstin?: string;
        auth_user_id?: string | null;
      } | null;
      const qt = r["quotations"] as { quotation_number?: string } | null;
      const id = String(r["id"]);
      const wf = workflowMap.get(id);
      const reviewFallback = reviewFallbackMap.get(id);
      const intakeDecision =
        ((r["intake_decision"] as "Accepted" | "Ignored" | null) ?? null) ||
        reviewFallback?.intake_decision ||
        null;
      return {
        history: history.filter((event) => event.entity_id === id),
        id,
        order_number: String(r["order_number"]),
        customer_id: String(r["customer_id"]),
        customer_name: cust?.business_name ?? "",
        customer_contact: cust?.contact_person ?? "",
        customer_phone: cust?.phone ?? "",
        customer_email: cust?.email ?? "",
        customer_gstin: cust?.gstin ?? "",
        is_guest_order: !cust?.auth_user_id,
        intake_decision: intakeDecision,
        reviewed_at: (r["reviewed_at"] as string | null) ?? reviewFallback?.reviewed_at ?? null,
        reviewed_by: (r["reviewed_by"] as string | null) ?? reviewFallback?.reviewed_by ?? null,
        quotation_id: (r["quotation_id"] as string | null) ?? null,
        quotation_number: qt?.quotation_number ?? null,
        status: r["status"] as OrderStatus,
        payment_status: r["payment_status"] as PaymentStatus,
        pricing_confirmed:
          r["pricing_confirmed"] !== undefined && r["pricing_confirmed"] !== null
            ? Boolean(r["pricing_confirmed"])
            : Number(r["total_paise"] ?? 0) > 0,
        customer_confirmed_at: (r["customer_confirmed_at"] as string | null) ?? null,
        current_quotation_version:
          Number(r["current_quotation_version"] ?? 0) || (wf?.currentQuotationVersion ?? 0),
        approved_quotation_version:
          r["approved_quotation_version"] !== undefined && r["approved_quotation_version"] !== null
            ? Number(r["approved_quotation_version"])
            : (wf?.approvedQuotationVersion ?? null),
        source: String(r["source"] ?? "Admin"),
        paid_paise: Number(r["paid_paise"]),
        subtotal_paise: Number(r["subtotal_paise"]),
        discount_paise: Number(r["discount_paise"]),
        tax_paise: Number(r["tax_paise"]),
        freight_paise: Number(r["freight_paise"]),
        total_paise: Number(r["total_paise"]),
        billing_address: String(r["billing_address"] ?? "") || wf?.billingAddress || "",
        delivery_address: String(r["delivery_address"] ?? ""),
        expected_delivery_date: (r["expected_delivery_date"] as string | null) ?? null,
        notes: String(r["notes"] ?? ""),
        created_at: String(r["created_at"]),
        updated_at: String(r["updated_at"]),
        items: ((items ?? []) as Record<string, unknown>[])
          .filter((i) => String(i["order_id"]) === id)
          .map((i) => ({
            id: String(i["id"]),
            order_id: id,
            product_id: (i["product_id"] as string | null) ?? null,
            product_name: String(i["product_name"]),
            packaging: String(i["packaging"] ?? ""),
            quantity: Number(i["quantity"]),
            unit: String(i["unit"]),
            unit_price_paise: Number(i["unit_price_paise"]),
            gst_rate_bps: Number(i["gst_rate_bps"]),
            line_total_paise: Number(i["line_total_paise"]),
          })),
        dispatches: (
          (dispatches ?? []) as {
            id: string;
            order_id: string;
            dispatch_number: string;
            transporter_name: string;
            lr_number: string;
            status: string;
          }[]
        ).filter((d) => d.order_id === id),
        revisions: wf?.revisions ?? [],
        messages: wf?.messages ?? [],
        notifications: wf?.notifications ?? [],
      };
    })
    .filter(
      (r) =>
        !search ||
        r.order_number.toLowerCase().includes(search) ||
        r.customer_name.toLowerCase().includes(search),
    );
}

export async function sbConvertQuotationToOrder(
  actor: StaffPrincipal,
  input: {
    quotationId: string;
    deliveryAddress?: string | undefined;
    expectedDeliveryDate?: string | undefined;
    notes?: string | undefined;
  },
) {
  const sb = getSupabaseAdmin();
  const { data: q } = await sb.from("quotations").select("*").eq("id", input.quotationId).single();
  if (!q) throw new Error("Quotation not found.");
  if (q.status !== "Accepted") {
    throw new Error("Only Accepted quotations can be converted into orders.");
  }
  const { data: existing } = await sb
    .from("orders")
    .select("id, order_number")
    .eq("quotation_id", q.id)
    .maybeSingle();
  if (existing) {
    return {
      id: existing.id as string,
      orderNumber: existing.order_number as string,
      alreadyExisted: true,
    };
  }

  const business = await readSetting<BusinessProfile>("business_profile", DEFAULT_BUSINESS_PROFILE);
  const orderNumber = await nextSequence("order", business.orderPrefix || "PF-ORD");

  let address = input.deliveryAddress?.trim() || "";
  if (!address) {
    const { data: ship } = await sb
      .from("customer_addresses")
      .select("line1")
      .eq("customer_id", q.customer_id)
      .eq("address_type", "shipping")
      .limit(1)
      .maybeSingle();
    address = (ship?.line1 as string | undefined) ?? "";
  }

  const { data: order, error } = await sb
    .from("orders")
    .insert({
      order_number: orderNumber,
      customer_id: q.customer_id,
      quotation_id: q.id,
      source_enquiry_id: q.enquiry_id,
      status: "Confirmed",
      payment_status: "Unpaid",
      paid_paise: 0,
      subtotal_paise: q.subtotal_paise,
      discount_paise: q.discount_paise,
      tax_paise: q.tax_paise,
      freight_paise: q.freight_paise,
      total_paise: q.total_paise,
      delivery_address: address,
      expected_delivery_date: input.expectedDeliveryDate || null,
      notes: input.notes?.trim() || q.notes || "",
      created_by: actor.isOwnerKey ? null : actor.id,
    })
    .select("id")
    .single();
  if (error || !order) throw new Error(error?.message || "Failed to create order.");

  const { data: qItems } = await sb.from("quotation_items").select("*").eq("quotation_id", q.id);

  if (qItems?.length) {
    const { error: itemsErr } = await sb.from("order_items").insert(
      qItems.map((i) => ({
        order_id: order.id,
        product_id: i.product_id,
        product_name: i.product_name,
        packaging: i.packaging,
        quantity: i.quantity,
        unit: i.unit,
        unit_price_paise: i.unit_price_paise,
        gst_rate_bps: i.gst_rate_bps,
        line_total_paise: i.line_total_paise,
      })),
    );
    if (itemsErr) {
      await sb.from("orders").delete().eq("id", order.id);
      throw new Error(itemsErr.message || "Failed to save converted order items.");
    }
  }

  if (q.enquiry_id) {
    await sb
      .from("enquiries")
      .update({ status: "Won", updated_at: new Date().toISOString() })
      .eq("id", q.enquiry_id);
  }

  await sbRecordAuditLog(actor, "convert_quotation_to_order", "order", order.id, {
    orderNumber,
    quotationNumber: q.quotation_number,
  });
  await notifyOrderEvent(order.id as string, "order_confirmed");
  return { id: order.id as string, orderNumber, alreadyExisted: false };
}

export async function sbCreateManualOrder(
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
  const calc = calculateQuotationTotals(input.items, input.discountPaise, input.freightPaise);
  const sb = getSupabaseAdmin();
  const business = await readSetting<BusinessProfile>("business_profile", DEFAULT_BUSINESS_PROFILE);
  const orderNumber = await nextSequence("order", business.orderPrefix || "PF-ORD");

  const { data: order, error } = await sb
    .from("orders")
    .insert({
      order_number: orderNumber,
      customer_id: input.customerId,
      status: "Pending",
      payment_status: "Unpaid",
      pricing_confirmed: calc.totalPaise > 0,
      paid_paise: 0,
      subtotal_paise: calc.subtotalPaise,
      discount_paise: calc.discountPaise,
      tax_paise: calc.taxPaise,
      freight_paise: calc.freightPaise,
      total_paise: calc.totalPaise,
      delivery_address: input.deliveryAddress.trim(),
      expected_delivery_date: input.expectedDeliveryDate || null,
      notes: input.notes.trim(),
      created_by: actor.isOwnerKey ? null : actor.id,
    })
    .select("id")
    .single();
  if (error || !order) throw new Error(error?.message || "Failed to create order.");

  const { error: itemsErr } = await sb.from("order_items").insert(
    calc.items.map((item) => ({
      order_id: order.id,
      product_id: item.productId || null,
      product_name: item.productName,
      packaging: item.packaging || "",
      quantity: item.quantity,
      unit: item.unit,
      unit_price_paise: item.unitPricePaise,
      gst_rate_bps: item.gstRateBps,
      line_total_paise: item.lineTotalPaise,
    })),
  );
  if (itemsErr) {
    await sb.from("orders").delete().eq("id", order.id);
    throw new Error(itemsErr.message || "Failed to save manual order items.");
  }

  await sbRecordAuditLog(actor, "create_manual_order", "order", order.id, { orderNumber });
  await notifyOrderEvent(order.id as string, "order_received");
  return { id: order.id as string, orderNumber };
}

export async function sbUpdateAdminOrder(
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
  const sb = getSupabaseAdmin();
  const { data: order } = await sb
    .from("orders")
    .select("id, order_number, total_paise, paid_paise, status, customer_confirmed_at")
    .eq("id", input.id)
    .single();
  if (!order) throw new Error("Order not found.");

  const previousStatus = order.status as OrderStatus;
  const previousPaidPaise = Number(order.paid_paise ?? 0);
  const targetStatus: OrderStatus | undefined =
    input.status ?? (input.customerConfirmed ? "Confirmed" : undefined);
  if (targetStatus) {
    validateOrderStatusTransition(previousStatus, targetStatus, {
      customerConfirmed: input.customerConfirmed,
      hasCustomerApproval: Boolean(order.customer_confirmed_at),
    });
  }

  const now = new Date().toISOString();
  const patch: Record<string, unknown> = { updated_at: now };
  if (input.status !== undefined) patch["status"] = input.status;
  if (input.paymentStatus !== undefined) patch["payment_status"] = input.paymentStatus;
  if (input.paidPaise !== undefined) {
    if (input.paidPaise < 0 || input.paidPaise > Number(order.total_paise)) {
      throw new Error("Paid amount must be between ₹0 and the order total.");
    }
    patch["paid_paise"] = input.paidPaise;
    if (input.paymentStatus === undefined) {
      patch["payment_status"] =
        input.paidPaise === 0
          ? "Unpaid"
          : input.paidPaise >= Number(order.total_paise)
            ? "Paid"
            : "Partial";
    }
  }
  if (input.deliveryAddress !== undefined) patch["delivery_address"] = input.deliveryAddress.trim();
  if (input.expectedDeliveryDate !== undefined)
    patch["expected_delivery_date"] = input.expectedDeliveryDate || null;
  if (input.notes !== undefined) patch["notes"] = input.notes.trim();
  if (input.customerConfirmed) {
    patch["customer_confirmed_at"] = now;
    if (input.status === undefined) patch["status"] = "Confirmed";
  }

  const { error } = await sb.from("orders").update(patch).eq("id", input.id);
  if (error) throw new Error(error.message);
  await sbRecordAuditLog(actor, "update_order", "order", input.id, {
    previousStatus,
    status: patch["status"] ?? input.status,
    customerConfirmed: input.customerConfirmed,
  });
  const effectiveStatus = (patch["status"] as OrderStatus | undefined) ?? input.status;
  if (effectiveStatus && effectiveStatus !== previousStatus) {
    await notifyOrderStatusTransition(input.id, effectiveStatus);
  }
  if (input.paidPaise !== undefined && input.paidPaise > previousPaidPaise) {
    const receivedDelta = input.paidPaise - previousPaidPaise;
    const balanceRemaining = Math.max(0, Number(order.total_paise) - input.paidPaise);
    await notifyOrderEvent(input.id, "payment_received", {
      totalPaise: receivedDelta,
      note:
        balanceRemaining === 0
          ? "Order payment is now settled in full."
          : `Remaining balance: ₹${(balanceRemaining / 100).toLocaleString("en-IN")}.`,
    });
  }
}

export async function sbUpdateAdminOrderPricing(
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
  const sb = getSupabaseAdmin();
  const [{ data: order }, { data: existingItems }] = await Promise.all([
    sb
      .from("orders")
      .select("id, order_number, paid_paise, status")
      .eq("id", input.orderId)
      .single(),
    sb.from("order_items").select("*").eq("order_id", input.orderId),
  ]);
  if (!order) throw new Error("Order not found.");

  const byId = new Map(
    ((existingItems ?? []) as Record<string, unknown>[]).map((row) => [String(row["id"]), row]),
  );

  const calcInputs: QuotationLineInput[] = input.items.map((line) => {
    const existing = byId.get(line.id);
    if (!existing) throw new Error("Order item not found.");
    return {
      productId: (existing["product_id"] as string | null) ?? "",
      productName: String(existing["product_name"]),
      packaging:
        line.packaging !== undefined ? line.packaging.trim() : String(existing["packaging"] ?? ""),
      quantity: line.quantity !== undefined ? line.quantity : Number(existing["quantity"]),
      unit: String(existing["unit"]),
      unitPricePaise: line.unitPricePaise,
      gstRateBps: line.gstRateBps,
    };
  });

  const calc = calculateQuotationTotals(calcInputs, input.discountPaise, input.freightPaise);
  const now = new Date().toISOString();

  for (let i = 0; i < input.items.length; i++) {
    const reqLine = input.items[i]!;
    const calcLine = calc.items[i]!;
    const { error: itemErr } = await sb
      .from("order_items")
      .update({
        packaging: calcLine.packaging,
        quantity: calcLine.quantity,
        unit_price_paise: calcLine.unitPricePaise,
        gst_rate_bps: calcLine.gstRateBps,
        line_total_paise: calcLine.lineTotalPaise,
      })
      .eq("id", reqLine.id)
      .eq("order_id", input.orderId);
    if (itemErr) throw new Error(itemErr.message);
  }

  const packagingPaise = Math.max(0, input.packagingPaise ?? 0);
  const otherChargesPaise = Math.max(0, input.otherChargesPaise ?? 0);
  const combinedSubtotalPaise = calc.subtotalPaise + packagingPaise + otherChargesPaise;
  const grandTotalPaise = calc.totalPaise + packagingPaise + otherChargesPaise;

  const paidPaise = Number(order.paid_paise ?? 0);
  const nextPayStatus: PaymentStatus =
    grandTotalPaise === 0
      ? "Unpaid"
      : paidPaise >= grandTotalPaise
        ? "Paid"
        : paidPaise > 0
          ? "Partial"
          : "Unpaid";

  const patch: Record<string, unknown> = {
    subtotal_paise: combinedSubtotalPaise,
    discount_paise: calc.discountPaise,
    tax_paise: calc.taxPaise,
    freight_paise: calc.freightPaise,
    total_paise: grandTotalPaise,
    payment_status: nextPayStatus,
    pricing_confirmed: grandTotalPaise > 0,
    updated_at: now,
  };
  if (input.status !== undefined) patch["status"] = input.status;
  if (input.expectedDeliveryDate !== undefined)
    patch["expected_delivery_date"] = input.expectedDeliveryDate || null;
  if (input.notes !== undefined) patch["notes"] = input.notes.trim();

  const { error: updErr } = await sb.from("orders").update(patch).eq("id", input.orderId);
  if (updErr) throw new Error(updErr.message);

  await sbRecordAuditLog(actor, "update_order_pricing", "order", input.orderId, {
    orderNumber: order.order_number,
    totalPaise: grandTotalPaise,
    packagingPaise,
    otherChargesPaise,
    status: patch["status"] ?? order.status,
  });

  return { totalPaise: grandTotalPaise };
}

// ============================================================================
// PRODUCTS, CATEGORIES, PACKAGING, INVENTORY, DISPATCH
// ============================================================================

export async function sbListAdminCatalog() {
  const sb = getSupabaseAdmin();
  const [catRes, products, packRes] = await Promise.all([
    sb.from("product_categories").select("*").order("sort_order", { ascending: true }),
    hydrateProducts(false),
    sb.from("packaging_variants").select("*, products(name)").order("name", { ascending: true }),
  ]);

  const categories: ProductCategoryRow[] = ((catRes.data ?? []) as Record<string, unknown>[]).map(
    (c) => ({
      id: String(c["id"]),
      slug: String(c["slug"]),
      name: String(c["name"]),
      description: String(c["description"] ?? ""),
      image_url: String(c["image_url"] ?? ""),
      sort_order: Number(c["sort_order"] ?? 0),
      is_active: boolNum(c["is_active"]),
      product_count: products.filter((p) => p.category_id === String(c["id"])).length,
    }),
  );

  const packagingVariants: PackagingVariantRow[] = (
    (packRes.data ?? []) as Record<string, unknown>[]
  ).map((pk) => ({
    id: String(pk["id"]),
    product_id: String(pk["product_id"]),
    product_name: (pk["products"] as { name?: string } | null)?.name ?? "",
    name: String(pk["name"]),
    pack_size: String(pk["pack_size"] ?? ""),
    unit: String(pk["unit"] ?? ""),
    material: String(pk["material"] ?? ""),
    notes: String(pk["notes"] ?? ""),
    is_active: boolNum(pk["is_active"]),
  }));

  return { categories, products, packagingVariants };
}

export async function sbSaveAdminProduct(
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
  const sb = getSupabaseAdmin();
  const baseSlug = slugify(input.name);
  if (!baseSlug) throw new Error("Enter a valid product name.");
  const { data: productId, error } = await sb.rpc("save_catalog_product", {
    payload: input,
    product_slug: baseSlug,
  });
  if (error || typeof productId !== "string")
    throw new Error(error?.message ?? "Could not save product.");

  await sbRecordAuditLog(
    actor,
    input.id ? "update_product" : "create_product",
    "product",
    productId,
    {
      name: input.name.trim(),
    },
  );
  return { id: productId, slug: baseSlug };
}

export async function sbDeleteAdminProduct(actor: StaffPrincipal, id: string) {
  const { error } = await getSupabaseAdmin().from("products").delete().eq("id", id);
  if (error) throw error;
  await sbRecordAuditLog(actor, "delete_product", "product", id, {});
  return true;
}

export async function sbToggleAdminProduct(
  actor: StaffPrincipal,
  input: {
    id: string;
    isActive?: boolean | undefined;
    isFeatured?: boolean | undefined;
    archived?: boolean | undefined;
  },
) {
  const sb = getSupabaseAdmin();
  const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (input.isActive !== undefined) patch["is_active"] = input.isActive;
  if (input.isFeatured !== undefined) patch["is_featured"] = input.isFeatured;
  if (input.archived !== undefined) {
    patch["archived_at"] = input.archived ? new Date().toISOString() : null;
    if (input.archived) patch["is_active"] = false;
  }
  const { error } = await sb.from("products").update(patch).eq("id", input.id);
  if (error) throw new Error(error.message);
  await sbRecordAuditLog(actor, "toggle_product", "product", input.id, input);
}

export async function sbSaveAdminCategory(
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
  const sb = getSupabaseAdmin();
  const slug = slugify(input.name);
  if (!slug) throw new Error("Category name is required.");
  const payload = {
    name: input.name.trim(),
    slug,
    description: input.description.trim(),
    image_url: input.imageUrl.trim(),
    sort_order: input.sortOrder,
    is_active: input.isActive,
    updated_at: new Date().toISOString(),
  };
  let id = input.id;
  if (id) {
    await sb.from("product_categories").update(payload).eq("id", id);
  } else {
    const { data, error } = await sb
      .from("product_categories")
      .insert(payload)
      .select("id")
      .single();
    if (error || !data) throw new Error(error?.message || "Failed to save category.");
    id = data.id as string;
  }
  await sbRecordAuditLog(actor, "save_category", "category", id, { name: input.name });
  return { id };
}

export async function sbDeleteAdminCategory(actor: StaffPrincipal, id: string) {
  const sb = getSupabaseAdmin();
  const { count, error: countError } = await sb
    .from("products")
    .select("id", { count: "exact", head: true })
    .eq("category_id", id);
  if (countError) throw new Error(countError.message);
  if ((count ?? 0) > 0)
    throw new Error(
      "Reassign all products, including archived products, before removing this category.",
    );
  const { error } = await sb.from("product_categories").delete().eq("id", id);
  if (error?.code === "23503")
    throw new Error(
      "A product was assigned to this category. Refresh and reassign it before removing the category.",
    );
  if (error) throw new Error(error.message);
  await sbRecordAuditLog(actor, "delete_category", "category", id);
}

export async function sbSaveAdminPackagingVariant(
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
  const sb = getSupabaseAdmin();
  const payload = {
    product_id: input.productId,
    name: input.name.trim(),
    pack_size: input.packSize.trim(),
    unit: input.unit.trim(),
    material: input.material.trim(),
    notes: input.notes.trim(),
    is_active: input.isActive,
    updated_at: new Date().toISOString(),
  };
  let id = input.id;
  if (id) {
    await sb.from("packaging_variants").update(payload).eq("id", id);
  } else {
    const { data, error } = await sb
      .from("packaging_variants")
      .insert(payload)
      .select("id")
      .single();
    if (error || !data) throw new Error(error?.message || "Failed to save packaging variant.");
    id = data.id as string;
  }
  await sbRecordAuditLog(actor, "save_packaging_variant", "packaging_variant", id);
  return { id };
}

export async function sbDeleteAdminPackagingVariant(actor: StaffPrincipal, id: string) {
  const sb = getSupabaseAdmin();
  await sb.from("packaging_variants").delete().eq("id", id);
  await sbRecordAuditLog(actor, "delete_packaging_variant", "packaging_variant", id);
}

export async function sbGetAdminInventory() {
  const sb = getSupabaseAdmin();
  const [invRes, movRes, business, reservedLines] = await Promise.all([
    sb.from("inventory").select("*").order("warehouse").order("product_name"),
    sb.from("stock_movements").select("*").order("created_at", { ascending: false }).limit(100),
    readSetting<BusinessProfile>("business_profile", DEFAULT_BUSINESS_PROFILE),
    getActiveReservedOrderLines(),
  ]);

  const appliedReservedByKey = new Map<string, number>();

  return {
    items: ((invRes.data ?? []) as Record<string, unknown>[]).map((i) => {
      const qtyMilli = Number(i["quantity_milliunits"] ?? 0);
      const reorderMilli = Number(i["reorder_level_milliunits"] ?? 0);
      const quantity = qtyMilli / 1000;
      const productName = String(i["product_name"]);
      const itemType = i["item_type"] as "product" | "packaging";
      const unit = String(i["unit"]);
      let reservedQuantity = 0;
      if (itemType === "product") {
        const key = `${productName.trim().toLowerCase()}::${unit.trim().toLowerCase()}`;
        const already = appliedReservedByKey.get(key) ?? 0;
        const totalReserved = computeReservedQuantityForUnit(reservedLines, productName, unit);
        reservedQuantity = Math.max(0, Math.round((totalReserved - already) * 1000) / 1000);
        appliedReservedByKey.set(key, already + reservedQuantity);
      }
      const netAvailableQuantity = Math.max(
        0,
        Math.round((quantity - reservedQuantity) * 1000) / 1000,
      );
      return {
        id: String(i["id"]),
        warehouse: String(i["warehouse"]),
        product_id: (i["product_id"] as string | null) ?? null,
        product_name: productName,
        item_type: itemType,
        unit,
        quantity_milliunits: qtyMilli,
        reorder_level_milliunits: reorderMilli,
        notes: String(i["notes"] ?? ""),
        updated_at: String(i["updated_at"]),
        quantity,
        reservedQuantity,
        netAvailableQuantity,
        reorderLevel: reorderMilli / 1000,
        isLowStock: reorderMilli > 0 && netAvailableQuantity * 1000 <= reorderMilli,
      };
    }),
    movements: ((movRes.data ?? []) as Record<string, unknown>[]).map((m) => ({
      id: String(m["id"]),
      warehouse: String(m["warehouse"]),
      product_name: String(m["product_name"]),
      unit: String(m["unit"]),
      delta_milliunits: Number(m["delta_milliunits"]),
      delta: Number(m["delta_milliunits"]) / 1000,
      movement_type: String(m["movement_type"]),
      reference: String(m["reference"] ?? ""),
      notes: String(m["notes"] ?? ""),
      created_at: String(m["created_at"]),
    })),
    workflowNote: business.inventoryWorkflowNote,
  };
}

export async function sbRecordStockMovement(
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
  const sb = getSupabaseAdmin();
  const deltaMilli = Math.round(input.quantityDelta * 1000);
  const reorderMilli =
    input.reorderLevel !== undefined ? Math.round(input.reorderLevel * 1000) : undefined;

  const { data: existing } = await sb
    .from("inventory")
    .select("id, quantity_milliunits")
    .eq("warehouse", input.warehouse.trim())
    .eq("product_name", input.productName.trim())
    .eq("item_type", input.itemType)
    .eq("unit", input.unit.trim())
    .maybeSingle();

  let invId: string;
  if (!existing) {
    if (deltaMilli < 0) {
      throw new Error("Cannot deduct stock for an item that has zero balance in this warehouse.");
    }
    const { data: created, error } = await sb
      .from("inventory")
      .insert({
        warehouse: input.warehouse.trim(),
        product_id: input.productId || null,
        product_name: input.productName.trim(),
        item_type: input.itemType,
        unit: input.unit.trim(),
        quantity_milliunits: deltaMilli,
        reorder_level_milliunits: Math.max(0, reorderMilli ?? 0),
        notes: input.notes.trim(),
      })
      .select("id")
      .single();
    if (error || !created) throw new Error(error?.message || "Failed to record inventory.");
    invId = created.id as string;
  } else {
    const nextBalance = Number(existing.quantity_milliunits) + deltaMilli;
    if (nextBalance < 0) {
      throw new Error(
        `Insufficient stock in ${input.warehouse}. Current balance is ${Number(existing.quantity_milliunits) / 1000} ${input.unit}.`,
      );
    }
    const patch: Record<string, unknown> = {
      quantity_milliunits: nextBalance,
      updated_at: new Date().toISOString(),
    };
    if (reorderMilli !== undefined) patch["reorder_level_milliunits"] = reorderMilli;
    const { error: updateErr } = await sb.from("inventory").update(patch).eq("id", existing.id);
    if (updateErr) throw new Error(updateErr.message);
    invId = existing.id as string;
  }

  await sb.from("stock_movements").insert({
    inventory_id: invId,
    warehouse: input.warehouse.trim(),
    product_name: input.productName.trim(),
    unit: input.unit.trim(),
    delta_milliunits: deltaMilli,
    movement_type: input.movementType,
    reference: input.reference.trim(),
    notes: input.notes.trim(),
    created_by: actor.isOwnerKey ? null : actor.id,
  });

  await sbRecordAuditLog(actor, "stock_movement", "inventory", invId, {
    productName: input.productName,
    delta: input.quantityDelta,
  });
}

export async function sbListAdminDispatches() {
  const sb = getSupabaseAdmin();
  const { data } = await sb
    .from("dispatches")
    .select("*, orders(order_number, customers(business_name))")
    .order("created_at", { ascending: false });

  return ((data ?? []) as Record<string, unknown>[]).map((d) => {
    const ord = d["orders"] as {
      order_number?: string;
      customers?: { business_name?: string } | null;
    } | null;
    return {
      id: String(d["id"]),
      dispatch_number: String(d["dispatch_number"]),
      order_id: String(d["order_id"]),
      order_number: ord?.order_number ?? "",
      customer_name: ord?.customers?.business_name ?? "",
      warehouse: String(d["warehouse"] ?? ""),
      transporter_name: String(d["transporter_name"] ?? ""),
      vehicle_number: String(d["vehicle_number"] ?? ""),
      lr_number: String(d["lr_number"] ?? ""),
      dispatch_date: String(d["dispatch_date"]),
      expected_arrival: (d["expected_arrival"] as string | null) ?? null,
      delivery_confirmed_at: (d["delivery_confirmed_at"] as string | null) ?? null,
      delivery_notes: String(d["delivery_notes"] ?? ""),
      document_url: String(d["document_url"] ?? ""),
      status: d["status"] as DispatchStatus,
      created_at: String(d["created_at"]),
    };
  });
}

export async function sbSaveAdminDispatch(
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
  const sb = getSupabaseAdmin();
  let dispatchId = input.id;
  const wh = input.warehouse.trim() || "Jaipur Main Mill";
  if (dispatchId) {
    await sb
      .from("dispatches")
      .update({
        warehouse: wh,
        transporter_name: input.transporterName.trim(),
        vehicle_number: input.vehicleNumber.trim(),
        lr_number: input.lrNumber.trim(),
        dispatch_date: input.dispatchDate,
        expected_arrival: input.expectedArrival || null,
        delivery_notes: input.deliveryNotes.trim(),
        document_url: input.documentUrl.trim(),
        status: input.status,
        ...(input.status === "Delivered"
          ? { delivery_confirmed_at: new Date().toISOString() }
          : {}),
        updated_at: new Date().toISOString(),
      })
      .eq("id", dispatchId);
  } else {
    const business = await readSetting<BusinessProfile>(
      "business_profile",
      DEFAULT_BUSINESS_PROFILE,
    );
    const num = await nextSequence("dispatch", business.dispatchPrefix || "PF-DSP");
    const { data, error } = await sb
      .from("dispatches")
      .insert({
        dispatch_number: num,
        order_id: input.orderId,
        warehouse: wh,
        transporter_name: input.transporterName.trim(),
        vehicle_number: input.vehicleNumber.trim(),
        lr_number: input.lrNumber.trim(),
        dispatch_date: input.dispatchDate,
        expected_arrival: input.expectedArrival || null,
        delivery_confirmed_at: input.status === "Delivered" ? new Date().toISOString() : null,
        delivery_notes: input.deliveryNotes.trim(),
        document_url: input.documentUrl.trim(),
        status: input.status,
        created_by: actor.isOwnerKey ? null : actor.id,
      })
      .select("id")
      .single();
    if (error || !data) throw new Error(error?.message || "Failed to save dispatch.");
    dispatchId = data.id as string;
  }

  if (input.status === "In Transit") {
    await sb
      .from("orders")
      .update({ status: "Dispatched", updated_at: new Date().toISOString() })
      .eq("id", input.orderId);
  } else if (input.status === "Delivered") {
    await sb
      .from("orders")
      .update({ status: "Delivered", updated_at: new Date().toISOString() })
      .eq("id", input.orderId);
  }

  // Automatically deduct dispatched items from stock AT MOST ONCE per order (never double-count!)
  let stockDeductedCount = 0;
  if (
    input.deductStock !== false &&
    (input.status === "In Transit" || input.status === "Delivered")
  ) {
    const { data: ord } = await sb
      .from("orders")
      .select("order_number")
      .eq("id", input.orderId)
      .maybeSingle();
    const orderRef = String(ord?.order_number ?? "");
    if (orderRef) {
      const { count: alreadyDeducted } = await sb
        .from("stock_movements")
        .select("id", { count: "exact", head: true })
        .eq("movement_type", "dispatch")
        .eq("reference", orderRef);

      if ((alreadyDeducted ?? 0) === 0) {
        const { data: orderItems } = await sb
          .from("order_items")
          .select("product_id, product_name, quantity, unit")
          .eq("order_id", input.orderId);

        for (const item of (orderItems ?? []) as Record<string, unknown>[]) {
          const qty = Number(item["quantity"] ?? 0);
          if (!(qty > 0)) continue;
          try {
            await sbRecordStockMovement(actor, {
              warehouse: wh,
              productId: (item["product_id"] as string | null) ?? null,
              productName: String(item["product_name"]),
              itemType: "product",
              unit: String(item["unit"] ?? "kg"),
              quantityDelta: -Math.abs(qty),
              movementType: "dispatch",
              reference: orderRef,
              notes: `Dispatched for order ${orderRef}`,
            });
            stockDeductedCount += 1;
          } catch {
            // Do not block dispatch if stock item wasn't pre-entered or has different unit
          }
        }
      }
    }
  }

  await sbRecordAuditLog(actor, "save_dispatch", "dispatch", dispatchId, {
    status: input.status,
    stockDeductedCount,
  });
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
  return { id: dispatchId, stockDeductedCount };
}

// ============================================================================
// CMS, DOCUMENTS, REPORTS, STAFF, SETTINGS, AUDIT
// ============================================================================

export async function sbGetAdminCmsData() {
  const sb = getSupabaseAdmin();
  const [homepage, pagesRes, mediaRes, testRes, faqRes] = await Promise.all([
    readSetting<HomepageCms>("homepage_cms", DEFAULT_HOMEPAGE_CMS),
    sb.from("website_pages").select("*").order("slug"),
    sb.from("media_assets").select("*").order("created_at", { ascending: false }),
    sb.from("testimonials").select("*").order("sort_order"),
    sb.from("faqs").select("*").order("sort_order"),
  ]);

  return {
    homepage,
    pages: ((pagesRes.data ?? []) as Record<string, unknown>[]).map(mapPageRow),
    media: (mediaRes.data ?? []) as MediaAssetRow[],
    testimonials: ((testRes.data ?? []) as Record<string, unknown>[]).map((t) => ({
      ...t,
      is_published: boolNum(t["is_published"]),
    })) as TestimonialRow[],
    faqs: ((faqRes.data ?? []) as Record<string, unknown>[]).map((f) => ({
      ...f,
      is_published: boolNum(f["is_published"]),
    })) as FaqRow[],
  };
}

export async function sbSaveAdminHomepage(actor: StaffPrincipal, homepage: HomepageCms) {
  const sb = getSupabaseAdmin();
  await sb.from("business_settings").upsert({
    setting_key: "homepage_cms",
    value_json: homepage,
    updated_by: actor.isOwnerKey ? null : actor.id,
    updated_at: new Date().toISOString(),
  });
  await sbRecordAuditLog(actor, "update_homepage_cms", "website_settings", "homepage_cms");
}

export async function sbSaveAdminWebsitePage(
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
  const sb = getSupabaseAdmin();
  await sb
    .from("website_pages")
    .update({
      title: input.title.trim(),
      eyebrow: input.eyebrow.trim(),
      subtitle: input.subtitle.trim(),
      content_json: { sections: input.sections },
      meta_title: input.metaTitle.trim(),
      meta_description: input.metaDescription.trim(),
      og_title: input.ogTitle.trim(),
      og_description: input.ogDescription.trim(),
      is_published: input.isPublished,
      updated_by: actor.isOwnerKey ? null : actor.id,
      updated_at: new Date().toISOString(),
    })
    .eq("slug", input.slug);
  await sbRecordAuditLog(actor, "update_website_page", "website_page", input.slug);
}

export async function sbDeleteMediaAsset(actor: StaffPrincipal, id: string) {
  const sb = getSupabaseAdmin();
  const { data: asset } = await sb
    .from("media_assets")
    .select("url, file_name")
    .eq("id", id)
    .single();
  if (!asset) throw new Error("Media asset not found.");
  await sb.from("media_assets").delete().eq("id", id);
  await sbRemoveStorageObject(asset.url, asset.file_name);
  await sbRecordAuditLog(actor, "delete_media", "media_asset", id);
}

export async function sbSaveTestimonial(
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
  const sb = getSupabaseAdmin();
  const payload = {
    author_name: input.authorName.trim(),
    company_name: input.companyName.trim(),
    role_title: input.roleTitle.trim(),
    quote: input.quote.trim(),
    is_published: input.isPublished,
    sort_order: input.sortOrder,
    updated_at: new Date().toISOString(),
  };
  let id = input.id;
  if (id) {
    await sb.from("testimonials").update(payload).eq("id", id);
  } else {
    const { data, error } = await sb.from("testimonials").insert(payload).select("id").single();
    if (error || !data) throw new Error(error?.message || "Failed to save testimonial.");
    id = data.id as string;
  }
  await sbRecordAuditLog(actor, "save_testimonial", "testimonial", id);
  return { id };
}

export async function sbDeleteTestimonial(actor: StaffPrincipal, id: string) {
  const sb = getSupabaseAdmin();
  await sb.from("testimonials").delete().eq("id", id);
  await sbRecordAuditLog(actor, "delete_testimonial", "testimonial", id);
}

export async function sbSaveFaq(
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
  const sb = getSupabaseAdmin();
  const payload = {
    question: input.question.trim(),
    answer: input.answer.trim(),
    category: input.category.trim() || "General",
    is_published: input.isPublished,
    sort_order: input.sortOrder,
    updated_at: new Date().toISOString(),
  };
  let id = input.id;
  if (id) {
    const { error } = await sb.from("faqs").update(payload).eq("id", id).select("id").single();
    if (error) throw new Error(error.message);
  } else {
    const { data, error } = await sb.from("faqs").insert(payload).select("id").single();
    if (error || !data) throw new Error(error?.message || "Failed to save FAQ.");
    id = data.id as string;
  }
  await sbRecordAuditLog(actor, "save_faq", "faq", id);
  return { id };
}

export async function sbDeleteFaq(actor: StaffPrincipal, id: string) {
  const sb = getSupabaseAdmin();
  const { error } = await sb.from("faqs").delete().eq("id", id);
  if (error) throw new Error(error.message);
  await sbRecordAuditLog(actor, "delete_faq", "faq", id);
}

export async function sbListAdminDocuments() {
  const sb = getSupabaseAdmin();
  const { data } = await sb
    .from("documents")
    .select("*, products(name)")
    .order("created_at", { ascending: false });
  return ((data ?? []) as Record<string, unknown>[]).map((d) => ({
    ...d,
    is_confidential: boolNum(d["is_confidential"]),
    product_name: (d["products"] as { name?: string } | null)?.name ?? null,
  })) as DocumentRow[];
}

export async function sbDeleteAdminDocument(actor: StaffPrincipal, id: string) {
  const sb = getSupabaseAdmin();
  const { data: doc } = await sb
    .from("documents")
    .select("file_url, file_name")
    .eq("id", id)
    .single();
  if (!doc) throw new Error("Document not found.");
  await sb.from("documents").delete().eq("id", id);
  await sbRemoveStorageObject(doc.file_url, doc.file_name);
  await sbRecordAuditLog(actor, "delete_document", "document", id);
}

export async function sbGetAdminReports() {
  const sb = getSupabaseAdmin();
  const [enqRes, ordRes, itemRes, custRes, profRes, quoteRes] = await Promise.all([
    sb.from("enquiries").select("status, lost_reason, assigned_to, created_at"),
    sb
      .from("orders")
      .select("id, order_number, customer_id, total_paise, paid_paise, payment_status, created_at"),
    sb.from("order_items").select("order_id, product_name, quantity, line_total_paise"),
    sb.from("customers").select("id, business_name"),
    sb.from("profiles").select("id, full_name, email"),
    sb.from("quotations").select("created_by"),
  ]);

  const enquiries = (enqRes.data ?? []) as {
    status: string;
    lost_reason: string;
    assigned_to: string | null;
    created_at: string;
  }[];
  const orders = (ordRes.data ?? []) as {
    id: string;
    order_number: string;
    customer_id: string;
    total_paise: number;
    paid_paise: number;
    payment_status: string;
    created_at: string;
  }[];
  const items = (itemRes.data ?? []) as {
    order_id: string;
    product_name: string;
    quantity: number;
    line_total_paise: number;
  }[];
  const custMap = new Map(
    ((custRes.data ?? []) as { id: string; business_name: string }[]).map((c) => [
      c.id,
      c.business_name,
    ]),
  );

  const monthMap = new Map<string, { total: number; won: number; lost: number }>();
  const lostMap = new Map<string, number>();
  for (const e of enquiries) {
    const m = e.created_at.slice(0, 7);
    const cur = monthMap.get(m) ?? { total: 0, won: 0, lost: 0 };
    cur.total += 1;
    if (e.status === "Won") cur.won += 1;
    if (e.status === "Lost") {
      cur.lost += 1;
      const reason = e.lost_reason?.trim() || "Unspecified";
      lostMap.set(reason, (lostMap.get(reason) ?? 0) + 1);
    }
    monthMap.set(m, cur);
  }

  const prodMap = new Map<string, { orders: Set<string>; qty: number; paise: number }>();
  for (const i of items) {
    const cur = prodMap.get(i.product_name) ?? { orders: new Set(), qty: 0, paise: 0 };
    cur.orders.add(i.order_id);
    cur.qty += Number(i.quantity);
    cur.paise += Number(i.line_total_paise);
    prodMap.set(i.product_name, cur);
  }

  const custSales = new Map<string, { count: number; total: number; paid: number }>();
  for (const o of orders) {
    const name = custMap.get(o.customer_id) ?? "Unknown";
    const cur = custSales.get(name) ?? { count: 0, total: 0, paid: 0 };
    cur.count += 1;
    cur.total += Number(o.total_paise);
    cur.paid += Number(o.paid_paise);
    custSales.set(name, cur);
  }

  const total = enquiries.length;
  const won = enquiries.filter((e) => e.status === "Won").length;
  const lost = enquiries.filter((e) => e.status === "Lost").length;

  return {
    monthlyEnquiries: [...monthMap.entries()]
      .sort(([a], [b]) => b.localeCompare(a))
      .map(([month, v]) => ({ month, ...v })),
    conversionSummary: {
      total,
      won,
      lost,
      open: total - won - lost,
      rate: total > 0 ? Number(((won / total) * 100).toFixed(1)) : 0,
    },
    salesByProduct: [...prodMap.entries()]
      .sort((a, b) => b[1].paise - a[1].paise)
      .map(([product_name, v]) => ({
        product_name,
        order_count: v.orders.size,
        total_quantity: v.qty,
        total_paise: v.paise,
      })),
    salesByCustomer: [...custSales.entries()]
      .sort((a, b) => b[1].total - a[1].total)
      .map(([business_name, v]) => ({
        business_name,
        order_count: v.count,
        total_paise: v.total,
        paid_paise: v.paid,
      })),
    lostReasons: [...lostMap.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([lost_reason, count]) => ({ lost_reason, count })),
    outstandingPayments: orders
      .filter((o) => Number(o.total_paise) > Number(o.paid_paise))
      .map((o) => ({
        order_number: o.order_number,
        business_name: custMap.get(o.customer_id) ?? "Unknown",
        total_paise: Number(o.total_paise),
        paid_paise: Number(o.paid_paise),
        outstanding_paise: Number(o.total_paise) - Number(o.paid_paise),
        payment_status: o.payment_status,
        created_at: o.created_at,
      })),
    staffPerformance: (
      (profRes.data ?? []) as { id: string; full_name: string; email: string }[]
    ).map((p) => ({
      full_name: p.full_name,
      email: p.email,
      assigned_enquiries: enquiries.filter((e) => e.assigned_to === p.id).length,
      won_enquiries: enquiries.filter((e) => e.assigned_to === p.id && e.status === "Won").length,
      quotations_created: ((quoteRes.data ?? []) as { created_by: string | null }[]).filter(
        (q) => q.created_by === p.id,
      ).length,
    })),
  };
}

export async function sbGetAdminStaffAndRoles() {
  const sb = getSupabaseAdmin();
  const [profRes, roleRes, permRes, rpRes] = await Promise.all([
    sb
      .from("profiles")
      .select(
        "id, email, full_name, phone, role_id, is_active, last_login_at, created_at, roles(name)",
      )
      .order("created_at"),
    sb.from("roles").select("*").order("name"),
    sb.from("permissions").select("*").order("module").order("code"),
    sb.from("role_permissions").select("*"),
  ]);

  return {
    profiles: ((profRes.data ?? []) as Record<string, unknown>[]).map((p) => ({
      id: String(p["id"]),
      email: String(p["email"]),
      full_name: String(p["full_name"]),
      phone: String(p["phone"] ?? ""),
      role_id: String(p["role_id"]),
      role_name: (p["roles"] as { name?: string } | null)?.name ?? "",
      is_active: boolNum(p["is_active"]),
      last_login_at: (p["last_login_at"] as string | null) ?? null,
      created_at: String(p["created_at"]),
    })),
    roles: ((roleRes.data ?? []) as Record<string, unknown>[]).map((r) => ({
      id: String(r["id"]),
      name: String(r["name"]),
      description: String(r["description"] ?? ""),
      is_system: boolNum(r["is_system"]),
    })),
    permissions: (permRes.data ?? []) as {
      id: string;
      code: string;
      module: string;
      description: string;
    }[],
    rolePerms: (rpRes.data ?? []) as { role_id: string; permission_id: string }[],
  };
}

export async function sbCreateStaffMember(
  actor: StaffPrincipal,
  input: { fullName: string; email: string; phone: string; roleId: string; password: string },
) {
  const sb = getSupabaseAdmin();
  const email = input.email.trim().toLowerCase();
  const { data: exists } = await sb.from("profiles").select("id").eq("email", email).maybeSingle();
  if (exists) throw new Error("A staff account with this email already exists.");

  const { data: createdAuth, error: authErr } = await sb.auth.admin.createUser({
    email,
    password: input.password,
    email_confirm: true,
    user_metadata: { full_name: input.fullName.trim() },
  });
  if (authErr || !createdAuth.user) {
    throw new Error(authErr?.message || "Failed to create Supabase Auth user.");
  }

  const { data: prof, error: profErr } = await sb
    .from("profiles")
    .insert({
      auth_user_id: createdAuth.user.id,
      email,
      full_name: input.fullName.trim(),
      phone: input.phone.trim(),
      role_id: input.roleId,
      password_hash: "supabase-auth-managed",
      is_active: true,
    })
    .select("id")
    .single();
  if (profErr || !prof) {
    await sb.auth.admin.deleteUser(createdAuth.user.id);
    throw new Error(profErr?.message || "Failed to create staff profile.");
  }

  await sbRecordAuditLog(actor, "create_staff", "profile", prof.id, { email });
  return { id: prof.id as string };
}

export async function sbUpdateStaffMember(
  actor: StaffPrincipal,
  input: { id: string; fullName: string; phone: string; roleId: string; isActive: boolean },
) {
  if (input.id === actor.id && !input.isActive) {
    throw new Error("You cannot disable your own active administrator account.");
  }
  if (input.id === actor.id && input.roleId !== actor.roleId) {
    throw new Error("Use another Super Admin account to change your own role.");
  }
  const sb = getSupabaseAdmin();
  const { error } = await sb
    .from("profiles")
    .update({
      full_name: input.fullName.trim(),
      phone: input.phone.trim(),
      role_id: input.roleId,
      is_active: input.isActive,
      updated_at: new Date().toISOString(),
    })
    .eq("id", input.id);
  if (error) throw new Error(error.message);
  if (!input.isActive) {
    await sb.from("staff_sessions").delete().eq("profile_id", input.id);
  }
  await sbRecordAuditLog(actor, "update_staff", "profile", input.id, { isActive: input.isActive });
}

export async function sbResetStaffPassword(
  actor: StaffPrincipal,
  staffId: string,
  newPassword: string,
) {
  const sb = getSupabaseAdmin();
  const { data: prof } = await sb
    .from("profiles")
    .select("auth_user_id")
    .eq("id", staffId)
    .single();
  if (prof?.auth_user_id) {
    const { error } = await sb.auth.admin.updateUserById(prof.auth_user_id, {
      password: newPassword,
    });
    if (error) throw new Error(error.message);
  }
  await sb.from("staff_sessions").delete().eq("profile_id", staffId);
  await sbRecordAuditLog(actor, "reset_staff_password", "profile", staffId);
}

export async function sbUpdateRolePermissions(
  actor: StaffPrincipal,
  roleId: string,
  permissionIds: string[],
) {
  const sb = getSupabaseAdmin();
  const { data: role } = await sb.from("roles").select("name").eq("id", roleId).single();
  if (!role) throw new Error("Role not found.");
  if (role.name === "Super Admin") throw new Error("Super Admin permissions cannot be restricted.");
  const { error: delErr } = await sb.from("role_permissions").delete().eq("role_id", roleId);
  if (delErr) throw new Error(delErr.message);
  if (permissionIds.length) {
    const { error: insErr } = await sb
      .from("role_permissions")
      .insert(permissionIds.map((pid) => ({ role_id: roleId, permission_id: pid })));
    if (insErr) throw new Error(insErr.message);
  }
  await sbRecordAuditLog(actor, "update_role_permissions", "role", roleId, {
    roleName: role.name,
  });
}

export async function sbGetAdminSettings() {
  const [business, integrations, supabaseStatus] = await Promise.all([
    readSetting<BusinessProfile>("business_profile", DEFAULT_BUSINESS_PROFILE),
    readSetting<IntegrationsConfig>("integrations", DEFAULT_INTEGRATIONS),
    verifySupabaseConnection(),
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
}

export async function sbSaveAdminSettings(
  actor: StaffPrincipal,
  input: { business: BusinessProfile; integrations: IntegrationsConfig },
) {
  const sb = getSupabaseAdmin();
  const now = new Date().toISOString();
  const { error } = await sb.from("business_settings").upsert([
    {
      setting_key: "business_profile",
      value_json: input.business,
      updated_by: actor.isOwnerKey ? null : actor.id,
      updated_at: now,
    },
    {
      setting_key: "integrations",
      value_json: input.integrations,
      updated_by: actor.isOwnerKey ? null : actor.id,
      updated_at: now,
    },
  ]);
  if (error) throw new Error(error.message);
  await sbRecordAuditLog(actor, "update_settings", "business_settings", "all");
}

export async function sbGetAdminAuditLogs() {
  const sb = getSupabaseAdmin();
  const [auditRes, loginRes, notificationLogs] = await Promise.all([
    sb.from("audit_logs").select("*").order("created_at", { ascending: false }).limit(200),
    sb.from("login_history").select("*").order("created_at", { ascending: false }).limit(100),
    listRecentNotificationDeliveryLogs(100),
  ]);
  return {
    auditLogs: ((auditRes.data ?? []) as Record<string, unknown>[]).map((a) => ({
      id: String(a["id"]),
      actor_email: String(a["actor_email"]),
      action: String(a["action"]),
      entity_type: String(a["entity_type"]),
      entity_id: String(a["entity_id"] ?? ""),
      details_json: JSON.stringify(a["details_json"] ?? {}),
      created_at: String(a["created_at"]),
    })),
    loginHistory: ((loginRes.data ?? []) as Record<string, unknown>[]).map((l) => ({
      id: String(l["id"]),
      email: String(l["email"]),
      succeeded: boolNum(l["succeeded"]),
      reason: String(l["reason"] ?? ""),
      created_at: String(l["created_at"]),
    })),
    notificationLogs,
  };
}

export async function sbMarkNotificationsRead(actor: StaffPrincipal) {
  const sb = getSupabaseAdmin();
  const { error } = await sb.from("notifications").update({ is_read: true }).eq("is_read", false);
  if (error) throw new Error(error.message || "Could not update notification read status.");
  await sbRecordAuditLog(actor, "mark_notifications_read", "notification", "all");
}

export type PublicQuoteItemSummary = {
  productName: string;
  packaging: string;
  quantity: number;
  unit: string;
  unitPricePaise: number;
  gstRateBps: number;
  lineTotalPaise: number;
};

export type PublicQuoteHistoryEntry = {
  quotationNumber: string;
  status: string;
  totalPaise: number;
  createdAt: string;
  notes: string;
};

export type PublicQuoteSummary = {
  id: string;
  quotationNumber: string | null;
  company: string;
  contactPerson: string;
  deliveryLocation: string;
  packagingPreference: string;
  product: string;
  quantity: string;
  status: "new" | "quoted" | "changes_requested" | "accepted" | "rejected";
  unitPrice: number;
  discountRupees: number;
  gstRupees: number;
  packagingCharge: number;
  transportCharge: number;
  total: number;
  paymentTerms: string;
  validityDate: string | null;
  notes: string;
  customerChangeNote: string;
  items: PublicQuoteItemSummary[];
  history: PublicQuoteHistoryEntry[];
};

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function mapPublicQuoteStatus(
  quotationStatus?: string | null,
  enquiryStatus?: string | null,
): PublicQuoteSummary["status"] {
  if (quotationStatus === "Accepted" || enquiryStatus === "Won") return "accepted";
  if (quotationStatus === "Rejected" || quotationStatus === "Expired" || enquiryStatus === "Lost")
    return "rejected";
  if (enquiryStatus === "Negotiation") return "changes_requested";
  if (quotationStatus === "Sent" || enquiryStatus === "Quotation Sent") return "quoted";
  return "new";
}

export async function sbGetPublicQuoteByRef(ref: string): Promise<PublicQuoteSummary | null> {
  const clean = ref.trim();
  // Public links carry the record's random UUID; sequential reference codes are guessable.
  if (!UUID_RE.test(clean)) return null;
  const sb = getSupabaseAdmin();

  let enquiry: Record<string, unknown> | null = null;
  let allQuotes: Record<string, unknown>[] = [];
  let quotation: Record<string, unknown> | null = null;

  // 1. Lookup in enquiries by enquiry_code (or UUID)
  const enqQuery = sb
    .from("enquiries")
    .select(
      "id, enquiry_code, full_name, company_name, product_name, quantity, unit, packaging_preference, delivery_location, requirements, status",
    );
  const { data: enqData } = await enqQuery.eq("id", clean).maybeSingle();

  if (enqData) {
    enquiry = enqData as Record<string, unknown>;
    const { data: qRows } = await sb
      .from("quotations")
      .select("*")
      .eq("enquiry_id", String(enquiry["id"]))
      .neq("status", "Draft")
      .order("created_at", { ascending: false });
    allQuotes = (qRows ?? []) as Record<string, unknown>[];
    quotation = allQuotes[0] ?? null;
  } else {
    // 2. Lookup in quotations by quotation_number (or UUID)
    const qtQuery = sb.from("quotations").select("*");
    const { data: qtData } = await qtQuery.eq("id", clean).maybeSingle();
    if (!qtData) return null;
    quotation = qtData as Record<string, unknown>;
    allQuotes = [quotation];
    if (quotation["enquiry_id"]) {
      const { data: linkedEnq } = await sb
        .from("enquiries")
        .select(
          "id, enquiry_code, full_name, company_name, product_name, quantity, unit, packaging_preference, delivery_location, requirements, status",
        )
        .eq("id", String(quotation["enquiry_id"]))
        .maybeSingle();
      enquiry = (linkedEnq as Record<string, unknown> | null) ?? null;
      if (enquiry) {
        const { data: siblingRows } = await sb
          .from("quotations")
          .select("*")
          .eq("enquiry_id", String(enquiry["id"]))
          .neq("status", "Draft")
          .order("created_at", { ascending: false });
        if (siblingRows && siblingRows.length > 0) {
          allQuotes = siblingRows as Record<string, unknown>[];
        }
      }
    }
  }

  let items: PublicQuoteItemSummary[] = [];
  if (quotation) {
    const { data: qItems } = await sb
      .from("quotation_items")
      .select("*")
      .eq("quotation_id", String(quotation["id"]));
    items = ((qItems ?? []) as Record<string, unknown>[]).map((i) => ({
      productName: String(i["product_name"] ?? ""),
      packaging: String(i["packaging"] ?? ""),
      quantity: Number(i["quantity"] ?? 0),
      unit: String(i["unit"] ?? ""),
      unitPricePaise: Number(i["unit_price_paise"] ?? 0),
      gstRateBps: Number(i["gst_rate_bps"] ?? 0),
      lineTotalPaise: Number(i["line_total_paise"] ?? 0),
    }));
  }

  let customerChangeNote = "";
  if (enquiry) {
    const { data: notesRows } = await sb
      .from("enquiry_notes")
      .select("note, author_name")
      .eq("enquiry_id", String(enquiry["id"]))
      .order("created_at", { ascending: false })
      .limit(5);
    const changeNote = ((notesRows ?? []) as Record<string, unknown>[]).find((n) =>
      String(n["note"] ?? "").startsWith("[Customer Change Request]"),
    );
    if (changeNote) {
      customerChangeNote = String(changeNote["note"]).replace(
        /^\[Customer Change Request\]\s*/,
        "",
      );
    }
  }

  const history: PublicQuoteHistoryEntry[] = allQuotes.map((q) => ({
    quotationNumber: String(q["quotation_number"] ?? ""),
    status: String(q["status"] ?? "Sent"),
    totalPaise: Number(q["total_paise"] ?? 0),
    createdAt: String(q["created_at"] ?? ""),
    notes: String(q["notes"] ?? ""),
  }));

  if (!enquiry && quotation) {
    const { data: cust } = await sb
      .from("customers")
      .select("business_name, contact_person")
      .eq("id", String(quotation["customer_id"]))
      .maybeSingle();
    const firstItem = items[0];
    const subtotalPaise = Number(quotation["subtotal_paise"] ?? 0);
    const discountPaise = Number(quotation["discount_paise"] ?? 0);
    const taxPaise = Number(quotation["tax_paise"] ?? 0);
    const freightPaise = Number(quotation["freight_paise"] ?? 0);
    return {
      id: String(quotation["quotation_number"]),
      quotationNumber: String(quotation["quotation_number"]),
      company: String((cust as Record<string, unknown> | null)?.["business_name"] ?? "Customer"),
      contactPerson: String((cust as Record<string, unknown> | null)?.["contact_person"] ?? ""),
      deliveryLocation: "",
      packagingPreference: firstItem?.packaging ?? "",
      product: firstItem?.productName ?? "Prime Fresh Product",
      quantity: firstItem ? `${firstItem.quantity} ${firstItem.unit}` : "Bulk",
      status: mapPublicQuoteStatus(String(quotation["status"]), null),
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

  const qtyText = `${enquiry["quantity"]} ${enquiry["unit"]}`;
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
    quantity: qtyText,
    status: mapPublicQuoteStatus(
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
}

export async function sbRespondToPublicQuote(
  ref: string,
  decision: "accepted" | "rejected" | "changes_requested",
  note = "",
): Promise<PublicQuoteSummary> {
  const clean = ref.trim();
  const cleanNote = note.trim();
  if (decision === "changes_requested" && cleanNote.length < 3) {
    throw new Error("Please describe the pricing or packaging changes you are requesting.");
  }
  if (!UUID_RE.test(clean)) {
    throw new Error("No active sent quotation was found for this reference.");
  }
  const sb = getSupabaseAdmin();

  let quotationId: string | null = null;
  let quotationNumber = "";
  let enquiryId: string | null = null;
  let companyName = "Customer";
  let refLabel = clean;

  const enqQuery = sb.from("enquiries").select("id, enquiry_code, company_name");
  const { data: enqData } = await enqQuery.eq("id", clean).maybeSingle();

  if (enqData) {
    const e = enqData as Record<string, unknown>;
    enquiryId = String(e["id"]);
    companyName = String(e["company_name"] || "Customer");
    refLabel = String(e["enquiry_code"]);
    const { data: qRows } = await sb
      .from("quotations")
      .select("id, quotation_number, status")
      .eq("enquiry_id", enquiryId)
      .eq("status", "Sent")
      .order("created_at", { ascending: false })
      .limit(1);
    const activeQ = (qRows ?? [])[0] as Record<string, unknown> | undefined;
    if (activeQ) {
      quotationId = String(activeQ["id"]);
      quotationNumber = String(activeQ["quotation_number"] ?? "");
    }
  } else {
    const qtQuery = sb.from("quotations").select("id, quotation_number, enquiry_id, status");
    const { data: qtData } = await qtQuery.eq("id", clean).maybeSingle();
    if (qtData) {
      const q = qtData as Record<string, unknown>;
      if (String(q["status"]) !== "Sent") {
        throw new Error("This quotation is no longer awaiting a response.");
      }
      quotationId = String(q["id"]);
      quotationNumber = String(q["quotation_number"] ?? "");
      enquiryId = q["enquiry_id"] ? String(q["enquiry_id"]) : null;
      refLabel = quotationNumber;
    }
  }

  if (!quotationId) {
    throw new Error("No active sent quotation was found for this reference.");
  }

  const now = new Date().toISOString();

  if (decision === "changes_requested") {
    if (enquiryId) {
      await sb
        .from("enquiries")
        .update({ status: "Negotiation", updated_at: now })
        .eq("id", enquiryId);
      await sb.from("enquiry_notes").insert({
        enquiry_id: enquiryId,
        author_id: null,
        author_name: `${companyName} (Customer)`,
        note: `[Customer Change Request] ${quotationNumber ? `(${quotationNumber}) ` : ""}${cleanNote}`,
      });
    }
    await sb.from("notifications").insert({
      title: `Changes Requested on Quotation — ${refLabel}`,
      body: `${companyName} requested changes: ${cleanNote}`,
      kind: "quotation",
      entity_type: "quotation",
      entity_id: quotationId,
    });
    await sb.from("audit_logs").insert({
      actor_id: null,
      actor_email: "customer@public-quote",
      action: "customer_request_quotation_changes",
      entity_type: "quotation",
      entity_id: quotationId,
      details_json: { reference: refLabel, quotationNumber, note: cleanNote },
    });
  } else {
    const nextQtStatus = decision === "accepted" ? "Accepted" : "Rejected";
    const nextEnqStatus = decision === "accepted" ? "Won" : "Lost";

    await sb
      .from("quotations")
      .update({ status: nextQtStatus, updated_at: now })
      .eq("id", quotationId);

    if (enquiryId) {
      await sb
        .from("enquiries")
        .update({
          status: nextEnqStatus,
          ...(decision === "rejected" && cleanNote ? { lost_reason: cleanNote } : {}),
          updated_at: now,
        })
        .eq("id", enquiryId);
      if (cleanNote) {
        await sb.from("enquiry_notes").insert({
          enquiry_id: enquiryId,
          author_id: null,
          author_name: `${companyName} (Customer)`,
          note: `[Customer ${nextQtStatus}] ${cleanNote}`,
        });
      }
    }

    await sb.from("notifications").insert({
      title: `Quotation ${nextQtStatus} — ${refLabel}`,
      body: `${companyName} ${decision} quotation ${quotationNumber || refLabel}.${cleanNote ? ` Note: ${cleanNote}` : ""}`,
      kind: "quotation",
      entity_type: "quotation",
      entity_id: quotationId,
    });

    await sb.from("audit_logs").insert({
      actor_id: null,
      actor_email: "customer@public-quote",
      action: decision === "accepted" ? "customer_accept_quotation" : "customer_reject_quotation",
      entity_type: "quotation",
      entity_id: quotationId,
      details_json: { reference: refLabel, decision, note: cleanNote },
    });
  }

  const updated = await sbGetPublicQuoteByRef(clean);
  if (!updated) throw new Error("Could not load updated quotation.");
  return updated;
}
