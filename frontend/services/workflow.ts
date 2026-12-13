export type EnquiryStatus = "new" | "quoted" | "accepted" | "rejected";
export type OrderStatus = "processing" | "dispatched" | "delivered";

export type Enquiry = {
  id: string;
  name: string;
  company: string;
  phone: string;
  email: string;
  product: "Yellow Mustard Oil";
  quantity: string;
  createdAt: string;
  status: EnquiryStatus;
  unitPrice?: number;
  packagingCharge?: number;
  transportCharge?: number;
  total?: number;
  orderStatus?: OrderStatus;
};

const STORAGE_KEY = "prime-fresh-enquiries";

export function readEnquiries(): Enquiry[] {
  if (typeof window === "undefined") return [];
  try {
    return JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? "[]") as Enquiry[];
  } catch {
    return [];
  }
}

export function saveEnquiries(enquiries: Enquiry[]) {
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(enquiries));
  window.dispatchEvent(new Event("prime-fresh-enquiries-updated"));
}

export function createEnquiry(input: Omit<Enquiry, "id" | "createdAt" | "status">) {
  const enquiry: Enquiry = {
    ...input,
    id: `PF-${Date.now().toString(36).toUpperCase()}`,
    createdAt: new Date().toISOString(),
    status: "new",
  };
  saveEnquiries([enquiry, ...readEnquiries()]);
  return enquiry;
}

export function updateEnquiry(id: string, changes: Partial<Enquiry>) {
  const updated = readEnquiries().map((enquiry) =>
    enquiry.id === id ? { ...enquiry, ...changes } : enquiry,
  );
  saveEnquiries(updated);
  return updated.find((enquiry) => enquiry.id === id);
}

export function validateEnquiry(input: Record<string, string>) {
  const errors: Record<string, string> = {};
  if (!(input["name"] ?? "").trim()) errors["name"] = "Enter your name.";
  if (!(input["company"] ?? "").trim()) errors["company"] = "Enter your company name.";
  if (!/^[0-9]{10}$/.test((input["phone"] ?? "").trim()))
    errors["phone"] = "Enter a valid 10-digit mobile number.";
  if (!/^\S+@\S+\.\S+$/.test((input["email"] ?? "").trim()))
    errors["email"] = "Enter a valid business email.";
  if (!(input["quantity"] ?? "").trim()) errors["quantity"] = "Enter the required quantity.";
  return errors;
}
