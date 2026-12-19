// @vitest-environment node
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { closeAllDbConnections } from "@backend/config/sqlite-driver.server";
import {
  bootstrapSuperAdmin,
  getStaffByToken,
  requireStaff,
  signInStaff,
  signOutStaff,
} from "@backend/middlewares/auth.middleware";
import {
  deleteAdminCategory,
  saveAdminCategory,
  deleteAdminProduct,
  reviewAdminOrder,
  toggleAdminProduct,
  addAdminEnquiryNote,
  confirmDirectWholesaleOrder,
  convertEnquiryToCustomer,
  convertQuotationToOrder,
  createAdminQuotation,
  createAdminStaffMember,
  generateAdminQuotationPdf,
  getAdminAuditLogs,
  getAdminDashboard,
  getAdminEnquiryDetail,
  getAdminInventory,
  getAdminReports,
  getAdminStaffAndRoles,
  getPublicCmsPage,
  getPublicProductDetail,
  getPublicSiteData,
  listAdminCatalog,
  listAdminCustomers,
  listAdminEnquiries,
  listAdminOrders,
  recordAdminStockMovement,
  saveAdminCustomer,
  saveAdminDispatch,
  saveAdminFaq,
  saveAdminHomepage,
  saveAdminProduct,
  saveAdminWebsitePage,
  scheduleEnquiryFollowUp,
  submitPublicEnquiry,
  updateAdminEnquiry,
  updateAdminOrder,
  updateAdminQuotationStatus,
  updateFollowUpStatus,
} from "@backend/services/b2b-store.server";
import { calculateQuotationTotals } from "@backend/models/types";

const tempDir = mkdtempSync(join(tmpdir(), "prime-fresh-b2b-e2e-"));
const dbPath = join(tempDir, "test-b2b.sqlite");

beforeAll(() => {
  process.env["PRIME_FRESH_DB_PATH"] = dbPath;
});

afterAll(async () => {
  await closeAllDbConnections();
  delete process.env["PRIME_FRESH_DB_PATH"];
  rmSync(tempDir, { recursive: true, force: true });
});

describe("Prime Fresh Oil Mills — Full B2B Platform & Admin E2E Acceptance", () => {
  it("runs all 14 acceptance workflows end-to-end with persistence, PDF generation, and RBAC", async () => {
    // ------------------------------------------------------------------------
    // 1. Seed integrity & no fabricated business data
    // ------------------------------------------------------------------------
    const initialPublic = await getPublicSiteData();
    expect(initialPublic.business.legalName).toBe("PRIME FRESH OIL MILLS");
    expect(initialPublic.business.gstin).toBe("08ABKFP4312R1ZN");
    expect(initialPublic.business.fssai).toBe("22226067009835");
    expect(initialPublic.testimonials).toHaveLength(0); // No fabricated testimonials
    expect(initialPublic.products.length).toBeGreaterThanOrEqual(9);

    // ------------------------------------------------------------------------
    // 2. Secure Admin Authentication, Bootstrap, Session & Unauthorized Block
    // ------------------------------------------------------------------------
    await expect(requireStaff("dashboard.view")).rejects.toThrow("Authentication required");

    const boot = await bootstrapSuperAdmin({
      fullName: "Super Admin Owner",
      email: "owner@primefreshoilmills.in",
      phone: "+91 90572 92529",
      password: "SuperSecurePassword#2026",
    });
    expect(boot.token).toHaveLength(64);

    // Second bootstrap attempt must fail
    await expect(
      bootstrapSuperAdmin({
        fullName: "Intruder",
        email: "evil@example.com",
        phone: "",
        password: "AnotherPassword#2026",
      }),
    ).rejects.toThrow("already been completed");

    // Sign out revokes session, sign in issues fresh session
    await signOutStaff(boot.token);
    expect(await getStaffByToken(boot.token)).toBeNull();

    await expect(
      signInStaff({ email: "owner@primefreshoilmills.in", password: "wrong-password" }),
    ).rejects.toThrow("Invalid email or password");

    const login = await signInStaff({
      email: "owner@primefreshoilmills.in",
      password: "SuperSecurePassword#2026",
    });
    const admin = login.principal;
    expect(admin.roleName).toBe("Super Admin");

    // ------------------------------------------------------------------------
    // 3. RBAC Enforcement: create Sales Executive and verify restricted permissions
    // ------------------------------------------------------------------------
    const { roles } = await getAdminStaffAndRoles();
    const salesExecRole = roles.find((r) => r.name === "Sales Executive");
    expect(salesExecRole).toBeDefined();

    await createAdminStaffMember(admin, {
      fullName: "Aarav Sales",
      email: "sales@primefreshoilmills.in",
      phone: "+91 90000 11111",
      roleId: salesExecRole!.id,
      password: "SalesExecPassword#2026",
    });

    const salesLogin = await signInStaff({
      email: "sales@primefreshoilmills.in",
      password: "SalesExecPassword#2026",
    });
    const salesExec = salesLogin.principal;
    expect(salesExec.roleName).toBe("Sales Executive");
    await expect(requireStaff("staff.manage", salesExec)).rejects.toThrow("do not have permission");
    await expect(requireStaff("settings.manage", salesExec)).rejects.toThrow(
      "do not have permission",
    );
    await expect(requireStaff("enquiries.manage", salesExec)).resolves.toMatchObject({
      email: "sales@primefreshoilmills.in",
    });

    // ------------------------------------------------------------------------
    // 4. Admin adds a product -> immediately visible on Public Website
    // ------------------------------------------------------------------------
    const catalog = await listAdminCatalog();
    const oilsCategory = catalog.categories.find((c) => c.slug === "edible-oils")!;
    const category = await saveAdminCategory(admin, {
      name: "Seasonal Seeds",
      description: "Temporary catalogue category",
      imageUrl: "",
      sortOrder: 4,
      isActive: true,
    });
    await closeAllDbConnections();
    expect((await listAdminCatalog()).categories.some((row) => row.id === category.id)).toBe(true);
    await deleteAdminCategory(admin, category.id);
    await closeAllDbConnections();
    expect((await listAdminCatalog()).categories.some((row) => row.id === category.id)).toBe(false);
    await expect(deleteAdminCategory(admin, oilsCategory.id)).rejects.toThrow(
      "Reassign all products",
    );
    expect((await listAdminCatalog()).categories.some((row) => row.id === oilsCategory.id)).toBe(
      true,
    );

    const createdProduct = await saveAdminProduct(admin, {
      name: "Kachi Ghani Mustard Oil (Bulk)",
      categoryId: oilsCategory.id,
      shortDescription: "Cold-pressed mustard oil for commercial bulk buyers.",
      description: "Prepared for wholesale brands and food manufacturers.",
      mainImageUrl: "/images/quality.jpg",
      moq: "1000 kg",
      applications: ["Private-label retail packing", "Commercial kitchens"],
      datasheetUrl: "",
      isActive: true,
      isFeatured: true,
      additionalImages: [],
      specifications: [{ specKey: "Packaging Mode", specValue: "Bulk & Tin", unit: "N/A" }],
      packagingVariants: [
        { name: "15 kg Tin", packSize: "15", unit: "kg", material: "Tinplate", notes: "Sealed" },
      ],
    });

    const publicSiteAfterProduct = await getPublicSiteData();
    expect(
      publicSiteAfterProduct.products.some((p) => p.name === "Kachi Ghani Mustard Oil (Bulk)"),
    ).toBe(true);
    const productPage = await getPublicProductDetail(createdProduct.slug);
    expect(productPage?.product.moq).toBe("1000 kg");
    expect(productPage?.product.packaging).toHaveLength(1);

    // ------------------------------------------------------------------------
    // 5. Buyer submits Bulk Enquiry (RFQ) -> spam blocked, duplicate idempotent, visible in Admin
    // ------------------------------------------------------------------------
    await expect(
      submitPublicEnquiry({
        requestId: crypto.randomUUID(),
        fullName: "Bot User",
        companyName: "Spam Co",
        email: "bot@spam.test",
        phone: "+91 9876543210",
        gstin: "",
        buyerCategory: "Wholesale Distributor",
        productName: "Kachi Ghani Mustard Oil (Bulk)",
        quantity: 100,
        unit: "kg",
        packagingPreference: "",
        deliveryLocation: "Delhi",
        requirements: "",
        websiteHoneypot: "http://spam.example",
        requestType: "rfq" as const,
      }),
    ).rejects.toThrow();

    const reqId = crypto.randomUUID();
    const rfqPayload = {
      requestId: reqId,
      fullName: "Rajesh Sharma",
      companyName: "Jaipur Agro Traders Pvt Ltd",
      email: "rajesh@jaipuragro.test",
      phone: "+91 98290 12345",
      gstin: "08ABCDE1234F1Z5",
      buyerCategory: "Wholesale Distributor",
      productName: "Kachi Ghani Mustard Oil (Bulk)",
      productId: createdProduct.id,
      quantity: 2000,
      unit: "kg" as const,
      packagingPreference: "15 kg Tin",
      deliveryLocation: "Jaipur, Rajasthan 302021",
      requirements: "Monthly recurring requirement.",
      websiteHoneypot: "",
      requestType: "rfq" as const,
    };
    const rfqResult = await submitPublicEnquiry(rfqPayload);
    expect(rfqResult.enquiryCode).toMatch(/^PF-ENQ-\d{4}-\d{4}$/);
    expect(rfqResult.duplicate).toBe(false);

    // Duplicate retry returns same enquiry ID
    const rfqRetry = await submitPublicEnquiry(rfqPayload);
    expect(rfqRetry.duplicate).toBe(true);
    expect(rfqRetry.enquiryId).toBe(rfqResult.enquiryId);

    // Appears in Admin dashboard & enquiries list
    const dash = await getAdminDashboard();
    expect(dash.metrics.totalEnquiries).toBe(1);
    expect(dash.metrics.newEnquiries).toBe(1);

    const enqList = await listAdminEnquiries({ search: "Jaipur Agro" });
    expect(enqList.rows).toHaveLength(1);
    expect(enqList.rows[0]?.enquiry_code).toBe(rfqResult.enquiryCode);

    // ------------------------------------------------------------------------
    // 6. Manage Enquiry: status, notes, follow-ups, lost-reason guard
    // ------------------------------------------------------------------------
    await expect(
      updateAdminEnquiry(admin, { id: rfqResult.enquiryId, status: "Lost", lostReason: "" }),
    ).rejects.toThrow("provide a reason");

    await updateAdminEnquiry(admin, {
      id: rfqResult.enquiryId,
      status: "Requirement Confirmed",
      assignedTo: salesExec.id,
    });
    await addAdminEnquiryNote(salesExec, rfqResult.enquiryId, "Buyer confirmed 15 kg tin lot.");
    const fu = await scheduleEnquiryFollowUp(salesExec, {
      enquiryId: rfqResult.enquiryId,
      scheduledAt: "2027-01-10T10:00",
      summary: "Send revised quotation",
    });
    await updateFollowUpStatus(salesExec, fu.id, "Completed");

    const enqDetail = await getAdminEnquiryDetail(rfqResult.enquiryId);
    expect(enqDetail.notes).toHaveLength(1);
    expect(enqDetail.followUps[0]?.status).toBe("Completed");

    // ------------------------------------------------------------------------
    // 7. Convert Enquiry to Customer + Manual Customer Creation
    // ------------------------------------------------------------------------
    const converted = await convertEnquiryToCustomer(admin, rfqResult.enquiryId);
    expect(converted.alreadyLinked).toBe(false);

    await saveAdminCustomer(admin, {
      businessName: "Rajasthan Food Brands LLP",
      contactPerson: "Meera Joshi",
      email: "procurement@rfb.test",
      phone: "+91 98111 22222",
      gstin: "",
      category: "FMCG / Food Manufacturer",
      notes: "Manual B2B account",
      billingAddress: "Sitapura Industrial Area, Jaipur",
      shippingAddress: "Sitapura Industrial Area, Jaipur",
    });
    const customers = await listAdminCustomers();
    expect(customers).toHaveLength(2);

    // ------------------------------------------------------------------------
    // 8. Generate Quotation with Server Math + Downloadable Binary PDF
    // ------------------------------------------------------------------------
    const calc = calculateQuotationTotals(
      [
        {
          productId: createdProduct.id,
          productName: "Kachi Ghani Mustard Oil (Bulk)",
          packaging: "15 kg Tin",
          quantity: 100,
          unit: "kg",
          unitPricePaise: 15000, // ₹150.00/kg => ₹15,000 subtotal
          gstRateBps: 500, // 5% GST
        },
      ],
      50000, // ₹500 discount => ₹14,500 taxable => ₹725 GST
      25000, // ₹250 freight => ₹15,475 total
    );
    expect(calc.subtotalPaise).toBe(1500000);
    expect(calc.taxPaise).toBe(72500);
    expect(calc.totalPaise).toBe(1547500);

    const quote = await createAdminQuotation(admin, {
      customerId: converted.customerId,
      enquiryId: rfqResult.enquiryId,
      status: "Sent",
      items: [
        {
          productId: createdProduct.id,
          productName: "Kachi Ghani Mustard Oil (Bulk)",
          packaging: "15 kg Tin",
          quantity: 100,
          unit: "kg",
          unitPricePaise: 15000,
          gstRateBps: 500,
        },
      ],
      discountPaise: 50000,
      freightPaise: 25000,
      paymentTerms: "50% advance, balance before dispatch.",
      validityDate: "2027-02-01",
      notes: "Ex-mill Jaipur rates.",
    });
    expect(quote.quotationNumber).toMatch(/^PF-QT-\d{4}-\d{4}$/);
    expect(quote.totalPaise).toBe(1547500);

    const pdf = await generateAdminQuotationPdf(admin, quote.id);
    const pdfText = Buffer.from(pdf.base64, "base64").toString("latin1");
    expect(pdfText.startsWith("%PDF-1.4")).toBe(true);
    expect(pdfText).toContain("PRIME FRESH OIL MILLS");
    expect(pdfText).toContain("08ABKFP4312R1ZN");
    expect(pdfText).toContain("22226067009835");
    expect(pdfText).toContain(quote.quotationNumber);
    expect(pdfText).toContain("Jaipur Agro Traders Pvt Ltd");
    expect(pdfText).toContain("Authorized Signatory");

    // ------------------------------------------------------------------------
    // 9. Convert Accepted Quotation -> Order -> Update Status + Inventory + Dispatch
    // ------------------------------------------------------------------------
    await expect(convertQuotationToOrder(admin, { quotationId: quote.id })).rejects.toThrow(
      "Only Accepted quotations",
    );
    await updateAdminQuotationStatus(admin, quote.id, "Accepted");
    const order = await convertQuotationToOrder(admin, { quotationId: quote.id });
    expect(order.orderNumber).toMatch(/^PF-ORD-\d{4}-\d{4}$/);

    await updateAdminOrder(admin, {
      id: order.id,
      status: "Processing",
      paymentStatus: "Partial",
      paidPaise: 700000,
    });
    await recordAdminStockMovement(admin, {
      warehouse: "Jaipur Main Mill",
      productId: createdProduct.id,
      productName: "Kachi Ghani Mustard Oil (Bulk)",
      itemType: "product",
      unit: "kg",
      quantityDelta: 500,
      movementType: "receipt",
      reorderLevel: 100,
      reference: "BATCH-01",
      notes: "Fresh pressing",
    });
    const inv = await getAdminInventory();
    expect(inv.items[0]?.quantity).toBe(500);

    await saveAdminDispatch(admin, {
      orderId: order.id,
      warehouse: "Jaipur Main Mill",
      transporterName: "Rajasthan Freight Carriers",
      vehicleNumber: "RJ14GB4321",
      lrNumber: "LR-8821",
      dispatchDate: "2026-12-12",
      deliveryNotes: "Delivered in sealed tins",
      documentUrl: "",
      status: "Delivered",
    });
    const ordersAfter = await listAdminOrders();
    expect(ordersAfter[0]?.status).toBe("Delivered");

    // ------------------------------------------------------------------------
    // 10. Website CMS updates reflect live without source code edits
    // ------------------------------------------------------------------------
    await saveAdminHomepage(admin, {
      ...initialPublic.homepage,
      heroHeadline: "Bulk Mustard & Sesame Oil Supply for B2B Brands.",
    });
    await saveAdminWebsitePage(admin, {
      slug: "about",
      title: "About Prime Fresh Oil Mills — Jaipur",
      eyebrow: "About Us",
      subtitle: "Verified B2B supplier",
      sections: [{ heading: "Our Mill", body: "Updated via CMS." }],
      metaTitle: "About | Prime Fresh Oil Mills",
      metaDescription: "Updated description",
      ogTitle: "About | Prime Fresh Oil Mills",
      ogDescription: "Updated description",
      isPublished: true,
    });
    await saveAdminFaq(admin, {
      question: "Do you supply bulk mustard oil across India?",
      answer: "Yes, commercial lots are dispatched from our Jaipur facility.",
      category: "Logistics",
      isPublished: true,
      sortOrder: 1,
    });
    await saveAdminFaq(admin, {
      question: "Can you share an unpublished price list?",
      answer: "Draft for staff review.",
      category: "Pricing",
      isPublished: false,
      sortOrder: 2,
    });

    // ------------------------------------------------------------------------
    // 11. Persistence across full DB connection reset + Reports & Audit Logs
    // ------------------------------------------------------------------------
    await closeAllDbConnections();

    const refreshedPublic = await getPublicSiteData();
    expect(refreshedPublic.homepage.heroHeadline).toBe(
      "Bulk Mustard & Sesame Oil Supply for B2B Brands.",
    );
    expect(refreshedPublic.faqs).toHaveLength(initialPublic.faqs.length + 1);
    expect(refreshedPublic.faqs.some((f) => f.answer === "Draft for staff review.")).toBe(false);
    expect(
      refreshedPublic.faqs.some(
        (f) => f.question === "Do you supply bulk mustard oil across India?",
      ),
    ).toBe(true);

    const aboutPage = await getPublicCmsPage("about");
    expect(aboutPage.page?.title).toBe("About Prime Fresh Oil Mills — Jaipur");

    const reports = await getAdminReports();
    expect(reports.conversionSummary.won).toBe(1);
    expect(reports.salesByCustomer[0]?.business_name).toBe("Jaipur Agro Traders Pvt Ltd");

    const logs = await getAdminAuditLogs();
    expect(logs.auditLogs.length).toBeGreaterThan(8);
    expect(logs.loginHistory.length).toBeGreaterThanOrEqual(4);

    // ------------------------------------------------------------------------
    // 12. Workflow B — Direct Wholesale Order Request -> Confirm Direct Order
    // ------------------------------------------------------------------------
    const directReq = await submitPublicEnquiry({
      requestId: crypto.randomUUID(),
      requestType: "direct_order",
      fullName: "Vikram Patel",
      companyName: "Western Oil Distributors",
      email: "vikram@westernoil.test",
      phone: "+91 98290 55555",
      gstin: "08VWXYZ9876A1Z2",
      buyerCategory: "Wholesale Distributor",
      productName: "Kachi Ghani Mustard Oil (Bulk)",
      productId: createdProduct.id,
      quantity: 50,
      unit: "kg",
      packagingPreference: "15 kg Tin",
      deliveryLocation: "Ajmer, Rajasthan",
      requirements: "Urgent dispatch",
      websiteHoneypot: "",
    });
    expect(directReq.enquiryCode).toMatch(/^PF-WOR-\d{4}-\d{4}$/);

    const directOrder = await confirmDirectWholesaleOrder(admin, {
      enquiryId: directReq.enquiryId,
      unitPricePaise: 14500, // ₹145/kg * 50 = ₹7,250 + 5% GST = ₹7,612.50
      gstRateBps: 500,
      discountPaise: 0,
      freightPaise: 0,
      deliveryAddress: "Ajmer Mandi Road, Rajasthan",
      notes: "Confirmed stock and dispatch slot",
    });
    expect(directOrder.orderNumber).toMatch(/^PF-ORD-\d{4}-\d{4}$/);
    expect(directOrder.totalPaise).toBe(761250);
    const before = await listAdminOrders();
    const original = before.find((row) => row.id === directOrder.id)!;
    await Promise.all([
      reviewAdminOrder(admin, directOrder.id, "Accepted"),
      reviewAdminOrder(admin, directOrder.id, "Accepted"),
    ]);
    await expect(reviewAdminOrder(admin, directOrder.id, "Ignored")).rejects.toThrow(
      "already reviewed",
    );
    await reviewAdminOrder(admin, order.id, "Ignored");
    const beforeArchiveCount = (await listAdminCatalog()).categories.find(
      (row) => row.id === oilsCategory.id,
    )!.product_count;
    await toggleAdminProduct(admin, { id: createdProduct.id, archived: true });
    expect(
      (await listAdminCatalog()).categories.find((row) => row.id === oilsCategory.id)!
        .product_count,
    ).toBe(beforeArchiveCount);
    await expect(deleteAdminCategory(admin, oilsCategory.id)).rejects.toThrow(
      "Reassign all products",
    );
    await toggleAdminProduct(admin, { id: createdProduct.id, isActive: false });
    expect(await getPublicProductDetail(createdProduct.slug)).toBeNull();
    await deleteAdminProduct(admin, createdProduct.id);
    await closeAllDbConnections();
    const after = await listAdminOrders();
    expect(after).toHaveLength(before.length);
    const retained = after.find((row) => row.id === directOrder.id)!;
    expect(retained).toMatchObject({
      intake_decision: "Accepted",
      customer_id: original.customer_id,
      status: original.status,
      total_paise: original.total_paise,
      reviewed_by: admin.fullName,
    });
    expect(retained.items).toEqual(original.items.map((item) => ({ ...item, product_id: null })));
    expect(after.find((row) => row.id === order.id)?.intake_decision).toBe("Ignored");
    expect(
      (await listAdminCatalog()).products.some((product) => product.id === createdProduct.id),
    ).toBe(false);
  });
});
