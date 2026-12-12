import { describe, expect, it } from "vitest";
import { BUSINESS } from "@backend/utils/business";
describe("official business details", () => {
  it("FSSAI", () => expect(BUSINESS.fssai).toBe("22226067009835"));
  it("GSTIN", () => expect(BUSINESS.gstin).toBe("08ABKFP4312R1ZN"));
  it("legal name", () => expect(BUSINESS.legalName).toBe("PRIME FRESH OIL MILLS"));
});
