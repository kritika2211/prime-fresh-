import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ClipboardList, Download, MessageCircle, ShoppingBag } from "lucide-react";
import { BUSINESS, MAPS_URL } from "@backend/utils/business";
import { validateEnquiry } from "@frontend/services/workflow";
import { downloadPublicCataloguePdfFn, submitPublicRfq } from "@backend/routes/public.routes";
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
  if (!remote.length) return DEFAULT_PRODUCTS;
  const mapped: CatalogItem[] = remote
    .filter((p) => p.is_active)
    .map((p) => {
      const key = p.name.toLowerCase();
      const isDefault = DEFAULT_ORDER.has(key);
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
        best: isDefault ? key === "yellow mustard oil" : Boolean(p.is_featured),
        moq: p.moq || "",
        applications: p.applications ?? [],
        datasheetUrl: p.datasheet_url || "",
        packaging: p.packaging ?? [],
        specifications: p.specifications ?? [],
      };
    });
  if (!mapped.length) return DEFAULT_PRODUCTS;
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
  product: "Yellow Mustard Oil",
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
const WHATSAPP_URL =
  "https://wa.me/919057292529?text=Hello%20Prime%20Fresh%20Oil%20Mills%2C%20I%20would%20like%20to%20enquire%20about%20a%20bulk%20order.";

const STOREFRONT_FAQS: { q: string; a: string }[] = [
  {
    q: "Do I need to create an account to place a bulk order?",
    a: "No. You can browse products, add items to your cart, and submit an order or bulk quotation request directly as a guest. After submission, you receive an order reference that you can track anytime on our Track Order page using mobile OTP verification.",
  },
  {
    q: "What is the minimum order quantity (MOQ)?",
    a: "For edible oils (Yellow Mustard Oil, Black Mustard Oil, Groundnut Oil, and White Sesame Seed Oil), the minimum wholesale order quantity is 100 litres. Raw seeds and de-oiled cakes do not carry the 100-litre oil restriction.",
  },
  {
    q: "Are the listed product rates inclusive of GST, packaging, and transport?",
    a: "All product rates listed on the website are ex-factory base rates from our Jaipur mill. Applicable GST, packaging charges, and transportation charges are calculated separately and confirmed in your formal quotation before order confirmation.",
  },
  {
    q: "How does quotation approval and order confirmation work?",
    a: "Once you submit an order or bulk quote request, our mill team reviews your quantities, packaging, and delivery location and issues a formal quotation. Your order is confirmed only after you review and accept the latest quotation.",
  },
  {
    q: "What is the estimated delivery timeline?",
    a: "Confirmed orders are targeted for delivery within 7 days, subject to stock availability, packaging readiness, delivery location, and transporter scheduling. Dispatch details including vehicle and LR number are shared once dispatched.",
  },
];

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
    <section id={id} className="scroll-mt-20 border-t border-border px-6 py-24 md:py-32">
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
  return (
    <address className={`not-italic leading-relaxed ${className}`}>
      {BUSINESS.addressLines.map((l) => (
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
  initialProducts = EMPTY_PRODUCTS,
  initialPricingLogistics = DEFAULT_PRICING_LOGISTICS,
  initialStockAvailability = EMPTY_STOCK,
}: {
  initialProducts?: ProductDetail[];
  initialPricingLogistics?: PricingLogisticsConfig;
  initialStockAvailability?: PublicStockSnapshot[];
}) {
  const products = useMemo(() => mapSupabaseProducts(initialProducts), [initialProducts]);
  const [filter, setFilter] = useState<"All" | Cat>("All");
  const [q, setQ] = useState("");
  const [sent, setSent] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const submittingRef = useRef(false);
  const [submitError, setSubmitError] = useState("");
  const [form, setForm] = useState({ ...INITIAL_QUOTE_FORM });
  const [notes, setNotes] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [quoteLink, setQuoteLink] = useState("");
  const [quoteRef, setQuoteRef] = useState("");
  const [requestId, setRequestId] = useState(createRequestId);
  const [downloadingCatalogue, setDownloadingCatalogue] = useState(false);

  // B2B Product Details, Order Basket & My Orders state
  const [selectedProduct, setSelectedProduct] = useState<CatalogItem | null>(null);
  const [basketOpen, setBasketOpen] = useState(false);
  const [basketInitialStep, setBasketInitialStep] = useState<"basket" | "checkout">("basket");
  const [ordersOpen, setOrdersOpen] = useState(false);
  const [focusedOrderRef, setFocusedOrderRef] = useState<string | null>(null);
  const [notifRefreshKey, setNotifRefreshKey] = useState(0);
  const [cartItems, setCartItems] = useState<CartItem[]>([]);
  const [cartHydrated, setCartHydrated] = useState(false);
  const [customer, setCustomer] = useState<CustomerPrincipal | null>(null);
  const [deliveryLocation, setDeliveryLocation] = useState<DeliveryLocationInput>({});

  // Hydrate persistent order basket & delivery location from localStorage on mount
  useEffect(() => {
    const stored = loadCartFromStorage();
    const reconciled = reconcileCartWithCatalog(stored, initialProducts);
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
            initialProducts,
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
      const serializable = cartItems.map((item) =>
        Object.fromEntries(
          Object.entries(item).filter(([, v]) => v !== undefined),
        ) as Record<string, string | number | boolean | null>,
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
          const matched = products.find(
            (p) =>
              (item.productId && p.id === item.productId) ||
              p.name.toLowerCase() === item.productName.toLowerCase(),
          );
          const family = matched?.cat ?? "Oils";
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
            productId: matched?.id ?? item.productId ?? "",
            productName: matched?.name ?? item.productName,
            categoryFamily: family,
            imgUrl: matched?.imgUrl,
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
    <div className="min-h-screen bg-background text-foreground">
      <a href="#main" className="sr-only focus:not-sr-only">
        Skip to content
      </a>
      <header className="fixed inset-x-0 top-0 z-50 bg-background/70 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-6 py-4">
          <a href="#" className="flex items-center gap-3 min-w-0">
            <img src="/images/emblem.png" alt="" className="h-9 w-9 shrink-0" />
            <span className="truncate font-display text-2xl">Prime Fresh Oil Mills</span>
          </a>
          <nav className="hidden gap-7 text-sm text-muted-foreground lg:flex">
            {NAV.map(([l, h]) => (
              <a key={h} href={h} className="hover:text-foreground">
                {l}
              </a>
            ))}
          </nav>
          <div className="flex shrink-0 items-center gap-2">
            <NotificationBell
              refreshTrigger={notifRefreshKey}
              onOpenOrder={(orderRef) => {
                setFocusedOrderRef(orderRef);
                setOrdersOpen(true);
              }}
              onOpenMyOrders={() => {
                setFocusedOrderRef(null);
                setOrdersOpen(true);
              }}
            />
            <button
              type="button"
              onClick={() => {
                setFocusedOrderRef(null);
                setOrdersOpen(true);
              }}
              aria-label="My Orders"
              className="inline-flex items-center gap-1.5 rounded-lg border border-border px-3 py-2 text-xs sm:text-sm font-medium text-foreground transition hover:border-primary hover:text-primary cursor-pointer"
            >
              <ClipboardList className="h-4 w-4 text-primary" />
              <span className="hidden sm:inline">My Orders</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setBasketInitialStep("basket");
                setBasketOpen(true);
              }}
              aria-label={`Order Basket (${cartItems.length} items)`}
              className="relative inline-flex items-center gap-1.5 rounded-lg border border-border px-3 py-2 text-xs sm:text-sm font-medium text-foreground transition hover:border-primary hover:text-primary cursor-pointer"
            >
              <ShoppingBag className="h-4 w-4 text-primary" />
              <span className="hidden sm:inline">Basket</span>
              {cartItems.length > 0 && (
                <span className="inline-flex min-w-[20px] items-center justify-center rounded-full bg-gold px-1.5 py-0.5 text-[11px] font-semibold leading-none text-primary-foreground tabular-nums">
                  {cartItems.length}
                </span>
              )}
            </button>
            <a href="#quote" className={`${btnGold} hidden md:inline-flex`}>
              Request a Quote
            </a>
          </div>
        </div>
      </header>

      <main id="main">
        <section className="relative flex min-h-[92vh] items-center overflow-hidden px-6 pt-24">
          <svg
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
          <div className="absolute inset-0 bg-gradient-to-r from-background via-background/70 to-transparent" />
          <div className="relative mx-auto w-full max-w-6xl animate-rise">
            <p className="eyebrow">
              Prime Fresh Oil Mills — Edible seeds, oils &amp; de-oiled cakes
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

        <section id="statement" className="px-6 py-24 text-center">
          <img
            src="/images/emblem.png"
            alt="Prime Fresh Oil Mills emblem"
            className="mx-auto h-20 w-20"
          />
          <p className="eyebrow mt-8">Why Prime Fresh</p>
          <p className="mx-auto mt-6 max-w-3xl font-display text-3xl leading-snug md:text-5xl">
            From the seed to the oil to the cake — one mill for the{" "}
            <em className="text-gold">ingredients your brand is built on.</em>
          </p>
        </section>

        <Section
          eyebrow="The Collection"
          title={
            <>
              Three families. <em className="text-gold">One mill.</em>
            </>
          }
          intro="Edible oils, edible seeds and de-oiled cakes — choose a family to browse its products."
        >
          <div className="mt-12 grid gap-5 md:grid-cols-3">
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
                <div className="absolute inset-0 bg-gradient-to-t from-background via-background/30 to-transparent" />
                <div className="absolute bottom-6 left-6">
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
          <div className="mt-10 flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search products"
              aria-label="Search products"
              className="w-full rounded-lg border border-input bg-card px-4 py-2.5 text-sm outline-none focus:border-primary md:w-72"
            />
            <div className="flex flex-wrap gap-2">
              {(["All", "Oils", "Seeds", "Cakes"] as const).map((f) => (
                <button
                  key={f}
                  onClick={() => setFilter(f)}
                  className={`rounded-full border px-4 py-1.5 text-sm transition ${filter === f ? "border-primary bg-primary text-primary-foreground" : "border-border text-muted-foreground hover:text-foreground"}`}
                >
                  {f === "All" ? "All products" : CAT_LABEL[f]}
                </button>
              ))}
            </div>
          </div>
          <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-primary/20 bg-primary/[0.04] px-4 py-2.5 text-xs text-muted-foreground">
            <span>{EX_FACTORY_PRICING_NOTE}</span>
            <div className="flex flex-wrap items-center gap-3 shrink-0">
              <span className="font-medium text-foreground">
                {list.length} {list.length === 1 ? "product" : "products"} shown
              </span>
              <button
                type="button"
                disabled={downloadingCatalogue}
                onClick={async () => {
                  setDownloadingCatalogue(true);
                  try {
                    const res = await downloadPublicCataloguePdfFn();
                    if (res.ok) {
                      const bin = atob(res.data.base64);
                      const bytes = new Uint8Array(bin.length);
                      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
                      const blob = new Blob([bytes], { type: "application/pdf" });
                      const url = URL.createObjectURL(blob);
                      const a = document.createElement("a");
                      a.href = url;
                      a.download = res.data.fileName;
                      a.click();
                      URL.revokeObjectURL(url);
                    }
                  } finally {
                    setDownloadingCatalogue(false);
                  }
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-primary/40 bg-background/80 px-3 py-1.5 text-xs font-medium text-foreground transition hover:border-primary hover:text-primary disabled:opacity-50 cursor-pointer"
              >
                <Download className="h-3.5 w-3.5 text-primary" />
                {downloadingCatalogue ? "Preparing PDF…" : "Download Catalogue (PDF)"}
              </button>
            </div>
          </div>
          <ul className="mt-6 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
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
            <div className="space-y-4 text-muted-foreground">
              <p className="text-sm leading-relaxed text-foreground/90">
                Submit your custom bulk requirement below without creating an account. Our Jaipur
                mill desk will prepare a formal quotation that you can review, accept, reject, or
                request revisions on directly online.
              </p>
              <ul className="space-y-2.5 text-sm">
                <li>— Custom bulk rates for tanker loads, drums, tins &amp; bulk seed bags</li>
                <li>— Private-label &amp; customised packaging options</li>
                <li>— Transparent quotation review &amp; revision history</li>
              </ul>
              <div className="space-y-1.5 pt-3 text-sm">
                <div>
                  <a href={BUSINESS.phoneHref} className="text-foreground hover:text-primary">
                    {BUSINESS.phone}
                  </a>
                </div>
                <div>
                  <a
                    href={`mailto:${BUSINESS.email}`}
                    className="text-foreground hover:text-primary"
                  >
                    {BUSINESS.email}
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
                  setForm({ ...INITIAL_QUOTE_FORM });
                  setNotes("");
                  setErrors({});
                  setSubmitError("");
                  setQuoteRef(result.enquiryCode);
                  setQuoteLink(`/quote/${result.enquiryCode}`);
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
                  value={form.product}
                  onChange={(e) => setForm((prev) => ({ ...prev, product: e.target.value }))}
                  className="mt-1.5 w-full rounded-lg border border-input bg-background px-3 py-2.5 text-foreground outline-none focus:border-primary"
                >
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

              <Field
                label="Quantity"
                placeholder="e.g. 500 litres or 2 tonnes"
                value={form.quantity}
                {...(errors["quantity"] ? { error: errors["quantity"] } : {})}
                onChange={(value) => setForm((prev) => ({ ...prev, quantity: value }))}
              />

              <Field
                label="Packaging preference"
                placeholder="e.g. 15L tins, 200L drums, 50kg bags"
                value={form.packagingPreference}
                onChange={(value) => setForm((prev) => ({ ...prev, packagingPreference: value }))}
              />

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

        <section className="relative h-[60vh] overflow-hidden">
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
          intro="Prime Fresh Oil Mills supplies edible seeds, oils and de-oiled cakes to businesses that sell under their own name."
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
          <div className="mt-12 divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card">
            {STOREFRONT_FAQS.map((item) => (
              <details key={item.q} className="group px-6 py-5">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-4 font-display text-xl text-foreground transition hover:text-primary sm:text-2xl">
                  <span>{item.q}</span>
                  <span className="shrink-0 font-sans text-lg text-primary transition-transform group-open:rotate-45">
                    +
                  </span>
                </summary>
                <p className="mt-3 max-w-3xl text-sm leading-relaxed text-muted-foreground">
                  {item.a}
                </p>
              </details>
            ))}
          </div>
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
                  <a href={BUSINESS.phoneHref} className="hover:text-primary">
                    {BUSINESS.phone}
                  </a>
                </div>
                <div>
                  <a
                    href={WHATSAPP_URL}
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
                <a href={`mailto:${BUSINESS.email}`} className="hover:text-primary">
                  {BUSINESS.email}
                </a>
              </dd>
            </div>
            <div>
              <dt className="eyebrow">Address</dt>
              <dd className="mt-3">
                <p className="font-medium">{BUSINESS.legalName}</p>
                <Address className="text-muted-foreground" />
                <a
                  href={MAPS_URL}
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
              ["Legal Business Name", BUSINESS.legalName],
              ["Trade Name", BUSINESS.tradeName],
              ["FSSAI Registration Number", BUSINESS.fssai],
              ["GSTIN", BUSINESS.gstin],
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
              <span className="font-display text-xl">{BUSINESS.legalName}</span>
            </div>
            <Address className="mt-5 text-muted-foreground" />
            <p className="mt-5 text-muted-foreground">
              FSSAI Reg. No.: <span className="text-foreground">{BUSINESS.fssai}</span>
            </p>
            <p className="mt-1 text-muted-foreground">
              GSTIN: <span className="text-foreground">{BUSINESS.gstin}</span>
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
                <a href={BUSINESS.phoneHref} className="hover:text-foreground">
                  {BUSINESS.phone}
                </a>
              </li>
              <li>
                <a
                  href={WHATSAPP_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="hover:text-foreground"
                >
                  WhatsApp Mill Desk ↗
                </a>
              </li>
              <li className="break-all">
                <a href={`mailto:${BUSINESS.email}`} className="hover:text-foreground">
                  {BUSINESS.email}
                </a>
              </li>
            </ul>
          </div>
        </div>
        <p className="mx-auto mt-12 max-w-6xl border-t border-border pt-6 text-xs text-muted-foreground">
          © {new Date().getFullYear()} {BUSINESS.legalName}. All rights reserved.
        </p>
      </footer>

      {/* Subtle Dark-Gold Floating WhatsApp Contact Pill */}
      <a
        href={WHATSAPP_URL}
        target="_blank"
        rel="noopener noreferrer"
        aria-label="Chat with Prime Fresh on WhatsApp"
        className="fixed bottom-5 right-5 z-40 inline-flex items-center gap-2 rounded-full border border-primary/45 bg-card/95 px-4 py-2.5 text-xs font-medium text-foreground shadow-xl backdrop-blur-md transition hover:border-primary hover:text-primary"
      >
        <MessageCircle className="h-4 w-4 text-primary" />
        <span className="hidden sm:inline">WhatsApp</span>
      </a>

      {/* SEO Structured Data (Organization & FAQPage — zero visual change) */}
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify([
            {
              "@context": "https://schema.org",
              "@type": "Organization",
              name: BUSINESS.legalName,
              alternateName: BUSINESS.tradeName,
              telephone: BUSINESS.phone,
              email: BUSINESS.email,
              logo: "/images/emblem.png",
              address: {
                "@type": "PostalAddress",
                streetAddress: BUSINESS.addressLines.slice(0, 2).join(", "),
                addressLocality: "Jaipur",
                addressRegion: "Rajasthan",
                addressCountry: "IN",
              },
            },
            {
              "@context": "https://schema.org",
              "@type": "FAQPage",
              mainEntity: STOREFRONT_FAQS.map((item) => ({
                "@type": "Question",
                name: item.q,
                acceptedAnswer: {
                  "@type": "Answer",
                  text: item.a,
                },
              })),
            },
          ]),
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
          setOrdersOpen(true);
        }}
      />

      <MyOrdersDrawer
        open={ordersOpen}
        onClose={() => {
          setOrdersOpen(false);
          setFocusedOrderRef(null);
        }}
        customer={customer}
        initialOrderRef={focusedOrderRef}
        onNotificationsChanged={() => setNotifRefreshKey((k) => k + 1)}
        onReorder={handleReorder}
        onAuthChange={(nextCustomer) => {
          setCustomer(nextCustomer);
          setNotifRefreshKey((k) => k + 1);
          if (nextCustomer && cartItems.length === 0) {
            const remoteCart = reconcileCartWithCatalog(
              parseStoredCart(nextCustomer.cartJson),
              initialProducts,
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
    <ol className="mt-14 grid gap-px overflow-hidden rounded-2xl border border-border bg-border sm:grid-cols-2 lg:grid-cols-4">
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
