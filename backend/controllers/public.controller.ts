import {
  getPublicCmsPage,
  getPublicProductDetail,
  getPublicQuoteByRef,
  getPublicSiteData,
  respondToPublicQuote,
  submitPublicEnquiry,
} from "@backend/services/b2b-store.server";
import { generateProductCataloguePdfBytes } from "@backend/services/pdf.server";
import {
  EX_FACTORY_PRICING_NOTE,
  getProductPricingRule,
} from "@backend/models/pricing";
import { formatDateIN, formatINR, type PublicEnquiryInput } from "@backend/models/types";
import { mapCategoryToFamily } from "@frontend/services/cart";

export const publicController = {
  getSite: () => getPublicSiteData(),
  getProduct: (slug: string) => getPublicProductDetail(slug),
  getPage: (slug: string) => getPublicCmsPage(slug),
  submitEnquiry: (input: PublicEnquiryInput) => submitPublicEnquiry(input),
  getQuoteByRef: (reference: string) => getPublicQuoteByRef(reference),
  respondToQuote: (
    reference: string,
    decision: "accepted" | "rejected" | "changes_requested",
    note?: string,
  ) => respondToPublicQuote(reference, decision, note),
  downloadCataloguePdf: async () => {
    const site = await getPublicSiteData();
    const activeProducts = site.products.filter((p) => p.is_active);
    const bytes = generateProductCataloguePdfBytes({
      generatedDate: formatDateIN(new Date().toISOString()),
      business: site.business,
      pricingNote: EX_FACTORY_PRICING_NOTE,
      products: activeProducts.map((p) => {
        const family = mapCategoryToFamily(p.category_slug, p.category_name);
        const rule = getProductPricingRule(site.pricingLogistics, p.id, p.name, family);
        const rateLabel =
          rule.ratePerUnitPaise && rule.ratePerUnitPaise > 0
            ? `${formatINR(rule.ratePerUnitPaise)} / ${rule.rateUnit === "litres" ? "litre" : "kg"}`
            : "On request";
        const moqLabel = rule.minOrderQty
          ? `${rule.minOrderQty} ${rule.rateUnit}`
          : p.moq || "No min.";
        const packNames = (p.packaging ?? [])
          .filter((pk) => pk.is_active !== 0)
          .map((pk) => pk.name);
        return {
          name: p.name,
          category:
            family === "Oils"
              ? "Edible Oils"
              : family === "Seeds"
                ? "Raw Seeds"
                : "De-oiled Cakes",
          rateLabel,
          moqLabel,
          packagingLabel: packNames.slice(0, 3).join(", ") || "Custom / Bulk",
        };
      }),
    });
    return {
      fileName: "Prime-Fresh-Wholesale-Catalogue.pdf",
      base64: Buffer.from(bytes).toString("base64"),
    };
  },
};
