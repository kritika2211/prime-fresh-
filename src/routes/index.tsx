import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { BUSINESS, MAPS_URL } from "@/lib/business";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Prime Fresh Oil Mills — Edible Seeds, Oils & De-oiled Cakes" },
      { name: "description", content: "Yellow mustard oil, sesame oil, edible seeds and de-oiled cakes for brands, FMCG and private-label businesses. Jaipur, Rajasthan." },
      { property: "og:title", content: "Prime Fresh Oil Mills — Edible Seeds, Oils & De-oiled Cakes" },
      { property: "og:description", content: "Bulk and private-label supply of edible oils, seeds and de-oiled cakes from Jaipur, Rajasthan." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Index,
});

type Cat = "Oils" | "Seeds" | "Cakes";
const PRODUCTS: { name: string; note: string; cat: Cat; img?: string; best?: boolean }[] = [
  { name: "Yellow Mustard Oil", note: "Our bestselling oil.", cat: "Oils", best: true },
  { name: "Sesame Oil", note: "Available for bulk and private-label enquiries.", cat: "Oils" },
  { name: "Yellow Mustard Seeds", note: "Available for bulk supply enquiries.", cat: "Seeds", img: "yellow-mustard-seeds.jpg" },
  { name: "Black Mustard Seeds", note: "Available for bulk supply enquiries.", cat: "Seeds", img: "black-mustard-seeds.jpg" },
  { name: "Groundnut Seeds", note: "One of our bestsellers.", cat: "Seeds", img: "groundnut-seeds.jpg" },
  { name: "Sesame Seeds", note: "One of our bestsellers.", cat: "Seeds", img: "sesame-seeds.jpg" },
  { name: "Black Sesame Seeds", note: "Available for bulk supply enquiries.", cat: "Seeds", img: "black-sesame-seeds.jpg" },
  { name: "Yellow Mustard Cake", note: "De-oiled cake, available for bulk enquiries.", cat: "Cakes", img: "yellow-mustard-cake.jpg" },
  { name: "Black Mustard Cake", note: "De-oiled cake, available for bulk enquiries.", cat: "Cakes", img: "black-mustard-cake.jpg" },
];
const CAT_LABEL: Record<Cat, string> = { Oils: "Edible oils", Seeds: "Edible seeds", Cakes: "De-oiled cakes" };
const NAV = [["Catalog", "#catalog"], ["Who We Serve", "#serve"], ["How It Works", "#how"], ["Contact", "#contact"]] as const;

const btnGold = "inline-flex items-center gap-2 rounded-lg bg-gold px-5 py-2.5 text-sm font-medium text-primary-foreground shadow-gold transition hover:brightness-110";
const btnGhost = "inline-flex items-center gap-2 rounded-lg border border-border px-5 py-2.5 text-sm font-medium text-foreground transition hover:border-primary hover:text-primary";

function Section({ id, eyebrow, title, children, intro }: { id?: string; eyebrow: string; title: React.ReactNode; intro?: string; children?: React.ReactNode }) {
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
      {BUSINESS.addressLines.map((l) => <span key={l} className="block">{l}</span>)}
    </address>
  );
}

function Index() {
  const [filter, setFilter] = useState<"All" | Cat>("All");
  const [q, setQ] = useState("");
  const [sent, setSent] = useState(false);
  const list = useMemo(() => PRODUCTS.filter((p) => (filter === "All" || p.cat === filter) && p.name.toLowerCase().includes(q.toLowerCase())), [filter, q]);

  return (
    <div className="min-h-screen bg-background text-foreground">
      <a href="#main" className="sr-only focus:not-sr-only">Skip to content</a>
      <header className="fixed inset-x-0 top-0 z-50 bg-background/70 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-4">
          <a href="#" className="flex items-center gap-3">
            <img src="/images/emblem.png" alt="" className="h-9 w-9" />
            <span className="font-display text-2xl">Prime Fresh Oil Mills</span>
          </a>
          <nav className="hidden gap-7 text-sm text-muted-foreground md:flex">
            {NAV.map(([l, h]) => <a key={h} href={h} className="hover:text-foreground">{l}</a>)}
          </nav>
          <a href="#quote" className={`${btnGold} hidden sm:inline-flex`}>Request a Quote</a>
        </div>
      </header>

      <main id="main">
        <section className="relative flex min-h-[92vh] items-center overflow-hidden px-6 pt-24">
          <svg aria-hidden="true" className="animate-oil-splash pointer-events-none absolute inset-0 h-full w-full" viewBox="0 0 1920 1088" preserveAspectRatio="xMidYMid slice">
            <defs>
              <filter id="oil-splash" x="-10%" y="-10%" width="120%" height="120%" colorInterpolationFilters="sRGB">
                <feTurbulence type="turbulence" baseFrequency="0.006 0.012" numOctaves={2} seed={8} result="ripple">
                  <animate attributeName="baseFrequency" values="0.006 0.012;0.009 0.016;0.006 0.012" dur="6s" repeatCount="indefinite" />
                </feTurbulence>
                <feDisplacementMap in="SourceGraphic" in2="ripple" scale={30} xChannelSelector="R" yChannelSelector="G">
                  <animate attributeName="scale" values="22;44;22" dur="6s" repeatCount="indefinite" />
                </feDisplacementMap>
              </filter>
            </defs>
            <image className="oil-splash-image" href="/images/hero.jpg" width="1920" height="1088" filter="url(#oil-splash)" />
          </svg>
          <div className="absolute inset-0 bg-gradient-to-r from-background via-background/70 to-transparent" />
          <div className="relative mx-auto w-full max-w-6xl animate-rise">
            <p className="eyebrow">Prime Fresh Oil Mills — Edible seeds, oils &amp; de-oiled cakes</p>
            <h1 className="mt-6 font-display text-7xl leading-[0.95] md:text-9xl">Yellow<br /><em className="text-gold">Mustard Oil.</em></h1>
            <p className="mt-8 max-w-lg text-lg leading-relaxed text-muted-foreground">Our bestselling oil — for edible-oil brands, FMCG companies and private-label businesses looking for a manufacturing or bulk-supply partner.</p>
            <div className="mt-10 flex flex-wrap gap-4">
              <a href="#quote" className={btnGold}>Request a Quote →</a>
              <a href="#catalog" className={btnGhost}>Explore Our Catalog</a>
            </div>
          </div>
        </section>

        <section id="statement" className="px-6 py-24 text-center">
          <img src="/images/emblem.png" alt="Prime Fresh Oil Mills emblem" className="mx-auto h-20 w-20" />
          <p className="eyebrow mt-8">Why Prime Fresh</p>
          <p className="mx-auto mt-6 max-w-3xl font-display text-3xl leading-snug md:text-5xl">From the seed to the oil to the cake — one mill for the <em className="text-gold">ingredients your brand is built on.</em></p>
        </section>

        <Section eyebrow="The Collection" title={<>Three families. <em className="text-gold">One mill.</em></>} intro="Edible oils, edible seeds and de-oiled cakes — choose a family to browse its products.">
          <div className="mt-12 grid gap-5 md:grid-cols-3">
            {([["Oils", "quality.jpg"], ["Seeds", "yellow-mustard-seeds.jpg"], ["Cakes", "yellow-mustard-cake.jpg"]] as const).map(([c, img]) => (
              <a key={c} href="#catalog" onClick={() => setFilter(c)} className="group relative block aspect-[4/5] overflow-hidden rounded-2xl border border-border">
                <img src={`/images/${img}`} alt={CAT_LABEL[c]} className="h-full w-full object-cover transition duration-700 group-hover:scale-105" />
                <div className="absolute inset-0 bg-gradient-to-t from-background via-background/30 to-transparent" />
                <div className="absolute bottom-6 left-6">
                  <p className="eyebrow">{String(PRODUCTS.filter((p) => p.cat === c).length).padStart(3, "0")} items</p>
                  <p className="mt-2 font-display text-3xl">{CAT_LABEL[c]}</p>
                </div>
              </a>
            ))}
          </div>
        </Section>

        <Section id="catalog" eyebrow="Catalog" title="Explore our products.">
          <div className="mt-10 flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search products" aria-label="Search products" className="w-full rounded-lg border border-input bg-card px-4 py-2.5 text-sm outline-none focus:border-primary md:w-72" />
            <div className="flex flex-wrap gap-2">
              {(["All", "Oils", "Seeds", "Cakes"] as const).map((f) => (
                <button key={f} onClick={() => setFilter(f)} className={`rounded-full border px-4 py-1.5 text-sm transition ${filter === f ? "border-primary bg-primary text-primary-foreground" : "border-border text-muted-foreground hover:text-foreground"}`}>{f === "All" ? "All products" : f}</button>
              ))}
            </div>
          </div>
          <p className="mt-6 text-sm text-muted-foreground">{list.length} products shown</p>
          <ul className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {list.map((p) => (
              <li key={p.name}>
                <a href="#quote" className="group flex h-full flex-col overflow-hidden rounded-2xl border border-border bg-card transition hover:border-primary/60">
                  <div className="aspect-[4/3] overflow-hidden bg-muted">
                    {p.img ? <img src={`/images/${p.img}`} alt={p.name} loading="lazy" className="h-full w-full object-cover transition duration-700 group-hover:scale-105" /> : <div className="flex h-full items-center justify-center bg-accent font-display text-5xl text-gold">{p.name.split(" ")[0]}</div>}
                  </div>
                  <div className="flex flex-1 flex-col p-5">
                    <div className="flex items-center justify-between text-xs text-muted-foreground"><span>{String(PRODUCTS.indexOf(p) + 1).padStart(2, "0")}</span>{p.best && <span className="eyebrow">Bestseller</span>}</div>
                    <p className="mt-2 font-display text-2xl">{p.name}</p>
                    <p className="mt-1 text-sm text-muted-foreground">{p.note}</p>
                    <p className="mt-auto pt-4 text-xs uppercase tracking-widest text-muted-foreground">{CAT_LABEL[p.cat]}</p>
                  </div>
                </a>
              </li>
            ))}
          </ul>
        </Section>

        <section className="relative h-[60vh] overflow-hidden">
          <img src="/images/quality.jpg" alt="A golden oil droplet on a dark surface" className="h-full w-full object-cover" />
          <p className="absolute bottom-10 left-1/2 -translate-x-1/2 font-display text-4xl italic md:text-6xl">From seed to oil.</p>
        </section>

        <Section id="serve" eyebrow="Who We Serve" title={<>Built for <em className="text-gold">brands</em> that need a partner.</>} intro="Prime Fresh Oil Mills supplies edible seeds, oils and de-oiled cakes to businesses that sell under their own name.">
          <Steps items={[["Edible-oil brands", "Looking for a manufacturing partner for mustard and sesame oils."], ["FMCG companies", "Sourcing edible seeds, oils or de-oiled cakes in bulk."], ["Private-label businesses", "Building their own range and seeking a supply partner."], ["One point of contact", "Call or email us directly to discuss your requirement."]]} />
        </Section>

        <Section id="how" eyebrow="How It Works" title={<>From enquiry to <em className="text-gold">your door.</em></>}>
          <Steps items={[["Tell us what you need", "Call or email with the product, quantity and any requirements."], ["We get in touch", "Our team contacts you by phone or email to discuss your enquiry."], ["Agree the details", "Confirm quantity, packaging, schedule and terms together."], ["Supply begins", "A single order or an ongoing supply — whichever suits your business."]]} />
        </Section>

        <Section id="quote" eyebrow="Request a Quote" title={<>Source with <em className="text-gold">Prime Fresh.</em></>} intro="Call or email us to discuss your requirements. Online submission is not active yet.">
          <div className="mt-12 grid gap-12 lg:grid-cols-[1fr_1.3fr]">
            <ul className="space-y-3 text-muted-foreground">
              <li>— One request can cover several products</li>
              <li>— Bulk supply and private-label enquiries welcome</li>
              <li className="pt-4"><a href={BUSINESS.phoneHref} className="text-foreground hover:text-primary">{BUSINESS.phone}</a></li>
              <li><a href={`mailto:${BUSINESS.email}`} className="text-foreground hover:text-primary">{BUSINESS.email}</a></li>
            </ul>
            <form onSubmit={(e) => { e.preventDefault(); setSent(true); }} className="grid gap-4 rounded-2xl border border-border bg-card p-6 sm:grid-cols-2">
              {["Name", "Company", "Business email", "Phone"].map((l) => <Field key={l} label={l} />)}
              <label className="text-sm text-muted-foreground">Product
                <select className="mt-1.5 w-full rounded-lg border border-input bg-background px-3 py-2.5 text-foreground">
                  <option>Choose a product</option>{PRODUCTS.map((p) => <option key={p.name}>{p.name}</option>)}<option>Other / not listed</option>
                </select>
              </label>
              <Field label="Quantity" />
              <label className="text-sm text-muted-foreground sm:col-span-2">Additional requirements (optional)
                <textarea rows={3} className="mt-1.5 w-full rounded-lg border border-input bg-background px-3 py-2.5 text-foreground" />
              </label>
              <div className="sm:col-span-2">
                <button type="submit" className={btnGold}>Request a Quote</button>
                <p className="mt-3 text-sm text-muted-foreground" role="status">{sent ? `Online submission is not active yet — please call ${BUSINESS.phone} or email ${BUSINESS.email}.` : "Online submission is not active yet — we'll show you how to reach us directly."}</p>
              </div>
            </form>
          </div>
        </Section>

        <Section id="contact" eyebrow="Contact" title={<>Visit or reach <em className="text-gold">the mill.</em></>}>
          <dl className="mt-12 grid gap-10 md:grid-cols-3">
            <div><dt className="eyebrow">Phone</dt><dd className="mt-3"><a href={BUSINESS.phoneHref} className="hover:text-primary">{BUSINESS.phone}</a></dd></div>
            <div><dt className="eyebrow">Email</dt><dd className="mt-3 break-all"><a href={`mailto:${BUSINESS.email}`} className="hover:text-primary">{BUSINESS.email}</a></dd></div>
            <div><dt className="eyebrow">Address</dt><dd className="mt-3"><p className="font-medium">{BUSINESS.legalName}</p><Address className="text-muted-foreground" />
              <a href={MAPS_URL} target="_blank" rel="noopener noreferrer" className={`${btnGhost} mt-5`}>View Our Location ↗</a></dd></div>
          </dl>
        </Section>

        <Section id="legal" eyebrow="Legal Information" title="Business & Registration Details">
          <dl className="mt-12 grid overflow-hidden rounded-2xl border border-border sm:grid-cols-2">
            {[["Legal Business Name", BUSINESS.legalName], ["Trade Name", BUSINESS.tradeName], ["FSSAI Registration Number", BUSINESS.fssai], ["GSTIN", BUSINESS.gstin]].map(([k, v]) => (
              <div key={k} className="border-b border-border bg-card p-6 sm:odd:border-r sm:[&:nth-last-child(-n+2)]:border-b-0">
                <dt className="text-xs uppercase tracking-widest text-muted-foreground">{k}</dt>
                <dd className="mt-2 text-lg font-medium tracking-wider tabular-nums break-all">{v}</dd>
              </div>
            ))}
          </dl>
        </Section>
      </main>

      <footer className="border-t border-border px-6 pt-16 pb-8 text-sm">
        <div className="mx-auto grid max-w-6xl gap-10 md:grid-cols-[1.4fr_1fr_1fr]">
          <div>
            <div className="flex items-center gap-3"><img src="/images/emblem.png" alt="" className="h-9 w-9" /><span className="font-display text-xl">{BUSINESS.legalName}</span></div>
            <Address className="mt-5 text-muted-foreground" />
            <p className="mt-5 text-muted-foreground">FSSAI Reg. No.: <span className="text-foreground">{BUSINESS.fssai}</span></p>
            <p className="mt-1 text-muted-foreground">GSTIN: <span className="text-foreground">{BUSINESS.gstin}</span></p>
          </div>
          <div><p className="eyebrow">Explore</p><ul className="mt-4 space-y-2 text-muted-foreground">{NAV.map(([l, h]) => <li key={h}><a href={h} className="hover:text-foreground">{l}</a></li>)}<li><a href="#legal" className="hover:text-foreground">Legal Information</a></li></ul></div>
          <div><p className="eyebrow">Contact</p><ul className="mt-4 space-y-2 text-muted-foreground"><li><a href={BUSINESS.phoneHref} className="hover:text-foreground">{BUSINESS.phone}</a></li><li className="break-all"><a href={`mailto:${BUSINESS.email}`} className="hover:text-foreground">{BUSINESS.email}</a></li></ul></div>
        </div>
        <p className="mx-auto mt-12 max-w-6xl border-t border-border pt-6 text-xs text-muted-foreground">© {new Date().getFullYear()} {BUSINESS.legalName}. All rights reserved.</p>
      </footer>
    </div>
  );
}

function Steps({ items }: { items: [string, string][] }) {
  return (
    <ol className="mt-14 grid gap-px overflow-hidden rounded-2xl border border-border bg-border sm:grid-cols-2 lg:grid-cols-4">
      {items.map(([t, d], i) => (
        <li key={t} className="bg-background p-7"><span className="text-gold font-display text-3xl">{String(i + 1).padStart(2, "0")}</span><h3 className="mt-6 font-display text-2xl">{t}</h3><p className="mt-3 text-sm text-muted-foreground">{d}</p></li>
      ))}
    </ol>
  );
}

function Field({ label }: { label: string }) {
  return <label className="text-sm text-muted-foreground">{label}<input className="mt-1.5 w-full rounded-lg border border-input bg-background px-3 py-2.5 text-foreground outline-none focus:border-primary" /></label>;
}
