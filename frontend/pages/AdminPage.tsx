import { useEffect, useState, type ComponentType } from "react";
import {
  BarChart3,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Factory,
  Home,
  IndianRupee,
  LogOut,
  Menu,
  Settings,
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
} from "@frontend/components/admin/dashboard-module";
import { EnquiriesModule } from "@frontend/components/admin/enquiries-module";
import { CustomersModule } from "@frontend/components/admin/customers-module";
import {
  QuotationsModule,
  type QuotationDraftPrefill,
} from "@frontend/components/admin/quotations-module";
import { OrdersModule } from "@frontend/components/admin/orders-module";
import { ProductsModule } from "@frontend/components/admin/products-module";
import { OperationsModule } from "@frontend/components/admin/operations-module";
import { FactoryOpsModule } from "@frontend/components/admin/factory-ops-module";
import { MoneyModule } from "@frontend/components/admin/money-module";
import { CmsModule } from "@frontend/components/admin/cms-module";
import { BusinessModule } from "@frontend/components/admin/business-module";
import { SystemModule } from "@frontend/components/admin/system-module";

type MainSectionKey = "home" | "sales" | "factory" | "money" | "reports" | "settings";

type MainNavItem = {
  key: Exclude<MainSectionKey, "settings">;
  label: string;
  subtitle: string;
  icon: ComponentType<{ className?: string }>;
  modules: AdminModuleKey[];
};

const MAIN_SECTIONS: MainNavItem[] = [
  {
    key: "home",
    label: "Home",
    subtitle: "Overall business position, urgent items & recent activity",
    icon: Home,
    modules: ["dashboard"],
  },
  {
    key: "sales",
    label: "Buyers & Sales",
    subtitle: "Customer enquiries, buyers, price offers & confirmed orders",
    icon: Users,
    modules: ["enquiries", "customers", "quotations", "orders"],
  },
  {
    key: "factory",
    label: "Factory & Stock",
    subtitle: "Available stock, deliveries, finished products & packaging",
    icon: Factory,
    modules: ["inventory", "dispatch", "products", "categories", "packaging"],
  },
  {
    key: "money",
    label: "Money",
    subtitle: "Customer payments received & balances still to collect",
    icon: IndianRupee,
    modules: ["orders"],
  },
  {
    key: "reports",
    label: "Business Reports",
    subtitle: "Sales overview, stock summary, payments & buyer performance",
    icon: BarChart3,
    modules: ["reports"],
  },
];

const SALES_TABS: {
  key: "enquiries" | "customers" | "quotations" | "orders";
  label: string;
}[] = [
  { key: "enquiries", label: "Enquiries" },
  { key: "customers", label: "Buyers" },
  { key: "quotations", label: "Price Offers" },
  { key: "orders", label: "Orders" },
];

type FactoryTabKey =
  | "inventory"
  | "production"
  | "purchases"
  | "suppliers"
  | "dispatch"
  | "catalog";

const CATALOG_SUBTABS: {
  key: "products" | "categories" | "packaging";
  label: string;
}[] = [
  { key: "products", label: "Finished Products" },
  { key: "categories", label: "Categories" },
  { key: "packaging", label: "Packaging" },
];

type SettingsTabKey = "business" | "documents" | "website" | "staff" | "audit";

const WEBSITE_SUBTABS: {
  key: "homepage" | "pages" | "media" | "testimonials" | "faqs" | "seo";
  label: string;
}[] = [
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

function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "PF";
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return `${parts[0]![0] ?? ""}${parts[parts.length - 1]![0] ?? ""}`.toUpperCase();
}

export function AdminPage() {
  const [auth, setAuth] = useState<Awaited<ReturnType<typeof getAdminAuthState>> | null>(null);
  const [loadingAuth, setLoadingAuth] = useState(true);
  const [section, setSection] = useState<MainSectionKey>("home");
  const [salesTab, setSalesTab] = useState<"enquiries" | "customers" | "quotations" | "orders">(
    "enquiries",
  );
  const [factoryTab, setFactoryTab] = useState<FactoryTabKey>("inventory");
  const [catalogSubTab, setCatalogSubTab] = useState<"products" | "categories" | "packaging">(
    "products",
  );
  const [settingsTab, setSettingsTab] = useState<SettingsTabKey>("business");
  const [websiteSubTab, setWebsiteSubTab] = useState<
    "homepage" | "pages" | "media" | "testimonials" | "faqs" | "seo"
  >("homepage");
  const [collapsed, setCollapsed] = useState(false);
  const [mobileMenu, setMobileMenu] = useState(false);
  const [quotePrefill, setQuotePrefill] = useState<QuotationDraftPrefill | null>(null);
  const [focusTarget, setFocusTarget] = useState<DashboardFocusTarget | null>(null);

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
      });
    } finally {
      setLoadingAuth(false);
    }
  }

  useEffect(() => {
    void refreshAuth();
  }, []);

  function navigateToModule(mod: AdminModuleKey | "money", focus?: DashboardFocusTarget) {
    setMobileMenu(false);
    setFocusTarget(focus ?? null);
    if (mod === "dashboard") {
      setSection("home");
    } else if (mod === "money") {
      setSection("money");
    } else if (
      mod === "enquiries" ||
      mod === "customers" ||
      mod === "quotations" ||
      mod === "orders"
    ) {
      setSection("sales");
      setSalesTab(mod);
    } else if (mod === "inventory" || mod === "dispatch") {
      setSection("factory");
      setFactoryTab(mod);
    } else if (mod === "products" || mod === "categories" || mod === "packaging") {
      setSection("factory");
      setFactoryTab("catalog");
      setCatalogSubTab(mod);
    } else if (mod === "reports") {
      setSection("reports");
    } else if (mod === "settings") {
      setSection("settings");
      setSettingsTab("business");
    } else if (mod === "documents") {
      setSection("settings");
      setSettingsTab("documents");
    } else if (mod === "staff") {
      setSection("settings");
      setSettingsTab("staff");
    } else if (mod === "audit") {
      setSection("settings");
      setSettingsTab("audit");
    } else {
      setSection("settings");
      setSettingsTab("website");
      setWebsiteSubTab(mod);
    }
  }

  if (loadingAuth || !auth) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background p-6">
        <AdminLoading label="Checking staff session…" />
      </div>
    );
  }

  if (!auth.authenticated || !auth.principal) {
    return (
      <AdminAuthScreen
        needsBootstrap={auth.needsBootstrap}
        ownerKeyEnabled={auth.ownerKeyEnabled}
        onSuccess={() => void refreshAuth()}
      />
    );
  }

  const principal: StaffPrincipal = auth.principal;
  const canAccess = (mod: AdminModuleKey) =>
    hasPermission(principal.permissions, MODULE_REQUIRED_PERMISSION[mod]);

  const visibleMainSections = MAIN_SECTIONS.filter((item) => item.modules.some(canAccess));
  const hasSettingsAccess = SETTINGS_MODULES.some(canAccess);

  const allowedSectionKeys: MainSectionKey[] = [
    ...visibleMainSections.map((s) => s.key),
    ...(hasSettingsAccess ? (["settings"] as const) : []),
  ];
  const currentSection: MainSectionKey = allowedSectionKeys.includes(section)
    ? section
    : (allowedSectionKeys[0] ?? "home");

  const visibleSalesTabs = SALES_TABS.filter((t) => canAccess(t.key));
  const activeSalesTab = visibleSalesTabs.some((t) => t.key === salesTab)
    ? salesTab
    : (visibleSalesTabs[0]?.key ?? "enquiries");

  const visibleCatalogSubTabs = CATALOG_SUBTABS.filter((t) => canAccess(t.key));
  const activeCatalogSubTab = visibleCatalogSubTabs.some((t) => t.key === catalogSubTab)
    ? catalogSubTab
    : (visibleCatalogSubTabs[0]?.key ?? "products");

  const visibleFactoryTabs: { key: FactoryTabKey; label: string }[] = [
    ...(canAccess("inventory")
      ? [
          { key: "inventory" as const, label: "Stock" },
          { key: "production" as const, label: "Production" },
          { key: "purchases" as const, label: "Purchases" },
          { key: "suppliers" as const, label: "Suppliers" },
        ]
      : []),
    ...(canAccess("dispatch") ? [{ key: "dispatch" as const, label: "Deliveries" }] : []),
    ...(visibleCatalogSubTabs.length > 0
      ? [{ key: "catalog" as const, label: "Products & Packaging" }]
      : []),
  ];
  const activeFactoryTab = visibleFactoryTabs.some((t) => t.key === factoryTab)
    ? factoryTab
    : (visibleFactoryTabs[0]?.key ?? "inventory");

  const visibleWebsiteSubTabs = WEBSITE_SUBTABS.filter((t) => canAccess(t.key));
  const activeWebsiteSubTab = visibleWebsiteSubTabs.some((t) => t.key === websiteSubTab)
    ? websiteSubTab
    : (visibleWebsiteSubTabs[0]?.key ?? "homepage");

  const visibleSettingsTabs: { key: SettingsTabKey; label: string }[] = [
    ...(canAccess("settings")
      ? [{ key: "business" as const, label: "Business Information" }]
      : []),
    ...(canAccess("documents")
      ? [{ key: "documents" as const, label: "GST & Compliance Documents" }]
      : []),
    ...(visibleWebsiteSubTabs.length > 0
      ? [{ key: "website" as const, label: "Website Management" }]
      : []),
    ...(canAccess("staff") ? [{ key: "staff" as const, label: "Staff & Permissions" }] : []),
    ...(canAccess("audit") ? [{ key: "audit" as const, label: "Activity History" }] : []),
  ];
  const activeSettingsTab = visibleSettingsTabs.some((t) => t.key === settingsTab)
    ? settingsTab
    : (visibleSettingsTabs[0]?.key ?? "business");

  const currentHeader =
    currentSection === "settings"
      ? {
          title: "Settings",
          subtitle: "Business information, compliance documents, website, staff & activity history",
        }
      : {
          title: MAIN_SECTIONS.find((s) => s.key === currentSection)?.label ?? "Home",
          subtitle: MAIN_SECTIONS.find((s) => s.key === currentSection)?.subtitle ?? "",
        };

  async function handleLogout() {
    await staffSignOut();
    setSection("home");
    setFocusTarget(null);
    void refreshAuth();
  }

  const renderNavItems = (isMobile = false) => {
    const rail = collapsed && !isMobile;
    return (
      <nav aria-label="Main navigation" className="flex-1 overflow-y-auto px-3 py-5">
        <ul className="space-y-1.5">
          {visibleMainSections.map((item) => {
            const Icon = item.icon;
            const isActive = currentSection === item.key;
            return (
              <li key={item.key}>
                <button
                  type="button"
                  title={rail ? item.label : undefined}
                  onClick={() => {
                    setSection(item.key);
                    setFocusTarget(null);
                    setMobileMenu(false);
                  }}
                  className={`group relative flex w-full items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium transition ${
                    isActive
                      ? "bg-primary/15 text-primary"
                      : "text-foreground/80 hover:bg-white/[0.05] hover:text-foreground"
                  } ${rail ? "justify-center px-0" : ""}`}
                >
                  {isActive && !rail && (
                    <span
                      aria-hidden="true"
                      className="absolute left-0 top-2 bottom-2 w-[3px] rounded-r-full bg-primary"
                    />
                  )}
                  <Icon
                    className={`h-[18px] w-[18px] shrink-0 ${
                      isActive ? "text-primary" : "text-muted-foreground group-hover:text-foreground"
                    }`}
                  />
                  {!rail && <span className="truncate">{item.label}</span>}
                </button>
              </li>
            );
          })}
        </ul>
      </nav>
    );
  };

  return (
    <div className="flex min-h-screen bg-background text-foreground">
      {/* Minimal Desktop Sidebar */}
      <aside
        className={`hidden lg:flex flex-col bg-[var(--sidebar)] text-[var(--sidebar-foreground)] border-r border-border transition-all duration-200 shrink-0 ${
          collapsed ? "w-[74px]" : "w-64"
        }`}
      >
        <div
          className={`flex items-center border-b border-border px-4 py-4 ${
            collapsed ? "justify-center" : "justify-between gap-2"
          }`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <img
              src="/images/emblem.png"
              alt="Prime Fresh Oil Mills"
              className="h-8 w-8 shrink-0 rounded-full bg-background/60 p-1"
            />
            {!collapsed && (
              <div className="min-w-0">
                <p className="truncate font-display text-lg leading-none text-foreground">
                  Prime Fresh
                </p>
                <p className="truncate text-[10px] uppercase tracking-[0.2em] text-primary mt-1">
                  Factory Desk
                </p>
              </div>
            )}
          </div>
          {!collapsed && (
            <button
              type="button"
              aria-label="Collapse sidebar"
              onClick={() => setCollapsed(true)}
              className="rounded-lg p-1.5 text-muted-foreground transition hover:bg-white/[0.06] hover:text-foreground"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
          )}
        </div>

        {collapsed && (
          <div className="flex justify-center border-b border-border py-2">
            <button
              type="button"
              aria-label="Expand sidebar"
              onClick={() => setCollapsed(false)}
              className="rounded-lg p-1.5 text-muted-foreground transition hover:bg-white/[0.06] hover:text-foreground"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        )}

        {renderNavItems(false)}

        <div className="border-t border-border p-3 space-y-1.5">
          {hasSettingsAccess && (
            <button
              type="button"
              title={collapsed ? "Settings" : undefined}
              onClick={() => {
                setSection("settings");
                setFocusTarget(null);
              }}
              className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-medium transition ${
                currentSection === "settings"
                  ? "bg-primary/15 text-primary"
                  : "text-muted-foreground hover:bg-white/[0.05] hover:text-foreground"
              } ${collapsed ? "justify-center px-0" : ""}`}
            >
              <Settings className="h-4 w-4 shrink-0" />
              {!collapsed && <span>Settings</span>}
            </button>
          )}

          {!collapsed && (
            <div className="flex items-center gap-2.5 rounded-xl bg-background/40 px-2.5 py-2">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary/15 text-xs font-semibold text-primary">
                {initialsOf(principal.fullName)}
              </div>
              <div className="min-w-0">
                <p className="truncate text-xs font-semibold text-foreground">
                  {principal.fullName}
                </p>
                <p className="truncate text-[11px] text-muted-foreground">{principal.roleName}</p>
              </div>
            </div>
          )}

          <button
            type="button"
            title={collapsed ? "Sign Out" : undefined}
            onClick={handleLogout}
            className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-medium text-muted-foreground transition hover:bg-destructive/10 hover:text-destructive ${
              collapsed ? "justify-center px-0" : ""
            }`}
          >
            <LogOut className="h-4 w-4 shrink-0" />
            {!collapsed && <span>Sign Out</span>}
          </button>
        </div>
      </aside>

      {/* Mobile Sidebar Overlay */}
      {mobileMenu && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-black/60 backdrop-blur-xs"
            onClick={() => setMobileMenu(false)}
          />
          <aside className="relative flex w-72 max-w-[85vw] flex-col border-r border-border bg-[var(--sidebar)] text-foreground shadow-2xl">
            <div className="flex items-center justify-between border-b border-border px-4 py-4">
              <div className="flex items-center gap-2.5">
                <img
                  src="/images/emblem.png"
                  alt=""
                  className="h-7 w-7 rounded-full bg-background/60 p-1"
                />
                <span className="font-display text-lg">Prime Fresh</span>
              </div>
              <button
                type="button"
                aria-label="Close navigation"
                onClick={() => setMobileMenu(false)}
                className="rounded-lg p-1.5 text-muted-foreground hover:bg-white/[0.06] hover:text-foreground"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            {renderNavItems(true)}
            <div className="border-t border-border p-4 space-y-2.5">
              {hasSettingsAccess && (
                <button
                  type="button"
                  onClick={() => {
                    setSection("settings");
                    setFocusTarget(null);
                    setMobileMenu(false);
                  }}
                  className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-sm font-medium ${
                    currentSection === "settings"
                      ? "bg-primary/15 text-primary"
                      : "text-muted-foreground hover:bg-white/[0.05] hover:text-foreground"
                  }`}
                >
                  <Settings className="h-4 w-4" /> Settings
                </button>
              )}
              <button
                type="button"
                onClick={handleLogout}
                className="flex w-full items-center justify-center gap-2 rounded-xl border border-border bg-background/60 px-3 py-2 text-xs font-medium text-muted-foreground hover:border-destructive/50 hover:text-destructive"
              >
                <LogOut className="h-4 w-4" /> Sign Out ({principal.fullName})
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex items-center justify-between gap-4 border-b border-border bg-background/85 px-5 py-4 backdrop-blur-md sm:px-8">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              aria-label="Open menu"
              onClick={() => setMobileMenu(true)}
              className="rounded-lg border border-border bg-card p-2 text-foreground lg:hidden"
            >
              <Menu className="h-4 w-4" />
            </button>
            <div className="min-w-0">
              <h1 className="truncate font-display text-2xl sm:text-[28px] leading-tight text-foreground">
                {currentHeader.title}
              </h1>
              {currentHeader.subtitle && (
                <p className="mt-0.5 truncate text-xs text-muted-foreground hidden sm:block">
                  {currentHeader.subtitle}
                </p>
              )}
            </div>
          </div>

          <a
            href="/"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-border bg-card px-3.5 py-2 text-xs font-medium text-foreground transition hover:border-primary/60 hover:text-primary"
          >
            <span>View Website</span>
            <ExternalLink className="h-3.5 w-3.5" />
          </a>
        </header>

        <main className="mx-auto w-full max-w-6xl flex-1 px-5 py-7 sm:px-8 sm:py-9">
          {/* 1. HOME */}
          {currentSection === "home" && (
            <DashboardModule onNavigate={navigateToModule} />
          )}

          {/* 2. BUYERS & SALES */}
          {currentSection === "sales" && (
            <div className="space-y-6">
              {visibleSalesTabs.length > 1 && (
                <SectionTabs
                  tabs={visibleSalesTabs}
                  active={activeSalesTab}
                  onChange={(tab) => {
                    setSalesTab(tab);
                    setFocusTarget(null);
                  }}
                />
              )}
              {activeSalesTab === "enquiries" && (
                <EnquiriesModule
                  principal={principal}
                  initialEnquiryId={focusTarget?.enquiryId}
                  initialStatus={focusTarget?.enquiryStatus}
                  onStartQuotation={(ctx) => {
                    setQuotePrefill(ctx);
                    setSalesTab("quotations");
                  }}
                />
              )}
              {activeSalesTab === "customers" && (
                <CustomersModule
                  principal={principal}
                  onStartQuotation={(customerId) => {
                    setQuotePrefill({ customerId });
                    setSalesTab("quotations");
                  }}
                />
              )}
              {activeSalesTab === "quotations" && (
                <QuotationsModule
                  principal={principal}
                  prefill={quotePrefill}
                  onPrefillConsumed={() => setQuotePrefill(null)}
                  onOrderCreated={() => {
                    setSalesTab("orders");
                    setFocusTarget(null);
                  }}
                />
              )}
              {activeSalesTab === "orders" && (
                <OrdersModule
                  principal={principal}
                  highlightOrderId={focusTarget?.orderId}
                  onOpenDispatch={() => {
                    setSection("factory");
                    setFactoryTab("dispatch");
                    setFocusTarget(null);
                  }}
                />
              )}
            </div>
          )}

          {/* 3. FACTORY & STOCK */}
          {currentSection === "factory" && (
            <div className="space-y-6">
              {visibleFactoryTabs.length > 1 && (
                <SectionTabs
                  tabs={visibleFactoryTabs}
                  active={activeFactoryTab}
                  onChange={(tab) => {
                    setFactoryTab(tab);
                    setFocusTarget(null);
                  }}
                />
              )}
              {(activeFactoryTab === "inventory" || activeFactoryTab === "dispatch") && (
                <OperationsModule
                  principal={principal}
                  section={activeFactoryTab}
                  highlightItemName={focusTarget?.stockItemName}
                />
              )}
              {(activeFactoryTab === "suppliers" ||
                activeFactoryTab === "purchases" ||
                activeFactoryTab === "production") && (
                <FactoryOpsModule principal={principal} section={activeFactoryTab} />
              )}
              {activeFactoryTab === "catalog" && (
                <div className="space-y-5">
                  {visibleCatalogSubTabs.length > 1 && (
                    <div className="flex flex-wrap gap-2">
                      {visibleCatalogSubTabs.map((sub) => (
                        <button
                          key={sub.key}
                          type="button"
                          onClick={() => setCatalogSubTab(sub.key)}
                          className={`rounded-full border px-3.5 py-1.5 text-xs font-medium transition ${
                            activeCatalogSubTab === sub.key
                              ? "border-primary bg-primary/15 text-primary"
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
            </div>
          )}

          {/* 4. MONEY */}
          {currentSection === "money" && (
            <MoneyModule
              principal={principal}
              highlightOrderId={focusTarget?.orderId}
            />
          )}

          {/* 5. BUSINESS REPORTS */}
          {currentSection === "reports" && (
            <BusinessModule
              principal={principal}
              section="reports"
              focusPayments={focusTarget?.reportSection === "payments"}
            />
          )}

          {/* 6. SETTINGS */}
          {currentSection === "settings" && (
            <div className="space-y-6">
              {visibleSettingsTabs.length > 1 && (
                <SectionTabs
                  tabs={visibleSettingsTabs}
                  active={activeSettingsTab}
                  onChange={setSettingsTab}
                />
              )}
              {activeSettingsTab === "business" && <SystemModule section="settings" />}
              {activeSettingsTab === "documents" && (
                <BusinessModule principal={principal} section="documents" />
              )}
              {activeSettingsTab === "staff" && <SystemModule section="staff" />}
              {activeSettingsTab === "audit" && <SystemModule section="audit" />}
              {activeSettingsTab === "website" && (
                <div className="space-y-5">
                  <div className="flex flex-wrap gap-2">
                    {visibleWebsiteSubTabs.map((sub) => (
                      <button
                        key={sub.key}
                        type="button"
                        onClick={() => setWebsiteSubTab(sub.key)}
                        className={`rounded-full border px-3.5 py-1.5 text-xs font-medium transition ${
                          activeWebsiteSubTab === sub.key
                            ? "border-primary bg-primary/15 text-primary"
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
        </main>
      </div>
    </div>
  );
}

function SectionTabs<T extends string>({
  tabs,
  active,
  onChange,
}: {
  tabs: { key: T; label: string }[];
  active: T;
  onChange: (key: T) => void;
}) {
  return (
    <div
      role="tablist"
      className="flex flex-wrap items-center gap-1.5 border-b border-border pb-3"
    >
      {tabs.map((tab) => {
        const isActive = tab.key === active;
        return (
          <button
            key={tab.key}
            role="tab"
            type="button"
            aria-selected={isActive}
            onClick={() => onChange(tab.key)}
            className={`rounded-lg px-3.5 py-2 text-sm font-medium transition ${
              isActive
                ? "bg-primary/15 text-primary"
                : "text-muted-foreground hover:bg-white/[0.04] hover:text-foreground"
            }`}
          >
            {tab.label}
          </button>
        );
      })}
    </div>
  );
}
