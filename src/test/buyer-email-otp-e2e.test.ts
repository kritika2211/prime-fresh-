// @vitest-environment node
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { closeAllDbConnections } from "@backend/config/sqlite-driver.server";
import { withB2BDb } from "@backend/config/database.server";
import {
  bootstrapSuperAdmin,
  getStaffByToken,
  signInStaff,
} from "@backend/middlewares/auth.middleware";
import {
  getPublicSiteData,
  reviewAdminOrder,
  saveAdminDispatch,
  updateAdminOrder,
} from "@backend/services/b2b-store.server";
import {
  customerSignOut,
  getCurrentCustomer,
  getMyCustomerNotifications,
  listMyOrders,
  requestBuyerAuthOtp,
  respondMyOrderQuotation,
  submitPublicBulkOrder,
  verifyBuyerLoginOtp,
  verifyBuyerSignUpOtp,
} from "@backend/services/customer-portal.server";
import { listRecentNotificationDeliveryLogs } from "@backend/services/notifications.server";
import { sendOrderQuotationRevision } from "@backend/services/order-workflow.server";

const tempDir = mkdtempSync(join(tmpdir(), "prime-fresh-email-otp-e2e-"));
const dbPath = join(tempDir, "test-email-otp.sqlite");

const sentEmails: { to: string; subject: string; text: string; html: string }[] = [];
const originalFetch = globalThis.fetch;

beforeAll(() => {
  process.env["PRIME_FRESH_DB_PATH"] = dbPath;
  process.env["EMAIL_FROM"] = "orders@primefreshoilmill.com";
  process.env["RESEND_API_KEY"] = "re_test_prime_fresh_123";

  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes("api.resend.com/emails")) {
        const payload = JSON.parse(String(init?.body ?? "{}")) as {
          to?: string | string[];
          subject?: string;
          text?: string;
          html?: string;
        };
        const toAddr = Array.isArray(payload.to) ? payload.to[0] ?? "" : payload.to ?? "";
        sentEmails.push({
          to: toAddr,
          subject: payload.subject ?? "",
          text: payload.text ?? "",
          html: payload.html ?? "",
        });
        return new Response(JSON.stringify({ id: `re_msg_${sentEmails.length}` }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      return originalFetch(input, init);
    }),
  );
});

afterAll(async () => {
  vi.unstubAllGlobals();
  await closeAllDbConnections();
  delete process.env["PRIME_FRESH_DB_PATH"];
  delete process.env["EMAIL_FROM"];
  delete process.env["RESEND_API_KEY"];
  rmSync(tempDir, { recursive: true, force: true });
});

function extractOtpFromLastEmail(recipient: string): string {
  const match = [...sentEmails]
    .reverse()
    .find((m) => m.to.toLowerCase() === recipient.toLowerCase() && /\b\d{6}\b/.test(m.text));
  if (!match) throw new Error(`No OTP email found for ${recipient}`);
  const code = match.text.match(/\b(\d{6})\b/)?.[1];
  if (!code) throw new Error(`Could not extract 6-digit OTP from email to ${recipient}`);
  return code;
}

describe("Email-First Customer Communication & Complete Buyer Email OTP Auth E2E", () => {
  it("runs full journey: signup OTP (wrong/expired/reused checks) -> guest order linking -> order -> email confirmations -> quotation -> payment -> dispatch -> logout -> login OTP -> strict isolation", async () => {
    // 1. Admin setup & separate admin session
    await bootstrapSuperAdmin({
      fullName: "Factory Owner",
      email: "owner@primefresh.test",
      phone: "+91 90572 92529",
      password: "OwnerSecurePassword#2026",
    });
    const adminLogin = await signInStaff({
      email: "owner@primefresh.test",
      password: "OwnerSecurePassword#2026",
    });
    const admin = adminLogin.principal;
    expect(admin.email).toBe("owner@primefresh.test");

    const site = await getPublicSiteData();
    const oil = site.products.find((p) => p.name === "Yellow Mustard Oil")!;
    expect(oil).toBeTruthy();

    const buyerAEmail = "buyer.a@jaipurfoods.test";
    const buyerBEmail = "buyer.b@rivaltraders.test";

    // 2. Guest places an order BEFORE creating an account -> receives order_received email
    const guestOrder = await submitPublicBulkOrder({
      requestId: "req-guest-pre-signup-001",
      businessName: "Jaipur Foods Pvt Ltd",
      contactPerson: "Aarav Mehta",
      phone: "9829011122",
      email: buyerAEmail,
      gstin: "",
      deliveryLocation: "Jaipur, Rajasthan",
      deliveryAddress: "Plot 12, VKI Industrial Area, Jaipur, Rajasthan",
      billingAddress: "Plot 12, VKI Industrial Area, Jaipur, Rajasthan",
      notes: "",
      createAccountPassword: "",
      websiteHoneypot: "",
      items: [
        {
          productId: oil.id,
          productName: oil.name,
          quantity: 120,
          unit: "litres",
          packaging: "15L Tin",
        },
      ],
    });
    expect(guestOrder.orderNumber).toMatch(/^PF-ORD-/);
    expect(
      sentEmails.some(
        (m) => m.to === buyerAEmail && m.subject.toLowerCase().includes("order"),
      ),
    ).toBe(true);

    // 3. New buyer requests signup Email OTP
    const signupOtpReq = await requestBuyerAuthOtp({
      email: buyerAEmail,
      mode: "signup",
    });
    expect(signupOtpReq.deliveredViaProvider).toBe(true);
    expect(signupOtpReq.channels.every((c) => c.channel === "email" && c.status === "sent")).toBe(
      true,
    );
    const signupOtp = extractOtpFromLastEmail(buyerAEmail);

    // 3a. Wrong OTP must be rejected
    await expect(
      verifyBuyerSignUpOtp(
        {
          email: buyerAEmail,
          otp: signupOtp === "000000" ? "111111" : "000000",
          businessName: "Jaipur Foods Pvt Ltd",
          contactPerson: "Aarav Mehta",
          phone: "9829011122",
          gstin: "",
        },
        { setSessionCookie: false },
      ),
    ).rejects.toThrow();

    // 3b. Expired OTP must be rejected
    await withB2BDb(async (db) => {
      await db.run(
        "UPDATE guest_otp_challenges SET expires_at = ? WHERE email_normalized = ? AND purpose = 'buyer_signup'",
        [new Date(Date.now() - 60_000).toISOString(), buyerAEmail],
      );
    });
    await expect(
      verifyBuyerSignUpOtp(
        {
          email: buyerAEmail,
          otp: signupOtp,
          businessName: "Jaipur Foods Pvt Ltd",
          contactPerson: "Aarav Mehta",
          phone: "9829011122",
          gstin: "",
        },
        { setSessionCookie: false },
      ),
    ).rejects.toThrow();

    // 3c. Fresh OTP creates account & auto-links the prior guest order
    await requestBuyerAuthOtp({ email: buyerAEmail, mode: "signup" });
    const freshSignupOtp = extractOtpFromLastEmail(buyerAEmail);
    const signupRes = await verifyBuyerSignUpOtp(
      {
        email: buyerAEmail,
        otp: freshSignupOtp,
        businessName: "Jaipur Foods Pvt Ltd",
        contactPerson: "Aarav Mehta",
        phone: "9829011122",
        gstin: "",
      },
      { setSessionCookie: false },
    );
    expect(signupRes.customer.email).toBe(buyerAEmail);
    expect(signupRes.linkedGuestOrdersCount).toBe(1);
    expect(signupRes.linkedOrderNumbers).toContain(guestOrder.orderNumber);

    // 3d. Reusing the already-consumed signup OTP must fail
    await expect(
      verifyBuyerSignUpOtp(
        {
          email: buyerAEmail,
          otp: freshSignupOtp,
          businessName: "Jaipur Foods Pvt Ltd",
          contactPerson: "Aarav Mehta",
          phone: "9829011122",
          gstin: "",
        },
        { setSessionCookie: false },
      ),
    ).rejects.toThrow();

    // 4. Admin/Buyer separation: buyer token MUST NOT authenticate as admin
    const adminFromBuyerToken = await getStaffByToken(signupRes.token);
    expect(adminFromBuyerToken).toBeNull();

    // 5. Logged-in buyer places a new order -> receives order_received email
    const buyerOrder = await submitPublicBulkOrder(
      {
        requestId: "req-buyer-a-order-002",
        businessName: "Jaipur Foods Pvt Ltd",
        contactPerson: "Aarav Mehta",
        phone: "9829011122",
        email: buyerAEmail,
        gstin: "",
        deliveryLocation: "Jaipur, Rajasthan",
        deliveryAddress: "Plot 12, VKI Industrial Area, Jaipur, Rajasthan",
        billingAddress: "Plot 12, VKI Industrial Area, Jaipur, Rajasthan",
        notes: "",
        createAccountPassword: "",
        websiteHoneypot: "",
        items: [
          {
            productId: oil.id,
            productName: oil.name,
            quantity: 200,
            unit: "litres",
            packaging: "15L Tin",
          },
        ],
      },
      { explicitToken: signupRes.token, setSessionCookie: false },
    );
    expect(buyerOrder.orderNumber).toMatch(/^PF-ORD-/);

    // 6. Admin accepts order -> sends quotation -> buyer accepts -> payment -> dispatch -> delivered
    await reviewAdminOrder(admin, buyerOrder.orderId, "Accepted");

    await sendOrderQuotationRevision(admin, {
      orderId: buyerOrder.orderId,
      items: [
        {
          productId: oil.id,
          productName: oil.name,
          packaging: "15L Tin",
          quantity: 200,
          unit: "litres",
          unitPricePaise: 24_000,
          gstRateBps: 500,
        },
      ],
      packagingPaise: 50_000,
      freightPaise: 100_000,
      otherChargesPaise: 0,
      discountPaise: 0,
      paymentTerms: "50% advance, 50% on dispatch",
      notes: "Confirmed Jaipur mill rate",
    });

    await respondMyOrderQuotation(
      {
        orderId: buyerOrder.orderId,
        versionNumber: 1,
        decision: "accept",
        note: "Approved rate",
      },
      signupRes.token,
    );

    await updateAdminOrder(admin, {
      id: buyerOrder.orderId,
      status: "Processing",
      paymentStatus: "Paid",
      paidPaise: 5_190_000,
    });

    await saveAdminDispatch(admin, {
      orderId: buyerOrder.orderId,
      warehouse: "Jaipur Main Mill",
      transporterName: "Rajasthan Freight Carriers",
      vehicleNumber: "RJ 14 GA 4421",
      lrNumber: "LR-2026-991",
      dispatchDate: "2026-12-19",
      status: "In Transit",
      deliveryNotes: "Dispatched from Jaipur Mill",
      documentUrl: "",
    });

    await updateAdminOrder(admin, {
      id: buyerOrder.orderId,
      status: "Delivered",
    });

    // Verify all lifecycle emails were delivered strictly via email (no SMS/WhatsApp required)
    const deliveryLogs = await listRecentNotificationDeliveryLogs(50);
    const buyerAEmailEvents = new Set(
      deliveryLogs
        .filter((l) => l.channel === "email" && l.recipient === buyerAEmail && l.status === "sent")
        .map((l) => l.eventType),
    );
    expect(buyerAEmailEvents.has("account_otp")).toBe(true);
    expect(buyerAEmailEvents.has("account_welcome")).toBe(true);
    expect(buyerAEmailEvents.has("order_received")).toBe(true);
    expect(buyerAEmailEvents.has("order_accepted")).toBe(true);
    expect(buyerAEmailEvents.has("quotation_sent")).toBe(true);
    expect(buyerAEmailEvents.has("quotation_accepted")).toBe(true);
    expect(buyerAEmailEvents.has("payment_received")).toBe(true);
    expect(buyerAEmailEvents.has("order_dispatched")).toBe(true);
    expect(buyerAEmailEvents.has("order_delivered")).toBe(true);

    // 7. Buyer logs out -> session invalidated -> logs back in with Email OTP -> history intact
    await customerSignOut(signupRes.token);
    expect(await getCurrentCustomer(signupRes.token)).toBeNull();

    const loginOtpReq = await requestBuyerAuthOtp({ email: buyerAEmail, mode: "signin" });
    expect(loginOtpReq.deliveredViaProvider).toBe(true);
    const loginOtp = extractOtpFromLastEmail(buyerAEmail);

    const loginRes = await verifyBuyerLoginOtp(
      { email: buyerAEmail, otp: loginOtp },
      { setSessionCookie: false },
    );
    expect(loginRes.customer.id).toBe(signupRes.customer.id);

    // Reusing login OTP must fail
    await expect(
      verifyBuyerLoginOtp({ email: buyerAEmail, otp: loginOtp }, { setSessionCookie: false }),
    ).rejects.toThrow();

    const ordersAfterRelogin = await listMyOrders(loginRes.token);
    const orderNumbers = ordersAfterRelogin.map((o) => o.orderNumber);
    expect(orderNumbers).toContain(guestOrder.orderNumber);
    expect(orderNumbers).toContain(buyerOrder.orderNumber);

    const myNotifs = await getMyCustomerNotifications(loginRes.token);
    expect(myNotifs.notifications.length).toBeGreaterThan(0);

    // 8. Strict tenant isolation: Buyer B creates account & cannot see Buyer A's orders or notifications
    await requestBuyerAuthOtp({ email: buyerBEmail, mode: "signup" });
    const buyerBOtp = extractOtpFromLastEmail(buyerBEmail);
    const buyerB = await verifyBuyerSignUpOtp(
      {
        email: buyerBEmail,
        otp: buyerBOtp,
        businessName: "Rival Traders",
        contactPerson: "Rohan Verma",
        phone: "9829099988",
        gstin: "",
      },
      { setSessionCookie: false },
    );

    const buyerBOrders = await listMyOrders(buyerB.token);
    expect(buyerBOrders).toHaveLength(0);

    await expect(
      respondMyOrderQuotation(
        { orderId: buyerOrder.orderId, versionNumber: 1, decision: "accept", note: "" },
        buyerB.token,
      ),
    ).rejects.toThrow();

    const buyerBNotifs = await getMyCustomerNotifications(buyerB.token);
    expect(
      buyerBNotifs.notifications.some((n) => n.orderNumber === buyerOrder.orderNumber),
    ).toBe(false);
  });
});
