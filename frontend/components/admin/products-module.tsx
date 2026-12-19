import { useEffect, useState, type FormEvent } from "react";
import {
  Archive,
  Edit3,
  Eye,
  EyeOff,
  MoreHorizontal,
  Package,
  Plus,
  RotateCcw,
  Search,
  Sparkles,
  Trash2,
  Upload,
} from "lucide-react";
import {
  deleteAdminCategoryFn,
  deleteAdminPackagingFn,
  deleteAdminProductFn,
  fetchAdminCatalog,
  saveAdminCategoryFn,
  saveAdminPackagingFn,
  saveAdminProductFn,
  toggleAdminProductFn,
  uploadMediaFileFn,
} from "@backend/routes/admin.routes";
import { hasPermission } from "@backend/middlewares/rbac";
import type { ProductDetail, StaffPrincipal } from "@backend/models/types";
import {
  AdminAlert,
  AdminEmpty,
  AdminExpandable,
  AdminLoading,
  AdminSegmentedTabs,
  adminBtnCompact,
  adminBtnDanger,
  adminBtnPrimary,
  adminBtnSecondary,
  adminInput,
  readFileAsBase64,
} from "./admin-ui";

type CatalogData = Extract<Awaited<ReturnType<typeof fetchAdminCatalog>>, { ok: true }>["data"];

export function ProductsModule({
  principal,
  section,
  openNewTrigger = 0,
}: {
  principal: StaffPrincipal;
  section: "products" | "categories" | "packaging" | "structure";
  openNewTrigger?: number;
}) {
  const [data, setData] = useState<CatalogData | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ type: "success" | "error"; text: string } | null>(null);
  const [structureTab, setStructureTab] = useState<"categories" | "packaging">("categories");

  const [editingProduct, setEditingProduct] = useState<ProductDetail | "new" | null>(null);
  const [mainImageUrl, setMainImageUrl] = useState("");
  const [uploadingImage, setUploadingImage] = useState(false);
  const [specs, setSpecs] = useState<{ specKey: string; specValue: string; unit: string }[]>([]);
  const [packs, setPacks] = useState<
    {
      id?: string | undefined;
      isActive?: boolean | undefined;
      name: string;
      packSize: string;
      unit: string;
      material: string;
      notes: string;
    }[]
  >([]);
  const [gallery, setGallery] = useState<{ imageUrl: string; altText: string }[]>([]);
  const [showArchived, setShowArchived] = useState(false);
  const [productSearch, setProductSearch] = useState("");
  const [openMenuProductId, setOpenMenuProductId] = useState<string | null>(null);
  const [showCategoryForm, setShowCategoryForm] = useState(false);
  const [showPackagingForm, setShowPackagingForm] = useState(false);

  const canManage = hasPermission(principal.permissions, "products.manage");

  async function load() {
    setLoading(true);
    const res = await fetchAdminCatalog();
    if (res.ok) setData(res.data);
    else setNotice({ type: "error", text: res.message });
    setLoading(false);
  }

  useEffect(() => {
    void load();
  }, []);

  useEffect(() => {
    if (openNewTrigger > 0) {
      openProductEditor("new");
    }
  }, [openNewTrigger]);

  function openProductEditor(p: ProductDetail | "new") {
    setEditingProduct(p);
    setOpenMenuProductId(null);
    if (p === "new") {
      setMainImageUrl("");
      setSpecs([]);
      setPacks([]);
      setGallery([]);
    } else {
      setMainImageUrl(p.main_image_url ?? "");
      setSpecs(
        p.specifications.map((s) => ({
          specKey: s.spec_key,
          specValue: s.spec_value,
          unit: s.unit,
        })),
      );
      setPacks(
        p.packaging.map((pk) => ({
          id: pk.id,
          isActive: !!pk.is_active,
          name: pk.name,
          packSize: pk.pack_size,
          unit: pk.unit,
          material: pk.material,
          notes: pk.notes,
        })),
      );
      setGallery(p.images.map((i) => ({ imageUrl: i.image_url, altText: i.alt_text })));
    }
  }

  async function handleSaveProduct(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const appsRaw = String(fd.get("applications") ?? "");
    const applications = appsRaw
      .split("\n")
      .map((s) => s.trim())
      .filter(Boolean);

    setBusy(true);
    const res = await saveAdminProductFn({
      data: {
        id: editingProduct && editingProduct !== "new" ? editingProduct.id : undefined,
        name: String(fd.get("name") ?? ""),
        categoryId: String(fd.get("categoryId") ?? ""),
        shortDescription: String(fd.get("shortDescription") ?? ""),
        description: String(fd.get("description") ?? ""),
        mainImageUrl: mainImageUrl.trim(),
        moq: String(fd.get("moq") ?? ""),
        applications,
        datasheetUrl: String(fd.get("datasheetUrl") ?? ""),
        isActive: fd.has("isActive"),
        isFeatured: fd.has("isFeatured"),
        additionalImages: gallery,
        specifications: specs,
        packagingVariants: packs,
      },
    }).catch(() => ({
      ok: false as const,
      message: "Check the product fields and image or datasheet URLs, then try again.",
    }));
    setBusy(false);
    if (res.ok) {
      setNotice({ type: "success", text: "Product saved and synced to website." });
      setEditingProduct(null);
      void load();
    } else {
      setNotice({ type: "error", text: res.message });
    }
  }

  async function handleSaveCategory(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const fd = new FormData(form);
    setBusy(true);
    const res = await saveAdminCategoryFn({
      data: {
        name: String(fd.get("name") ?? ""),
        description: String(fd.get("description") ?? ""),
        imageUrl: String(fd.get("imageUrl") ?? ""),
        sortOrder: Number(fd.get("sortOrder") ?? 0),
        isActive: true,
      },
    }).catch(() => ({
      ok: false as const,
      message: "Could not save category. Please check the fields and retry.",
    }));
    setBusy(false);
    if (res.ok) {
      form.reset();
      setShowCategoryForm(false);
      setNotice({ type: "success", text: "Category added." });
      void load();
    } else {
      setNotice({ type: "error", text: res.message });
    }
  }

  async function handleSavePackaging(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const fd = new FormData(form);
    setBusy(true);
    const res = await saveAdminPackagingFn({
      data: {
        productId: String(fd.get("productId") ?? ""),
        name: String(fd.get("name") ?? ""),
        packSize: String(fd.get("packSize") ?? ""),
        unit: String(fd.get("unit") ?? ""),
        material: String(fd.get("material") ?? ""),
        notes: String(fd.get("notes") ?? ""),
        isActive: true,
      },
    });
    setBusy(false);
    if (res.ok) {
      form.reset();
      setShowPackagingForm(false);
      setNotice({ type: "success", text: "Pack size added." });
      void load();
    } else {
      setNotice({ type: "error", text: res.message });
    }
  }

  if (loading) return <AdminLoading label="Loading products…" />;
  if (!data) return <AdminAlert type="error" message="Unable to load products." />;

  const activeSection = section === "structure" ? structureTab : section;

  const structureToggle =
    section === "structure" ? (
      <AdminSegmentedTabs
        ariaLabel="Categories or Pack Sizes"
        variant="chips"
        active={structureTab}
        onChange={setStructureTab}
        tabs={[
          { key: "categories", label: "Categories" },
          { key: "packaging", label: "Pack Sizes" },
        ]}
      />
    ) : null;

  // CATEGORIES VIEW
  if (activeSection === "categories") {
    return (
      <div className="space-y-3.5 lg:space-y-5">
        {structureToggle}
        {notice && (
          <AdminAlert type={notice.type} message={notice.text} onDismiss={() => setNotice(null)} />
        )}
        {canManage && (
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => setShowCategoryForm((v) => !v)}
              className={`${adminBtnPrimary} w-full sm:w-auto`}
            >
              <Plus className="h-4 w-4" /> {showCategoryForm ? "Close Form" : "Add Category"}
            </button>
          </div>
        )}
        {canManage && showCategoryForm && (
          <form
            onSubmit={handleSaveCategory}
            className="admin-card rounded-2xl p-4 sm:p-5 grid gap-3 sm:grid-cols-2"
          >
            <h3 className="sm:col-span-2 text-base font-semibold">Add Category</h3>
            <label className="text-xs font-medium">
              Category Name *
              <input name="name" required className={`${adminInput} mt-1`} />
            </label>
            <label className="text-xs font-medium">
              Image URL
              <input
                name="imageUrl"
                placeholder="/images/quality.jpg"
                className={`${adminInput} mt-1`}
              />
            </label>
            <label className="text-xs font-medium sm:col-span-2">
              Description
              <input name="description" className={`${adminInput} mt-1`} />
            </label>
            <label className="text-xs font-medium">
              Display Order
              <input
                name="sortOrder"
                type="number"
                min={0}
                max={999}
                defaultValue={Math.min(999, data.categories.length + 1)}
                className={`${adminInput} mt-1`}
              />
            </label>
            <div className="flex items-end">
              <button
                type="submit"
                disabled={busy}
                className={`${adminBtnPrimary} w-full sm:w-auto`}
              >
                <Plus className="h-4 w-4" /> Save Category
              </button>
            </div>
          </form>
        )}

        <div className="grid gap-3 md:grid-cols-3">
          {data.categories.map((c) => (
            <div key={c.id} className="admin-card rounded-2xl p-4 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <h4 className="text-base font-semibold text-foreground">{c.name}</h4>
                <span className="shrink-0 rounded-full bg-secondary px-2.5 py-0.5 text-xs font-medium tabular-nums">
                  {c.product_count ?? 0} products
                </span>
              </div>
              <p className="text-xs text-muted-foreground">{c.description || "No description"}</p>
              {canManage && (
                <div className="pt-1 space-y-1.5">
                  <button
                    type="button"
                    disabled={busy || (c.product_count ?? 0) > 0}
                    aria-label={`Remove category ${c.name}`}
                    onClick={async () => {
                      if (!window.confirm(`Remove category "${c.name}"?`)) return;
                      setBusy(true);
                      try {
                        const result = await deleteAdminCategoryFn({ data: { id: c.id } });
                        if (result.ok) {
                          setNotice({ type: "success", text: `Removed "${c.name}".` });
                          await load();
                        } else {
                          setNotice({ type: "error", text: result.message });
                        }
                      } catch {
                        setNotice({ type: "error", text: "Could not remove category." });
                      } finally {
                        setBusy(false);
                      }
                    }}
                    className={adminBtnDanger}
                  >
                    <Trash2 className="h-3.5 w-3.5" /> Remove
                  </button>
                  {(c.product_count ?? 0) > 0 && (
                    <p className="text-[11px] text-muted-foreground">
                      Move products to another category first.
                    </p>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
    );
  }

  // PACKAGING VARIANTS VIEW
  if (activeSection === "packaging") {
    return (
      <div className="space-y-3.5 lg:space-y-5">
        {structureToggle}
        {notice && (
          <AdminAlert type={notice.type} message={notice.text} onDismiss={() => setNotice(null)} />
        )}
        {canManage && (
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => setShowPackagingForm((v) => !v)}
              className={`${adminBtnPrimary} w-full sm:w-auto`}
            >
              <Plus className="h-4 w-4" /> {showPackagingForm ? "Close Form" : "Add Pack Size"}
            </button>
          </div>
        )}
        {canManage && showPackagingForm && (
          <form
            onSubmit={handleSavePackaging}
            className="admin-card rounded-2xl p-4 sm:p-5 grid gap-3 sm:grid-cols-3"
          >
            <h3 className="sm:col-span-3 text-base font-semibold">Add Pack Size</h3>
            <label className="text-xs font-medium">
              Product
              <select name="productId" required className={`${adminInput} mt-1`}>
                {data.products
                  .filter((p) => !p.archived_at)
                  .map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
              </select>
            </label>
            <label className="text-xs font-medium">
              Pack Name (e.g. 15 kg Tin) *
              <input name="name" required className={`${adminInput} mt-1`} />
            </label>
            <label className="text-xs font-medium">
              Capacity
              <input name="packSize" placeholder="e.g. 15" className={`${adminInput} mt-1`} />
            </label>
            <label className="text-xs font-medium">
              Unit
              <input name="unit" placeholder="kg / litres" className={`${adminInput} mt-1`} />
            </label>
            <label className="text-xs font-medium">
              Material
              <input
                name="material"
                placeholder="Tin / Drum / Bag"
                className={`${adminInput} mt-1`}
              />
            </label>
            <label className="text-xs font-medium">
              Notes
              <input name="notes" className={`${adminInput} mt-1`} />
            </label>
            <div className="sm:col-span-3">
              <button
                type="submit"
                disabled={busy}
                className={`${adminBtnPrimary} w-full sm:w-auto`}
              >
                <Plus className="h-4 w-4" /> Save Pack Size
              </button>
            </div>
          </form>
        )}

        {data.packagingVariants.length === 0 ? (
          <AdminEmpty
            title="No pack sizes added yet"
            description="Add tin, drum, tanker, or bag options for your products."
          />
        ) : (
          <>
            {/* Mobile Pack Size Cards */}
            <div className="space-y-2.5 lg:hidden">
              {data.packagingVariants.map((pk) => (
                <div
                  key={pk.id}
                  className="admin-card rounded-2xl p-3.5 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-foreground">{pk.name}</p>
                    <p className="text-xs text-muted-foreground">
                      {pk.product_name}
                      {[pk.pack_size && `${pk.pack_size} ${pk.unit}`.trim(), pk.material]
                        .filter(Boolean)
                        .join(" · ")
                        ? ` · ${[pk.pack_size && `${pk.pack_size} ${pk.unit}`.trim(), pk.material]
                            .filter(Boolean)
                            .join(" · ")}`
                        : ""}
                    </p>
                  </div>
                  {canManage && (
                    <button
                      type="button"
                      onClick={async () => {
                        if (!window.confirm("Remove this pack size?")) return;
                        await deleteAdminPackagingFn({ data: { id: pk.id } });
                        void load();
                      }}
                      className={`${adminBtnDanger} shrink-0`}
                    >
                      Remove
                    </button>
                  )}
                </div>
              ))}
            </div>

            {/* Desktop Table */}
            <div className="hidden lg:block overflow-hidden rounded-2xl border border-border bg-card">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-border bg-secondary/40 text-xs uppercase text-muted-foreground">
                  <tr>
                    <th className="px-4 py-3">Product</th>
                    <th className="px-4 py-3">Pack Size</th>
                    <th className="px-4 py-3">Size &amp; Material</th>
                    <th className="px-4 py-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {data.packagingVariants.map((pk) => (
                    <tr key={pk.id}>
                      <td className="px-4 py-3 font-medium">{pk.product_name}</td>
                      <td className="px-4 py-3">{pk.name}</td>
                      <td className="px-4 py-3 text-muted-foreground">
                        {[pk.pack_size && `${pk.pack_size} ${pk.unit}`.trim(), pk.material]
                          .filter(Boolean)
                          .join(" · ") || "—"}
                      </td>
                      <td className="px-4 py-3 text-right">
                        {canManage && (
                          <button
                            type="button"
                            onClick={async () => {
                              if (!window.confirm("Remove this pack size?")) return;
                              await deleteAdminPackagingFn({ data: { id: pk.id } });
                              void load();
                            }}
                            className={adminBtnDanger}
                          >
                            Remove
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
    );
  }

  // ADD / EDIT PRODUCT FORM
  if (editingProduct) {
    const p = editingProduct === "new" ? null : editingProduct;
    return (
      <div className="space-y-3.5 lg:space-y-5">
        {notice && (
          <AdminAlert type={notice.type} message={notice.text} onDismiss={() => setNotice(null)} />
        )}
        <form
          onSubmit={handleSaveProduct}
          className="admin-card rounded-2xl p-4 sm:p-5 lg:p-6 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
            <h3 className="text-lg sm:text-xl font-semibold">
              {p ? `Edit ${p.name}` : "Add New Product"}
            </h3>
            <button
              type="button"
              onClick={() => setEditingProduct(null)}
              className={adminBtnSecondary}
            >
              Cancel
            </button>
          </div>

          {/* Section 1: Basic Details */}
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="text-xs font-medium">
              Product Name *
              <input
                name="name"
                required
                defaultValue={p?.name ?? ""}
                className={`${adminInput} mt-1`}
              />
            </label>
            <label className="text-xs font-medium">
              Category *
              <select
                name="categoryId"
                required
                defaultValue={p?.category_id ?? data.categories[0]?.id}
                className={`${adminInput} mt-1`}
              >
                {data.categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-xs font-medium sm:col-span-2">
              Short Summary *
              <input
                name="shortDescription"
                required
                defaultValue={p?.short_description ?? ""}
                className={`${adminInput} mt-1`}
              />
            </label>

            <div className="text-xs font-medium space-y-2 sm:col-span-2">
              <label className="block">
                Main Photo (upload or paste URL)
                <div className="mt-1 flex gap-2">
                  <input
                    name="mainImageUrl"
                    value={mainImageUrl}
                    onChange={(e) => setMainImageUrl(e.target.value)}
                    placeholder="/images/yellow-mustard-oil.jpg"
                    className={`${adminInput} flex-1`}
                  />
                  <label className={`${adminBtnSecondary} shrink-0 cursor-pointer`}>
                    <Upload className="h-3.5 w-3.5" />
                    <span>{uploadingImage ? "…" : "Upload"}</span>
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      disabled={uploadingImage}
                      className="hidden"
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        if (!file) return;
                        setUploadingImage(true);
                        try {
                          const base64Data = await readFileAsBase64(file);
                          const res = await uploadMediaFileFn({
                            data: {
                              originalName: file.name,
                              mimeType: file.type || "image/jpeg",
                              base64Data,
                              altText: p?.name || file.name,
                              folder: "products",
                            },
                          });
                          if (res.ok) {
                            setMainImageUrl(res.data.url);
                            setNotice({
                              type: "success",
                              text: `Uploaded ${res.data.originalName}. Click Save to publish.`,
                            });
                          } else {
                            setNotice({ type: "error", text: res.message });
                          }
                        } catch (err) {
                          setNotice({
                            type: "error",
                            text: err instanceof Error ? err.message : "Could not upload image.",
                          });
                        } finally {
                          setUploadingImage(false);
                          e.target.value = "";
                        }
                      }}
                    />
                  </label>
                </div>
              </label>
              {mainImageUrl.trim() && (
                <div className="flex items-center gap-3 rounded-xl border border-border/70 bg-background/50 p-2">
                  <img
                    src={mainImageUrl.trim()}
                    alt={p?.name || "Product preview"}
                    className="h-12 w-12 rounded-lg object-cover border border-border"
                  />
                  <span className="truncate text-[11px] text-muted-foreground">
                    {mainImageUrl.trim()}
                  </span>
                </div>
              )}
            </div>

            <label className="text-xs font-medium sm:col-span-2">
              Minimum Order Quantity
              <input
                name="moq"
                defaultValue={p?.moq ?? ""}
                placeholder="e.g. 100 litres"
                className={`${adminInput} mt-1`}
              />
            </label>

            <div className="flex flex-wrap gap-5 sm:col-span-2 text-sm pt-1">
              <label className="inline-flex items-center gap-2">
                <input
                  type="checkbox"
                  name="isActive"
                  defaultChecked={p ? Boolean(p.is_active) : true}
                />
                Show on website
              </label>
              <label className="inline-flex items-center gap-2">
                <input
                  type="checkbox"
                  name="isFeatured"
                  defaultChecked={p ? Boolean(p.is_featured) : false}
                />
                Feature on homepage
              </label>
            </div>
          </div>

          {/* Section 2: Description, Uses, Datasheet & Extra Photos (kept mounted in DOM for FormData) */}
          <AdminExpandable
            title="Description, Uses & Extra Photos"
            defaultOpen={Boolean(
              p?.description || p?.applications.length || p?.datasheet_url || gallery.length,
            )}
          >
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <label className="text-xs font-medium sm:col-span-2">
                Full Description
                <textarea
                  name="description"
                  rows={3}
                  defaultValue={p?.description ?? ""}
                  className={`${adminInput} mt-1`}
                />
              </label>
              <label className="text-xs font-medium">
                Commercial Uses (one per line)
                <textarea
                  name="applications"
                  rows={3}
                  defaultValue={p?.applications.join("\n") ?? ""}
                  className={`${adminInput} mt-1`}
                />
              </label>
              <label className="text-xs font-medium">
                Datasheet PDF URL
                <input
                  name="datasheetUrl"
                  defaultValue={p?.datasheet_url ?? ""}
                  className={`${adminInput} mt-1`}
                />
              </label>
            </div>

            <div className="border-t border-border pt-3 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                  Extra Gallery Photos
                </h4>
                <button
                  type="button"
                  onClick={() => setGallery([...gallery, { imageUrl: "", altText: "" }])}
                  className={adminBtnSecondary}
                >
                  <Plus className="h-3.5 w-3.5" /> Add Photo
                </button>
              </div>
              {gallery.map((g, idx) => (
                <div key={idx} className="grid grid-cols-2 gap-2 sm:grid-cols-[1fr_1fr_auto_auto]">
                  <input
                    placeholder="Image URL"
                    value={g.imageUrl}
                    onChange={(e) =>
                      setGallery(
                        gallery.map((x, i) => (i === idx ? { ...x, imageUrl: e.target.value } : x)),
                      )
                    }
                    className={`${adminInput} col-span-2 sm:col-span-1`}
                  />
                  <input
                    placeholder="Alt text"
                    value={g.altText}
                    onChange={(e) =>
                      setGallery(
                        gallery.map((x, i) => (i === idx ? { ...x, altText: e.target.value } : x)),
                      )
                    }
                    className={`${adminInput} col-span-2 sm:col-span-1`}
                  />
                  <label className={`${adminBtnSecondary} cursor-pointer`} title="Upload photo">
                    <Upload className="h-3.5 w-3.5" />
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      disabled={uploadingImage}
                      className="hidden"
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        if (!file) return;
                        setUploadingImage(true);
                        try {
                          const base64Data = await readFileAsBase64(file);
                          const res = await uploadMediaFileFn({
                            data: {
                              originalName: file.name,
                              mimeType: file.type || "image/jpeg",
                              base64Data,
                              altText: g.altText || p?.name || file.name,
                              folder: "products",
                            },
                          });
                          if (res.ok) {
                            setGallery((prev) =>
                              prev.map((x, i) =>
                                i === idx ? { ...x, imageUrl: res.data.url } : x,
                              ),
                            );
                            setNotice({
                              type: "success",
                              text: `Uploaded ${res.data.originalName}.`,
                            });
                          } else {
                            setNotice({ type: "error", text: res.message });
                          }
                        } catch (err) {
                          setNotice({
                            type: "error",
                            text: err instanceof Error ? err.message : "Upload failed.",
                          });
                        } finally {
                          setUploadingImage(false);
                          e.target.value = "";
                        }
                      }}
                    />
                  </label>
                  <button
                    type="button"
                    onClick={() => setGallery(gallery.filter((_, i) => i !== idx))}
                    className={adminBtnDanger}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </AdminExpandable>

          {/* Section 3: Pack Sizes & Technical Specs */}
          <AdminExpandable
            title="Pack Sizes & Technical Specs"
            badge={packs.length + specs.length}
            defaultOpen={Boolean(packs.length || specs.length)}
          >
            <div className="mt-3 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                  Pack Sizes
                </h4>
                <button
                  type="button"
                  onClick={() =>
                    setPacks([
                      ...packs,
                      { name: "", packSize: "", unit: "", material: "", notes: "" },
                    ])
                  }
                  className={adminBtnSecondary}
                >
                  <Plus className="h-3.5 w-3.5" /> Add Pack
                </button>
              </div>
              {packs.map((pk, idx) => (
                <div
                  key={idx}
                  className="grid grid-cols-2 gap-2 rounded-xl border border-border/60 bg-background/30 p-2.5 lg:border-0 lg:bg-transparent lg:p-0 lg:grid-cols-[1fr_90px_90px_1fr_auto] lg:items-center"
                >
                  <input
                    placeholder="Name (e.g. 15 kg Tin)"
                    value={pk.name}
                    onChange={(e) =>
                      setPacks(
                        packs.map((x, i) => (i === idx ? { ...x, name: e.target.value } : x)),
                      )
                    }
                    className={`${adminInput} col-span-2 lg:col-span-1`}
                  />
                  <input
                    placeholder="Size"
                    value={pk.packSize}
                    onChange={(e) =>
                      setPacks(
                        packs.map((x, i) => (i === idx ? { ...x, packSize: e.target.value } : x)),
                      )
                    }
                    className={adminInput}
                  />
                  <input
                    placeholder="Unit"
                    value={pk.unit}
                    onChange={(e) =>
                      setPacks(
                        packs.map((x, i) => (i === idx ? { ...x, unit: e.target.value } : x)),
                      )
                    }
                    className={adminInput}
                  />
                  <input
                    placeholder="Material"
                    value={pk.material}
                    onChange={(e) =>
                      setPacks(
                        packs.map((x, i) => (i === idx ? { ...x, material: e.target.value } : x)),
                      )
                    }
                    className={`${adminInput} col-span-2 lg:col-span-1`}
                  />
                  <label className="text-xs col-span-2 lg:col-span-1">
                    Notes
                    <input
                      value={pk.notes}
                      className={`${adminInput} mt-1 lg:mt-0`}
                      onChange={(e) =>
                        setPacks(
                          packs.map((x, i) => (i === idx ? { ...x, notes: e.target.value } : x)),
                        )
                      }
                    />
                  </label>
                  <label className="flex items-center gap-2 text-xs">
                    <input
                      type="checkbox"
                      checked={pk.isActive ?? true}
                      onChange={(e) =>
                        setPacks(
                          packs.map((x, i) =>
                            i === idx ? { ...x, isActive: e.target.checked } : x,
                          ),
                        )
                      }
                    />
                    Available
                  </label>
                  <button
                    type="button"
                    aria-label={`Remove packaging ${pk.name || idx + 1}`}
                    onClick={() => setPacks(packs.filter((_, i) => i !== idx))}
                    className={`${adminBtnDanger} justify-self-end lg:justify-self-auto`}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>

            <div className="border-t border-border pt-3 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                  Technical Specifications
                </h4>
                <button
                  type="button"
                  onClick={() => setSpecs([...specs, { specKey: "", specValue: "", unit: "" }])}
                  className={adminBtnSecondary}
                >
                  <Plus className="h-3.5 w-3.5" /> Add Spec
                </button>
              </div>
              {specs.map((s, idx) => (
                <div key={idx} className="grid grid-cols-2 gap-2 sm:grid-cols-[1fr_1fr_120px_auto]">
                  <input
                    placeholder="Parameter"
                    value={s.specKey}
                    onChange={(e) =>
                      setSpecs(
                        specs.map((x, i) => (i === idx ? { ...x, specKey: e.target.value } : x)),
                      )
                    }
                    className={`${adminInput} col-span-2 sm:col-span-1`}
                  />
                  <input
                    placeholder="Value"
                    value={s.specValue}
                    onChange={(e) =>
                      setSpecs(
                        specs.map((x, i) => (i === idx ? { ...x, specValue: e.target.value } : x)),
                      )
                    }
                    className={adminInput}
                  />
                  <input
                    placeholder="Unit"
                    value={s.unit}
                    onChange={(e) =>
                      setSpecs(
                        specs.map((x, i) => (i === idx ? { ...x, unit: e.target.value } : x)),
                      )
                    }
                    className={adminInput}
                  />
                  <button
                    type="button"
                    onClick={() => setSpecs(specs.filter((_, i) => i !== idx))}
                    className={`${adminBtnDanger} col-span-2 sm:col-span-1`}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </AdminExpandable>

          <div className="flex gap-2.5 border-t border-border pt-3">
            <button
              type="submit"
              disabled={busy}
              className={`${adminBtnPrimary} flex-1 sm:flex-none`}
            >
              {busy ? "Saving…" : "Save Product"}
            </button>
            <button
              type="button"
              onClick={() => setEditingProduct(null)}
              className={adminBtnSecondary}
            >
              Cancel
            </button>
          </div>
        </form>
      </div>
    );
  }

  // PRODUCTS LIST VIEW
  const needle = productSearch.trim().toLowerCase();
  const visibleProducts = data.products
    .filter((p) => (showArchived ? true : !p.archived_at))
    .filter((p) =>
      needle
        ? p.name.toLowerCase().includes(needle) || p.category_name.toLowerCase().includes(needle)
        : true,
    );

  return (
    <div className="space-y-3.5 lg:space-y-5">
      {notice && (
        <AdminAlert type={notice.type} message={notice.text} onDismiss={() => setNotice(null)} />
      )}

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-0 flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <input
            type="search"
            value={productSearch}
            onChange={(e) => setProductSearch(e.target.value)}
            placeholder="Search products…"
            className={`${adminInput} pl-9`}
          />
        </div>
        <button
          type="button"
          onClick={() => setShowArchived((v) => !v)}
          className={`${adminBtnSecondary} shrink-0 ${
            showArchived ? "!border-primary/50 !text-primary" : ""
          }`}
        >
          <Archive className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">Archived</span>
        </button>
        {canManage && (
          <button
            type="button"
            onClick={() => openProductEditor("new")}
            className={`${adminBtnPrimary} shrink-0`}
          >
            <Plus className="h-4 w-4" /> <span className="sm:hidden">Add</span>
            <span className="hidden sm:inline">Add Product</span>
          </button>
        )}
      </div>

      {visibleProducts.length === 0 ? (
        <AdminEmpty
          title="No matching products"
          description="Try another search or add a new product."
        />
      ) : (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {visibleProducts.map((p) => {
            const menuOpen = openMenuProductId === p.id;
            return (
              <div
                key={p.id}
                className="admin-card flex flex-col rounded-2xl p-3.5 sm:p-4 space-y-3"
              >
                <div className="flex items-start gap-3">
                  {p.main_image_url ? (
                    <img
                      src={p.main_image_url}
                      alt={p.name}
                      className="h-14 w-14 shrink-0 rounded-xl border border-border object-cover"
                    />
                  ) : (
                    <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl border border-border bg-secondary/50 text-muted-foreground">
                      <Package className="h-6 w-6" />
                    </div>
                  )}

                  <div className="min-w-0 flex-1">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <h3 className="truncate text-[15px] font-semibold text-foreground">
                          {p.name}
                        </h3>
                        <p className="text-xs text-muted-foreground">
                          {p.category_name}
                          {p.moq ? ` · Min ${p.moq}` : ""}
                        </p>
                      </div>
                      <span
                        className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-medium ${
                          p.archived_at
                            ? "border-zinc-500/25 bg-zinc-500/15 text-zinc-400"
                            : p.is_active
                              ? "border-emerald-500/25 bg-emerald-500/15 text-emerald-300"
                              : "border-amber-500/25 bg-amber-500/15 text-amber-300"
                        }`}
                      >
                        {p.archived_at ? "Archived" : p.is_active ? "Live" : "Hidden"}
                      </span>
                    </div>

                    <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
                      <span>{p.packaging.length} pack sizes</span>
                      {p.is_featured === 1 && (
                        <span className="inline-flex items-center gap-1 font-medium text-primary">
                          <Sparkles className="h-3 w-3" /> Featured
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {canManage && (
                  <div className="mt-auto space-y-2 border-t border-border/70 pt-2.5">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => openProductEditor(p)}
                        className={`${adminBtnCompact} flex-1`}
                      >
                        <Edit3 className="h-3.5 w-3.5" /> Edit
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          const result = await toggleAdminProductFn({
                            data: { id: p.id, isActive: !p.is_active },
                          });
                          if (result.ok) void load();
                          else setNotice({ type: "error", text: result.message });
                        }}
                        className={`${adminBtnCompact} flex-1`}
                        aria-label={p.is_active ? `Hide ${p.name}` : `Show ${p.name}`}
                      >
                        {p.is_active ? (
                          <>
                            <EyeOff className="h-3.5 w-3.5" /> Hide
                          </>
                        ) : (
                          <>
                            <Eye className="h-3.5 w-3.5" /> Show
                          </>
                        )}
                      </button>
                      <button
                        type="button"
                        aria-label={`More actions for ${p.name}`}
                        aria-expanded={menuOpen}
                        onClick={() => setOpenMenuProductId(menuOpen ? null : p.id)}
                        className={`${adminBtnCompact} px-2.5`}
                      >
                        <MoreHorizontal className="h-4 w-4" />
                      </button>
                    </div>

                    {menuOpen && (
                      <div className="flex flex-wrap gap-1.5 rounded-xl border border-border bg-background/50 p-2">
                        <button
                          type="button"
                          onClick={async () => {
                            const result = await toggleAdminProductFn({
                              data: { id: p.id, isFeatured: !p.is_featured },
                            });
                            if (result.ok) {
                              setOpenMenuProductId(null);
                              void load();
                            } else setNotice({ type: "error", text: result.message });
                          }}
                          className={`${adminBtnSecondary} flex-1 text-xs`}
                        >
                          <Sparkles
                            className={`h-3.5 w-3.5 ${p.is_featured ? "text-primary" : ""}`}
                          />
                          {p.is_featured ? "Unfeature" : "Feature"}
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            const result = await toggleAdminProductFn({
                              data: { id: p.id, archived: !p.archived_at },
                            });
                            if (result.ok) {
                              setOpenMenuProductId(null);
                              void load();
                            } else setNotice({ type: "error", text: result.message });
                          }}
                          className={`${adminBtnSecondary} flex-1 text-xs`}
                        >
                          {p.archived_at ? (
                            <>
                              <RotateCcw className="h-3.5 w-3.5" /> Restore
                            </>
                          ) : (
                            <>
                              <Archive className="h-3.5 w-3.5" /> Archive
                            </>
                          )}
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          aria-label={`Delete ${p.name}`}
                          onClick={async () => {
                            if (
                              !window.confirm(
                                `Permanently delete ${p.name}? Existing order records stay safe.`,
                              )
                            ) {
                              return;
                            }
                            setBusy(true);
                            try {
                              const result = await deleteAdminProductFn({ data: { id: p.id } });
                              if (result.ok) {
                                setOpenMenuProductId(null);
                                await load();
                              } else {
                                setNotice({ type: "error", text: result.message });
                              }
                            } finally {
                              setBusy(false);
                            }
                          }}
                          className={`${adminBtnDanger} flex-1 text-xs`}
                        >
                          <Trash2 className="h-3.5 w-3.5" /> Delete
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
