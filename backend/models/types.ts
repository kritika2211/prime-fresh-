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

export const QUOTATION_STATUSES = ["Draft", "Sent", "Accepted", "Rejected", "Expired"] as const;
export type QuotationStatus = (typeof QUOTATION_STATUSES)[number];

export const ORDER_STATUSES = [
  "Request Received",
  "Under Review",
  "Price Confirmation Pending",
  "Awaiting Customer Confirmation",
  "Pending",
  "Confirmed",
  "Processing",
  "Ready for Dispatch",
  "Dispatched",
  "Delivered",
  "Cancelled",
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

export const QUANTITY_UNITS = ["kg", "tonnes", "litres", "cans", "tins", "drums", "bags"] as const;
export type QuantityUnit = (typeof QUANTITY_UNITS)[number];

export const GSTIN_REGEX = /^([0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1})?$/;
export const PHONE_REGEX = /^[+\d\s().-]{7,25}$/;

export const OIL_BULK_UNITS = ["litres", "tins", "cans", "drums"] as const;
export const DRY_BULK_UNITS = ["kg", "bags", "tonnes"] as const;
export type ProductFamily = "Oils" | "Seeds" | "Cakes";

export const bulkOrderItemSchema = z.object({
  productId: z.string().uuid().optional().or(z.literal("")),
  productName: z.string().trim().min(1, "Product name is required.").max(160),
  categoryFamily: z.enum(["Oils", "Seeds", "Cakes"]).optional(),
  packaging: z.string().trim().max(200).default(""),
  packagingVariantId: z.string().uuid().optional().or(z.literal("")),
  packCount: z.number().finite().positive().max(10_000_000).optional(),
  packSize: z.number().finite().positive().max(10_000_000).optional(),
  quantity: z.number().finite().positive("Quantity must be greater than zero.").max(10_000_000),
  unit: z.enum(QUANTITY_UNITS),
});
export type BulkOrderItemInput = z.infer<typeof bulkOrderItemSchema>;

export const publicBulkOrderSchema = z
  .object({
    requestId: z.string().uuid(),
    businessName: z.string().trim().min(1, "Enter your business or company name.").max(160),
    contactPerson: z.string().trim().min(2, "Enter the contact person's name.").max(120),
    phone: z
      .string()
      .trim()
      .optional()
      .default("")
      .refine(
        (v) => v === "" || (PHONE_REGEX.test(v) && /^\d{7,15}$/.test(v.replace(/\D/g, ""))),
        "Phone number must contain 7 to 15 digits if provided.",
      ),
    email: z
      .string()
      .trim()
      .max(254)
      .optional()
      .default("")
      .refine(
        (v) => v === "" || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v),
        "Enter a valid email address if provided.",
      ),
    gstin: z
      .string()
      .trim()
      .toUpperCase()
      .optional()
      .default("")
      .refine(
        (v) => v === "" || /^[A-Z0-9]{15}$/.test(v),
        "GSTIN must be 15 alphanumeric characters if provided.",
      ),
    billingSameAsDelivery: z.boolean().optional(),
    billingAddress: z.string().trim().max(500).optional(),
    deliveryLocation: z.string().trim().min(2, "Enter the delivery address or location.").max(500),
    deliveryAddress: z.string().trim().max(500).optional(),
    deliveryState: z.string().trim().max(80).optional(),
    deliveryPincode: z
      .string()
      .trim()
      .max(12)
      .optional()
      .refine((v) => !v || /^\d{6}$/.test(v), "PIN code must be 6 digits if provided."),
    specialInstructions: z.string().trim().max(1500).optional(),
    notes: z.string().trim().max(3000).optional().default(""),
    items: z
      .array(bulkOrderItemSchema)
      .min(1, "Add at least one product to your order basket.")
      .max(50),
    createAccountPassword: z
      .string()
      .max(128)
      .optional()
      .default("")
      .refine(
        (v) => v === "" || v.length >= 8,
        "Account password must be at least 8 characters if provided.",
      ),
    websiteHoneypot: z.string().max(200).optional().default(""),
  })
  .superRefine((data, ctx) => {
    if (!data.email && !data.phone) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["email"],
        message: "Enter your email address to receive order updates.",
      });
    }
    if (data.createAccountPassword && !data.email) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["email"],
        message: "Email address is required if you choose to create an optional buyer account.",
      });
    }
    if (
      data.billingSameAsDelivery === false &&
      (!data.billingAddress || data.billingAddress.trim().length < 2)
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["billingAddress"],
        message: "Enter your billing address or select 'Same as delivery address'.",
      });
    }
  });
export type PublicBulkOrderInput = z.infer<typeof publicBulkOrderSchema>;

export const QUOTATION_REVISION_STATUSES = [
  "Sent",
  "Accepted",
  "Changes Requested",
  "Rejected",
  "Superseded",
] as const;
export type QuotationRevisionStatus = (typeof QUOTATION_REVISION_STATUSES)[number];

export const CUSTOMER_NOTIFICATION_EVENTS = [
  "order_received",
  "order_accepted",
  "status_updated",
  "quotation_sent",
  "quotation_revised",
  "quotation_accepted",
  "quotation_rejected",
  "changes_requested",
  "order_confirmed",
  "payment_received",
  "processing_started",
  "ready_for_dispatch",
  "delivery_scheduled",
  "order_dispatched",
  "order_delivered",
  "order_cancelled",
  "enquiry_received",
  "account_welcome",
  "account_otp",
] as const;
export type CustomerNotificationEvent = (typeof CUSTOMER_NOTIFICATION_EVENTS)[number];

export const NOTIFICATION_CHANNELS = ["whatsapp", "sms", "email", "in_app"] as const;
export type NotificationChannel = (typeof NOTIFICATION_CHANNELS)[number];

export const sendOrderQuotationSchema = z.object({
  orderId: z.string().uuid(),
  items: z
    .array(
      z.object({
        id: z.string().uuid().optional().or(z.literal("")),
        productId: z.string().uuid().optional().or(z.literal("")),
        productName: z.string().trim().min(1).max(160),
        packaging: z.string().trim().max(200).default(""),
        quantity: z.number().finite().positive().max(10_000_000),
        unit: z.string().trim().min(1).max(40),
        unitPricePaise: z.number().int().min(0).max(1_000_000_000),
        gstRateBps: z.number().int().min(0).max(10000),
      }),
    )
    .min(1)
    .max(50),
  packagingPaise: z.number().int().min(0).max(1_000_000_000).default(0),
  otherChargesPaise: z.number().int().min(0).max(1_000_000_000).default(0),
  discountPaise: z.number().int().min(0).max(1_000_000_000).default(0),
  freightPaise: z.number().int().min(0).max(1_000_000_000).default(0),
  validityDate: z.string().trim().max(30).nullable().optional(),
  paymentTerms: z.string().trim().max(300).optional().default(""),
  expectedDeliveryDate: z.string().trim().max(30).nullable().optional(),
  notes: z.string().trim().max(2000).optional().default(""),
});
export type SendOrderQuotationInput = z.infer<typeof sendOrderQuotationSchema>;

export const respondOrderQuotationSchema = z.object({
  orderId: z.string().uuid(),
  versionNumber: z.number().int().positive(),
  decision: z.enum(["accept", "request_changes", "reject"]),
  note: z.string().trim().max(2000).optional().default(""),
});
export type RespondOrderQuotationInput = z.infer<typeof respondOrderQuotationSchema>;

export const orderMessageSchema = z.object({
  orderId: z.string().uuid(),
  body: z.string().trim().min(1, "Enter a message.").max(2000),
});
export type OrderMessageInput = z.infer<typeof orderMessageSchema>;

export const guestOtpRequestSchema = z
  .object({
    orderNumber: z.string().trim().min(3, "Enter your order reference number.").max(60),
    email: z
      .string()
      .trim()
      .email("Enter the email address used on this order.")
      .max(254)
      .optional()
      .or(z.literal("")),
    phone: z
      .string()
      .trim()
      .optional()
      .default("")
      .refine(
        (v) => v === "" || (PHONE_REGEX.test(v) && /^\d{7,15}$/.test(v.replace(/\D/g, ""))),
        "Phone number must contain 7 to 15 digits.",
      ),
  })
  .refine((d) => Boolean(d.email?.trim() || d.phone?.trim()), {
    message: "Enter your email address (or mobile number for older orders).",
    path: ["email"],
  });
export type GuestOtpRequestInput = z.infer<typeof guestOtpRequestSchema>;

export const guestOtpVerifySchema = z
  .object({
    orderNumber: z.string().trim().min(3, "Enter your order reference number.").max(60),
    email: z
      .string()
      .trim()
      .email("Enter the email address used on this order.")
      .max(254)
      .optional()
      .or(z.literal("")),
    phone: z
      .string()
      .trim()
      .optional()
      .default("")
      .refine(
        (v) => v === "" || (PHONE_REGEX.test(v) && /^\d{7,15}$/.test(v.replace(/\D/g, ""))),
        "Phone number must contain 7 to 15 digits.",
      ),
    otp: z
      .string()
      .trim()
      .regex(/^\d{6}$/, "Enter the 6-digit verification code."),
  })
  .refine((d) => Boolean(d.email?.trim() || d.phone?.trim()), {
    message: "Enter your email address (or mobile number for older orders).",
    path: ["email"],
  });
export type GuestOtpVerifyInput = z.infer<typeof guestOtpVerifySchema>;

export const guestLinkOtpRequestSchema = z
  .object({
    email: z
      .string()
      .trim()
      .email("Enter the email address used on your guest orders.")
      .max(254)
      .optional()
      .or(z.literal("")),
    phone: z
      .string()
      .trim()
      .optional()
      .default("")
      .refine(
        (v) => v === "" || (PHONE_REGEX.test(v) && /^\d{7,15}$/.test(v.replace(/\D/g, ""))),
        "Phone number must contain 7 to 15 digits.",
      ),
  })
  .refine((d) => Boolean(d.email?.trim() || d.phone?.trim()), {
    message: "Enter the email address or mobile number used on your guest orders.",
    path: ["email"],
  });
export type GuestLinkOtpRequestInput = z.infer<typeof guestLinkOtpRequestSchema>;

export const guestLinkOtpVerifySchema = z
  .object({
    email: z
      .string()
      .trim()
      .email("Enter the email address used on your guest orders.")
      .max(254)
      .optional()
      .or(z.literal("")),
    phone: z
      .string()
      .trim()
      .optional()
      .default("")
      .refine(
        (v) => v === "" || (PHONE_REGEX.test(v) && /^\d{7,15}$/.test(v.replace(/\D/g, ""))),
        "Phone number must contain 7 to 15 digits.",
      ),
    otp: z
      .string()
      .trim()
      .regex(/^\d{6}$/, "Enter the 6-digit verification code."),
  })
  .refine((d) => Boolean(d.email?.trim() || d.phone?.trim()), {
    message: "Enter the email address or mobile number used on your guest orders.",
    path: ["email"],
  });
export type GuestLinkOtpVerifyInput = z.infer<typeof guestLinkOtpVerifySchema>;

export const buyerOtpRequestSchema = z.object({
  email: z.string().trim().email("Enter a valid email address.").max(254),
  mode: z.enum(["signin", "signup"]),
});
export type BuyerOtpRequestInput = z.infer<typeof buyerOtpRequestSchema>;

export const buyerLoginOtpVerifySchema = z.object({
  email: z.string().trim().email("Enter a valid email address.").max(254),
  otp: z
    .string()
    .trim()
    .regex(/^\d{6}$/, "Enter the 6-digit verification code."),
});
export type BuyerLoginOtpVerifyInput = z.infer<typeof buyerLoginOtpVerifySchema>;

export const buyerSignUpOtpVerifySchema = z.object({
  email: z.string().trim().email("Enter a valid email address.").max(254),
  otp: z
    .string()
    .trim()
    .regex(/^\d{6}$/, "Enter the 6-digit verification code."),
  businessName: z.string().trim().min(1, "Enter your business or company name.").max(160),
  contactPerson: z.string().trim().min(2, "Enter your full name.").max(120),
  phone: z
    .string()
    .trim()
    .optional()
    .default("")
    .refine(
      (v) => v === "" || (PHONE_REGEX.test(v) && /^\d{7,15}$/.test(v.replace(/\D/g, ""))),
      "Phone number must contain 7 to 15 digits if provided.",
    ),
  gstin: z
    .string()
    .trim()
    .toUpperCase()
    .optional()
    .default("")
    .refine(
      (v) => v === "" || /^[A-Z0-9]{15}$/.test(v),
      "GSTIN must be 15 alphanumeric characters if provided.",
    ),
});
export type BuyerSignUpOtpVerifyInput = z.infer<typeof buyerSignUpOtpVerifySchema>;

export const customerProfileUpdateSchema = z.object({
  businessName: z.string().trim().min(1, "Enter your business or company name.").max(160),
  contactPerson: z.string().trim().min(2, "Enter the contact person's name.").max(120),
  phone: z
    .string()
    .trim()
    .optional()
    .default("")
    .refine(
      (v) => v === "" || (PHONE_REGEX.test(v) && /^\d{7,15}$/.test(v.replace(/\D/g, ""))),
      "Phone number must contain 7 to 15 digits if provided.",
    ),
  gstin: z
    .string()
    .trim()
    .toUpperCase()
    .optional()
    .default("")
    .refine(
      (v) => v === "" || /^[A-Z0-9]{15}$/.test(v),
      "GSTIN must be 15 alphanumeric characters if provided.",
    ),
});
export type CustomerProfileUpdateInput = z.infer<typeof customerProfileUpdateSchema>;

export const customerAddressSchema = z.object({
  id: z.string().uuid().optional(),
  addressType: z.enum(["billing", "shipping"]),
  line1: z.string().trim().min(2, "Enter street address / line 1.").max(300),
  line2: z.string().trim().max(300).optional().default(""),
  city: z.string().trim().max(120).optional().default(""),
  state: z.string().trim().max(80).optional().default(""),
  postalCode: z
    .string()
    .trim()
    .max(12)
    .optional()
    .default("")
    .refine((v) => v === "" || /^\d{6}$/.test(v), "PIN code must be 6 digits if provided."),
  country: z.string().trim().max(80).optional().default("India"),
  isDefault: z.boolean().optional().default(false),
});
export type CustomerAddressInput = z.infer<typeof customerAddressSchema>;

export type OrderQuotationRevisionLine = {
  id?: string | undefined;
  productId?: string | undefined;
  productName: string;
  packaging: string;
  quantity: number;
  unit: string;
  unitPricePaise: number;
  gstRateBps: number;
  lineSubtotalPaise: number;
  lineTaxPaise: number;
  lineTotalPaise: number;
};

export type OrderQuotationRevisionRecord = {
  id: string;
  orderId: string;
  versionNumber: number;
  status: QuotationRevisionStatus;
  items: OrderQuotationRevisionLine[];
  subtotalPaise: number;
  packagingPaise: number;
  otherChargesPaise: number;
  discountPaise: number;
  taxPaise: number;
  freightPaise: number;
  totalPaise: number;
  paymentTerms: string;
  validityDate: string | null;
  expectedDeliveryDate: string | null;
  notes: string;
  sentByName: string;
  customerResponseNote: string;
  respondedAt: string | null;
  createdAt: string;
};

export type OrderMessageRecord = {
  id: string;
  orderId: string;
  senderRole: "admin" | "customer";
  senderName: string;
  body: string;
  createdAt: string;
};

export type CustomerNotificationRecord = {
  id: string;
  orderId: string | null;
  orderNumber?: string | undefined;
  eventType: CustomerNotificationEvent;
  channel: NotificationChannel;
  recipient: string;
  subject: string;
  body: string;
  status: "sent" | "skipped_not_configured" | "failed";
  providerName: string;
  errorMessage: string;
  isRead?: boolean | undefined;
  readAt?: string | null | undefined;
  createdAt: string;
};

export type NotificationProviderStatus = {
  whatsapp: { configured: boolean; provider: string; missingEnvVars: string[] };
  sms: { configured: boolean; provider: string; missingEnvVars: string[] };
  email: { configured: boolean; provider: string; missingEnvVars: string[] };
};

export type CustomerAddressRecord = {
  id: string;
  addressType: "billing" | "shipping";
  line1: string;
  line2: string;
  city: string;
  state: string;
  postalCode: string;
  country: string;
  isDefault: boolean;
  createdAt: string;
};

export const customerSignUpSchema = z.object({
  businessName: z.string().trim().min(1, "Enter your business or company name.").max(160),
  contactPerson: z.string().trim().min(2, "Enter your full name.").max(120),
  phone: z
    .string()
    .trim()
    .optional()
    .default("")
    .refine(
      (v) => v === "" || (PHONE_REGEX.test(v) && /^\d{7,15}$/.test(v.replace(/\D/g, ""))),
      "Phone number must contain 7 to 15 digits if provided.",
    ),
  email: z.string().trim().email("Enter a valid email address.").max(254),
  gstin: z
    .string()
    .trim()
    .toUpperCase()
    .optional()
    .default("")
    .refine(
      (v) => v === "" || /^[A-Z0-9]{15}$/.test(v),
      "GSTIN must be 15 alphanumeric characters if provided.",
    ),
  password: z.string().min(8, "Password must be at least 8 characters.").max(128),
});
export type CustomerSignUpInput = z.infer<typeof customerSignUpSchema>;

export const customerSignInSchema = z.object({
  email: z.string().trim().email("Enter a valid email address.").max(254),
  password: z.string().min(1, "Enter your password.").max(128),
});
export type CustomerSignInInput = z.infer<typeof customerSignInSchema>;

export const updateOrderPricingSchema = z.object({
  orderId: z.string().uuid(),
  items: z
    .array(
      z.object({
        id: z.string().uuid(),
        unitPricePaise: z.number().int().min(0).max(1_000_000_000),
        gstRateBps: z.number().int().min(0).max(10000),
        packaging: z.string().trim().max(200).optional(),
        quantity: z.number().finite().positive().max(10_000_000).optional(),
      }),
    )
    .min(1)
    .max(50),
  packagingPaise: z.number().int().min(0).max(1_000_000_000).optional().default(0),
  otherChargesPaise: z.number().int().min(0).max(1_000_000_000).optional().default(0),
  discountPaise: z.number().int().min(0),
  freightPaise: z.number().int().min(0),
  expectedDeliveryDate: z.string().max(30).nullable().optional(),
  notes: z.string().trim().max(2000).optional(),
  status: z.enum(ORDER_STATUSES).optional(),
});
export type UpdateOrderPricingInput = z.infer<typeof updateOrderPricingSchema>;

const TERMINAL_ORDER_STATUSES = new Set<OrderStatus>(["Delivered", "Cancelled"]);
const PRE_CONFIRM_ORDER_STATUSES = new Set<OrderStatus>([
  "Request Received",
  "Under Review",
  "Price Confirmation Pending",
  "Awaiting Customer Confirmation",
]);
const FULFILLMENT_ORDER_STATUSES = new Set<OrderStatus>([
  "Processing",
  "Ready for Dispatch",
  "Dispatched",
  "Delivered",
]);

/**
 * Validates that an admin order status update follows the legal B2B order lifecycle.
 * Prevents reverting Delivered/Cancelled orders or bypassing customer confirmation on website requests.
 */
export function validateOrderStatusTransition(
  fromStatus: OrderStatus,
  toStatus: OrderStatus,
  opts?: {
    customerConfirmed?: boolean | undefined;
    hasCustomerApproval?: boolean | undefined;
  },
): void {
  if (fromStatus === toStatus) return;

  if (TERMINAL_ORDER_STATUSES.has(fromStatus)) {
    throw new Error(
      `Cannot change order status from "${fromStatus}" to "${toStatus}". Terminal orders cannot be reopened.`,
    );
  }

  if (PRE_CONFIRM_ORDER_STATUSES.has(fromStatus)) {
    if (FULFILLMENT_ORDER_STATUSES.has(toStatus)) {
      throw new Error(
        `Cannot move order directly from "${fromStatus}" to "${toStatus}". Send a quotation and confirm the order first.`,
      );
    }
    if (toStatus === "Confirmed" && !opts?.customerConfirmed && !opts?.hasCustomerApproval) {
      throw new Error(
        `Cannot mark order as "Confirmed" directly from "${fromStatus}" without customer approval. Send a quotation for customer approval or record customer confirmation.`,
      );
    }
  }
}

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
    .optional()
    .default("")
    .refine(
      (v) => v === "" || (PHONE_REGEX.test(v) && /^\d{7,15}$/.test(v.replace(/\D/g, ""))),
      "Phone number must contain 7 to 15 digits if provided.",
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
  deliveryLocation: z
    .string()
    .trim()
    .min(2, "Enter the delivery city, state, or pincode.")
    .max(200),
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

const settingText = z.string().trim().max(500);
const contactEmail = z.string().trim().email().max(254);
const contactPhone = z
  .string()
  .trim()
  .regex(/^\+?[\d\s().-]+$/, "Enter a valid phone number.")
  .refine((value) => /^\d{7,15}$/.test(value.replace(/\D/g, "")), "Use 7 to 15 digits.");
const optionalUrl = z.union([
  z.literal(""),
  z
    .string()
    .trim()
    .url()
    .max(2048)
    .regex(/^https?:\/\//i, "Use an HTTP or HTTPS URL."),
]);

export const businessSettingsSchema = z.object({
  business: z.object({
    legalName: settingText.min(1),
    tradeName: settingText.min(1),
    addressLine1: settingText.min(1),
    addressLine2: settingText,
    city: settingText.min(1),
    state: settingText.min(1),
    country: settingText.min(1),
    gstin: settingText,
    fssai: settingText,
    phone: contactPhone,
    email: contactEmail,
    whatsappNumber: z.union([z.literal(""), contactPhone]),
    quotationPrefix: settingText,
    orderPrefix: settingText,
    enquiryPrefix: settingText,
    dispatchPrefix: settingText,
    defaultGstRatePercent: z.number().min(0).max(100),
    defaultPaymentTerms: settingText,
    inventoryWorkflowNote: z.string().max(3000),
    businessHours: settingText.optional(),
    bankAccountName: settingText.optional(),
    bankName: settingText.optional(),
    bankAccountNumber: settingText.optional(),
    bankIfsc: settingText.optional(),
    bankBranch: settingText.optional(),
    upiId: settingText.optional(),
  }),
  integrations: z.object({
    email: z.object({
      enabled: z.boolean(),
      provider: settingText,
      fromAddress: contactEmail.or(z.literal("")),
      notifyAdminEmail: contactEmail.or(z.literal("")),
      statusNote: settingText,
    }),
    whatsapp: z.object({
      enabled: z.boolean(),
      phoneNumber: contactPhone.or(z.literal("")),
      apiProvider: settingText,
      statusNote: settingText,
    }),
    maps: z.object({
      enabled: z.boolean(),
      embedUrl: optionalUrl,
      searchUrl: optionalUrl,
      statusNote: settingText,
    }),
    analytics: z.object({
      enabled: z.boolean(),
      provider: settingText,
      measurementId: settingText,
      statusNote: settingText,
    }),
  }),
});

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
  businessHours?: string | undefined;
  bankAccountName?: string | undefined;
  bankName?: string | undefined;
  bankAccountNumber?: string | undefined;
  bankIfsc?: string | undefined;
  bankBranch?: string | undefined;
  upiId?: string | undefined;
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

const cmsText = z.string().max(3000);
const cmsItems = z.array(z.object({ title: cmsText, description: cmsText })).max(30);

export const homepageCmsSchema: z.ZodType<HomepageCms> = z.object({
  heroEyebrow: cmsText,
  heroHeadline: cmsText,
  heroAccent: cmsText,
  heroDescription: cmsText,
  heroImage: cmsText,
  introEyebrow: cmsText,
  introHeading: cmsText,
  introBody: cmsText,
  manufacturingEyebrow: cmsText,
  manufacturingHeading: cmsText,
  manufacturingBody: cmsText,
  qualityEyebrow: cmsText,
  qualityHeading: cmsText,
  qualityBody: cmsText,
  industriesEyebrow: cmsText,
  industriesHeading: cmsText,
  industriesItems: cmsItems,
  whyChooseEyebrow: cmsText,
  whyChooseHeading: cmsText,
  whyChooseItems: cmsItems,
  ctaHeading: cmsText,
  ctaDescription: cmsText,
});
