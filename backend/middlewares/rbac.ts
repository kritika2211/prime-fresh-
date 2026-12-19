export const SYSTEM_ROLES = [
  {
    name: "Super Admin",
    description:
      "Full administrative access across sales, catalogue, operations, CMS, staff, and settings.",
  },
  {
    name: "Sales Manager",
    description:
      "Manage enquiries, assign sales team, manage customers, quotations, orders, and sales reports.",
  },
  {
    name: "Sales Executive",
    description:
      "Handle enquiries, add notes and follow-ups, create customer profiles, and draft quotations.",
  },
  {
    name: "Catalogue Manager",
    description:
      "Manage products, categories, packaging variants, website CMS, media library, FAQs, testimonials, and SEO.",
  },
  {
    name: "Operations Manager",
    description:
      "Manage orders fulfilment, inventory, stock movements, dispatch records, and compliance documents.",
  },
] as const;

export type SystemRoleName = (typeof SYSTEM_ROLES)[number]["name"];

export const ALL_PERMISSIONS = [
  {
    code: "dashboard.view",
    module: "Overview",
    description: "View admin dashboard KPIs and charts",
  },
  { code: "enquiries.view", module: "Sales", description: "View B2B enquiries and RFQs" },
  {
    code: "enquiries.manage",
    module: "Sales",
    description: "Edit enquiries, statuses, notes, and follow-ups",
  },
  { code: "enquiries.assign", module: "Sales", description: "Assign enquiries to staff members" },
  { code: "customers.view", module: "Sales", description: "View customer profiles and histories" },
  {
    code: "customers.manage",
    module: "Sales",
    description: "Create, edit, and archive customer profiles",
  },
  { code: "quotations.view", module: "Sales", description: "View quotations and download PDFs" },
  {
    code: "quotations.manage",
    module: "Sales",
    description: "Create, edit, send, and update quotations",
  },
  { code: "orders.view", module: "Sales", description: "View commercial orders" },
  {
    code: "orders.manage",
    module: "Sales",
    description: "Create orders, convert quotations, and update order status",
  },
  {
    code: "products.view",
    module: "Products & Operations",
    description: "View product catalogue in admin",
  },
  {
    code: "products.manage",
    module: "Products & Operations",
    description: "Create, edit, publish, and archive products, categories, and packaging",
  },
  {
    code: "inventory.view",
    module: "Products & Operations",
    description: "View stock levels and movements",
  },
  {
    code: "inventory.manage",
    module: "Products & Operations",
    description: "Receive stock, adjust inventory, and set reorder alerts",
  },
  { code: "dispatch.view", module: "Products & Operations", description: "View dispatch records" },
  {
    code: "dispatch.manage",
    module: "Products & Operations",
    description: "Create dispatches and confirm deliveries",
  },
  {
    code: "cms.view",
    module: "Website Management",
    description: "View website CMS, media, testimonials, FAQs, and SEO",
  },
  {
    code: "cms.manage",
    module: "Website Management",
    description: "Edit homepage, website pages, media library, testimonials, FAQs, and SEO",
  },
  {
    code: "documents.view",
    module: "Business Management",
    description: "View compliance and quality documents",
  },
  {
    code: "documents.manage",
    module: "Business Management",
    description: "Upload and manage compliance documents and confidential files",
  },
  {
    code: "reports.view",
    module: "Business Management",
    description: "View and export business analytics reports",
  },
  {
    code: "staff.manage",
    module: "System",
    description: "Manage staff accounts, roles, and permissions",
  },
  {
    code: "settings.manage",
    module: "System",
    description: "Manage business details, tax, numbering, and integrations",
  },
  { code: "audit.view", module: "System", description: "View system audit logs and login history" },
] as const;

export type PermissionCode = (typeof ALL_PERMISSIONS)[number]["code"];

export const ROLE_DEFAULT_PERMISSIONS: Record<SystemRoleName, readonly PermissionCode[]> = {
  "Super Admin": ALL_PERMISSIONS.map((p) => p.code),
  "Sales Manager": [
    "dashboard.view",
    "enquiries.view",
    "enquiries.manage",
    "enquiries.assign",
    "customers.view",
    "customers.manage",
    "quotations.view",
    "quotations.manage",
    "orders.view",
    "orders.manage",
    "products.view",
    "documents.view",
    "reports.view",
  ],
  "Sales Executive": [
    "dashboard.view",
    "enquiries.view",
    "enquiries.manage",
    "customers.view",
    "customers.manage",
    "quotations.view",
    "quotations.manage",
    "orders.view",
    "products.view",
  ],
  "Catalogue Manager": [
    "dashboard.view",
    "products.view",
    "products.manage",
    "cms.view",
    "cms.manage",
    "documents.view",
    "documents.manage",
  ],
  "Operations Manager": [
    "dashboard.view",
    "orders.view",
    "orders.manage",
    "products.view",
    "customers.view",
    "inventory.view",
    "inventory.manage",
    "dispatch.view",
    "dispatch.manage",
    "documents.view",
    "documents.manage",
    "reports.view",
  ],
};

export type AdminModuleKey =
  | "dashboard"
  | "enquiries"
  | "customers"
  | "quotations"
  | "orders"
  | "products"
  | "categories"
  | "packaging"
  | "inventory"
  | "dispatch"
  | "homepage"
  | "pages"
  | "media"
  | "testimonials"
  | "faqs"
  | "seo"
  | "documents"
  | "reports"
  | "staff"
  | "settings"
  | "audit";

export const MODULE_REQUIRED_PERMISSION: Record<AdminModuleKey, PermissionCode> = {
  dashboard: "dashboard.view",
  enquiries: "enquiries.view",
  customers: "customers.view",
  quotations: "quotations.view",
  orders: "orders.view",
  products: "products.view",
  categories: "products.view",
  packaging: "products.view",
  inventory: "inventory.view",
  dispatch: "dispatch.view",
  homepage: "cms.view",
  pages: "cms.view",
  media: "cms.view",
  testimonials: "cms.view",
  faqs: "cms.view",
  seo: "cms.view",
  documents: "documents.view",
  reports: "reports.view",
  staff: "staff.manage",
  settings: "settings.manage",
  audit: "audit.view",
};

export function hasPermission(permissions: readonly string[], required: PermissionCode): boolean {
  return permissions.includes(required);
}
