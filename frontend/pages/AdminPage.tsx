import { useEffect, useState, type ComponentType } from "react";
import {
  ArrowLeft,
  BarChart3,
  Bell,
  Building2,
  ChevronRight,
  ClipboardList,
  ExternalLink,
  Factory,
  FileCheck2,
  FileText,
  Globe,
  HelpCircle,
  History,
  Home,
  Inbox,
  IndianRupee,
  LayoutGrid,
  LogOut,
  Package,
  Settings,
  Shield,
  Truck,
  Users,
  Warehouse,
} from "lucide-react";
import {
  fetchAdminDashboard,
  fetchAdminEnquiries,
  fetchAdminOrders,
  getAdminAuthState,
  staffSignOut,
} from "@backend/routes/admin.routes";
import {
  MODULE_REQUIRED_PERMISSION,
  hasPermission,
  type AdminModuleKey,
} from "@backend/middlewares/rbac";
import type { StaffPrincipal } from "@backend/models/types";
import { AdminAuthScreen } from "@frontend/components/admin/admin-auth-screen";
import { AdminLoading, AdminSegmentedTabs } from "@frontend/components/admin/admin-ui";
import {
  DashboardModule,
  type DashboardFocusTarget,
  type DashboardNavDestination,
} from "@frontend/components/admin/dashboard-module";
import { EnquiriesModule } from "@frontend/components/admin/enquiries-module";
import { CustomersModule } from "@frontend/components/admin/customers-module";
import {
  QuotationsModule,
  type QuotationDraftPrefill,
} from "@frontend/components/admin/quotations-module";
import { OrdersModule } from "@frontend/components/admin/orders-module";
import { ProductsModule } from "@frontend/components/admin/products-module";
import { PricingLogisticsModule } from "@frontend/components/admin/pricing-logistics-module";
import { OperationsModule } from "@frontend/components/admin/operations-module";
import { FactoryOpsModule } from "@frontend/components/admin/factory-ops-module";
import { MoneyModule } from "@frontend/components/admin/money-module";
import { CmsModule } from "@frontend/components/admin/cms-module";
import { BusinessModule } from "@frontend/components/admin/business-module";
import { SystemModule } from "@frontend/components/admin/system-module";

type AdminView =
  | "home"
  | "orders"
  | "order_history"
  | "enquiries"
  | "catalog"
  | "more"
  | "stock"
  | "payments"
  | "customers"
  | "quotations"
  | "dispatch"
  | "purchases"
  | "production"
  | "suppliers"
  | "pricing"
  | "reports"
  | "business_info"
  | "faqs"
  | "notifications"
  | "documents"
  | "website"
  | "staff"
  | "settings";

type CatalogSubTab = "products" | "stock" | "rates" | "structure";
type WebsiteSubTab = "homepage" | "pages" | "media" | "testimonials" | "seo";

const WEBSITE_SUBTABS: { key: WebsiteSubTab; label: string }[] = [
  { key: "homepage", label: "Homepage" },
  { key: "pages", label: "Pages" },
  { key: "media", label: "Media" },
  { key: "testimonials", label: "Testimonials" },
  { key: "seo", label: "SEO" },
];

const SETTINGS_MODULES: AdminModuleKey[] = [
  "settings",
  "documents",
  "staff",
  "audit",
  "homepage",
  "pages",
  "media",
  "testimonials",
  "faqs",
  "seo",
];

const VIEW_LABELS: Record<AdminView, string> = {
  home: "Home",
  orders: "Orders",
  order_history: "Order History",
  enquiries: "Enquiries",
  catalog: "Products",
  more: "More",
  stock: "Stock",
  payments: "Payments",
  customers: "Customers",
  quotations: "Quotations",
  dispatch: "Deliveries",
  purchases: "Factory & Suppliers",
  production: "Factory & Suppliers",
  suppliers: "Factory & Suppliers",
  pricing: "Rates & Delivery",
  reports: "Reports",
  business_info: "Business Info",
  faqs: "FAQs",
  notifications: "Notifications",
  documents: "Documents",
  website: "Website Content",
  staff: "Team & Access",
  settings: "Settings",
};

const ROOT_MOBILE_VIEWS = new Set<AdminView>(["home", "orders", "enquiries", "catalog", "more"]);

type SidebarNavItem = {
  key: Exclude<AdminView, "home" | "more">;
  label: string;
  icon: ComponentType<{ className?: string }>;
};

function formattedToday(): string {
  return new Date().toLocaleDateString("en-IN", {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

function firstNameOf(fullName: string): string {
  const first = fullName.trim().split(/\s+/)[0];
  return first || "Owner";
}

export function AdminPage() {
  const [auth, setAuth] = useState<Awaited<ReturnType<typeof getAdminAuthState>> | null>(null);
  const [loadingAuth, setLoadingAuth] = useState(true);
  const [view, setView] = useState<AdminView>("home");
  const [viewHistory, setViewHistory] = useState<AdminView[]>([]);
  const [catalogSubTab, setCatalogSubTab] = useState<CatalogSubTab>("products");
  const [websiteSubTab, setWebsiteSubTab] = useState<WebsiteSubTab>("homepage");
  const [quotePrefill, setQuotePrefill] = useState<QuotationDraftPrefill | null>(null);
  const [focusTarget, setFocusTarget] = useState<DashboardFocusTarget | null>(null);
  const [openCatalogCreateNonce, setOpenCatalogCreateNonce] = useState(0);
  const [badgeCounts, setBadgeCounts] = useState<{
    enquiries: number;
    orders: number;
    notifications: number;
  }>({
    enquiries: 0,
    orders: 0,
    notifications: 0,
  });
  const [badgeRefreshKey, setBadgeRefreshKey] = useState(0);

  async function refreshAuth() {
    setLoadingAuth(true);
    try {
      const state = await getAdminAuthState();
      setAuth(state);
    } catch {
      setAuth({
        authenticated: false,
        principal: null,
        needsBootstrap: false,
        needsSetupKey: false,
        ownerKeyEnabled: false,
        configError: "",
      });
    } finally {
      setLoadingAuth(false);
    }
  }

  useEffect(() => {
    void refreshAuth();
    function onPageShow(e: PageTransitionEvent) {
      if (e.persisted) void refreshAuth();
    }
    window.addEventListener("pageshow", onPageShow);
    return () => window.removeEventListener("pageshow", onPageShow);
  }, []);

  useEffect(() => {
    if (!auth?.authenticated || !auth.principal) return;
    let cancelled = false;
    const perms = auth.principal.permissions;
    const canEnq = hasPermission(perms, MODULE_REQUIRED_PERMISSION.enquiries);
    const canOrd = hasPermission(perms, MODULE_REQUIRED_PERMISSION.orders);
    const canDash = hasPermission(perms, MODULE_REQUIRED_PERMISSION.dashboard);

    async function loadCounts() {
      const [enqRes, ordRes, dashRes] = await Promise.all([
        canEnq
          ? fetchAdminEnquiries({ data: { status: "New", pageSize: 5 } }).catch(() => null)
          : Promise.resolve(null),
        canOrd ? fetchAdminOrders({ data: {} }).catch(() => null) : Promise.resolve(null),
        canDash ? fetchAdminDashboard().catch(() => null) : Promise.resolve(null),
      ]);
      if (cancelled) return;
      const enquiries = enqRes && enqRes.ok ? enqRes.data.total : 0;
      const orders =
        ordRes && ordRes.ok
          ? ordRes.data.filter(
              (o) =>
                o.intake_decision !== "Ignored" &&
                o.status !== "Delivered" &&
                o.status !== "Cancelled" &&
                (!o.pricing_confirmed ||
                  o.status === "Request Received" ||
                  o.status === "Under Review" ||
                  o.status === "Price Confirmation Pending" ||
                  o.status === "Ready for Dispatch"),
            ).length
          : 0;
      const notifications = dashRes && dashRes.ok ? (dashRes.data.unreadNotifications ?? 0) : 0;
      setBadgeCounts({ enquiries, orders, notifications });
    }
    void loadCounts();
    return () => {
      cancelled = true;
    };
  }, [auth?.authenticated, auth?.principal, view, badgeRefreshKey]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    function onPopState(e: PopStateEvent) {
      const state = e.state as { adminView?: AdminView } | null;
      if (state?.adminView) {
        setView(state.adminView);
        setViewHistory((prev) => prev.slice(0, -1));
        setFocusTarget(null);
      } else {
        setView("home");
        setViewHistory([]);
        setFocusTarget(null);
      }
    }
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  function openView(nextView: AdminView, focus?: DashboardFocusTarget) {
    setFocusTarget(focus ?? null);
    if (typeof window !== "undefined") {
      window.scrollTo({ top: 0, behavior: "instant" as ScrollBehavior });
    }
    if (ROOT_MOBILE_VIEWS.has(nextView)) {
      if (nextView === "home") {
        setViewHistory([]);
      } else if (nextView !== view) {
        setViewHistory([view]);
      }
      setView(nextView);
      if (typeof window !== "undefined") {
        window.history.replaceState({ adminView: nextView }, "");
      }
      return;
    }
    if (nextView !== view) {
      setViewHistory((prev) => [...prev.slice(-14), view]);
      if (typeof window !== "undefined") {
        window.history.pushState({ adminView: nextView }, "");
      }
    }
    setView(nextView);
  }

  function goBack() {
    setFocusTarget(null);
    if (viewHistory.length > 0) {
      const prevView = viewHistory[viewHistory.length - 1]!;
      setViewHistory((prev) => prev.slice(0, -1));
      setView(prevView);
      return;
    }
    setView("more");
  }

  function navigateFromDashboard(mod: DashboardNavDestination, focus?: DashboardFocusTarget) {
    if (mod === "dashboard") {
      openView("home", focus);
    } else if (mod === "enquiries") {
      openView("enquiries", focus);
    } else if (mod === "orders") {
      openView("orders", focus);
    } else if (mod === "order_history") {
      openView("order_history", focus);
    } else if (mod === "inventory") {
      openView("stock", focus);
    } else if (mod === "money") {
      openView("payments", focus);
    } else if (mod === "customers") {
      openView("customers", focus);
    } else if (mod === "quotations") {
      openView("quotations", focus);
    } else if (mod === "dispatch") {
      openView("dispatch", focus);
    } else if (mod === "purchases") {
      openView("purchases", focus);
    } else if (mod === "production") {
      openView("production", focus);
    } else if (mod === "suppliers") {
      openView("suppliers", focus);
    } else if (mod === "products") {
      setCatalogSubTab("products");
      openView("catalog", focus);
    } else if (mod === "categories" || mod === "packaging") {
      setCatalogSubTab("structure");
      openView("catalog", focus);
    } else if (mod === "reports") {
      openView("reports", focus);
    } else if (mod === "settings") {
      openView("business_info", focus);
    } else if (mod === "documents") {
      openView("documents", focus);
    } else if (mod === "staff") {
      openView("staff", focus);
    } else if (mod === "audit") {
      openView("notifications", focus);
    } else if (mod === "faqs") {
      openView("faqs", focus);
    } else {
      setWebsiteSubTab(mod);
      openView("website", focus);
    }
  }

  if (loadingAuth || !auth) {
    return (
      <div className="admin-shell flex min-h-screen items-center justify-center p-6">
        <div className="w-full max-w-xs">
          <AdminLoading label="Opening Prime Fresh…" />
        </div>
      </div>
    );
  }

  if (!auth.authenticated || !auth.principal) {
    return (
      <AdminAuthScreen
        needsBootstrap={auth.needsBootstrap}
        needsSetupKey={auth.needsSetupKey}
        ownerKeyEnabled={auth.ownerKeyEnabled}
        configError={auth.configError}
        onSuccess={() => void refreshAuth()}
      />
    );
  }

  const principal: StaffPrincipal = auth.principal;
  const canAccess = (mod: AdminModuleKey) =>
    hasPermission(principal.permissions, MODULE_REQUIRED_PERMISSION[mod]);

  const canNotifications = canAccess("dashboard") || canAccess("audit");

  const visibleCatalogSubTabs: { key: CatalogSubTab; label: string }[] = [
    ...(canAccess("products") ? [{ key: "products" as const, label: "Products" }] : []),
    ...(canAccess("inventory") ? [{ key: "stock" as const, label: "Stock" }] : []),
    ...(canAccess("products") ? [{ key: "rates" as const, label: "Rates" }] : []),
    ...(canAccess("categories") || canAccess("packaging")
      ? [{ key: "structure" as const, label: "Categories" }]
      : []),
  ];
  const activeCatalogSubTab: CatalogSubTab = visibleCatalogSubTabs.some(
    (t) => t.key === catalogSubTab,
  )
    ? catalogSubTab
    : (visibleCatalogSubTabs[0]?.key ?? "products");

  const visibleWebsiteSubTabs = WEBSITE_SUBTABS.filter((t) => canAccess(t.key));
  const activeWebsiteSubTab: WebsiteSubTab = visibleWebsiteSubTabs.some(
    (t) => t.key === websiteSubTab,
  )
    ? websiteSubTab
    : (visibleWebsiteSubTabs[0]?.key ?? "homepage");

  const sidebarItems: SidebarNavItem[] = [
    ...(canAccess("orders")
      ? [
          { key: "orders" as const, label: "Orders", icon: ClipboardList },
          { key: "order_history" as const, label: "Order History", icon: History },
        ]
      : []),
    ...(canAccess("enquiries")
      ? [{ key: "enquiries" as const, label: "Enquiries", icon: Inbox }]
      : []),
    ...(canAccess("quotations")
      ? [{ key: "quotations" as const, label: "Quotations", icon: FileText }]
      : []),
    ...(visibleCatalogSubTabs.length > 0
      ? [{ key: "catalog" as const, label: "Products & Stock", icon: Package }]
      : []),
    ...(canAccess("orders")
      ? [{ key: "payments" as const, label: "Payments", icon: IndianRupee }]
      : []),
    ...(canAccess("customers")
      ? [{ key: "customers" as const, label: "Customers", icon: Users }]
      : []),
    ...(canAccess("dispatch")
      ? [{ key: "dispatch" as const, label: "Deliveries", icon: Truck }]
      : []),
    ...(canAccess("inventory")
      ? [{ key: "production" as const, label: "Factory & Suppliers", icon: Factory }]
      : []),
    ...(canAccess("reports")
      ? [{ key: "reports" as const, label: "Reports", icon: BarChart3 }]
      : []),
    ...(canNotifications
      ? [{ key: "notifications" as const, label: "Notifications", icon: Bell }]
      : []),
    ...(canAccess("settings")
      ? [{ key: "business_info" as const, label: "Business Info", icon: Building2 }]
      : []),
    ...(canAccess("faqs") ? [{ key: "faqs" as const, label: "FAQs", icon: HelpCircle }] : []),
    ...(SETTINGS_MODULES.some(canAccess)
      ? [{ key: "settings" as const, label: "Settings", icon: Settings }]
      : []),
  ];

  async function handleLogout() {
    await staffSignOut();
    setView("home");
    setViewHistory([]);
    setFocusTarget(null);
    void refreshAuth();
  }

  function renderSidebarList() {
    return (
      <nav aria-label="Admin menu" className="flex h-full flex-col justify-between p-3.5">
        <ul className="space-y-1">
          <li>
            <button
              type="button"
              onClick={() => openView("home")}
              aria-current={view === "home" ? "page" : undefined}
              className={`flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left text-sm transition cursor-pointer ${
                view === "home"
                  ? "bg-primary/15 font-semibold text-primary"
                  : "text-foreground/85 hover:bg-white/[0.05] hover:text-foreground"
              }`}
            >
              <Home className="h-4 w-4 shrink-0" />
              <span>Home</span>
            </button>
          </li>

          <li aria-hidden="true" className="my-2 border-t border-border/70" />

          {sidebarItems.map((item) => {
            const Icon = item.icon;
            const active =
              view === item.key ||
              (item.key === "catalog" && (view === "stock" || view === "pricing")) ||
              (item.key === "production" && (view === "purchases" || view === "suppliers")) ||
              (item.key === "settings" &&
                (view === "documents" || view === "website" || view === "staff"));
            return (
              <li key={item.key}>
                <button
                  type="button"
                  onClick={() => openView(item.key)}
                  aria-current={active ? "page" : undefined}
                  className={`flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-left text-sm transition cursor-pointer ${
                    active
                      ? "bg-primary/15 font-semibold text-primary"
                      : "text-foreground/80 hover:bg-white/[0.05] hover:text-foreground"
                  }`}
                >
                  <span className="flex items-center gap-3 min-w-0">
                    <Icon className="h-4 w-4 shrink-0" />
                    <span className="truncate">{item.label}</span>
                  </span>
                  {item.key === "orders" && badgeCounts.orders > 0 && (
                    <span className="rounded-full bg-primary/20 px-2 py-0.5 text-[11px] font-semibold text-primary tabular-nums">
                      {badgeCounts.orders}
                    </span>
                  )}
                  {item.key === "enquiries" && badgeCounts.enquiries > 0 && (
                    <span className="rounded-full bg-primary/20 px-2 py-0.5 text-[11px] font-semibold text-primary tabular-nums">
                      {badgeCounts.enquiries}
                    </span>
                  )}
                  {item.key === "notifications" && badgeCounts.notifications > 0 && (
                    <span className="rounded-full bg-primary/20 px-2 py-0.5 text-[11px] font-semibold text-primary tabular-nums">
                      {badgeCounts.notifications}
                    </span>
                  )}
                </button>
              </li>
            );
          })}
        </ul>

        <div className="mt-6 border-t border-border/70 pt-3">
          <a
            href="/"
            target="_blank"
            rel="noopener noreferrer"
            className="flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-sm text-muted-foreground transition hover:bg-white/[0.05] hover:text-foreground"
          >
            <span>Open Website</span>
            <ExternalLink className="h-3.5 w-3.5 shrink-0" />
          </a>
        </div>
      </nav>
    );
  }

  function renderMoreHub() {
    type HubItem = {
      label: string;
      subtitle: string;
      icon: ComponentType<{ className?: string }>;
      badge?: number;
      onClick: () => void;
    };

    const groups: { title: string; items: HubItem[] }[] = [
      {
        title: "Sales & Money",
        items: [
          ...(canAccess("orders")
            ? [
                {
                  label: "Payments",
                  subtitle: "Collect dues, GST invoices & expenses",
                  icon: IndianRupee,
                  onClick: () => openView("payments"),
                },
              ]
            : []),
          ...(canAccess("quotations")
            ? [
                {
                  label: "Quotations",
                  subtitle: "Buyer price quotes & PDFs",
                  icon: FileText,
                  onClick: () => openView("quotations"),
                },
              ]
            : []),
          ...(canAccess("customers")
            ? [
                {
                  label: "Customers",
                  subtitle: "Buyer contacts, GSTIN & balances",
                  icon: Users,
                  onClick: () => openView("customers"),
                },
              ]
            : []),
          ...(canAccess("orders")
            ? [
                {
                  label: "Order History",
                  subtitle: "Completed & cancelled orders",
                  icon: History,
                  onClick: () => openView("order_history"),
                },
              ]
            : []),
        ],
      },
      {
        title: "Factory & Delivery",
        items: [
          ...(canAccess("inventory")
            ? [
                {
                  label: "Stock",
                  subtitle: "Oil, seeds, cakes & packaging stock",
                  icon: Warehouse,
                  onClick: () => openView("stock"),
                },
              ]
            : []),
          ...(canAccess("dispatch")
            ? [
                {
                  label: "Deliveries",
                  subtitle: "Truck, LR details & challans",
                  icon: Truck,
                  onClick: () => openView("dispatch"),
                },
              ]
            : []),
          ...(canAccess("inventory")
            ? [
                {
                  label: "Factory & Suppliers",
                  subtitle: "Crushing batches, purchases & vendors",
                  icon: Factory,
                  onClick: () => openView("production"),
                },
              ]
            : []),
          ...(canAccess("reports")
            ? [
                {
                  label: "Reports",
                  subtitle: "Sales, pending dues & stock exports",
                  icon: BarChart3,
                  onClick: () => openView("reports"),
                },
              ]
            : []),
        ],
      },
      {
        title: "Business & Website",
        items: [
          ...(canNotifications
            ? [
                {
                  label: "Notifications",
                  subtitle: "Order alerts & activity history",
                  icon: Bell,
                  badge: badgeCounts.notifications,
                  onClick: () => openView("notifications"),
                },
              ]
            : []),
          ...(canAccess("settings")
            ? [
                {
                  label: "Business Info",
                  subtitle: "GSTIN, address, bank & UPI details",
                  icon: Building2,
                  onClick: () => openView("business_info"),
                },
              ]
            : []),
          ...(canAccess("faqs")
            ? [
                {
                  label: "FAQs",
                  subtitle: "Questions shown on public site",
                  icon: HelpCircle,
                  onClick: () => openView("faqs"),
                },
              ]
            : []),
          ...(SETTINGS_MODULES.some(canAccess)
            ? [
                {
                  label: "Settings",
                  subtitle: "Website, documents & team access",
                  icon: Settings,
                  onClick: () => openView("settings"),
                },
              ]
            : []),
        ],
      },
    ].filter((g) => g.items.length > 0);

    return (
      <div className="space-y-4">
        {groups.map((group) => (
          <section key={group.title} className="space-y-1.5">
            <h2 className="px-1 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              {group.title}
            </h2>
            <div className="divide-y divide-border/70 overflow-hidden rounded-2xl border border-border bg-card">
              {group.items.map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.label}
                    type="button"
                    onClick={item.onClick}
                    className="flex min-h-14 w-full items-center justify-between gap-3 px-4 py-3 text-left transition hover:bg-white/[0.03] active:bg-white/[0.05] cursor-pointer"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/12 text-primary">
                        <Icon className="h-[18px] w-[18px]" />
                      </span>
                      <div className="min-w-0">
                        <p className="text-[15px] font-semibold text-foreground">{item.label}</p>
                        <p className="truncate text-[13px] text-muted-foreground">
                          {item.subtitle}
                        </p>
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      {item.badge !== undefined && item.badge > 0 && (
                        <span className="rounded-full bg-primary px-2 py-0.5 text-xs font-bold text-primary-foreground tabular-nums">
                          {item.badge}
                        </span>
                      )}
                      <ChevronRight className="h-4 w-4 text-muted-foreground" />
                    </div>
                  </button>
                );
              })}
            </div>
          </section>
        ))}

        {/* Account & Website Card */}
        <section className="rounded-2xl border border-border bg-card p-4 space-y-3.5">
          <div className="flex items-center gap-3">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-primary/15 text-base font-bold text-primary">
              {firstNameOf(principal.fullName).slice(0, 1).toUpperCase()}
            </span>
            <div className="min-w-0">
              <p className="truncate text-[15px] font-semibold text-foreground">
                {principal.fullName}
              </p>
              <p className="truncate text-[13px] text-muted-foreground">
                {principal.roleName} · {principal.email}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5 border-t border-border/70 pt-3">
            <a
              href="/"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-white/[0.1] bg-white/[0.045] px-3 py-2 text-[13px] font-medium text-foreground transition hover:bg-white/[0.08]"
            >
              <ExternalLink className="h-4 w-4" /> Public Site
            </a>
            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-[13px] font-medium text-rose-300 transition hover:bg-rose-500 hover:text-white cursor-pointer"
            >
              <LogOut className="h-4 w-4" /> Sign Out
            </button>
          </div>
        </section>
      </div>
    );
  }

  function renderSettingsHub() {
    const items: {
      label: string;
      subtitle: string;
      icon: ComponentType<{ className?: string }>;
      onClick: () => void;
    }[] = [
      ...(canAccess("settings")
        ? [
            {
              label: "Business & Bank Info",
              subtitle: "Company name, GSTIN, bank & UPI",
              icon: Building2,
              onClick: () => openView("business_info"),
            },
          ]
        : []),
      ...(visibleWebsiteSubTabs.length > 0
        ? [
            {
              label: "Website Content",
              subtitle: "Homepage, pages, media & SEO",
              icon: Globe,
              onClick: () => openView("website"),
            },
          ]
        : []),
      ...(canAccess("faqs")
        ? [
            {
              label: "Website FAQs",
              subtitle: "Questions & answers shown to buyers",
              icon: HelpCircle,
              onClick: () => openView("faqs"),
            },
          ]
        : []),
      ...(canAccess("documents")
        ? [
            {
              label: "Compliance Documents",
              subtitle: "FSSAI, GST certificates & lab reports",
              icon: FileCheck2,
              onClick: () => openView("documents"),
            },
          ]
        : []),
      ...(canAccess("staff")
        ? [
            {
              label: "Team & Access",
              subtitle: "Staff accounts, roles & permissions",
              icon: Shield,
              onClick: () => openView("staff"),
            },
          ]
        : []),
      ...(canNotifications
        ? [
            {
              label: "Notifications & Activity",
              subtitle: "Inbox alerts, sent emails & sign-in history",
              icon: Bell,
              onClick: () => openView("notifications"),
            },
          ]
        : []),
    ];

    return (
      <div className="space-y-4 max-w-2xl">
        <div className="divide-y divide-border/70 overflow-hidden rounded-2xl border border-border bg-card">
          {items.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.label}
                type="button"
                onClick={item.onClick}
                className="flex min-h-14 w-full items-center justify-between gap-3 px-4 py-3.5 text-left transition hover:bg-white/[0.03] active:bg-white/[0.05] cursor-pointer"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/12 text-primary">
                    <Icon className="h-[18px] w-[18px]" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-[15px] font-semibold text-foreground">{item.label}</p>
                    <p className="truncate text-[13px] text-muted-foreground">{item.subtitle}</p>
                  </div>
                </div>
                <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
              </button>
            );
          })}
        </div>
      </div>
    );
  }

  const isMobileRoot = ROOT_MOBILE_VIEWS.has(view);
  const mobileBottomTabs: {
    key: "home" | "orders" | "enquiries" | "catalog" | "more";
    label: string;
    icon: ComponentType<{ className?: string }>;
    badge?: number;
    active: boolean;
    onClick: () => void;
  }[] = [
    {
      key: "home",
      label: "Home",
      icon: Home,
      active: view === "home",
      onClick: () => openView("home"),
    },
    ...(canAccess("orders")
      ? [
          {
            key: "orders" as const,
            label: "Orders",
            icon: ClipboardList,
            badge: badgeCounts.orders,
            active: view === "orders",
            onClick: () => openView("orders"),
          },
        ]
      : []),
    ...(canAccess("enquiries")
      ? [
          {
            key: "enquiries" as const,
            label: "Enquiries",
            icon: Inbox,
            badge: badgeCounts.enquiries,
            active: view === "enquiries",
            onClick: () => openView("enquiries"),
          },
        ]
      : []),
    ...(visibleCatalogSubTabs.length > 0
      ? [
          {
            key: "catalog" as const,
            label: "Products",
            icon: Package,
            active: view === "catalog",
            onClick: () => openView("catalog"),
          },
        ]
      : []),
    {
      key: "more",
      label: "More",
      icon: LayoutGrid,
      active:
        view === "more" ||
        (view !== "home" && view !== "orders" && view !== "enquiries" && view !== "catalog"),
      onClick: () => openView("more"),
    },
  ];

  const isFactorySection =
    view === "stock" || view === "production" || view === "purchases" || view === "suppliers";

  return (
    <div className="admin-shell flex min-h-screen flex-col">
      {/* Clean Single Top Header */}
      <header className="sticky top-0 z-30 border-b border-border/80 bg-background/95 backdrop-blur-md">
        {/* Mobile App Header (56px) */}
        <div className="flex h-14 items-center justify-between gap-2 px-3.5 sm:px-5 lg:hidden">
          {isMobileRoot ? (
            view === "home" ? (
              <button
                type="button"
                onClick={() => openView("home")}
                className="flex min-w-0 items-center gap-2.5 text-left cursor-pointer"
              >
                <img
                  src="/images/emblem.png"
                  alt="Prime Fresh"
                  className="h-8 w-8 shrink-0 rounded-full bg-card p-0.5 ring-1 ring-primary/35"
                />
                <div className="min-w-0">
                  <span className="brand-serif block truncate text-[21px] leading-none tracking-tight text-foreground">
                    Prime Fresh
                  </span>
                  <span className="mt-0.5 block truncate text-xs text-muted-foreground">
                    Hi, {firstNameOf(principal.fullName)}
                  </span>
                </div>
              </button>
            ) : (
              <div className="flex min-w-0 items-center gap-2.5">
                <img
                  src="/images/emblem.png"
                  alt="Prime Fresh"
                  className="h-7 w-7 shrink-0 rounded-full bg-card p-0.5 ring-1 ring-primary/30"
                />
                <h1 className="truncate text-lg font-semibold tracking-tight text-foreground">
                  {VIEW_LABELS[view]}
                </h1>
              </div>
            )
          ) : (
            <div className="flex min-w-0 items-center gap-2.5">
              <button
                type="button"
                onClick={goBack}
                aria-label="Back"
                className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-border bg-card text-foreground transition hover:border-primary/40 hover:text-primary cursor-pointer"
              >
                <ArrowLeft className="h-[18px] w-[18px]" />
              </button>
              <h1 className="truncate text-[17px] font-semibold tracking-tight text-foreground">
                {VIEW_LABELS[view]}
              </h1>
            </div>
          )}

          <div className="flex shrink-0 items-center gap-2">
            {canNotifications && (
              <button
                type="button"
                onClick={() => openView("notifications")}
                aria-label={
                  badgeCounts.notifications > 0
                    ? `Notifications (${badgeCounts.notifications} unread)`
                    : "Notifications"
                }
                className={`relative inline-flex h-10 w-10 items-center justify-center rounded-xl border transition cursor-pointer ${
                  view === "notifications"
                    ? "border-primary/40 bg-primary/15 text-primary"
                    : "border-border bg-card text-muted-foreground hover:text-foreground"
                }`}
              >
                <Bell className="h-[18px] w-[18px]" />
                {badgeCounts.notifications > 0 && (
                  <span className="absolute -right-1 -top-1 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-primary px-1 text-[10px] font-bold leading-none text-primary-foreground tabular-nums">
                    {badgeCounts.notifications > 99 ? "99+" : badgeCounts.notifications}
                  </span>
                )}
              </button>
            )}
            {view === "home" && (
              <a
                href="/"
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Open website"
                className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-border bg-card text-muted-foreground transition hover:text-foreground"
              >
                <ExternalLink className="h-[18px] w-[18px]" />
              </a>
            )}
          </div>
        </div>

        {/* Desktop Header */}
        <div className="hidden lg:flex w-full items-center justify-between gap-4 px-8 py-3.5">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => openView("home")}
              className="flex items-center gap-2.5 text-left cursor-pointer group"
            >
              <img
                src="/images/emblem.png"
                alt="Prime Fresh"
                className="h-7 w-7 shrink-0 rounded-full bg-card p-0.5 ring-1 ring-primary/25"
              />
              <span className="brand-serif text-2xl tracking-tight text-foreground group-hover:text-primary transition-colors">
                Prime Fresh
              </span>
            </button>
            <p className="text-sm text-muted-foreground">
              Welcome, {firstNameOf(principal.fullName)}
            </p>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <span className="text-sm text-muted-foreground mr-2">{formattedToday()}</span>
            {canNotifications && (
              <button
                type="button"
                onClick={() => openView("notifications")}
                aria-label={
                  badgeCounts.notifications > 0
                    ? `Notifications (${badgeCounts.notifications} unread)`
                    : "Notifications"
                }
                className={`relative inline-flex h-9 w-9 items-center justify-center rounded-xl border transition cursor-pointer ${
                  view === "notifications"
                    ? "border-primary/40 bg-primary/15 text-primary"
                    : "border-border/80 bg-card text-muted-foreground hover:text-foreground"
                }`}
              >
                <Bell className="h-4 w-4" />
                {badgeCounts.notifications > 0 && (
                  <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[10px] font-bold leading-none text-primary-foreground tabular-nums">
                    {badgeCounts.notifications > 99 ? "99+" : badgeCounts.notifications}
                  </span>
                )}
              </button>
            )}
            <button
              type="button"
              onClick={handleLogout}
              className="rounded-xl border border-border/80 px-3 py-1.5 text-sm font-medium text-muted-foreground transition hover:border-primary/40 hover:bg-white/[0.04] hover:text-foreground cursor-pointer"
            >
              Sign out
            </button>
          </div>
        </div>
      </header>

      {/* Desktop Left Sidebar + Main Workspace */}
      <div className="flex flex-1 min-h-0">
        <aside className="hidden lg:block w-60 shrink-0 border-r border-border/80 bg-card/40">
          <div className="sticky top-[61px] h-[calc(100vh-61px)] overflow-y-auto">
            {renderSidebarList()}
          </div>
        </aside>

        <main
          key={view}
          className="admin-view-enter min-w-0 flex-1 px-3 pt-3 pb-20 sm:px-4 sm:pt-4 lg:px-6 lg:py-6"
        >
          <div className={`mx-auto w-full ${view === "home" ? "max-w-5xl" : "max-w-6xl"}`}>
            {/* Desktop Subpage Header */}
            {view !== "home" && view !== "more" && (
              <div className="hidden lg:flex mb-4 items-center justify-between gap-3 border-b border-border/70 pb-3">
                <div className="flex items-center gap-2.5">
                  <button
                    type="button"
                    onClick={goBack}
                    className="inline-flex h-8 items-center gap-1 rounded-lg border border-border bg-card px-2.5 text-xs font-medium text-foreground transition hover:border-primary/40 hover:text-primary cursor-pointer"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" />
                    <span>Back</span>
                  </button>
                  <h1 className="text-lg font-semibold tracking-tight text-foreground">
                    {VIEW_LABELS[view]}
                  </h1>
                </div>
                <button
                  type="button"
                  onClick={() => openView("home")}
                  className="inline-flex h-8 items-center gap-1 rounded-lg border border-border/80 px-2.5 text-xs font-medium text-muted-foreground transition hover:border-primary/40 hover:text-primary cursor-pointer"
                >
                  <Home className="h-3.5 w-3.5" />
                  <span>Home</span>
                </button>
              </div>
            )}

            {/* Factory Quick Switcher (Mobile & Desktop) */}
            {isFactorySection && canAccess("inventory") && (
              <div className="mb-4">
                <AdminSegmentedTabs
                  ariaLabel="Factory sections"
                  active={view as "stock" | "production" | "purchases" | "suppliers"}
                  onChange={(next) => openView(next)}
                  tabs={[
                    { key: "stock", label: "Stock" },
                    { key: "production", label: "Production" },
                    { key: "purchases", label: "Purchases" },
                    { key: "suppliers", label: "Suppliers" },
                  ]}
                />
              </div>
            )}

            {view === "home" && (
              <DashboardModule principal={principal} onNavigate={navigateFromDashboard} />
            )}

            {view === "more" && renderMoreHub()}

            {view === "enquiries" && canAccess("enquiries") && (
              <EnquiriesModule
                principal={principal}
                initialEnquiryId={focusTarget?.enquiryId}
                initialStatus={focusTarget?.enquiryStatus}
                onStartQuotation={(ctx) => {
                  setQuotePrefill(ctx);
                  openView("quotations");
                }}
              />
            )}

            {view === "orders" && canAccess("orders") && (
              <OrdersModule
                principal={principal}
                highlightOrderId={focusTarget?.orderId}
                initialOpenForm={focusTarget?.openForm}
                onOpenDispatch={(orderId) =>
                  openView(
                    "dispatch",
                    orderId ? { preselectOrderId: orderId, openForm: true } : undefined,
                  )
                }
                onRecordPayment={(orderId) => openView("payments", { orderId })}
              />
            )}

            {view === "order_history" && canAccess("orders") && (
              <OrdersModule
                principal={principal}
                initialFilter="history"
                historyOnly
                highlightOrderId={focusTarget?.orderId}
                onOpenDispatch={(orderId) =>
                  openView(
                    "dispatch",
                    orderId ? { preselectOrderId: orderId, openForm: true } : undefined,
                  )
                }
                onRecordPayment={(orderId) => openView("payments", { orderId })}
              />
            )}

            {view === "stock" && canAccess("inventory") && (
              <OperationsModule
                principal={principal}
                section="inventory"
                highlightItemName={focusTarget?.stockItemName}
                initialOpenForm={focusTarget?.openForm}
              />
            )}

            {view === "payments" && canAccess("orders") && (
              <MoneyModule principal={principal} highlightOrderId={focusTarget?.orderId} />
            )}

            {view === "customers" && canAccess("customers") && (
              <CustomersModule
                principal={principal}
                initialOpenForm={focusTarget?.openForm}
                onStartQuotation={(customerId) => {
                  setQuotePrefill({ customerId });
                  openView("quotations");
                }}
                onOpenOrders={(orderId) => openView("orders", orderId ? { orderId } : undefined)}
                onCollectPayment={(orderId) =>
                  openView("payments", orderId ? { orderId } : undefined)
                }
              />
            )}

            {view === "quotations" && canAccess("quotations") && (
              <QuotationsModule
                principal={principal}
                prefill={quotePrefill}
                initialOpenForm={focusTarget?.openForm}
                onPrefillConsumed={() => setQuotePrefill(null)}
                onOrderCreated={() => openView("orders")}
              />
            )}

            {view === "dispatch" && canAccess("dispatch") && (
              <OperationsModule
                principal={principal}
                section="dispatch"
                initialOpenForm={focusTarget?.openForm}
                preselectOrderId={focusTarget?.preselectOrderId}
              />
            )}

            {(view === "purchases" || view === "production" || view === "suppliers") &&
              canAccess("inventory") && (
                <FactoryOpsModule
                  principal={principal}
                  section={view}
                  initialOpenForm={focusTarget?.openForm}
                />
              )}

            {view === "pricing" && canAccess("products") && (
              <PricingLogisticsModule
                principal={principal}
                onAddProduct={() => {
                  setCatalogSubTab("products");
                  setOpenCatalogCreateNonce((n) => n + 1);
                  openView("catalog");
                }}
              />
            )}

            {view === "catalog" && visibleCatalogSubTabs.length > 0 && (
              <div className="space-y-4">
                {visibleCatalogSubTabs.length > 1 && (
                  <AdminSegmentedTabs
                    ariaLabel="Products and stock sections"
                    active={activeCatalogSubTab}
                    onChange={setCatalogSubTab}
                    tabs={visibleCatalogSubTabs}
                  />
                )}
                {activeCatalogSubTab === "stock" && canAccess("inventory") ? (
                  <OperationsModule
                    principal={principal}
                    section="inventory"
                    highlightItemName={focusTarget?.stockItemName}
                    initialOpenForm={focusTarget?.openForm}
                  />
                ) : activeCatalogSubTab === "rates" && canAccess("products") ? (
                  <PricingLogisticsModule
                    principal={principal}
                    onAddProduct={() => {
                      setCatalogSubTab("products");
                      setOpenCatalogCreateNonce((n) => n + 1);
                    }}
                  />
                ) : (
                  <ProductsModule
                    principal={principal}
                    section={activeCatalogSubTab === "structure" ? "structure" : "products"}
                    openNewTrigger={openCatalogCreateNonce}
                  />
                )}
              </div>
            )}

            {view === "reports" && canAccess("reports") && (
              <BusinessModule
                principal={principal}
                section="reports"
                focusPayments={focusTarget?.reportSection === "payments"}
              />
            )}

            {view === "business_info" && canAccess("settings") && (
              <SystemModule section="settings" principal={principal} />
            )}

            {view === "documents" && canAccess("documents") && (
              <BusinessModule principal={principal} section="documents" />
            )}

            {view === "staff" && canAccess("staff") && (
              <SystemModule section="staff" principal={principal} />
            )}

            {view === "notifications" && canNotifications && (
              <SystemModule
                section="audit"
                principal={principal}
                onNotificationsRead={() => {
                  setBadgeCounts((prev) => ({ ...prev, notifications: 0 }));
                  setBadgeRefreshKey((k) => k + 1);
                }}
                onNavigateEntity={(entityType, entityId) => {
                  if (entityType === "order" && canAccess("orders")) {
                    openView("orders", { orderId: entityId });
                  } else if (entityType === "enquiry" && canAccess("enquiries")) {
                    openView("enquiries", { enquiryId: entityId });
                  }
                }}
              />
            )}

            {view === "faqs" && canAccess("faqs") && (
              <CmsModule principal={principal} section="faqs" />
            )}

            {view === "website" && visibleWebsiteSubTabs.length > 0 && (
              <div className="space-y-4">
                <AdminSegmentedTabs
                  ariaLabel="Website sections"
                  active={activeWebsiteSubTab}
                  onChange={setWebsiteSubTab}
                  tabs={visibleWebsiteSubTabs}
                />
                <CmsModule principal={principal} section={activeWebsiteSubTab} />
              </div>
            )}

            {view === "settings" && SETTINGS_MODULES.some(canAccess) && renderSettingsHub()}
          </div>
        </main>
      </div>

      {/* Fixed 5-Tab Mobile Bottom Navigation */}
      <nav
        aria-label="Primary mobile navigation"
        className="admin-bottom-nav fixed inset-x-0 bottom-0 z-40 flex items-stretch border-t border-white/[0.08] bg-[#12100E]/95 backdrop-blur-xl lg:hidden"
      >
        {mobileBottomTabs.map((tab) => {
          const Icon = tab.icon;
          return (
            <button
              key={tab.key}
              type="button"
              onClick={tab.onClick}
              aria-current={tab.active ? "page" : undefined}
              className={`relative flex min-h-[54px] flex-1 flex-col items-center justify-center gap-0.5 px-0.5 py-1 transition cursor-pointer ${
                tab.active ? "text-primary" : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <span
                className={`relative flex h-6 w-9 items-center justify-center rounded-full transition ${
                  tab.active ? "bg-primary/15" : ""
                }`}
              >
                <Icon className="h-[18px] w-[18px]" />
                {tab.badge !== undefined && tab.badge > 0 && (
                  <span className="absolute -right-1 -top-0.5 flex h-3.5 min-w-3.5 items-center justify-center rounded-full bg-primary px-1 text-[9px] font-bold leading-none text-primary-foreground tabular-nums">
                    {tab.badge > 99 ? "99+" : tab.badge}
                  </span>
                )}
              </span>
              <span
                className={`text-[10px] leading-tight ${
                  tab.active ? "font-semibold" : "font-medium"
                }`}
              >
                {tab.label}
              </span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
