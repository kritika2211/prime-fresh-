import { useEffect, useState, type ComponentType } from "react";
import {
  ArrowLeft,
  BarChart3,
  Building2,
  ExternalLink,
  Factory,
  FileText,
  Home,
  Menu,
  Package,
  Settings,
  ShoppingCart,
  Tag,
  Truck,
  Users,
  X,
} from "lucide-react";
import { getAdminAuthState, staffSignOut } from "@backend/routes/admin.routes";
import {
  MODULE_REQUIRED_PERMISSION,
  hasPermission,
  type AdminModuleKey,
} from "@backend/middlewares/rbac";
import type { StaffPrincipal } from "@backend/models/types";
import { AdminAuthScreen } from "@frontend/components/admin/admin-auth-screen";
import { AdminLoading } from "@frontend/components/admin/admin-ui";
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
  | "enquiries"
  | "orders"
  | "stock"
  | "payments"
  | "customers"
  | "quotations"
  | "dispatch"
  | "purchases"
  | "production"
  | "suppliers"
  | "catalog"
  | "pricing"
  | "reports"
  | "settings";

type CatalogSubTab = "products" | "categories" | "packaging";
type SettingsTabKey = "business" | "documents" | "website" | "staff" | "audit";
type WebsiteSubTab = "homepage" | "pages" | "media" | "testimonials" | "faqs" | "seo";

const CATALOG_SUBTABS: { key: CatalogSubTab; label: string }[] = [
  { key: "products", label: "Products" },
  { key: "categories", label: "Categories" },
  { key: "packaging", label: "Packaging" },
];

const WEBSITE_SUBTABS: { key: WebsiteSubTab; label: string }[] = [
  { key: "homepage", label: "Homepage" },
  { key: "pages", label: "Pages" },
  { key: "media", label: "Media" },
  { key: "testimonials", label: "Testimonials" },
  { key: "faqs", label: "FAQs" },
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

const VIEW_LABELS: Record<Exclude<AdminView, "home">, string> = {
  enquiries: "Enquiries",
  orders: "Orders",
  stock: "Stock",
  payments: "Payments",
  customers: "Customers",
  quotations: "Quotations",
  dispatch: "Deliveries",
  purchases: "Purchases",
  production: "Production Records",
  suppliers: "Suppliers",
  catalog: "Products & Packaging",
  pricing: "Pricing & Delivery",
  reports: "Reports",
  settings: "Settings",
};

type SidebarNavItem = {
  key: Exclude<AdminView, "home">;
  label: string;
  icon: ComponentType<{ className?: string }>;
};

function formattedToday(): string {
  return new Date().toLocaleDateString("en-IN", {
    weekday: "long",
    day: "numeric",
    month: "long",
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
  const [settingsTab, setSettingsTab] = useState<SettingsTabKey>("business");
  const [websiteSubTab, setWebsiteSubTab] = useState<WebsiteSubTab>("homepage");
  const [quotePrefill, setQuotePrefill] = useState<QuotationDraftPrefill | null>(null);
  const [focusTarget, setFocusTarget] = useState<DashboardFocusTarget | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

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
        ownerKeyEnabled: false,
        configError: "",
      });
    } finally {
      setLoadingAuth(false);
    }
  }

  useEffect(() => {
    void refreshAuth();
    // Re-validate session if restored from browser back-forward cache (bfcache) after logout
    function onPageShow(e: PageTransitionEvent) {
      if (e.persisted) void refreshAuth();
    }
    window.addEventListener("pageshow", onPageShow);
    return () => window.removeEventListener("pageshow", onPageShow);
  }, []);

  useEffect(() => {
    if (!mobileMenuOpen) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") setMobileMenuOpen(false);
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [mobileMenuOpen]);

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
    setMobileMenuOpen(false);
    setFocusTarget(focus ?? null);
    if (nextView === "home") {
      setViewHistory([]);
      setView("home");
      if (typeof window !== "undefined") {
        window.history.replaceState({ adminView: "home" }, "");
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
    setMobileMenuOpen(false);
    setFocusTarget(null);
    if (viewHistory.length > 0) {
      const prevView = viewHistory[viewHistory.length - 1]!;
      setViewHistory((prev) => prev.slice(0, -1));
      setView(prevView);
      return;
    }
    setView("home");
  }

  function navigateFromDashboard(mod: DashboardNavDestination, focus?: DashboardFocusTarget) {
    if (mod === "dashboard") {
      openView("home", focus);
    } else if (mod === "enquiries") {
      openView("enquiries", focus);
    } else if (mod === "orders") {
      openView("orders", focus);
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
    } else if (mod === "products" || mod === "categories" || mod === "packaging") {
      setCatalogSubTab(mod);
      openView("catalog", focus);
    } else if (mod === "reports") {
      openView("reports", focus);
    } else if (mod === "settings") {
      setSettingsTab("business");
      openView("settings", focus);
    } else if (mod === "documents") {
      setSettingsTab("documents");
      openView("settings", focus);
    } else if (mod === "staff") {
      setSettingsTab("staff");
      openView("settings", focus);
    } else if (mod === "audit") {
      setSettingsTab("audit");
      openView("settings", focus);
    } else {
      setSettingsTab("website");
      setWebsiteSubTab(mod);
      openView("settings", focus);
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
        ownerKeyEnabled={auth.ownerKeyEnabled}
        configError={auth.configError}
        onSuccess={() => void refreshAuth()}
      />
    );
  }

  const principal: StaffPrincipal = auth.principal;
  const canAccess = (mod: AdminModuleKey) =>
    hasPermission(principal.permissions, MODULE_REQUIRED_PERMISSION[mod]);

  const visibleCatalogSubTabs = CATALOG_SUBTABS.filter((t) => canAccess(t.key));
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

  const visibleSettingsTabs: { key: SettingsTabKey; label: string }[] = [
    ...(canAccess("settings") ? [{ key: "business" as const, label: "Business & GST" }] : []),
    ...(canAccess("documents") ? [{ key: "documents" as const, label: "Documents" }] : []),
    ...(visibleWebsiteSubTabs.length > 0 ? [{ key: "website" as const, label: "Website" }] : []),
    ...(canAccess("staff") ? [{ key: "staff" as const, label: "Staff & Access" }] : []),
    ...(canAccess("audit") ? [{ key: "audit" as const, label: "Activity Log" }] : []),
  ];
  const activeSettingsTab: SettingsTabKey = visibleSettingsTabs.some((t) => t.key === settingsTab)
    ? settingsTab
    : (visibleSettingsTabs[0]?.key ?? "business");

  const sidebarItems: SidebarNavItem[] = [
    ...(canAccess("customers")
      ? [{ key: "customers" as const, label: "Customers", icon: Users }]
      : []),
    ...(canAccess("quotations")
      ? [{ key: "quotations" as const, label: "Quotations", icon: FileText }]
      : []),
    ...(canAccess("dispatch")
      ? [{ key: "dispatch" as const, label: "Deliveries", icon: Truck }]
      : []),
    ...(canAccess("inventory")
      ? [
          { key: "purchases" as const, label: "Purchases", icon: ShoppingCart },
          { key: "production" as const, label: "Production Records", icon: Factory },
          { key: "suppliers" as const, label: "Suppliers", icon: Building2 },
        ]
      : []),
    ...(visibleCatalogSubTabs.length > 0
      ? [
          { key: "pricing" as const, label: "Pricing & Delivery", icon: Tag },
          { key: "catalog" as const, label: "Products & Packaging", icon: Package },
        ]
      : []),
    ...(canAccess("reports")
      ? [{ key: "reports" as const, label: "Reports", icon: BarChart3 }]
      : []),
    ...(SETTINGS_MODULES.some(canAccess)
      ? [{ key: "settings" as const, label: "Settings", icon: Settings }]
      : []),
  ];

  async function handleLogout() {
    await staffSignOut();
    setView("home");
    setViewHistory([]);
    setFocusTarget(null);
    setMobileMenuOpen(false);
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
              className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm transition cursor-pointer ${
                view === "home"
                  ? "bg-primary/15 font-semibold text-primary"
                  : "text-foreground/85 hover:bg-white/[0.05] hover:text-foreground"
              }`}
            >
              <Home className="h-4 w-4 shrink-0" />
              <span>Dashboard</span>
            </button>
          </li>

          <li aria-hidden="true" className="my-2 border-t border-border/70" />

          {sidebarItems.map((item) => {
            const Icon = item.icon;
            const active = view === item.key;
            return (
              <li key={item.key}>
                <button
                  type="button"
                  onClick={() => openView(item.key)}
                  aria-current={active ? "page" : undefined}
                  className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm transition cursor-pointer ${
                    active
                      ? "bg-primary/15 font-semibold text-primary"
                      : "text-foreground/80 hover:bg-white/[0.05] hover:text-foreground"
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  <span>{item.label}</span>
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
            onClick={() => setMobileMenuOpen(false)}
            className="flex w-full items-center justify-between rounded-lg px-3 py-2.5 text-sm text-muted-foreground transition hover:bg-white/[0.05] hover:text-foreground"
          >
            <span>Open Website</span>
            <ExternalLink className="h-3.5 w-3.5 shrink-0" />
          </a>
        </div>
      </nav>
    );
  }

  return (
    <div className="admin-shell flex min-h-screen flex-col">
      {/* Simple, Calm Top Bar */}
      <header className="sticky top-0 z-30 border-b border-border/80 bg-background/90 backdrop-blur-md">
        <div className="flex w-full items-center justify-between gap-4 px-4 py-3.5 sm:px-6 lg:px-8">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open menu"
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-border bg-card text-foreground transition hover:border-primary/40 hover:text-primary lg:hidden cursor-pointer"
            >
              <Menu className="h-4 w-4" />
            </button>

            <div className="min-w-0">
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
                <span className="brand-serif text-xl sm:text-2xl tracking-tight text-foreground group-hover:text-primary transition-colors">
                  Prime Fresh
                </span>
              </button>
              <p className="mt-0.5 text-xs sm:text-sm text-muted-foreground">
                Welcome, {firstNameOf(principal.fullName)}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3 sm:gap-5 shrink-0">
            <span className="hidden md:inline text-sm text-muted-foreground">
              {formattedToday()}
            </span>

            <button
              type="button"
              onClick={handleLogout}
              className="rounded-lg border border-border/80 px-3 py-1.5 text-sm font-medium text-muted-foreground transition hover:border-primary/40 hover:bg-white/[0.04] hover:text-foreground cursor-pointer"
            >
              Sign out
            </button>
          </div>
        </div>
      </header>

      {/* Mobile Slide-Over Left Bar */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden" role="dialog" aria-modal="true" aria-label="Admin navigation">
          <div
            className="fixed inset-0 bg-background/80 backdrop-blur-sm"
            onClick={() => setMobileMenuOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative z-10 flex h-full w-64 max-w-[82vw] flex-col border-r border-border bg-card shadow-2xl">
            <div className="flex items-center justify-between border-b border-border/80 px-4 py-3.5">
              <span className="brand-serif text-lg text-foreground">Menu</span>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Close menu"
                className="rounded-lg p-1.5 text-muted-foreground transition hover:bg-white/[0.06] hover:text-foreground cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto">{renderSidebarList()}</div>
          </aside>
        </div>
      )}

      {/* Desktop Left Sidebar + Main Workspace */}
      <div className="flex flex-1 min-h-0">
        <aside className="hidden lg:block w-60 shrink-0 border-r border-border/80 bg-card/40">
          <div className="sticky top-[73px] h-[calc(100vh-73px)] overflow-y-auto">
            {renderSidebarList()}
          </div>
        </aside>

        {/* Main Content */}
        <main key={view} className="admin-view-enter min-w-0 flex-1 px-5 py-8 sm:px-8 sm:py-10">
          <div className={`mx-auto w-full ${view === "home" ? "max-w-5xl" : "max-w-6xl"}`}>
            {/* Mobile date line on Home */}
            {view === "home" && (
              <p className="mb-6 text-sm text-muted-foreground md:hidden">{formattedToday()}</p>
            )}

            {/* Clean page header with Back navigation on every screen (desktop + mobile) */}
            {view !== "home" && (() => {
              const previousView = viewHistory[viewHistory.length - 1] ?? "home";
              const backLabel =
                previousView === "home" ? "Back to Dashboard" : `Back to ${VIEW_LABELS[previousView]}`;
              return (
                <div className="mb-6 flex flex-wrap items-center justify-between gap-3 border-b border-border/70 pb-4">
                  <div className="flex flex-wrap items-center gap-3">
                    <button
                      type="button"
                      onClick={goBack}
                      aria-label={backLabel}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-card px-3 py-1.5 text-xs sm:text-sm font-medium text-foreground transition hover:border-primary/40 hover:text-primary cursor-pointer"
                    >
                      <ArrowLeft className="h-4 w-4" />
                      <span>{backLabel}</span>
                    </button>
                    <h1 className="text-xl sm:text-2xl font-semibold tracking-tight text-foreground">
                      {VIEW_LABELS[view]}
                    </h1>
                  </div>
                  {previousView !== "home" && (
                    <button
                      type="button"
                      onClick={() => openView("home")}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-border/80 px-2.5 py-1.5 text-xs font-medium text-muted-foreground transition hover:border-primary/40 hover:text-primary cursor-pointer"
                    >
                      <Home className="h-3.5 w-3.5" />
                      <span>Dashboard</span>
                    </button>
                  )}
                </div>
              );
            })()}

            {/* MAIN DASHBOARD */}
            {view === "home" && (
              <DashboardModule principal={principal} onNavigate={navigateFromDashboard} />
            )}

            {/* FOCUSED SCREENS */}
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
                  openView("dispatch", orderId ? { preselectOrderId: orderId, openForm: true } : undefined)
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

            {/* SIDEBAR SCREENS */}
            {view === "customers" && canAccess("customers") && (
              <CustomersModule
                principal={principal}
                initialOpenForm={focusTarget?.openForm}
                onStartQuotation={(customerId) => {
                  setQuotePrefill({ customerId });
                  openView("quotations");
                }}
                onOpenOrders={(orderId) => openView("orders", orderId ? { orderId } : undefined)}
                onCollectPayment={(orderId) => openView("payments", orderId ? { orderId } : undefined)}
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
              <PricingLogisticsModule principal={principal} />
            )}

            {view === "catalog" && visibleCatalogSubTabs.length > 0 && (
              <div className="space-y-5">
                {visibleCatalogSubTabs.length > 1 && (
                  <div className="flex flex-wrap gap-2">
                    {visibleCatalogSubTabs.map((sub) => (
                      <button
                        key={sub.key}
                        type="button"
                        onClick={() => setCatalogSubTab(sub.key)}
                        className={`rounded-lg border px-3.5 py-1.5 text-sm font-medium transition cursor-pointer ${
                          activeCatalogSubTab === sub.key
                            ? "border-primary/40 bg-primary/15 text-primary"
                            : "border-border bg-card text-muted-foreground hover:text-foreground"
                        }`}
                      >
                        {sub.label}
                      </button>
                    ))}
                  </div>
                )}
                <ProductsModule principal={principal} section={activeCatalogSubTab} />
              </div>
            )}

            {view === "reports" && canAccess("reports") && (
              <BusinessModule
                principal={principal}
                section="reports"
                focusPayments={focusTarget?.reportSection === "payments"}
              />
            )}

            {view === "settings" && visibleSettingsTabs.length > 0 && (
              <div className="space-y-5">
                {visibleSettingsTabs.length > 1 && (
                  <div className="flex flex-wrap gap-2">
                    {visibleSettingsTabs.map((tab) => (
                      <button
                        key={tab.key}
                        type="button"
                        onClick={() => setSettingsTab(tab.key)}
                        className={`rounded-lg border px-3.5 py-1.5 text-sm font-medium transition cursor-pointer ${
                          activeSettingsTab === tab.key
                            ? "border-primary/40 bg-primary/15 text-primary"
                            : "border-border bg-card text-muted-foreground hover:text-foreground"
                        }`}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>
                )}
                {activeSettingsTab === "business" && <SystemModule section="settings" />}
                {activeSettingsTab === "documents" && (
                  <BusinessModule principal={principal} section="documents" />
                )}
                {activeSettingsTab === "staff" && <SystemModule section="staff" />}
                {activeSettingsTab === "audit" && <SystemModule section="audit" />}
                {activeSettingsTab === "website" && (
                  <div className="space-y-4">
                    <div className="flex flex-wrap gap-2">
                      {visibleWebsiteSubTabs.map((sub) => (
                        <button
                          key={sub.key}
                          type="button"
                          onClick={() => setWebsiteSubTab(sub.key)}
                          className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition cursor-pointer ${
                            activeWebsiteSubTab === sub.key
                              ? "border-primary/40 bg-primary/15 text-primary"
                              : "border-border bg-card text-muted-foreground hover:text-foreground"
                          }`}
                        >
                          {sub.label}
                        </button>
                      ))}
                    </div>
                    <CmsModule principal={principal} section={activeWebsiteSubTab} />
                  </div>
                )}
              </div>
            )}
          </div>
        </main>
      </div>
    </div>
  );
}
