import { escapeLikePattern } from "@backend/utils/query";
import { createHash, createHmac, randomInt, timingSafeEqual } from "node:crypto";
import {
  deleteCookie,
  getCookie,
  setCookie,
  setResponseHeader,
} from "@tanstack/react-start/server";
import { DEFAULT_BUSINESS_PROFILE, withB2BDb } from "@backend/config/database.server";
import { getServerEnv, isProductionRuntime } from "@backend/config/env.server";
import type { DbClient } from "@backend/config/sqlite-driver.server";
import {
  getSupabaseAdmin,
  getSupabaseSecretKey,
  isSupabaseConfigured,
} from "@backend/config/supabase.server";
import { generateQuotationPdfBytes } from "@backend/services/pdf.server";
import {
  calculateQuotationTotals,
  formatDateIN,
  formatINR,
  type BusinessProfile,
  type CustomerNotificationEvent,
  type CustomerNotificationRecord,
  type NotificationChannel,
  type OrderMessageRecord,
  type OrderQuotationRevisionLine,
  type OrderQuotationRevisionRecord,
  type OrderStatus,
  type PaymentStatus,
  type QuotationRevisionStatus,
  type RespondOrderQuotationInput,
  type SendOrderQuotationInput,
  type StaffPrincipal,
} from "@backend/models/types";
import {
  dispatchCustomerLifecycleNotification,
  dispatchOtpMessage,
  getNotificationProviderStatus,
  isMigration006MissingError,
  maskEmailAddress,
  normalizeNotificationEmail,
  readSbWorkflowFallback,
  writeSbWorkflowFallback,
} from "@backend/services/notifications.server";

const GUEST_TRACK_COOKIE = "pf_guest_track_session";
const GUEST_TRACK_TTL_MS = 2 * 60 * 60 * 1000; // 2 hours
export const OTP_TTL_MS = 10 * 60 * 1000; // 10 minutes
const OTP_MAX_ATTEMPTS = 5;
const OTP_RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000;
const OTP_RATE_LIMIT_MAX = 5;
const GUEST_OTP_FALLBACK_KEY = "guest_otp_fallback_v1";

export type OtpPurpose = "track_order" | "link_account" | "buyer_login" | "buyer_signup";

export function normalizePhoneDigits(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  if (digits.length >= 10) return digits.slice(-10);
  return digits;
}

export function maskPhoneNumber(phone: string): string {
  const d = normalizePhoneDigits(phone);
  if (d.length < 4) return "****";
  return `${"*".repeat(Math.max(0, d.length - 4))}${d.slice(-4)}`;
}

function getGuestSigningSecret(): string {
  const secret =
    getServerEnv("GUEST_SESSION_SECRET") ||
    getSupabaseSecretKey() ||
    getServerEnv("PRIME_FRESH_OWNER_KEY");
  if (secret) return secret;
  if (isProductionRuntime()) {
    throw new Error("Guest sessions are not configured. Set GUEST_SESSION_SECRET.");
  }
  return "prime-fresh-local-guest-track-hmac-secret";
}

function buildOtpIdentifier(params: {
  emailNormalized?: string;
  phoneNormalized?: string;
}): string {
  const email = normalizeNotificationEmail(params.emailNormalized);
  if (email) return `email:${email}`;
  return normalizePhoneDigits(params.phoneNormalized ?? "");
}

function hashOtp(otp: string, identifier: string, purpose: string): string {
  return createHmac("sha256", getGuestSigningSecret())
    .update(`${purpose}:${identifier}:${otp}`)
    .digest("hex");
}

function safeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  try {
    return timingSafeEqual(Buffer.from(a, "hex"), Buffer.from(b, "hex"));
  } catch {
    return false;
  }
}

export type GuestSessionPayload = {
  phoneNormalized: string;
  emailNormalized?: string | undefined;
  /**
   * Set when the session came from submitting an order (no OTP proof of the email or phone).
   * Such a session may only see and act on these orders.
   */
  orderIds?: string[] | undefined;
  exp: number;
};

function signGuestTrackToken(
  phoneNormalized: string,
  emailNormalized?: string,
  orderIds?: string[],
): string {
  const payload: GuestSessionPayload = {
    phoneNormalized: normalizePhoneDigits(phoneNormalized),
    emailNormalized: normalizeNotificationEmail(emailNormalized) || undefined,
    orderIds,
    exp: Date.now() + GUEST_TRACK_TTL_MS,
  };
  const body = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = createHmac("sha256", getGuestSigningSecret()).update(body).digest("base64url");
  return `${body}.${sig}`;
}

export function verifyGuestTrackToken(token: string | undefined): GuestSessionPayload | null {
  if (!token || !token.includes(".")) return null;
  const [body, sig] = token.split(".");
  if (!body || !sig) return null;
  const expected = createHmac("sha256", getGuestSigningSecret()).update(body).digest("base64url");
  const a = Buffer.from(sig, "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(
      Buffer.from(body, "base64url").toString("utf8"),
    ) as GuestSessionPayload;
    const hasIdentity = Boolean(parsed.phoneNormalized || parsed.emailNormalized);
    if (!hasIdentity || typeof parsed.exp !== "number" || parsed.exp <= Date.now()) {
      return null;
    }
    return {
      phoneNormalized: parsed.phoneNormalized ?? "",
      emailNormalized: normalizeNotificationEmail(parsed.emailNormalized) || undefined,
      orderIds: Array.isArray(parsed.orderIds) ? parsed.orderIds.map(String) : undefined,
      exp: parsed.exp,
    };
  } catch {
    return null;
  }
}

function matchesGuestIdentity(
  custPhone: string | undefined | null,
  custEmail: string | undefined | null,
  actor: { phoneNormalized?: string | undefined; emailNormalized?: string | undefined },
): boolean {
  const actorEmail = normalizeNotificationEmail(actor.emailNormalized);
  const actorPhone = normalizePhoneDigits(actor.phoneNormalized ?? "");
  // Email is the only OTP-proven identity, so a phone match never widens an email session.
  if (actorEmail) {
    return normalizeNotificationEmail(custEmail) === actorEmail;
  }
  if (actorPhone && normalizePhoneDigits(custPhone ?? "") === actorPhone) {
    return true;
  }
  return false;
}

function guestCookieOptions() {
  return {
    httpOnly: true,
    sameSite: "strict" as const,
    secure: !import.meta.env.DEV,
    path: "/",
  };
}

function safeSetGuestCookie(token: string) {
  try {
    setCookie(GUEST_TRACK_COOKIE, token, {
      ...guestCookieOptions(),
      maxAge: Math.floor(GUEST_TRACK_TTL_MS / 1000),
    });
  } catch {
    // Direct test invocation outside HTTP context
  }
}

function safeGetGuestCookie(): string | undefined {
  try {
    return getCookie(GUEST_TRACK_COOKIE);
  } catch {
    return undefined;
  }
}

export function clearGuestTrackingSession() {
  try {
    deleteCookie(GUEST_TRACK_COOKIE, guestCookieOptions());
  } catch {
    // Direct test invocation
  }
}

/**
 * Issues a signed httpOnly guest tracking cookie for a buyer who just placed a guest order.
 * With `orderId` the session is limited to that order (plus any already granted to this browser),
 * because submitting an order does not prove ownership of the email or phone typed into it.
 */
export function issueGuestTrackSessionCookie(
  phone: string,
  options?: {
    email?: string | undefined;
    orderId?: string | undefined;
    setSessionCookie?: boolean;
  },
): string | null {
  const phoneNormalized = normalizePhoneDigits(phone);
  const emailNormalized = normalizeNotificationEmail(options?.email);
  if (phoneNormalized.length < 7 && !emailNormalized) return null;

  let orderIds: string[] | undefined;
  if (options?.orderId) {
    const current = verifyGuestTrackToken(safeGetGuestCookie());
    const sameBuyer =
      current &&
      (current.emailNormalized ?? "") === emailNormalized &&
      current.phoneNormalized === phoneNormalized;
    // Keep an existing OTP-verified session for the same buyer rather than narrowing it.
    if (sameBuyer && !current.orderIds) return safeGetGuestCookie() ?? null;
    orderIds = [...new Set([...((sameBuyer && current.orderIds) || []), options.orderId])].slice(
      -20,
    );
  }

  const token = signGuestTrackToken(phoneNormalized, emailNormalized || undefined, orderIds);
  if (options?.setSessionCookie !== false) {
    safeSetGuestCookie(token);
  }
  return token;
}

/**
 * Resolves the OTP-verified normalized phone number from the signed httpOnly guest tracking cookie.
 */
export function getVerifiedGuestPhoneFromCookie(explicitGuestToken?: string): string | null {
  const session = verifyGuestTrackToken(explicitGuestToken ?? safeGetGuestCookie());
  if (!session || session.orderIds) return null;
  return session.phoneNormalized || null;
}

/**
 * Resolves the guest identity (email + phone) from the signed httpOnly guest cookie.
 * Callers must honour `orderIds` when it is set.
 */
export function getVerifiedGuestSessionFromCookie(
  explicitGuestToken?: string,
): { phoneNormalized: string; emailNormalized: string; orderIds?: string[] | undefined } | null {
  const session = verifyGuestTrackToken(explicitGuestToken ?? safeGetGuestCookie());
  if (!session) return null;
  return {
    phoneNormalized: session.phoneNormalized ?? "",
    emailNormalized: session.emailNormalized ?? "",
    orderIds: session.orderIds,
  };
}

function assertSessionCoversOrder(session: GuestSessionPayload, orderId: string) {
  if (session.orderIds && !session.orderIds.includes(orderId)) {
    throw new Error("Please verify this order with Email OTP first.");
  }
}

function safeNoStore() {
  try {
    setResponseHeader("Cache-Control", "private, no-store");
  } catch {
    // Direct test invocation
  }
}

export function isDevOrTestMode(): boolean {
  if (isProductionRuntime()) return false;
  return Boolean(import.meta.env.DEV || getServerEnv("NODE_ENV") === "test");
}

// ============================================================================
// WORKFLOW METADATA & FALLBACK HELPERS
// ============================================================================

export type OrderWorkflowBundle = {
  revisions: OrderQuotationRevisionRecord[];
  messages: OrderMessageRecord[];
  notifications: CustomerNotificationRecord[];
  billingAddress: string;
  currentQuotationVersion: number;
  approvedQuotationVersion: number | null;
};

function mapRevisionRow(r: Record<string, unknown>): OrderQuotationRevisionRecord {
  let items: OrderQuotationRevisionLine[] = [];
  const rawItems = r["items_json"];
  if (Array.isArray(rawItems)) {
    items = rawItems as OrderQuotationRevisionLine[];
  } else if (typeof rawItems === "string") {
    try {
      const parsed = JSON.parse(rawItems);
      if (Array.isArray(parsed)) items = parsed as OrderQuotationRevisionLine[];
    } catch {
      items = [];
    }
  }
  return {
    id: String(r["id"]),
    orderId: String(r["order_id"]),
    versionNumber: Number(r["version_number"] ?? 1),
    status: String(r["status"] ?? "Sent") as QuotationRevisionStatus,
    items,
    subtotalPaise: Number(r["subtotal_paise"] ?? 0),
    packagingPaise: Number(r["packaging_paise"] ?? 0),
    otherChargesPaise: Number(r["other_charges_paise"] ?? 0),
    discountPaise: Number(r["discount_paise"] ?? 0),
    taxPaise: Number(r["tax_paise"] ?? 0),
    freightPaise: Number(r["freight_paise"] ?? 0),
    totalPaise: Number(r["total_paise"] ?? 0),
    paymentTerms: String(r["payment_terms"] ?? ""),
    validityDate: (r["validity_date"] as string | null) ?? null,
    expectedDeliveryDate: (r["expected_delivery_date"] as string | null) ?? null,
    notes: String(r["notes"] ?? ""),
    sentByName: String(r["sent_by_name"] ?? ""),
    customerResponseNote: String(r["customer_response_note"] ?? ""),
    respondedAt: (r["responded_at"] as string | null) ?? null,
    createdAt: String(r["created_at"] ?? ""),
  };
}

function mapMessageRow(r: Record<string, unknown>): OrderMessageRecord {
  return {
    id: String(r["id"]),
    orderId: String(r["order_id"]),
    senderRole: String(r["sender_role"]) === "admin" ? "admin" : "customer",
    senderName: String(r["sender_name"] ?? ""),
    body: String(r["body"] ?? ""),
    createdAt: String(r["created_at"] ?? ""),
  };
}

function mapNotificationRow(r: Record<string, unknown>): CustomerNotificationRecord {
  return {
    id: String(r["id"]),
    orderId: (r["order_id"] as string | null) ?? null,
    orderNumber: String(r["order_number"] ?? ""),
    eventType: String(r["event_type"]) as CustomerNotificationEvent,
    channel: String(r["channel"]) as NotificationChannel,
    recipient: String(r["recipient"] ?? ""),
    subject: String(r["subject"] ?? ""),
    body: String(r["body"] ?? ""),
    status: String(r["status"]) as "sent" | "skipped_not_configured" | "failed",
    providerName: String(r["provider_name"] ?? ""),
    errorMessage: String(r["error_message"] ?? ""),
    isRead: Boolean(r["is_read"]),
    readAt: (r["read_at"] as string | null) ?? null,
    createdAt: String(r["created_at"] ?? ""),
  };
}

export async function saveOrderBillingAddressFallback(orderId: string, billingAddress: string) {
  if (!isSupabaseConfigured()) return;
  const blob = await readSbWorkflowFallback();
  const prev = blob.orderMeta[orderId] ?? {};
  blob.orderMeta[orderId] = { ...prev, billingAddress };
  await writeSbWorkflowFallback(blob);
}

export async function getBulkOrderWorkflowMapWithDb(
  db: DbClient,
  orderIds: string[],
): Promise<Map<string, OrderWorkflowBundle>> {
  const result = new Map<string, OrderWorkflowBundle>();
  for (const id of orderIds) {
    result.set(id, {
      revisions: [],
      messages: [],
      notifications: [],
      billingAddress: "",
      currentQuotationVersion: 0,
      approvedQuotationVersion: null,
    });
  }
  if (orderIds.length === 0) return result;

  const placeholders = orderIds.map(() => "?").join(",");
  const [revs, msgs, notifs, orders] = await Promise.all([
    db.all<Record<string, unknown>>(
      `SELECT * FROM order_quotation_revisions WHERE order_id IN (${placeholders}) ORDER BY version_number DESC`,
      orderIds,
    ),
    db.all<Record<string, unknown>>(
      `SELECT * FROM order_messages WHERE order_id IN (${placeholders}) ORDER BY created_at ASC`,
      orderIds,
    ),
    db.all<Record<string, unknown>>(
      `SELECT * FROM customer_notifications WHERE order_id IN (${placeholders}) ORDER BY created_at DESC`,
      orderIds,
    ),
    db.all<Record<string, unknown>>(
      `SELECT id, billing_address, current_quotation_version, approved_quotation_version FROM orders WHERE id IN (${placeholders})`,
      orderIds,
    ),
  ]);

  for (const o of orders) {
    const entry = result.get(String(o["id"]));
    if (entry) {
      entry.billingAddress = String(o["billing_address"] ?? "");
      entry.currentQuotationVersion = Number(o["current_quotation_version"] ?? 0);
      entry.approvedQuotationVersion =
        o["approved_quotation_version"] !== null && o["approved_quotation_version"] !== undefined
          ? Number(o["approved_quotation_version"])
          : null;
    }
  }
  for (const r of revs) {
    const mapped = mapRevisionRow(r);
    result.get(mapped.orderId)?.revisions.push(mapped);
  }
  for (const m of msgs) {
    const mapped = mapMessageRow(m);
    result.get(mapped.orderId)?.messages.push(mapped);
  }
  for (const n of notifs) {
    const mapped = mapNotificationRow(n);
    if (mapped.orderId) result.get(mapped.orderId)?.notifications.push(mapped);
  }
  return result;
}

export async function getBulkOrderWorkflowMap(
  orderIds: string[],
): Promise<Map<string, OrderWorkflowBundle>> {
  const result = new Map<string, OrderWorkflowBundle>();
  for (const id of orderIds) {
    result.set(id, {
      revisions: [],
      messages: [],
      notifications: [],
      billingAddress: "",
      currentQuotationVersion: 0,
      approvedQuotationVersion: null,
    });
  }
  if (orderIds.length === 0) return result;

  if (isSupabaseConfigured()) {
    const sb = getSupabaseAdmin();
    const [revRes, msgRes, notifRes] = await Promise.all([
      sb
        .from("order_quotation_revisions")
        .select("*")
        .in("order_id", orderIds)
        .order("version_number", { ascending: false }),
      sb
        .from("order_messages")
        .select("*")
        .in("order_id", orderIds)
        .order("created_at", { ascending: true }),
      sb
        .from("customer_notifications")
        .select("*")
        .in("order_id", orderIds)
        .order("created_at", { ascending: false }),
    ]);

    const useFallback =
      isMigration006MissingError(revRes.error?.message) ||
      isMigration006MissingError(msgRes.error?.message) ||
      isMigration006MissingError(notifRes.error?.message);

    if (!useFallback) {
      for (const r of (revRes.data ?? []) as Record<string, unknown>[]) {
        const mapped = mapRevisionRow(r);
        const entry = result.get(mapped.orderId);
        if (entry) {
          entry.revisions.push(mapped);
          if (mapped.versionNumber > entry.currentQuotationVersion) {
            entry.currentQuotationVersion = mapped.versionNumber;
          }
          if (mapped.status === "Accepted") {
            entry.approvedQuotationVersion = mapped.versionNumber;
          }
        }
      }
      for (const m of (msgRes.data ?? []) as Record<string, unknown>[]) {
        const mapped = mapMessageRow(m);
        result.get(mapped.orderId)?.messages.push(mapped);
      }
      for (const n of (notifRes.data ?? []) as Record<string, unknown>[]) {
        const mapped = mapNotificationRow(n);
        if (mapped.orderId) result.get(mapped.orderId)?.notifications.push(mapped);
      }
      return result;
    }

    const blob = await readSbWorkflowFallback();
    for (const id of orderIds) {
      const entry = result.get(id)!;
      const revs = ((blob.revisions[id] ?? []) as OrderQuotationRevisionRecord[]).sort(
        (a, b) => b.versionNumber - a.versionNumber,
      );
      entry.revisions = revs;
      entry.messages = (blob.messages[id] ?? []) as OrderMessageRecord[];
      entry.notifications = (blob.notifications[id] ?? []) as CustomerNotificationRecord[];
      const meta = blob.orderMeta[id];
      entry.billingAddress = meta?.billingAddress ?? "";
      entry.currentQuotationVersion = meta?.currentQuotationVersion ?? revs[0]?.versionNumber ?? 0;
      entry.approvedQuotationVersion = meta?.approvedQuotationVersion ?? null;
    }
    return result;
  }

  return withB2BDb((db) => getBulkOrderWorkflowMapWithDb(db, orderIds));
}

// ============================================================================
// ADMIN: SEND / REVISE VERSIONED QUOTATION ON AN ORDER
// ============================================================================

export async function sendOrderQuotationRevision(
  actor: StaffPrincipal,
  input: SendOrderQuotationInput,
) {
  const calc = calculateQuotationTotals(
    input.items.map((item) => ({
      productId: item.productId || "",
      productName: item.productName,
      packaging: item.packaging || "",
      quantity: item.quantity,
      unit: item.unit,
      unitPricePaise: item.unitPricePaise,
      gstRateBps: item.gstRateBps,
    })),
    input.discountPaise,
    input.freightPaise,
  );

  const packagingPaise = Math.max(0, input.packagingPaise || 0);
  const otherChargesPaise = Math.max(0, input.otherChargesPaise || 0);
  const combinedSubtotalPaise = calc.subtotalPaise + packagingPaise + otherChargesPaise;
  const grandTotalPaise = calc.totalPaise + packagingPaise + otherChargesPaise;
  const now = new Date().toISOString();

  const revisionItems: OrderQuotationRevisionLine[] = calc.items.map((item, idx) => ({
    id: input.items[idx]?.id || undefined,
    productId: item.productId || undefined,
    productName: item.productName,
    packaging: item.packaging,
    quantity: item.quantity,
    unit: item.unit,
    unitPricePaise: item.unitPricePaise,
    gstRateBps: item.gstRateBps,
    lineSubtotalPaise: item.lineSubtotalPaise,
    lineTaxPaise: item.lineTaxPaise,
    lineTotalPaise: item.lineTotalPaise,
  }));

  let orderNumber = "";
  let customerId = "";
  let businessName = "";
  let customerPhone = "";
  let customerEmail = "";
  let versionNumber = 1;
  let revisionRecord: OrderQuotationRevisionRecord;

  if (isSupabaseConfigured()) {
    const sb = getSupabaseAdmin();
    const { data: orderRow, error: oErr } = await sb
      .from("orders")
      .select("id, order_number, customer_id, paid_paise, customers(business_name, phone, email)")
      .eq("id", input.orderId)
      .single();

    if (oErr || !orderRow) throw new Error("Order not found.");
    orderNumber = String(orderRow.order_number);
    customerId = String(orderRow.customer_id);
    const cust = orderRow.customers as {
      business_name?: string;
      phone?: string;
      email?: string;
    } | null;
    businessName = cust?.business_name ?? "Customer";
    customerPhone = cust?.phone ?? "";
    customerEmail = cust?.email ?? "";
    const paidPaise = Number(orderRow.paid_paise ?? 0);

    const nextPayStatus: PaymentStatus =
      grandTotalPaise === 0
        ? "Unpaid"
        : paidPaise >= grandTotalPaise
          ? "Paid"
          : paidPaise > 0
            ? "Partial"
            : "Unpaid";

    // Try real Migration 006 tables first
    const { data: prevRevs, error: revCheckErr } = await sb
      .from("order_quotation_revisions")
      .select("id, version_number")
      .eq("order_id", input.orderId)
      .order("version_number", { ascending: false });

    const useFallback = isMigration006MissingError(revCheckErr?.message);

    if (!useFallback) {
      const existingMax = Number(
        (prevRevs?.[0] as { version_number?: number } | undefined)?.version_number ?? 0,
      );
      versionNumber = existingMax + 1;

      if (existingMax > 0) {
        await sb
          .from("order_quotation_revisions")
          .update({ status: "Superseded" })
          .eq("order_id", input.orderId)
          .neq("status", "Superseded");
      }

      const revId = crypto.randomUUID();
      const { error: revInsErr } = await sb.from("order_quotation_revisions").insert({
        id: revId,
        order_id: input.orderId,
        version_number: versionNumber,
        status: "Sent",
        items_json: revisionItems,
        subtotal_paise: calc.subtotalPaise,
        packaging_paise: packagingPaise,
        other_charges_paise: otherChargesPaise,
        discount_paise: calc.discountPaise,
        tax_paise: calc.taxPaise,
        freight_paise: calc.freightPaise,
        total_paise: grandTotalPaise,
        payment_terms: input.paymentTerms.trim(),
        validity_date: input.validityDate || null,
        expected_delivery_date: input.expectedDeliveryDate || null,
        notes: input.notes.trim(),
        sent_by: actor.isOwnerKey ? null : actor.id,
        sent_by_name: actor.fullName || actor.email,
        created_at: now,
      });
      if (revInsErr) throw new Error(revInsErr.message);

      revisionRecord = {
        id: revId,
        orderId: input.orderId,
        versionNumber,
        status: "Sent",
        items: revisionItems,
        subtotalPaise: calc.subtotalPaise,
        packagingPaise,
        otherChargesPaise,
        discountPaise: calc.discountPaise,
        taxPaise: calc.taxPaise,
        freightPaise: calc.freightPaise,
        totalPaise: grandTotalPaise,
        paymentTerms: input.paymentTerms.trim(),
        validityDate: input.validityDate || null,
        expectedDeliveryDate: input.expectedDeliveryDate || null,
        notes: input.notes.trim(),
        sentByName: actor.fullName || actor.email,
        customerResponseNote: "",
        respondedAt: null,
        createdAt: now,
      };

      const orderUpdate: Record<string, unknown> = {
        subtotal_paise: combinedSubtotalPaise,
        discount_paise: calc.discountPaise,
        tax_paise: calc.taxPaise,
        freight_paise: calc.freightPaise,
        total_paise: grandTotalPaise,
        payment_status: nextPayStatus,
        pricing_confirmed: true,
        status: "Awaiting Customer Confirmation",
        customer_confirmed_at: null,
        current_quotation_version: versionNumber,
        approved_quotation_version: null,
        updated_at: now,
      };
      if (input.expectedDeliveryDate !== undefined) {
        orderUpdate["expected_delivery_date"] = input.expectedDeliveryDate || null;
      }
      if (input.notes.trim()) {
        orderUpdate["notes"] = input.notes.trim();
      }
      const { error: ordUpdErr } = await sb
        .from("orders")
        .update(orderUpdate)
        .eq("id", input.orderId);
      if (ordUpdErr) throw new Error(ordUpdErr.message);

      if (input.notes.trim()) {
        await sb.from("order_messages").insert({
          order_id: input.orderId,
          sender_role: "admin",
          sender_name: actor.fullName || "Prime Fresh Mill Desk",
          body: `[Quotation v${versionNumber}] ${input.notes.trim()}`,
          created_at: now,
        });
      }
    } else {
      // Migration 006 not executed on Supabase yet — persist cleanly in business_settings fallback
      const blob = await readSbWorkflowFallback();
      const existingRevs = (blob.revisions[input.orderId] ?? []) as OrderQuotationRevisionRecord[];
      const existingMax = existingRevs.reduce((m, r) => Math.max(m, r.versionNumber), 0);
      versionNumber = existingMax + 1;
      for (const r of existingRevs) {
        if (r.status !== "Superseded") r.status = "Superseded";
      }
      revisionRecord = {
        id: crypto.randomUUID(),
        orderId: input.orderId,
        versionNumber,
        status: "Sent",
        items: revisionItems,
        subtotalPaise: calc.subtotalPaise,
        packagingPaise,
        otherChargesPaise,
        discountPaise: calc.discountPaise,
        taxPaise: calc.taxPaise,
        freightPaise: calc.freightPaise,
        totalPaise: grandTotalPaise,
        paymentTerms: input.paymentTerms.trim(),
        validityDate: input.validityDate || null,
        expectedDeliveryDate: input.expectedDeliveryDate || null,
        notes: input.notes.trim(),
        sentByName: actor.fullName || actor.email,
        customerResponseNote: "",
        respondedAt: null,
        createdAt: now,
      };
      existingRevs.unshift(revisionRecord);
      blob.revisions[input.orderId] = existingRevs;
      blob.orderMeta[input.orderId] = {
        ...(blob.orderMeta[input.orderId] ?? {}),
        currentQuotationVersion: versionNumber,
        approvedQuotationVersion: null,
      };
      if (input.notes.trim()) {
        const msgs = (blob.messages[input.orderId] ?? []) as OrderMessageRecord[];
        msgs.push({
          id: crypto.randomUUID(),
          orderId: input.orderId,
          senderRole: "admin",
          senderName: actor.fullName || "Prime Fresh Mill Desk",
          body: `[Quotation v${versionNumber}] ${input.notes.trim()}`,
          createdAt: now,
        });
        blob.messages[input.orderId] = msgs;
      }
      await writeSbWorkflowFallback(blob);

      const orderUpdate: Record<string, unknown> = {
        subtotal_paise: combinedSubtotalPaise,
        discount_paise: calc.discountPaise,
        tax_paise: calc.taxPaise,
        freight_paise: calc.freightPaise,
        total_paise: grandTotalPaise,
        payment_status: nextPayStatus,
        pricing_confirmed: true,
        status: "Awaiting Customer Confirmation",
        customer_confirmed_at: null,
        updated_at: now,
      };
      if (input.expectedDeliveryDate !== undefined) {
        orderUpdate["expected_delivery_date"] = input.expectedDeliveryDate || null;
      }
      if (input.notes.trim()) {
        orderUpdate["notes"] = input.notes.trim();
      }
      const { error: ordUpdErr } = await sb
        .from("orders")
        .update(orderUpdate)
        .eq("id", input.orderId);
      if (ordUpdErr) throw new Error(ordUpdErr.message);
    }

    // Sync order_items to finalized quotation lines
    await sb.from("order_items").delete().eq("order_id", input.orderId);
    await sb.from("order_items").insert(
      revisionItems.map((line) => ({
        order_id: input.orderId,
        product_id: line.productId || null,
        product_name: line.productName,
        packaging: line.packaging,
        quantity: line.quantity,
        unit: line.unit,
        unit_price_paise: line.unitPricePaise,
        gst_rate_bps: line.gstRateBps,
        line_total_paise: line.lineTotalPaise,
      })),
    );

    await sb.from("audit_logs").insert({
      actor_id: actor.isOwnerKey ? null : actor.id,
      actor_email: actor.email,
      action: versionNumber === 1 ? "send_order_quotation" : "revise_order_quotation",
      entity_type: "order",
      entity_id: input.orderId,
      details_json: {
        orderNumber,
        versionNumber,
        totalPaise: grandTotalPaise,
      },
    });
  } else {
    revisionRecord = await withB2BDb(async (db) => {
      const orderRow = await db.get<{
        id: string;
        order_number: string;
        customer_id: string;
        paid_paise: number;
        current_quotation_version: number;
        business_name: string;
        phone: string;
        email: string;
      }>(
        `SELECT o.id, o.order_number, o.customer_id, o.paid_paise, o.current_quotation_version,
                c.business_name, c.phone, c.email
         FROM orders o JOIN customers c ON c.id = o.customer_id
         WHERE o.id = ?`,
        [input.orderId],
      );
      if (!orderRow) throw new Error("Order not found.");

      orderNumber = orderRow.order_number;
      customerId = orderRow.customer_id;
      businessName = orderRow.business_name;
      customerPhone = orderRow.phone;
      customerEmail = orderRow.email;

      const maxRow = await db.get<{ max_v: number | null }>(
        "SELECT MAX(version_number) AS max_v FROM order_quotation_revisions WHERE order_id = ?",
        [input.orderId],
      );
      const existingMax = Math.max(
        Number(orderRow.current_quotation_version ?? 0),
        Number(maxRow?.max_v ?? 0),
      );
      versionNumber = existingMax + 1;

      if (existingMax > 0) {
        await db.run(
          "UPDATE order_quotation_revisions SET status = 'Superseded' WHERE order_id = ? AND status != 'Superseded'",
          [input.orderId],
        );
      }

      const revId = crypto.randomUUID();
      await db.run(
        `INSERT INTO order_quotation_revisions (
          id, order_id, version_number, status, items_json,
          subtotal_paise, packaging_paise, other_charges_paise, discount_paise,
          tax_paise, freight_paise, total_paise, payment_terms, validity_date,
          expected_delivery_date, notes, sent_by, sent_by_name, created_at
        ) VALUES (?, ?, ?, 'Sent', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          revId,
          input.orderId,
          versionNumber,
          JSON.stringify(revisionItems),
          calc.subtotalPaise,
          packagingPaise,
          otherChargesPaise,
          calc.discountPaise,
          calc.taxPaise,
          calc.freightPaise,
          grandTotalPaise,
          input.paymentTerms.trim(),
          input.validityDate || null,
          input.expectedDeliveryDate || null,
          input.notes.trim(),
          actor.isOwnerKey ? null : actor.id,
          actor.fullName || actor.email,
          now,
        ],
      );

      const nextPayStatus: PaymentStatus =
        grandTotalPaise === 0
          ? "Unpaid"
          : orderRow.paid_paise >= grandTotalPaise
            ? "Paid"
            : orderRow.paid_paise > 0
              ? "Partial"
              : "Unpaid";

      await db.run(
        `UPDATE orders
         SET subtotal_paise = ?, discount_paise = ?, tax_paise = ?, freight_paise = ?, total_paise = ?,
             payment_status = ?, pricing_confirmed = 1, status = 'Awaiting Customer Confirmation',
             customer_confirmed_at = NULL, current_quotation_version = ?, approved_quotation_version = NULL,
             expected_delivery_date = COALESCE(?, expected_delivery_date),
             notes = CASE WHEN ? != '' THEN ? ELSE notes END,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = ?`,
        [
          combinedSubtotalPaise,
          calc.discountPaise,
          calc.taxPaise,
          calc.freightPaise,
          grandTotalPaise,
          nextPayStatus,
          versionNumber,
          input.expectedDeliveryDate ?? null,
          input.notes.trim(),
          input.notes.trim(),
          input.orderId,
        ],
      );

      await db.run("DELETE FROM order_items WHERE order_id = ?", [input.orderId]);
      for (const line of revisionItems) {
        await db.run(
          `INSERT INTO order_items (
            id, order_id, product_id, product_name, packaging, quantity, unit,
            unit_price_paise, gst_rate_bps, line_total_paise
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            crypto.randomUUID(),
            input.orderId,
            line.productId || null,
            line.productName,
            line.packaging,
            line.quantity,
            line.unit,
            line.unitPricePaise,
            line.gstRateBps,
            line.lineTotalPaise,
          ],
        );
      }

      if (input.notes.trim()) {
        await db.run(
          `INSERT INTO order_messages (id, order_id, sender_role, sender_name, body, created_at)
           VALUES (?, ?, 'admin', ?, ?, ?)`,
          [
            crypto.randomUUID(),
            input.orderId,
            actor.fullName || "Prime Fresh Mill Desk",
            `[Quotation v${versionNumber}] ${input.notes.trim()}`,
            now,
          ],
        );
      }

      await db.run(
        `INSERT INTO audit_logs (id, actor_id, actor_email, action, entity_type, entity_id, details_json)
         VALUES (?, ?, ?, ?, 'order', ?, ?)`,
        [
          crypto.randomUUID(),
          actor.isOwnerKey ? null : actor.id,
          actor.email,
          versionNumber === 1 ? "send_order_quotation" : "revise_order_quotation",
          input.orderId,
          JSON.stringify({ orderNumber, versionNumber, totalPaise: grandTotalPaise }),
        ],
      );

      return {
        id: revId,
        orderId: input.orderId,
        versionNumber,
        status: "Sent" as const,
        items: revisionItems,
        subtotalPaise: calc.subtotalPaise,
        packagingPaise,
        otherChargesPaise,
        discountPaise: calc.discountPaise,
        taxPaise: calc.taxPaise,
        freightPaise: calc.freightPaise,
        totalPaise: grandTotalPaise,
        paymentTerms: input.paymentTerms.trim(),
        validityDate: input.validityDate || null,
        expectedDeliveryDate: input.expectedDeliveryDate || null,
        notes: input.notes.trim(),
        sentByName: actor.fullName || actor.email,
        customerResponseNote: "",
        respondedAt: null,
        createdAt: now,
      };
    });
  }

  const eventType: CustomerNotificationEvent =
    versionNumber === 1 ? "quotation_sent" : "quotation_revised";
  const notifications = await dispatchCustomerLifecycleNotification({
    orderId: input.orderId,
    customerId,
    orderNumber,
    businessName,
    phone: customerPhone,
    email: customerEmail,
    eventType,
    versionNumber,
    totalPaise: grandTotalPaise,
    note: input.notes.trim(),
  });

  return {
    revision: revisionRecord,
    orderStatus: "Awaiting Customer Confirmation" as OrderStatus,
    notifications,
  };
}

// ============================================================================
// CUSTOMER OR OTP-VERIFIED GUEST: RESPOND TO LATEST QUOTATION VERSION
// ============================================================================

export type QuotationResponderActor =
  | { type: "customer"; customerId: string; displayName: string }
  | {
      type: "guest";
      phoneNormalized: string;
      emailNormalized?: string | undefined;
      displayName?: string;
    };

export async function respondToOrderQuotation(
  input: RespondOrderQuotationInput,
  actor: QuotationResponderActor,
) {
  const now = new Date().toISOString();
  const note = input.note.trim();

  if (input.decision === "request_changes" && note.length < 3) {
    throw new Error("Please describe the changes you are requesting.");
  }

  let orderNumber = "";
  let customerId = "";
  let businessName = "";
  let customerPhone = "";
  let customerEmail = "";
  let totalPaise = 0;
  let nextOrderStatus: OrderStatus = "Confirmed";
  let nextRevStatus: QuotationRevisionStatus = "Accepted";

  if (input.decision === "accept") {
    nextOrderStatus = "Confirmed";
    nextRevStatus = "Accepted";
  } else if (input.decision === "request_changes") {
    nextOrderStatus = "Under Review";
    nextRevStatus = "Changes Requested";
  } else {
    nextOrderStatus = "Cancelled";
    nextRevStatus = "Rejected";
  }

  if (isSupabaseConfigured()) {
    const sb = getSupabaseAdmin();
    const { data: orderRow, error: oErr } = await sb
      .from("orders")
      .select("*, customers(id, business_name, contact_person, phone, email)")
      .eq("id", input.orderId)
      .maybeSingle();

    if (oErr || !orderRow) throw new Error("Order not found.");
    const cust = orderRow.customers as {
      id?: string;
      business_name?: string;
      contact_person?: string;
      phone?: string;
      email?: string;
    } | null;

    if (actor.type === "customer") {
      if (String(orderRow.customer_id) !== actor.customerId) {
        throw new Error("Order not found.");
      }
    } else {
      if (!matchesGuestIdentity(cust?.phone, cust?.email, actor)) {
        throw new Error("Order not found.");
      }
    }

    if (orderRow.status !== "Awaiting Customer Confirmation") {
      throw new Error(
        `This order is currently "${orderRow.status}" and is not awaiting quotation approval.`,
      );
    }

    orderNumber = String(orderRow.order_number);
    customerId = String(orderRow.customer_id);
    businessName = cust?.business_name ?? "Customer";
    customerPhone = cust?.phone ?? "";
    customerEmail = cust?.email ?? "";
    totalPaise = Number(orderRow.total_paise ?? 0);
    const senderName =
      actor.type === "customer"
        ? actor.displayName
        : actor.displayName || cust?.contact_person || businessName;

    const { data: revs, error: revErr } = await sb
      .from("order_quotation_revisions")
      .select("id, version_number, status")
      .eq("order_id", input.orderId)
      .order("version_number", { ascending: false });

    const useFallback = isMigration006MissingError(revErr?.message);

    if (!useFallback) {
      const latestRev = (revs ?? [])[0] as
        { id: string; version_number: number; status: string } | undefined;
      const latestVersion = Number(
        latestRev?.version_number ?? orderRow.current_quotation_version ?? 0,
      );
      if (latestVersion === 0) {
        throw new Error("No quotation has been sent for this order yet.");
      }
      if (input.versionNumber !== latestVersion) {
        throw new Error(
          `Quotation v${input.versionNumber} is outdated. Please review and respond to the latest quotation (v${latestVersion}).`,
        );
      }

      if (latestRev) {
        await sb
          .from("order_quotation_revisions")
          .update({
            status: nextRevStatus,
            customer_response_note: note,
            responded_at: now,
          })
          .eq("id", latestRev.id);
      }

      await sb
        .from("orders")
        .update({
          status: nextOrderStatus,
          customer_confirmed_at: input.decision === "accept" ? now : null,
          approved_quotation_version: input.decision === "accept" ? latestVersion : null,
          updated_at: now,
        })
        .eq("id", input.orderId);

      const messagePrefix =
        input.decision === "accept"
          ? `Accepted Quotation v${latestVersion}`
          : input.decision === "request_changes"
            ? `Requested changes on Quotation v${latestVersion}`
            : `Rejected Quotation v${latestVersion}`;

      await sb.from("order_messages").insert({
        order_id: input.orderId,
        sender_role: "customer",
        sender_name: senderName,
        body: note ? `${messagePrefix}: ${note}` : messagePrefix,
        created_at: now,
      });
    } else {
      const blob = await readSbWorkflowFallback();
      const existingRevs = (
        (blob.revisions[input.orderId] ?? []) as OrderQuotationRevisionRecord[]
      ).sort((a, b) => b.versionNumber - a.versionNumber);
      const latestRev = existingRevs[0];
      const latestVersion = latestRev?.versionNumber ?? 0;
      if (latestVersion === 0) {
        throw new Error("No quotation has been sent for this order yet.");
      }
      if (input.versionNumber !== latestVersion) {
        throw new Error(
          `Quotation v${input.versionNumber} is outdated. Please review and respond to the latest quotation (v${latestVersion}).`,
        );
      }
      latestRev!.status = nextRevStatus;
      latestRev!.customerResponseNote = note;
      latestRev!.respondedAt = now;
      blob.revisions[input.orderId] = existingRevs;
      blob.orderMeta[input.orderId] = {
        ...(blob.orderMeta[input.orderId] ?? {}),
        currentQuotationVersion: latestVersion,
        approvedQuotationVersion: input.decision === "accept" ? latestVersion : null,
      };
      const messagePrefix =
        input.decision === "accept"
          ? `Accepted Quotation v${latestVersion}`
          : input.decision === "request_changes"
            ? `Requested changes on Quotation v${latestVersion}`
            : `Rejected Quotation v${latestVersion}`;
      const msgs = (blob.messages[input.orderId] ?? []) as OrderMessageRecord[];
      msgs.push({
        id: crypto.randomUUID(),
        orderId: input.orderId,
        senderRole: "customer",
        senderName,
        body: note ? `${messagePrefix}: ${note}` : messagePrefix,
        createdAt: now,
      });
      blob.messages[input.orderId] = msgs;
      await writeSbWorkflowFallback(blob);

      await sb
        .from("orders")
        .update({
          status: nextOrderStatus,
          customer_confirmed_at: input.decision === "accept" ? now : null,
          updated_at: now,
        })
        .eq("id", input.orderId);
    }

    await sb.from("notifications").insert({
      title:
        input.decision === "accept"
          ? `Quotation v${input.versionNumber} Accepted — ${orderNumber} (${businessName})`
          : input.decision === "request_changes"
            ? `Changes Requested on v${input.versionNumber} — ${orderNumber} (${businessName})`
            : `Order Rejected on v${input.versionNumber} — ${orderNumber} (${businessName})`,
      body: note || `Customer chose: ${nextRevStatus}`,
      kind: input.decision === "accept" ? "order_confirmed" : "order_request",
      entity_type: "order",
      entity_id: input.orderId,
    });
  } else {
    await withB2BDb(async (db) => {
      const orderRow = await db.get<{
        id: string;
        order_number: string;
        customer_id: string;
        status: OrderStatus;
        total_paise: number;
        current_quotation_version: number;
        business_name: string;
        contact_person: string;
        phone: string;
        email: string;
      }>(
        `SELECT o.id, o.order_number, o.customer_id, o.status, o.total_paise, o.current_quotation_version,
                c.business_name, c.contact_person, c.phone, c.email
         FROM orders o JOIN customers c ON c.id = o.customer_id
         WHERE o.id = ?`,
        [input.orderId],
      );
      if (!orderRow) throw new Error("Order not found.");

      if (actor.type === "customer") {
        if (orderRow.customer_id !== actor.customerId) throw new Error("Order not found.");
      } else {
        if (!matchesGuestIdentity(orderRow.phone, orderRow.email, actor)) {
          throw new Error("Order not found.");
        }
      }

      if (orderRow.status !== "Awaiting Customer Confirmation") {
        throw new Error(
          `This order is currently "${orderRow.status}" and is not awaiting quotation approval.`,
        );
      }

      const latestRev = await db.get<{ id: string; version_number: number }>(
        "SELECT id, version_number FROM order_quotation_revisions WHERE order_id = ? ORDER BY version_number DESC LIMIT 1",
        [input.orderId],
      );
      const latestVersion = Number(
        latestRev?.version_number ?? orderRow.current_quotation_version ?? 0,
      );
      if (latestVersion === 0) {
        throw new Error("No quotation has been sent for this order yet.");
      }
      if (input.versionNumber !== latestVersion) {
        throw new Error(
          `Quotation v${input.versionNumber} is outdated. Please review and respond to the latest quotation (v${latestVersion}).`,
        );
      }

      orderNumber = orderRow.order_number;
      customerId = orderRow.customer_id;
      businessName = orderRow.business_name;
      customerPhone = orderRow.phone;
      customerEmail = orderRow.email;
      totalPaise = orderRow.total_paise;
      const senderName =
        actor.type === "customer"
          ? actor.displayName
          : actor.displayName || orderRow.contact_person || businessName;

      if (latestRev) {
        await db.run(
          "UPDATE order_quotation_revisions SET status = ?, customer_response_note = ?, responded_at = ? WHERE id = ?",
          [nextRevStatus, note, now, latestRev.id],
        );
      }

      await db.run(
        `UPDATE orders
         SET status = ?,
             customer_confirmed_at = ?,
             approved_quotation_version = ?,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = ?`,
        [
          nextOrderStatus,
          input.decision === "accept" ? now : null,
          input.decision === "accept" ? latestVersion : null,
          input.orderId,
        ],
      );

      const messagePrefix =
        input.decision === "accept"
          ? `Accepted Quotation v${latestVersion}`
          : input.decision === "request_changes"
            ? `Requested changes on Quotation v${latestVersion}`
            : `Rejected Quotation v${latestVersion}`;

      await db.run(
        `INSERT INTO order_messages (id, order_id, sender_role, sender_name, body, created_at)
         VALUES (?, ?, 'customer', ?, ?, ?)`,
        [
          crypto.randomUUID(),
          input.orderId,
          senderName,
          note ? `${messagePrefix}: ${note}` : messagePrefix,
          now,
        ],
      );

      await db.run(
        `INSERT INTO notifications (id, title, body, kind, entity_type, entity_id)
         VALUES (?, ?, ?, ?, 'order', ?)`,
        [
          crypto.randomUUID(),
          input.decision === "accept"
            ? `Quotation v${latestVersion} Accepted — ${orderNumber}`
            : input.decision === "request_changes"
              ? `Changes Requested on v${latestVersion} — ${orderNumber}`
              : `Order Rejected on v${latestVersion} — ${orderNumber}`,
          note || nextRevStatus,
          input.decision === "accept" ? "order_confirmed" : "order_request",
          input.orderId,
        ],
      );
    });
  }

  // Trigger honest multi-channel notifications
  if (input.decision === "accept") {
    await dispatchCustomerLifecycleNotification({
      orderId: input.orderId,
      customerId,
      orderNumber,
      businessName,
      phone: customerPhone,
      email: customerEmail,
      eventType: "quotation_accepted",
      versionNumber: input.versionNumber,
      totalPaise,
    });
    await dispatchCustomerLifecycleNotification({
      orderId: input.orderId,
      customerId,
      orderNumber,
      businessName,
      phone: customerPhone,
      email: customerEmail,
      eventType: "order_confirmed",
      versionNumber: input.versionNumber,
      totalPaise,
    });
  } else if (input.decision === "request_changes") {
    await dispatchCustomerLifecycleNotification({
      orderId: input.orderId,
      customerId,
      orderNumber,
      businessName,
      phone: customerPhone,
      email: customerEmail,
      eventType: "changes_requested",
      versionNumber: input.versionNumber,
      note,
    });
  } else if (input.decision === "reject") {
    await dispatchCustomerLifecycleNotification({
      orderId: input.orderId,
      customerId,
      orderNumber,
      businessName,
      phone: customerPhone,
      email: customerEmail,
      eventType: "quotation_rejected",
      versionNumber: input.versionNumber,
      note: note || "Cancelled as per buyer rejection of quotation.",
    });
  }

  return {
    orderId: input.orderId,
    orderNumber,
    versionNumber: input.versionNumber,
    status: nextOrderStatus,
    revisionStatus: nextRevStatus,
    respondedAt: now,
  };
}

// ============================================================================
// ADMIN <-> CUSTOMER ORDER MESSAGING
// ============================================================================

export async function addOrderMessage(params: {
  orderId: string;
  body: string;
  actor:
    | { type: "admin"; staff: StaffPrincipal }
    | { type: "customer"; customerId: string; displayName: string }
    | {
        type: "guest";
        phoneNormalized: string;
        emailNormalized?: string | undefined;
        displayName?: string;
      };
}): Promise<OrderMessageRecord> {
  const text = params.body.trim();
  if (!text) throw new Error("Enter a message.");
  const now = new Date().toISOString();

  if (isSupabaseConfigured()) {
    const sb = getSupabaseAdmin();
    const { data: orderRow } = await sb
      .from("orders")
      .select("id, customer_id, customers(business_name, contact_person, phone, email)")
      .eq("id", params.orderId)
      .maybeSingle();
    if (!orderRow) throw new Error("Order not found.");

    const cust = orderRow.customers as {
      business_name?: string;
      contact_person?: string;
      phone?: string;
      email?: string;
    } | null;

    if (
      params.actor.type === "customer" &&
      String(orderRow.customer_id) !== params.actor.customerId
    ) {
      throw new Error("Order not found.");
    }
    if (
      params.actor.type === "guest" &&
      !matchesGuestIdentity(cust?.phone, cust?.email, params.actor)
    ) {
      throw new Error("Order not found.");
    }

    const senderRole: "admin" | "customer" = params.actor.type === "admin" ? "admin" : "customer";
    const senderName =
      params.actor.type === "admin"
        ? params.actor.staff.fullName || params.actor.staff.email
        : params.actor.type === "customer"
          ? params.actor.displayName
          : params.actor.displayName || cust?.contact_person || cust?.business_name || "Customer";

    const id = crypto.randomUUID();
    const { error } = await sb.from("order_messages").insert({
      id,
      order_id: params.orderId,
      sender_role: senderRole,
      sender_name: senderName,
      body: text,
      created_at: now,
    });
    if (error) {
      if (isMigration006MissingError(error.message)) {
        const blob = await readSbWorkflowFallback();
        const msgs = (blob.messages[params.orderId] ?? []) as OrderMessageRecord[];
        const rec: OrderMessageRecord = {
          id,
          orderId: params.orderId,
          senderRole,
          senderName,
          body: text,
          createdAt: now,
        };
        msgs.push(rec);
        blob.messages[params.orderId] = msgs;
        await writeSbWorkflowFallback(blob);
        return rec;
      }
      throw new Error(error.message);
    }

    return { id, orderId: params.orderId, senderRole, senderName, body: text, createdAt: now };
  }

  return withB2BDb(async (db) => {
    const orderRow = await db.get<{
      id: string;
      customer_id: string;
      business_name: string;
      contact_person: string;
      phone: string;
      email: string;
    }>(
      `SELECT o.id, o.customer_id, c.business_name, c.contact_person, c.phone, c.email
       FROM orders o JOIN customers c ON c.id = o.customer_id
       WHERE o.id = ?`,
      [params.orderId],
    );
    if (!orderRow) throw new Error("Order not found.");

    if (params.actor.type === "customer" && orderRow.customer_id !== params.actor.customerId) {
      throw new Error("Order not found.");
    }
    if (
      params.actor.type === "guest" &&
      !matchesGuestIdentity(orderRow.phone, orderRow.email, params.actor)
    ) {
      throw new Error("Order not found.");
    }

    const senderRole: "admin" | "customer" = params.actor.type === "admin" ? "admin" : "customer";
    const senderName =
      params.actor.type === "admin"
        ? params.actor.staff.fullName || params.actor.staff.email
        : params.actor.type === "customer"
          ? params.actor.displayName
          : params.actor.displayName || orderRow.contact_person || orderRow.business_name;

    const id = crypto.randomUUID();
    await db.run(
      `INSERT INTO order_messages (id, order_id, sender_role, sender_name, body, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [id, params.orderId, senderRole, senderName, text, now],
    );
    return { id, orderId: params.orderId, senderRole, senderName, body: text, createdAt: now };
  });
}

// ============================================================================
// STATUS & EVENT LIFECYCLE NOTIFICATIONS (ALL CUSTOMER EMAIL UPDATES)
// ============================================================================

export async function notifyOrderEvent(
  orderId: string,
  eventType: CustomerNotificationEvent,
  options?: { totalPaise?: number | undefined; note?: string | undefined },
): Promise<void> {
  try {
    if (isSupabaseConfigured()) {
      const sb = getSupabaseAdmin();
      const { data: row } = await sb
        .from("orders")
        .select(
          "id, order_number, customer_id, total_paise, customers(business_name, phone, email)",
        )
        .eq("id", orderId)
        .maybeSingle();
      if (!row) return;
      const cust = row.customers as {
        business_name?: string;
        phone?: string;
        email?: string;
      } | null;
      await dispatchCustomerLifecycleNotification({
        orderId,
        customerId: String(row.customer_id),
        orderNumber: String(row.order_number),
        businessName: cust?.business_name ?? "Customer",
        phone: cust?.phone ?? "",
        email: cust?.email ?? "",
        eventType,
        totalPaise: options?.totalPaise ?? Number(row.total_paise ?? 0),
        note: options?.note,
      });
      return;
    }

    const row = await withB2BDb((db) =>
      db.get<{
        id: string;
        order_number: string;
        customer_id: string;
        total_paise: number;
        business_name: string;
        phone: string;
        email: string;
      }>(
        `SELECT o.id, o.order_number, o.customer_id, o.total_paise,
                c.business_name, c.phone, c.email
         FROM orders o JOIN customers c ON c.id = o.customer_id
         WHERE o.id = ?`,
        [orderId],
      ),
    );
    if (!row) return;
    await dispatchCustomerLifecycleNotification({
      orderId,
      customerId: row.customer_id,
      orderNumber: row.order_number,
      businessName: row.business_name,
      phone: row.phone,
      email: row.email,
      eventType,
      totalPaise: options?.totalPaise ?? row.total_paise,
      note: options?.note,
    });
  } catch {
    // Non-blocking notification failure must never break order status saving
  }
}

export async function notifyOrderStatusTransition(
  orderId: string,
  nextStatus: OrderStatus,
  note?: string,
): Promise<void> {
  const statusMap: Record<
    OrderStatus,
    { eventType: CustomerNotificationEvent; defaultNote?: string }
  > = {
    "Request Received": { eventType: "order_received" },
    "Under Review": {
      eventType: "status_updated",
      defaultNote: "Your order is now Under Review by our mill desk.",
    },
    "Price Confirmation Pending": {
      eventType: "status_updated",
      defaultNote: "Our mill desk is finalising bulk pricing, packaging, and transport rates.",
    },
    "Awaiting Customer Confirmation": {
      eventType: "status_updated",
      defaultNote: "Your quotation is ready and awaiting your confirmation.",
    },
    Pending: {
      eventType: "status_updated",
      defaultNote: "Your order status is currently Pending.",
    },
    Confirmed: { eventType: "order_confirmed" },
    Processing: { eventType: "processing_started" },
    "Ready for Dispatch": { eventType: "ready_for_dispatch" },
    Dispatched: { eventType: "order_dispatched" },
    Delivered: { eventType: "order_delivered" },
    Cancelled: { eventType: "order_cancelled" },
  };
  const mapped = statusMap[nextStatus];
  if (!mapped) return;
  await notifyOrderEvent(orderId, mapped.eventType, {
    note: note?.trim() || mapped.defaultNote,
  });
}

// ============================================================================
// UNIFIED EMAIL & GUEST OTP CHALLENGE STORAGE (SQLITE + SUPABASE WITH FALLBACK)
// ============================================================================

type OtpChallengeRow = {
  id: string;
  purpose: OtpPurpose;
  order_number: string;
  phone_normalized: string;
  email_normalized?: string | undefined;
  otp_hash: string;
  attempts: number;
  max_attempts: number;
  expires_at: string;
  verified_at: string | null;
  created_at: string;
};

async function readSbOtpFallback(): Promise<OtpChallengeRow[]> {
  const sb = getSupabaseAdmin();
  const { data } = await sb
    .from("business_settings")
    .select("value_json")
    .eq("setting_key", GUEST_OTP_FALLBACK_KEY)
    .maybeSingle();
  return Array.isArray(data?.value_json) ? (data.value_json as OtpChallengeRow[]) : [];
}

async function writeSbOtpFallback(rows: OtpChallengeRow[]): Promise<void> {
  const sb = getSupabaseAdmin();
  // Prune records older than 24h to keep fallback setting lean
  const cutoff = Date.now() - 24 * 60 * 60 * 1000;
  const recent = rows.filter((r) => Date.parse(r.created_at) > cutoff).slice(-250);
  await sb.from("business_settings").upsert(
    {
      setting_key: GUEST_OTP_FALLBACK_KEY,
      value_json: recent,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "setting_key" },
  );
}

function isMigration009OtpMissingError(msg: string | undefined | null): boolean {
  if (!msg) return false;
  return (
    isMigration006MissingError(msg) ||
    msg.includes("email_normalized") ||
    msg.includes("guest_otp_challenges_purpose_check") ||
    msg.includes("23514")
  );
}

export async function createOtpChallenge(params: {
  purpose: OtpPurpose;
  orderNumber: string;
  phoneNormalized?: string | undefined;
  emailNormalized?: string | undefined;
  otp: string;
}): Promise<void> {
  const now = new Date();
  const expiresAt = new Date(now.getTime() + OTP_TTL_MS).toISOString();
  const windowCutoff = new Date(now.getTime() - OTP_RATE_LIMIT_WINDOW_MS).toISOString();
  const emailNormalized = normalizeNotificationEmail(params.emailNormalized);
  const phoneNormalized = normalizePhoneDigits(params.phoneNormalized ?? "");
  const identifier = buildOtpIdentifier({ emailNormalized, phoneNormalized });
  if (!identifier) {
    throw new Error("A valid email address or mobile number is required to generate an OTP.");
  }
  const otpHash = hashOtp(params.otp, identifier, params.purpose);
  const id = crypto.randomUUID();

  if (isSupabaseConfigured()) {
    const sb = getSupabaseAdmin();
    const rateQuery = sb
      .from("guest_otp_challenges")
      .select("id", { count: "exact", head: true })
      .gte("created_at", windowCutoff);
    const { count, error: countErr } = emailNormalized
      ? await rateQuery.eq("email_normalized", emailNormalized)
      : await rateQuery.eq("phone_normalized", phoneNormalized);

    if (!countErr) {
      if ((count ?? 0) >= OTP_RATE_LIMIT_MAX) {
        throw new Error(
          "Too many verification codes requested. Please wait 15 minutes and try again.",
        );
      }
      const { error: insErr } = await sb.from("guest_otp_challenges").insert({
        id,
        purpose: params.purpose,
        order_number: params.orderNumber,
        phone_normalized: phoneNormalized,
        email_normalized: emailNormalized,
        otp_hash: otpHash,
        attempts: 0,
        max_attempts: OTP_MAX_ATTEMPTS,
        expires_at: expiresAt,
        created_at: now.toISOString(),
      });
      if (!insErr) return;
      if (!isMigration009OtpMissingError(insErr.message)) {
        throw new Error(insErr.message);
      }
    } else if (!isMigration009OtpMissingError(countErr.message)) {
      throw new Error(countErr.message);
    }

    // Graceful fallback when Migration 006/009 has not yet been applied in Supabase
    const rows = await readSbOtpFallback();
    const recentCount = rows.filter((r) => {
      const sameTarget = emailNormalized
        ? normalizeNotificationEmail(r.email_normalized) === emailNormalized
        : r.phone_normalized === phoneNormalized;
      return sameTarget && Date.parse(r.created_at) >= Date.parse(windowCutoff);
    }).length;
    if (recentCount >= OTP_RATE_LIMIT_MAX) {
      throw new Error(
        "Too many verification codes requested. Please wait 15 minutes and try again.",
      );
    }
    rows.push({
      id,
      purpose: params.purpose,
      order_number: params.orderNumber,
      phone_normalized: phoneNormalized,
      email_normalized: emailNormalized,
      otp_hash: otpHash,
      attempts: 0,
      max_attempts: OTP_MAX_ATTEMPTS,
      expires_at: expiresAt,
      verified_at: null,
      created_at: now.toISOString(),
    });
    await writeSbOtpFallback(rows);
    return;
  }

  await withB2BDb(async (db) => {
    const countRow = emailNormalized
      ? await db.get<{ n: number }>(
          "SELECT COUNT(*) AS n FROM guest_otp_challenges WHERE email_normalized = ? AND created_at >= ?",
          [emailNormalized, windowCutoff],
        )
      : await db.get<{ n: number }>(
          "SELECT COUNT(*) AS n FROM guest_otp_challenges WHERE phone_normalized = ? AND created_at >= ?",
          [phoneNormalized, windowCutoff],
        );
    if (Number(countRow?.n ?? 0) >= OTP_RATE_LIMIT_MAX) {
      throw new Error(
        "Too many verification codes requested. Please wait 15 minutes and try again.",
      );
    }
    await db.run(
      `INSERT INTO guest_otp_challenges (
        id, purpose, order_number, phone_normalized, email_normalized, otp_hash, attempts, max_attempts, expires_at, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, ?)`,
      [
        id,
        params.purpose,
        params.orderNumber,
        phoneNormalized,
        emailNormalized,
        otpHash,
        OTP_MAX_ATTEMPTS,
        expiresAt,
        now.toISOString(),
      ],
    );
  });
}

export async function consumeOtpChallenge(params: {
  purpose: OtpPurpose;
  phoneNormalized?: string | undefined;
  emailNormalized?: string | undefined;
  otp: string;
}): Promise<string> {
  const emailNormalized = normalizeNotificationEmail(params.emailNormalized);
  const phoneNormalized = normalizePhoneDigits(params.phoneNormalized ?? "");
  const identifier = buildOtpIdentifier({ emailNormalized, phoneNormalized });
  if (!identifier) {
    throw new Error("No active verification code found. Please request a new OTP.");
  }
  const expectedHash = hashOtp(params.otp.trim(), identifier, params.purpose);
  const nowIso = new Date().toISOString();

  if (isSupabaseConfigured()) {
    const sb = getSupabaseAdmin();
    const baseQuery = sb
      .from("guest_otp_challenges")
      .select("*")
      .eq("purpose", params.purpose)
      .order("created_at", { ascending: false })
      .limit(1);

    const { data, error } = emailNormalized
      ? await baseQuery.eq("email_normalized", emailNormalized).maybeSingle()
      : await baseQuery.eq("phone_normalized", phoneNormalized).maybeSingle();

    if (!error && data) {
      const row = data as OtpChallengeRow;
      if (row.verified_at) {
        throw new Error("This verification code has already been used. Please request a new OTP.");
      }
      if (Date.parse(row.expires_at) <= Date.now()) {
        throw new Error("Verification code has expired. Please request a new OTP.");
      }
      if (row.attempts >= row.max_attempts) {
        throw new Error("Maximum verification attempts reached. Please request a new OTP.");
      }
      const { data: claimed, error: claimErr } = await sb
        .from("guest_otp_challenges")
        .update({ attempts: row.attempts + 1 })
        .eq("id", row.id)
        .eq("attempts", row.attempts)
        .select("id")
        .maybeSingle();
      if (claimErr || !claimed) {
        throw new Error("Could not verify the code. Please try again.");
      }
      if (!safeEqualHex(row.otp_hash, expectedHash)) {
        throw new Error("Incorrect OTP. Please try again or resend OTP.");
      }
      const { data: updatedRow, error: updErr } = await sb
        .from("guest_otp_challenges")
        .update({ verified_at: nowIso })
        .eq("id", row.id)
        .is("verified_at", null)
        .select("id")
        .maybeSingle();
      if (updErr || !updatedRow) {
        throw new Error("This verification code has already been used. Please request a new OTP.");
      }
      return row.id;
    }

    if (!error || isMigration009OtpMissingError(error.message)) {
      const rows = await readSbOtpFallback();
      const candidates = rows
        .filter((r) => {
          if (r.purpose !== params.purpose) return false;
          return emailNormalized
            ? normalizeNotificationEmail(r.email_normalized) === emailNormalized
            : r.phone_normalized === phoneNormalized;
        })
        .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
      const row = candidates[0];
      if (!row) throw new Error("No active verification code found. Please request a new OTP.");
      if (row.verified_at) {
        throw new Error("This verification code has already been used. Please request a new OTP.");
      }
      if (Date.parse(row.expires_at) <= Date.now()) {
        throw new Error("Verification code has expired. Please request a new OTP.");
      }
      if (row.attempts >= row.max_attempts) {
        throw new Error("Maximum verification attempts reached. Please request a new OTP.");
      }
      if (!safeEqualHex(row.otp_hash, expectedHash)) {
        row.attempts += 1;
        await writeSbOtpFallback(rows);
        throw new Error("Incorrect OTP. Please try again or resend OTP.");
      }
      row.verified_at = nowIso;
      await writeSbOtpFallback(rows);
      return row.id;
    }

    throw new Error(error.message);
  }

  return withB2BDb(async (db) => {
    const row = emailNormalized
      ? await db.get<OtpChallengeRow>(
          `SELECT * FROM guest_otp_challenges
           WHERE purpose = ? AND email_normalized = ?
           ORDER BY created_at DESC LIMIT 1`,
          [params.purpose, emailNormalized],
        )
      : await db.get<OtpChallengeRow>(
          `SELECT * FROM guest_otp_challenges
           WHERE purpose = ? AND phone_normalized = ?
           ORDER BY created_at DESC LIMIT 1`,
          [params.purpose, phoneNormalized],
        );
    if (!row) throw new Error("No active verification code found. Please request a new OTP.");
    if (row.verified_at) {
      throw new Error("This verification code has already been used. Please request a new OTP.");
    }
    if (Date.parse(row.expires_at) <= Date.now()) {
      throw new Error("Verification code has expired. Please request a new OTP.");
    }
    if (row.attempts >= row.max_attempts) {
      throw new Error("Maximum verification attempts reached. Please request a new OTP.");
    }
    if (!safeEqualHex(row.otp_hash, expectedHash)) {
      await db.run("UPDATE guest_otp_challenges SET attempts = attempts + 1 WHERE id = ?", [
        row.id,
      ]);
      throw new Error("Incorrect OTP. Please try again or resend OTP.");
    }
    const upd = await db.run(
      "UPDATE guest_otp_challenges SET verified_at = ? WHERE id = ? AND verified_at IS NULL",
      [nowIso, row.id],
    );
    if (!upd.changes) {
      throw new Error("This verification code has already been used. Please request a new OTP.");
    }
    return row.id;
  });
}

/**
 * Releases a previously consumed OTP challenge if a downstream account/session step fails,
 * preventing a valid code from being permanently burned by a transient server error.
 * Strictly scoped to the exact challenge ID, purpose, and normalized email, and only
 * releases unexpired challenges.
 */
export async function releaseOtpChallenge(params: {
  challengeId: string | null | undefined;
  purpose: OtpPurpose;
  emailNormalized: string;
}): Promise<void> {
  const { challengeId, purpose } = params;
  const emailNormalized = normalizeNotificationEmail(params.emailNormalized);
  if (!challengeId || !emailNormalized) return;
  const nowIso = new Date().toISOString();
  try {
    if (isSupabaseConfigured()) {
      const sb = getSupabaseAdmin();
      const { error } = await sb
        .from("guest_otp_challenges")
        .update({ verified_at: null })
        .eq("id", challengeId)
        .eq("purpose", purpose)
        .eq("email_normalized", emailNormalized)
        .gt("expires_at", nowIso);
      if (error) {
        const rows = await readSbOtpFallback();
        const row = rows.find(
          (r) =>
            r.id === challengeId &&
            r.purpose === purpose &&
            normalizeNotificationEmail(r.email_normalized) === emailNormalized &&
            Date.parse(r.expires_at) > Date.now(),
        );
        if (row) {
          row.verified_at = null;
          await writeSbOtpFallback(rows);
        }
      }
      return;
    }
    await withB2BDb(async (db) => {
      await db.run(
        `UPDATE guest_otp_challenges
         SET verified_at = NULL
         WHERE id = ? AND purpose = ? AND email_normalized = ? AND expires_at > ?`,
        [challengeId, purpose, emailNormalized, nowIso],
      );
    });
  } catch {
    // Best-effort rollback
  }
}

// ============================================================================
// GUEST ORDER TRACKING (OTP-VERIFIED, STRICT PHONE OWNERSHIP)
// ============================================================================

export type TrackedOrderRecord = {
  id: string;
  orderNumber: string;
  businessName: string;
  contactPerson: string;
  phoneMasked: string;
  email: string;
  gstin: string;
  isGuestOrder: boolean;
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

async function findOrderMatchingRefAndContact(params: {
  orderNumber: string;
  emailNormalized?: string | undefined;
  phoneNormalized?: string | undefined;
}): Promise<{ id: string; orderNumber: string; rawPhone: string; rawEmail: string } | null> {
  const ref = params.orderNumber.trim();
  const emailNormalized = normalizeNotificationEmail(params.emailNormalized);
  const phoneNormalized = normalizePhoneDigits(params.phoneNormalized ?? "");
  if (!ref || (!emailNormalized && !phoneNormalized)) return null;

  if (isSupabaseConfigured()) {
    const sb = getSupabaseAdmin();
    const { data } = await sb
      .from("orders")
      .select("id, order_number, customers(phone, email)")
      .ilike("order_number", escapeLikePattern(ref))
      .limit(1)
      .maybeSingle();
    if (!data) return null;
    const cust = data.customers as { phone?: string; email?: string } | null;
    const matched = emailNormalized
      ? normalizeNotificationEmail(cust?.email) === emailNormalized
      : normalizePhoneDigits(cust?.phone ?? "") === phoneNormalized;
    if (!matched) return null;
    return {
      id: String(data.id),
      orderNumber: String(data.order_number),
      rawPhone: cust?.phone ?? "",
      rawEmail: cust?.email ?? "",
    };
  }

  return withB2BDb(async (db) => {
    const row = await db.get<{ id: string; order_number: string; phone: string; email: string }>(
      `SELECT o.id, o.order_number, c.phone, c.email
       FROM orders o JOIN customers c ON c.id = o.customer_id
       WHERE LOWER(o.order_number) = LOWER(?)
       LIMIT 1`,
      [ref],
    );
    if (!row) return null;
    const matched = emailNormalized
      ? normalizeNotificationEmail(row.email) === emailNormalized
      : normalizePhoneDigits(row.phone) === phoneNormalized;
    if (!matched) return null;
    return {
      id: row.id,
      orderNumber: row.order_number,
      rawPhone: row.phone,
      rawEmail: row.email ?? "",
    };
  });
}

async function loadOrdersForVerifiedGuest(identity: {
  phoneNormalized?: string | undefined;
  emailNormalized?: string | undefined;
}): Promise<TrackedOrderRecord[]> {
  const phoneNormalized = normalizePhoneDigits(identity.phoneNormalized ?? "");
  const emailNormalized = normalizeNotificationEmail(identity.emailNormalized);
  if (!phoneNormalized && !emailNormalized) return [];

  if (isSupabaseConfigured()) {
    const sb = getSupabaseAdmin();
    const matchingCusts: Record<string, unknown>[] = [];
    const seenCust = new Set<string>();

    if (emailNormalized) {
      const emailRes = await sb
        .from("customers")
        .select("id, business_name, contact_person, phone, email, gstin, auth_user_id")
        .ilike("email", escapeLikePattern(emailNormalized))
        .is("archived_at", null);
      for (const c of (emailRes.data ?? []) as Record<string, unknown>[]) {
        const cid = String(c["id"]);
        if (
          !seenCust.has(cid) &&
          normalizeNotificationEmail(String(c["email"] ?? "")) === emailNormalized
        ) {
          seenCust.add(cid);
          matchingCusts.push(c);
        }
      }
    }

    if (phoneNormalized) {
      // Use indexed phone_normalized column (Migration 007) to avoid PostgREST's 1,000-row scan cap
      const indexedRes = await sb
        .from("customers")
        .select("id, business_name, contact_person, phone, email, gstin, auth_user_id")
        .eq("phone_normalized", phoneNormalized)
        .is("archived_at", null);

      const phoneMatches = !indexedRes.error
        ? ((indexedRes.data ?? []) as Record<string, unknown>[])
        : ((
            (
              await sb
                .from("customers")
                .select("id, business_name, contact_person, phone, email, gstin, auth_user_id")
                .is("archived_at", null)
            ).data ?? []
          ).filter(
            (c) =>
              normalizePhoneDigits(String((c as Record<string, unknown>)["phone"] ?? "")) ===
              phoneNormalized,
          ) as Record<string, unknown>[]);

      for (const c of phoneMatches) {
        const cid = String(c["id"]);
        if (!seenCust.has(cid)) {
          seenCust.add(cid);
          matchingCusts.push(c);
        }
      }
    }

    if (matchingCusts.length === 0) return [];

    const custMap = new Map(matchingCusts.map((c) => [String(c["id"]), c]));
    const custIds = matchingCusts.map((c) => String(c["id"]));

    const { data: orders } = await sb
      .from("orders")
      .select("*")
      .in("customer_id", custIds)
      .order("created_at", { ascending: false });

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
      const cust = custMap.get(String(r["customer_id"]));
      const wf = workflowMap.get(id);
      return {
        id,
        orderNumber: String(r["order_number"]),
        businessName: String(cust?.["business_name"] ?? ""),
        contactPerson: String(cust?.["contact_person"] ?? ""),
        phoneMasked: maskPhoneNumber(String(cust?.["phone"] ?? "")),
        email: String(cust?.["email"] ?? ""),
        gstin: String(cust?.["gstin"] ?? ""),
        isGuestOrder: !cust?.["auth_user_id"],
        status: r["status"] as OrderStatus,
        paymentStatus: r["payment_status"] as PaymentStatus,
        pricingConfirmed:
          r["pricing_confirmed"] !== undefined && r["pricing_confirmed"] !== null
            ? Boolean(r["pricing_confirmed"])
            : Number(r["total_paise"] ?? 0) > 0,
        customerConfirmedAt: (r["customer_confirmed_at"] as string | null) ?? null,
        currentQuotationVersion: Number(
          r["current_quotation_version"] ?? wf?.currentQuotationVersion ?? 0,
        ),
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
            gstRateBps: Number(i["gst_rate_bps"] ?? 0),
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
    const custs = await db.all<Record<string, unknown>>(
      "SELECT id, business_name, contact_person, phone, email, gstin, auth_user_id FROM customers WHERE archived_at IS NULL",
    );
    const matchingCusts = custs.filter((c) =>
      matchesGuestIdentity(String(c["phone"] ?? ""), String(c["email"] ?? ""), {
        phoneNormalized,
        emailNormalized,
      }),
    );
    if (matchingCusts.length === 0) return [];
    const custMap = new Map(matchingCusts.map((c) => [String(c["id"]), c]));
    const custIds = matchingCusts.map((c) => String(c["id"]));
    const ph = custIds.map(() => "?").join(",");

    const orders = await db.all<Record<string, unknown>>(
      `SELECT * FROM orders WHERE customer_id IN (${ph}) ORDER BY created_at DESC`,
      custIds,
    );
    if (orders.length === 0) return [];
    const orderIds = orders.map((o) => String(o["id"]));
    const oPh = orderIds.map(() => "?").join(",");

    const [items, dispatches, workflowMap] = await Promise.all([
      db.all<Record<string, unknown>>(
        `SELECT * FROM order_items WHERE order_id IN (${oPh})`,
        orderIds,
      ),
      db.all<Record<string, unknown>>(
        `SELECT * FROM dispatches WHERE order_id IN (${oPh})`,
        orderIds,
      ),
      getBulkOrderWorkflowMapWithDb(db, orderIds),
    ]);

    return orders.map((r) => {
      const id = String(r["id"]);
      const cust = custMap.get(String(r["customer_id"]));
      const wf = workflowMap.get(id);
      return {
        id,
        orderNumber: String(r["order_number"]),
        businessName: String(cust?.["business_name"] ?? ""),
        contactPerson: String(cust?.["contact_person"] ?? ""),
        phoneMasked: maskPhoneNumber(String(cust?.["phone"] ?? "")),
        email: String(cust?.["email"] ?? ""),
        gstin: String(cust?.["gstin"] ?? ""),
        isGuestOrder: !cust?.["auth_user_id"],
        status: r["status"] as OrderStatus,
        paymentStatus: r["payment_status"] as PaymentStatus,
        pricingConfirmed:
          r["pricing_confirmed"] !== undefined && r["pricing_confirmed"] !== null
            ? Boolean(r["pricing_confirmed"])
            : Number(r["total_paise"] ?? 0) > 0,
        customerConfirmedAt: (r["customer_confirmed_at"] as string | null) ?? null,
        currentQuotationVersion: Number(
          r["current_quotation_version"] ?? wf?.currentQuotationVersion ?? 0,
        ),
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
            gstRateBps: Number(i["gst_rate_bps"] ?? 0),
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

export async function requestGuestOrderOtp(input: {
  orderNumber: string;
  email?: string | undefined;
  phone?: string | undefined;
}) {
  safeNoStore();
  const emailNormalized = normalizeNotificationEmail(input.email);
  const phoneNormalized = normalizePhoneDigits(input.phone ?? "");
  if (!emailNormalized && phoneNormalized.length < 7) {
    throw new Error("Enter the email address (or mobile number) used on this order.");
  }

  const matched = await findOrderMatchingRefAndContact({
    orderNumber: input.orderNumber,
    emailNormalized: emailNormalized || undefined,
    phoneNormalized: phoneNormalized || undefined,
  });
  if (!matched) {
    throw new Error(
      emailNormalized
        ? "We could not match that Order Reference with the email address entered. Please verify both details and retry."
        : "We could not match that Order Reference with the mobile number entered. Please verify both details and retry.",
    );
  }

  const targetEmail = emailNormalized || normalizeNotificationEmail(matched.rawEmail);
  const otp = String(randomInt(100000, 1000000));
  await createOtpChallenge({
    purpose: "track_order",
    orderNumber: matched.orderNumber,
    emailNormalized: emailNormalized || undefined,
    phoneNormalized: emailNormalized ? normalizePhoneDigits(matched.rawPhone) : phoneNormalized,
    otp,
  });

  const dispatchResult = await dispatchOtpMessage({
    email: targetEmail || undefined,
    phone: matched.rawPhone,
    otp,
    purpose: "track_order",
    orderNumber: matched.orderNumber,
  });

  return {
    orderNumber: matched.orderNumber,
    maskedEmail: targetEmail ? maskEmailAddress(targetEmail) : "",
    maskedPhone: matched.rawPhone ? maskPhoneNumber(matched.rawPhone) : "",
    expiresInSeconds: Math.floor(OTP_TTL_MS / 1000),
    deliveredViaProvider: dispatchResult.deliveredAny,
    channels: dispatchResult.channels,
    providerStatus: getNotificationProviderStatus(),
    // ONLY populated in local dev/test when Email provider credentials are not configured
    devPreviewOtp: !dispatchResult.deliveredAny && isDevOrTestMode() ? otp : undefined,
  };
}

export async function verifyGuestOrderOtp(
  input: {
    orderNumber: string;
    email?: string | undefined;
    phone?: string | undefined;
    otp: string;
  },
  options?: { setSessionCookie?: boolean },
) {
  safeNoStore();
  const emailNormalized = normalizeNotificationEmail(input.email);
  const phoneNormalized = normalizePhoneDigits(input.phone ?? "");
  const matched = await findOrderMatchingRefAndContact({
    orderNumber: input.orderNumber,
    emailNormalized: emailNormalized || undefined,
    phoneNormalized: phoneNormalized || undefined,
  });
  if (!matched) {
    throw new Error(
      emailNormalized
        ? "Order reference and email address did not match."
        : "Order reference and mobile number did not match.",
    );
  }

  await consumeOtpChallenge({
    purpose: "track_order",
    emailNormalized: emailNormalized || undefined,
    phoneNormalized: emailNormalized ? undefined : phoneNormalized,
    otp: input.otp.trim(),
  });

  const sessionEmail = emailNormalized || normalizeNotificationEmail(matched.rawEmail);
  const sessionPhone = normalizePhoneDigits(matched.rawPhone) || phoneNormalized;
  const token = signGuestTrackToken(sessionPhone, sessionEmail || undefined);
  if (options?.setSessionCookie !== false) {
    safeSetGuestCookie(token);
  }

  const orders = await loadOrdersForVerifiedGuest({
    emailNormalized: sessionEmail || undefined,
    phoneNormalized: sessionEmail ? undefined : sessionPhone,
  });
  return {
    verified: true,
    token,
    emailMasked: sessionEmail ? maskEmailAddress(sessionEmail) : "",
    phoneMasked: matched.rawPhone ? maskPhoneNumber(matched.rawPhone) : "",
    focusedOrderNumber: matched.orderNumber,
    orders,
  };
}

async function readPublicBusinessProfile(): Promise<BusinessProfile> {
  if (isSupabaseConfigured()) {
    const sb = getSupabaseAdmin();
    const { data } = await sb
      .from("business_settings")
      .select("value_json")
      .eq("setting_key", "business_profile")
      .maybeSingle();
    return {
      ...DEFAULT_BUSINESS_PROFILE,
      ...((data?.value_json as Partial<BusinessProfile> | undefined) ?? {}),
    };
  }
  return withB2BDb(async (db) => {
    const row = await db.get<{ value_json: string }>(
      "SELECT value_json FROM business_settings WHERE setting_key = 'business_profile'",
    );
    if (!row?.value_json) return DEFAULT_BUSINESS_PROFILE;
    try {
      return {
        ...DEFAULT_BUSINESS_PROFILE,
        ...(JSON.parse(row.value_json) as Partial<BusinessProfile>),
      };
    } catch {
      return DEFAULT_BUSINESS_PROFILE;
    }
  });
}

export type PublicPaymentGuide = {
  bankAccountName: string;
  bankName: string;
  bankAccountNumber: string;
  bankIfsc: string;
  bankBranch: string;
  upiId: string;
  defaultPaymentTerms: string;
};

function toPublicPaymentGuide(biz: BusinessProfile): PublicPaymentGuide {
  return {
    bankAccountName: biz.bankAccountName ?? "",
    bankName: biz.bankName ?? "",
    bankAccountNumber: biz.bankAccountNumber ?? "",
    bankIfsc: biz.bankIfsc ?? "",
    bankBranch: biz.bankBranch ?? "",
    upiId: biz.upiId ?? "",
    defaultPaymentTerms: biz.defaultPaymentTerms ?? "",
  };
}

export async function getGuestTrackedOrders(explicitGuestToken?: string) {
  safeNoStore();
  const session = verifyGuestTrackToken(explicitGuestToken ?? safeGetGuestCookie());
  if (!session) {
    return {
      verified: false as const,
      emailMasked: "",
      phoneMasked: "",
      orders: [] as TrackedOrderRecord[],
      paymentGuide: undefined as PublicPaymentGuide | undefined,
    };
  }
  const [allOrders, biz] = await Promise.all([
    loadOrdersForVerifiedGuest({
      emailNormalized: session.emailNormalized,
      phoneNormalized: session.emailNormalized ? undefined : session.phoneNormalized,
    }),
    readPublicBusinessProfile(),
  ]);
  const orders = session.orderIds
    ? allOrders.filter((o) => session.orderIds?.includes(o.id))
    : allOrders;
  return {
    verified: true as const,
    emailMasked: session.emailNormalized ? maskEmailAddress(session.emailNormalized) : "",
    phoneMasked: session.phoneNormalized ? maskPhoneNumber(session.phoneNormalized) : "",
    phoneNormalized: session.phoneNormalized,
    emailNormalized: session.emailNormalized ?? "",
    orders,
    paymentGuide: toPublicPaymentGuide(biz),
  };
}

export async function downloadGuestOrderPdf(
  orderId: string,
  explicitGuestToken?: string,
): Promise<{ fileName: string; base64: string; documentKind: "quotation" | "confirmation" }> {
  safeNoStore();
  const session = verifyGuestTrackToken(explicitGuestToken ?? safeGetGuestCookie());
  if (!session) {
    throw new Error("Please verify your email or order with OTP to download order documents.");
  }
  assertSessionCoversOrder(session, orderId);
  const [orders, biz] = await Promise.all([
    loadOrdersForVerifiedGuest({
      emailNormalized: session.emailNormalized,
      phoneNormalized: session.emailNormalized ? undefined : session.phoneNormalized,
    }),
    readPublicBusinessProfile(),
  ]);
  const order = orders.find((o) => o.id === orderId);
  if (!order) {
    throw new Error("Order not found for your verified session.");
  }

  const isConfirmedStage =
    order.status === "Confirmed" ||
    order.status === "Processing" ||
    order.status === "Ready for Dispatch" ||
    order.status === "Dispatched" ||
    order.status === "Delivered";
  const latestRev = order.revisions[0] ?? null;

  if (!isConfirmedStage && !latestRev) {
    throw new Error(
      "A downloadable quotation PDF will be available as soon as our mill desk sends your formal quotation.",
    );
  }

  const documentKind: "quotation" | "confirmation" = isConfirmedStage
    ? "confirmation"
    : "quotation";
  const sourceItems = latestRev
    ? latestRev.items.map((l) => ({
        productName: l.productName,
        packaging: l.packaging,
        quantity: l.quantity,
        unit: l.unit,
        unitPricePaise: l.unitPricePaise,
        gstRateBps: l.gstRateBps,
        lineSubtotalPaise: l.lineSubtotalPaise,
        lineTaxPaise: l.lineTaxPaise,
        lineTotalPaise: l.lineTotalPaise,
      }))
    : order.items.map((i) => ({
        productName: i.productName,
        packaging: i.packaging,
        quantity: i.quantity,
        unit: i.unit,
        unitPricePaise: i.unitPricePaise,
        gstRateBps: i.gstRateBps,
        lineSubtotalPaise: Math.round(i.quantity * i.unitPricePaise),
        lineTaxPaise: Math.max(0, i.lineTotalPaise - Math.round(i.quantity * i.unitPricePaise)),
        lineTotalPaise: i.lineTotalPaise,
      }));

  const bytes = generateQuotationPdfBytes({
    documentKind,
    quotationNumber:
      documentKind === "quotation" && latestRev
        ? `${order.orderNumber}-v${latestRev.versionNumber}`
        : order.orderNumber,
    issueDate: formatDateIN(
      documentKind === "confirmation"
        ? (order.customerConfirmedAt ?? order.updatedAt ?? order.createdAt)
        : (latestRev?.createdAt ?? order.updatedAt ?? order.createdAt),
    ),
    validityDate:
      documentKind === "confirmation"
        ? order.expectedDeliveryDate
          ? formatDateIN(order.expectedDeliveryDate)
          : "Within 7 days (subject to stock & logistics)"
        : latestRev?.validityDate
          ? formatDateIN(latestRev.validityDate)
          : "7 days from issue",
    status: order.status,
    business: biz,
    customer: {
      businessName: order.businessName || "Customer",
      contactPerson: order.contactPerson || "",
      email: order.email || "",
      phone: session.phoneNormalized || "",
      gstin: order.gstin || "",
      billingAddress: order.billingAddress || order.deliveryAddress || "",
    },
    items: sourceItems,
    subtotalPaise: latestRev
      ? latestRev.subtotalPaise + latestRev.packagingPaise + latestRev.otherChargesPaise
      : order.subtotalPaise,
    discountPaise: latestRev ? latestRev.discountPaise : order.discountPaise,
    taxPaise: latestRev ? latestRev.taxPaise : order.taxPaise,
    freightPaise: latestRev ? latestRev.freightPaise : order.freightPaise,
    totalPaise: latestRev ? latestRev.totalPaise : order.totalPaise,
    paymentTerms:
      latestRev?.paymentTerms || biz.defaultPaymentTerms || "As per formal commercial quotation.",
    notes: latestRev?.notes || order.notes || "",
  });

  const fileName =
    documentKind === "confirmation"
      ? `${order.orderNumber}-Confirmation.pdf`
      : `${order.orderNumber}-Quotation-v${latestRev?.versionNumber ?? 1}.pdf`;

  return {
    fileName,
    base64: Buffer.from(bytes).toString("base64"),
    documentKind,
  };
}

export async function respondToGuestOrderQuotation(
  input: RespondOrderQuotationInput,
  explicitGuestToken?: string,
) {
  const session = verifyGuestTrackToken(explicitGuestToken ?? safeGetGuestCookie());
  if (!session) {
    throw new Error("Please verify your order with Email OTP to respond to this quotation.");
  }
  assertSessionCoversOrder(session, input.orderId);
  return respondToOrderQuotation(input, {
    type: "guest",
    phoneNormalized: session.phoneNormalized,
    emailNormalized: session.emailNormalized,
  });
}

export async function addGuestOrderMessage(
  input: { orderId: string; body: string },
  explicitGuestToken?: string,
) {
  const session = verifyGuestTrackToken(explicitGuestToken ?? safeGetGuestCookie());
  if (!session) {
    throw new Error("Please verify your order with Email OTP before sending a message.");
  }
  assertSessionCoversOrder(session, input.orderId);
  return addOrderMessage({
    orderId: input.orderId,
    body: input.body,
    actor: {
      type: "guest",
      phoneNormalized: session.phoneNormalized,
      emailNormalized: session.emailNormalized,
    },
  });
}

// ============================================================================
// OTP-VERIFIED LINKING OF PREVIOUS GUEST ORDERS TO A BUYER ACCOUNT
// ============================================================================

async function countLinkableGuestOrders(filter: {
  emailNormalized?: string | undefined;
  phoneNormalized?: string | undefined;
}): Promise<{ count: number; guestEmail: string }> {
  const emailNormalized = normalizeNotificationEmail(filter.emailNormalized);
  const phoneNormalized = normalizePhoneDigits(filter.phoneNormalized ?? "");
  if (!emailNormalized && !phoneNormalized) return { count: 0, guestEmail: "" };

  if (isSupabaseConfigured()) {
    const sb = getSupabaseAdmin();
    const { data: guestCusts } = await sb
      .from("customers")
      .select("id, phone, email")
      .is("auth_user_id", null)
      .is("archived_at", null);
    const matched = ((guestCusts ?? []) as Record<string, unknown>[]).filter((c) => {
      if (emailNormalized) {
        return normalizeNotificationEmail(String(c["email"] ?? "")) === emailNormalized;
      }
      return normalizePhoneDigits(String(c["phone"] ?? "")) === phoneNormalized;
    });
    const ids = matched.map((c) => String(c["id"]));
    if (ids.length === 0) return { count: 0, guestEmail: "" };
    const { count } = await sb
      .from("orders")
      .select("id", { count: "exact", head: true })
      .in("customer_id", ids);
    const guestEmail =
      emailNormalized ||
      matched.map((c) => normalizeNotificationEmail(String(c["email"] ?? ""))).find(Boolean) ||
      "";
    return { count: count ?? 0, guestEmail };
  }

  return withB2BDb(async (db) => {
    const guestCusts = await db.all<{ id: string; phone: string; email: string }>(
      "SELECT id, phone, email FROM customers WHERE auth_user_id IS NULL AND archived_at IS NULL",
    );
    const matched = guestCusts.filter((c) => {
      if (emailNormalized) {
        return normalizeNotificationEmail(c.email) === emailNormalized;
      }
      return normalizePhoneDigits(c.phone) === phoneNormalized;
    });
    const ids = matched.map((c) => c.id);
    if (ids.length === 0) return { count: 0, guestEmail: "" };
    const ph = ids.map(() => "?").join(",");
    const row = await db.get<{ n: number }>(
      `SELECT COUNT(*) AS n FROM orders WHERE customer_id IN (${ph})`,
      ids,
    );
    const guestEmail =
      emailNormalized ||
      matched.map((c) => normalizeNotificationEmail(c.email)).find(Boolean) ||
      "";
    return { count: Number(row?.n ?? 0), guestEmail };
  });
}

async function performGuestOrderReassignment(
  targetCustomerId: string,
  filter: { emailNormalized?: string | undefined; phoneNormalized?: string | undefined },
): Promise<{ linkedOrderCount: number; linkedOrderNumbers: string[] }> {
  const emailNormalized = normalizeNotificationEmail(filter.emailNormalized);
  const phoneNormalized = normalizePhoneDigits(filter.phoneNormalized ?? "");
  if (!emailNormalized && !phoneNormalized) {
    return { linkedOrderCount: 0, linkedOrderNumbers: [] };
  }

  if (isSupabaseConfigured()) {
    const sb = getSupabaseAdmin();
    const { data: guestCusts } = await sb
      .from("customers")
      .select("id, phone, email")
      .is("auth_user_id", null)
      .is("archived_at", null);

    const guestIds = ((guestCusts ?? []) as Record<string, unknown>[])
      .filter((c) => {
        if (String(c["id"]) === targetCustomerId) return false;
        if (
          emailNormalized &&
          normalizeNotificationEmail(String(c["email"] ?? "")) === emailNormalized
        ) {
          return true;
        }
        if (phoneNormalized && normalizePhoneDigits(String(c["phone"] ?? "")) === phoneNormalized) {
          return true;
        }
        return false;
      })
      .map((c) => String(c["id"]));

    if (guestIds.length === 0) return { linkedOrderCount: 0, linkedOrderNumbers: [] };

    const { data: ordersToMove } = await sb
      .from("orders")
      .select("id, order_number")
      .in("customer_id", guestIds);

    const orderList = (ordersToMove ?? []) as { id: string; order_number: string }[];
    if (orderList.length === 0) return { linkedOrderCount: 0, linkedOrderNumbers: [] };

    const now = new Date().toISOString();
    await sb
      .from("orders")
      .update({ customer_id: targetCustomerId, updated_at: now })
      .in("customer_id", guestIds);
    await sb
      .from("enquiries")
      .update({ customer_id: targetCustomerId, updated_at: now })
      .in("customer_id", guestIds);
    await sb
      .from("quotations")
      .update({ customer_id: targetCustomerId, updated_at: now })
      .in("customer_id", guestIds);
    try {
      await sb
        .from("customer_notifications")
        .update({ customer_id: targetCustomerId })
        .in("customer_id", guestIds);
    } catch {
      // Non-fatal if pre-Migration 007
    }
    await sb
      .from("customers")
      .update({
        archived_at: now,
        notes: `Merged into registered buyer account ${targetCustomerId} after OTP verification`,
        updated_at: now,
      })
      .in("id", guestIds);

    return {
      linkedOrderCount: orderList.length,
      linkedOrderNumbers: orderList.map((o) => o.order_number),
    };
  }

  return withB2BDb(async (db) => {
    const guestCusts = await db.all<{ id: string; phone: string; email: string }>(
      "SELECT id, phone, email FROM customers WHERE auth_user_id IS NULL AND archived_at IS NULL",
    );
    const guestIds = guestCusts
      .filter((c) => {
        if (c.id === targetCustomerId) return false;
        if (emailNormalized && normalizeNotificationEmail(c.email) === emailNormalized) return true;
        if (phoneNormalized && normalizePhoneDigits(c.phone) === phoneNormalized) return true;
        return false;
      })
      .map((c) => c.id);
    if (guestIds.length === 0) return { linkedOrderCount: 0, linkedOrderNumbers: [] };

    const ph = guestIds.map(() => "?").join(",");
    const ordersToMove = await db.all<{ id: string; order_number: string }>(
      `SELECT id, order_number FROM orders WHERE customer_id IN (${ph})`,
      guestIds,
    );
    if (ordersToMove.length === 0) return { linkedOrderCount: 0, linkedOrderNumbers: [] };

    await db.run(
      `UPDATE orders SET customer_id = ?, updated_at = CURRENT_TIMESTAMP WHERE customer_id IN (${ph})`,
      [targetCustomerId, ...guestIds],
    );
    await db.run(
      `UPDATE enquiries SET customer_id = ?, updated_at = CURRENT_TIMESTAMP WHERE customer_id IN (${ph})`,
      [targetCustomerId, ...guestIds],
    );
    await db.run(
      `UPDATE quotations SET customer_id = ?, updated_at = CURRENT_TIMESTAMP WHERE customer_id IN (${ph})`,
      [targetCustomerId, ...guestIds],
    );
    await db.run(`UPDATE customer_notifications SET customer_id = ? WHERE customer_id IN (${ph})`, [
      targetCustomerId,
      ...guestIds,
    ]);
    await db.run(
      `UPDATE customers SET archived_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id IN (${ph})`,
      guestIds,
    );

    return {
      linkedOrderCount: ordersToMove.length,
      linkedOrderNumbers: ordersToMove.map((o) => o.order_number),
    };
  });
}

/**
 * Safely links unlinked guest orders (`auth_user_id IS NULL`) matching a buyer's ALREADY OTP-verified email.
 */
export async function linkGuestOrdersByVerifiedEmail(
  targetCustomerId: string,
  verifiedEmail: string,
): Promise<{ linkedOrderCount: number; linkedOrderNumbers: string[] }> {
  const emailNormalized = normalizeNotificationEmail(verifiedEmail);
  if (!emailNormalized) return { linkedOrderCount: 0, linkedOrderNumbers: [] };
  return performGuestOrderReassignment(targetCustomerId, { emailNormalized });
}

export async function requestLinkGuestOrdersOtp(
  input: string | { email?: string | undefined; phone?: string | undefined },
  fallbackRecipientEmail?: string,
) {
  safeNoStore();
  const rawEmail = typeof input === "string" ? "" : (input.email ?? "");
  const rawPhone = typeof input === "string" ? input : (input.phone ?? "");
  const emailNormalized = normalizeNotificationEmail(rawEmail);
  const phoneNormalized = normalizePhoneDigits(rawPhone);

  // The code is delivered by email, so it can only prove ownership of an email address.
  if (!emailNormalized) {
    throw new Error("Enter the email address used on your guest orders.");
  }

  const { count: linkableCount, guestEmail } = await countLinkableGuestOrders({
    emailNormalized: emailNormalized || undefined,
    phoneNormalized: emailNormalized ? undefined : phoneNormalized,
  });
  if (linkableCount === 0) {
    throw new Error(
      emailNormalized
        ? "No unlinked guest orders were found for this email address."
        : "No unlinked guest orders were found for this mobile number.",
    );
  }

  const deliveryEmail =
    emailNormalized || guestEmail || normalizeNotificationEmail(fallbackRecipientEmail);
  const otp = String(randomInt(100000, 1000000));
  await createOtpChallenge({
    purpose: "link_account",
    orderNumber: "",
    emailNormalized: emailNormalized || undefined,
    phoneNormalized: emailNormalized ? undefined : phoneNormalized,
    otp,
  });

  const dispatchResult = await dispatchOtpMessage({
    email: deliveryEmail || undefined,
    phone: rawPhone,
    otp,
    purpose: "link_account",
  });

  return {
    linkableCount,
    maskedEmail: deliveryEmail ? maskEmailAddress(deliveryEmail) : "",
    maskedPhone: rawPhone ? maskPhoneNumber(rawPhone) : "",
    expiresInSeconds: Math.floor(OTP_TTL_MS / 1000),
    deliveredViaProvider: dispatchResult.deliveredAny,
    channels: dispatchResult.channels,
    providerStatus: getNotificationProviderStatus(),
    devPreviewOtp: !dispatchResult.deliveredAny && isDevOrTestMode() ? otp : undefined,
  };
}

export async function verifyAndLinkGuestOrders(
  targetCustomerId: string,
  input: string | { email?: string | undefined; phone?: string | undefined },
  otp: string,
) {
  const rawEmail = typeof input === "string" ? "" : (input.email ?? "");
  const rawPhone = typeof input === "string" ? input : (input.phone ?? "");
  const emailNormalized = normalizeNotificationEmail(rawEmail);
  const phoneNormalized = normalizePhoneDigits(rawPhone);

  if (!emailNormalized) {
    throw new Error("Enter the email address used on your guest orders.");
  }

  await consumeOtpChallenge({
    purpose: "link_account",
    emailNormalized: emailNormalized || undefined,
    phoneNormalized: emailNormalized ? undefined : phoneNormalized,
    otp: otp.trim(),
  });
  return performGuestOrderReassignment(targetCustomerId, {
    emailNormalized: emailNormalized || undefined,
    phoneNormalized: emailNormalized ? undefined : phoneNormalized,
  });
}

export async function linkVerifiedGuestSessionToCustomer(
  targetCustomerId: string,
  explicitGuestToken?: string,
) {
  const session = verifyGuestTrackToken(explicitGuestToken ?? safeGetGuestCookie());
  if (!session || session.orderIds || !session.emailNormalized) {
    throw new Error("Verify your email or order via OTP first to link guest orders.");
  }
  return performGuestOrderReassignment(targetCustomerId, {
    emailNormalized: session.emailNormalized,
  });
}

// Re-export helper for hash consistency check
export function sha256Hex(input: string): string {
  return createHash("sha256").update(input).digest("hex");
}

export { formatINR, getNotificationProviderStatus };
