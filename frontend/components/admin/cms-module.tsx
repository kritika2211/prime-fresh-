import { useEffect, useState, type FormEvent } from "react";
import { Copy, Plus, Trash2, Upload } from "lucide-react";
import {
  deleteFaqFn,
  deleteMediaAssetFn,
  deleteTestimonialFn,
  fetchAdminCms,
  saveAdminHomepageFn,
  saveAdminWebsitePageFn,
  saveFaqFn,
  saveTestimonialFn,
  uploadMediaFileFn,
} from "@backend/routes/admin.routes";
import { hasPermission } from "@backend/middlewares/rbac";
import type { HomepageCms, StaffPrincipal, WebsitePageRow } from "@backend/models/types";
import {
  AdminAlert,
  AdminEmpty,
  AdminExpandable,
  AdminLoading,
  adminBtnCompact,
  adminBtnDanger,
  adminBtnPrimary,
  adminBtnSecondary,
  adminInput,
  readFileAsBase64,
} from "./admin-ui";

type CmsData = Extract<Awaited<ReturnType<typeof fetchAdminCms>>, { ok: true }>["data"];

export function CmsModule({
  principal,
  section,
}: {
  principal: StaffPrincipal;
  section: "homepage" | "pages" | "media" | "testimonials" | "faqs" | "seo";
}) {
  const [data, setData] = useState<CmsData | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ type: "success" | "error"; text: string } | null>(null);
  const [selectedPageSlug, setSelectedPageSlug] = useState("about");
  const [pageSections, setPageSections] = useState<{ heading: string; body: string }[]>([]);

  const [editingFaq, setEditingFaq] = useState<CmsData["faqs"][number] | null>(null);
  const [showMediaForm, setShowMediaForm] = useState(false);
  const [showTestimonialForm, setShowTestimonialForm] = useState(false);
  const [showFaqForm, setShowFaqForm] = useState(false);
  const canManage = hasPermission(principal.permissions, "cms.manage");

  async function load() {
    setLoading(true);
    const res = await fetchAdminCms();
    if (res.ok) {
      setData(res.data);
      const found = res.data.pages.find((p) => p.slug === selectedPageSlug) ?? res.data.pages[0];
      if (found) setPageSections(found.sections);
    } else {
      setNotice({ type: "error", text: res.message });
    }
    setLoading(false);
  }

  useEffect(() => {
    void load();
  }, []);

  if (loading) return <AdminLoading label="Loading CMS content…" />;
  if (!data) return <AdminAlert type="error" message="Unable to load CMS." />;

  // 1. HOMEPAGE EDITOR
  if (section === "homepage") {
    const h = data.homepage;
    async function saveHero(e: FormEvent<HTMLFormElement>) {
      e.preventDefault();
      const fd = new FormData(e.currentTarget);
      const updated: HomepageCms = {
        ...h,
        heroEyebrow: String(fd.get("heroEyebrow") ?? h.heroEyebrow),
        heroHeadline: String(fd.get("heroHeadline") ?? h.heroHeadline),
        heroAccent: String(fd.get("heroAccent") ?? h.heroAccent),
        heroDescription: String(fd.get("heroDescription") ?? h.heroDescription),
        heroImage: String(fd.get("heroImage") ?? h.heroImage),
        introHeading: String(fd.get("introHeading") ?? h.introHeading),
        introBody: String(fd.get("introBody") ?? h.introBody),
        manufacturingHeading: String(fd.get("manufacturingHeading") ?? h.manufacturingHeading),
        manufacturingBody: String(fd.get("manufacturingBody") ?? h.manufacturingBody),
        qualityHeading: String(fd.get("qualityHeading") ?? h.qualityHeading),
        qualityBody: String(fd.get("qualityBody") ?? h.qualityBody),
        ctaHeading: String(fd.get("ctaHeading") ?? h.ctaHeading),
        ctaDescription: String(fd.get("ctaDescription") ?? h.ctaDescription),
      };
      setBusy(true);
      const res = await saveAdminHomepageFn({ data: updated });
      setBusy(false);
      if (res.ok) {
        setNotice({ type: "success", text: "Homepage content published live." });
        void load();
      } else {
        setNotice({ type: "error", text: res.message });
      }
    }

    return (
      <div className="space-y-4 lg:space-y-5">
        {notice && (
          <AdminAlert type={notice.type} message={notice.text} onDismiss={() => setNotice(null)} />
        )}
        <form onSubmit={saveHero} className="space-y-4">
          <div className="admin-card rounded-2xl p-4 sm:p-5 grid gap-3 sm:grid-cols-2">
            <h3 className="sm:col-span-2 text-base font-semibold text-foreground">Top Banner</h3>
            <label className="text-xs font-medium">
              Eyebrow Label
              <input
                name="heroEyebrow"
                defaultValue={h.heroEyebrow}
                className={`${adminInput} mt-1`}
              />
            </label>
            <label className="text-xs font-medium">
              Background Image URL
              <input name="heroImage" defaultValue={h.heroImage} className={`${adminInput} mt-1`} />
            </label>
            <label className="text-xs font-medium">
              Headline
              <input
                name="heroHeadline"
                required
                defaultValue={h.heroHeadline}
                className={`${adminInput} mt-1`}
              />
            </label>
            <label className="text-xs font-medium">
              Accent Line
              <input
                name="heroAccent"
                required
                defaultValue={h.heroAccent}
                className={`${adminInput} mt-1`}
              />
            </label>
            <label className="text-xs font-medium sm:col-span-2">
              Description
              <textarea
                name="heroDescription"
                rows={2}
                defaultValue={h.heroDescription}
                className={`${adminInput} mt-1`}
              />
            </label>
          </div>

          <AdminExpandable title="Company & Quality Sections">
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="text-xs font-medium sm:col-span-2">
                Company Introduction Heading
                <input
                  name="introHeading"
                  defaultValue={h.introHeading}
                  className={`${adminInput} mt-1`}
                />
              </label>
              <label className="text-xs font-medium sm:col-span-2">
                Company Introduction Copy
                <textarea
                  name="introBody"
                  rows={3}
                  defaultValue={h.introBody}
                  className={`${adminInput} mt-1`}
                />
              </label>
              <label className="text-xs font-medium">
                Manufacturing Heading
                <input
                  name="manufacturingHeading"
                  defaultValue={h.manufacturingHeading}
                  className={`${adminInput} mt-1`}
                />
              </label>
              <label className="text-xs font-medium">
                Quality Heading
                <input
                  name="qualityHeading"
                  defaultValue={h.qualityHeading}
                  className={`${adminInput} mt-1`}
                />
              </label>
              <label className="text-xs font-medium">
                Manufacturing Copy
                <textarea
                  name="manufacturingBody"
                  rows={3}
                  defaultValue={h.manufacturingBody}
                  className={`${adminInput} mt-1`}
                />
              </label>
              <label className="text-xs font-medium">
                Quality &amp; Compliance Copy
                <textarea
                  name="qualityBody"
                  rows={3}
                  defaultValue={h.qualityBody}
                  className={`${adminInput} mt-1`}
                />
              </label>
            </div>
          </AdminExpandable>

          <AdminExpandable title="Bottom Call-to-Action">
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="text-xs font-medium">
                Bottom Heading
                <input
                  name="ctaHeading"
                  defaultValue={h.ctaHeading}
                  className={`${adminInput} mt-1`}
                />
              </label>
              <label className="text-xs font-medium">
                Bottom Description
                <input
                  name="ctaDescription"
                  defaultValue={h.ctaDescription}
                  className={`${adminInput} mt-1`}
                />
              </label>
            </div>
          </AdminExpandable>

          {canManage && (
            <button type="submit" disabled={busy} className={`${adminBtnPrimary} w-full sm:w-auto`}>
              {busy ? "Publishing…" : "Publish Homepage Changes"}
            </button>
          )}
        </form>
      </div>
    );
  }

  // 2. WEBSITE PAGES OR SEO MANAGEMENT
  if (section === "pages" || section === "seo") {
    const activePage: WebsitePageRow | undefined =
      data.pages.find((p) => p.slug === selectedPageSlug) ?? data.pages[0];

    async function handleSavePage(e: FormEvent<HTMLFormElement>) {
      e.preventDefault();
      if (!activePage) return;
      const fd = new FormData(e.currentTarget);
      setBusy(true);
      const res = await saveAdminWebsitePageFn({
        data: {
          slug: activePage.slug,
          title:
            section === "pages" ? String(fd.get("title") ?? activePage.title) : activePage.title,
          eyebrow:
            section === "pages"
              ? String(fd.get("eyebrow") ?? activePage.eyebrow)
              : activePage.eyebrow,
          subtitle:
            section === "pages"
              ? String(fd.get("subtitle") ?? activePage.subtitle)
              : activePage.subtitle,
          sections: section === "pages" ? pageSections : activePage.sections,
          metaTitle: String(fd.get("metaTitle") ?? activePage.meta_title),
          metaDescription: String(fd.get("metaDescription") ?? activePage.meta_description),
          ogTitle: String(fd.get("ogTitle") ?? activePage.og_title),
          ogDescription: String(fd.get("ogDescription") ?? activePage.og_description),
          isPublished:
            section === "pages" ? fd.has("isPublished") : Boolean(activePage.is_published),
        },
      });
      setBusy(false);
      if (res.ok) {
        setNotice({ type: "success", text: `${activePage.title} updated on the live website.` });
        void load();
      } else {
        setNotice({ type: "error", text: res.message });
      }
    }

    return (
      <div className="space-y-4 lg:space-y-5">
        {notice && (
          <AdminAlert type={notice.type} message={notice.text} onDismiss={() => setNotice(null)} />
        )}
        <div className="lg:hidden">
          <label className="block text-xs font-medium text-muted-foreground">
            Select Page
            <select
              aria-label="Select website page"
              value={activePage?.slug ?? ""}
              onChange={(e) => {
                const found = data.pages.find((p) => p.slug === e.target.value);
                if (found) {
                  setSelectedPageSlug(found.slug);
                  setPageSections(found.sections);
                }
              }}
              className={`${adminInput} mt-1`}
            >
              {data.pages.map((p) => (
                <option key={p.slug} value={p.slug}>
                  {p.title} (/{p.slug})
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="hidden lg:flex lg:flex-wrap lg:gap-2">
          {data.pages.map((p) => (
            <button
              key={p.slug}
              type="button"
              onClick={() => {
                setSelectedPageSlug(p.slug);
                setPageSections(p.sections);
              }}
              className={p.slug === activePage?.slug ? adminBtnPrimary : adminBtnSecondary}
            >
              /{p.slug}
            </button>
          ))}
        </div>

        {activePage && (
          <form
            key={activePage.slug + section}
            onSubmit={handleSavePage}
            className="rounded-xl border border-border bg-card p-3.5 sm:p-5 lg:p-6 space-y-4 lg:space-y-5"
          >
            <h3 className="text-base font-semibold text-foreground">
              {section === "seo"
                ? `SEO Metadata — /${activePage.slug}`
                : `Edit Page — /${activePage.slug}`}
            </h3>

            {section === "pages" ? (
              <>
                <div className="grid gap-4 sm:grid-cols-2">
                  <label className="text-xs font-medium">
                    Page Title
                    <input
                      name="title"
                      required
                      defaultValue={activePage.title}
                      className={`${adminInput} mt-1`}
                    />
                  </label>
                  <label className="text-xs font-medium">
                    Eyebrow Label
                    <input
                      name="eyebrow"
                      defaultValue={activePage.eyebrow}
                      className={`${adminInput} mt-1`}
                    />
                  </label>
                  <label className="text-xs font-medium sm:col-span-2">
                    Subtitle
                    <input
                      name="subtitle"
                      defaultValue={activePage.subtitle}
                      className={`${adminInput} mt-1`}
                    />
                  </label>
                  <label className="inline-flex items-center gap-2 text-sm sm:col-span-2">
                    <input
                      type="checkbox"
                      name="isPublished"
                      defaultChecked={Boolean(activePage.is_published)}
                    />
                    Published publicly
                  </label>
                </div>

                <div className="space-y-3 border-t border-border pt-4">
                  <div className="flex items-center justify-between">
                    <h4 className="text-sm font-semibold">Content Sections</h4>
                    <button
                      type="button"
                      onClick={() => setPageSections([...pageSections, { heading: "", body: "" }])}
                      className={adminBtnSecondary}
                    >
                      <Plus className="h-3.5 w-3.5" /> Add Section
                    </button>
                  </div>
                  {pageSections.map((sec, i) => (
                    <div
                      key={i}
                      className="rounded-lg border border-border bg-secondary/30 p-3 sm:p-4 space-y-2.5"
                    >
                      <div className="flex gap-2">
                        <input
                          value={sec.heading}
                          placeholder="Section Heading"
                          onChange={(e) =>
                            setPageSections(
                              pageSections.map((x, idx) =>
                                idx === i ? { ...x, heading: e.target.value } : x,
                              ),
                            )
                          }
                          className={adminInput}
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setPageSections(pageSections.filter((_, idx) => idx !== i))
                          }
                          className={adminBtnDanger}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                      <textarea
                        rows={4}
                        value={sec.body}
                        placeholder="Verified content…"
                        onChange={(e) =>
                          setPageSections(
                            pageSections.map((x, idx) =>
                              idx === i ? { ...x, body: e.target.value } : x,
                            ),
                          )
                        }
                        className={adminInput}
                      />
                    </div>
                  ))}
                </div>
              </>
            ) : (
              <div className="grid gap-4 sm:grid-cols-2">
                <label className="text-xs font-medium sm:col-span-2">
                  Meta Title
                  <input
                    name="metaTitle"
                    defaultValue={activePage.meta_title}
                    className={`${adminInput} mt-1`}
                  />
                </label>
                <label className="text-xs font-medium sm:col-span-2">
                  Meta Description
                  <textarea
                    name="metaDescription"
                    rows={2}
                    defaultValue={activePage.meta_description}
                    className={`${adminInput} mt-1`}
                  />
                </label>
                <label className="text-xs font-medium sm:col-span-2">
                  OpenGraph Title
                  <input
                    name="ogTitle"
                    defaultValue={activePage.og_title}
                    className={`${adminInput} mt-1`}
                  />
                </label>
                <label className="text-xs font-medium sm:col-span-2">
                  OpenGraph Description
                  <textarea
                    name="ogDescription"
                    rows={2}
                    defaultValue={activePage.og_description}
                    className={`${adminInput} mt-1`}
                  />
                </label>
              </div>
            )}

            {canManage && (
              <button type="submit" disabled={busy} className={adminBtnPrimary}>
                {busy ? "Saving…" : "Save Changes"}
              </button>
            )}
          </form>
        )}
      </div>
    );
  }

  // 3. MEDIA LIBRARY
  if (section === "media") {
    async function handleUpload(e: FormEvent<HTMLFormElement>) {
      e.preventDefault();
      const form = e.currentTarget;
      const fd = new FormData(form);
      const file = fd.get("file") as File | null;
      if (!file || file.size === 0) return;
      setBusy(true);
      try {
        const base64Data = await readFileAsBase64(file);
        const res = await uploadMediaFileFn({
          data: {
            originalName: file.name,
            mimeType: file.type,
            base64Data,
            altText: String(fd.get("altText") ?? ""),
            folder: String(fd.get("folder") ?? "general"),
          },
        });
        if (res.ok) {
          form.reset();
          setNotice({
            type: "success",
            text: `Uploaded ${res.data.originalName} (${res.data.url})`,
          });
          void load();
        } else {
          setNotice({ type: "error", text: res.message });
        }
      } catch (err) {
        setNotice({ type: "error", text: err instanceof Error ? err.message : "Upload failed." });
      } finally {
        setBusy(false);
      }
    }

    return (
      <div className="space-y-4 lg:space-y-6">
        {notice && (
          <AdminAlert type={notice.type} message={notice.text} onDismiss={() => setNotice(null)} />
        )}
        {canManage && (
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs text-muted-foreground">{data.media.length} files in library</p>
            <button
              type="button"
              onClick={() => setShowMediaForm((v) => !v)}
              className={adminBtnPrimary}
            >
              <Upload className="h-3.5 w-3.5" /> {showMediaForm ? "Close Form" : "Upload File"}
            </button>
          </div>
        )}
        {canManage && (showMediaForm || data.media.length === 0) && (
          <form
            onSubmit={handleUpload}
            className="rounded-2xl border border-border bg-card p-3.5 sm:p-5 grid gap-3 sm:gap-4 sm:grid-cols-3"
          >
            <h3 className="sm:col-span-3 text-base font-semibold">
              Upload Media Asset (JPG, PNG, WebP, PDF)
            </h3>
            <label className="text-xs font-medium">
              File (max 5MB image / 10MB PDF)
              <input
                name="file"
                type="file"
                required
                accept=".jpg,.jpeg,.png,.webp,.pdf"
                className={`${adminInput} mt-1`}
              />
            </label>
            <label className="text-xs font-medium">
              Alt Text / Label
              <input name="altText" className={`${adminInput} mt-1`} />
            </label>
            <label className="text-xs font-medium">
              Folder
              <select name="folder" className={`${adminInput} mt-1`}>
                <option value="products">Products</option>
                <option value="hero">Hero &amp; Brand</option>
                <option value="datasheets">Datasheets</option>
                <option value="general">General</option>
              </select>
            </label>
            <div className="sm:col-span-3">
              <button type="submit" disabled={busy} className={adminBtnPrimary}>
                <Upload className="h-4 w-4" /> {busy ? "Uploading…" : "Upload to Media Library"}
              </button>
            </div>
          </form>
        )}

        <div className="grid grid-cols-2 gap-2.5 sm:gap-4 lg:grid-cols-4">
          {data.media.map((m) => (
            <div key={m.id} className="overflow-hidden rounded-xl border border-border bg-card">
              <div className="aspect-[4/3] bg-muted overflow-hidden flex items-center justify-center">
                {m.mime_type.startsWith("image/") ? (
                  <img
                    src={m.url}
                    alt={m.alt_text || m.original_name}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <span className="text-xs font-mono font-semibold text-primary">PDF DOCUMENT</span>
                )}
              </div>
              <div className="p-2.5 sm:p-3 space-y-2 text-xs">
                <p className="font-semibold truncate">{m.original_name}</p>
                <p className="font-mono text-[11px] text-muted-foreground truncate">{m.url}</p>
                <div className="flex flex-wrap gap-1.5 sm:gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard?.writeText(m.url);
                      setNotice({ type: "success", text: `Copied URL: ${m.url}` });
                    }}
                    className={`${adminBtnSecondary} flex-1 sm:flex-none px-2 lg:px-3`}
                  >
                    <Copy className="h-3 w-3" /> Copy URL
                  </button>
                  {canManage && m.url.startsWith("/uploads/") && (
                    <button
                      type="button"
                      onClick={async () => {
                        if (!window.confirm("Delete this uploaded file?")) return;
                        await deleteMediaAssetFn({ data: { id: m.id } });
                        void load();
                      }}
                      className={adminBtnDanger}
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  // 4. TESTIMONIALS
  if (section === "testimonials") {
    return (
      <div className="space-y-4 lg:space-y-6">
        {notice && (
          <AdminAlert type={notice.type} message={notice.text} onDismiss={() => setNotice(null)} />
        )}
        {canManage && (
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs text-muted-foreground">
              {data.testimonials.length} client testimonials
            </p>
            <button
              type="button"
              onClick={() => setShowTestimonialForm((v) => !v)}
              className={adminBtnPrimary}
            >
              <Plus className="h-3.5 w-3.5" />{" "}
              {showTestimonialForm ? "Close Form" : "Add Testimonial"}
            </button>
          </div>
        )}
        {canManage && (showTestimonialForm || data.testimonials.length === 0) && (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const form = e.currentTarget;
              const fd = new FormData(form);
              setBusy(true);
              const res = await saveTestimonialFn({
                data: {
                  authorName: String(fd.get("authorName") ?? ""),
                  companyName: String(fd.get("companyName") ?? ""),
                  roleTitle: String(fd.get("roleTitle") ?? ""),
                  quote: String(fd.get("quote") ?? ""),
                  isPublished: fd.has("isPublished"),
                  sortOrder: data.testimonials.length + 1,
                },
              });
              setBusy(false);
              if (res.ok) {
                form.reset();
                setShowTestimonialForm(false);
                setNotice({ type: "success", text: "Testimonial saved." });
                void load();
              } else {
                setNotice({ type: "error", text: res.message });
              }
            }}
            className="rounded-2xl border border-border bg-card p-3.5 sm:p-5 grid gap-3 sm:gap-4 sm:grid-cols-3"
          >
            <h3 className="sm:col-span-3 text-base font-semibold">
              Add Genuine Client Testimonial
            </h3>
            <label className="text-xs font-medium">
              Author Name *
              <input name="authorName" required className={`${adminInput} mt-1`} />
            </label>
            <label className="text-xs font-medium">
              Company Name
              <input name="companyName" className={`${adminInput} mt-1`} />
            </label>
            <label className="text-xs font-medium">
              Role / Designation
              <input name="roleTitle" className={`${adminInput} mt-1`} />
            </label>
            <label className="text-xs font-medium sm:col-span-3">
              Verified Quote *
              <textarea name="quote" required rows={3} className={`${adminInput} mt-1`} />
            </label>
            <label className="inline-flex items-center gap-2 text-sm sm:col-span-3">
              <input type="checkbox" name="isPublished" defaultChecked /> Publish on homepage
            </label>
            <div>
              <button type="submit" disabled={busy} className={adminBtnPrimary}>
                <Plus className="h-4 w-4" /> Save Testimonial
              </button>
            </div>
          </form>
        )}

        {data.testimonials.length === 0 ? (
          <AdminEmpty
            title="No testimonials added"
            description="Testimonials remain hidden on the public homepage until genuine verified feedback is published here."
          />
        ) : (
          <div className="grid gap-3 sm:gap-4 md:grid-cols-2">
            {data.testimonials.map((t) => (
              <div
                key={t.id}
                className="rounded-xl border border-border bg-card p-3.5 sm:p-5 space-y-2"
              >
                <p className="text-sm italic text-foreground">“{t.quote}”</p>
                <p className="text-xs font-semibold">
                  {t.author_name} {t.company_name ? `· ${t.company_name}` : ""}
                </p>
                {canManage && (
                  <button
                    type="button"
                    onClick={async () => {
                      await deleteTestimonialFn({ data: { id: t.id } });
                      void load();
                    }}
                    className={adminBtnDanger}
                  >
                    <Trash2 className="h-3.5 w-3.5" /> Delete
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }

  // 5. FAQS
  return (
    <div className="space-y-4 lg:space-y-6">
      {notice && (
        <AdminAlert type={notice.type} message={notice.text} onDismiss={() => setNotice(null)} />
      )}
      {canManage && (
        <div className="flex items-center justify-between gap-2">
          <p className="text-xs text-muted-foreground">{data.faqs.length} FAQ items</p>
          <button
            type="button"
            onClick={() => {
              if (editingFaq) {
                setEditingFaq(null);
                setShowFaqForm(false);
              } else {
                setShowFaqForm((v) => !v);
              }
            }}
            className={adminBtnPrimary}
          >
            <Plus className="h-3.5 w-3.5" /> {showFaqForm || editingFaq ? "Close Form" : "Add FAQ"}
          </button>
        </div>
      )}

      {canManage && (showFaqForm || editingFaq !== null || data.faqs.length === 0) && (
        <form
          key={editingFaq?.id ?? "new"}
          id="faq-editor"
          onSubmit={async (e) => {
            e.preventDefault();
            const form = e.currentTarget;
            const fd = new FormData(form);
            setBusy(true);
            const res = await saveFaqFn({
              data: {
                id: editingFaq?.id,
                question: String(fd.get("question") ?? ""),
                answer: String(fd.get("answer") ?? ""),
                category: String(fd.get("category") ?? "General"),
                isPublished: fd.has("isPublished"),
                sortOrder: Number(fd.get("sortOrder")),
              },
            }).catch(() => ({
              ok: false as const,
              message: "Could not save FAQ. Check the fields and try again.",
            }));
            setBusy(false);
            if (res.ok) {
              form.reset();
              setEditingFaq(null);
              setShowFaqForm(false);
              setNotice({ type: "success", text: "FAQ saved." });
              void load();
            } else {
              setNotice({ type: "error", text: res.message });
            }
          }}
          className="rounded-2xl border border-border bg-card p-3.5 sm:p-5 grid gap-3 sm:gap-4 sm:grid-cols-2"
        >
          <h3 className="sm:col-span-2 text-base font-semibold">
            {editingFaq ? "Edit FAQ" : "Add FAQ Entry"}
          </h3>
          <label className="text-xs font-medium">
            Question *
            <input
              name="question"
              defaultValue={editingFaq?.question}
              minLength={3}
              maxLength={300}
              required
              className={`${adminInput} mt-1`}
            />
          </label>
          <label className="text-xs font-medium">
            Category
            <input
              name="category"
              defaultValue={editingFaq?.category ?? "Bulk Ordering"}
              className={`${adminInput} mt-1`}
            />
          </label>
          <label className="text-xs font-medium sm:col-span-2">
            Answer *
            <textarea
              name="answer"
              defaultValue={editingFaq?.answer}
              minLength={3}
              maxLength={3000}
              required
              rows={3}
              className={`${adminInput} mt-1`}
            />
          </label>
          <label className="text-xs font-medium">
            Display order
            <input
              type="number"
              name="sortOrder"
              min="0"
              max="999"
              required
              defaultValue={
                editingFaq?.sort_order ??
                Math.min(999, 1 + Math.max(0, ...data.faqs.map((f) => f.sort_order)))
              }
              className={`${adminInput} mt-1`}
            />
          </label>
          <label className="inline-flex items-center gap-2 text-sm sm:col-span-2">
            <input
              type="checkbox"
              name="isPublished"
              defaultChecked={editingFaq ? !!editingFaq.is_published : true}
            />{" "}
            Show on website
          </label>
          <div className="sm:col-span-2 flex flex-wrap gap-2">
            <button type="submit" disabled={busy} className={adminBtnPrimary}>
              Save FAQ
            </button>
            {editingFaq && (
              <button
                type="button"
                className={adminBtnSecondary}
                onClick={() => setEditingFaq(null)}
              >
                Cancel
              </button>
            )}
          </div>
        </form>
      )}

      {data.faqs.length === 0 ? (
        <AdminEmpty
          title="No FAQs published yet"
          description="Add verified commercial questions and answers above to display them in the website FAQ section."
        />
      ) : (
        <div className="space-y-3">
          {data.faqs.map((f) => (
            <div
              key={f.id}
              className="rounded-xl border border-border bg-card p-3.5 lg:p-4 flex flex-col sm:flex-row sm:items-start justify-between gap-2.5 sm:gap-4"
            >
              <div>
                <span className="text-[11px] font-semibold uppercase tracking-wider text-primary">
                  {f.sort_order} · {f.category} · {f.is_published ? "Published" : "Hidden"}
                </span>
                <p className="font-semibold text-sm">{f.question}</p>
                <p className="mt-1 text-xs text-muted-foreground whitespace-pre-wrap">{f.answer}</p>
              </div>
              {canManage && (
                <div className="flex shrink-0 flex-wrap gap-2 self-end sm:self-start">
                  <button
                    type="button"
                    className={adminBtnCompact}
                    onClick={() => {
                      setEditingFaq(f);
                      document.getElementById("faq-editor")?.scrollIntoView({ block: "center" });
                    }}
                  >
                    Edit
                  </button>
                  <button
                    aria-label={"Delete " + f.question}
                    type="button"
                    onClick={async () => {
                      if (!window.confirm("Delete this FAQ?")) return;
                      const result = await deleteFaqFn({ data: { id: f.id } });
                      if (!result.ok) {
                        setNotice({ type: "error", text: result.message });
                        return;
                      }
                      if (editingFaq?.id === f.id) setEditingFaq(null);
                      void load();
                    }}
                    className={`${adminBtnDanger} !min-h-10 px-3`}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
