import {
  getPublicCmsPage,
  getPublicProductDetail,
  getPublicQuoteByRef,
  getPublicSiteData,
  respondToPublicQuote,
  submitPublicEnquiry,
} from "@backend/services/b2b-store.server";
import type { PublicEnquiryInput } from "@backend/models/types";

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
};
