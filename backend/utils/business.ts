import type { BusinessProfile } from "@backend/models/types";

export const BUSINESS = {
  legalName: "PRIME FRESH OIL MILLS",
  tradeName: "PRIME FRESH OIL MILLS",
  addressLines: [
    "Plot No. 56, Shree Krishna Vihar,",
    "Village Laxminarayanpura,",
    "Delhi–Ajmer Express Highway,",
    "Jaipur, Rajasthan, India.",
  ],
  fssai: "22226067009835",
  gstin: "08ABKFP4312R1ZN",
  phone: "+91 90572 92529",
  phoneHref: "tel:+919057292529",
  email: "Puneet2garg@gmail.com",
} as const;

export const FULL_ADDRESS = BUSINESS.addressLines.join(" ");
// Address search, not a pinned coordinate — no verified pin is available.
export const MAPS_URL = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(FULL_ADDRESS)}`;

export function publicBusiness(profile?: BusinessProfile, mapsLink?: string) {
  const addressLines = profile
    ? [
        profile.addressLine1,
        profile.addressLine2,
        [profile.city, profile.state, profile.country].filter(Boolean).join(", "),
      ].filter(Boolean)
    : [...BUSINESS.addressLines];
  const phone = profile?.phone ?? BUSINESS.phone;
  const whatsapp = (profile?.whatsappNumber || phone).replace(/\D/g, "");
  return {
    legalName: profile?.legalName ?? BUSINESS.legalName,
    tradeName: profile?.tradeName ?? BUSINESS.tradeName,
    addressLines,
    city: profile?.city ?? "Jaipur",
    state: profile?.state ?? "Rajasthan",
    country: profile?.country ?? "India",
    phone,
    phoneHref: "tel:" + phone.replace(/[^+\d]/g, ""),
    email: profile?.email ?? BUSINESS.email,
    fssai: profile?.fssai ?? BUSINESS.fssai,
    gstin: profile?.gstin ?? BUSINESS.gstin,
    whatsappUrl: "https://wa.me/" + whatsapp,
    mapsUrl:
      mapsLink ||
      "https://www.google.com/maps/search/?api=1&query=" +
        encodeURIComponent(addressLines.join(" ")),
  };
}
