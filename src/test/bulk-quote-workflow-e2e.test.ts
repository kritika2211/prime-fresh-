// @vitest-environment node
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { closeAllDbConnections } from "@backend/config/sqlite-driver.server";
import { bootstrapSuperAdmin, signInStaff } from "@backend/middlewares/auth.middleware";
import {
  convertEnquiryToCustomer,
  createAdminQuotation,
  getAdminEnquiryDetail,
  getPublicQuoteByRef,
  listAdminEnquiries,
  respondToPublicQuote,
  submitPublicEnquiry,
} from "@backend/services/b2b-store.server";

const tempDir = mkdtempSync(join(tmpdir(), "prime-fresh-bulk-quote-e2e-"));
const dbPath = join(tempDir, "bulk-quote.sqlite");

beforeAll(() => {
  process.env["PRIME_FRESH_DB_PATH"] = dbPath;
});

afterAll(async () => {
  await closeAllDbConnections();
  delete process.env["PRIME_FRESH_DB_PATH"];
  rmSync(tempDir, { recursive: true, force: true });
});

describe("Bulk Quote Section -> Admin Quotation -> Customer Request Changes -> Revised Quotation -> Accept / Reject E2E", () => {
  it("completes guest bulk quote submission, admin quotation v1, customer change request, revised quotation v2, and acceptance", async () => {
    await bootstrapSuperAdmin({
      fullName: "Puneet Garg",
      email: "owner@primefresh.test",
      phone: "+91 90572 92529",
      password: "OwnerSecurePassword#2026",
    });
    const admin = (
      await signInStaff({
        email: "owner@primefresh.test",
        password: "OwnerSecurePassword#2026",
      })
    ).principal;

    // 1. Guest submits Bulk Quote form (no account required)
    const submission = await submitPublicEnquiry({
      requestId: crypto.randomUUID(),
      requestType: "rfq",
      companyName: "Rajasthan Agro Wholesale",
      fullName: "Suresh Mehta",
      phone: "+91 98290 44422",
      email: "suresh@rajasthanagro.test",
      gstin: "",
      buyerCategory: "Wholesale Distributor",
      productName: "Yellow Mustard Oil",
      productId: "",
      quantity: 2000,
      unit: "litres",
      packagingPreference: "200L HDPE Drums",
      deliveryLocation: "VKI Area, Jaipur, Rajasthan",
      requirements: "Monthly recurring requirement, need special bulk pricing",
      websiteHoneypot: "",
    });
    expect(submission.enquiryCode).toMatch(/^PF-ENQ-/);

    // 2. Appears in Admin Enquiries panel
    const adminEnqs = await listAdminEnquiries({});
    const saved = adminEnqs.rows.find((r) => r.id === submission.enquiryId)!;
    expect(saved).toBeTruthy();
    expect(saved.company_name).toBe("Rajasthan Agro Wholesale");
    expect(saved.packaging_preference).toBe("200L HDPE Drums");
    expect(saved.delivery_location).toBe("VKI Area, Jaipur, Rajasthan");

    // 3. Before admin quotes, customer quote page shows status "new"
    const beforeQuote = await getPublicQuoteByRef(submission.enquiryCode);
    expect(beforeQuote?.status).toBe("new");

    // 4. Admin converts enquiry & sends Quotation #1
    const { customerId } = await convertEnquiryToCustomer(admin, submission.enquiryId);
    const qt1 = await createAdminQuotation(admin, {
      customerId,
      enquiryId: submission.enquiryId,
      status: "Sent",
      discountPaise: 0,
      freightPaise: 400000, // ₹4,000
      paymentTerms: "50% advance",
      validityDate: "2026-12-31",
      notes: "Initial bulk quotation",
      items: [
        {
          productId: "",
          productName: "Yellow Mustard Oil",
          packaging: "10 × 200L HDPE Drums",
          quantity: 2000,
          unit: "litres",
          unitPricePaise: 24000, // ₹240/L
          gstRateBps: 500,
        },
      ],
    });
    expect(qt1.quotationNumber).toMatch(/^PF-QT-/);

    const quotedView = await getPublicQuoteByRef(submission.enquiryCode);
    expect(quotedView?.status).toBe("quoted");
    expect(quotedView?.quotationNumber).toBe(qt1.quotationNumber);
    expect(quotedView?.items).toHaveLength(1);

    // 5. Customer requests changes on Quotation #1
    const afterChangeReq = await respondToPublicQuote(
      submission.enquiryCode,
      "changes_requested",
      "Can you offer ₹234/L for 2,000 litres recurring volume?",
    );
    expect(afterChangeReq.status).toBe("changes_requested");
    expect(afterChangeReq.customerChangeNote).toContain("₹234/L");

    // Verify admin sees the customer's change request note in Enquiry detail
    const enqDetail = await getAdminEnquiryDetail(submission.enquiryId);
    expect(enqDetail.enquiry["status"]).toBe("Negotiation");
    expect(
      enqDetail.notes.some((n) => n.note.includes("₹234/L")),
    ).toBe(true);

    // 6. Admin prepares & sends revised Quotation #2 at ₹234/L
    const qt2 = await createAdminQuotation(admin, {
      customerId,
      enquiryId: submission.enquiryId,
      status: "Sent",
      discountPaise: 0,
      freightPaise: 350000,
      paymentTerms: "50% advance, 50% before dispatch",
      validityDate: "2026-12-31",
      notes: "Revised bulk rate ₹234/L approved for 2,000L lot.",
      items: [
        {
          productId: "",
          productName: "Yellow Mustard Oil",
          packaging: "10 × 200L HDPE Drums",
          quantity: 2000,
          unit: "litres",
          unitPricePaise: 23400, // ₹234/L
          gstRateBps: 500,
        },
      ],
    });

    const revisedView = await getPublicQuoteByRef(submission.enquiryCode);
    expect(revisedView?.status).toBe("quoted");
    expect(revisedView?.quotationNumber).toBe(qt2.quotationNumber);
    expect(revisedView?.history).toHaveLength(2);

    // 7. Customer accepts revised Quotation #2
    const acceptedView = await respondToPublicQuote(
      submission.enquiryCode,
      "accepted",
      "Approved, please schedule dispatch.",
    );
    expect(acceptedView.status).toBe("accepted");

    // 8. Also test Rejection flow on a second bulk quote
    const submission2 = await submitPublicEnquiry({
      requestId: crypto.randomUUID(),
      requestType: "rfq",
      companyName: "Bikaner Feed Mills",
      fullName: "Deepak Joshi",
      phone: "+91 98290 88899",
      email: "deepak@bikanerfeed.test",
      gstin: "",
      buyerCategory: "Animal Feed / Agro Buyer",
      productName: "Yellow Mustard Cake",
      productId: "",
      quantity: 5,
      unit: "tonnes",
      packagingPreference: "50 kg PP Bags",
      deliveryLocation: "Bikaner, Rajasthan",
      requirements: "",
      websiteHoneypot: "",
    });
    const conv2 = await convertEnquiryToCustomer(admin, submission2.enquiryId);
    await createAdminQuotation(admin, {
      customerId: conv2.customerId,
      enquiryId: submission2.enquiryId,
      status: "Sent",
      discountPaise: 0,
      freightPaise: 200000,
      paymentTerms: "Advance",
      validityDate: "2026-12-31",
      notes: "Cake quote",
      items: [
        {
          productId: "",
          productName: "Yellow Mustard Cake",
          packaging: "100 × 50kg Bags",
          quantity: 5,
          unit: "tonnes",
          unitPricePaise: 2800000,
          gstRateBps: 0,
        },
      ],
    });
    const rejectedView = await respondToPublicQuote(
      submission2.enquiryCode,
      "rejected",
      "Postponed purchase to next month",
    );
    expect(rejectedView.status).toBe("rejected");
  });
});
