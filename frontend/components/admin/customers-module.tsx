import { useEffect, useState, type FormEvent } from "react";
import { Archive, Building2, FileText, Plus, Search, X } from "lucide-react";
import {
  archiveAdminCustomerFn,
  fetchAdminCustomerDetail,
  fetchAdminCustomers,
  saveAdminCustomerFn,
} from "@backend/routes/admin.routes";
import { hasPermission } from "@backend/middlewares/rbac";
import { BUYER_CATEGORIES, formatDateIN, formatINR, type StaffPrincipal } from "@backend/models/types";
import {
  AdminAlert,
  AdminEmpty,
  AdminLoading,
  StatusBadge,
  adminBtnDanger,
  adminBtnPrimary,
  adminBtnSecondary,
  adminInput,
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
  onStartQuotation,
}: {
  principal: StaffPrincipal;
  onStartQuotation: (customerId: string) => void;
}) {
  const [rows, setRows] = useState<CustomerSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [creating, setCreating] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<CustomerDetail | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ type: "success" | "error"; text: string } | null>(null);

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
    const res = await fetchAdminCustomerDetail({ data: { id } });
    if (res.ok) setDetail(res.data);
    else setNotice({ type: "error", text: res.message });
  }

  useEffect(() => {
    void loadList();
  }, []);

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
      setNotice({ type: "success", text: editId ? "Customer profile updated." : "Customer profile created." });
      void loadList();
      if (editId) void loadDetail(editId);
    } else {
      setNotice({ type: "error", text: res.message });
    }
  }

  return (
    <div className="space-y-5">
      {notice && <AdminAlert type={notice.type} message={notice.text} onDismiss={() => setNotice(null)} />}

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card p-4">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void loadList();
          }}
          className="relative flex-1 min-w-[220px]"
        >
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search business name, contact, GSTIN, phone…"
            className={`${adminInput} pl-9`}
          />
        </form>
        {canManage && (
          <button type="button" onClick={() => setCreating((v) => !v)} className={adminBtnPrimary}>
            <Plus className="h-4 w-4" /> {creating ? "Close Form" : "New Customer"}
          </button>
        )}
      </div>

      {creating && canManage && (
        <form
          onSubmit={(e) => void handleSave(e)}
          className="rounded-xl border border-border bg-card p-6 grid gap-4 sm:grid-cols-2"
        >
          <h3 className="sm:col-span-2 font-display text-2xl">Create Customer Profile</h3>
          <label className="text-xs font-medium">
            Business Name *
            <input name="businessName" required className={`${adminInput} mt-1`} />
          </label>
          <label className="text-xs font-medium">
            Contact Person *
            <input name="contactPerson" required className={`${adminInput} mt-1`} />
          </label>
          <label className="text-xs font-medium">
            Email
            <input name="email" type="email" className={`${adminInput} mt-1`} />
          </label>
          <label className="text-xs font-medium">
            Phone *
            <input name="phone" required className={`${adminInput} mt-1`} />
          </label>
          <label className="text-xs font-medium">
            GSTIN (optional)
            <input name="gstin" maxLength={15} className={`${adminInput} mt-1 uppercase`} />
          </label>
          <label className="text-xs font-medium">
            Customer Category
            <select name="category" className={`${adminInput} mt-1`}>
              {BUYER_CATEGORIES.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </label>
          <label className="text-xs font-medium">
            Billing Address
            <textarea name="billingAddress" rows={2} className={`${adminInput} mt-1`} />
          </label>
          <label className="text-xs font-medium">
            Shipping Address
            <textarea name="shippingAddress" rows={2} className={`${adminInput} mt-1`} />
          </label>
          <label className="text-xs font-medium sm:col-span-2">
            Internal Notes
            <textarea name="notes" rows={2} className={`${adminInput} mt-1`} />
          </label>
          <div className="sm:col-span-2 flex gap-2">
            <button type="submit" disabled={busy} className={adminBtnPrimary}>
              {busy ? "Creating…" : "Save Customer"}
            </button>
            <button type="button" onClick={() => setCreating(false)} className={adminBtnSecondary}>
              Cancel
            </button>
          </div>
        </form>
      )}

      <div className={selectedId ? "grid gap-5 xl:grid-cols-[1.2fr_1fr]" : ""}>
        {loading ? (
          <AdminLoading label="Loading customers…" />
        ) : rows.length === 0 ? (
          <AdminEmpty
            title="No customer profiles yet"
            description="Create a B2B customer profile manually or convert an incoming enquiry from the Enquiries module."
          />
        ) : (
          <div className="grid gap-4 sm:grid-cols-2">
            {rows.map((c) => (
              <div
                key={c.id}
                className={`rounded-xl border bg-card p-5 shadow-sm transition ${
                  selectedId === c.id ? "border-primary" : "border-border"
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="font-mono text-xs text-primary font-semibold">{c.customer_code}</p>
                    <h3 className="mt-0.5 font-display text-2xl">{c.business_name}</h3>
                    <p className="text-xs text-muted-foreground">
                      {c.contact_person} · {c.phone}
                    </p>
                  </div>
                  <Building2 className="h-5 w-5 text-muted-foreground" />
                </div>
                {c.gstin && (
                  <p className="mt-2 font-mono text-xs text-muted-foreground">GSTIN: {c.gstin}</p>
                )}
                <div className="mt-4 grid grid-cols-3 gap-2 rounded-lg bg-secondary/40 p-2.5 text-center text-xs">
                  <div>
                    <span className="block font-semibold">{c.enquiries_count}</span>
                    <span className="text-muted-foreground">Enquiries</span>
                  </div>
                  <div>
                    <span className="block font-semibold">{c.quotations_count}</span>
                    <span className="text-muted-foreground">Quotes</span>
                  </div>
                  <div>
                    <span className="block font-semibold">{c.orders_count}</span>
                    <span className="text-muted-foreground">Orders</span>
                  </div>
                </div>
                <div className="mt-4 flex flex-wrap gap-2">
                  <button type="button" onClick={() => void loadDetail(c.id)} className={adminBtnSecondary}>
                    View Profile
                  </button>
                  {canQuote && (
                    <button
                      type="button"
                      onClick={() => onStartQuotation(c.id)}
                      className={adminBtnPrimary}
                    >
                      <FileText className="h-3.5 w-3.5" /> Quote
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}

        {selectedId && detail && (
          <div className="rounded-xl border border-border bg-card p-5 shadow-sm space-y-5">
            <div className="flex items-start justify-between border-b border-border pb-3">
              <div>
                <p className="font-mono text-xs font-semibold text-primary">
                  {String(detail.customer["customer_code"])}
                </p>
                <h3 className="font-display text-2xl">{String(detail.customer["business_name"])}</h3>
              </div>
              <button
                type="button"
                onClick={() => {
                  setSelectedId(null);
                  setDetail(null);
                }}
                className="rounded-lg border border-border p-1.5"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs">
              <div>
                <p className="text-muted-foreground">Contact</p>
                <p className="font-medium">{String(detail.customer["contact_person"])}</p>
              </div>
              <div>
                <p className="text-muted-foreground">Phone</p>
                <p className="font-medium">{String(detail.customer["phone"])}</p>
              </div>
              <div>
                <p className="text-muted-foreground">Email</p>
                <p className="font-medium break-all">{String(detail.customer["email"] || "—")}</p>
              </div>
              <div>
                <p className="text-muted-foreground">GSTIN</p>
                <p className="font-mono font-medium">{String(detail.customer["gstin"] || "—")}</p>
              </div>
            </div>

            {detail.addresses.length > 0 && (
              <div className="space-y-1.5 border-t border-border pt-3 text-xs">
                <p className="font-semibold uppercase tracking-wider text-muted-foreground">
                  Saved Addresses
                </p>
                {detail.addresses.map((a) => (
                  <p key={String(a["id"])}>
                    <strong className="uppercase">{String(a["address_type"])}:</strong>{" "}
                    {String(a["line1"])}
                  </p>
                ))}
              </div>
            )}

            {/* Histories */}
            <div className="space-y-3 border-t border-border pt-3 text-xs">
              <p className="font-semibold uppercase tracking-wider text-muted-foreground">
                Quotations ({detail.quotations.length})
              </p>
              {detail.quotations.map((q) => (
                <div key={String(q["id"])} className="flex items-center justify-between rounded-lg bg-secondary/40 px-3 py-2">
                  <span className="font-mono font-semibold">{String(q["quotation_number"])}</span>
                  <span>{formatINR(Number(q["total_paise"]))}</span>
                  <StatusBadge status={String(q["status"])} />
                </div>
              ))}
              <p className="font-semibold uppercase tracking-wider text-muted-foreground pt-2">
                Orders ({detail.orders.length})
              </p>
              {detail.orders.map((o) => (
                <div key={String(o["id"])} className="flex items-center justify-between rounded-lg bg-secondary/40 px-3 py-2">
                  <span className="font-mono font-semibold">{String(o["order_number"])}</span>
                  <span>{formatINR(Number(o["total_paise"]))}</span>
                  <StatusBadge status={String(o["status"])} />
                </div>
              ))}
              <p className="font-semibold uppercase tracking-wider text-muted-foreground pt-2">
                Enquiries ({detail.enquiries.length})
              </p>
              {detail.enquiries.map((e) => (
                <div key={String(e["id"])} className="flex items-center justify-between rounded-lg bg-secondary/40 px-3 py-2">
                  <span>
                    {String(e["enquiry_code"])} · {String(e["product_name"])}
                  </span>
                  <span className="text-muted-foreground">{formatDateIN(String(e["created_at"]))}</span>
                </div>
              ))}
            </div>

            {canManage && (
              <div className="border-t border-border pt-3">
                <button
                  type="button"
                  onClick={async () => {
                    if (!window.confirm("Archive this customer profile?")) return;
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
          </div>
        )}
      </div>
    </div>
  );
}
