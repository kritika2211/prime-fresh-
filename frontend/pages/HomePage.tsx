import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ClipboardList, Menu, MessageCircle, ShoppingBag, User, X } from "lucide-react";
import { useBusiness } from "@frontend/services/business-context";
import { validateEnquiry } from "@frontend/services/workflow";
import { submitPublicRfq } from "@backend/routes/public.routes";
import { getCustomerAuthStateFn, syncCustomerCartFn } from "@backend/routes/customer.routes";
import type {
  CustomerOrderRecord,
  CustomerPrincipal,
} from "@backend/services/customer-portal.server";
import { formatINR, type ProductDetail, type QuantityUnit } from "@backend/models/types";
import {
  DEFAULT_PRICING_LOGISTICS,
  EX_FACTORY_PRICING_NOTE,
  type DeliveryLocationInput,
  type PricingLogisticsConfig,
  type PublicStockSnapshot,
} from "@backend/models/pricing";
import {
  buildPackCartItem,
  getProductPackagingChoices,
  loadCartFromStorage,
  loadDeliveryLocation,
  mapCategoryToFamily,
  parseStoredCart,
  reconcileCartWithCatalog,
  removeCartItem,
  replaceCartItem,
  saveCartToStorage,
  saveDeliveryLocation,
  updateCartItemQuantity,
  upsertCartItem,
  type CartItem,
} from "@frontend/services/cart";
import { CatalogProductCard } from "@frontend/components/storefront/CatalogProductCard";
import {
  ProductDetailModal,
  type StorefrontProductView,
} from "@frontend/components/storefront/ProductDetailModal";
import { OrderBasketDrawer } from "@frontend/components/storefront/OrderBasketDrawer";
import { MyOrdersDrawer } from "@frontend/components/storefront/MyOrdersDrawer";
import { NotificationBell } from "@frontend/components/storefront/NotificationBell";
import { LOGO_IMAGE_URL, OG_IMAGE_URL, SITE_NAME, SITE_ORIGIN } from "@frontend/utils/seo";

type Cat = "Oils" | "Seeds" | "Cakes";
type CatalogItem = StorefrontProductView;

function makeFallbackProduct(
  name: string,
  note: string,
  cat: Cat,
  imgUrl?: string,
  best?: boolean,
): CatalogItem {
  return {
    id: "",
    slug: name.toLowerCase().replace(/[^a-z0-9]+/g, "-"),
    name,
    note,
    description: note,
    cat,
    imgUrl,
    best,
    moq: "",
    applications: [],
    datasheetUrl: "",
    packaging: [],
    specifications: [],
  };
}

const DEFAULT_PRODUCTS: CatalogItem[] = [
  makeFallbackProduct(
    "Yellow Mustard Oil",
    "Our bestselling oil.",
    "Oils",
    "/images/yellow-mustard-oil.jpg",
    true,
  ),
  makeFallbackProduct(
    "Black Mustard Oil",
    "Cold-pressed & expeller black mustard oil for wholesale buyers.",
    "Oils",
    "/images/black-mustard-oil.jpg",
  ),
  makeFallbackProduct(
    "Groundnut Oil",
    "Pure groundnut oil for food brands and bulk distributors.",
    "Oils",
    "/images/groundnut-oil.jpg",
  ),
  makeFallbackProduct(
    "White Sesame Seed Oil",
    "White sesame seed oil for bulk and private-label enquiries.",
    "Oils",
    "/images/white-sesame-seed-oil.jpg",
  ),
  makeFallbackProduct(
    "Yellow Mustard Seeds",
    "Raw yellow mustard seeds for wholesale and milling supply.",
    "Seeds",
    "/images/yellow-mustard-seeds.jpg",
  ),
  makeFallbackProduct(
    "Black Mustard Seeds",
    "Raw black mustard seeds for bulk trade and oil mills.",
    "Seeds",
    "/images/black-mustard-seeds.jpg",
  ),
  makeFallbackProduct(
    "Groundnut Seeds",
    "One of our bestsellers.",
    "Seeds",
    "/images/groundnut-seeds.jpg",
    true,
  ),
  makeFallbackProduct(
    "White Sesame Seeds",
    "One of our bestsellers.",
    "Seeds",
    "/images/sesame-seeds.jpg",
    true,
  ),
  makeFallbackProduct(
    "Black Sesame Seeds",
    "Available for bulk supply enquiries.",
    "Seeds",
    "/images/black-sesame-seeds.jpg",
  ),
  makeFallbackProduct(
    "Yellow Mustard Cake",
    "De-oiled cake, available for bulk enquiries.",
    "Cakes",
    "/images/yellow-mustard-cake.jpg",
  ),
  makeFallbackProduct(
    "Black Mustard Cake",
    "De-oiled cake, available for bulk enquiries.",
    "Cakes",
    "/images/black-mustard-cake.jpg",
  ),
];

const DEFAULT_ORDER = new Map(DEFAULT_PRODUCTS.map((p, idx) => [p.name.toLowerCase(), idx]));
const DEFAULT_BY_NAME = new Map(DEFAULT_PRODUCTS.map((p) => [p.name.toLowerCase(), p]));
const CAT_ORDER: Record<Cat, number> = { Oils: 0, Seeds: 1, Cakes: 2 };

function mapSupabaseProducts(remote: ProductDetail[]): CatalogItem[] {
  const mapped: CatalogItem[] = remote
    .filter((p) => p.is_active)
    .map((p) => {
      const key = p.name.toLowerCase();

      const rawImg = (p.main_image_url || "").trim();
      const fallbackImg = DEFAULT_BY_NAME.get(key)?.imgUrl;
      const imgUrl = rawImg
        ? rawImg.startsWith("/") || rawImg.startsWith("http://") || rawImg.startsWith("https://")
          ? rawImg
          : `/images/${rawImg}`
        : fallbackImg;
      return {
        id: p.id,
        slug: p.slug,
        name: p.name,
        note: p.short_description || p.description || "",
        description: p.description || p.short_description || "",
        cat: mapCategoryToFamily(p.category_slug, p.category_name),
        ...(imgUrl ? { imgUrl } : {}),
        best: Boolean(p.is_featured),
        moq: p.moq || "",
        applications: p.applications ?? [],
        datasheetUrl: p.datasheet_url || "",
        packaging: p.packaging ?? [],
        specifications: p.specifications ?? [],
        images: p.images ?? [],
      };
    });

  return mapped.sort((a, b) => {
    const aIdx = DEFAULT_ORDER.get(a.name.toLowerCase());
    const bIdx = DEFAULT_ORDER.get(b.name.toLowerCase());
    if (aIdx !== undefined && bIdx !== undefined) return aIdx - bIdx;
    if (aIdx !== undefined) return -1;
    if (bIdx !== undefined) return 1;
    if (CAT_ORDER[a.cat] !== CAT_ORDER[b.cat]) return CAT_ORDER[a.cat] - CAT_ORDER[b.cat];
    return a.name.localeCompare(b.name);
  });
}

const INITIAL_QUOTE_FORM = {
  company: "",
  name: "",
  phone: "",
  email: "",
  product: "",
  quantity: "",
  packagingPreference: "",
  deliveryLocation: "",
};

function createRequestId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === "x" ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

function formatSubmitError(err: unknown): string {
  const fallback = "Could not send your quote request right now. Please try again.";
  if (!(err instanceof Error) || !err.message) return fallback;
  const raw = err.message.trim();
  if (raw.startsWith("[")) {
    try {
      const parsed = JSON.parse(raw) as { message?: string }[];
      const firstMsg = parsed[0]?.message;
      if (firstMsg) return firstMsg;
    } catch {
      // fall through
    }
  }
  return raw;
}

function parseQuantityInput(raw: string): { quantity: number; unit: QuantityUnit } {
  const text = raw.trim();
  const numMatch = text.match(/(\d+(?:[.,]\d+)?)/);
  const parsed = numMatch ? Number(numMatch[1]!.replace(/,/g, "")) : NaN;
  const quantity = Number.isFinite(parsed) && parsed > 0 ? parsed : 1;
  const lower = text.toLowerCase();
  let unit: QuantityUnit = "litres";
  if (/\b(mt|ton|tons|tonne|tonnes)\b/.test(lower)) unit = "tonnes";
  else if (/\b(kg|kgs|kilo|kilos|kilogram|kilograms)\b/.test(lower)) unit = "kg";
  else if (/\b(tin|tins)\b/.test(lower)) unit = "tins";
  else if (/\b(drum|drums|barrel|barrels)\b/.test(lower)) unit = "drums";
  else if (/\b(bag|bags|sack|sacks)\b/.test(lower)) unit = "bags";
  else if (/\b(l|lt|ltr|ltrs|litre|litres|liter|liters)\b/.test(lower)) unit = "litres";
  return { quantity, unit };
}
const CAT_LABEL: Record<Cat, string> = {
  Oils: "Edible Oils",
  Seeds: "Raw Seeds",
  Cakes: "De-oiled Cakes",
};
const NAV = [
  ["Catalog", "#catalog"],
  ["Who We Serve", "#serve"],
  ["How It Works", "#how"],
  ["Track Order", "/track"],
  ["Contact", "#contact"],
] as const;

const btnGold =
  "inline-flex items-center gap-2 rounded-lg bg-gold px-5 py-2.5 text-sm font-medium text-primary-foreground shadow-gold transition hover:brightness-110";
const btnGhost =
  "inline-flex items-center gap-2 rounded-lg border border-border px-5 py-2.5 text-sm font-medium text-foreground transition hover:border-primary hover:text-primary";

function Section({
  id,
  eyebrow,
  title,
  children,
  intro,
}: {
  id?: string;
  eyebrow: string;
  title: React.ReactNode;
  intro?: string;
  children?: React.ReactNode;
}) {
  return (
    <section id={id} className="storefront-section border-t border-border px-6">
      <div className="mx-auto max-w-6xl">
        <p className="eyebrow">{eyebrow}</p>
        <h2 className="mt-4 max-w-3xl font-display text-4xl leading-tight md:text-6xl">{title}</h2>
        {intro && <p className="mt-5 max-w-2xl text-muted-foreground">{intro}</p>}
        {children}
      </div>
    </section>
  );
}

function Address({ className = "" }: { className?: string }) {
  const business = useBusiness();
  return (
    <address className={`not-italic leading-relaxed ${className}`}>
      {business.addressLines.map((l) => (
        <span key={l} className="block">
          {l}
        </span>
      ))}
    </address>
  );
}

const EMPTY_PRODUCTS: ProductDetail[] = [];
const EMPTY_STOCK: PublicStockSnapshot[] = [];

export function HomePage({
  initialProducts,
  faqs = [],
  initialPricingLogistics = DEFAULT_PRICING_LOGISTICS,
  initialStockAvailability = EMPTY_STOCK,
}: {
  initialProducts?: ProductDetail[];
  faqs?: { question: string; answer: string }[];
  initialPricingLogistics?: PricingLogisticsConfig;
  initialStockAvailability?: PublicStockSnapshot[];
}) {
  const products = useMemo(
    () => (initialProducts ? mapSupabaseProducts(initialProducts) : DEFAULT_PRODUCTS),
    [initialProducts],
  );
  const business = useBusiness();
  const heroAnimationRef = useRef<SVGSVGElement>(null);
  useEffect(() => {
    const svg = heroAnimationRef.current;
    const hero = svg?.parentElement;
    if (!svg || !hero || typeof IntersectionObserver === "undefined") return;
    // On phones, the animated SVG filter is expensive to repaint while scrolling,
    // so it is paused during a scroll and resumes once scrolling stops.
    const mobile = window.matchMedia("(max-width: 47.99rem)");
    let visible = true;
    let scrolling = false;
    let scrollTimer: number | undefined;
    const apply = () => {
      const run = visible && !scrolling;
      if (run) svg.unpauseAnimations();
      else svg.pauseAnimations();
      svg.style.animationPlayState = run ? "running" : "paused";
    };
    const observer = new IntersectionObserver(
      ([entry]) => {
        visible = Boolean(entry?.isIntersecting);
        apply();
      },
      { rootMargin: "150px" },
    );
    const onScroll = () => {
      if (!mobile.matches) return;
      if (!scrolling) {
        scrolling = true;
        apply();
      }
      window.clearTimeout(scrollTimer);
      scrollTimer = window.setTimeout(() => {
        scrolling = false;
        apply();
      }, 180);
    };
    observer.observe(hero);
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      observer.disconnect();
      window.removeEventListener("scroll", onScroll);
      window.clearTimeout(scrollTimer);
    };
  }, []);
  const [filter, setFilter] = useState<"All" | Cat>("All");
  const [q, setQ] = useState("");
  const [sent, setSent] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const submittingRef = useRef(false);
  const [submitError, setSubmitError] = useState("");
  const [form, setForm] = useState(INITIAL_QUOTE_FORM);
  const [notes, setNotes] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [quoteLink, setQuoteLink] = useState("");
  const [quoteRef, setQuoteRef] = useState("");
  const [requestId, setRequestId] = useState(createRequestId);

  // B2B Product Details, Order Basket & My Orders state
  const [selectedProduct, setSelectedProduct] = useState<CatalogItem | null>(null);
  const [basketOpen, setBasketOpen] = useState(false);
  const [basketInitialStep, setBasketInitialStep] = useState<"basket" | "checkout">("basket");
  const [ordersOpen, setOrdersOpen] = useState(false);
  const [drawerMode, setDrawerMode] = useState<"orders" | "account">("orders");
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [focusedOrderRef, setFocusedOrderRef] = useState<string | null>(null);
  const [notifRefreshKey, setNotifRefreshKey] = useState(0);
  const [cartItems, setCartItems] = useState<CartItem[]>([]);
  const [cartHydrated, setCartHydrated] = useState(false);
  const [customer, setCustomer] = useState<CustomerPrincipal | null>(null);
  const [deliveryLocation, setDeliveryLocation] = useState<DeliveryLocationInput>({});

  // Hydrate persistent order basket & delivery location from localStorage on mount
  useEffect(() => {
    const stored = loadCartFromStorage();
    const reconciled = reconcileCartWithCatalog(stored, initialProducts ?? EMPTY_PRODUCTS);
    setCartItems(reconciled);
    setDeliveryLocation(loadDeliveryLocation());
    setCartHydrated(true);
  }, [initialProducts]);

  const handleDeliveryLocationChange = useCallback((next: DeliveryLocationInput) => {
    setDeliveryLocation(next);
    saveDeliveryLocation(next);
  }, []);

  // Check verified buyer session silently on mount
  const refreshCustomerAuth = useCallback(async () => {
    try {
      const state = await getCustomerAuthStateFn();
      if (state?.authenticated && state.customer) {
        setCustomer(state.customer);
        setCartItems((prev) => {
          if (prev.length > 0) return prev;
          const remoteCart = reconcileCartWithCatalog(
            parseStoredCart(state.customer?.cartJson),
            initialProducts ?? EMPTY_PRODUCTS,
          );
          if (remoteCart.length > 0) saveCartToStorage(remoteCart);
          return remoteCart;
        });
      } else {
        setCustomer(null);
      }
    } catch {
      // Ignore if auth check unavailable in isolated unit tests
    }
  }, [initialProducts]);

  useEffect(() => {
    void refreshCustomerAuth();
  }, [refreshCustomerAuth]);

  // Persist cart changes across refreshes (localStorage + Supabase customer cart sync when signed in)
  useEffect(() => {
    if (!cartHydrated) return;
    saveCartToStorage(cartItems);
    if (customer) {
      const serializable = cartItems.map(
        (item) =>
          Object.fromEntries(Object.entries(item).filter(([, v]) => v !== undefined)) as Record<
            string,
            string | number | boolean | null
          >,
      );
      void syncCustomerCartFn({ data: { items: serializable } }).catch(() => null);
    }
  }, [cartItems, cartHydrated, customer?.id]);

  const handleAddToCart = useCallback((item: CartItem) => {
    setCartItems((prev) => upsertCartItem(prev, item));
  }, []);

  const handleBuyNow = useCallback((item: CartItem) => {
    setCartItems((prev) => upsertCartItem(prev, item));
    setBasketInitialStep("checkout");
    setBasketOpen(true);
  }, []);

  const handleUpdateCartQty = useCallback((lineKey: string, nextVal: number) => {
    setCartItems((prev) => updateCartItemQuantity(prev, lineKey, nextVal));
  }, []);

  const handleReplaceCartItem = useCallback((oldLineKey: string, nextItem: CartItem) => {
    setCartItems((prev) => replaceCartItem(prev, oldLineKey, nextItem));
  }, []);

  const handleRemoveCartItem = useCallback((lineKey: string) => {
    setCartItems((prev) => removeCartItem(prev, lineKey));
  }, []);

  const handleClearCart = useCallback(() => {
    setCartItems([]);
  }, []);

  const handleReorder = useCallback(
    (order: CustomerOrderRecord) => {
      setCartItems((prev) => {
        let next = [...prev];
        for (const item of order.items) {
          const matched = products.find((p) =>
            item.productId
              ? p.id === item.productId
              : p.name.toLowerCase() === item.productName.toLowerCase(),
          );
          if (!matched) continue;
          const family = matched.cat;
          const unitLower = item.unit.toLowerCase();
          const baseUnit: QuantityUnit =
            unitLower === "litres" ||
            unitLower === "kg" ||
            unitLower === "tonnes" ||
            unitLower === "tins" ||
            unitLower === "cans" ||
            unitLower === "drums" ||
            unitLower === "bags"
              ? (unitLower as QuantityUnit)
              : family === "Oils"
                ? "litres"
                : "kg";
          const cartLine = buildPackCartItem({
            productId: matched.id,
            productName: matched.name,
            categoryFamily: family,
            imgUrl: matched.imgUrl,
            packagingMode: "bulk",
            baseUnit,
            directQuantity: Math.max(1, Number(item.quantity) || 1),
          });
          next = upsertCartItem(next, cartLine);
        }
        return next;
      });
      setOrdersOpen(false);
      setBasketInitialStep("basket");
      setBasketOpen(true);
    },
    [products],
  );

  const list = useMemo(
    () =>
      products.filter(
        (p) =>
          (filter === "All" || p.cat === filter) && p.name.toLowerCase().includes(q.toLowerCase()),
      ),
    [products, filter, q],
  );

  return (
    <div className="storefront min-h-screen bg-background text-foreground">
      <a href="#main" className="sr-only focus:not-sr-only">
        Skip to content
      </a>
      <header className="fixed inset-x-0 top-0 z-50 border-b border-primary/20 bg-background/85 backdrop-blur-md">
        <div className="storefront-header-inner">
          {/* 1. My Account (extreme left) + separator + 2. Brand Logo & Name */}
          <div className="flex min-w-0 items-center gap-2 sm:gap-2.5">
            <button
              type="button"
              onClick={() => {
                setMobileMenuOpen(false);
                setFocusedOrderRef(null);
                setDrawerMode("account");
                setOrdersOpen(true);
              }}
              aria-label="Account"
              title="My Account"
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-primary transition hover:bg-primary/10 hover:text-foreground cursor-pointer"
            >
              <User className="h-[18px] w-[18px]" strokeWidth={1.75} />
            </button>

            <span aria-hidden="true" className="h-5 w-px shrink-0 bg-primary/25" />

            <a
              href="#"
              aria-label={business.tradeName + " home"}
              className="flex shrink-0 items-center"
            >
              <img src="/images/emblem.png" alt="" className="h-8 w-8 sm:h-9 sm:w-9 shrink-0" />
            </a>
          </div>

          {/* Desktop Center Navigation */}
          <nav
            aria-label="Main navigation"
            className="storefront-navigation hidden md:flex items-center justify-center gap-5 text-sm text-muted-foreground"
          >
            {NAV.filter(([, href]) => href !== "#catalog").map(([label, href]) => (
              <a
                key={href}
                href={href}
                className="whitespace-nowrap transition hover:text-foreground"
              >
                {label}
              </a>
            ))}
          </nav>

          {/* Right Action Group: separator + 3. Notifications + (Desktop My Orders) + 4. Cart + 5. Hamburger */}
          <div className="storefront-tools flex shrink-0 items-center gap-1 sm:gap-1.5">
            <span aria-hidden="true" className="mr-0.5 h-5 w-px shrink-0 bg-primary/25" />

            <NotificationBell
              refreshTrigger={notifRefreshKey}
              onOpenOrder={(orderRef) => {
                setFocusedOrderRef(orderRef);
                setDrawerMode("orders");
                setOrdersOpen(true);
              }}
              onOpenMyOrders={() => {
                setFocusedOrderRef(null);
                setDrawerMode("orders");
                setOrdersOpen(true);
              }}
            />

            <button
              type="button"
              onClick={() => {
                setFocusedOrderRef(null);
                setDrawerMode("orders");
                setOrdersOpen(true);
              }}
              aria-label="My Orders"
              title="My Orders"
              className="hidden md:inline-flex h-9 w-9 items-center justify-center rounded-lg text-primary transition hover:bg-primary/10 hover:text-foreground cursor-pointer"
            >
              <ClipboardList className="h-[18px] w-[18px]" strokeWidth={1.75} />
            </button>

            <button
              type="button"
              onClick={() => {
                setMobileMenuOpen(false);
                setBasketInitialStep("basket");
                setBasketOpen(true);
              }}
              aria-label={`Order Basket (${cartItems.length} items)`}
              title="Basket"
              className="relative inline-flex h-9 w-9 items-center justify-center rounded-lg text-primary transition hover:bg-primary/10 hover:text-foreground cursor-pointer"
            >
              <ShoppingBag className="h-[18px] w-[18px]" strokeWidth={1.75} />
              {cartItems.length > 0 && (
                <span className="absolute right-0.5 top-0.5 inline-flex min-w-[16px] items-center justify-center rounded-full bg-gold px-1 py-0.5 text-[10px] font-semibold leading-none text-primary-foreground tabular-nums">
                  {cartItems.length}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-label={mobileMenuOpen ? "Close menu" : "Open menu"}
              aria-expanded={mobileMenuOpen}
              className="inline-flex md:hidden h-9 w-9 items-center justify-center rounded-lg text-primary transition hover:bg-primary/10 hover:text-foreground cursor-pointer"
            >
              {mobileMenuOpen ? (
                <X className="h-[18px] w-[18px]" strokeWidth={1.75} />
              ) : (
                <Menu className="h-[18px] w-[18px]" strokeWidth={1.75} />
              )}
            </button>
          </div>
        </div>

        {/* Mobile Hamburger Menu Panel */}
        {mobileMenuOpen && (
          <nav
            aria-label="Mobile navigation"
            className="md:hidden border-t border-primary/20 bg-background/95 px-4 py-2.5 backdrop-blur-md"
          >
            <div className="flex flex-col divide-y divide-border/60 text-sm">
              {NAV.filter(([, href]) => href !== "#catalog").map(([label, href]) => (
                <a
                  key={href}
                  href={href}
                  onClick={() => setMobileMenuOpen(false)}
                  className="py-2.5 text-foreground/90 transition hover:text-primary"
                >
                  {label}
                </a>
              ))}
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  setFocusedOrderRef(null);
                  setDrawerMode("orders");
                  setOrdersOpen(true);
                }}
                className="flex items-center gap-2 py-2.5 text-left font-medium text-primary cursor-pointer"
              >
                <ClipboardList className="h-4 w-4" strokeWidth={1.75} />
                My Orders
              </button>
            </div>
          </nav>
        )}
      </header>

      <main id="main">
        <section className="storefront-hero relative flex items-center overflow-hidden px-6 pt-24">
          <svg
            ref={heroAnimationRef}
            aria-hidden="true"
            className="animate-oil-splash pointer-events-none absolute inset-0 h-full w-full"
            viewBox="0 0 1920 1088"
            preserveAspectRatio="xMidYMid slice"
          >
            <defs>
              <filter
                id="oil-splash"
                x="-10%"
                y="-10%"
                width="120%"
                height="120%"
                colorInterpolationFilters="sRGB"
              >
                <feTurbulence
                  type="turbulence"
                  baseFrequency="0.006 0.012"
                  numOctaves={2}
                  seed={8}
                  result="ripple"
                >
                  <animate
                    attributeName="baseFrequency"
                    values="0.006 0.012;0.009 0.016;0.006 0.012"
                    dur="6s"
                    repeatCount="indefinite"
                  />
                </feTurbulence>
                <feDisplacementMap
                  in="SourceGraphic"
                  in2="ripple"
                  scale={30}
                  xChannelSelector="R"
                  yChannelSelector="G"
                >
                  <animate
                    attributeName="scale"
                    values="22;44;22"
                    dur="6s"
                    repeatCount="indefinite"
                  />
                </feDisplacementMap>
              </filter>
            </defs>
            <image
              className="oil-splash-image"
              href="/images/hero.jpg"
              width="1920"
              height="1088"
              filter="url(#oil-splash)"
            />
          </svg>
          <div className="hero-shade absolute inset-0 bg-gradient-to-r from-background via-background/70 to-transparent" />
          <div className="hero-content relative mx-auto w-full max-w-6xl animate-rise">
            <p className="eyebrow">
              {business.tradeName} — Edible seeds, oils &amp; de-oiled cakes
            </p>
            <h1 className="mt-6 font-display text-7xl leading-[0.95] md:text-9xl">
              Yellow
              <br />
              <em className="text-gold">Mustard Oil.</em>
            </h1>
            <p className="mt-8 max-w-lg text-lg leading-relaxed text-muted-foreground">
              Our bestselling oil — for edible-oil brands, FMCG companies and private-label
              businesses looking for a manufacturing or bulk-supply partner.
            </p>
            <div className="mt-10 flex flex-wrap gap-4">
              <a href="#quote" className={btnGold}>
                Request a Quote →
              </a>
              <a href="#catalog" className={btnGhost}>
                Explore Our Catalog
              </a>
            </div>
          </div>
        </section>

        <section id="statement" className="border-t border-border px-6 text-center">
          <img
            src="/images/emblem.png"
            alt={business.tradeName + " emblem"}
            className="mx-auto h-20 w-20"
          />
          <p className="eyebrow mt-8">Why {business.tradeName}</p>
          <p className="mx-auto mt-6 max-w-3xl font-display text-3xl leading-snug md:text-5xl">
            From the seed to the oil to the cake — one mill for the{" "}
            <em className="text-gold">ingredients your brand is built on.</em>
          </p>
        </section>

        <Section
          id="collection"
          eyebrow="The Collection"
          title={
            <>
              Three families. <em className="text-gold">One mill.</em>
            </>
          }
          intro="Edible oils, edible seeds and de-oiled cakes — choose a family to browse its products."
        >
          <div className="collection-grid mt-12 grid gap-5 md:grid-cols-3">
            {(
              [
                ["Oils", "quality.jpg"],
                ["Seeds", "yellow-mustard-seeds.jpg"],
                ["Cakes", "yellow-mustard-cake.jpg"],
              ] as const
            ).map(([c, img]) => (
              <a
                key={c}
                href="#catalog"
                onClick={() => setFilter(c)}
                className="group relative block aspect-[4/5] overflow-hidden rounded-2xl border border-border"
              >
                <img
                  src={`/images/${img}`}
                  alt={CAT_LABEL[c]}
                  className="h-full w-full object-cover transition duration-700 group-hover:scale-105"
                />
                <div className="collection-shade absolute inset-0 bg-gradient-to-t from-background via-background/30 to-transparent" />
                <div className="collection-caption absolute bottom-6 left-6">
                  <p className="eyebrow">
                    {String(products.filter((p) => p.cat === c).length).padStart(3, "0")} items
                  </p>
                  <p className="mt-2 font-display text-3xl">{CAT_LABEL[c]}</p>
                </div>
              </a>
            ))}
          </div>
        </Section>

        <Section id="catalog" eyebrow="Catalog" title="Explore our products.">
          <div className="catalog-filters mt-10 flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search products"
              aria-label="Search products"
              className="w-full rounded-lg border border-input bg-card px-4 py-2.5 text-sm outline-none focus:border-primary md:w-72"
            />
            <div className="catalog-categories flex flex-wrap gap-2">
              {(["All", "Oils", "Seeds", "Cakes"] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  aria-pressed={filter === f}
                  onClick={() => setFilter(f)}
                  className={`rounded-full border px-4 py-1.5 text-sm transition ${filter === f ? "border-primary bg-primary text-primary-foreground" : "border-border text-muted-foreground hover:text-foreground"}`}
                >
                  {f === "All" ? "All products" : CAT_LABEL[f]}
                </button>
              ))}
            </div>
          </div>
          <div className="catalog-notice mt-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-primary/20 bg-primary/[0.04] px-4 py-2.5 text-xs text-muted-foreground">
            <span>{EX_FACTORY_PRICING_NOTE}</span>
            <span className="font-medium text-foreground" role="status">
              {list.length} {list.length === 1 ? "product" : "products"} shown
            </span>
          </div>
          <ul className="catalog-grid mt-6 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {list.map((p) => (
              <li key={p.name}>
                <CatalogProductCard
                  product={p}
                  index={products.indexOf(p)}
                  pricingConfig={initialPricingLogistics}
                  onOpenDetails={setSelectedProduct}
                  onAddToCart={handleAddToCart}
                  onBuyNow={handleBuyNow}
                />
              </li>
            ))}
          </ul>
        </Section>

        <Section
          id="quote"
          eyebrow="Bulk Orders"
          title={
            <>
              Ordering in <em className="text-gold">Bulk?</em>
            </>
          }
          intro="Need larger quantities, customised packaging or special business pricing? Request a customised quotation from our team."
        >
          <div id="bulk-orders" className="mt-12 grid gap-12 lg:grid-cols-[0.9fr_1.4fr]">
            <div className="quote-copy space-y-4 text-muted-foreground">
              <p className="text-sm leading-relaxed text-foreground/90">
                Submit your custom bulk requirement below without creating an account. Our{" "}
                {business.city} mill desk will prepare a formal quotation that you can review,
                accept, reject, or request revisions on directly online.
              </p>
              <ul className="space-y-2.5 text-sm">
                <li>— Custom bulk rates for tanker loads, drums, tins &amp; bulk seed bags</li>
                <li>— Private-label &amp; customised packaging options</li>
                <li>— Transparent quotation review &amp; revision history</li>
              </ul>
              <div className="quote-contact space-y-1.5 pt-3 text-sm">
                <div>
                  <a href={business.phoneHref} className="text-foreground hover:text-primary">
                    {business.phone}
                  </a>
                </div>
                <div>
                  <a
                    href={`mailto:${business.email}`}
                    className="text-foreground hover:text-primary"
                  >
                    {business.email}
                  </a>
                </div>
              </div>
            </div>

            <form
              noValidate
              onSubmit={async (e) => {
                e.preventDefault();
                if (submittingRef.current || submitting) return;
                const nextErrors = validateEnquiry(form);
                if (!nextErrors["name"] && form.name.trim().length < 2) {
                  nextErrors["name"] = "Enter the contact person's name (at least 2 characters).";
                }
                if (!/^[0-9]{10}$/.test(form.phone)) {
                  nextErrors["phone"] = "Enter a valid 10-digit mobile number.";
                }
                if (!form.product.trim()) {
                  nextErrors["product"] = "Select the product required.";
                }
                if (form.deliveryLocation.trim().length < 2) {
                  nextErrors["deliveryLocation"] = "Enter the delivery city, state, or pincode.";
                }
                setErrors(nextErrors);
                setSubmitError("");
                if (Object.keys(nextErrors).length) return;

                submittingRef.current = true;
                setSubmitting(true);
                setSent(false);
                try {
                  const { quantity, unit } = parseQuantityInput(form.quantity);
                  const matchedProduct = products.find(
                    (item) => item.name.toLowerCase() === form.product.trim().toLowerCase(),
                  );
                  const result = await submitPublicRfq({
                    data: {
                      requestId,
                      requestType: "rfq",
                      fullName: form.name.trim(),
                      companyName: form.company.trim(),
                      email: form.email.trim(),
                      phone: form.phone.trim(),
                      gstin: "",
                      buyerCategory: "Other Commercial Buyer",
                      productName: form.product.trim(),
                      productId: matchedProduct?.id ?? "",
                      quantity,
                      unit,
                      packagingPreference: form.packagingPreference.trim() || form.quantity.trim(),
                      deliveryLocation: form.deliveryLocation.trim(),
                      requirements: notes.trim(),
                      websiteHoneypot: "",
                    },
                  });
                  if (!result.ok) {
                    setSubmitError(result.message);
                    return;
                  }
                  setForm(INITIAL_QUOTE_FORM);
                  setNotes("");
                  setErrors({});
                  setSubmitError("");
                  setQuoteRef(result.enquiryCode);
                  setQuoteLink(`/quote/${result.enquiryId}`);
                  setSent(true);
                  setRequestId(createRequestId());
                } catch (err) {
                  setSubmitError(formatSubmitError(err));
                } finally {
                  submittingRef.current = false;
                  setSubmitting(false);
                }
              }}
              className="grid gap-4 rounded-2xl border border-border bg-card p-6 sm:grid-cols-2"
            >
              <Field
                label="Company name"
                placeholder="e.g. Jaipur Agro Foods"
                value={form.company}
                {...(errors["company"] ? { error: errors["company"] } : {})}
                onChange={(value) => setForm((prev) => ({ ...prev, company: value }))}
              />
              <Field
                label="Contact person"
                placeholder="Full name"
                value={form.name}
                {...(errors["name"] ? { error: errors["name"] } : {})}
                onChange={(value) => setForm((prev) => ({ ...prev, name: value }))}
              />
              <Field
                label="Mobile number"
                type="tel"
                inputMode="numeric"
                maxLength={10}
                pattern="[0-9]{10}"
                placeholder="10-digit mobile number"
                value={form.phone}
                {...(errors["phone"] ? { error: errors["phone"] } : {})}
                onKeyDown={(e) => {
                  if (e.ctrlKey || e.metaKey || e.altKey) return;
                  if (e.key.length === 1 && !/^[0-9]$/.test(e.key)) {
                    e.preventDefault();
                  }
                }}
                onChange={(value) =>
                  setForm((prev) => ({
                    ...prev,
                    phone: value.replace(/\D/g, "").slice(0, 10),
                  }))
                }
              />
              <Field
                label="Email"
                type="email"
                placeholder="buyer@company.com"
                value={form.email}
                {...(errors["email"] ? { error: errors["email"] } : {})}
                onChange={(value) => setForm((prev) => ({ ...prev, email: value }))}
              />

              <label className="text-sm text-muted-foreground">
                Product required
                <select
                  required
                  value={form.product}
                  onChange={(e) => {
                    const nextProduct = e.target.value;
                    const matched = products.find((p) => p.name === nextProduct);
                    const nextChoices = getProductPackagingChoices(matched);
                    setForm((prev) => ({
                      ...prev,
                      product: nextProduct,
                      packagingPreference:
                        nextChoices.length > 0 &&
                        !nextChoices.some((c) => c.value === prev.packagingPreference)
                          ? ""
                          : prev.packagingPreference,
                    }));
                  }}
                  className="mt-1.5 w-full rounded-lg border border-input bg-background px-3 py-2.5 font-normal text-foreground invalid:text-muted-foreground/80 outline-none focus:border-primary"
                >
                  <option disabled value="">
                    e.g. Mustard Oil
                  </option>
                  {products.map((prod) => (
                    <option key={prod.name} value={prod.name}>
                      {prod.name}
                    </option>
                  ))}
                  <option value="Multiple / Custom Products">Multiple / Custom Products</option>
                </select>
                {errors["product"] && (
                  <span className="mt-1 block text-xs text-destructive">{errors["product"]}</span>
                )}
              </label>

              {(() => {
                const selectedBulkProduct = products.find((p) => p.name === form.product) ?? null;
                const bulkPackChoices = getProductPackagingChoices(selectedBulkProduct);
                const qtyPlaceholder =
                  selectedBulkProduct?.cat === "Oils"
                    ? "e.g. 500 litres or 20 tins"
                    : selectedBulkProduct?.cat === "Cakes" || selectedBulkProduct?.cat === "Seeds"
                      ? "e.g. 2 tonnes or 50 bags"
                      : "e.g. 500 litres or 2 tonnes";
                return (
                  <>
                    <Field
                      label="Quantity"
                      placeholder={qtyPlaceholder}
                      value={form.quantity}
                      {...(errors["quantity"] ? { error: errors["quantity"] } : {})}
                      onChange={(value) => setForm((prev) => ({ ...prev, quantity: value }))}
                    />

                    {bulkPackChoices.length > 0 ? (
                      <label className="text-sm text-muted-foreground">
                        Packaging preference
                        <select
                          value={form.packagingPreference}
                          onChange={(e) =>
                            setForm((prev) => ({ ...prev, packagingPreference: e.target.value }))
                          }
                          className="mt-1.5 w-full rounded-lg border border-input bg-background px-3 py-2.5 font-normal text-foreground outline-none focus:border-primary"
                        >
                          <option value="">Select packaging for {selectedBulkProduct?.name}</option>
                          {bulkPackChoices.map((choice) => (
                            <option key={choice.value} value={choice.value}>
                              {choice.label}
                            </option>
                          ))}
                          <option value="Custom packaging">Custom packaging</option>
                        </select>
                      </label>
                    ) : (
                      <Field
                        label="Packaging preference"
                        placeholder={
                          form.product === "Multiple / Custom Products"
                            ? "Specify packaging preferences"
                            : "Select a product first for packaging options"
                        }
                        value={form.packagingPreference}
                        onChange={(value) =>
                          setForm((prev) => ({ ...prev, packagingPreference: value }))
                        }
                      />
                    )}
                  </>
                );
              })()}

              <Field
                label="Delivery location"
                placeholder="City, State / PIN code"
                value={form.deliveryLocation}
                {...(errors["deliveryLocation"] ? { error: errors["deliveryLocation"] } : {})}
                onChange={(value) => setForm((prev) => ({ ...prev, deliveryLocation: value }))}
              />

              <label className="text-sm text-muted-foreground sm:col-span-2">
                Additional requirements
                <textarea
                  rows={3}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Custom specifications, private labelling, recurring supply schedule, or delivery notes (optional)"
                  className="mt-1.5 w-full rounded-lg border border-input bg-background px-3 py-2.5 text-foreground outline-none focus:border-primary"
                />
              </label>

              <div className="sm:col-span-2">
                <button
                  type="submit"
                  disabled={submitting}
                  className={`${btnGold} disabled:cursor-not-allowed disabled:opacity-60`}
                >
                  {submitting ? "Sending..." : "Request a Bulk Quote"}
                </button>
                {submitError ? (
                  <p className="mt-3 text-sm text-destructive" role="alert">
                    {submitError}
                  </p>
                ) : sent ? (
                  <p className="mt-3 text-sm text-foreground" role="status">
                    Your quote request has been sent successfully! Our team will contact you
                    shortly.
                    {quoteRef ? (
                      <>
                        {" "}
                        <span className="text-muted-foreground">(Ref: {quoteRef})</span>{" "}
                        <a className="text-primary underline" href={quoteLink}>
                          Open customer quote page
                        </a>
                      </>
                    ) : null}
                  </p>
                ) : (
                  <p className="mt-3 text-sm text-muted-foreground" role="status">
                    No account required — we’ll prepare a customised quotation for your review.
                  </p>
                )}
              </div>
            </form>
          </div>
        </Section>

        <section className="oil-interlude relative h-[60vh] overflow-hidden">
          <img
            src="/images/quality.jpg"
            alt="A golden oil droplet on a dark surface"
            className="h-full w-full object-cover"
          />
          <p className="absolute bottom-10 left-1/2 -translate-x-1/2 font-display text-4xl italic md:text-6xl">
            From seed to oil.
          </p>
        </section>

        <Section
          id="serve"
          eyebrow="Who We Serve"
          title={
            <>
              Built for <em className="text-gold">brands</em> that need a partner.
            </>
          }
          intro={
            business.tradeName +
            " supplies edible seeds, oils and de-oiled cakes to businesses that sell under their own name."
          }
        >
          <Steps
            items={[
              [
                "Edible-oil brands",
                "Looking for a manufacturing partner for mustard and sesame oils.",
              ],
              ["FMCG companies", "Sourcing edible seeds, oils or de-oiled cakes in bulk."],
              [
                "Private-label businesses",
                "Building their own range and seeking a supply partner.",
              ],
              ["One point of contact", "Call or email us directly to discuss your requirement."],
            ]}
          />
        </Section>

        <Section
          id="how"
          eyebrow="How It Works"
          title={
            <>
              From enquiry to <em className="text-gold">your door.</em>
            </>
          }
        >
          <Steps
            items={[
              [
                "Tell us what you need",
                "Call or email with the product, quantity and any requirements.",
              ],
              [
                "We get in touch",
                "Our team contacts you by phone or email to discuss your enquiry.",
              ],
              ["Agree the details", "Confirm quantity, packaging, schedule and terms together."],
              [
                "Supply begins",
                "A single order or an ongoing supply — whichever suits your business.",
              ],
            ]}
          />
        </Section>

        <Section
          id="faqs"
          eyebrow="FAQs"
          title={
            <>
              Common wholesale <em className="text-gold">questions.</em>
            </>
          }
        >
          {faqs.length ? (
            <div className="faq-grid mt-12">
              {faqs.map(({ question, answer }) => (
                <details key={question} className="faq-item">
                  <summary className="faq-question">
                    <span>{question}</span>
                    <span className="faq-indicator" aria-hidden="true" />
                  </summary>
                  <p className="faq-answer whitespace-pre-line text-sm leading-relaxed text-muted-foreground">
                    {answer}
                  </p>
                </details>
              ))}
            </div>
          ) : (
            <p className="mt-6 rounded-2xl border border-border bg-card p-5 text-sm leading-relaxed text-muted-foreground">
              Questions about quantities, pricing or delivery?{" "}
              <a href="#contact" className="font-medium text-primary hover:underline">
                Contact the mill →
              </a>
            </p>
          )}
        </Section>

        <Section
          id="contact"
          eyebrow="Contact"
          title={
            <>
              Visit or reach <em className="text-gold">the mill.</em>
            </>
          }
        >
          <dl className="mt-12 grid gap-10 md:grid-cols-3">
            <div>
              <dt className="eyebrow">Phone &amp; WhatsApp</dt>
              <dd className="mt-3 space-y-2.5">
                <div>
                  <a href={business.phoneHref} className="hover:text-primary">
                    {business.phone}
                  </a>
                </div>
                <div>
                  <a
                    href={business.whatsappUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={btnGhost}
                  >
                    <MessageCircle className="h-4 w-4 text-primary" />
                    Chat on WhatsApp ↗
                  </a>
                </div>
              </dd>
            </div>
            <div>
              <dt className="eyebrow">Email</dt>
              <dd className="mt-3 break-all">
                <a href={`mailto:${business.email}`} className="hover:text-primary">
                  {business.email}
                </a>
              </dd>
            </div>
            <div>
              <dt className="eyebrow">Address</dt>
              <dd className="mt-3">
                <p className="font-medium">{business.legalName}</p>
                <Address className="text-muted-foreground" />
                <a
                  href={business.mapsUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={`${btnGhost} mt-5`}
                >
                  View Our Location ↗
                </a>
              </dd>
            </div>
          </dl>
        </Section>

        <Section id="legal" eyebrow="Legal Information" title="Business & Registration Details">
          <dl className="mt-12 grid overflow-hidden rounded-2xl border border-border sm:grid-cols-2">
            {[
              ["Legal Business Name", business.legalName],
              ["Trade Name", business.tradeName],
              ["FSSAI Registration Number", business.fssai],
              ["GSTIN", business.gstin],
            ].map(([k, v]) => (
              <div
                key={k}
                className="border-b border-border bg-card p-6 sm:odd:border-r sm:[&:nth-last-child(-n+2)]:border-b-0"
              >
                <dt className="text-xs uppercase tracking-widest text-muted-foreground">{k}</dt>
                <dd className="mt-2 text-lg font-medium tracking-wider tabular-nums break-all">
                  {v}
                </dd>
              </div>
            ))}
          </dl>
        </Section>
      </main>

      <footer className="border-t border-border px-6 pt-16 pb-8 text-sm">
        <div className="mx-auto grid max-w-6xl gap-10 md:grid-cols-[1.4fr_1fr_1fr_1fr]">
          <div>
            <div className="flex items-center gap-3">
              <img src="/images/emblem.png" alt="" className="h-9 w-9" />
              <span className="font-display text-xl">{business.legalName}</span>
            </div>
            <Address className="mt-5 text-muted-foreground" />
            <p className="mt-5 text-muted-foreground">
              FSSAI Reg. No.: <span className="text-foreground">{business.fssai}</span>
            </p>
            <p className="mt-1 text-muted-foreground">
              GSTIN: <span className="text-foreground">{business.gstin}</span>
            </p>
          </div>
          <div>
            <p className="eyebrow">Explore</p>
            <ul className="mt-4 space-y-2 text-muted-foreground">
              {NAV.map(([l, h]) => (
                <li key={h}>
                  <a href={h} className="hover:text-foreground">
                    {l}
                  </a>
                </li>
              ))}
              <li className="md:hidden">
                <a href="#quote" className="hover:text-foreground">
                  Request a Quote
                </a>
              </li>
              <li>
                <a href="#faqs" className="hover:text-foreground">
                  FAQs
                </a>
              </li>
              <li>
                <a href="#legal" className="hover:text-foreground">
                  Legal Information
                </a>
              </li>
            </ul>
          </div>
          <div>
            <p className="eyebrow">Policies</p>
            <ul className="mt-4 space-y-2 text-muted-foreground">
              <li>
                <a href="/privacy" className="hover:text-foreground">
                  Privacy Policy
                </a>
              </li>
              <li>
                <a href="/terms" className="hover:text-foreground">
                  Terms &amp; Conditions
                </a>
              </li>
              <li>
                <a href="/shipping" className="hover:text-foreground">
                  Shipping &amp; Delivery
                </a>
              </li>
              <li>
                <a href="/refunds" className="hover:text-foreground">
                  Cancellation &amp; Refunds
                </a>
              </li>
            </ul>
          </div>
          <div>
            <p className="eyebrow">Contact</p>
            <ul className="mt-4 space-y-2 text-muted-foreground">
              <li>
                <a href={business.phoneHref} className="hover:text-foreground">
                  {business.phone}
                </a>
              </li>
              <li>
                <a
                  href={business.whatsappUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="hover:text-foreground"
                >
                  WhatsApp Mill Desk ↗
                </a>
              </li>
              <li className="break-all">
                <a href={`mailto:${business.email}`} className="hover:text-foreground">
                  {business.email}
                </a>
              </li>
            </ul>
          </div>
        </div>
        <p className="mx-auto mt-12 max-w-6xl border-t border-border pt-6 text-xs text-muted-foreground">
          © {new Date().getFullYear()} {business.legalName}. All rights reserved.
        </p>
      </footer>

      <a
        href={business.whatsappUrl}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={"Chat with " + business.tradeName + " on WhatsApp"}
        className="whatsapp-shortcut fixed z-40 inline-flex size-11 items-center justify-center rounded-full border border-primary/45 bg-card/95 text-primary shadow-lg backdrop-blur-md transition-colors hover:border-primary focus-visible:outline-2 focus-visible:outline-primary"
      >
        <svg aria-hidden="true" viewBox="0 0 24 24" className="size-6" fill="currentColor">
          <path
            fillRule="evenodd"
            d="M12 1.5a10.4 10.4 0 1 1-5.13 19.45L1.4 22.4l1.46-5.32A10.4 10.4 0 0 1 12 1.5Zm0 1.8a8.6 8.6 0 0 0-7.45 12.9l.23.38-.85 3.25 3.24-.85.34.2A8.6 8.6 0 1 0 12 3.3Z"
          />
          <path d="M8.4 7c-.4 0-1.7 1-1.7 2.6 0 2.6 4 7.4 8 7.4 1.4 0 2.7-1 2.7-2.4 0-.3-.1-.4-.4-.55l-2.25-1.08c-.35-.16-.53-.13-.75.15l-.93 1.13c-.16.19-.32.22-.61.08a8.1 8.1 0 0 1-3.12-2.77c-.15-.25-.12-.43.04-.62l.75-.95c.15-.2.16-.4.06-.66L9.35 7.3C9.22 7 9.03 7 8.4 7Z" />
        </svg>
      </a>

      {/* SEO Structured Data (Organization, WebSite & FAQPage — zero visual change) */}
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify([
            {
              "@context": "https://schema.org",
              "@type": "Organization",
              "@id": `${SITE_ORIGIN}/#organization`,
              name: SITE_NAME,
              legalName: business.legalName,
              url: SITE_ORIGIN,
              logo: {
                "@type": "ImageObject",
                url: LOGO_IMAGE_URL,
                width: 501,
                height: 512,
              },
              image: OG_IMAGE_URL,
              description:
                "Wholesale edible oil mill and bulk B2B supplier of yellow mustard oil, black mustard oil, groundnut oil, white sesame seed oil, raw oilseeds, and de-oiled cakes in Jaipur, Rajasthan, India.",
              telephone: business.phone,
              email: business.email,
              ...(business.gstin ? { taxID: business.gstin } : {}),
              ...(business.fssai
                ? {
                    identifier: {
                      "@type": "PropertyValue",
                      name: "FSSAI License",
                      value: business.fssai,
                    },
                  }
                : {}),
              address: {
                "@type": "PostalAddress",
                streetAddress: business.addressLines
                  .filter(
                    (line) =>
                      !line.toLowerCase().includes((business.city || "jaipur").toLowerCase()),
                  )
                  .map((line) => line.replace(/[.,]\s*$/, "").trim())
                  .filter(Boolean)
                  .join(", "),
                addressLocality: business.city,
                addressRegion: business.state,
                addressCountry: "IN",
              },
              hasMap: business.mapsUrl,
              areaServed: {
                "@type": "Country",
                name: business.country || "India",
              },
              contactPoint: {
                "@type": "ContactPoint",
                contactType: "sales",
                telephone: business.phone,
                email: business.email,
                areaServed: "IN",
              },
              knowsAbout: products.map((p) => p.name),
            },
            {
              "@context": "https://schema.org",
              "@type": "WebSite",
              "@id": `${SITE_ORIGIN}/#website`,
              url: SITE_ORIGIN,
              name: SITE_NAME,
              alternateName: business.legalName,
              inLanguage: "en-IN",
              publisher: {
                "@id": `${SITE_ORIGIN}/#organization`,
              },
            },
            ...(faqs.length > 0
              ? [
                  {
                    "@context": "https://schema.org",
                    "@type": "FAQPage",
                    mainEntity: faqs.map((item) => ({
                      "@type": "Question",
                      name: item.question,
                      acceptedAnswer: {
                        "@type": "Answer",
                        text: item.answer,
                      },
                    })),
                  },
                ]
              : []),
          ]).replace(/</g, "\\u003c"),
        }}
      />

      <ProductDetailModal
        product={selectedProduct}
        pricingConfig={initialPricingLogistics}
        stockAvailability={initialStockAvailability}
        deliveryLocation={deliveryLocation}
        onDeliveryLocationChange={handleDeliveryLocationChange}
        onClose={() => setSelectedProduct(null)}
        onAddToCart={handleAddToCart}
        onBuyNow={(item) => {
          setSelectedProduct(null);
          handleBuyNow(item);
        }}
        onOpenBasket={() => {
          setBasketInitialStep("basket");
          setBasketOpen(true);
        }}
      />

      <OrderBasketDrawer
        open={basketOpen}
        initialStep={basketInitialStep}
        onClose={() => setBasketOpen(false)}
        items={cartItems}
        products={products}
        pricingConfig={initialPricingLogistics}
        stockAvailability={initialStockAvailability}
        deliveryLocation={deliveryLocation}
        onDeliveryLocationChange={handleDeliveryLocationChange}
        customer={customer}
        onUpdateQty={handleUpdateCartQty}
        onReplaceItem={handleReplaceCartItem}
        onRemoveItem={handleRemoveCartItem}
        onClearCart={handleClearCart}
        onOrderSubmitted={(signedInNow) => {
          setNotifRefreshKey((k) => k + 1);
          if (signedInNow) void refreshCustomerAuth();
        }}
        onOpenMyOrders={() => {
          setFocusedOrderRef(null);
          setDrawerMode("orders");
          setOrdersOpen(true);
        }}
      />

      <MyOrdersDrawer
        open={ordersOpen}
        mode={drawerMode}
        onClose={() => {
          setOrdersOpen(false);
          setFocusedOrderRef(null);
        }}
        customer={customer}
        initialOrderRef={focusedOrderRef}
        supportContact={{
          email: business.email,
          phone: business.phone,
          phoneHref: business.phoneHref,
        }}
        onNotificationsChanged={() => setNotifRefreshKey((k) => k + 1)}
        onReorder={handleReorder}
        onAuthChange={(nextCustomer) => {
          setCustomer(nextCustomer);
          setNotifRefreshKey((k) => k + 1);
          if (nextCustomer && cartItems.length === 0) {
            const remoteCart = reconcileCartWithCatalog(
              parseStoredCart(nextCustomer.cartJson),
              initialProducts ?? EMPTY_PRODUCTS,
            );
            if (remoteCart.length > 0) setCartItems(remoteCart);
          }
        }}
      />
    </div>
  );
}

function Steps({ items }: { items: [string, string][] }) {
  return (
    <ol className="steps-grid mt-14 grid gap-px overflow-hidden rounded-2xl border border-border bg-border sm:grid-cols-2 lg:grid-cols-4">
      {items.map(([t, d], i) => (
        <li key={t} className="bg-background p-7">
          <span className="text-gold font-display text-3xl">{String(i + 1).padStart(2, "0")}</span>
          <h3 className="mt-6 font-display text-2xl">{t}</h3>
          <p className="mt-3 text-sm text-muted-foreground">{d}</p>
        </li>
      ))}
    </ol>
  );
}

function Field({
  label,
  value,
  error,
  type = "text",
  inputMode,
  maxLength,
  pattern,
  placeholder,
  onChange,
  onKeyDown,
}: {
  label: string;
  value?: string;
  error?: string | undefined;
  type?: string | undefined;
  inputMode?: React.HTMLAttributes<HTMLInputElement>["inputMode"] | undefined;
  maxLength?: number | undefined;
  pattern?: string | undefined;
  placeholder?: string | undefined;
  onChange?: (value: string) => void;
  onKeyDown?: React.KeyboardEventHandler<HTMLInputElement> | undefined;
}) {
  return (
    <label className="text-sm text-muted-foreground">
      {label}
      <input
        type={type}
        inputMode={inputMode}
        maxLength={maxLength}
        pattern={pattern}
        placeholder={placeholder}
        value={value}
        onKeyDown={onKeyDown}
        onChange={(e) => onChange?.(e.target.value)}
        className="mt-1.5 w-full rounded-lg border border-input bg-background px-3 py-2.5 text-foreground outline-none focus:border-primary"
      />
      {error && <span className="mt-1 block text-xs text-destructive">{error}</span>}
    </label>
  );
}
