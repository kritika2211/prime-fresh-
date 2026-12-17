import { useEffect, useState, type FormEvent } from "react";
import { Archive, Edit3, Eye, EyeOff, Plus, RotateCcw, Sparkles, Trash2, Upload } from "lucide-react";
import {
  deleteAdminCategoryFn,
  deleteAdminProductFn,
  deleteAdminPackagingFn,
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
  AdminLoading,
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
}: {
  principal: StaffPrincipal;
  section: "products" | "categories" | "packaging";
}) {
  const [data, setData] = useState<CatalogData | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ type: "success" | "error"; text: string } | null>(null);

  const [editingProduct, setEditingProduct] = useState<ProductDetail | "new" | null>(null);
  const [mainImageUrl, setMainImageUrl] = useState("");
  const [uploadingImage, setUploadingImage] = useState(false);
  const [specs, setSpecs] = useState<{ specKey: string; specValue: string; unit: string }[]>([]);
  const [packs, setPacks] = useState<
    { id?: string | undefined; isActive?: boolean | undefined; name: string; packSize: string; unit: string; material: string; notes: string }[]
  >([]);
  const [gallery, setGallery] = useState<{ imageUrl: string; altText: string }[]>([]);
  const [showArchived, setShowArchived] = useState(false);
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

  function openProductEditor(p: ProductDetail | "new") {
    setEditingProduct(p);
    if (p === "new") {
      setMainImageUrl("");
      setSpecs([]);
      setPacks([]);
      setGallery([]);
    } else {
      setMainImageUrl(p.main_image_url ?? "");
      setSpecs(p.specifications.map((s) => ({ specKey: s.spec_key, specValue: s.spec_value, unit: s.unit })));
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
    }).catch(() => ({ ok: false as const, message: "Check the product fields and image or datasheet URLs, then try again." }));
    setBusy(false);
    if (res.ok) {
      setNotice({ type: "success", text: "Product saved and synced to the public website." });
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
    }).catch(() => ({ ok: false as const, message: "Could not save category. Please check the fields and retry." }));
    setBusy(false);
    if (res.ok) {
      form.reset();
      setShowCategoryForm(false);
      setNotice({ type: "success", text: "Category created." });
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
      setNotice({ type: "success", text: "Packaging variant added." });
      void load();
    } else {
      setNotice({ type: "error", text: res.message });
    }
  }

  if (loading) return <AdminLoading label="Loading product catalogue…" />;
  if (!data) return <AdminAlert type="error" message="Unable to load catalogue." />;

  // CATEGORIES VIEW
  if (section === "categories") {
    return (
      <div className="space-y-5">
        {notice && <AdminAlert type={notice.type} message={notice.text} onDismiss={() => setNotice(null)} />}
        {canManage && (
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => setShowCategoryForm((v) => !v)}
              className={adminBtnPrimary}
            >
              <Plus className="h-4 w-4" /> {showCategoryForm ? "Close Form" : "Add Category"}
            </button>
          </div>
        )}
        {canManage && showCategoryForm && (
          <form onSubmit={handleSaveCategory} className="rounded-xl border border-border bg-card p-5 grid gap-4 sm:grid-cols-2">
            <h3 className="sm:col-span-2 text-base font-semibold">Add Product Category</h3>
            <label className="text-xs font-medium">
              Category Name
              <input name="name" required className={`${adminInput} mt-1`} />
            </label>
            <label className="text-xs font-medium">
              Image URL (e.g. /images/quality.jpg)
              <input name="imageUrl" className={`${adminInput} mt-1`} />
            </label>
            <label className="text-xs font-medium sm:col-span-2">
              Description
              <input name="description" className={`${adminInput} mt-1`} />
            </label>
            <label className="text-xs font-medium">
              Sort Order
              <input name="sortOrder" type="number" min={0} max={999} defaultValue={Math.min(999, data.categories.length + 1)} className={`${adminInput} mt-1`} />
            </label>
            <div className="flex items-end">
              <button type="submit" disabled={busy} className={adminBtnPrimary}>
                <Plus className="h-4 w-4" /> Create Category
              </button>
            </div>
          </form>
        )}

        <div className="grid gap-4 md:grid-cols-3">
          {data.categories.map((c) => (
            <div key={c.id} className="rounded-xl border border-border bg-card p-5 space-y-2">
              <div className="flex items-center justify-between">
                <h4 className="font-display text-2xl">{c.name}</h4>
                <span className="rounded-full bg-secondary px-2.5 py-0.5 text-xs font-medium">
                  {c.product_count ?? 0} products
                </span>
              </div>
              <p className="text-xs text-muted-foreground">{c.description || "No description"}</p>
              {canManage && (
                <div className="space-y-2">
                  <button
                    type="button"
                    disabled={busy || (c.product_count ?? 0) > 0}
                    aria-label={`Remove category ${c.name}`}
                    aria-describedby={(c.product_count ?? 0) > 0 ? `category-removal-${c.id}` : undefined}
                    onClick={async () => {
                      if (!window.confirm(`Permanently remove category "${c.name}"?`)) return;
                      setBusy(true);
                      try {
                        const result = await deleteAdminCategoryFn({ data: { id: c.id } });
                        if (result.ok) {
                          setNotice({ type: "success", text: `Category "${c.name}" removed.` });
                          await load();
                        } else {
                          setNotice({ type: "error", text: result.message });
                        }
                      } catch {
                        setNotice({ type: "error", text: "Could not remove category. Please retry." });
                      } finally {
                        setBusy(false);
                      }
                    }}
                    className={adminBtnDanger}
                  >
                    <Trash2 className="h-3.5 w-3.5" /> Remove Category
                  </button>
                  {(c.product_count ?? 0) > 0 && (
                    <p id={`category-removal-${c.id}`} className="text-xs text-muted-foreground">
                      Reassign all products in the Products tab before removing this category.
                      Include archived products using Show archived products.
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
  if (section === "packaging") {
    return (
      <div className="space-y-5">
        {notice && <AdminAlert type={notice.type} message={notice.text} onDismiss={() => setNotice(null)} />}
        {canManage && (
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => setShowPackagingForm((v) => !v)}
              className={adminBtnPrimary}
            >
              <Plus className="h-4 w-4" /> {showPackagingForm ? "Close Form" : "Add Packaging"}
            </button>
          </div>
        )}
        {canManage && showPackagingForm && (
          <form onSubmit={handleSavePackaging} className="rounded-xl border border-border bg-card p-5 grid gap-4 sm:grid-cols-3">
            <h3 className="sm:col-span-3 text-base font-semibold">Add Packaging Variant</h3>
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
              Variant Name (e.g. 15 kg Tin)
              <input name="name" required className={`${adminInput} mt-1`} />
            </label>
            <label className="text-xs font-medium">
              Pack Size
              <input name="packSize" placeholder="e.g. 15" className={`${adminInput} mt-1`} />
            </label>
            <label className="text-xs font-medium">
              Unit
              <input name="unit" placeholder="e.g. kg / litres" className={`${adminInput} mt-1`} />
            </label>
            <label className="text-xs font-medium">
              Material
              <input name="material" placeholder="e.g. Tinplate / HDPE Drum / PP Bag" className={`${adminInput} mt-1`} />
            </label>
            <label className="text-xs font-medium">
              Notes
              <input name="notes" className={`${adminInput} mt-1`} />
            </label>
            <div className="sm:col-span-3">
              <button type="submit" disabled={busy} className={adminBtnPrimary}>
                <Plus className="h-4 w-4" /> Save Packaging Variant
              </button>
            </div>
          </form>
        )}

        {data.packagingVariants.length === 0 ? (
          <AdminEmpty
            title="No packaging variants configured"
            description="Add verified tin, drum, tanker, or bag packaging sizes above once confirmed with production."
          />
        ) : (
          <div className="overflow-hidden rounded-xl border border-border bg-card">
            <table className="responsive-table w-full text-left text-sm">
              <thead className="border-b border-border bg-secondary/40 text-xs uppercase text-muted-foreground">
                <tr>
                  <th className="px-4 py-3">Product</th>
                  <th className="px-4 py-3">Variant</th>
                  <th className="px-4 py-3">Size &amp; Material</th>
                  <th className="px-4 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {data.packagingVariants.map((pk) => (
                  <tr key={pk.id}>
                    <td data-label="Product" className="px-4 py-3 font-medium">{pk.product_name}</td>
                    <td data-label="Variant" className="px-4 py-3">{pk.name}</td>
                    <td data-label="Size &amp; Material" className="px-4 py-3 text-muted-foreground">
                      {[pk.pack_size && `${pk.pack_size} ${pk.unit}`.trim(), pk.material].filter(Boolean).join(" · ") || "—"}
                    </td>
                    <td data-label="Action" className="px-4 py-3 text-right">
                      {canManage && (
                        <button
                          type="button"
                          onClick={async () => {
                            if (!window.confirm("Remove this packaging variant?")) return;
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
        )}
      </div>
    );
  }

  // PRODUCTS CRUD VIEW
  if (editingProduct) {
    const p = editingProduct === "new" ? null : editingProduct;
    return (
      <div className="space-y-5">
        {notice && <AdminAlert type={notice.type} message={notice.text} onDismiss={() => setNotice(null)} />}
        <form onSubmit={handleSaveProduct} className="rounded-xl border border-border bg-card p-6 space-y-6">
          <div className="flex items-center justify-between border-b border-border pb-4">
            <h3 className="font-display text-3xl">{p ? `Edit ${p.name}` : "Create New Product"}</h3>
            <button type="button" onClick={() => setEditingProduct(null)} className={adminBtnSecondary}>
              Cancel
            </button>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <label className="text-xs font-medium">
              Product Name *
              <input name="name" required defaultValue={p?.name ?? ""} className={`${adminInput} mt-1`} />
            </label>
            <label className="text-xs font-medium">
              Category *
              <select name="categoryId" required defaultValue={p?.category_id ?? data.categories[0]?.id} className={`${adminInput} mt-1`}>
                {data.categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-xs font-medium sm:col-span-2">
              Short Summary *
              <input name="shortDescription" required defaultValue={p?.short_description ?? ""} className={`${adminInput} mt-1`} />
            </label>
            <label className="text-xs font-medium sm:col-span-2">
              Full B2B Description
              <textarea name="description" rows={4} defaultValue={p?.description ?? ""} className={`${adminInput} mt-1`} />
            </label>
            <div className="text-xs font-medium space-y-2">
              <label className="block">
                Main Product Photo (upload JPG/PNG/WebP or enter URL)
                <div className="mt-1 flex gap-2">
                  <input
                    name="mainImageUrl"
                    value={mainImageUrl}
                    onChange={(e) => setMainImageUrl(e.target.value)}
                    placeholder="/images/yellow-mustard-oil.jpg"
                    className={adminInput}
                  />
                  <label className={`${adminBtnSecondary} shrink-0 cursor-pointer`}>
                    <Upload className="h-3.5 w-3.5" />
                    <span>{uploadingImage ? "Uploading…" : "Upload"}</span>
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
                            setNotice({ type: "success", text: `Uploaded photo ${res.data.originalName}. Click Save to publish.` });
                          } else {
                            setNotice({ type: "error", text: res.message });
                          }
                        } catch (err) {
                          setNotice({
                            type: "error",
                            text: err instanceof Error ? err.message : "Could not upload product image.",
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
                <div className="flex items-center gap-3 rounded-lg border border-border/70 bg-background/50 p-2">
                  <img
                    src={mainImageUrl.trim()}
                    alt={p?.name || "Product preview"}
                    className="h-12 w-12 rounded-md object-cover border border-border"
                  />
                  <span className="truncate text-[11px] text-muted-foreground">{mainImageUrl.trim()}</span>
                </div>
              )}
            </div>
            <label className="text-xs font-medium">
              Minimum Order Quantity (leave blank if unverified)
              <input name="moq" defaultValue={p?.moq ?? ""} placeholder="e.g. 500 kg" className={`${adminInput} mt-1`} />
            </label>
            <label className="text-xs font-medium">
              Datasheet PDF URL (from Documents / Media Library)
              <input name="datasheetUrl" defaultValue={p?.datasheet_url ?? ""} className={`${adminInput} mt-1`} />
            </label>
            <label className="text-xs font-medium">
              Commercial Applications (one per line)
              <textarea
                name="applications"
                rows={3}
                defaultValue={p?.applications.join("\n") ?? ""}
                className={`${adminInput} mt-1`}
              />
            </label>
            <div className="flex flex-wrap gap-6 sm:col-span-2 text-sm">
              <label className="inline-flex items-center gap-2">
                <input type="checkbox" name="isActive" defaultChecked={p ? Boolean(p.is_active) : true} />
                Published on public website
              </label>
              <label className="inline-flex items-center gap-2">
                <input type="checkbox" name="isFeatured" defaultChecked={p ? Boolean(p.is_featured) : false} />
                Featured on homepage
              </label>
            </div>
          </div>

          {/* Technical Specifications */}
          <div className="border-t border-border pt-4 space-y-3">
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-semibold">Technical Specifications (verified only)</h4>
              <button
                type="button"
                onClick={() => setSpecs([...specs, { specKey: "", specValue: "", unit: "" }])}
                className={adminBtnSecondary}
              >
                <Plus className="h-3.5 w-3.5" /> Add Spec
              </button>
            </div>
            {specs.map((s, idx) => (
              <div key={idx} className="grid gap-2 sm:grid-cols-[1fr_1fr_120px_auto]">
                <input
                  placeholder="Parameter"
                  value={s.specKey}
                  onChange={(e) => setSpecs(specs.map((x, i) => (i === idx ? { ...x, specKey: e.target.value } : x)))}
                  className={adminInput}
                />
                <input
                  placeholder="Value"
                  value={s.specValue}
                  onChange={(e) => setSpecs(specs.map((x, i) => (i === idx ? { ...x, specValue: e.target.value } : x)))}
                  className={adminInput}
                />
                <input
                  placeholder="Unit"
                  value={s.unit}
                  onChange={(e) => setSpecs(specs.map((x, i) => (i === idx ? { ...x, unit: e.target.value } : x)))}
                  className={adminInput}
                />
                <button
                  type="button"
                  onClick={() => setSpecs(specs.filter((_, i) => i !== idx))}
                  className={adminBtnDanger}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>

          {/* Packaging Variants */}
          <div className="border-t border-border pt-4 space-y-3">
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-semibold">Packaging Variants</h4>
              <button
                type="button"
                onClick={() =>
                  setPacks([...packs, { name: "", packSize: "", unit: "", material: "", notes: "" }])
                }
                className={adminBtnSecondary}
              >
                <Plus className="h-3.5 w-3.5" /> Add Packaging
              </button>
            </div>
            {packs.map((pk, idx) => (
              <div key={idx} className="grid gap-2 sm:grid-cols-[1fr_90px_90px_1fr_auto]">
                <input
                  placeholder="Name (e.g. 15 kg Tin)"
                  value={pk.name}
                  onChange={(e) => setPacks(packs.map((x, i) => (i === idx ? { ...x, name: e.target.value } : x)))}
                  className={adminInput}
                />
                <input
                  placeholder="Size"
                  value={pk.packSize}
                  onChange={(e) => setPacks(packs.map((x, i) => (i === idx ? { ...x, packSize: e.target.value } : x)))}
                  className={adminInput}
                />
                <input
                  placeholder="Unit"
                  value={pk.unit}
                  onChange={(e) => setPacks(packs.map((x, i) => (i === idx ? { ...x, unit: e.target.value } : x)))}
                  className={adminInput}
                />
                <input
                  placeholder="Material"
                  value={pk.material}
                  onChange={(e) => setPacks(packs.map((x, i) => (i === idx ? { ...x, material: e.target.value } : x)))}
                  className={adminInput}
                />
                <label className="text-xs">Notes<input value={pk.notes} className={adminInput} onChange={e => setPacks(packs.map((x,i) => i === idx ? {...x,notes:e.target.value} : x))} /></label>
                <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={pk.isActive ?? true} onChange={e => setPacks(packs.map((x,i) => i === idx ? {...x,isActive:e.target.checked} : x))} />Available</label>
                <button
                  type="button"
                  onClick={() => setPacks(packs.filter((_, i) => i !== idx))}
                  className={adminBtnDanger}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>

          {/* Additional Gallery Images */}
          <div className="border-t border-border pt-4 space-y-3">
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-semibold">Additional Gallery Images</h4>
              <button
                type="button"
                onClick={() => setGallery([...gallery, { imageUrl: "", altText: "" }])}
                className={adminBtnSecondary}
              >
                <Plus className="h-3.5 w-3.5" /> Add Image
              </button>
            </div>
            {gallery.map((g, idx) => (
              <div key={idx} className="grid gap-2 sm:grid-cols-[1fr_1fr_auto_auto]">
                <input
                  placeholder="Image URL"
                  value={g.imageUrl}
                  onChange={(e) => setGallery(gallery.map((x, i) => (i === idx ? { ...x, imageUrl: e.target.value } : x)))}
                  className={adminInput}
                />
                <input
                  placeholder="Alt text"
                  value={g.altText}
                  onChange={(e) => setGallery(gallery.map((x, i) => (i === idx ? { ...x, altText: e.target.value } : x)))}
                  className={adminInput}
                />
                <label className={`${adminBtnSecondary} cursor-pointer`} title="Upload gallery photo">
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
                            prev.map((x, i) => (i === idx ? { ...x, imageUrl: res.data.url } : x)),
                          );
                          setNotice({ type: "success", text: `Uploaded gallery image ${res.data.originalName}.` });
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

          <div className="flex gap-3 border-t border-border pt-4">
            <button type="submit" disabled={busy} className={adminBtnPrimary}>
              {busy ? "Saving…" : "Save & Publish Changes"}
            </button>
            <button type="button" onClick={() => setEditingProduct(null)} className={adminBtnSecondary}>
              Cancel
            </button>
          </div>
        </form>
      </div>
    );
  }

  const visibleProducts = data.products.filter((p) => (showArchived ? true : !p.archived_at));

  return (
    <div className="space-y-5">
      {notice && <AdminAlert type={notice.type} message={notice.text} onDismiss={() => setNotice(null)} />}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <label className="inline-flex items-center gap-2 text-sm text-muted-foreground">
          <input type="checkbox" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} />
          Show archived products
        </label>
        {canManage && (
          <button type="button" onClick={() => openProductEditor("new")} className={adminBtnPrimary}>
            <Plus className="h-4 w-4" /> Add Product
          </button>
        )}
      </div>

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {visibleProducts.map((p) => (
          <div key={p.id} className="flex flex-col rounded-xl border border-border bg-card p-5 shadow-sm">
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  {p.category_name}
                </p>
                <h3 className="mt-1 font-display text-2xl text-foreground">{p.name}</h3>
              </div>
              <span
                className={`rounded-full border px-2.5 py-0.5 text-xs font-medium ${
                  p.archived_at
                    ? "border-zinc-500/25 bg-zinc-500/15 text-zinc-400"
                    : p.is_active
                      ? "border-emerald-500/25 bg-emerald-500/15 text-emerald-300"
                      : "border-amber-500/25 bg-amber-500/15 text-amber-300"
                }`}
              >
                {p.archived_at ? "Archived" : p.is_active ? "Published" : "Hidden"}
              </span>
            </div>
            <p className="mt-2 text-xs text-muted-foreground line-clamp-2">{p.short_description}</p>
            <p className="mt-3 text-xs text-muted-foreground">
              {p.specifications.length} specs · {p.packaging.length} packaging options
              {p.is_featured ? " · Featured" : ""}
            </p>
            {canManage && (
              <div className="mt-auto flex flex-wrap gap-2 border-t border-border pt-4 mt-4">
                <button type="button" onClick={() => openProductEditor(p)} className={adminBtnSecondary}>
                  <Edit3 className="h-3.5 w-3.5" /> Edit
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    const result = await toggleAdminProductFn({ data: { id: p.id, isActive: !p.is_active } });
                    if (result.ok) void load();
                    else setNotice({type:"error",text:result.message});
                  }}
                  className={adminBtnSecondary}
                  title={p.is_active ? "Unpublish" : "Publish"}
                >
                  {p.is_active ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                </button>
                <button type="button" disabled={busy} className={adminBtnDanger}
                  aria-label={`Delete ${p.name}`}
                  onClick={async () => {
                    if (!window.confirm(`Permanently delete ${p.name}? Existing order details will be retained.`)) return;
                    setBusy(true);
                    try {
                      const result = await deleteAdminProductFn({ data: { id: p.id } });
                      if (result.ok) await load();
                      else setNotice({ type: "error", text: result.message });
                    } finally { setBusy(false); }
                  }}><Trash2 className="h-4 w-4" /> Delete</button>
                <button
                  type="button"
                  onClick={async () => {
                    const result = await toggleAdminProductFn({ data: { id: p.id, isFeatured: !p.is_featured } });
                    if (result.ok) void load();
                    else setNotice({type:"error",text:result.message});
                  }}
                  className={adminBtnSecondary}
                  title="Toggle featured"
                >
                  <Sparkles className={`h-3.5 w-3.5 ${p.is_featured ? "text-amber-600" : ""}`} />
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    const result = await toggleAdminProductFn({ data: { id: p.id, archived: !p.archived_at } });
                    if (result.ok) void load();
                    else setNotice({type:"error",text:result.message});
                  }}
                  className={adminBtnSecondary}
                  title={p.archived_at ? "Restore" : "Archive"}
                >
                  {p.archived_at ? <RotateCcw className="h-3.5 w-3.5" /> : <Archive className="h-3.5 w-3.5" />}
                </button>
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
