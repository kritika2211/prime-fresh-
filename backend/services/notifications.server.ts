import { withB2BDb } from "@backend/config/database.server";
import { getPublicSiteUrl, getServerEnv } from "@backend/config/env.server";
import { getSupabaseAdmin, isSupabaseConfigured } from "@backend/config/supabase.server";
import {
  formatINR,
  type CustomerNotificationEvent,
  type CustomerNotificationRecord,
  type NotificationChannel,
  type NotificationProviderStatus,
} from "@backend/models/types";

export const ORDER_WORKFLOW_FALLBACK_KEY = "order_workflow_fallback_v1";

function normalizeNotificationPhone(phone: string | undefined | null): string {
  const digits = String(phone ?? "").replace(/\D/g, "");
  if (digits.length >= 10) return digits.slice(-10);
  return digits;
}

export function normalizeNotificationEmail(email: string | undefined | null): string {
  return String(email ?? "").trim().toLowerCase();
}

export function maskEmailAddress(email: string | undefined | null): string {
  const clean = normalizeNotificationEmail(email);
  const at = clean.indexOf("@");
  if (at <= 0) return clean ? "****" : "";
  const local = clean.slice(0, at);
  const domain = clean.slice(at + 1);
  const visible = local.length <= 2 ? local.slice(0, 1) : local.slice(0, 2);
  return `${visible}${"*".repeat(Math.max(2, Math.min(6, local.length - visible.length)))}@${domain}`;
}

function escapeHtml(text: string): string {
  return String(text ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function buildPrimeFreshEmailHtml(params: {
  subject: string;
  body: string;
  ctaUrl?: string | undefined;
  ctaLabel?: string | undefined;
  otpCode?: string | undefined;
}): string {
  const paragraphs = params.body
    .split(/\n+/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map(
      (line) =>
        `<p style="margin:0 0 12px 0;color:#e5e5e5;font-size:14px;line-height:1.6;">${escapeHtml(line)}</p>`,
    )
    .join("");

  const otpBlock = params.otpCode
    ? `<div style="margin:20px 0;padding:18px;border-radius:10px;border:1px solid #d4af37;background:#161410;text-align:center;">
         <div style="font-size:11px;letter-spacing:2px;text-transform:uppercase;color:#d4af37;margin-bottom:8px;">One-Time Verification Code</div>
         <div style="font-family:monospace;font-size:32px;font-weight:700;letter-spacing:8px;color:#ffffff;">${escapeHtml(params.otpCode)}</div>
         <div style="font-size:12px;color:#a3a3a3;margin-top:8px;">Valid for 10 minutes. Do not share this code with anyone.</div>
       </div>`
    : "";

  const ctaBlock =
    params.ctaUrl && /^https?:\/\//i.test(params.ctaUrl)
      ? `<div style="margin:22px 0 8px 0;">
           <a href="${escapeHtml(params.ctaUrl)}" style="display:inline-block;padding:12px 22px;border-radius:8px;background:#d4af37;color:#111111;font-weight:700;font-size:13px;text-decoration:none;">${escapeHtml(params.ctaLabel || "View Order Details")}</a>
         </div>`
      : "";

  return `<!doctype html>
<html lang="en">
  <body style="margin:0;padding:24px 12px;background:#0b0b0c;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
    <div style="max-width:560px;margin:0 auto;border-radius:14px;overflow:hidden;border:1px solid #2b2618;background:#121214;">
      <div style="padding:18px 24px;border-bottom:1px solid #2b2618;background:#0e0e10;">
        <div style="font-size:11px;letter-spacing:2px;text-transform:uppercase;color:#d4af37;font-weight:700;">PRIME FRESH OIL MILLS</div>
        <div style="font-size:16px;font-weight:600;color:#ffffff;margin-top:4px;">${escapeHtml(params.subject.replace(/\s*\|\s*Prime Fresh Oil Mills\s*$/i, ""))}</div>
      </div>
      <div style="padding:24px;">
        ${paragraphs}
        ${otpBlock}
        ${ctaBlock}
      </div>
      <div style="padding:14px 24px;border-top:1px solid #232327;background:#0e0e10;font-size:11px;color:#8c8c94;line-height:1.5;">
        Prime Fresh Oil Mills · Jaipur, Rajasthan · Bulk Edible Oils, Raw Seeds &amp; De-oiled Cakes<br/>
        This is an automated service email regarding your Prime Fresh account or bulk order.
      </div>
    </div>
  </body>
</html>`;
}

function readEnv(name: string): string {
  return getServerEnv(name);
}

function formatPublicRouteUrl(pathWithQuery: string): string {
  const base = getPublicSiteUrl();
  return base ? `${base}${pathWithQuery}` : pathWithQuery;
}

export function getNotificationProviderStatus(): NotificationProviderStatus {
  const waUrl = readEnv("WHATSAPP_API_URL");
  const waToken = readEnv("WHATSAPP_API_TOKEN");
  const waPhoneId = readEnv("WHATSAPP_PHONE_NUMBER_ID");
  const waConfigured = Boolean(waToken && (waUrl || waPhoneId));
  const waMissing: string[] = [];
  if (!waToken) waMissing.push("WHATSAPP_API_TOKEN");
  if (!waUrl && !waPhoneId) waMissing.push("WHATSAPP_PHONE_NUMBER_ID or WHATSAPP_API_URL");

  const smsUrl = readEnv("SMS_API_URL");
  const smsKey = readEnv("SMS_API_KEY");
  const smsConfigured = Boolean(smsUrl && smsKey);
  const smsMissing: string[] = [];
  if (!smsUrl) smsMissing.push("SMS_API_URL");
  if (!smsKey) smsMissing.push("SMS_API_KEY");

  const resendKey = readEnv("RESEND_API_KEY");
  const smtpWebhookUrl = readEnv("SMTP_WEBHOOK_URL");
  const smtpApiKey = readEnv("SMTP_API_KEY");
  const emailFrom = readEnv("EMAIL_FROM")
    .trim()
    .replace(/^["'`]+|["'`]+$/g, "")
    .trim();
  const emailConfigured = Boolean(
    emailFrom && (resendKey || (smtpWebhookUrl && smtpApiKey)),
  );
  const emailMissing: string[] = [];
  if (!emailFrom) emailMissing.push("EMAIL_FROM");
  if (!resendKey && !smtpWebhookUrl) emailMissing.push("RESEND_API_KEY or SMTP_WEBHOOK_URL");
  if (!resendKey && smtpWebhookUrl && !smtpApiKey) emailMissing.push("SMTP_API_KEY");

  return {
    whatsapp: {
      configured: waConfigured,
      provider: waConfigured
        ? waUrl
          ? "Custom WhatsApp Webhook"
          : "Meta WhatsApp Cloud API"
        : "Not configured",
      missingEnvVars: waMissing,
    },
    sms: {
      configured: smsConfigured,
      provider: smsConfigured ? "Configured SMS Gateway" : "Not configured",
      missingEnvVars: smsMissing,
    },
    email: {
      configured: emailConfigured,
      provider: emailConfigured
        ? resendKey
          ? "Resend Email API"
          : "Configured Email Webhook"
        : "Not configured",
      missingEnvVars: emailMissing,
    },
  };
}

export function isMigration006MissingError(msg: string | undefined | null): boolean {
  if (!msg) return false;
  return (
    msg.includes("order_quotation_revisions") ||
    msg.includes("order_messages") ||
    msg.includes("customer_notifications") ||
    msg.includes("guest_otp_challenges") ||
    msg.includes("billing_address") ||
    msg.includes("current_quotation_version") ||
    msg.includes("approved_quotation_version") ||
    msg.includes("PGRST205") ||
    msg.includes("PGRST204") ||
    msg.includes("42P01") ||
    msg.includes("42703")
  );
}

type StoredFallbackNotification = CustomerNotificationRecord & {
  customerId?: string | null | undefined;
  phoneNormalized?: string | undefined;
  emailNormalized?: string | undefined;
};

type FallbackWorkflowBlob = {
  revisions: Record<string, unknown[]>;
  messages: Record<string, unknown[]>;
  notifications: Record<string, StoredFallbackNotification[]>;
  orderMeta: Record<
    string,
    {
      billingAddress?: string;
      currentQuotationVersion?: number;
      approvedQuotationVersion?: number | null;
    }
  >;
};

export async function readSbWorkflowFallback(): Promise<FallbackWorkflowBlob> {
  const sb = getSupabaseAdmin();
  const { data } = await sb
    .from("business_settings")
    .select("value_json")
    .eq("setting_key", ORDER_WORKFLOW_FALLBACK_KEY)
    .maybeSingle();
  const raw = (data?.value_json ?? {}) as Partial<FallbackWorkflowBlob>;
  return {
    revisions: raw.revisions && typeof raw.revisions === "object" ? raw.revisions : {},
    messages: raw.messages && typeof raw.messages === "object" ? raw.messages : {},
    notifications: raw.notifications && typeof raw.notifications === "object" ? raw.notifications : {},
    orderMeta: raw.orderMeta && typeof raw.orderMeta === "object" ? raw.orderMeta : {},
  };
}

export async function writeSbWorkflowFallback(blob: FallbackWorkflowBlob): Promise<void> {
  const sb = getSupabaseAdmin();
  await sb.from("business_settings").upsert(
    {
      setting_key: ORDER_WORKFLOW_FALLBACK_KEY,
      value_json: blob,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "setting_key" },
  );
}

async function sendViaChannel(params: {
  channel: NotificationChannel;
  recipient: string;
  subject: string;
  body: string;
  html?: string | undefined;
}): Promise<{
  status: "sent" | "skipped_not_configured" | "failed";
  providerName: string;
  errorMessage: string;
}> {
  const statusInfo = getNotificationProviderStatus();
  if (!params.recipient.trim()) {
    return {
      status: "skipped_not_configured",
      providerName: "No recipient",
      errorMessage:
        params.channel === "email"
          ? "Customer email address not provided on order or account."
          : `Customer has no ${params.channel} contact configured.`,
    };
  }

  if (params.channel === "whatsapp") {
    return {
      status: "skipped_not_configured",
      providerName: "Disabled (Email-only policy)",
      errorMessage: "Mandatory customer notifications are delivered via Email only.",
    };
  }

  if (params.channel === "sms") {
    return {
      status: "skipped_not_configured",
      providerName: "Disabled (Email-only policy)",
      errorMessage: "Mandatory customer notifications are delivered via Email only.",
    };
  }

  // Email channel
  if (!statusInfo.email.configured) {
    return {
      status: "skipped_not_configured",
      providerName: "Not configured",
      errorMessage: `Email provider not configured (${statusInfo.email.missingEnvVars.join(", ")}).`,
    };
  }
  const resendKey = readEnv("RESEND_API_KEY");
  const smtpWebhookUrl = readEnv("SMTP_WEBHOOK_URL");
  const smtpApiKey = readEnv("SMTP_API_KEY");
  const emailFrom = readEnv("EMAIL_FROM")
    .trim()
    .replace(/^["'`]+|["'`]+$/g, "")
    .trim();

  try {
    const endpoint = resendKey ? "https://api.resend.com/emails" : smtpWebhookUrl;
    const authHeader = resendKey ? `Bearer ${resendKey}` : `Bearer ${smtpApiKey}`;
    const res = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: authHeader,
      },
      body: JSON.stringify({
        from: emailFrom,
        to: [params.recipient.trim()],
        subject: params.subject,
        text: params.body,
        html:
          params.html ||
          buildPrimeFreshEmailHtml({
            subject: params.subject,
            body: params.body,
          }),
      }),
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => res.statusText);
      return {
        status: "failed",
        providerName: statusInfo.email.provider,
        errorMessage: `HTTP ${res.status}: ${errText.slice(0, 200)}`,
      };
    }
    return { status: "sent", providerName: statusInfo.email.provider, errorMessage: "" };
  } catch (err) {
    return {
      status: "failed",
      providerName: statusInfo.email.provider,
      errorMessage: err instanceof Error ? err.message : "Email delivery failed.",
    };
  }
}

export function buildNotificationCopy(params: {
  eventType: CustomerNotificationEvent;
  orderNumber: string;
  businessName: string;
  versionNumber?: number | undefined;
  totalPaise?: number | undefined;
  note?: string | undefined;
}): { subject: string; body: string } {
  const ref = params.orderNumber;
  const totalStr =
    params.totalPaise && params.totalPaise > 0 ? ` (${formatINR(params.totalPaise)})` : "";
  const vLabel = params.versionNumber ? ` v${params.versionNumber}` : "";
  const noteSuffix = params.note?.trim() ? ` Note: ${params.note.trim()}` : "";

  const trackUrl = formatPublicRouteUrl(`/track?ref=${encodeURIComponent(ref)}`);
  const trackHomeUrl = formatPublicRouteUrl("/track");

  switch (params.eventType) {
    case "order_received":
      return {
        subject: `Order Request Received — ${ref} | Prime Fresh Oil Mills`,
        body: `Dear ${params.businessName}, we have received your bulk order request ${ref}. Our Jaipur mill desk will review availability, packaging, GST and transport and email your formal quotation shortly. Track anytime at ${trackUrl}.`,
      };
    case "order_accepted":
      return {
        subject: `Order Request Accepted — ${ref} | Prime Fresh Oil Mills`,
        body: `Dear ${params.businessName}, Prime Fresh Oil Mills has accepted your bulk order request ${ref} for processing. Our team is preparing your confirmed pricing and quotation details.${noteSuffix} Track anytime at ${trackUrl}.`,
      };
    case "status_updated":
      return {
        subject: `Order Status Updated — ${ref} | Prime Fresh Oil Mills`,
        body: `Dear ${params.businessName}, there is a status update on your order ${ref}.${noteSuffix} Review the latest progress at ${trackUrl}.`,
      };
    case "quotation_sent":
      return {
        subject: `Final Quotation${vLabel} Ready — ${ref} | Prime Fresh Oil Mills`,
        body: `Dear ${params.businessName}, packaging and transportation charges have been finalised for order ${ref}. Your formal quotation${vLabel} with final payable amount${totalStr} is ready for approval. Open ${trackUrl} to review and Accept, Request Changes, or Reject.${noteSuffix}`,
      };
    case "quotation_revised":
      return {
        subject: `Revised Final Quotation${vLabel} Sent — ${ref} | Prime Fresh Oil Mills`,
        body: `Dear ${params.businessName}, we have issued revised quotation${vLabel} with updated charges and final payable amount${totalStr} for order ${ref}. Previous quotation versions have been superseded and your approval of${vLabel} is required before confirmation. Review at ${trackUrl}.${noteSuffix}`,
      };
    case "quotation_accepted":
      return {
        subject: `Quotation${vLabel} Accepted — ${ref} | Prime Fresh Oil Mills`,
        body: `Thank you ${params.businessName}. Your acceptance of quotation${vLabel}${totalStr} for order ${ref} has been recorded.`,
      };
    case "quotation_rejected":
      return {
        subject: `Quotation${vLabel} Rejected & Order Cancelled — ${ref} | Prime Fresh Oil Mills`,
        body: `Dear ${params.businessName}, your rejection of quotation${vLabel} for order ${ref} has been recorded and the order has been cancelled.${noteSuffix} You may submit a new order request anytime.`,
      };
    case "changes_requested":
      return {
        subject: `Quotation Change Request Logged — ${ref} | Prime Fresh Oil Mills`,
        body: `Dear ${params.businessName}, we received your change request on quotation${vLabel} for order ${ref}. Our team will review and email an updated quotation.${noteSuffix}`,
      };
    case "order_confirmed":
      return {
        subject: `Order Confirmed — ${ref} | Prime Fresh Oil Mills`,
        body: `Dear ${params.businessName}, your order ${ref}${totalStr} is now Confirmed. Our mill team will proceed with scheduling and keep you updated by email through dispatch and delivery.${noteSuffix}`,
      };
    case "payment_received":
      return {
        subject: `Payment Received — ${ref} | Prime Fresh Oil Mills`,
        body: `Dear ${params.businessName}, we have confirmed receipt of your payment${totalStr} for order ${ref}. Thank you for your prompt settlement.${noteSuffix}`,
      };
    case "processing_started":
      return {
        subject: `Order Processing Started — ${ref} | Prime Fresh Oil Mills`,
        body: `Dear ${params.businessName}, your confirmed order ${ref} is now being processed and packed at Prime Fresh Oil Mills, Jaipur.${noteSuffix}`,
      };
    case "ready_for_dispatch":
      return {
        subject: `Order Ready for Dispatch — ${ref} | Prime Fresh Oil Mills`,
        body: `Dear ${params.businessName}, your order ${ref} is packed and ready for dispatch from Prime Fresh Oil Mills, Jaipur.${noteSuffix} We will email transport and LR details as soon as loading is scheduled.`,
      };
    case "delivery_scheduled":
      return {
        subject: `Dispatch Scheduled — ${ref} | Prime Fresh Oil Mills`,
        body: `Dear ${params.businessName}, delivery dispatch has been scheduled for your order ${ref}.${noteSuffix} View live transport details at ${trackUrl}.`,
      };
    case "order_dispatched":
      return {
        subject: `Order Dispatched — ${ref} | Prime Fresh Oil Mills`,
        body: `Dear ${params.businessName}, your order ${ref} has been dispatched from Prime Fresh Oil Mills.${noteSuffix} Track LR and transport details at ${trackUrl}.`,
      };
    case "order_delivered":
      return {
        subject: `Order Delivered — ${ref} | Prime Fresh Oil Mills`,
        body: `Dear ${params.businessName}, your order ${ref} has been marked Delivered. Thank you for doing business with Prime Fresh Oil Mills.${noteSuffix}`,
      };
    case "order_cancelled":
      return {
        subject: `Order Cancelled — ${ref} | Prime Fresh Oil Mills`,
        body: `Dear ${params.businessName}, order ${ref} has been marked Cancelled.${noteSuffix} Please reply or contact Prime Fresh Oil Mills if you would like to place a revised order.`,
      };
    case "enquiry_received":
      return {
        subject: `Bulk Enquiry Received — ${ref} | Prime Fresh Oil Mills`,
        body: `Dear ${params.businessName}, thank you for contacting Prime Fresh Oil Mills. We have received your enquiry ${ref}.${noteSuffix} Our Jaipur sales desk will email your pricing and quotation shortly.`,
      };
    case "account_welcome":
      return {
        subject: `Welcome to Prime Fresh Oil Mills — Account Verified`,
        body: `Dear ${params.businessName}, your Prime Fresh buyer account is now active. Sign in anytime using your email address and a one-time Email OTP to place bulk orders, review quotations, and track deliveries.${noteSuffix}`,
      };
    case "account_otp":
      return {
        subject: `Your Prime Fresh Verification Code | Prime Fresh Oil Mills`,
        body: `Dear ${params.businessName}, a verification OTP was requested for your Prime Fresh email account.${noteSuffix}`,
      };
  }
}

async function persistNotificationLog(
  record: CustomerNotificationRecord & {
    customerId: string | null;
    phoneNormalized?: string | undefined;
    emailNormalized?: string | undefined;
  },
): Promise<void> {
  const phoneNorm = record.phoneNormalized ?? normalizeNotificationPhone(record.recipient);
  const emailNorm =
    record.emailNormalized ??
    (record.recipient.includes("@") ? normalizeNotificationEmail(record.recipient) : "");
  if (isSupabaseConfigured()) {
    const sb = getSupabaseAdmin();
    const fullPayload = {
      id: record.id,
      order_id: record.orderId,
      order_number: record.orderNumber ?? "",
      customer_id: record.customerId,
      phone_normalized: phoneNorm,
      email_normalized: emailNorm,
      event_type: record.eventType,
      channel: record.channel,
      recipient: record.recipient,
      subject: record.subject,
      body: record.body,
      status: record.status,
      provider_name: record.providerName,
      error_message: record.errorMessage,
      is_read: Boolean(record.isRead ?? false),
      read_at: record.readAt ?? null,
      created_at: record.createdAt,
    };

    const { error } = await sb.from("customer_notifications").insert(fullPayload);
    if (!error) return;

    // Retry without Migration 009 `email_normalized` column if Migration 009 is not yet applied
    const { email_normalized: _omit, ...mig007Payload } = fullPayload;
    const { error: mig007Err } = await sb.from("customer_notifications").insert(mig007Payload);
    if (!mig007Err) return;

    // If Migration 007 columns are not yet applied on Supabase, retry legacy insert for non-in_app channels
    if (record.channel !== "in_app") {
      const { error: legacyErr } = await sb.from("customer_notifications").insert({
        id: record.id,
        order_id: record.orderId,
        customer_id: record.customerId,
        event_type: record.eventType,
        channel: record.channel,
        recipient: record.recipient,
        subject: record.subject,
        body: record.body,
        status: record.status,
        provider_name: record.providerName,
        error_message: record.errorMessage,
        created_at: record.createdAt,
      });
      if (!legacyErr) return;
    }

    // Gracefully fall back to workflow blob if table/columns missing or CHECK constraint predates Migration 009
    try {
      const blob = await readSbWorkflowFallback();
      const bucketKey = record.orderId || "__global__";
      const list = blob.notifications[bucketKey] ?? [];
      list.unshift({
        id: record.id,
        orderId: record.orderId,
        orderNumber: record.orderNumber ?? "",
        customerId: record.customerId,
        phoneNormalized: phoneNorm,
        emailNormalized: emailNorm,
        eventType: record.eventType,
        channel: record.channel,
        recipient: record.recipient,
        subject: record.subject,
        body: record.body,
        status: record.status,
        providerName: record.providerName,
        errorMessage: record.errorMessage,
        isRead: Boolean(record.isRead ?? false),
        readAt: record.readAt ?? null,
        createdAt: record.createdAt,
      });
      blob.notifications[bucketKey] = list.slice(0, 80);
      await writeSbWorkflowFallback(blob);
    } catch {
      // Never block business flow on notification log fallback
    }
    return;
  }

  try {
    await withB2BDb(async (db) => {
      await db.run(
        `INSERT INTO customer_notifications (
          id, order_id, order_number, customer_id, phone_normalized, email_normalized, event_type, channel, recipient,
          subject, body, status, provider_name, error_message, is_read, read_at, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          record.id,
          record.orderId,
          record.orderNumber ?? "",
          record.customerId,
          phoneNorm,
          emailNorm,
          record.eventType,
          record.channel,
          record.recipient,
          record.subject,
          record.body,
          record.status,
          record.providerName,
          record.errorMessage,
          record.isRead ? 1 : 0,
          record.readAt ?? null,
          record.createdAt,
        ],
      );
    });
  } catch {
    // Non-fatal if an older local SQLite table CHECK constraint rejects an extended event
  }
}

export async function listRecentNotificationDeliveryLogs(
  limit = 100,
): Promise<CustomerNotificationRecord[]> {
  if (isSupabaseConfigured()) {
    const sb = getSupabaseAdmin();
    const [tableRes, fallbackBlob] = await Promise.all([
      sb
        .from("customer_notifications")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(limit),
      readSbWorkflowFallback().catch(() => ({
        revisions: {},
        messages: {},
        notifications: {} as Record<string, CustomerNotificationRecord[]>,
        orderMeta: {},
      })),
    ]);

    const fromTable: CustomerNotificationRecord[] = (
      (tableRes.data ?? []) as Record<string, unknown>[]
    ).map((r) => ({
      id: String(r["id"]),
      orderId: (r["order_id"] as string | null) ?? null,
      eventType: String(r["event_type"]) as CustomerNotificationEvent,
      channel: String(r["channel"]) as NotificationChannel,
      recipient: String(r["recipient"] ?? ""),
      subject: String(r["subject"] ?? ""),
      body: String(r["body"] ?? ""),
      status: String(r["status"]) as "sent" | "skipped_not_configured" | "failed",
      providerName: String(r["provider_name"] ?? ""),
      errorMessage: String(r["error_message"] ?? ""),
      createdAt: String(r["created_at"] ?? ""),
    }));

    const seen = new Set(fromTable.map((x) => x.id));
    const fromFallback: CustomerNotificationRecord[] = [];
    for (const list of Object.values(fallbackBlob.notifications ?? {})) {
      if (!Array.isArray(list)) continue;
      for (const item of list) {
        if (item && typeof item.id === "string" && !seen.has(item.id)) {
          seen.add(item.id);
          fromFallback.push(item);
        }
      }
    }

    return [...fromTable, ...fromFallback]
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, limit);
  }

  return withB2BDb(async (db) => {
    const rows = await db.all<Record<string, unknown>>(
      "SELECT * FROM customer_notifications ORDER BY created_at DESC LIMIT ?",
      [limit],
    );
    return rows.map((r) => ({
      id: String(r["id"]),
      orderId: (r["order_id"] as string | null) ?? null,
      eventType: String(r["event_type"]) as CustomerNotificationEvent,
      channel: String(r["channel"]) as NotificationChannel,
      recipient: String(r["recipient"] ?? ""),
      subject: String(r["subject"] ?? ""),
      body: String(r["body"] ?? ""),
      status: String(r["status"]) as "sent" | "skipped_not_configured" | "failed",
      providerName: String(r["provider_name"] ?? ""),
      errorMessage: String(r["error_message"] ?? ""),
      createdAt: String(r["created_at"] ?? ""),
    }));
  });
}

/**
 * Dispatches Email-first customer notifications (In-App + Email) for every order lifecycle event.
 * Does NOT depend on SMS or WhatsApp for mandatory customer communications.
 * Always persists a real in-app notification for the website Notification Bell.
 * Never fabricates external delivery success: unconfigured email providers are logged honestly as `skipped_not_configured`.
 */
export async function dispatchCustomerLifecycleNotification(params: {
  orderId: string | null;
  customerId: string | null;
  orderNumber: string;
  businessName: string;
  phone: string;
  email: string;
  eventType: CustomerNotificationEvent;
  versionNumber?: number | undefined;
  totalPaise?: number | undefined;
  note?: string | undefined;
}): Promise<CustomerNotificationRecord[]> {
  const { subject, body } = buildNotificationCopy(params);
  const phoneNormalized = normalizeNotificationPhone(params.phone);
  const emailNormalized = normalizeNotificationEmail(params.email);
  const nowIso = new Date().toISOString();

  const results: CustomerNotificationRecord[] = [];

  // 1. Always persist a real, customer-scoped in-app notification for the website Notification Bell
  // Guard against duplicate in-app notifications when the same order event is processed more than once
  let duplicateInAppFound = false;
  if (params.orderId) {
    const dedupCutoffIso = new Date(Date.now() - 2 * 60_000).toISOString();
    try {
      if (isSupabaseConfigured()) {
        const sb = getSupabaseAdmin();
        const { data: existingDup } = await sb
          .from("customer_notifications")
          .select("id")
          .eq("order_id", params.orderId)
          .eq("event_type", params.eventType)
          .eq("channel", "in_app")
          .gte("created_at", dedupCutoffIso)
          .limit(1)
          .maybeSingle();
        if (existingDup?.id) duplicateInAppFound = true;
      } else {
        const dup = await withB2BDb(async (db) =>
          db.get<{ id: string }>(
            `SELECT id FROM customer_notifications
             WHERE order_id = ? AND event_type = ? AND channel = 'in_app' AND created_at >= ?
             LIMIT 1`,
            [params.orderId, params.eventType, dedupCutoffIso],
          ),
        );
        if (dup?.id) duplicateInAppFound = true;
      }
    } catch {
      // Non-blocking dedup check
    }
  }

  if (!duplicateInAppFound) {
    const inAppRecord: CustomerNotificationRecord = {
      id: crypto.randomUUID(),
      orderId: params.orderId,
      orderNumber: params.orderNumber,
      eventType: params.eventType,
      channel: "in_app",
      recipient: emailNormalized || params.phone || params.businessName,
      subject,
      body,
      status: "sent",
      providerName: "Prime Fresh Website",
      errorMessage: "",
      isRead: false,
      readAt: null,
      createdAt: nowIso,
    };
    await persistNotificationLog({
      ...inAppRecord,
      customerId: params.customerId,
      phoneNormalized,
      emailNormalized,
    });
    results.push(inAppRecord);
  }

  // 2. Dispatch external customer update strictly via Email (no SMS/WhatsApp dependency)
  const trackUrl = params.orderNumber
    ? formatPublicRouteUrl(`/track?ref=${encodeURIComponent(params.orderNumber)}`)
    : formatPublicRouteUrl("/track");
  const html = buildPrimeFreshEmailHtml({
    subject,
    body,
    ctaUrl: trackUrl,
    ctaLabel: params.orderNumber ? `Track ${params.orderNumber}` : "Open Prime Fresh",
  });

  const emailRes = await sendViaChannel({
    channel: "email",
    recipient: emailNormalized,
    subject,
    body,
    html,
  });
  const emailRecord: CustomerNotificationRecord = {
    id: crypto.randomUUID(),
    orderId: params.orderId,
    orderNumber: params.orderNumber,
    eventType: params.eventType,
    channel: "email",
    recipient: emailNormalized,
    subject,
    body,
    status: emailRes.status,
    providerName: emailRes.providerName,
    errorMessage: emailRes.errorMessage,
    isRead: false,
    readAt: null,
    createdAt: new Date().toISOString(),
  };
  await persistNotificationLog({
    ...emailRecord,
    customerId: params.customerId,
    phoneNormalized,
    emailNormalized,
  });
  results.push(emailRecord);

  return results;
}

function mapInAppNotificationRow(r: Record<string, unknown>): CustomerNotificationRecord {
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

/**
 * Lists strictly scoped in-app notifications belonging ONLY to the verified customerId, emailNormalized, and/or phoneNormalized.
 * Never returns another customer's notifications and never returns fabricated data.
 */
export async function listCustomerInAppNotifications(scope: {
  customerId?: string | undefined;
  phoneNormalized?: string | undefined;
  emailNormalized?: string | undefined;
  limit?: number | undefined;
}): Promise<{ notifications: CustomerNotificationRecord[]; unreadCount: number }> {
  const customerId = scope.customerId?.trim() || "";
  const phoneNormalized = normalizeNotificationPhone(scope.phoneNormalized);
  const emailNormalized = normalizeNotificationEmail(scope.emailNormalized);
  const limit = Math.min(Math.max(scope.limit ?? 40, 1), 100);

  if (!customerId && !phoneNormalized && !emailNormalized) {
    return { notifications: [], unreadCount: 0 };
  }

  if (isSupabaseConfigured()) {
    const sb = getSupabaseAdmin();
    const collected: CustomerNotificationRecord[] = [];
    const seen = new Set<string>();

    // Query customer_notifications table (if Migration 007/009 is applied)
    const tableQueries: Promise<Record<string, unknown>[]>[] = [];
    if (customerId) {
      tableQueries.push(
        Promise.resolve(
          sb
            .from("customer_notifications")
            .select("*")
            .eq("channel", "in_app")
            .eq("customer_id", customerId)
            .order("created_at", { ascending: false })
            .limit(limit),
        ).then((r) => (r.error ? [] : ((r.data ?? []) as Record<string, unknown>[]))),
      );
    }
    if (emailNormalized) {
      tableQueries.push(
        Promise.resolve(
          sb
            .from("customer_notifications")
            .select("*")
            .eq("channel", "in_app")
            .eq("email_normalized", emailNormalized)
            .order("created_at", { ascending: false })
            .limit(limit),
        ).then((r) => (r.error ? [] : ((r.data ?? []) as Record<string, unknown>[]))),
      );
    }
    if (phoneNormalized) {
      tableQueries.push(
        Promise.resolve(
          sb
            .from("customer_notifications")
            .select("*")
            .eq("channel", "in_app")
            .eq("phone_normalized", phoneNormalized)
            .order("created_at", { ascending: false })
            .limit(limit),
        ).then((r) => (r.error ? [] : ((r.data ?? []) as Record<string, unknown>[]))),
      );
    }

    const [tableBatches, fallbackBlob] = await Promise.all([
      Promise.all(tableQueries),
      readSbWorkflowFallback().catch(() => ({
        revisions: {},
        messages: {},
        notifications: {} as Record<string, StoredFallbackNotification[]>,
        orderMeta: {},
      })),
    ]);

    for (const batch of tableBatches) {
      for (const row of batch) {
        const mapped = mapInAppNotificationRow(row);
        if (!seen.has(mapped.id)) {
          seen.add(mapped.id);
          collected.push(mapped);
        }
      }
    }

    // Also include matching in-app notifications from fallback blob (pre-Migration 007/009 compatibility)
    for (const list of Object.values(fallbackBlob.notifications ?? {})) {
      if (!Array.isArray(list)) continue;
      for (const item of list) {
        if (!item || item.channel !== "in_app" || seen.has(item.id)) continue;
        const matchesCustomer = Boolean(customerId && item.customerId === customerId);
        const matchesEmail = Boolean(
          emailNormalized &&
            (item.emailNormalized === emailNormalized ||
              normalizeNotificationEmail(item.recipient) === emailNormalized),
        );
        const matchesPhone = Boolean(
          phoneNormalized &&
            (item.phoneNormalized === phoneNormalized ||
              normalizeNotificationPhone(item.recipient) === phoneNormalized),
        );
        if (!matchesCustomer && !matchesEmail && !matchesPhone) continue;
        seen.add(item.id);
        collected.push({
          id: item.id,
          orderId: item.orderId ?? null,
          orderNumber: item.orderNumber ?? "",
          eventType: item.eventType,
          channel: item.channel,
          recipient: item.recipient,
          subject: item.subject,
          body: item.body,
          status: item.status,
          providerName: item.providerName,
          errorMessage: item.errorMessage,
          isRead: Boolean(item.isRead),
          readAt: item.readAt ?? null,
          createdAt: item.createdAt,
        });
      }
    }

    collected.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    const sliced = collected.slice(0, limit);
    const unreadCount = sliced.filter((n) => !n.isRead).length;
    return { notifications: sliced, unreadCount };
  }

  return withB2BDb(async (db) => {
    const clauses: string[] = [];
    const args: (string | number)[] = [];
    if (customerId) {
      clauses.push("customer_id = ?");
      args.push(customerId);
    }
    if (emailNormalized) {
      clauses.push("email_normalized = ?");
      args.push(emailNormalized);
    }
    if (phoneNormalized) {
      clauses.push("phone_normalized = ?");
      args.push(phoneNormalized);
    }
    args.push(limit);
    const rows = await db.all<Record<string, unknown>>(
      `SELECT * FROM customer_notifications
       WHERE channel = 'in_app' AND (${clauses.join(" OR ")})
       ORDER BY created_at DESC LIMIT ?`,
      args,
    );
    const notifications = rows.map(mapInAppNotificationRow);
    const unreadCount = notifications.filter((n) => !n.isRead).length;
    return { notifications, unreadCount };
  });
}

/**
 * Marks one or all unread in-app notifications belonging strictly to the verified customer/guest as read.
 */
export async function markCustomerInAppNotificationsRead(scope: {
  customerId?: string | undefined;
  phoneNormalized?: string | undefined;
  emailNormalized?: string | undefined;
  notificationId?: string | undefined;
}): Promise<{ updated: number }> {
  const customerId = scope.customerId?.trim() || "";
  const phoneNormalized = normalizeNotificationPhone(scope.phoneNormalized);
  const emailNormalized = normalizeNotificationEmail(scope.emailNormalized);
  const notificationId = scope.notificationId?.trim() || "";
  const nowIso = new Date().toISOString();

  if (!customerId && !phoneNormalized && !emailNormalized) {
    return { updated: 0 };
  }

  if (isSupabaseConfigured()) {
    const sb = getSupabaseAdmin();
    let updated = 0;

    if (customerId) {
      let q = sb
        .from("customer_notifications")
        .update({ is_read: true, read_at: nowIso })
        .eq("channel", "in_app")
        .eq("customer_id", customerId)
        .eq("is_read", false);
      if (notificationId) q = q.eq("id", notificationId);
      const { data, error } = await q.select("id");
      if (!error && Array.isArray(data)) updated += data.length;
    }

    if (emailNormalized) {
      let q = sb
        .from("customer_notifications")
        .update({ is_read: true, read_at: nowIso })
        .eq("channel", "in_app")
        .eq("email_normalized", emailNormalized)
        .eq("is_read", false);
      if (notificationId) q = q.eq("id", notificationId);
      const { data, error } = await q.select("id");
      if (!error && Array.isArray(data)) updated += data.length;
    }

    if (phoneNormalized) {
      let q = sb
        .from("customer_notifications")
        .update({ is_read: true, read_at: nowIso })
        .eq("channel", "in_app")
        .eq("phone_normalized", phoneNormalized)
        .eq("is_read", false);
      if (notificationId) q = q.eq("id", notificationId);
      const { data, error } = await q.select("id");
      if (!error && Array.isArray(data)) updated += data.length;
    }

    // Also update fallback blob if any matching notifications live there
    try {
      const blob = await readSbWorkflowFallback();
      let blobChanged = false;
      for (const list of Object.values(blob.notifications ?? {})) {
        if (!Array.isArray(list)) continue;
        for (const item of list) {
          if (!item || item.channel !== "in_app" || item.isRead) continue;
          if (notificationId && item.id !== notificationId) continue;
          const matchesCustomer = Boolean(customerId && item.customerId === customerId);
          const matchesEmail = Boolean(
            emailNormalized &&
              (item.emailNormalized === emailNormalized ||
                normalizeNotificationEmail(item.recipient) === emailNormalized),
          );
          const matchesPhone = Boolean(
            phoneNormalized &&
              (item.phoneNormalized === phoneNormalized ||
                normalizeNotificationPhone(item.recipient) === phoneNormalized),
          );
          if (!matchesCustomer && !matchesEmail && !matchesPhone) continue;
          item.isRead = true;
          item.readAt = nowIso;
          blobChanged = true;
          updated += 1;
        }
      }
      if (blobChanged) {
        await writeSbWorkflowFallback(blob);
      }
    } catch {
      // Non-fatal
    }

    return { updated };
  }

  return withB2BDb(async (db) => {
    const clauses: string[] = [];
    const args: (string | number)[] = [nowIso];
    if (customerId) {
      clauses.push("customer_id = ?");
      args.push(customerId);
    }
    if (emailNormalized) {
      clauses.push("email_normalized = ?");
      args.push(emailNormalized);
    }
    if (phoneNormalized) {
      clauses.push("phone_normalized = ?");
      args.push(phoneNormalized);
    }
    let idClause = "";
    if (notificationId) {
      idClause = " AND id = ?";
      args.push(notificationId);
    }
    const res = await db.run(
      `UPDATE customer_notifications
       SET is_read = 1, read_at = ?
       WHERE channel = 'in_app' AND is_read = 0 AND (${clauses.join(" OR ")})${idClause}`,
      args,
    );
    return { updated: Number(res.changes ?? 0) };
  });
}

/**
 * Attempts real Email OTP delivery (NO SMS/WhatsApp dependency). Returns exact honest email delivery outcome
 * and logs a redacted audit entry (never storing plaintext OTP).
 */
export async function dispatchOtpMessage(params: {
  phone?: string | undefined;
  email?: string | undefined;
  otp: string;
  purpose: "track_order" | "link_account" | "buyer_login" | "buyer_signup";
  orderNumber?: string | undefined;
  businessName?: string | undefined;
}): Promise<{
  deliveredAny: boolean;
  channels: {
    channel: "email";
    status: "sent" | "skipped_not_configured" | "failed";
    providerName: string;
    errorMessage: string;
  }[];
}> {
  const recipientEmail = normalizeNotificationEmail(params.email);
  const subject =
    params.purpose === "buyer_signup"
      ? "Verify Your Email to Create Your Prime Fresh Account"
      : params.purpose === "buyer_login"
        ? "Your Prime Fresh Sign-In OTP Code"
        : params.purpose === "link_account"
          ? "Verify Your Email to Link Guest Orders | Prime Fresh"
          : `Order Tracking OTP — ${params.orderNumber || "Prime Fresh Order"}`;

  const intro =
    params.purpose === "buyer_signup"
      ? `Use the 6-digit verification code below to verify your email address and create your Prime Fresh buyer account.`
      : params.purpose === "buyer_login"
        ? `Use the 6-digit login code below to sign in to your Prime Fresh buyer account.`
        : params.purpose === "link_account"
          ? `Use the 6-digit verification code below to securely link your previous guest orders to your Prime Fresh buyer account.`
          : `Use the 6-digit verification code below to securely view and track order ${params.orderNumber || "details"}.`;

  const body = `${intro}\n\nVerification Code: ${params.otp}\n\nThis code expires in 10 minutes. If you did not request this code, please ignore this email and never share it with anyone.`;
  const html = buildPrimeFreshEmailHtml({
    subject,
    body: intro,
    otpCode: params.otp,
  });

  const res = await sendViaChannel({
    channel: "email",
    recipient: recipientEmail,
    subject,
    body,
    html,
  });

  // Log OTP email attempt with OTP redacted so audit trail shows delivery without exposing secrets
  await persistNotificationLog({
    id: crypto.randomUUID(),
    orderId: null,
    orderNumber: params.orderNumber ?? "",
    customerId: null,
    phoneNormalized: normalizeNotificationPhone(params.phone),
    emailNormalized: recipientEmail,
    eventType: "account_otp",
    channel: "email",
    recipient: recipientEmail,
    subject,
    body: `${intro} (OTP redacted for security)`,
    status: res.status,
    providerName: res.providerName,
    errorMessage: res.errorMessage,
    isRead: true,
    readAt: new Date().toISOString(),
    createdAt: new Date().toISOString(),
  });

  return {
    deliveredAny: res.status === "sent",
    channels: [{ channel: "email", ...res }],
  };
}

/**
 * Sends a standalone customer confirmation email for enquiries, standalone quotations, or buyer account welcome.
 */
export async function dispatchCustomerAccountEmail(params: {
  customerId: string | null;
  businessName: string;
  email: string;
  phone?: string | undefined;
  eventType: "account_welcome" | "enquiry_received" | "quotation_sent";
  referenceCode?: string | undefined;
  totalPaise?: number | undefined;
  note?: string | undefined;
}): Promise<CustomerNotificationRecord[]> {
  return dispatchCustomerLifecycleNotification({
    orderId: null,
    customerId: params.customerId,
    orderNumber: params.referenceCode ?? "",
    businessName: params.businessName,
    phone: params.phone ?? "",
    email: params.email,
    eventType: params.eventType,
    totalPaise: params.totalPaise,
    note: params.note,
  });
}

/**
 * Alerts the factory owner / admin desk via Email when a new website order or bulk quotation
 * enquiry arrives. Does NOT depend on WhatsApp or SMS. Never fabricates delivery success.
 */
export async function dispatchAdminNewActivityAlert(params: {
  kind: "new_order" | "new_enquiry";
  referenceCode: string;
  companyName: string;
  contactName: string;
  phone: string;
  summary: string;
  notifyEmail?: string | undefined;
  notifyWhatsapp?: string | undefined;
}): Promise<{
  deliveredAny: boolean;
  emailDelivered: boolean;
  whatsappDelivered: boolean;
}> {
  const subject =
    params.kind === "new_order"
      ? `New Bulk Order ${params.referenceCode} — ${params.companyName}`
      : `New Bulk Quote Request ${params.referenceCode} — ${params.companyName}`;
  const adminUrl = formatPublicRouteUrl("/admin");
  const body =
    `${subject}\n` +
    `Contact: ${params.contactName} (${params.phone})\n` +
    `Details: ${params.summary}\n` +
    `Review and respond inside Prime Fresh Admin (${adminUrl}).`;

  let emailDelivered = false;
  const targetEmail = (params.notifyEmail || readEnv("ADMIN_ALERT_EMAIL")).trim();
  if (targetEmail) {
    try {
      const res = await sendViaChannel({
        channel: "email",
        recipient: targetEmail,
        subject,
        body,
        html: buildPrimeFreshEmailHtml({
          subject,
          body,
          ctaUrl: adminUrl,
          ctaLabel: "Open Prime Fresh Admin",
        }),
      });
      emailDelivered = res.status === "sent";
    } catch {
      emailDelivered = false;
    }
  }

  return {
    deliveredAny: emailDelivered,
    emailDelivered,
    whatsappDelivered: false,
  };
}
