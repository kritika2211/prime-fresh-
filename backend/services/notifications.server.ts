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
  const emailFrom = readEnv("EMAIL_FROM");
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

type FallbackWorkflowBlob = {
  revisions: Record<string, unknown[]>;
  messages: Record<string, unknown[]>;
  notifications: Record<string, CustomerNotificationRecord[]>;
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
      errorMessage: `Customer has no ${params.channel} contact configured.`,
    };
  }

  if (params.channel === "whatsapp") {
    if (!statusInfo.whatsapp.configured) {
      return {
        status: "skipped_not_configured",
        providerName: "Not configured",
        errorMessage: `WhatsApp provider not configured (${statusInfo.whatsapp.missingEnvVars.join(", ")}).`,
      };
    }
    const waUrl = readEnv("WHATSAPP_API_URL");
    const waToken = readEnv("WHATSAPP_API_TOKEN");
    const waPhoneId = readEnv("WHATSAPP_PHONE_NUMBER_ID");
    const digits = params.recipient.replace(/\D/g, "");
    const e164 = digits.length === 10 ? `91${digits}` : digits;
    try {
      const endpoint =
        waUrl || `https://graph.facebook.com/v20.0/${encodeURIComponent(waPhoneId)}/messages`;
      const payload = waUrl
        ? { to: e164, message: params.body, subject: params.subject }
        : {
            messaging_product: "whatsapp",
            to: e164,
            type: "text",
            text: { body: params.body },
          };
      const res = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${waToken}`,
        },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const errText = await res.text().catch(() => res.statusText);
        return {
          status: "failed",
          providerName: statusInfo.whatsapp.provider,
          errorMessage: `HTTP ${res.status}: ${errText.slice(0, 200)}`,
        };
      }
      return { status: "sent", providerName: statusInfo.whatsapp.provider, errorMessage: "" };
    } catch (err) {
      return {
        status: "failed",
        providerName: statusInfo.whatsapp.provider,
        errorMessage: err instanceof Error ? err.message : "WhatsApp delivery failed.",
      };
    }
  }

  if (params.channel === "sms") {
    if (!statusInfo.sms.configured) {
      return {
        status: "skipped_not_configured",
        providerName: "Not configured",
        errorMessage: `SMS provider not configured (${statusInfo.sms.missingEnvVars.join(", ")}).`,
      };
    }
    const smsUrl = readEnv("SMS_API_URL");
    const smsKey = readEnv("SMS_API_KEY");
    const digits = params.recipient.replace(/\D/g, "");
    const e164 = digits.length === 10 ? `91${digits}` : digits;
    try {
      const res = await fetch(smsUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${smsKey}`,
          "x-api-key": smsKey,
        },
        body: JSON.stringify({ to: e164, message: params.body }),
      });
      if (!res.ok) {
        const errText = await res.text().catch(() => res.statusText);
        return {
          status: "failed",
          providerName: statusInfo.sms.provider,
          errorMessage: `HTTP ${res.status}: ${errText.slice(0, 200)}`,
        };
      }
      return { status: "sent", providerName: statusInfo.sms.provider, errorMessage: "" };
    } catch (err) {
      return {
        status: "failed",
        providerName: statusInfo.sms.provider,
        errorMessage: err instanceof Error ? err.message : "SMS delivery failed.",
      };
    }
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
  const emailFrom = readEnv("EMAIL_FROM");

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
        body: `Dear ${params.businessName}, we have received your bulk order request ${ref}. Our Jaipur mill desk will review availability, packaging, GST and transport and share a formal quotation. Track anytime at ${trackHomeUrl} with reference ${ref}.`,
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
    case "changes_requested":
      return {
        subject: `Quotation Change Request Logged — ${ref} | Prime Fresh Oil Mills`,
        body: `Dear ${params.businessName}, we received your change request on quotation${vLabel} for order ${ref}. Our team will review and issue an updated quotation.${noteSuffix}`,
      };
    case "order_confirmed":
      return {
        subject: `Order Confirmed — ${ref} | Prime Fresh Oil Mills`,
        body: `Dear ${params.businessName}, your order ${ref}${totalStr} is now Confirmed. Our mill team will proceed with scheduling and keep you updated on dispatch.`,
      };
    case "payment_received":
      return {
        subject: `Payment Received — ${ref} | Prime Fresh Oil Mills`,
        body: `Dear ${params.businessName}, we have recorded your payment${totalStr} for order ${ref}. Thank you for your prompt settlement.${noteSuffix}`,
      };
    case "processing_started":
      return {
        subject: `Order Processing Started — ${ref} | Prime Fresh Oil Mills`,
        body: `Dear ${params.businessName}, your confirmed order ${ref} is now being processed and packed at Prime Fresh Oil Mills, Jaipur.`,
      };
    case "order_dispatched":
      return {
        subject: `Order Dispatched — ${ref} | Prime Fresh Oil Mills`,
        body: `Dear ${params.businessName}, your order ${ref} has been dispatched from Prime Fresh Oil Mills.${noteSuffix} Track LR and transport details at ${trackUrl}.`,
      };
    case "order_delivered":
      return {
        subject: `Order Delivered — ${ref} | Prime Fresh Oil Mills`,
        body: `Dear ${params.businessName}, your order ${ref} has been marked Delivered. Thank you for doing business with Prime Fresh Oil Mills.`,
      };
    case "order_cancelled":
      return {
        subject: `Order Cancelled — ${ref} | Prime Fresh Oil Mills`,
        body: `Dear ${params.businessName}, order ${ref} has been marked Cancelled.${noteSuffix} Please contact Prime Fresh Oil Mills if you would like to place a revised order.`,
      };
  }
}

async function persistNotificationLog(
  record: CustomerNotificationRecord & { customerId: string | null },
): Promise<void> {
  if (isSupabaseConfigured()) {
    const sb = getSupabaseAdmin();
    const { error } = await sb.from("customer_notifications").insert({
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
    if (!error) return;
    // Gracefully fall back to workflow blob if table missing or CHECK constraint predates new events
    try {
      const blob = await readSbWorkflowFallback();
      const bucketKey = record.orderId || "__global__";
      const list = blob.notifications[bucketKey] ?? [];
      list.unshift({
        id: record.id,
        orderId: record.orderId,
        eventType: record.eventType,
        channel: record.channel,
        recipient: record.recipient,
        subject: record.subject,
        body: record.body,
        status: record.status,
        providerName: record.providerName,
        errorMessage: record.errorMessage,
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
          id, order_id, customer_id, event_type, channel, recipient, subject, body,
          status, provider_name, error_message, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          record.id,
          record.orderId,
          record.customerId,
          record.eventType,
          record.channel,
          record.recipient,
          record.subject,
          record.body,
          record.status,
          record.providerName,
          record.errorMessage,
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
 * Dispatches multi-channel customer notifications (WhatsApp, SMS, Email) for an order lifecycle event.
 * Never fabricates delivery success: unconfigured providers are logged honestly as `skipped_not_configured`.
 */
export async function dispatchCustomerLifecycleNotification(params: {
  orderId: string;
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
  const targets: { channel: NotificationChannel; recipient: string }[] = [
    { channel: "whatsapp", recipient: params.phone },
    { channel: "sms", recipient: params.phone },
  ];
  if (params.email.trim()) {
    targets.push({ channel: "email", recipient: params.email.trim() });
  }

  const results: CustomerNotificationRecord[] = [];
  for (const target of targets) {
    const res = await sendViaChannel({
      channel: target.channel,
      recipient: target.recipient,
      subject,
      body,
    });
    const record: CustomerNotificationRecord = {
      id: crypto.randomUUID(),
      orderId: params.orderId,
      eventType: params.eventType,
      channel: target.channel,
      recipient: target.recipient,
      subject,
      body,
      status: res.status,
      providerName: res.providerName,
      errorMessage: res.errorMessage,
      createdAt: new Date().toISOString(),
    };
    await persistNotificationLog({ ...record, customerId: params.customerId });
    results.push(record);
  }
  return results;
}

/**
 * Attempts real OTP delivery via SMS and WhatsApp. Returns exact honest channel outcomes.
 */
export async function dispatchOtpMessage(params: {
  phone: string;
  otp: string;
  purpose: "track_order" | "link_account";
  orderNumber?: string;
}): Promise<{
  deliveredAny: boolean;
  channels: {
    channel: "sms" | "whatsapp";
    status: "sent" | "skipped_not_configured" | "failed";
    providerName: string;
    errorMessage: string;
  }[];
}> {
  const body =
    params.purpose === "link_account"
      ? `Prime Fresh Oil Mills verification code: ${params.otp}. Use this code to link your previous guest orders to your buyer account. Valid for 10 minutes.`
      : `Prime Fresh Oil Mills order tracking OTP for ${params.orderNumber || "your order"}: ${params.otp}. Valid for 10 minutes. Do not share this code.`;

  const channels: ("sms" | "whatsapp")[] = ["sms", "whatsapp"];
  const outcomes: {
    channel: "sms" | "whatsapp";
    status: "sent" | "skipped_not_configured" | "failed";
    providerName: string;
    errorMessage: string;
  }[] = [];

  for (const ch of channels) {
    const res = await sendViaChannel({
      channel: ch,
      recipient: params.phone,
      subject: "Prime Fresh Verification OTP",
      body,
    });
    outcomes.push({ channel: ch, ...res });
  }

  return {
    deliveredAny: outcomes.some((o) => o.status === "sent"),
    channels: outcomes,
  };
}

/**
 * Alerts the factory owner / admin desk via configured Email and/or WhatsApp when a new
 * website order or bulk quotation enquiry arrives. Never fabricates delivery success and
 * never throws to disrupt a buyer submission.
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
  const body =
    `${subject}\n` +
    `Contact: ${params.contactName} (${params.phone})\n` +
    `Details: ${params.summary}\n` +
    `Review and respond inside Prime Fresh Admin (${formatPublicRouteUrl("/admin")}).`;

  let emailDelivered = false;
  let whatsappDelivered = false;

  const targetEmail = (params.notifyEmail || readEnv("ADMIN_ALERT_EMAIL")).trim();
  if (targetEmail) {
    try {
      const res = await sendViaChannel({
        channel: "email",
        recipient: targetEmail,
        subject,
        body,
      });
      emailDelivered = res.status === "sent";
    } catch {
      emailDelivered = false;
    }
  }

  const targetWa = (params.notifyWhatsapp || readEnv("ADMIN_ALERT_WHATSAPP")).trim();
  if (targetWa) {
    try {
      const res = await sendViaChannel({
        channel: "whatsapp",
        recipient: targetWa,
        subject,
        body,
      });
      whatsappDelivered = res.status === "sent";
    } catch {
      whatsappDelivered = false;
    }
  }

  return {
    deliveredAny: emailDelivered || whatsappDelivered,
    emailDelivered,
    whatsappDelivered,
  };
}
