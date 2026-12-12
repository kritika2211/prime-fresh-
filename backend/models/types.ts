import { z } from "zod";
import type { PermissionCode } from "@backend/middlewares/rbac";

export const ENQUIRY_STATUSES = [
  "New",
  "Contacted",
  "Requirement Confirmed",
  "Quotation Sent",
  "Negotiation",
  "Won",
  "Lost",
] as const;
export type EnquiryStatus = (typeof ENQUIRY_STATUSES)[number];

export const QUOTATION_STATUSES = [
  "Draft",
  "Sent",
  "Accepted",
  "Rejected",
  "Expired",
] as const;
export type QuotationStatus = (typeof QUOTATION_STATUSES)[number];

export const ORDER_STATUSES = [
  "Pending",
  "Confirmed",
  "Processing",
  "Ready for Dispatch",
  "Dispatched",
  "Delivered",
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const PAYMENT_STATUSES = ["Unpaid", "Partial", "Paid"] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export const BUYER_CATEGORIES = [
  "Edible Oil Brand / Private Label",
  "FMCG / Food Manufacturer",
  "Wholesale Distributor",
  "Commodity Trader / Broker",
  "HORECA / Institutional Buyer",
  "Animal Feed / Agro Buyer",
  "Export Buyer",
  "Other Commercial Buyer",
] as const;

export const QUANTITY_UNITS = ["kg", "tonnes", "litres", "tins", "drums", "bags"] as const;
export type QuantityUnit = (typeof QUANTITY_UNITS)[number];

export const DOCUMENT_CATEGORIES = [
  "FSSAI",
  "GST",
  "Datasheet",
  "Quality",
  "Certificate",
  "Dispatch",
] as const;
export type DocumentCategory = (typeof DOCUMENT_CATEGORIES)[number];

export const DISPATCH_STATUSES = ["Scheduled", "In Transit", "Delivered"] as const;
export type DispatchStatus = (typeof DISPATCH_STATUSES)[number];

export const GSTIN_REGEX = /^([0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1})?$/;
export const PHONE_REGEX = /^[+\d\s().-]{7,25}$/;

export const ENQUIRY_REQUEST_TYPES = ["rfq", "direct_order"] as const;
export type EnquiryRequestType = (typeof ENQUIRY_REQUEST_TYPES)[number];

export const publicEnquirySchema = z.object({
  requestId: z.string().uuid(),
  requestType: z.enum(ENQUIRY_REQUEST_TYPES).optional().default("rfq"),
  fullName: z.string().trim().min(2, "Enter your full name.").max(120),
  companyName: z.string().trim().min(1, "Enter your company or business name.").max(160),
  email: z.string().trim().email("Enter a valid business email address.").max(254),
  phone: z
    .string()
    .trim()
    .regex(PHONE_REGEX, "Enter a valid phone number.")
    .refine(
      (v) => /^\d{7,15}$/.test(v.replace(/\D/g, "")),
      "Phone number must contain 7 to 15 digits.",
    ),
  gstin: z
    .string()
    .trim()
    .toUpperCase()
    .refine(
      (v) => v === "" || /^[A-Z0-9]{15}$/.test(v),
      "GSTIN must be 15 alphanumeric characters if provided.",
    ),
  buyerCategory: z.string().trim().min(1, "Select a buyer category.").max(100),
  productName: z.string().trim().min(1, "Select or enter a product.").max(160),
  productId: z.string().uuid().optional().or(z.literal("")),
  quantity: z.number().finite().positive("Enter a quantity greater than zero.").max(10_000_000),
  unit: z.enum(QUANTITY_UNITS),
  packagingPreference: z.string().trim().max(160),
  deliveryLocation: z.string().trim().min(2, "Enter the delivery city, state, or pincode.").max(200),
  requirements: z.string().trim().max(3000),
  websiteHoneypot: z.string().max(200).optional().default(""),
});

export type PublicEnquiryInput = z.infer<typeof publicEnquirySchema>;

export const quotationLineSchema = z.object({
  productId: z.string().uuid().optional().or(z.literal("")),
  productName: z.string().trim().min(1).max(160),
  packaging: z.string().trim().max(160).default(""),
  quantity: z.number().finite().positive().max(10_000_000),
  unit: z.string().trim().min(1).max(40),
  unitPricePaise: z.number().int().min(0).max(1_000_000_000),
  gstRateBps: z.number().int().min(0).max(10000),
});

export type QuotationLineInput = z.infer<typeof quotationLineSchema>;

export type CalculatedLine = QuotationLineInput & {
  lineSubtotalPaise: number;
  lineTaxPaise: number;
  lineTotalPaise: number;
};

export type QuotationCalculation = {
  items: CalculatedLine[];
  subtotalPaise: number;
  discountPaise: number;
  taxPaise: number;
  freightPaise: number;
  totalPaise: number;
};

/**
 * Server-side authoritative financial calculation in paise (integer minor units).
 * Allocates invoice-level discount proportionally across lines before applying line GST.
 */
export function calculateQuotationTotals(
  rawLines: QuotationLineInput[],
  discountPaise: number,
  freightPaise: number,
): QuotationCalculation {
  if (!rawLines.length) throw new Error("At least one product line is required.");
  if (!Number.isInteger(discountPaise) || discountPaise < 0)
    throw new Error("Discount must be a non-negative integer.");
  if (!Number.isInteger(freightPaise) || freightPaise < 0)
    throw new Error("Freight must be a non-negative integer.");

  const lineSubtotals = rawLines.map((line) => {
    const sub = Math.round(line.quantity * line.unitPricePaise);
    if (!Number.isSafeInteger(sub) || sub < 0) throw new Error("Invalid line amount.");
    return sub;
  });

  const subtotalPaise = lineSubtotals.reduce((acc, v) => acc + v, 0);
  if (discountPaise > subtotalPaise) {
    throw new Error("Discount cannot exceed the subtotal of goods.");
  }

  let remainingDiscount = discountPaise;
  const items: CalculatedLine[] = rawLines.map((line, index) => {
    const lineSubtotalPaise = lineSubtotals[index]!;
    const discountShare =
      index === rawLines.length - 1
        ? remainingDiscount
        : Math.min(
            remainingDiscount,
            Math.floor(discountPaise * (lineSubtotalPaise / (subtotalPaise || 1))),
          );
    remainingDiscount -= discountShare;
    const taxableBase = Math.max(0, lineSubtotalPaise - discountShare);
    const lineTaxPaise = Math.round((taxableBase * line.gstRateBps) / 10000);
    const lineTotalPaise = taxableBase + lineTaxPaise;
    return {
      ...line,
      lineSubtotalPaise,
      lineTaxPaise,
      lineTotalPaise,
    };
  });

  const taxPaise = items.reduce((acc, item) => acc + item.lineTaxPaise, 0);
  const totalPaise = subtotalPaise - discountPaise + taxPaise + freightPaise;
  if (!Number.isSafeInteger(totalPaise) || totalPaise > 1_000_000_000_000) {
    throw new Error("Quotation total exceeds the supported financial limit.");
  }

  return {
    items,
    subtotalPaise,
    discountPaise,
    taxPaise,
    freightPaise,
    totalPaise,
  };
}

export function formatINR(paise: number): string {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 2,
  }).format((paise || 0) / 100);
}

export function formatDateIN(value: string | null | undefined): string {
  if (!value) return "—";
  const d = new Date(value.includes("T") ? value : value.replace(" ", "T") + "Z");
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "Asia/Kolkata",
  });
}

export type StaffPrincipal = {
  id: string;
  email: string;
  fullName: string;
  roleId: string;
  roleName: string;
  permissions: PermissionCode[];
  isOwnerKey?: boolean;
};

export type BusinessProfile = {
  legalName: string;
  tradeName: string;
  addressLine1: string;
  addressLine2: string;
  city: string;
  state: string;
  country: string;
  gstin: string;
  fssai: string;
  phone: string;
  email: string;
  whatsappNumber: string;
  quotationPrefix: string;
  orderPrefix: string;
  enquiryPrefix: string;
  dispatchPrefix: string;
  defaultGstRatePercent: number;
  defaultPaymentTerms: string;
  inventoryWorkflowNote: string;
};

export type HomepageCms = {
  heroEyebrow: string;
  heroHeadline: string;
  heroAccent: string;
  heroDescription: string;
  heroImage: string;
  introEyebrow: string;
  introHeading: string;
  introBody: string;
  manufacturingEyebrow: string;
  manufacturingHeading: string;
  manufacturingBody: string;
  qualityEyebrow: string;
  qualityHeading: string;
  qualityBody: string;
  industriesEyebrow: string;
  industriesHeading: string;
  industriesItems: { title: string; description: string }[];
  whyChooseEyebrow: string;
  whyChooseHeading: string;
  whyChooseItems: { title: string; description: string }[];
  ctaHeading: string;
  ctaDescription: string;
};

export type IntegrationsConfig = {
  email: {
    enabled: boolean;
    provider: string;
    fromAddress: string;
    notifyAdminEmail: string;
    statusNote: string;
  };
  whatsapp: {
    enabled: boolean;
    phoneNumber: string;
    apiProvider: string;
    statusNote: string;
  };
  maps: {
    enabled: boolean;
    embedUrl: string;
    searchUrl: string;
    statusNote: string;
  };
  analytics: {
    enabled: boolean;
    provider: string;
    measurementId: string;
    statusNote: string;
  };
};

export type ProductCategoryRow = {
  id: string;
  slug: string;
  name: string;
  description: string;
  image_url: string;
  sort_order: number;
  is_active: number;
  product_count?: number;
};

export type ProductImageRow = {
  id: string;
  product_id: string;
  image_url: string;
  alt_text: string;
  sort_order: number;
};

export type PackagingVariantRow = {
  id: string;
  product_id: string;
  product_name?: string;
  name: string;
  pack_size: string;
  unit: string;
  material: string;
  notes: string;
  is_active: number;
};

export type ProductSpecRow = {
  id: string;
  product_id: string;
  spec_key: string;
  spec_value: string;
  unit: string;
  sort_order: number;
};

export type ProductDetail = {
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
  applications: string[];
  datasheet_url: string;
  is_active: number;
  is_featured: number;
  archived_at: string | null;
  created_at: string;
  updated_at: string;
  images: ProductImageRow[];
  packaging: PackagingVariantRow[];
  specifications: ProductSpecRow[];
};

export type WebsitePageRow = {
  id: string;
  slug: string;
  title: string;
  eyebrow: string;
  subtitle: string;
  sections: { heading: string; body: string }[];
  meta_title: string;
  meta_description: string;
  og_title: string;
  og_description: string;
  is_published: number;
  updated_at: string;
};

export type TestimonialRow = {
  id: string;
  author_name: string;
  company_name: string;
  role_title: string;
  quote: string;
  is_published: number;
  sort_order: number;
  created_at: string;
};

export type FaqRow = {
  id: string;
  question: string;
  answer: string;
  category: string;
  is_published: number;
  sort_order: number;
  created_at: string;
};

export type MediaAssetRow = {
  id: string;
  file_name: string;
  original_name: string;
  url: string;
  mime_type: string;
  size_bytes: number;
  alt_text: string;
  folder: string;
  created_at: string;
};

export type DocumentRow = {
  id: string;
  title: string;
  category: DocumentCategory;
  file_url: string;
  file_name: string;
  mime_type: string;
  size_bytes: number;
  is_confidential: number;
  product_id: string | null;
  product_name?: string | null;
  notes: string;
  created_at: string;
};

export function toCsv(headers: string[], rows: (string | number | null | undefined)[][]): string {
  const escapeCell = (val: string | number | null | undefined) => {
    const s = String(val ?? "");
    if (/[",\r\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
    return s;
  };
  return [headers.map(escapeCell).join(","), ...rows.map((r) => r.map(escapeCell).join(","))].join(
    "\r\n",
  );
}
