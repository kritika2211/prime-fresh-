import { escapeLikePattern } from "@backend/utils/query";
import { createHash, randomBytes, randomInt } from "node:crypto";
import {
  deleteCookie,
  getCookie,
  setCookie,
  setResponseHeader,
} from "@tanstack/react-start/server";
import { isProductionRuntime } from "@backend/config/env.server";
import {
  DEFAULT_BUSINESS_PROFILE,
  nextSequenceNumber,
  withB2BDb,
} from "@backend/config/database.server";
import {
  getSupabaseAdmin,
  getSupabaseAuthClient,
  isSupabaseConfigured,
} from "@backend/config/supabase.server";
import { hashPassword, verifyPassword } from "@backend/middlewares/auth.middleware";
import {
  DRY_BULK_UNITS,
  OIL_BULK_UNITS,
  formatINR,
  type BulkOrderItemInput,
  type BusinessProfile,
  type BuyerLoginOtpVerifyInput,
  type BuyerOtpRequestInput,
  type BuyerSignUpOtpVerifyInput,
  type CustomerAddressInput,
  type CustomerAddressRecord,
  type CustomerNotificationRecord,
  type CustomerProfileUpdateInput,
  type CustomerSignInInput,
  type CustomerSignUpInput,
  type OrderMessageRecord,
  type OrderQuotationRevisionRecord,
  type OrderStatus,
  type PaymentStatus,
  type ProductFamily,
  type PublicBulkOrderInput,
  type RespondOrderQuotationInput,
} from "@backend/models/types";
import {
  calculateOrderEstimate,
  type OrderPricingEstimate,
  type PricingLineInput,
} from "@backend/models/pricing";
import { parseConfiguredVariant } from "@frontend/services/cart";
import type { PackagingVariantRow } from "@backend/models/types";
import {
  getPricingLogisticsConfig,
  getPublicStockAvailability,
} from "@backend/services/pricing-logistics.server";
import {
  dispatchAdminNewActivityAlert,
  dispatchCustomerAccountEmail,
  dispatchCustomerLifecycleNotification,
  dispatchOtpMessage,
  getNotificationProviderStatus,
  isMigration006MissingError,
  listCustomerInAppNotifications,
  markCustomerInAppNotificationsRead,
  maskEmailAddress,
  normalizeNotificationEmail,
} from "@backend/services/notifications.server";
import {
  OTP_TTL_MS,
  addOrderMessage,
  consumeOtpChallenge,
  createOtpChallenge,
  getBulkOrderWorkflowMap,
  getBulkOrderWorkflowMapWithDb,
  getVerifiedGuestSessionFromCookie,
  isDevOrTestMode,
  issueGuestTrackSessionCookie,
  linkGuestOrdersByVerifiedEmail,
  linkVerifiedGuestSessionToCustomer,
  normalizePhoneDigits,
  notifyOrderEvent,
  releaseOtpChallenge,
  requestLinkGuestOrdersOtp,
  respondToOrderQuotation,
  saveOrderBillingAddressFallback,
  verifyAndLinkGuestOrders,
} from "@backend/services/order-workflow.server";

const CUSTOMER_COOKIE = "pf_customer_session";
// Supabase access tokens expire after about an hour; this renews them for the life of the session.
const CUSTOMER_REFRESH_COOKIE = "pf_customer_refresh";
const CUSTOMER_TTL_MS = 14 * 24 * 60 * 60 * 1000;

function sha256(v: string): string {
  return createHash("sha256").update(v).digest("hex");
}

function customerCookieOptions() {
  return {
    httpOnly: true,
    sameSite: "strict" as const,
    secure: !import.meta.env.DEV,
    path: "/",
  };
}

function safeSetCookie(value: string, refreshToken?: string) {
  try {
    const options = { ...customerCookieOptions(), maxAge: Math.floor(CUSTOMER_TTL_MS / 1000) };
    setCookie(CUSTOMER_COOKIE, value, options);
    if (refreshToken) setCookie(CUSTOMER_REFRESH_COOKIE, refreshToken, options);
  } catch {
    // Non-HTTP test invocation (direct service call in unit/E2E tests)
  }
}

function safeClearCookie() {
  try {
    deleteCookie(CUSTOMER_COOKIE, customerCookieOptions());
    deleteCookie(CUSTOMER_REFRESH_COOKIE, customerCookieOptions());
  } catch {
    // Non-HTTP test invocation
  }
}

function safeGetCookie(): string | undefined {
  try {
    return getCookie(CUSTOMER_COOKIE);
  } catch {
    return undefined;
  }
}

function safeNoStore() {
  try {
    setResponseHeader("Cache-Control", "private, no-store");
  } catch {
    // Non-HTTP test invocation
  }
}

function isMigration005Error(msg: string | undefined): boolean {
  if (!msg) return false;
  return (
    msg.includes("auth_user_id") ||
    msg.includes("cart_json") ||
    msg.includes("pricing_confirmed") ||
    msg.includes("request_id") ||
    msg.includes("customer_confirmed_at") ||
    msg.includes("orders_status_check")
  );
}

function friendlyDbError(msg: string | undefined, fallback: string): string {
  if (isMigration005Error(msg)) {
    return "Database setup pending: please run database/migrations/005_b2b_customer_ordering.sql in Supabase SQL Editor and retry.";
  }
  return msg || fallback;
}

function mapCategoryToFamily(slug: string, name: string): ProductFamily {
  const s = `${slug} ${name}`.toLowerCase();
  if (s.includes("cake")) return "Cakes";
  if (s.includes("seed")) return "Seeds";
  return "Oils";
}

function assertUnitCompatible(
  family: ProductFamily,
  unit: string,
  hasConfiguredVariant: boolean,
  productName: string,
) {
  if (hasConfiguredVariant) return;
  const u = unit.toLowerCase();
  if (family === "Oils" && !(OIL_BULK_UNITS as readonly string[]).includes(u)) {
    throw new Error(
      `Incompatible unit "${unit}" for ${productName}. Edible oils use litres, tins, cans, or drums.`,
    );
  }
  if (
    (family === "Seeds" || family === "Cakes") &&
    !(DRY_BULK_UNITS as readonly string[]).includes(u)
  ) {
    throw new Error(
      `Incompatible unit "${unit}" for ${productName}. Seeds and de-oiled cakes use kg, bags, or tonnes.`,
    );
  }
}

function validateOrderPackaging(
  item: BulkOrderItemInput,
  product: { id: string; name: string; family: ProductFamily },
  variants: Map<string, PackagingVariantRow>,
) {
  const variant = item.packagingVariantId ? variants.get(item.packagingVariantId) : undefined;
  if (item.packagingVariantId && (!variant || variant.product_id !== product.id)) {
    throw new Error(
      `The selected packaging for ${product.name} is unavailable. Please update your basket.`,
    );
  }
  const parsed = variant ? parseConfiguredVariant(variant, product.family) : undefined;
  if (parsed && item.unit !== parsed.baseUnit) {
    throw new Error(
      `The selected packaging unit for ${product.name} has changed. Please update your basket.`,
    );
  }
  assertUnitCompatible(product.family, item.unit, Boolean(variant), product.name);
  let packSize = item.packSize;
  if (parsed) {
    if (!item.packCount) {
      throw new Error(`Enter the number of packs for ${product.name}.`);
    }
    if (parsed.packSize !== null) {
      if (item.packSize !== parsed.packSize) {
        throw new Error(
          `The selected packaging size for ${product.name} has changed. Please update your basket.`,
        );
      }
      packSize = parsed.packSize;
    } else if (item.packSize !== undefined) {
      throw new Error(
        `The selected packaging for ${product.name} has changed. Please update your basket.`,
      );
    }
  }
  if (item.packSize !== undefined && !item.packCount) {
    throw new Error(`Enter the number of packs for ${product.name}.`);
  }
  const expected =
    item.packCount && packSize ? item.packCount * packSize : (item.packCount ?? item.quantity);
  const quantity = Math.round(expected * 1000) / 1000;
  if (quantity <= 0 || quantity > 10_000_000 || Math.abs(quantity - item.quantity) > 0.001) {
    throw new Error(
      `The quantity for ${product.name} does not match its packaging. Please update your basket.`,
    );
  }
  const packaging =
    parsed && item.packCount
      ? `${item.packCount} ${parsed.displayName}${packSize ? ` × ${packSize} ${parsed.baseUnit}` : ""}`
      : item.packaging.trim();
  return { variant, packSize, quantity, packaging };
}

function composeFullDeliveryAddress(input: PublicBulkOrderInput): string {
  const base = (input.deliveryAddress?.trim() || input.deliveryLocation.trim()).trim();
  const parts: string[] = [];
  if (base) parts.push(base);
  const state = input.deliveryState?.trim() ?? "";
  if (state && !base.toLowerCase().includes(state.toLowerCase())) {
    parts.push(state);
  }
  const pin = input.deliveryPincode?.trim() ?? "";
  if (pin && !base.includes(pin)) {
    parts.push(`PIN ${pin}`);
  }
  return parts.join(", ");
}

function computeExpectedDeliveryDate(days: number | null): string | null {
  if (!days || days <= 0) return null;
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

function composeOrderNotes(input: PublicBulkOrderInput, estimate: OrderPricingEstimate): string {
  const sections: string[] = [];
  if (input.notes?.trim()) sections.push(input.notes.trim());
  if (input.specialInstructions?.trim()) {
    sections.push(`Delivery Instructions: ${input.specialInstructions.trim()}`);
  }
  const summaryParts: string[] = [];
  if (estimate.totalOilAndGoodsPaise !== null) {
    summaryParts.push(`Base Product Cost: ${formatINR(estimate.totalOilAndGoodsPaise)}`);
  }
  if (estimate.totalGstPaise !== null) {
    summaryParts.push(`GST (5%): ${formatINR(estimate.totalGstPaise)}`);
  }
  if (estimate.packagingStatus === "confirmed") {
    summaryParts.push(`Packaging: ${formatINR(estimate.totalPackagingPaise)}`);
  } else if (estimate.packagingStatus === "partial") {
    summaryParts.push(`Packaging: ${formatINR(estimate.totalPackagingPaise)} + To be confirmed`);
  } else {
    summaryParts.push("Packaging: To be confirmed");
  }
  if (estimate.transportStatus === "free") {
    summaryParts.push(`Transportation (${estimate.transportZoneName ?? "Zone"}): Free`);
  } else if (estimate.transportChargePaise !== null) {
    summaryParts.push(
      `Transportation (${estimate.transportZoneName ?? "Est."}): ${formatINR(estimate.transportChargePaise)}`,
    );
  } else {
    summaryParts.push("Transportation: To be confirmed");
  }
  if (estimate.totalOtherChargesPaise > 0) {
    summaryParts.push(`Other Charges: ${formatINR(estimate.totalOtherChargesPaise)}`);
  }
  if (estimate.estimatedGrandTotalPaise !== null) {
    summaryParts.push(
      estimate.hasPendingCharges
        ? `Est. Subtotal (incl. 5% GST, excl. pending ${estimate.pendingChargeLabels.join(" & ")}): ${formatINR(estimate.estimatedGrandTotalPaise)}`
        : `Est. Grand Total (incl. 5% GST): ${formatINR(estimate.estimatedGrandTotalPaise)}`,
    );
  }
  summaryParts.push(`Delivery Window: ${estimate.deliveryTimeline.label}`);
  if (summaryParts.length > 0) {
    sections.push(`[Online Estimate] ${summaryParts.join(" · ")}`);
  }
  return sections.join("\n").slice(0, 3000);
}

export type StoredCartEntry = Record<string, string | number | boolean | null>;

export type CustomerPrincipal = {
  id: string;
  customerCode: string;
  businessName: string;
  contactPerson: string;
  email: string;
  phone: string;
  gstin: string;
  cartJson: StoredCartEntry[];
};

export type CustomerOrderRecord = {
  id: string;
  orderNumber: string;
  status: OrderStatus;
  paymentStatus: PaymentStatus;
  pricingConfirmed: boolean;
  customerConfirmedAt: string | null;
  currentQuotationVersion: number;
  approvedQuotationVersion: number | null;
  subtotalPaise: number;
  discountPaise: number;
  taxPaise: number;
  freightPaise: number;
  totalPaise: number;
  paidPaise: number;
  billingAddress: string;
  deliveryAddress: string;
  expectedDeliveryDate: string | null;
  notes: string;
  createdAt: string;
  updatedAt: string;
  items: {
    id: string;
    productId: string | null;
    productName: string;
    packaging: string;
    quantity: number;
    unit: string;
    unitPricePaise: number;
    gstRateBps: number;
    lineTotalPaise: number;
  }[];
  dispatches: {
    id: string;
    dispatchNumber: string;
    transporterName: string;
    vehicleNumber: string;
    lrNumber: string;
    dispatchDate: string;
    expectedArrival: string | null;
    deliveryConfirmedAt: string | null;
    status: string;
  }[];
  revisions: OrderQuotationRevisionRecord[];
  messages: OrderMessageRecord[];
  notifications: CustomerNotificationRecord[];
};

async function sbNextSequence(seqKey: string, prefix: string): Promise<string> {
  const sb = getSupabaseAdmin();
  const { data, error } = await sb.rpc("next_sequence_number", {
    p_seq_key: seqKey,
    p_prefix: prefix,
  });
  if (error || !data) {
    throw new Error(error?.message || `Failed to generate sequence number for ${seqKey}.`);
  }
  return String(data);
}

async function sbReadBusinessProfile(): Promise<BusinessProfile> {
  const sb = getSupabaseAdmin();
  const { data } = await sb
    .from("business_settings")
    .select("value_json")
    .eq("setting_key", "business_profile")
    .maybeSingle();
  if (!data?.value_json) return DEFAULT_BUSINESS_PROFILE;
  return { ...DEFAULT_BUSINESS_PROFILE, ...(data.value_json as Partial<BusinessProfile>) };
}

// ============================================================================
// CUSTOMER AUTHENTICATION (ISOLATED FROM ADMIN STAFF SESSIONS)
// ============================================================================

/** Trades the refresh cookie for a new Supabase session when the access token has expired. */
async function refreshSupabaseUserId(): Promise<string | null> {
  try {
    const refreshToken = getCookie(CUSTOMER_REFRESH_COOKIE);
    if (!refreshToken) return null;
    const { data, error } = await getSupabaseAuthClient().auth.refreshSession({
      refresh_token: refreshToken,
    });
    if (error || !data.session || !data.user) return null;
    safeSetCookie(data.session.access_token, data.session.refresh_token);
    return data.user.id;
  } catch {
    return null;
  }
}

export async function getCurrentCustomer(
  explicitToken?: string,
): Promise<CustomerPrincipal | null> {
  safeNoStore();
  const token = explicitToken ?? safeGetCookie();
  if (!token || token.length < 20) return null;

  if (isSupabaseConfigured()) {
    const sb = getSupabaseAdmin();
    const { data: userData, error: userErr } = await sb.auth.getUser(token);
    let userId = userErr ? null : (userData?.user?.id ?? null);
    if (!userId && !explicitToken) userId = await refreshSupabaseUserId();
    if (!userId) return null;

    const { data: customer, error: custErr } = await sb
      .from("customers")
      .select("id, customer_code, business_name, contact_person, email, phone, gstin, cart_json")
      .eq("auth_user_id", userId)
      .is("archived_at", null)
      .maybeSingle();

    if (custErr || !customer) return null;
    return {
      id: String(customer.id),
      customerCode: String(customer.customer_code),
      businessName: String(customer.business_name),
      contactPerson: String(customer.contact_person),
      email: String(customer.email ?? ""),
      phone: String(customer.phone ?? ""),
      gstin: String(customer.gstin ?? ""),
      cartJson: Array.isArray(customer.cart_json) ? (customer.cart_json as StoredCartEntry[]) : [],
    };
  }

  return withB2BDb(async (db) => {
    const tokenHash = sha256(token);
    const row = await db.get<{
      id: string;
      customer_code: string;
      business_name: string;
      contact_person: string;
      email: string;
      phone: string;
      gstin: string;
      cart_json: string;
      expires_at: string;
    }>(
      `SELECT c.id, c.customer_code, c.business_name, c.contact_person, c.email, c.phone, c.gstin, c.cart_json, s.expires_at
       FROM customer_sessions s
       JOIN customers c ON c.id = s.customer_id
       WHERE s.token_hash = ? AND c.archived_at IS NULL`,
      [tokenHash],
    );
    if (!row) return null;
    if (Date.parse(row.expires_at) <= Date.now()) {
      await db.run("DELETE FROM customer_sessions WHERE token_hash = ?", [tokenHash]);
      return null;
    }
    let cart: StoredCartEntry[] = [];
    try {
      const parsed = JSON.parse(row.cart_json || "[]");
      if (Array.isArray(parsed)) cart = parsed as StoredCartEntry[];
    } catch {
      cart = [];
    }
    return {
      id: row.id,
      customerCode: row.customer_code,
      businessName: row.business_name,
      contactPerson: row.contact_person,
      email: row.email,
      phone: row.phone,
      gstin: row.gstin,
      cartJson: cart,
    };
  });
}

export async function getCustomerAuthState(explicitToken?: string) {
  const customer = await getCurrentCustomer(explicitToken);
  return {
    authenticated: Boolean(customer),
    customer,
  };
}

export async function customerSignUp(
  input: CustomerSignUpInput,
  options?: { setSessionCookie?: boolean },
): Promise<{ customer: CustomerPrincipal; token: string }> {
  const email = input.email.trim().toLowerCase();
  const shouldSetCookie = options?.setSessionCookie !== false;

  if (isSupabaseConfigured()) {
    const sb = getSupabaseAdmin();
    // Create a fresh verified Supabase Auth account (rejects cleanly if email already exists)
    const { data: createdAuth, error: authErr } = await sb.auth.admin.createUser({
      email,
      password: input.password,
      email_confirm: true,
      user_metadata: {
        account_type: "customer",
        business_name: input.businessName.trim(),
        contact_person: input.contactPerson.trim(),
      },
    });
    if (authErr || !createdAuth.user) {
      const msg = authErr?.message || "Could not create buyer account.";
      if (/already been registered|already exists/i.test(msg)) {
        throw new Error("An account with this email already exists. Please sign in instead.");
      }
      throw new Error(msg);
    }

    const customerCode = await sbNextSequence("customer", "PF-CUST");
    // Always create a dedicated owned customer row — NEVER hijack an unowned guest record by email
    const { data: cust, error: custErr } = await sb
      .from("customers")
      .insert({
        customer_code: customerCode,
        auth_user_id: createdAuth.user.id,
        business_name: input.businessName.trim(),
        contact_person: input.contactPerson.trim(),
        email,
        phone: input.phone.trim(),
        gstin: (input.gstin || "").trim().toUpperCase(),
        category: "Website B2B Buyer",
        notes: "",
        cart_json: [],
      })
      .select("id, customer_code, business_name, contact_person, email, phone, gstin, cart_json")
      .single();

    if (custErr || !cust) {
      await sb.auth.admin.deleteUser(createdAuth.user.id);
      throw new Error(friendlyDbError(custErr?.message, "Could not save buyer profile."));
    }

    const authClient = getSupabaseAuthClient();
    const { data: signInData, error: signInErr } = await authClient.auth.signInWithPassword({
      email,
      password: input.password,
    });
    if (signInErr || !signInData.session?.access_token) {
      throw new Error(
        "Account created, but automatic sign-in failed. Please sign in with your password.",
      );
    }

    const token = signInData.session.access_token;
    if (shouldSetCookie) safeSetCookie(token, signInData.session.refresh_token);

    try {
      await dispatchCustomerAccountEmail({
        customerId: String(cust.id),
        businessName: String(cust.business_name),
        email,
        phone: String(cust.phone ?? ""),
        eventType: "account_welcome",
      });
    } catch {
      // Non-blocking welcome email
    }

    return {
      token,
      customer: {
        id: String(cust.id),
        customerCode: String(cust.customer_code),
        businessName: String(cust.business_name),
        contactPerson: String(cust.contact_person),
        email: String(cust.email ?? ""),
        phone: String(cust.phone ?? ""),
        gstin: String(cust.gstin ?? ""),
        cartJson: [],
      },
    };
  }

  const created = await withB2BDb(async (db) => {
    const existing = await db.get<{ id: string }>(
      "SELECT id FROM customers WHERE LOWER(email) = ? AND auth_user_id IS NOT NULL",
      [email],
    );
    if (existing) {
      throw new Error("An account with this email already exists. Please sign in instead.");
    }

    const customerId = crypto.randomUUID();
    const authUserId = crypto.randomUUID();
    const customerCode = await nextSequenceNumber(db, "customer", "PF-CUST");
    const pwdHash = await hashPassword(input.password);

    await db.run(
      `INSERT INTO customers (
        id, customer_code, business_name, contact_person, email, phone, gstin, category,
        notes, auth_user_id, password_hash, cart_json
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 'Website B2B Buyer', '', ?, ?, '[]')`,
      [
        customerId,
        customerCode,
        input.businessName.trim(),
        input.contactPerson.trim(),
        email,
        input.phone.trim(),
        (input.gstin || "").trim().toUpperCase(),
        authUserId,
        pwdHash,
      ],
    );

    const token = randomBytes(32).toString("hex");
    await db.run(
      "INSERT INTO customer_sessions (token_hash, customer_id, expires_at) VALUES (?, ?, ?)",
      [sha256(token), customerId, new Date(Date.now() + CUSTOMER_TTL_MS).toISOString()],
    );

    if (shouldSetCookie) safeSetCookie(token);

    return {
      token,
      customer: {
        id: customerId,
        customerCode,
        businessName: input.businessName.trim(),
        contactPerson: input.contactPerson.trim(),
        email,
        phone: input.phone.trim(),
        gstin: (input.gstin || "").trim().toUpperCase(),
        cartJson: [],
      },
    };
  });

  try {
    await dispatchCustomerAccountEmail({
      customerId: created.customer.id,
      businessName: created.customer.businessName,
      email: created.customer.email,
      phone: created.customer.phone,
      eventType: "account_welcome",
    });
  } catch {
    // Non-blocking welcome email
  }

  return created;
}

export async function customerSignIn(
  input: CustomerSignInInput,
  options?: { setSessionCookie?: boolean },
): Promise<{ customer: CustomerPrincipal; token: string }> {
  const email = input.email.trim().toLowerCase();
  const shouldSetCookie = options?.setSessionCookie !== false;

  if (isSupabaseConfigured()) {
    const authClient = getSupabaseAuthClient();
    const { data: signInData, error: signInErr } = await authClient.auth.signInWithPassword({
      email,
      password: input.password,
    });
    if (signInErr || !signInData.session?.access_token || !signInData.user) {
      throw new Error("Invalid email or password.");
    }

    const sb = getSupabaseAdmin();
    const { data: cust, error: custErr } = await sb
      .from("customers")
      .select("id, customer_code, business_name, contact_person, email, phone, gstin, cart_json")
      .eq("auth_user_id", signInData.user.id)
      .is("archived_at", null)
      .maybeSingle();

    if (custErr) {
      throw new Error(friendlyDbError(custErr.message, "Could not load buyer account."));
    }
    if (!cust) {
      throw new Error("No buyer account is linked to this email. Please create a buyer account.");
    }

    const token = signInData.session.access_token;
    if (shouldSetCookie) safeSetCookie(token, signInData.session.refresh_token);

    return {
      token,
      customer: {
        id: String(cust.id),
        customerCode: String(cust.customer_code),
        businessName: String(cust.business_name),
        contactPerson: String(cust.contact_person),
        email: String(cust.email ?? ""),
        phone: String(cust.phone ?? ""),
        gstin: String(cust.gstin ?? ""),
        cartJson: Array.isArray(cust.cart_json) ? (cust.cart_json as StoredCartEntry[]) : [],
      },
    };
  }

  return withB2BDb(async (db) => {
    const row = await db.get<{
      id: string;
      customer_code: string;
      business_name: string;
      contact_person: string;
      email: string;
      phone: string;
      gstin: string;
      password_hash: string;
      cart_json: string;
    }>(
      "SELECT * FROM customers WHERE LOWER(email) = ? AND auth_user_id IS NOT NULL AND archived_at IS NULL",
      [email],
    );
    const ok = row ? await verifyPassword(input.password, row.password_hash) : false;
    if (!row || !ok) {
      throw new Error("Invalid email or password.");
    }

    const token = randomBytes(32).toString("hex");
    await db.run(
      "INSERT INTO customer_sessions (token_hash, customer_id, expires_at) VALUES (?, ?, ?)",
      [sha256(token), row.id, new Date(Date.now() + CUSTOMER_TTL_MS).toISOString()],
    );
    if (shouldSetCookie) safeSetCookie(token);

    let cart: StoredCartEntry[] = [];
    try {
      const parsed = JSON.parse(row.cart_json || "[]");
      if (Array.isArray(parsed)) cart = parsed as StoredCartEntry[];
    } catch {
      cart = [];
    }

    return {
      token,
      customer: {
        id: row.id,
        customerCode: row.customer_code,
        businessName: row.business_name,
        contactPerson: row.contact_person,
        email: row.email,
        phone: row.phone,
        gstin: row.gstin,
        cartJson: cart,
      },
    };
  });
}

async function mintSupabaseCustomerSession(
  email: string,
): Promise<{ accessToken: string; refreshToken: string; userId: string }> {
  const sb = getSupabaseAdmin();
  const { data: linkData, error: linkErr } = await sb.auth.admin.generateLink({
    type: "magiclink",
    email,
  });
  const hashedToken = linkData?.properties?.hashed_token;
  const emailOtp = linkData?.properties?.email_otp;
  if (linkErr || (!hashedToken && !emailOtp)) {
    throw new Error(linkErr?.message || "Could not create buyer login session. Please try again.");
  }

  const authClient = getSupabaseAuthClient();
  let lastErrorMsg = "";

  // Try modern GoTrue token_hash types ("email" and "magiclink"), then email_otp fallback
  if (hashedToken) {
    for (const otpType of ["magiclink", "email"] as const) {
      const { data: verifyData, error: verifyErr } = await authClient.auth.verifyOtp({
        token_hash: hashedToken,
        type: otpType,
      });
      if (!verifyErr && verifyData.session?.access_token && verifyData.user) {
        return {
          accessToken: verifyData.session.access_token,
          refreshToken: verifyData.session.refresh_token,
          userId: verifyData.user.id,
        };
      }
      if (verifyErr?.message) lastErrorMsg = verifyErr.message;
    }
  }

  if (emailOtp) {
    const { data: verifyData, error: verifyErr } = await authClient.auth.verifyOtp({
      email,
      token: emailOtp,
      type: "email",
    });
    if (!verifyErr && verifyData.session?.access_token && verifyData.user) {
      return {
        accessToken: verifyData.session.access_token,
        refreshToken: verifyData.session.refresh_token,
        userId: verifyData.user.id,
      };
    }
    if (verifyErr?.message) lastErrorMsg = verifyErr.message;
  }

  throw new Error(lastErrorMsg || "Could not establish buyer session. Please try again.");
}

async function findActiveRegisteredBuyerByEmail(email: string): Promise<{
  id: string;
  customerCode: string;
  businessName: string;
  contactPerson: string;
  email: string;
  phone: string;
  gstin: string;
  authUserId: string;
  cartJson: StoredCartEntry[];
} | null> {
  const normalized = normalizeNotificationEmail(email);
  if (!normalized) return null;

  if (isSupabaseConfigured()) {
    const sb = getSupabaseAdmin();
    const { data, error } = await sb
      .from("customers")
      .select(
        "id, customer_code, business_name, contact_person, email, phone, gstin, auth_user_id, cart_json",
      )
      .ilike("email", escapeLikePattern(normalized))
      .not("auth_user_id", "is", null)
      .is("archived_at", null)
      .limit(1)
      .maybeSingle();
    if (error || !data) return null;
    if (normalizeNotificationEmail(String(data.email ?? "")) !== normalized) return null;
    return {
      id: String(data.id),
      customerCode: String(data.customer_code),
      businessName: String(data.business_name),
      contactPerson: String(data.contact_person),
      email: String(data.email ?? ""),
      phone: String(data.phone ?? ""),
      gstin: String(data.gstin ?? ""),
      authUserId: String(data.auth_user_id),
      cartJson: Array.isArray(data.cart_json) ? (data.cart_json as StoredCartEntry[]) : [],
    };
  }

  return withB2BDb(async (db) => {
    const row = await db.get<{
      id: string;
      customer_code: string;
      business_name: string;
      contact_person: string;
      email: string;
      phone: string;
      gstin: string;
      auth_user_id: string;
      cart_json: string;
    }>(
      `SELECT id, customer_code, business_name, contact_person, email, phone, gstin, auth_user_id, cart_json
       FROM customers
       WHERE LOWER(TRIM(email)) = ? AND auth_user_id IS NOT NULL AND archived_at IS NULL
       LIMIT 1`,
      [normalized],
    );
    if (!row) return null;
    let cart: StoredCartEntry[] = [];
    try {
      const parsed = JSON.parse(row.cart_json || "[]");
      if (Array.isArray(parsed)) cart = parsed as StoredCartEntry[];
    } catch {
      cart = [];
    }
    return {
      id: row.id,
      customerCode: row.customer_code,
      businessName: row.business_name,
      contactPerson: row.contact_person,
      email: row.email,
      phone: row.phone,
      gstin: row.gstin,
      authUserId: row.auth_user_id,
      cartJson: cart,
    };
  });
}

/**
 * Step 1 of Buyer Email OTP Authentication (Sign In or Account Creation).
 * Strictly isolated to `customers` (NEVER queries admin `profiles`).
 */
export async function requestBuyerAuthOtp(input: BuyerOtpRequestInput) {
  safeNoStore();
  const email = normalizeNotificationEmail(input.email);
  const existingBuyer = await findActiveRegisteredBuyerByEmail(email);

  if (input.mode === "signup" && existingBuyer) {
    throw new Error(
      "An account with this email already exists. Please sign in with Email OTP instead.",
    );
  }
  if (input.mode === "signin" && !existingBuyer) {
    throw new Error("No buyer account was found for this email. Please create an account first.");
  }

  const purpose = input.mode === "signup" ? "buyer_signup" : "buyer_login";
  const otp = String(randomInt(100000, 1000000));
  await createOtpChallenge({
    purpose,
    orderNumber: "",
    emailNormalized: email,
    otp,
  });

  const dispatchResult = await dispatchOtpMessage({
    email,
    otp,
    purpose,
    businessName: existingBuyer?.businessName,
  });

  let deliveredViaProvider = dispatchResult.deliveredAny;
  const channels: {
    channel: "email";
    status: "sent" | "skipped_not_configured" | "failed";
    providerName: string;
    errorMessage: string;
  }[] = [...dispatchResult.channels];

  // Only fall back to Supabase Auth Email OTP when custom Resend/SMTP is NOT configured at all.
  // If Resend/SMTP IS configured but returned an API error, never mask that error with a mismatched Supabase OTP.
  if (
    !deliveredViaProvider &&
    !getNotificationProviderStatus().email.configured &&
    isSupabaseConfigured()
  ) {
    try {
      const authClient = getSupabaseAuthClient();
      const { error: sbOtpErr } = await authClient.auth.signInWithOtp({
        email,
        options: { shouldCreateUser: input.mode === "signup" },
      });
      if (!sbOtpErr) {
        deliveredViaProvider = true;
        channels.push({
          channel: "email",
          status: "sent",
          providerName: "Supabase Auth Email",
          errorMessage: "",
        });
      }
    } catch {
      // Fall through honestly with unconfigured status
    }
  }

  if (isProductionRuntime() && !deliveredViaProvider) {
    throw new Error(
      "Email verification is temporarily unavailable on this server. Please contact Prime Fresh Oil Mills support or try again shortly.",
    );
  }

  return {
    email,
    maskedEmail: maskEmailAddress(email),
    mode: input.mode,
    expiresInSeconds: Math.floor(OTP_TTL_MS / 1000),
    deliveredViaProvider,
    channels,
    providerStatus: getNotificationProviderStatus(),
    // NEVER returned in production — strictly local dev/test when no live email provider is configured
    devPreviewOtp:
      !deliveredViaProvider && !isProductionRuntime() && isDevOrTestMode() ? otp : undefined,
  };
}

/**
 * Step 2a: Verifies Email OTP and creates a verified Buyer Account (no password required).
 * Safely links any unlinked guest orders (`auth_user_id IS NULL`) matching this verified email.
 */
export async function verifyBuyerSignUpOtp(
  input: BuyerSignUpOtpVerifyInput,
  options?: { setSessionCookie?: boolean },
): Promise<{
  customer: CustomerPrincipal;
  token: string;
  linkedGuestOrdersCount: number;
  linkedOrderNumbers: string[];
}> {
  safeNoStore();
  const email = normalizeNotificationEmail(input.email);
  const shouldSetCookie = options?.setSessionCookie !== false;

  const existingBuyer = await findActiveRegisteredBuyerByEmail(email);
  if (existingBuyer) {
    throw new Error(
      "An account with this email already exists. Please sign in with Email OTP instead.",
    );
  }

  let sbVerifiedSession: { accessToken: string; refreshToken: string; userId: string } | null =
    null;
  let consumedChallengeId: string | null = null;
  const customEmailConfigured = getNotificationProviderStatus().email.configured;

  if (isSupabaseConfigured() && !customEmailConfigured) {
    // Try Supabase Auth's native email OTP first when custom Resend/SMTP isn't configured
    const authClient = getSupabaseAuthClient();
    const { data: sbVerify, error: sbErr } = await authClient.auth.verifyOtp({
      email,
      token: input.otp.trim(),
      type: "email",
    });
    if (!sbErr && sbVerify.session?.access_token && sbVerify.user) {
      sbVerifiedSession = {
        accessToken: sbVerify.session.access_token,
        refreshToken: sbVerify.session.refresh_token,
        userId: sbVerify.user.id,
      };
    } else {
      consumedChallengeId = await consumeOtpChallenge({
        purpose: "buyer_signup",
        emailNormalized: email,
        otp: input.otp.trim(),
      });
    }
  } else {
    consumedChallengeId = await consumeOtpChallenge({
      purpose: "buyer_signup",
      emailNormalized: email,
      otp: input.otp.trim(),
    });
  }

  let customer: CustomerPrincipal;
  let token = "";
  let refreshToken: string | undefined;

  try {
    if (isSupabaseConfigured()) {
      const sb = getSupabaseAdmin();
      let authUserId = sbVerifiedSession?.userId ?? "";

      if (!authUserId) {
        const { data: createdAuth, error: authErr } = await sb.auth.admin.createUser({
          email,
          email_confirm: true,
          user_metadata: {
            account_type: "customer",
            business_name: input.businessName.trim(),
            contact_person: input.contactPerson.trim(),
          },
        });
        if (authErr || !createdAuth.user) {
          const msg = authErr?.message || "Could not create buyer account.";
          const code = (authErr as { code?: string } | null)?.code ?? "";
          if (
            /already\s+(been\s+)?registered|already\s+exists|email_exists/i.test(msg) ||
            code === "email_exists"
          ) {
            // Existing auth user without an active customer record — mint session and reuse auth_user_id
            const minted = await mintSupabaseCustomerSession(email);
            sbVerifiedSession = minted;
            authUserId = minted.userId;
          } else {
            throw new Error(msg);
          }
        } else {
          authUserId = createdAuth.user.id;
        }
      }

      const phoneNormalized = normalizePhoneDigits(input.phone);

      // If an archived customer row for this same email already holds this auth_user_id, reactivate it.
      // Never overwrite an active customer row or another email's record.
      const { data: existingByAuth } = await sb
        .from("customers")
        .select("id, customer_code, email, archived_at")
        .eq("auth_user_id", authUserId)
        .maybeSingle();

      let custRow: Record<string, unknown> | null = null;
      if (existingByAuth?.id) {
        if (!existingByAuth.archived_at) {
          throw new Error(
            "An account with this email already exists. Please sign in with Email OTP instead.",
          );
        }
        if (normalizeNotificationEmail(String(existingByAuth.email ?? "")) !== email) {
          throw new Error("Could not link buyer profile to this email address.");
        }
        const updatePayload = {
          business_name: input.businessName.trim(),
          contact_person: input.contactPerson.trim(),
          email,
          phone: input.phone.trim(),
          gstin: (input.gstin || "").trim().toUpperCase(),
          archived_at: null,
        };
        const upd = await sb
          .from("customers")
          .update({ ...updatePayload, phone_normalized: phoneNormalized })
          .eq("id", existingByAuth.id)
          .select(
            "id, customer_code, business_name, contact_person, email, phone, gstin, cart_json",
          )
          .single();
        if (upd.error && upd.error.message.includes("phone_normalized")) {
          const retry = await sb
            .from("customers")
            .update(updatePayload)
            .eq("id", existingByAuth.id)
            .select(
              "id, customer_code, business_name, contact_person, email, phone, gstin, cart_json",
            )
            .single();
          if (retry.error || !retry.data) {
            throw new Error(friendlyDbError(retry.error?.message, "Could not save buyer profile."));
          }
          custRow = retry.data as Record<string, unknown>;
        } else if (upd.error || !upd.data) {
          throw new Error(friendlyDbError(upd.error?.message, "Could not save buyer profile."));
        } else {
          custRow = upd.data as Record<string, unknown>;
        }
      } else {
        const customerCode = await sbNextSequence("customer", "PF-CUST");
        const baseInsert = {
          customer_code: customerCode,
          auth_user_id: authUserId,
          business_name: input.businessName.trim(),
          contact_person: input.contactPerson.trim(),
          email,
          phone: input.phone.trim(),
          gstin: (input.gstin || "").trim().toUpperCase(),
          category: "Website B2B Buyer",
          notes: "",
          cart_json: [],
        };
        const firstInsert = await sb
          .from("customers")
          .insert({ ...baseInsert, phone_normalized: phoneNormalized })
          .select(
            "id, customer_code, business_name, contact_person, email, phone, gstin, cart_json",
          )
          .single();
        if (firstInsert.error && firstInsert.error.message.includes("phone_normalized")) {
          const retry = await sb
            .from("customers")
            .insert(baseInsert)
            .select(
              "id, customer_code, business_name, contact_person, email, phone, gstin, cart_json",
            )
            .single();
          if (retry.error || !retry.data) {
            throw new Error(friendlyDbError(retry.error?.message, "Could not save buyer profile."));
          }
          custRow = retry.data as Record<string, unknown>;
        } else if (firstInsert.error || !firstInsert.data) {
          throw new Error(
            friendlyDbError(firstInsert.error?.message, "Could not save buyer profile."),
          );
        } else {
          custRow = firstInsert.data as Record<string, unknown>;
        }
      }

      if (!sbVerifiedSession) {
        sbVerifiedSession = await mintSupabaseCustomerSession(email);
      }
      token = sbVerifiedSession.accessToken;
      refreshToken = sbVerifiedSession.refreshToken;
      customer = {
        id: String(custRow["id"]),
        customerCode: String(custRow["customer_code"]),
        businessName: String(custRow["business_name"]),
        contactPerson: String(custRow["contact_person"]),
        email: String(custRow["email"] ?? email),
        phone: String(custRow["phone"] ?? ""),
        gstin: String(custRow["gstin"] ?? ""),
        cartJson: Array.isArray(custRow["cart_json"])
          ? (custRow["cart_json"] as StoredCartEntry[])
          : [],
      };
    } else {
      const created = await withB2BDb(async (db) => {
        const dup = await db.get<{ id: string }>(
          "SELECT id FROM customers WHERE LOWER(TRIM(email)) = ? AND auth_user_id IS NOT NULL AND archived_at IS NULL",
          [email],
        );
        if (dup) {
          throw new Error(
            "An account with this email already exists. Please sign in with Email OTP instead.",
          );
        }

        const customerId = crypto.randomUUID();
        const authUserId = crypto.randomUUID();
        const customerCode = await nextSequenceNumber(db, "customer", "PF-CUST");
        // Passwordless OTP account gets a random unguessable password hash
        const pwdHash = await hashPassword(randomBytes(24).toString("hex"));
        const phoneNormalized = normalizePhoneDigits(input.phone);

        await db.run(
          `INSERT INTO customers (
            id, customer_code, business_name, contact_person, email, phone, phone_normalized, gstin, category,
            notes, auth_user_id, password_hash, cart_json
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'Website B2B Buyer', '', ?, ?, '[]')`,
          [
            customerId,
            customerCode,
            input.businessName.trim(),
            input.contactPerson.trim(),
            email,
            input.phone.trim(),
            phoneNormalized,
            (input.gstin || "").trim().toUpperCase(),
            authUserId,
            pwdHash,
          ],
        );

        const sessionToken = randomBytes(32).toString("hex");
        await db.run(
          "INSERT INTO customer_sessions (token_hash, customer_id, expires_at) VALUES (?, ?, ?)",
          [sha256(sessionToken), customerId, new Date(Date.now() + CUSTOMER_TTL_MS).toISOString()],
        );

        return {
          token: sessionToken,
          customer: {
            id: customerId,
            customerCode,
            businessName: input.businessName.trim(),
            contactPerson: input.contactPerson.trim(),
            email,
            phone: input.phone.trim(),
            gstin: (input.gstin || "").trim().toUpperCase(),
            cartJson: [] as StoredCartEntry[],
          },
        };
      });
      token = created.token;
      customer = created.customer;
    }
  } catch (err) {
    await releaseOtpChallenge({
      challengeId: consumedChallengeId,
      purpose: "buyer_signup",
      emailNormalized: email,
    });
    throw err;
  }

  if (shouldSetCookie) safeSetCookie(token, refreshToken);

  // Safely auto-link any unlinked guest orders matching this newly OTP-verified email
  const linkRes = await linkGuestOrdersByVerifiedEmail(customer.id, email).catch(() => ({
    linkedOrderCount: 0,
    linkedOrderNumbers: [] as string[],
  }));

  try {
    await dispatchCustomerAccountEmail({
      customerId: customer.id,
      businessName: customer.businessName,
      email: customer.email,
      phone: customer.phone,
      eventType: "account_welcome",
      note:
        linkRes.linkedOrderCount > 0
          ? `${linkRes.linkedOrderCount} previous guest order(s) have been linked to your account.`
          : undefined,
    });
  } catch {
    // Non-blocking welcome email
  }

  return {
    token,
    customer,
    linkedGuestOrdersCount: linkRes.linkedOrderCount,
    linkedOrderNumbers: linkRes.linkedOrderNumbers,
  };
}

/**
 * Step 2b: Verifies Email OTP and signs in an existing Buyer Account (works for BOTH OTP-created
 * and existing password-created buyer accounts, preserving all prior order history).
 */
export async function verifyBuyerLoginOtp(
  input: BuyerLoginOtpVerifyInput,
  options?: { setSessionCookie?: boolean },
): Promise<{
  customer: CustomerPrincipal;
  token: string;
  linkedGuestOrdersCount: number;
  linkedOrderNumbers: string[];
}> {
  safeNoStore();
  const email = normalizeNotificationEmail(input.email);
  const shouldSetCookie = options?.setSessionCookie !== false;

  const existingBuyer = await findActiveRegisteredBuyerByEmail(email);
  if (!existingBuyer) {
    throw new Error("No buyer account was found for this email. Please create an account first.");
  }

  let sbVerifiedToken = "";
  let refreshToken: string | undefined;
  let consumedChallengeId: string | null = null;
  const customEmailConfigured = getNotificationProviderStatus().email.configured;

  if (isSupabaseConfigured() && !customEmailConfigured) {
    const authClient = getSupabaseAuthClient();
    const { data: sbVerify, error: sbErr } = await authClient.auth.verifyOtp({
      email,
      token: input.otp.trim(),
      type: "email",
    });
    if (
      !sbErr &&
      sbVerify.session?.access_token &&
      sbVerify.user?.id === existingBuyer.authUserId
    ) {
      sbVerifiedToken = sbVerify.session.access_token;
      refreshToken = sbVerify.session.refresh_token;
    } else {
      consumedChallengeId = await consumeOtpChallenge({
        purpose: "buyer_login",
        emailNormalized: email,
        otp: input.otp.trim(),
      });
    }
  } else {
    consumedChallengeId = await consumeOtpChallenge({
      purpose: "buyer_login",
      emailNormalized: email,
      otp: input.otp.trim(),
    });
  }

  let token = sbVerifiedToken;
  try {
    if (isSupabaseConfigured()) {
      if (!token) {
        const minted = await mintSupabaseCustomerSession(email);
        token = minted.accessToken;
        refreshToken = minted.refreshToken;
      }
    } else {
      token = randomBytes(32).toString("hex");
      await withB2BDb(async (db) => {
        await db.run(
          "INSERT INTO customer_sessions (token_hash, customer_id, expires_at) VALUES (?, ?, ?)",
          [sha256(token), existingBuyer.id, new Date(Date.now() + CUSTOMER_TTL_MS).toISOString()],
        );
      });
    }
  } catch (err) {
    await releaseOtpChallenge({
      challengeId: consumedChallengeId,
      purpose: "buyer_login",
      emailNormalized: email,
    });
    throw err;
  }

  if (shouldSetCookie) safeSetCookie(token, refreshToken);

  // Safely auto-link any unlinked guest orders placed with this verified email while signed out
  const linkRes = await linkGuestOrdersByVerifiedEmail(existingBuyer.id, email).catch(() => ({
    linkedOrderCount: 0,
    linkedOrderNumbers: [] as string[],
  }));

  return {
    token,
    customer: {
      id: existingBuyer.id,
      customerCode: existingBuyer.customerCode,
      businessName: existingBuyer.businessName,
      contactPerson: existingBuyer.contactPerson,
      email: existingBuyer.email,
      phone: existingBuyer.phone,
      gstin: existingBuyer.gstin,
      cartJson: existingBuyer.cartJson,
    },
    linkedGuestOrdersCount: linkRes.linkedOrderCount,
    linkedOrderNumbers: linkRes.linkedOrderNumbers,
  };
}

export async function customerSignOut(explicitToken?: string) {
  const token = explicitToken ?? safeGetCookie();
  if (token) {
    if (isSupabaseConfigured()) {
      try {
        const sb = getSupabaseAdmin();
        await sb.auth.admin.signOut(token);
      } catch {
        // Always clear cookie even if token was already expired/revoked
      }
    } else {
      await withB2BDb(async (db) => {
        await db.run("DELETE FROM customer_sessions WHERE token_hash = ?", [sha256(token)]);
      });
    }
  }
  safeClearCookie();
}

export async function syncCustomerCart(items: unknown[], explicitToken?: string) {
  const customer = await getCurrentCustomer(explicitToken);
  if (!customer) return { synced: false };

  const safeItems = Array.isArray(items) ? items.slice(0, 50) : [];

  if (isSupabaseConfigured()) {
    const sb = getSupabaseAdmin();
    await sb
      .from("customers")
      .update({ cart_json: safeItems, updated_at: new Date().toISOString() })
      .eq("id", customer.id);
    return { synced: true };
  }

  await withB2BDb(async (db) => {
    await db.run(
      "UPDATE customers SET cart_json = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?",
      [JSON.stringify(safeItems), customer.id],
    );
  });
  return { synced: true };
}

// ============================================================================
// PUBLIC BULK ORDER SUBMISSION (MULTI-ITEM B2B ORDER REQUEST)
// ============================================================================

function isSameGuestBuyer(
  record: Record<string, unknown>,
  input: PublicBulkOrderInput,
  email: string,
  phone: string,
): boolean {
  const same = (a: unknown, b: unknown) =>
    String(a ?? "")
      .trim()
      .toLowerCase() ===
    String(b ?? "")
      .trim()
      .toLowerCase();
  return (
    same(record["email"], email) &&
    normalizePhoneDigits(String(record["phone"] ?? "")) === phone &&
    same(record["business_name"], input.businessName) &&
    same(record["gstin"], input.gstin)
  );
}

export async function submitPublicBulkOrder(
  input: PublicBulkOrderInput,
  options?: { explicitToken?: string; setSessionCookie?: boolean },
) {
  if (input.websiteHoneypot && input.websiteHoneypot.trim() !== "") {
    throw new Error("Unable to process submission.");
  }

  const normalizedEmail = (input.email ?? "").trim().toLowerCase();
  const normalizedPhone = normalizePhoneDigits(input.phone ?? "");
  if (normalizedPhone.length > 0 && normalizedPhone.length !== 10) {
    throw new Error("Enter a valid 10-digit mobile number.");
  }
  if (!normalizedEmail && normalizedPhone.length !== 10) {
    throw new Error("Enter a valid email address to receive order updates.");
  }
  const signedInCustomer = await getCurrentCustomer(options?.explicitToken);

  if (isSupabaseConfigured()) {
    const sb = getSupabaseAdmin();

    // 1. Idempotency check by request_id
    const { data: existingOrder, error: existingErr } = await sb
      .from("orders")
      .select("id, order_number, status")
      .eq("request_id", input.requestId)
      .maybeSingle();

    if (existingErr && isMigration005Error(existingErr.message)) {
      throw new Error(friendlyDbError(existingErr.message, "Database update required."));
    }
    if (existingOrder) {
      return {
        orderId: String(existingOrder.id),
        orderNumber: String(existingOrder.order_number),
        status: String(existingOrder.status) as OrderStatus,
        duplicate: true,
        signedIn: Boolean(signedInCustomer),
      };
    }

    // 2. Validate every product line against real Supabase catalog & compute authoritative server pricing
    const [productResult, variantResult, business, pricingConfig, stock] = await Promise.all([
      sb
        .from("products")
        .select("id, name, product_categories(slug, name)")
        .eq("is_active", true)
        .is("archived_at", null),
      sb
        .from("packaging_variants")
        .select("id, product_id, name, pack_size, unit")
        .eq("is_active", true),
      sbReadBusinessProfile(),
      getPricingLogisticsConfig(),
      getPublicStockAvailability(),
    ]);

    if (productResult.error || variantResult.error)
      throw new Error("Could not verify product availability. Please retry.");
    const activeProducts = productResult.data;
    const productById = new Map<string, { id: string; name: string; family: ProductFamily }>();
    const productByName = new Map<string, { id: string; name: string; family: ProductFamily }>();
    for (const p of (activeProducts ?? []) as Record<string, unknown>[]) {
      const cat = p["product_categories"] as { slug?: string; name?: string } | null;
      const entry = {
        id: String(p["id"]),
        name: String(p["name"]),
        family: mapCategoryToFamily(cat?.slug ?? "", cat?.name ?? ""),
      };
      productById.set(entry.id, entry);
      productByName.set(entry.name.toLowerCase(), entry);
    }

    const variants = new Map(
      (variantResult.data ?? []).map((v) => [String(v.id), v as PackagingVariantRow]),
    );

    const validatedLines = input.items.map((item) => {
      const matched = item.productId
        ? productById.get(item.productId)
        : productByName.get(item.productName.trim().toLowerCase());
      if (!matched) {
        throw new Error(`Product "${item.productName}" is no longer available in the catalog.`);
      }
      const { variant, packSize, quantity, packaging } = validateOrderPackaging(
        item,
        matched,
        variants,
      );
      return {
        productId: matched.id,
        productName: matched.name,
        family: matched.family,
        packagingVariantId: variant?.id,
        packagingMode: (variant
          ? "configured"
          : item.packCount && item.packCount > 0
            ? "pack"
            : "bulk") as "configured" | "pack" | "bulk",
        packCount: item.packCount,
        packSize,
        packaging,
        quantity,
        unit: item.unit,
      };
    });

    const pricingLines: PricingLineInput[] = validatedLines.map((l, idx) => ({
      lineKey: `${l.productId}::${idx}`,
      productId: l.productId,
      productName: l.productName,
      categoryFamily: l.family,
      packagingVariantId: l.packagingVariantId,
      packagingMode: l.packagingMode,
      packagingLabel: l.packaging,
      packCount: l.packCount,
      packSize: l.packSize,
      baseUnit: l.unit,
      totalQuantity: l.quantity,
    }));

    const estimate = calculateOrderEstimate({
      lines: pricingLines,
      config: pricingConfig,
      location: {
        state: input.deliveryState,
        pincode: input.deliveryPincode,
        address: input.deliveryAddress || input.deliveryLocation,
      },
      stock,
    });

    if (estimate.validationErrors.length > 0) {
      throw new Error(estimate.validationErrors[0]!);
    }

    // 3. Resolve customer record securely (never hijack another registered buyer's account)
    let customerId = signedInCustomer?.id ?? "";
    const signedInNow = Boolean(signedInCustomer);

    if (signedInCustomer) {
      // Refresh contact details on the buyer's own customer profile.
      await sb
        .from("customers")
        .update({
          business_name: input.businessName.trim(),
          contact_person: input.contactPerson.trim(),
          phone: input.phone.trim(),
          gstin: input.gstin.trim() || signedInCustomer.gstin,
          updated_at: new Date().toISOString(),
        })
        .eq("id", signedInCustomer.id);
    } else {
      // Guest submission. Nothing here proves who is typing, so an existing record is reused only
      // when every identifying detail already matches, and it is never rewritten.
      let matchedGuestId = "";
      if (normalizedEmail) {
        const { data: guestCandidates } = await sb
          .from("customers")
          .select("id, business_name, email, phone, gstin")
          .is("auth_user_id", null)
          .is("archived_at", null)
          .eq("email", normalizedEmail)
          .order("updated_at", { ascending: false })
          .limit(50);
        const found = ((guestCandidates ?? []) as Record<string, unknown>[]).find((c) =>
          isSameGuestBuyer(c, input, normalizedEmail, normalizedPhone),
        );
        if (found?.["id"]) matchedGuestId = String(found["id"]);
      }

      if (matchedGuestId) {
        customerId = matchedGuestId;
      } else {
        const customerCode = await sbNextSequence("customer", "PF-CUST");
        const baseInsert = {
          customer_code: customerCode,
          business_name: input.businessName.trim(),
          contact_person: input.contactPerson.trim(),
          email: normalizedEmail,
          phone: input.phone.trim(),
          gstin: (input.gstin ?? "").trim(),
          category: "Website B2B Buyer",
          notes: "",
        };
        let newCust: { id: string } | null = null;
        let newCustErr: { message?: string } | null = null;
        const firstCust = await sb
          .from("customers")
          .insert({ ...baseInsert, phone_normalized: normalizedPhone })
          .select("id")
          .single();
        if (firstCust.error && firstCust.error.message.includes("phone_normalized")) {
          const retryCust = await sb.from("customers").insert(baseInsert).select("id").single();
          newCust = retryCust.data as { id: string } | null;
          newCustErr = retryCust.error;
        } else {
          newCust = firstCust.data as { id: string } | null;
          newCustErr = firstCust.error;
        }
        if (newCustErr || !newCust) {
          throw new Error(friendlyDbError(newCustErr?.message, "Could not create buyer record."));
        }
        customerId = String(newCust.id);
      }
    }

    // 4. Insert order with server-calculated pricing (NEVER trusts frontend prices; final confirmation stays with mill)
    const orderNumber = await sbNextSequence("order", business.orderPrefix || "PF-ORD");
    const fullDeliveryAddress = composeFullDeliveryAddress(input);
    const fullBillingAddress =
      input.billingSameAsDelivery === false && input.billingAddress?.trim()
        ? input.billingAddress.trim()
        : fullDeliveryAddress;
    const orderNotes = composeOrderNotes(input, estimate);
    const expectedDeliveryDate = estimate.deliveryTimeline.canPromiseWindow
      ? computeExpectedDeliveryDate(estimate.deliveryTimeline.estimatedDays)
      : null;

    const orderSubtotalPaise =
      estimate.totalOilAndGoodsPaise !== null
        ? estimate.totalOilAndGoodsPaise +
          estimate.totalPackagingPaise +
          estimate.totalOtherChargesPaise
        : 0;
    const orderTaxPaise = estimate.totalGstPaise ?? 0;
    const orderFreightPaise = estimate.transportChargePaise ?? 0;
    const orderTotalPaise = estimate.estimatedGrandTotalPaise ?? 0;

    const baseOrderPayload = {
      order_number: orderNumber,
      customer_id: customerId,
      request_id: input.requestId,
      status: "Request Received",
      payment_status: "Unpaid",
      pricing_confirmed: false,
      source: signedInNow ? "Website Bulk Order" : "Guest Website Order",
      paid_paise: 0,
      subtotal_paise: orderSubtotalPaise,
      discount_paise: 0,
      tax_paise: orderTaxPaise,
      freight_paise: orderFreightPaise,
      total_paise: orderTotalPaise,
      delivery_address: fullDeliveryAddress,
      expected_delivery_date: expectedDeliveryDate,
      notes: orderNotes,
    };

    let order: { id: string } | null = null;
    let orderErr: { message?: string } | null = null;
    let usedBillingFallback = false;

    const firstInsert = await sb
      .from("orders")
      .insert({ ...baseOrderPayload, billing_address: fullBillingAddress })
      .select("id")
      .single();

    if (firstInsert.error && isMigration006MissingError(firstInsert.error.message)) {
      usedBillingFallback = true;
      const retryInsert = await sb.from("orders").insert(baseOrderPayload).select("id").single();
      order = retryInsert.data as { id: string } | null;
      orderErr = retryInsert.error;
    } else {
      order = firstInsert.data as { id: string } | null;
      orderErr = firstInsert.error;
    }

    if (orderErr || !order) {
      throw new Error(friendlyDbError(orderErr?.message, "Could not save your order request."));
    }
    if (usedBillingFallback) {
      await saveOrderBillingAddressFallback(String(order.id), fullBillingAddress);
    }

    // Save default billing & shipping addresses on first order for registered accounts
    if (signedInNow) {
      const { count: addrCount } = await sb
        .from("customer_addresses")
        .select("id", { count: "exact", head: true })
        .eq("customer_id", customerId);
      if ((addrCount ?? 0) === 0) {
        await sb.from("customer_addresses").insert([
          {
            customer_id: customerId,
            address_type: "shipping",
            line1: (input.deliveryAddress?.trim() || input.deliveryLocation.trim()).slice(0, 300),
            state: input.deliveryState?.trim() ?? "",
            postal_code: input.deliveryPincode?.trim() ?? "",
            country: "India",
            is_default: true,
          },
          {
            customer_id: customerId,
            address_type: "billing",
            line1: fullBillingAddress.slice(0, 300),
            state: input.billingSameAsDelivery === false ? "" : (input.deliveryState?.trim() ?? ""),
            postal_code:
              input.billingSameAsDelivery === false ? "" : (input.deliveryPincode?.trim() ?? ""),
            country: "India",
            is_default: true,
          },
        ]);
      }
    }

    const { error: itemsErr } = await sb.from("order_items").insert(
      validatedLines.map((line, idx) => {
        const calcLine = estimate.lines[idx];
        return {
          order_id: order.id,
          product_id: line.productId,
          product_name: line.productName,
          packaging: line.packaging,
          quantity: line.quantity,
          unit: line.unit,
          unit_price_paise: calcLine?.unitRatePaise ?? 0,
          gst_rate_bps: calcLine?.gstRateBps ?? 0,
          line_total_paise: calcLine?.lineTotalPaise ?? 0,
        };
      }),
    );

    if (itemsErr) {
      await sb.from("orders").delete().eq("id", order.id);
      throw new Error(friendlyDbError(itemsErr.message, "Could not save order items."));
    }
    if (signedInCustomer) {
      await sb
        .from("customers")
        .update({ cart_json: [], updated_at: new Date().toISOString() })
        .eq("id", signedInCustomer.id);
    }

    // Notify factory owner in Admin Home dashboard
    const itemSummary =
      validatedLines.length === 1
        ? `${validatedLines[0]!.productName} (${validatedLines[0]!.quantity} ${validatedLines[0]!.unit})`
        : `${validatedLines.length} products (${validatedLines
            .map((l) => l.productName)
            .slice(0, 2)
            .join(", ")}${validatedLines.length > 2 ? "…" : ""})`;

    await sb.from("notifications").insert({
      title: `New ${signedInNow ? "Bulk" : "Guest"} Order Request ${orderNumber} — ${input.businessName.trim()}`,
      body: `${itemSummary} · Delivery: ${fullDeliveryAddress}`,
      kind: "order_request",
      entity_type: "order",
      entity_id: order.id,
    });

    const customerNotifs = await dispatchCustomerLifecycleNotification({
      orderId: String(order.id),
      customerId,
      orderNumber,
      businessName: input.businessName.trim(),
      phone: input.phone.trim(),
      email: normalizedEmail,
      eventType: "order_received",
      totalPaise: orderTotalPaise,
    });

    await dispatchAdminNewActivityAlert({
      kind: "new_order",
      referenceCode: orderNumber,
      companyName: input.businessName.trim(),
      contactName: input.contactPerson.trim(),
      phone: input.phone.trim(),
      summary: `${input.items.length} product line(s) · Delivery: ${(input.deliveryAddress || input.deliveryLocation || "To be confirmed").trim()}`,
    });

    // Immediately issue signed httpOnly guest tracking session cookie for guest buyers
    // so their submitted order and in-app notifications appear immediately without login or refresh loss.
    if (!signedInNow) {
      issueGuestTrackSessionCookie(input.phone, {
        email: normalizedEmail || undefined,
        orderId: String(order.id),
        setSessionCookie: options?.setSessionCookie !== false,
      });
    }

    return {
      orderId: String(order.id),
      orderNumber,
      status: "Request Received" as OrderStatus,
      duplicate: false,
      signedIn: signedInNow,
      isGuestOrder: !signedInNow,
      billingAddress: fullBillingAddress,
      deliveryAddress: fullDeliveryAddress,
      pricingEstimate: estimate,
      deliveryTimeline: estimate.deliveryTimeline,
      notifications: customerNotifs,
    };
  }

  // SQLite local fallback (for isolated automated unit & E2E tests)
  const [pricingConfig, stock] = await Promise.all([
    getPricingLogisticsConfig(),
    getPublicStockAvailability(),
  ]);

  return withB2BDb(async (db) => {
    const existing = await db.get<{ id: string; order_number: string; status: OrderStatus }>(
      "SELECT id, order_number, status FROM orders WHERE request_id = ?",
      [input.requestId],
    );
    if (existing) {
      return {
        orderId: existing.id,
        orderNumber: existing.order_number,
        status: existing.status,
        duplicate: true,
        signedIn: Boolean(signedInCustomer),
      };
    }

    const dbProducts = await db.all<{
      id: string;
      name: string;
      cat_slug: string;
      cat_name: string;
    }>(
      `SELECT p.id, p.name, c.slug AS cat_slug, c.name AS cat_name
       FROM products p JOIN product_categories c ON c.id = p.category_id
       WHERE p.is_active = 1 AND p.archived_at IS NULL`,
    );
    const variantRows = await db.all<PackagingVariantRow>(
      "SELECT * FROM packaging_variants WHERE is_active = 1",
    );
    const variants = new Map(variantRows.map((v) => [v.id, v]));

    const byId = new Map(
      dbProducts.map((p) => [
        p.id,
        { id: p.id, name: p.name, family: mapCategoryToFamily(p.cat_slug, p.cat_name) },
      ]),
    );
    const byName = new Map(
      dbProducts.map((p) => [
        p.name.toLowerCase(),
        { id: p.id, name: p.name, family: mapCategoryToFamily(p.cat_slug, p.cat_name) },
      ]),
    );

    const validatedLines = input.items.map((item) => {
      const matched = item.productId
        ? byId.get(item.productId)
        : byName.get(item.productName.trim().toLowerCase());
      if (!matched) {
        throw new Error(`Product "${item.productName}" is no longer available in the catalog.`);
      }
      const { variant, packSize, quantity, packaging } = validateOrderPackaging(
        item,
        matched,
        variants,
      );
      return {
        productId: matched.id,
        productName: matched.name,
        family: matched.family,
        packagingVariantId: variant?.id,
        packagingMode: (variant
          ? "configured"
          : item.packCount && item.packCount > 0
            ? "pack"
            : "bulk") as "configured" | "pack" | "bulk",
        packCount: item.packCount,
        packSize,
        packaging,
        quantity,
        unit: item.unit,
      };
    });

    const pricingLines: PricingLineInput[] = validatedLines.map((l, idx) => ({
      lineKey: `${l.productId}::${idx}`,
      productId: l.productId,
      productName: l.productName,
      categoryFamily: l.family,
      packagingVariantId: l.packagingVariantId,
      packagingMode: l.packagingMode,
      packagingLabel: l.packaging,
      packCount: l.packCount,
      packSize: l.packSize,
      baseUnit: l.unit,
      totalQuantity: l.quantity,
    }));

    const estimate = calculateOrderEstimate({
      lines: pricingLines,
      config: pricingConfig,
      location: {
        state: input.deliveryState,
        pincode: input.deliveryPincode,
        address: input.deliveryAddress || input.deliveryLocation,
      },
      stock,
    });

    if (estimate.validationErrors.length > 0) {
      throw new Error(estimate.validationErrors[0]!);
    }

    let customerId = signedInCustomer?.id ?? "";
    const signedInNow = Boolean(signedInCustomer);

    if (signedInCustomer) {
      await db.run(
        `UPDATE customers SET business_name = ?, contact_person = ?, phone = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
        [
          input.businessName.trim(),
          input.contactPerson.trim(),
          input.phone.trim(),
          signedInCustomer.id,
        ],
      );
    } else {
      let guestId = "";
      if (normalizedEmail) {
        const candidates = await db.all<Record<string, unknown>>(
          `SELECT id, business_name, email, phone, gstin FROM customers
           WHERE auth_user_id IS NULL AND archived_at IS NULL AND LOWER(email) = ?
           ORDER BY updated_at DESC`,
          [normalizedEmail],
        );
        const matched = candidates.find((c) =>
          isSameGuestBuyer(c, input, normalizedEmail, normalizedPhone),
        );
        if (matched) guestId = String(matched["id"]);
      }

      if (guestId) {
        customerId = guestId;
      } else {
        customerId = crypto.randomUUID();
        const customerCode = await nextSequenceNumber(db, "customer", "PF-CUST");
        await db.run(
          `INSERT INTO customers (id, customer_code, business_name, contact_person, email, phone, phone_normalized, gstin, category, notes)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'Website B2B Buyer', '')`,
          [
            customerId,
            customerCode,
            input.businessName.trim(),
            input.contactPerson.trim(),
            normalizedEmail,
            input.phone.trim(),
            normalizedPhone,
            (input.gstin ?? "").trim(),
          ],
        );
      }
    }

    const bizRow = await db.get<{ value_json: string }>(
      "SELECT value_json FROM business_settings WHERE setting_key = 'business_profile'",
    );
    let business: BusinessProfile = DEFAULT_BUSINESS_PROFILE;
    if (bizRow?.value_json) {
      try {
        business = {
          ...DEFAULT_BUSINESS_PROFILE,
          ...(JSON.parse(bizRow.value_json) as Partial<BusinessProfile>),
        };
      } catch {
        business = DEFAULT_BUSINESS_PROFILE;
      }
    }
    const orderId = crypto.randomUUID();
    const orderNumber = await nextSequenceNumber(db, "order", business.orderPrefix || "PF-ORD");
    const fullDeliveryAddress = composeFullDeliveryAddress(input);
    const fullBillingAddress =
      input.billingSameAsDelivery === false && input.billingAddress?.trim()
        ? input.billingAddress.trim()
        : fullDeliveryAddress;
    const orderNotes = composeOrderNotes(input, estimate);
    const expectedDeliveryDate = estimate.deliveryTimeline.canPromiseWindow
      ? computeExpectedDeliveryDate(estimate.deliveryTimeline.estimatedDays)
      : null;

    const orderSubtotalPaise =
      estimate.totalOilAndGoodsPaise !== null
        ? estimate.totalOilAndGoodsPaise +
          estimate.totalPackagingPaise +
          estimate.totalOtherChargesPaise
        : 0;
    const orderTaxPaise = estimate.totalGstPaise ?? 0;
    const orderFreightPaise = estimate.transportChargePaise ?? 0;
    const orderTotalPaise = estimate.estimatedGrandTotalPaise ?? 0;

    await db.run(
      `INSERT INTO orders (
        id, order_number, customer_id, request_id, status, payment_status, pricing_confirmed,
        source, paid_paise, subtotal_paise, discount_paise, tax_paise, freight_paise, total_paise,
        billing_address, delivery_address, expected_delivery_date, notes
      ) VALUES (?, ?, ?, ?, 'Request Received', 'Unpaid', 0, ?, 0, ?, 0, ?, ?, ?, ?, ?, ?, ?)`,
      [
        orderId,
        orderNumber,
        customerId,
        input.requestId,
        signedInNow ? "Website Bulk Order" : "Guest Website Order",
        orderSubtotalPaise,
        orderTaxPaise,
        orderFreightPaise,
        orderTotalPaise,
        fullBillingAddress,
        fullDeliveryAddress,
        expectedDeliveryDate,
        orderNotes,
      ],
    );

    if (signedInNow) {
      const addrCountRow = await db.get<{ n: number }>(
        "SELECT COUNT(*) AS n FROM customer_addresses WHERE customer_id = ?",
        [customerId],
      );
      if (Number(addrCountRow?.n ?? 0) === 0) {
        await db.run(
          `INSERT INTO customer_addresses (id, customer_id, address_type, line1, state, postal_code, country, is_default)
           VALUES (?, ?, 'shipping', ?, ?, ?, 'India', 1)`,
          [
            crypto.randomUUID(),
            customerId,
            (input.deliveryAddress?.trim() || input.deliveryLocation.trim()).slice(0, 300),
            input.deliveryState?.trim() ?? "",
            input.deliveryPincode?.trim() ?? "",
          ],
        );
        await db.run(
          `INSERT INTO customer_addresses (id, customer_id, address_type, line1, state, postal_code, country, is_default)
           VALUES (?, ?, 'billing', ?, ?, ?, 'India', 1)`,
          [
            crypto.randomUUID(),
            customerId,
            fullBillingAddress.slice(0, 300),
            input.billingSameAsDelivery === false ? "" : (input.deliveryState?.trim() ?? ""),
            input.billingSameAsDelivery === false ? "" : (input.deliveryPincode?.trim() ?? ""),
          ],
        );
      }
    }

    for (const [idx, line] of validatedLines.entries()) {
      const calcLine = estimate.lines[idx];
      await db.run(
        `INSERT INTO order_items (
          id, order_id, product_id, product_name, packaging, quantity, unit,
          unit_price_paise, gst_rate_bps, line_total_paise
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          crypto.randomUUID(),
          orderId,
          line.productId,
          line.productName,
          line.packaging,
          line.quantity,
          line.unit,
          calcLine?.unitRatePaise ?? 0,
          calcLine?.gstRateBps ?? 0,
          calcLine?.lineTotalPaise ?? 0,
        ],
      );
    }
    if (signedInCustomer) {
      await db.run(
        "UPDATE customers SET cart_json = '[]', updated_at = CURRENT_TIMESTAMP WHERE id = ?",
        [signedInCustomer.id],
      );
    }

    await db.run(
      `INSERT INTO notifications (id, title, body, kind, entity_type, entity_id)
       VALUES (?, ?, ?, 'order_request', 'order', ?)`,
      [
        crypto.randomUUID(),
        `New ${signedInNow ? "Bulk" : "Guest"} Order Request ${orderNumber} — ${input.businessName.trim()}`,
        `${validatedLines.length} product(s) · Delivery: ${fullDeliveryAddress}`,
        orderId,
      ],
    );

    return {
      orderId,
      orderNumber,
      customerId,
      orderTotalPaise,
      fullBillingAddress,
      fullDeliveryAddress,
      signedInNow,
      estimate,
    };
  }).then(async (res) => {
    if ("duplicate" in res && res.duplicate) return res;
    const created = res as {
      orderId: string;
      orderNumber: string;
      customerId: string;
      orderTotalPaise: number;
      fullBillingAddress: string;
      fullDeliveryAddress: string;
      signedInNow: boolean;
      estimate: OrderPricingEstimate;
    };
    const customerNotifs = await dispatchCustomerLifecycleNotification({
      orderId: created.orderId,
      customerId: created.customerId,
      orderNumber: created.orderNumber,
      businessName: input.businessName.trim(),
      phone: input.phone.trim(),
      email: normalizedEmail,
      eventType: "order_received",
      totalPaise: created.orderTotalPaise,
    });
    await dispatchAdminNewActivityAlert({
      kind: "new_order",
      referenceCode: created.orderNumber,
      companyName: input.businessName.trim(),
      contactName: input.contactPerson.trim(),
      phone: input.phone.trim(),
      summary: `${input.items.length} product line(s) · Delivery: ${(input.deliveryAddress || input.deliveryLocation || "To be confirmed").trim()}`,
    });
    if (!created.signedInNow) {
      issueGuestTrackSessionCookie(input.phone, {
        email: normalizedEmail || undefined,
        orderId: created.orderId,
        setSessionCookie: options?.setSessionCookie !== false,
      });
    }
    return {
      orderId: created.orderId,
      orderNumber: created.orderNumber,
      status: "Request Received" as OrderStatus,
      duplicate: false,
      signedIn: created.signedInNow,
      isGuestOrder: !created.signedInNow,
      billingAddress: created.fullBillingAddress,
      deliveryAddress: created.fullDeliveryAddress,
      pricingEstimate: created.estimate,
      deliveryTimeline: created.estimate.deliveryTimeline,
      notifications: customerNotifs,
    };
  });
}

// ============================================================================
// CUSTOMER ORDER HISTORY & CONFIRMATION (STRICT PER-CUSTOMER ISOLATION)
// ============================================================================

export async function listMyOrders(explicitToken?: string): Promise<CustomerOrderRecord[]> {
  const customer = await getCurrentCustomer(explicitToken);
  if (!customer) {
    throw new Error("Please sign in to view your orders.");
  }

  if (isSupabaseConfigured()) {
    const sb = getSupabaseAdmin();
    const { data: orders, error: ordersErr } = await sb
      .from("orders")
      .select("*")
      .eq("customer_id", customer.id)
      .order("created_at", { ascending: false });

    if (ordersErr) {
      throw new Error(friendlyDbError(ordersErr.message, "Could not load your orders."));
    }
    const orderRows = (orders ?? []) as Record<string, unknown>[];
    if (orderRows.length === 0) return [];

    const orderIds = orderRows.map((o) => String(o["id"]));
    const [{ data: items }, { data: dispatches }, workflowMap] = await Promise.all([
      sb.from("order_items").select("*").in("order_id", orderIds),
      sb
        .from("dispatches")
        .select(
          "id, order_id, dispatch_number, transporter_name, vehicle_number, lr_number, dispatch_date, expected_arrival, delivery_confirmed_at, status",
        )
        .in("order_id", orderIds),
      getBulkOrderWorkflowMap(orderIds),
    ]);

    return orderRows.map((r) => {
      const id = String(r["id"]);
      const wf = workflowMap.get(id);
      return {
        id,
        orderNumber: String(r["order_number"]),
        status: r["status"] as OrderStatus,
        paymentStatus: r["payment_status"] as PaymentStatus,
        pricingConfirmed:
          r["pricing_confirmed"] !== undefined && r["pricing_confirmed"] !== null
            ? Boolean(r["pricing_confirmed"])
            : Number(r["total_paise"] ?? 0) > 0,
        customerConfirmedAt: (r["customer_confirmed_at"] as string | null) ?? null,
        currentQuotationVersion:
          Number(r["current_quotation_version"] ?? 0) || (wf?.currentQuotationVersion ?? 0),
        approvedQuotationVersion:
          r["approved_quotation_version"] !== undefined && r["approved_quotation_version"] !== null
            ? Number(r["approved_quotation_version"])
            : (wf?.approvedQuotationVersion ?? null),
        subtotalPaise: Number(r["subtotal_paise"] ?? 0),
        discountPaise: Number(r["discount_paise"] ?? 0),
        taxPaise: Number(r["tax_paise"] ?? 0),
        freightPaise: Number(r["freight_paise"] ?? 0),
        totalPaise: Number(r["total_paise"] ?? 0),
        paidPaise: Number(r["paid_paise"] ?? 0),
        billingAddress: String(r["billing_address"] ?? "") || wf?.billingAddress || "",
        deliveryAddress: String(r["delivery_address"] ?? ""),
        expectedDeliveryDate: (r["expected_delivery_date"] as string | null) ?? null,
        notes: String(r["notes"] ?? ""),
        createdAt: String(r["created_at"]),
        updatedAt: String(r["updated_at"]),
        items: ((items ?? []) as Record<string, unknown>[])
          .filter((i) => String(i["order_id"]) === id)
          .map((i) => ({
            id: String(i["id"]),
            productId: (i["product_id"] as string | null) ?? null,
            productName: String(i["product_name"]),
            packaging: String(i["packaging"] ?? ""),
            quantity: Number(i["quantity"]),
            unit: String(i["unit"]),
            unitPricePaise: Number(i["unit_price_paise"] ?? 0),
            gstRateBps: Number(i["gst_rate_bps"] ?? 500),
            lineTotalPaise: Number(i["line_total_paise"] ?? 0),
          })),
        dispatches: ((dispatches ?? []) as Record<string, unknown>[])
          .filter((d) => String(d["order_id"]) === id)
          .map((d) => ({
            id: String(d["id"]),
            dispatchNumber: String(d["dispatch_number"]),
            transporterName: String(d["transporter_name"] ?? ""),
            vehicleNumber: String(d["vehicle_number"] ?? ""),
            lrNumber: String(d["lr_number"] ?? ""),
            dispatchDate: String(d["dispatch_date"] ?? ""),
            expectedArrival: (d["expected_arrival"] as string | null) ?? null,
            deliveryConfirmedAt: (d["delivery_confirmed_at"] as string | null) ?? null,
            status: String(d["status"] ?? "Scheduled"),
          })),
        revisions: wf?.revisions ?? [],
        messages: wf?.messages ?? [],
        notifications: wf?.notifications ?? [],
      };
    });
  }

  return withB2BDb(async (db) => {
    const orders = await db.all<Record<string, unknown>>(
      "SELECT * FROM orders WHERE customer_id = ? ORDER BY created_at DESC",
      [customer.id],
    );
    if (!orders.length) return [];
    const items = await db.all<Record<string, unknown>>(
      `SELECT oi.* FROM order_items oi JOIN orders o ON o.id = oi.order_id WHERE o.customer_id = ?`,
      [customer.id],
    );
    const dispatches = await db.all<Record<string, unknown>>(
      `SELECT d.* FROM dispatches d JOIN orders o ON o.id = d.order_id WHERE o.customer_id = ?`,
      [customer.id],
    );
    const workflowMap = await getBulkOrderWorkflowMapWithDb(
      db,
      orders.map((o) => String(o["id"])),
    );
    return orders.map((r) => {
      const id = String(r["id"]);
      const wf = workflowMap.get(id);
      return {
        id,
        orderNumber: String(r["order_number"]),
        status: r["status"] as OrderStatus,
        paymentStatus: r["payment_status"] as PaymentStatus,
        pricingConfirmed:
          r["pricing_confirmed"] !== undefined && r["pricing_confirmed"] !== null
            ? Boolean(r["pricing_confirmed"])
            : Number(r["total_paise"] ?? 0) > 0,
        customerConfirmedAt: (r["customer_confirmed_at"] as string | null) ?? null,
        currentQuotationVersion:
          Number(r["current_quotation_version"] ?? 0) || (wf?.currentQuotationVersion ?? 0),
        approvedQuotationVersion:
          r["approved_quotation_version"] !== undefined && r["approved_quotation_version"] !== null
            ? Number(r["approved_quotation_version"])
            : (wf?.approvedQuotationVersion ?? null),
        subtotalPaise: Number(r["subtotal_paise"] ?? 0),
        discountPaise: Number(r["discount_paise"] ?? 0),
        taxPaise: Number(r["tax_paise"] ?? 0),
        freightPaise: Number(r["freight_paise"] ?? 0),
        totalPaise: Number(r["total_paise"] ?? 0),
        paidPaise: Number(r["paid_paise"] ?? 0),
        billingAddress: String(r["billing_address"] ?? "") || wf?.billingAddress || "",
        deliveryAddress: String(r["delivery_address"] ?? ""),
        expectedDeliveryDate: (r["expected_delivery_date"] as string | null) ?? null,
        notes: String(r["notes"] ?? ""),
        createdAt: String(r["created_at"]),
        updatedAt: String(r["updated_at"]),
        items: items
          .filter((i) => String(i["order_id"]) === id)
          .map((i) => ({
            id: String(i["id"]),
            productId: (i["product_id"] as string | null) ?? null,
            productName: String(i["product_name"]),
            packaging: String(i["packaging"] ?? ""),
            quantity: Number(i["quantity"]),
            unit: String(i["unit"]),
            unitPricePaise: Number(i["unit_price_paise"] ?? 0),
            gstRateBps: Number(i["gst_rate_bps"] ?? 500),
            lineTotalPaise: Number(i["line_total_paise"] ?? 0),
          })),
        dispatches: dispatches
          .filter((d) => String(d["order_id"]) === id)
          .map((d) => ({
            id: String(d["id"]),
            dispatchNumber: String(d["dispatch_number"]),
            transporterName: String(d["transporter_name"] ?? ""),
            vehicleNumber: String(d["vehicle_number"] ?? ""),
            lrNumber: String(d["lr_number"] ?? ""),
            dispatchDate: String(d["dispatch_date"] ?? ""),
            expectedArrival: (d["expected_arrival"] as string | null) ?? null,
            deliveryConfirmedAt: (d["delivery_confirmed_at"] as string | null) ?? null,
            status: String(d["status"] ?? "Scheduled"),
          })),
        revisions: wf?.revisions ?? [],
        messages: wf?.messages ?? [],
        notifications: wf?.notifications ?? [],
      };
    });
  });
}

export async function confirmMyOrder(orderId: string, explicitToken?: string) {
  const customer = await getCurrentCustomer(explicitToken);
  if (!customer) {
    throw new Error("Please sign in to confirm your order.");
  }

  // If this order has versioned quotations, delegate to versioned approval for full audit history
  const wfMap = await getBulkOrderWorkflowMap([orderId]);
  const wf = wfMap.get(orderId);
  if (wf && wf.currentQuotationVersion > 0) {
    const res = await respondToOrderQuotation(
      {
        orderId,
        versionNumber: wf.currentQuotationVersion,
        decision: "accept",
        note: "",
      },
      {
        type: "customer",
        customerId: customer.id,
        displayName: customer.contactPerson || customer.businessName,
      },
    );
    return { confirmed: true, confirmedAt: res.respondedAt };
  }

  const now = new Date().toISOString();

  if (isSupabaseConfigured()) {
    const sb = getSupabaseAdmin();
    const { data: order } = await sb
      .from("orders")
      .select("id, order_number, customer_id, status")
      .eq("id", orderId)
      .maybeSingle();

    if (!order || String(order.customer_id) !== customer.id) {
      throw new Error("Order not found.");
    }
    if (order.status !== "Awaiting Customer Confirmation") {
      throw new Error("This order is not awaiting your confirmation.");
    }

    const { error } = await sb
      .from("orders")
      .update({
        status: "Confirmed",
        customer_confirmed_at: now,
        updated_at: now,
      })
      .eq("id", orderId)
      .eq("customer_id", customer.id);

    if (error) throw new Error(friendlyDbError(error.message, "Could not confirm order."));

    await sb.from("notifications").insert({
      title: `Customer Confirmed Order ${order.order_number} — ${customer.businessName}`,
      body: "Pricing and order details confirmed by buyer.",
      kind: "order_confirmed",
      entity_type: "order",
      entity_id: orderId,
    });

    await notifyOrderEvent(orderId, "order_confirmed");

    return { confirmed: true, confirmedAt: now };
  }

  return withB2BDb(async (db) => {
    const order = await db.get<{
      id: string;
      order_number: string;
      customer_id: string;
      status: string;
    }>("SELECT id, order_number, customer_id, status FROM orders WHERE id = ?", [orderId]);
    if (!order || order.customer_id !== customer.id) {
      throw new Error("Order not found.");
    }
    if (order.status !== "Awaiting Customer Confirmation") {
      throw new Error("This order is not awaiting your confirmation.");
    }
    await db.run(
      "UPDATE orders SET status = 'Confirmed', customer_confirmed_at = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND customer_id = ?",
      [now, orderId, customer.id],
    );
    return { confirmed: true, confirmedAt: now };
  }).then(async (res) => {
    await notifyOrderEvent(orderId, "order_confirmed");
    return res;
  });
}

const BUYER_CANCELLABLE_STATUSES = new Set<string>([
  "Request Received",
  "Under Review",
  "Price Confirmation Pending",
  "Awaiting Customer Confirmation",
  "Pending",
  "Confirmed",
]);

export async function cancelMyOrder(orderId: string, reason?: string, explicitToken?: string) {
  const customer = await getCurrentCustomer(explicitToken);
  if (!customer) {
    throw new Error("Please sign in to cancel your order.");
  }

  const cleanReason = (reason ?? "").trim().slice(0, 300);
  const now = new Date().toISOString();

  if (isSupabaseConfigured()) {
    const sb = getSupabaseAdmin();
    const { data: order } = await sb
      .from("orders")
      .select("id, order_number, customer_id, status")
      .eq("id", orderId)
      .maybeSingle();

    if (!order || String(order.customer_id) !== customer.id) {
      throw new Error("Order not found.");
    }
    const status = String(order.status);
    if (status === "Cancelled") {
      throw new Error("This order is already cancelled.");
    }
    if (!BUYER_CANCELLABLE_STATUSES.has(status)) {
      throw new Error(
        `Orders in "${status}" stage cannot be cancelled online. Please contact Prime Fresh support.`,
      );
    }

    const { error } = await sb
      .from("orders")
      .update({
        status: "Cancelled",
        updated_at: now,
      })
      .eq("id", orderId)
      .eq("customer_id", customer.id);

    if (error) throw new Error(friendlyDbError(error.message, "Could not cancel order."));

    await sb.from("notifications").insert({
      title: `Customer Cancelled Order ${order.order_number} — ${customer.businessName}`,
      body: cleanReason || "Cancelled by buyer from My Orders dashboard.",
      kind: "order_cancelled",
      entity_type: "order",
      entity_id: orderId,
    });

    await notifyOrderEvent(orderId, "order_cancelled", {
      note: cleanReason || "Cancelled by buyer request.",
    });

    return { cancelled: true, cancelledAt: now };
  }

  return withB2BDb(async (db) => {
    const order = await db.get<{
      id: string;
      order_number: string;
      customer_id: string;
      status: string;
    }>("SELECT id, order_number, customer_id, status FROM orders WHERE id = ?", [orderId]);
    if (!order || order.customer_id !== customer.id) {
      throw new Error("Order not found.");
    }
    if (order.status === "Cancelled") {
      throw new Error("This order is already cancelled.");
    }
    if (!BUYER_CANCELLABLE_STATUSES.has(order.status)) {
      throw new Error(
        `Orders in "${order.status}" stage cannot be cancelled online. Please contact Prime Fresh support.`,
      );
    }
    await db.run(
      "UPDATE orders SET status = 'Cancelled', updated_at = CURRENT_TIMESTAMP WHERE id = ? AND customer_id = ?",
      [orderId, customer.id],
    );
    return { cancelled: true, cancelledAt: now };
  }).then(async (res) => {
    await notifyOrderEvent(orderId, "order_cancelled", {
      note: cleanReason || "Cancelled by buyer request.",
    });
    return res;
  });
}

export async function respondMyOrderQuotation(
  input: RespondOrderQuotationInput,
  explicitToken?: string,
) {
  const customer = await getCurrentCustomer(explicitToken);
  if (!customer) {
    throw new Error("Please sign in to respond to your quotation.");
  }
  return respondToOrderQuotation(input, {
    type: "customer",
    customerId: customer.id,
    displayName: customer.contactPerson || customer.businessName,
  });
}

export async function addMyOrderMessage(
  input: { orderId: string; body: string },
  explicitToken?: string,
) {
  const customer = await getCurrentCustomer(explicitToken);
  if (!customer) {
    throw new Error("Please sign in to message the Prime Fresh team.");
  }
  return addOrderMessage({
    orderId: input.orderId,
    body: input.body,
    actor: {
      type: "customer",
      customerId: customer.id,
      displayName: customer.contactPerson || customer.businessName,
    },
  });
}

// ============================================================================
// OPTIONAL BUYER PROFILE, SAVED ADDRESSES & GUEST ORDER LINKING
// ============================================================================

export async function updateMyProfile(
  input: CustomerProfileUpdateInput,
  explicitToken?: string,
): Promise<CustomerPrincipal> {
  const customer = await getCurrentCustomer(explicitToken);
  if (!customer) throw new Error("Please sign in to update your profile.");

  const businessName = input.businessName.trim();
  const contactPerson = input.contactPerson.trim();
  const phone = input.phone.trim();
  const gstin = (input.gstin ?? "").trim().toUpperCase();

  if (isSupabaseConfigured()) {
    const sb = getSupabaseAdmin();
    const { error } = await sb
      .from("customers")
      .update({
        business_name: businessName,
        contact_person: contactPerson,
        phone,
        gstin,
        updated_at: new Date().toISOString(),
      })
      .eq("id", customer.id);
    if (error) throw new Error(friendlyDbError(error.message, "Could not update profile."));
  } else {
    await withB2BDb(async (db) => {
      await db.run(
        "UPDATE customers SET business_name = ?, contact_person = ?, phone = ?, gstin = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?",
        [businessName, contactPerson, phone, gstin, customer.id],
      );
    });
  }

  return {
    ...customer,
    businessName,
    contactPerson,
    phone,
    gstin,
  };
}

export async function listMyAddresses(explicitToken?: string): Promise<CustomerAddressRecord[]> {
  const customer = await getCurrentCustomer(explicitToken);
  if (!customer) throw new Error("Please sign in to view saved addresses.");

  if (isSupabaseConfigured()) {
    const sb = getSupabaseAdmin();
    const { data, error } = await sb
      .from("customer_addresses")
      .select("*")
      .eq("customer_id", customer.id)
      .order("address_type", { ascending: true })
      .order("is_default", { ascending: false })
      .order("created_at", { ascending: false });
    if (error) throw new Error(friendlyDbError(error.message, "Could not load saved addresses."));
    return ((data ?? []) as Record<string, unknown>[]).map((r) => ({
      id: String(r["id"]),
      addressType: String(r["address_type"]) === "billing" ? "billing" : "shipping",
      line1: String(r["line1"] ?? ""),
      line2: String(r["line2"] ?? ""),
      city: String(r["city"] ?? ""),
      state: String(r["state"] ?? ""),
      postalCode: String(r["postal_code"] ?? ""),
      country: String(r["country"] ?? "India"),
      isDefault: Boolean(r["is_default"]),
      createdAt: String(r["created_at"] ?? ""),
    }));
  }

  return withB2BDb(async (db) => {
    const rows = await db.all<Record<string, unknown>>(
      `SELECT * FROM customer_addresses WHERE customer_id = ?
       ORDER BY address_type ASC, is_default DESC, created_at DESC`,
      [customer.id],
    );
    return rows.map((r) => ({
      id: String(r["id"]),
      addressType: String(r["address_type"]) === "billing" ? "billing" : "shipping",
      line1: String(r["line1"] ?? ""),
      line2: String(r["line2"] ?? ""),
      city: String(r["city"] ?? ""),
      state: String(r["state"] ?? ""),
      postalCode: String(r["postal_code"] ?? ""),
      country: String(r["country"] ?? "India"),
      isDefault: Boolean(r["is_default"]),
      createdAt: String(r["created_at"] ?? ""),
    }));
  });
}

export async function saveMyAddress(
  input: CustomerAddressInput,
  explicitToken?: string,
): Promise<CustomerAddressRecord> {
  const customer = await getCurrentCustomer(explicitToken);
  if (!customer) throw new Error("Please sign in to save an address.");

  const now = new Date().toISOString();
  const payload = {
    addressType: input.addressType,
    line1: input.line1.trim(),
    line2: (input.line2 ?? "").trim(),
    city: (input.city ?? "").trim(),
    state: (input.state ?? "").trim(),
    postalCode: (input.postalCode ?? "").trim(),
    country: (input.country ?? "India").trim() || "India",
    isDefault: Boolean(input.isDefault),
  };

  if (isSupabaseConfigured()) {
    const sb = getSupabaseAdmin();
    if (payload.isDefault) {
      await sb
        .from("customer_addresses")
        .update({ is_default: false, updated_at: now })
        .eq("customer_id", customer.id)
        .eq("address_type", payload.addressType);
    }

    if (input.id) {
      const { data, error } = await sb
        .from("customer_addresses")
        .update({
          address_type: payload.addressType,
          line1: payload.line1,
          line2: payload.line2,
          city: payload.city,
          state: payload.state,
          postal_code: payload.postalCode,
          country: payload.country,
          is_default: payload.isDefault,
          updated_at: now,
        })
        .eq("id", input.id)
        .eq("customer_id", customer.id)
        .select("*")
        .single();
      if (error || !data) throw new Error(error?.message || "Address not found.");
      return {
        id: String(data.id),
        addressType: payload.addressType,
        line1: payload.line1,
        line2: payload.line2,
        city: payload.city,
        state: payload.state,
        postalCode: payload.postalCode,
        country: payload.country,
        isDefault: payload.isDefault,
        createdAt: String(data.created_at ?? now),
      };
    }

    const { data, error } = await sb
      .from("customer_addresses")
      .insert({
        customer_id: customer.id,
        address_type: payload.addressType,
        line1: payload.line1,
        line2: payload.line2,
        city: payload.city,
        state: payload.state,
        postal_code: payload.postalCode,
        country: payload.country,
        is_default: payload.isDefault,
      })
      .select("*")
      .single();
    if (error || !data) throw new Error(error?.message || "Could not save address.");
    return {
      id: String(data.id),
      addressType: payload.addressType,
      line1: payload.line1,
      line2: payload.line2,
      city: payload.city,
      state: payload.state,
      postalCode: payload.postalCode,
      country: payload.country,
      isDefault: payload.isDefault,
      createdAt: String(data.created_at ?? now),
    };
  }

  return withB2BDb(async (db) => {
    if (payload.isDefault) {
      await db.run(
        "UPDATE customer_addresses SET is_default = 0, updated_at = CURRENT_TIMESTAMP WHERE customer_id = ? AND address_type = ?",
        [customer.id, payload.addressType],
      );
    }
    if (input.id) {
      const existing = await db.get<{ id: string; created_at: string }>(
        "SELECT id, created_at FROM customer_addresses WHERE id = ? AND customer_id = ?",
        [input.id, customer.id],
      );
      if (!existing) throw new Error("Address not found.");
      await db.run(
        `UPDATE customer_addresses
         SET address_type = ?, line1 = ?, line2 = ?, city = ?, state = ?, postal_code = ?, country = ?, is_default = ?, updated_at = CURRENT_TIMESTAMP
         WHERE id = ? AND customer_id = ?`,
        [
          payload.addressType,
          payload.line1,
          payload.line2,
          payload.city,
          payload.state,
          payload.postalCode,
          payload.country,
          payload.isDefault ? 1 : 0,
          input.id,
          customer.id,
        ],
      );
      return { id: input.id, ...payload, createdAt: existing.created_at };
    }

    const id = crypto.randomUUID();
    await db.run(
      `INSERT INTO customer_addresses (
        id, customer_id, address_type, line1, line2, city, state, postal_code, country, is_default
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        customer.id,
        payload.addressType,
        payload.line1,
        payload.line2,
        payload.city,
        payload.state,
        payload.postalCode,
        payload.country,
        payload.isDefault ? 1 : 0,
      ],
    );
    return { id, ...payload, createdAt: now };
  });
}

export async function deleteMyAddress(addressId: string, explicitToken?: string): Promise<boolean> {
  const customer = await getCurrentCustomer(explicitToken);
  if (!customer) throw new Error("Please sign in to delete a saved address.");

  if (isSupabaseConfigured()) {
    const sb = getSupabaseAdmin();
    const { error } = await sb
      .from("customer_addresses")
      .delete()
      .eq("id", addressId)
      .eq("customer_id", customer.id);
    if (error) throw new Error(error.message);
    return true;
  }

  await withB2BDb(async (db) => {
    await db.run("DELETE FROM customer_addresses WHERE id = ? AND customer_id = ?", [
      addressId,
      customer.id,
    ]);
  });
  return true;
}

export async function requestLinkMyGuestOrdersOtp(
  input: string | { email?: string | undefined; phone?: string | undefined },
  explicitToken?: string,
) {
  const customer = await getCurrentCustomer(explicitToken);
  if (!customer) throw new Error("Please sign in to link previous guest orders.");
  return requestLinkGuestOrdersOtp(input, customer.email);
}

export async function verifyAndLinkMyGuestOrders(
  input: string | { email?: string | undefined; phone?: string | undefined },
  otp: string,
  explicitToken?: string,
) {
  const customer = await getCurrentCustomer(explicitToken);
  if (!customer) throw new Error("Please sign in to link previous guest orders.");
  return verifyAndLinkGuestOrders(customer.id, input, otp);
}

export async function linkCurrentGuestSessionToMyAccount(
  explicitCustomerToken?: string,
  explicitGuestToken?: string,
) {
  const customer = await getCurrentCustomer(explicitCustomerToken);
  if (!customer) throw new Error("Please sign in to link previous guest orders.");
  return linkVerifiedGuestSessionToCustomer(customer.id, explicitGuestToken);
}

// ============================================================================
// CUSTOMER IN-APP NOTIFICATION CENTRE (SCOPED STRICTLY TO VERIFIED OWNER)
// ============================================================================

async function listGuestSessionNotifications(session: {
  emailNormalized: string;
  phoneNormalized: string;
  orderIds?: string[] | undefined;
}) {
  const res = await listCustomerInAppNotifications({
    emailNormalized: session.emailNormalized || undefined,
    phoneNormalized: session.emailNormalized ? undefined : session.phoneNormalized || undefined,
    limit: session.orderIds ? 100 : undefined,
  });
  if (!session.orderIds) return res;
  const notifications = res.notifications.filter(
    (n) => n.orderId && session.orderIds?.includes(n.orderId),
  );
  return { notifications, unreadCount: notifications.filter((n) => !n.isRead).length };
}

export async function getMyCustomerNotifications(
  explicitCustomerToken?: string,
  explicitGuestToken?: string,
): Promise<{
  authenticated: boolean;
  mode: "account" | "guest" | "none";
  notifications: CustomerNotificationRecord[];
  unreadCount: number;
}> {
  safeNoStore();
  const customer = await getCurrentCustomer(explicitCustomerToken);
  if (customer) {
    // Strictly scoped to this authenticated customer's ID only (prevents cross-customer leakage via unverified phone)
    const res = await listCustomerInAppNotifications({
      customerId: customer.id,
    });
    return {
      authenticated: true,
      mode: "account",
      notifications: res.notifications,
      unreadCount: res.unreadCount,
    };
  }

  const guestSession = getVerifiedGuestSessionFromCookie(explicitGuestToken);
  if (guestSession) {
    const res = await listGuestSessionNotifications(guestSession);
    return {
      authenticated: true,
      mode: "guest",
      notifications: res.notifications,
      unreadCount: res.unreadCount,
    };
  }

  return {
    authenticated: false,
    mode: "none",
    notifications: [],
    unreadCount: 0,
  };
}

export async function markMyCustomerNotificationsRead(
  notificationId?: string,
  explicitCustomerToken?: string,
  explicitGuestToken?: string,
): Promise<{ updated: number }> {
  safeNoStore();
  const customer = await getCurrentCustomer(explicitCustomerToken);
  if (customer) {
    return markCustomerInAppNotificationsRead({
      customerId: customer.id,
      notificationId,
    });
  }

  const guestSession = getVerifiedGuestSessionFromCookie(explicitGuestToken);
  if (guestSession) {
    const identity = {
      emailNormalized: guestSession.emailNormalized || undefined,
      phoneNormalized: guestSession.emailNormalized
        ? undefined
        : guestSession.phoneNormalized || undefined,
    };
    if (!guestSession.orderIds) {
      return markCustomerInAppNotificationsRead({ ...identity, notificationId });
    }
    const visible = (await listGuestSessionNotifications(guestSession)).notifications.filter(
      (n) => !n.isRead && (!notificationId || n.id === notificationId),
    );
    let updated = 0;
    for (const n of visible) {
      const res = await markCustomerInAppNotificationsRead({ ...identity, notificationId: n.id });
      updated += res.updated;
    }
    return { updated };
  }

  return { updated: 0 };
}
