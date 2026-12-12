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
