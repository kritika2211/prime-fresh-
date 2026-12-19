import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  Archive,
  ArrowLeft,
  ChevronRight,
  Download,
  Edit3,
  FileText,
  IndianRupee,
  Phone,
  Plus,
  Search,
  ShoppingBag,
  X,
} from "lucide-react";
import {
  archiveAdminCustomerFn,
  fetchAdminCustomerDetail,
  fetchAdminCustomers,
  saveAdminCustomerFn,
} from "@backend/routes/admin.routes";
import { hasPermission } from "@backend/middlewares/rbac";
import {
  BUYER_CATEGORIES,
  formatDateIN,
  formatINR,
  toCsv,
  type StaffPrincipal,
} from "@backend/models/types";
import {
  AdminAlert,
  AdminEmpty,
  AdminExpandable,
  AdminLoading,
  StatusBadge,
  adminBtnCompact,
  adminBtnDanger,
  adminBtnPrimary,
  adminBtnSecondary,
  adminInput,
  downloadCsvFile,
} from "./admin-ui";

type CustomerSummary = Extract<
  Awaited<ReturnType<typeof fetchAdminCustomers>>,
  { ok: true }
>["data"][number];
type CustomerDetail = Extract<
  Awaited<ReturnType<typeof fetchAdminCustomerDetail>>,
  { ok: true }
>["data"];

export function CustomersModule({
  principal,
  initialOpenForm,
  onStartQuotation,
  onOpenOrders,
  onCollectPayment,
}: {
  principal: StaffPrincipal;
  initialOpenForm?: boolean | undefined;
  onStartQuotation: (customerId: string) => void;
  onOpenOrders?: (orderId?: string) => void;
  onCollectPayment?: (orderId?: string) => void;
}) {
  const [rows, setRows] = useState<CustomerSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [creating, setCreating] = useState(Boolean(initialOpenForm));
  const [editing, setEditing] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<CustomerDetail | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ type: "success" | "error"; text: string } | null>(null);

  const detailRef = useRef<HTMLDivElement | null>(null);
  const canManage = hasPermission(principal.permissions, "customers.manage");
  const canQuote = hasPermission(principal.permissions, "quotations.manage");

  async function loadList() {
    setLoading(true);
    const res = await fetchAdminCustomers({ data: { search } });
    if (res.ok) setRows(res.data);
    else setNotice({ type: "error", text: res.message });
    setLoading(false);
  }

  async function loadDetail(id: string) {
    setSelectedId(id);
    setEditing(false);
    const res = await fetchAdminCustomerDetail({ data: { id } });
    if (res.ok) {
      setDetail(res.data);
      if (typeof window !== "undefined" && window.innerWidth < 1280) {
        requestAnimationFrame(() => {
          detailRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
        });
      }
    } else {
      setNotice({ type: "error", text: res.message });
    }
  }

  useEffect(() => {
    void loadList();
  }, []);

  useEffect(() => {
    if (initialOpenForm) setCreating(true);
  }, [initialOpenForm]);

  async function handleSave(e: FormEvent<HTMLFormElement>, editId?: string) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    setBusy(true);
    const res = await saveAdminCustomerFn({
      data: {
        id: editId,
        businessName: String(fd.get("businessName") ?? ""),
        contactPerson: String(fd.get("contactPerson") ?? ""),
        email: String(fd.get("email") ?? ""),
        phone: String(fd.get("phone") ?? ""),
        gstin: String(fd.get("gstin") ?? ""),
        category: String(fd.get("category") ?? ""),
        notes: String(fd.get("notes") ?? ""),
        billingAddress: String(fd.get("billingAddress") ?? ""),
        shippingAddress: String(fd.get("shippingAddress") ?? ""),
      },
    });
    setBusy(false);
    if (res.ok) {
      setCreating(false);
      setEditing(false);
      setNotice({
        type: "success",
        text: editId ? "Customer details updated." : "New customer added.",
      });
      void loadList();
      if (editId) void loadDetail(editId);
    } else {
      setNotice({ type: "error", text: res.message });
    }
  }

  // Compute full financial summary for the open customer
  const customerOrders = detail?.orders ?? [];
  const validCustomerOrders = customerOrders.filter((o) => String(o["status"]) !== "Cancelled");
  const customerTotalPaise = validCustomerOrders.reduce(
    (s, o) => s + Number(o["total_paise"] ?? 0),
    0,
  );
  const customerPaidPaise = validCustomerOrders.reduce(
    (s, o) => s + Number(o["paid_paise"] ?? 0),
    0,
  );
  const customerPendingPaise = Math.max(0, customerTotalPaise - customerPaidPaise);
  const firstUnpaidOrder = validCustomerOrders.find(
    (o) => Number(o["total_paise"] ?? 0) - Number(o["paid_paise"] ?? 0) > 0,
  );

  const editBilling = detail?.addresses.find((a) => String(a["address_type"]) === "billing");
  const editShipping = detail?.addresses.find((a) => String(a["address_type"]) === "shipping");

  return (
    <div className="space-y-3.5 lg:space-y-5">
      {notice && (
        <AdminAlert type={notice.type} message={notice.text} onDismiss={() => setNotice(null)} />
      )}

      <div className="flex items-center gap-2">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void loadList();
          }}
          className="relative flex-1 min-w-0"
        >
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search buyer, phone, GSTIN…"
            className={`${adminInput} pl-9`}
          />
        </form>
        {rows.length > 0 && (
          <button
            type="button"
            onClick={() =>
              downloadCsvFile(
                toCsv(
                  [
                    "Customer Code",
                    "Business Name",
                    "Contact Person",
                    "Phone",
                    "Email",
                    "GSTIN",
                    "Category",
                    "Enquiries",
                    "Quotations",
                    "Orders",
                  ],
                  rows.map((c) => [
                    c.customer_code,
                    c.business_name,
                    c.contact_person,
                    c.phone,
                    c.email,
                    c.gstin,
                    c.category,
                    c.enquiries_count,
                    c.quotations_count,
                    c.orders_count,
                  ]),
                ),
                `prime-fresh-customers-${new Date().toISOString().slice(0, 10)}.csv`,
              )
            }
            className={`${adminBtnCompact} shrink-0`}
            aria-label="Export CSV"
          >
            <Download className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">CSV</span>
          </button>
        )}
        {canManage && (
          <button
            type="button"
            onClick={() => setCreating((v) => !v)}
            className={`${adminBtnPrimary} shrink-0`}
          >
            <Plus className="h-4 w-4" />
            <span className="sm:hidden">{creating ? "Close" : "Add"}</span>
            <span className="hidden sm:inline">{creating ? "Close Form" : "Add Customer"}</span>
          </button>
        )}
      </div>

      {creating && canManage && (
        <form
          onSubmit={(e) => void handleSave(e)}
          className="admin-card rounded-xl p-3.5 sm:p-5 grid gap-3 sm:gap-4 sm:grid-cols-2"
        >
          <div className="sm:col-span-2">
            <h3 className="text-base font-semibold text-foreground">Add a New Customer</h3>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Enter the buyer’s business name and contact details. Only starred (*) fields are
              required.
            </p>
          </div>
          <label className="text-xs font-medium">
            Business Name *
            <input name="businessName" required className={`${adminInput} mt-1`} />
          </label>
          <label className="text-xs font-medium">
            Contact Person *
            <input name="contactPerson" required className={`${adminInput} mt-1`} />
          </label>
          <label className="text-xs font-medium">
            Phone *
            <input name="phone" required className={`${adminInput} mt-1`} />
          </label>
          <label className="text-xs font-medium">
            Email (optional)
            <input name="email" type="email" className={`${adminInput} mt-1`} />
          </label>
          <label className="text-xs font-medium">
            GSTIN (optional)
            <input name="gstin" maxLength={15} className={`${adminInput} mt-1 uppercase`} />
          </label>
          <label className="text-xs font-medium">
            Buyer Type
            <select name="category" className={`${adminInput} mt-1`}>
              {BUYER_CATEGORIES.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </label>
          <label className="text-xs font-medium">
            Billing Address (optional)
            <textarea name="billingAddress" rows={2} className={`${adminInput} mt-1`} />
          </label>
          <label className="text-xs font-medium">
            Delivery Address (optional)
            <textarea name="shippingAddress" rows={2} className={`${adminInput} mt-1`} />
          </label>
          <label className="text-xs font-medium sm:col-span-2">
            Notes (optional)
            <textarea name="notes" rows={2} className={`${adminInput} mt-1`} />
          </label>
          <div className="sm:col-span-2 flex gap-2">
            <button type="submit" disabled={busy} className={adminBtnPrimary}>
              {busy ? "Saving…" : "Save Customer"}
            </button>
            <button type="button" onClick={() => setCreating(false)} className={adminBtnSecondary}>
              Cancel
            </button>
          </div>
        </form>
      )}

      <div className={selectedId ? "grid gap-5 xl:grid-cols-[1.1fr_1fr]" : ""}>
        {loading ? (
          <AdminLoading label="Loading customers…" />
        ) : rows.length === 0 ? (
          <AdminEmpty
            title="No customers added yet"
            description="Tap “Add” above, or open an enquiry and save the buyer."
          />
        ) : (
          <div
            className={
              selectedId ? "hidden xl:grid gap-3.5 sm:grid-cols-2" : "grid gap-3 sm:grid-cols-2"
            }
          >
            {rows.map((c) => (
              <div
                key={c.id}
                role="button"
                tabIndex={0}
                onClick={() => void loadDetail(c.id)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    void loadDetail(c.id);
                  }
                }}
                className={`admin-card-interactive rounded-2xl p-4 space-y-2.5 cursor-pointer ${
                  selectedId === c.id ? "!border-primary ring-1 ring-primary/30" : ""
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-mono text-xs font-semibold text-primary">
                      {c.customer_code}
                    </p>
                    <h3 className="mt-0.5 truncate text-[15px] font-semibold text-foreground">
                      {c.business_name}
                    </h3>
                    <p className="truncate text-[13px] text-muted-foreground">
                      {c.contact_person} · {c.phone}
                    </p>
                  </div>
                  <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground mt-1" />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                  <span>
                    {c.orders_count} {c.orders_count === 1 ? "order" : "orders"} ·{" "}
                    {c.quotations_count} {c.quotations_count === 1 ? "quote" : "quotes"} ·{" "}
                    {c.enquiries_count} {c.enquiries_count === 1 ? "enquiry" : "enquiries"}
                  </span>
                  {c.gstin && <span className="font-mono">GSTIN: {c.gstin}</span>}
                </div>

                <div
                  onClick={(e) => e.stopPropagation()}
                  onKeyDown={(e) => e.stopPropagation()}
                  className="flex flex-wrap items-center gap-2 border-t border-border/70 pt-3"
                >
                  {c.phone && (
                    <a href={`tel:${c.phone.replace(/[^+\d]/g, "")}`} className={adminBtnCompact}>
                      <Phone className="h-3.5 w-3.5" /> Call
                    </a>
                  )}
                  {canQuote && (
                    <button
                      type="button"
                      onClick={() => onStartQuotation(c.id)}
                      className={`${adminBtnPrimary} ml-auto`}
                    >
                      <FileText className="h-3.5 w-3.5" /> Quote
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Complete Customer History & Edit Panel */}
        {selectedId && detail && (
          <div ref={detailRef} className="space-y-3">
            <button
              type="button"
              onClick={() => {
                setSelectedId(null);
                setDetail(null);
                setEditing(false);
              }}
              className={`${adminBtnSecondary} xl:hidden`}
            >
              <ArrowLeft className="h-4 w-4" /> All Customers
            </button>
            <div className="admin-card rounded-2xl p-3.5 sm:p-5 space-y-4 lg:space-y-5">
              <div className="flex items-start justify-between gap-2 border-b border-border pb-3">
                <div className="min-w-0">
                  <p className="font-mono text-xs font-semibold text-primary">
                    {String(detail.customer["customer_code"])}
                  </p>
                  <h3 className="text-lg font-semibold text-foreground">
                    {String(detail.customer["business_name"])}
                  </h3>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  {canManage && (
                    <button
                      type="button"
                      onClick={() => setEditing((v) => !v)}
                      className={`${adminBtnCompact} shrink-0 whitespace-nowrap`}
                    >
                      <Edit3 className="h-3.5 w-3.5" /> {editing ? "Cancel Edit" : "Edit"}
                    </button>
                  )}
                  <button
                    type="button"
                    aria-label="Close customer history"
                    onClick={() => {
                      setSelectedId(null);
                      setDetail(null);
                      setEditing(false);
                    }}
                    className="shrink-0 rounded-lg border border-border p-1.5 text-muted-foreground hover:text-foreground cursor-pointer"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </div>

              {editing && canManage ? (
                <form
                  key={selectedId}
                  onSubmit={(e) => void handleSave(e, selectedId)}
                  className="grid gap-3 sm:grid-cols-2"
                >
                  <label className="text-xs font-medium">
                    Business Name *
                    <input
                      name="businessName"
                      required
                      defaultValue={String(detail.customer["business_name"] ?? "")}
                      className={`${adminInput} mt-1`}
                    />
                  </label>
                  <label className="text-xs font-medium">
                    Contact Person *
                    <input
                      name="contactPerson"
                      required
                      defaultValue={String(detail.customer["contact_person"] ?? "")}
                      className={`${adminInput} mt-1`}
                    />
                  </label>
                  <label className="text-xs font-medium">
                    Phone *
                    <input
                      name="phone"
                      required
                      defaultValue={String(detail.customer["phone"] ?? "")}
                      className={`${adminInput} mt-1`}
                    />
                  </label>
                  <label className="text-xs font-medium">
                    Email
                    <input
                      name="email"
                      type="email"
                      defaultValue={String(detail.customer["email"] ?? "")}
                      className={`${adminInput} mt-1`}
                    />
                  </label>
                  <label className="text-xs font-medium">
                    GSTIN
                    <input
                      name="gstin"
                      maxLength={15}
                      defaultValue={String(detail.customer["gstin"] ?? "")}
                      className={`${adminInput} mt-1 uppercase`}
                    />
                  </label>
                  <label className="text-xs font-medium">
                    Buyer Type
                    <select
                      name="category"
                      defaultValue={String(detail.customer["category"] ?? BUYER_CATEGORIES[0])}
                      className={`${adminInput} mt-1`}
                    >
                      {BUYER_CATEGORIES.map((c) => (
                        <option key={c}>{c}</option>
                      ))}
                    </select>
                  </label>
                  <label className="text-xs font-medium">
                    Billing Address
                    <input
                      name="billingAddress"
                      defaultValue={String(editBilling?.["line1"] ?? "")}
                      className={`${adminInput} mt-1`}
                    />
                  </label>
                  <label className="text-xs font-medium">
                    Delivery Address
                    <input
                      name="shippingAddress"
                      defaultValue={String(editShipping?.["line1"] ?? "")}
                      className={`${adminInput} mt-1`}
                    />
                  </label>
                  <label className="text-xs font-medium sm:col-span-2">
                    Notes
                    <input
                      name="notes"
                      defaultValue={String(detail.customer["notes"] ?? "")}
                      className={`${adminInput} mt-1`}
                    />
                  </label>
                  <div className="sm:col-span-2 flex gap-2">
                    <button type="submit" disabled={busy} className={adminBtnPrimary}>
                      {busy ? "Saving…" : "Save Changes"}
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditing(false)}
                      className={adminBtnSecondary}
                    >
                      Cancel
                    </button>
                  </div>
                </form>
              ) : (
                <>
                  {/* Customer Payment & Business Summary (Non-Cramped) */}
                  <div className="border-t border-border/70 pt-3.5 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2.5">
                      <div>
                        <p className="text-xs font-medium text-muted-foreground">Pending Payment</p>
                        <p
                          className={`mt-0.5 text-xl font-semibold tabular-nums whitespace-nowrap ${
                            customerPendingPaise > 0 ? "text-primary" : "text-emerald-300"
                          }`}
                        >
                          {customerPendingPaise > 0 ? formatINR(customerPendingPaise) : "All Paid"}
                        </p>
                      </div>
                      {customerPendingPaise > 0 && onCollectPayment && firstUnpaidOrder && (
                        <button
                          type="button"
                          onClick={() => onCollectPayment(String(firstUnpaidOrder["id"]))}
                          className={`${adminBtnCompact} shrink-0 whitespace-nowrap`}
                        >
                          <IndianRupee className="h-3.5 w-3.5 text-primary" /> Record Payment
                        </button>
                      )}
                    </div>
                    <div className="grid grid-cols-2 gap-3 border-t border-border/50 pt-2.5 text-[13px] tabular-nums">
                      <div>
                        <span className="text-muted-foreground">Total Orders Value</span>
                        <p className="font-semibold text-foreground whitespace-nowrap">
                          {formatINR(customerTotalPaise)}
                        </p>
                      </div>
                      <div className="text-right">
                        <span className="text-muted-foreground">Amount Paid</span>
                        <p className="font-semibold text-emerald-300 whitespace-nowrap">
                          {formatINR(customerPaidPaise)}
                        </p>
                      </div>
                    </div>
                  </div>

                  {/* Quick Contact & Action Bar */}
                  <div className="flex flex-wrap gap-2">
                    {String(detail.customer["phone"] ?? "") && (
                      <a
                        href={`tel:${String(detail.customer["phone"]).replace(/[^+\d]/g, "")}`}
                        className={adminBtnCompact}
                      >
                        <Phone className="h-3.5 w-3.5" /> Call
                      </a>
                    )}
                    {canQuote && (
                      <button
                        type="button"
                        onClick={() => onStartQuotation(selectedId)}
                        className={`${adminBtnPrimary} flex-1 sm:flex-none`}
                      >
                        <FileText className="h-3.5 w-3.5" /> New Quote
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-1 min-[360px]:grid-cols-2 gap-2.5 sm:gap-3 text-xs border-t border-border pt-3">
                    <div>
                      <p className="text-muted-foreground">Contact Person</p>
                      <p className="font-medium">{String(detail.customer["contact_person"])}</p>
                    </div>
                    <div>
                      <p className="text-muted-foreground">Phone</p>
                      <p className="font-medium">{String(detail.customer["phone"])}</p>
                    </div>
                    <div>
                      <p className="text-muted-foreground">Email</p>
                      <p className="font-medium break-all">
                        {String(detail.customer["email"] || "—")}
                      </p>
                    </div>
                    <div>
                      <p className="text-muted-foreground">GSTIN</p>
                      <p className="font-mono font-medium break-all">
                        {String(detail.customer["gstin"] || "—")}
                      </p>
                    </div>
                  </div>

                  {detail.addresses.length > 0 && (
                    <div className="space-y-1.5 border-t border-border pt-3 text-xs">
                      <p className="font-semibold text-muted-foreground">Saved Addresses</p>
                      {detail.addresses.map((a) => (
                        <p key={String(a["id"])}>
                          <strong className="capitalize">{String(a["address_type"])}:</strong>{" "}
                          {String(a["line1"])}
                        </p>
                      ))}
                    </div>
                  )}

                  {/* Complete History: Orders, Quotations, Enquiries */}
                  <div className="space-y-2.5 border-t border-border pt-3 text-xs">
                    <AdminExpandable
                      title="Orders"
                      badge={detail.orders.length}
                      defaultOpen={detail.orders.length > 0}
                      className="!bg-background/40 !p-3"
                    >
                      <div className="space-y-2">
                        {detail.orders.length === 0 ? (
                          <p className="text-muted-foreground">No orders placed yet.</p>
                        ) : (
                          detail.orders.map((o) => {
                            const bal = Math.max(
                              0,
                              Number(o["total_paise"] ?? 0) - Number(o["paid_paise"] ?? 0),
                            );
                            return (
                              <div
                                key={String(o["id"])}
                                className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-card/70 px-3 py-2"
                              >
                                <div>
                                  <span className="font-mono font-semibold text-primary">
                                    {String(o["order_number"])}
                                  </span>
                                  <span className="ml-2 text-muted-foreground">
                                    {formatDateIN(String(o["created_at"]))}
                                  </span>
                                </div>
                                <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                                  <span className="font-semibold tabular-nums">
                                    {formatINR(Number(o["total_paise"]))}
                                  </span>
                                  {bal > 0 && (
                                    <span className="text-[11px] text-amber-300 tabular-nums">
                                      (Due {formatINR(bal)})
                                    </span>
                                  )}
                                  <StatusBadge status={String(o["status"])} />
                                  {onOpenOrders && (
                                    <button
                                      type="button"
                                      onClick={() => onOpenOrders(String(o["id"]))}
                                      className="inline-flex items-center gap-1 text-primary hover:underline cursor-pointer"
                                    >
                                      <ShoppingBag className="h-3 w-3" /> Open
                                    </button>
                                  )}
                                </div>
                              </div>
                            );
                          })
                        )}
                      </div>
                    </AdminExpandable>

                    <AdminExpandable
                      title="Quotations Sent"
                      badge={detail.quotations.length}
                      className="!bg-background/40 !p-3"
                    >
                      <div className="space-y-2">
                        {detail.quotations.length === 0 ? (
                          <p className="text-muted-foreground">No quotations sent yet.</p>
                        ) : (
                          detail.quotations.map((q) => (
                            <div
                              key={String(q["id"])}
                              className="flex flex-wrap items-center justify-between gap-1.5 rounded-xl bg-card/70 px-3 py-2"
                            >
                              <span className="font-mono font-semibold">
                                {String(q["quotation_number"])}
                              </span>
                              <span className="tabular-nums">
                                {formatINR(Number(q["total_paise"]))}
                              </span>
                              <StatusBadge status={String(q["status"])} />
                            </div>
                          ))
                        )}
                      </div>
                    </AdminExpandable>

                    <AdminExpandable
                      title="Enquiries"
                      badge={detail.enquiries.length}
                      className="!bg-background/40 !p-3"
                    >
                      <div className="space-y-2">
                        {detail.enquiries.length === 0 ? (
                          <p className="text-muted-foreground">No enquiries linked.</p>
                        ) : (
                          detail.enquiries.map((e) => (
                            <div
                              key={String(e["id"])}
                              className="flex flex-wrap items-center justify-between gap-1.5 rounded-xl bg-card/70 px-3 py-2"
                            >
                              <span>
                                {String(e["enquiry_code"])} · {String(e["product_name"])}
                              </span>
                              <span className="text-muted-foreground">
                                {formatDateIN(String(e["created_at"]))}
                              </span>
                            </div>
                          ))
                        )}
                      </div>
                    </AdminExpandable>
                  </div>

                  {canManage && (
                    <div className="border-t border-border pt-3">
                      <button
                        type="button"
                        onClick={async () => {
                          if (
                            !window.confirm(
                              "Archive this customer profile? Past orders and invoices will stay safe.",
                            )
                          ) {
                            return;
                          }
                          const res = await archiveAdminCustomerFn({ data: { id: selectedId } });
                          if (res.ok) {
                            setSelectedId(null);
                            setDetail(null);
                            void loadList();
                          }
                        }}
                        className={adminBtnDanger}
                      >
                        <Archive className="h-3.5 w-3.5" /> Archive Customer
                      </button>
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
