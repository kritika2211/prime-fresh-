import { useEffect, useState, type FormEvent } from "react";
import {
  CalendarPlus,
  CheckCircle2,
  Download,
  FileText,
  MessageSquarePlus,
  Phone,
  RefreshCw,
  Search,
  UserCheck,
  X,
} from "lucide-react";
import {
  addEnquiryNoteFn,
  confirmDirectWholesaleOrderFn,
  convertEnquiryToCustomerFn,
  fetchAdminEnquiries,
  fetchAdminEnquiryDetail,
  scheduleFollowUpFn,
  updateAdminEnquiryFn,
  updateFollowUpStatusFn,
} from "@backend/routes/admin.routes";
import {
  ENQUIRY_STATUSES,
  formatDateIN,
  formatINR,
  toCsv,
  type EnquiryStatus,
  type StaffPrincipal,
} from "@backend/models/types";
import { hasPermission } from "@backend/middlewares/rbac";
import {
  AdminAlert,
  AdminEmpty,
  AdminLoading,
  StatusBadge,
  adminBtnPrimary,
  adminBtnSecondary,
  adminInput,
  downloadCsvFile,
  formatStatusLabel,
} from "./admin-ui";

type EnquiriesPayload = Extract<
  Awaited<ReturnType<typeof fetchAdminEnquiries>>,
  { ok: true }
>["data"];
type EnquiryRow = EnquiriesPayload["rows"][number];
type EnquiryDetailData = Extract<
  Awaited<ReturnType<typeof fetchAdminEnquiryDetail>>,
  { ok: true }
>["data"];

export function EnquiriesModule({
  principal,
  initialEnquiryId,
  initialStatus,
  onStartQuotation,
}: {
  principal: StaffPrincipal;
  initialEnquiryId?: string | undefined;
  initialStatus?: string | undefined;
  onStartQuotation: (ctx: { customerId: string; enquiryId: string; productName: string; quantity: number; unit: string; packaging: string }) => void;
}) {
  const [data, setData] = useState<EnquiriesPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState(initialStatus || "All");
  const [assignedTo, setAssignedTo] = useState("All");
  const [sortBy, setSortBy] = useState<"newest" | "oldest" | "company" | "quantity">("newest");
  const [page, setPage] = useState(1);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<EnquiryDetailData | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);

  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ type: "success" | "error"; text: string } | null>(null);
  const [lostReasonDraft, setLostReasonDraft] = useState("");
  const [pendingLostStatus, setPendingLostStatus] = useState(false);
  const [directOrderOpen, setDirectOrderOpen] = useState(false);

  const canManage = hasPermission(principal.permissions, "enquiries.manage");
  const canAssign = hasPermission(principal.permissions, "enquiries.assign");
  const canConvert = hasPermission(principal.permissions, "customers.manage");
  const canQuote = hasPermission(principal.permissions, "quotations.manage");
  const canConfirmOrder = hasPermission(principal.permissions, "orders.manage");

  async function loadList() {
    setLoading(true);
    const res = await fetchAdminEnquiries({
      data: { search, status, assignedTo, sortBy, page, pageSize: 15 },
    });
    if (res.ok) setData(res.data);
    else setNotice({ type: "error", text: res.message });
    setLoading(false);
  }

  async function loadDetail(id: string) {
    setSelectedId(id);
    setDetailLoading(true);
    setPendingLostStatus(false);
    const res = await fetchAdminEnquiryDetail({ data: { id } });
    if (res.ok) {
      setDetail(res.data);
      setLostReasonDraft(String(res.data.enquiry["lost_reason"] ?? ""));
    } else {
      setNotice({ type: "error", text: res.message });
    }
    setDetailLoading(false);
  }

  useEffect(() => {
    void loadList();
  }, [status, assignedTo, sortBy, page]);

  useEffect(() => {
    if (initialStatus) {
      setStatus(initialStatus);
      setPage(1);
    }
  }, [initialStatus]);

  useEffect(() => {
    if (initialEnquiryId) {
      void loadDetail(initialEnquiryId);
    }
  }, [initialEnquiryId]);

  async function handleStatusChange(enquiryId: string, nextStatus: EnquiryStatus, reason?: string) {
    if (nextStatus === "Lost" && !reason?.trim()) {
      setPendingLostStatus(true);
      return;
    }
    setBusy(true);
    const res = await updateAdminEnquiryFn({
      data: { id: enquiryId, status: nextStatus, lostReason: nextStatus === "Lost" ? reason : "" },
    });
    setBusy(false);
    if (res.ok) {
      setPendingLostStatus(false);
      setNotice({ type: "success", text: `Enquiry status updated to ${nextStatus}.` });
      void loadList();
      if (selectedId === enquiryId) void loadDetail(enquiryId);
    } else {
      setNotice({ type: "error", text: res.message });
    }
  }

  async function handleAssign(enquiryId: string, staffId: string) {
    setBusy(true);
    const res = await updateAdminEnquiryFn({
      data: { id: enquiryId, assignedTo: staffId || null },
    });
    setBusy(false);
    if (res.ok) {
      setNotice({ type: "success", text: "Enquiry assignment saved." });
      void loadList();
      if (selectedId === enquiryId) void loadDetail(enquiryId);
    } else {
      setNotice({ type: "error", text: res.message });
    }
  }

  async function handleEditDetails(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!selectedId) return;
    const fd = new FormData(e.currentTarget);
    setBusy(true);
    const res = await updateAdminEnquiryFn({
      data: {
        id: selectedId,
        fullName: String(fd.get("fullName") ?? ""),
        companyName: String(fd.get("companyName") ?? ""),
        phone: String(fd.get("phone") ?? ""),
        email: String(fd.get("email") ?? ""),
        deliveryLocation: String(fd.get("deliveryLocation") ?? ""),
        packagingPreference: String(fd.get("packagingPreference") ?? ""),
        quantity: Number(fd.get("quantity")),
        requirements: String(fd.get("requirements") ?? ""),
      },
    });
    setBusy(false);
    if (res.ok) {
      setNotice({ type: "success", text: "Enquiry details updated." });
      void loadList();
      void loadDetail(selectedId);
    } else {
      setNotice({ type: "error", text: res.message });
    }
  }

  async function handleAddNote(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!selectedId) return;
    const form = e.currentTarget;
    const note = String(new FormData(form).get("note") ?? "").trim();
    if (!note) return;
    setBusy(true);
    const res = await addEnquiryNoteFn({ data: { enquiryId: selectedId, note } });
    setBusy(false);
    if (res.ok) {
      form.reset();
      setNotice({ type: "success", text: "Internal note added." });
      void loadDetail(selectedId);
      void loadList();
    } else {
      setNotice({ type: "error", text: res.message });
    }
  }

  async function handleScheduleFollowUp(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!selectedId) return;
    const form = e.currentTarget;
    const fd = new FormData(form);
    setBusy(true);
    const res = await scheduleFollowUpFn({
      data: {
        enquiryId: selectedId,
        scheduledAt: String(fd.get("scheduledAt") ?? ""),
        summary: String(fd.get("summary") ?? ""),
        assignedTo: String(fd.get("assignedTo") ?? "") || null,
      },
    });
    setBusy(false);
    if (res.ok) {
      form.reset();
      setNotice({ type: "success", text: "Follow-up scheduled." });
      void loadDetail(selectedId);
      void loadList();
    } else {
      setNotice({ type: "error", text: res.message });
    }
  }

  async function handleConvert(row: EnquiryRow, openQuoteAfter = false) {
    setBusy(true);
    const res = await convertEnquiryToCustomerFn({ data: { enquiryId: row.id } });
    setBusy(false);
    if (!res.ok) {
      setNotice({ type: "error", text: res.message });
      return;
    }
    setNotice({
      type: "success",
      text: res.data.alreadyLinked
        ? "Customer profile already linked."
        : "Enquiry converted into a customer profile.",
    });
    void loadList();
    if (selectedId === row.id) void loadDetail(row.id);
    if (openQuoteAfter) {
      onStartQuotation({
        customerId: res.data.customerId,
        enquiryId: row.id,
        productName: row.product_name,
        quantity: row.quantity,
        unit: row.unit,
        packaging: row.packaging_preference,
      });
    }
  }

  function exportCsv() {
    if (!data?.rows.length) return;
    const csv = toCsv(
      [
        "Enquiry ID",
        "Date",
        "Company",
        "Contact Name",
        "Email",
        "Phone",
        "GSTIN",
        "Buyer Category",
        "Product",
        "Quantity",
        "Unit",
        "Packaging",
        "Delivery Location",
        "Status",
        "Assigned To",
        "Lost Reason",
      ],
      data.rows.map((r) => [
        r.enquiry_code,
        r.created_at,
        r.company_name,
        r.full_name,
        r.email,
        r.phone,
        r.gstin,
        r.buyer_category,
        r.product_name,
        r.quantity,
        r.unit,
        r.packaging_preference,
        r.delivery_location,
        r.status,
        r.assigned_name ?? "Unassigned",
        r.lost_reason,
      ]),
    );
    downloadCsvFile(csv, `prime-fresh-enquiries-${new Date().toISOString().slice(0, 10)}.csv`);
  }

  const totalPages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;

  return (
    <div className="space-y-5">
      {notice && (
        <AdminAlert type={notice.type} message={notice.text} onDismiss={() => setNotice(null)} />
      )}

      {/* Simple Quick Filters + Search */}
      <div className="admin-card flex flex-col gap-3 rounded-xl p-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                ["All", "All Enquiries"],
                ["New", "Waiting for Reply"],
                ["Quotation Sent", "Quote Sent"],
                ["Won", "Converted"],
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => {
                  setStatus(val);
                  setPage(1);
                }}
                className={`rounded-lg px-2.5 py-1.5 text-xs font-medium transition cursor-pointer ${
                  status === val
                    ? "bg-primary/15 text-primary ring-1 ring-primary/30"
                    : "text-muted-foreground hover:bg-white/[0.05] hover:text-foreground"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-2">
            <button type="button" onClick={() => void loadList()} className={adminBtnSecondary}>
              <RefreshCw className="h-3.5 w-3.5" /> Refresh
            </button>
            <button type="button" onClick={exportCsv} className={adminBtnSecondary}>
              <Download className="h-3.5 w-3.5" /> Export Excel/CSV
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              setPage(1);
              void loadList();
            }}
            className="relative flex-1 min-w-[220px]"
          >
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search buyer name, phone, product, or city…"
              className={`${adminInput} pl-9`}
            />
          </form>

          <select
            aria-label="Filter by status"
            value={status}
            onChange={(e) => {
              setStatus(e.target.value);
              setPage(1);
            }}
            className={`${adminInput} w-auto`}
          >
            <option value="All">All Statuses</option>
            {ENQUIRY_STATUSES.map((st) => (
              <option key={st} value={st}>
                {formatStatusLabel(st)}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by staff"
            value={assignedTo}
            onChange={(e) => {
              setAssignedTo(e.target.value);
              setPage(1);
            }}
            className={`${adminInput} w-auto`}
          >
            <option value="All">All Staff</option>
            <option value="Unassigned">Unassigned</option>
            {data?.staffOptions.map((s) => (
              <option key={s.id} value={s.id}>
                {s.full_name}
              </option>
            ))}
          </select>

          <select
            aria-label="Sort enquiries"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
            className={`${adminInput} w-auto`}
          >
            <option value="newest">Newest First</option>
            <option value="oldest">Oldest First</option>
            <option value="company">Company A–Z</option>
            <option value="quantity">Highest Quantity</option>
          </select>
        </div>
      </div>

      {/* Main Split: Table + Detail Panel */}
      <div className={selectedId ? "grid gap-5 xl:grid-cols-[1.25fr_1fr]" : ""}>
        <div className="overflow-hidden rounded-xl border border-border bg-card shadow-sm">
          {loading ? (
            <AdminLoading label="Loading enquiries…" />
          ) : !data || data.rows.length === 0 ? (
            <AdminEmpty
              title="No matching enquiries"
              description="Bulk quote requests submitted on the public website will appear here automatically."
            />
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-border bg-secondary/40 text-xs uppercase tracking-wider text-muted-foreground">
                    <tr>
                      <th className="px-4 py-3">ID &amp; Date</th>
                      <th className="px-4 py-3">Company &amp; Contact</th>
                      <th className="px-4 py-3">Requirement</th>
                      <th className="px-4 py-3">Status &amp; Owner</th>
                      <th className="px-4 py-3 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {data.rows.map((row) => (
                      <tr
                        key={row.id}
                        className={`transition hover:bg-secondary/30 ${
                          selectedId === row.id ? "bg-accent/50" : ""
                        }`}
                      >
                        <td className="px-4 py-3.5 align-top whitespace-nowrap">
                          <div className="flex items-center gap-1.5">
                            <p className="font-mono text-xs font-semibold text-primary">
                              {row.enquiry_code}
                            </p>
                            {row.request_type === "direct_order" && (
                              <span className="rounded-full border border-amber-500/25 bg-amber-500/15 px-2 py-0.5 text-[10px] font-medium text-amber-300">
                                Direct Order
                              </span>
                            )}
                          </div>
                          <p className="mt-0.5 text-xs text-muted-foreground">
                            {formatDateIN(row.created_at)}
                          </p>
                        </td>
                        <td className="px-4 py-3.5 align-top">
                          <p className="font-semibold text-foreground">
                            {row.company_name || row.full_name}
                          </p>
                          <p className="text-xs text-muted-foreground">
                            {row.full_name} · {row.phone}
                          </p>
                          <p className="text-xs text-muted-foreground">{row.delivery_location}</p>
                        </td>
                        <td className="px-4 py-3.5 align-top">
                          <p className="font-medium text-foreground">{row.product_name}</p>
                          <p className="text-xs text-muted-foreground">
                            {row.quantity.toLocaleString("en-IN")} {row.unit}
                            {row.packaging_preference ? ` · ${row.packaging_preference}` : ""}
                          </p>
                        </td>
                        <td className="px-4 py-3.5 align-top space-y-1.5">
                          <StatusBadge status={row.status} />
                          <p className="text-xs text-muted-foreground">
                            {row.assigned_name ?? "Unassigned"}
                          </p>
                        </td>
                        <td className="px-4 py-3.5 align-top text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => void loadDetail(row.id)}
                            className={adminBtnSecondary}
                          >
                            Open
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Pagination */}
              <div className="flex items-center justify-between border-t border-border px-4 py-3 text-xs text-muted-foreground">
                <span>
                  Showing {data.rows.length} of {data.total} enquiries
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={page <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    className={adminBtnSecondary}
                  >
                    Previous
                  </button>
                  <span>
                    Page {page} / {totalPages}
                  </span>
                  <button
                    type="button"
                    disabled={page >= totalPages}
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                    className={adminBtnSecondary}
                  >
                    Next
                  </button>
                </div>
              </div>
            </>
          )}
        </div>

        {/* Detail Drawer / Panel */}
        {selectedId && (
          <div className="rounded-xl border border-border bg-card p-5 shadow-sm space-y-5">
            <div className="flex items-start justify-between gap-3 border-b border-border pb-4">
              <div>
                <p className="font-mono text-xs font-semibold text-primary">
                  {String(detail?.enquiry["enquiry_code"] ?? "")}
                </p>
                <h3 className="font-display text-2xl text-foreground">
                  {String(detail?.enquiry["company_name"] || detail?.enquiry["full_name"] || "Enquiry")}
                </h3>
              </div>
              <button
                type="button"
                aria-label="Close detail"
                onClick={() => {
                  setSelectedId(null);
                  setDetail(null);
                }}
                className="rounded-lg border border-border p-1.5 hover:bg-secondary"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {detailLoading || !detail ? (
              <AdminLoading label="Loading enquiry details…" />
            ) : (
              (() => {
                const enq = detail.enquiry as unknown as EnquiryRow;
                const cleanPhone = enq.phone.replace(/[^\d]/g, "");
                const waNumber = cleanPhone.length === 10 ? `91${cleanPhone}` : cleanPhone;

                return (
                  <div className="space-y-6">
                    {/* Clear Step-by-Step Guide & Quick Actions */}
                    <p className="rounded-lg border border-primary/20 bg-primary/[0.06] px-3 py-2 text-xs text-foreground/90">
                      <strong>Simple flow:</strong> 1. Call or WhatsApp the buyer → 2. Click{" "}
                      <strong>Send Price Offer</strong> to prepare their quote.
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <a
                        href={`tel:${enq.phone.replace(/[^+\d]/g, "")}`}
                        className={adminBtnSecondary}
                      >
                        <Phone className="h-3.5 w-3.5" /> Call Buyer
                      </a>
                      <a
                        href={`https://wa.me/${waNumber}?text=${encodeURIComponent(
                          `Hello ${enq.full_name}, regarding your enquiry ${enq.enquiry_code} for ${enq.product_name} with Prime Fresh Oil Mills.`,
                        )}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className={adminBtnSecondary}
                      >
                        WhatsApp
                      </a>
                      {canConvert && !enq.customer_id && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleConvert(enq, false)}
                          className={adminBtnSecondary}
                        >
                          <UserCheck className="h-3.5 w-3.5" /> Save as Buyer
                        </button>
                      )}
                      {canQuote && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleConvert(enq, true)}
                          className={adminBtnPrimary}
                        >
                          <FileText className="h-3.5 w-3.5" /> Send Price Offer
                        </button>
                      )}
                      {canConfirmOrder && enq.status !== "Won" && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => setDirectOrderOpen((v) => !v)}
                          className={adminBtnSecondary}
                        >
                          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-700" /> Confirm Direct Order
                        </button>
                      )}
                    </div>

                    {directOrderOpen && canConfirmOrder && (
                      <form
                        onSubmit={async (e) => {
                          e.preventDefault();
                          const fd = new FormData(e.currentTarget);
                          setBusy(true);
                          const res = await confirmDirectWholesaleOrderFn({
                            data: {
                              enquiryId: enq.id,
                              unitPricePaise: Math.round(Number(fd.get("unitPrice") ?? 0) * 100),
                              gstRateBps: Math.round(Number(fd.get("gstRate") ?? 5) * 100),
                              discountPaise: Math.round(Number(fd.get("discount") ?? 0) * 100),
                              freightPaise: Math.round(Number(fd.get("freight") ?? 0) * 100),
                              deliveryAddress: String(fd.get("deliveryAddress") ?? enq.delivery_location),
                              expectedDeliveryDate: String(fd.get("expectedDeliveryDate") ?? "") || undefined,
                              notes: String(fd.get("notes") ?? ""),
                            },
                          });
                          setBusy(false);
                          if (res.ok) {
                            setDirectOrderOpen(false);
                            setNotice({
                              type: "success",
                              text: `Direct wholesale order ${res.data.orderNumber} confirmed (${formatINR(res.data.totalPaise)}).`,
                            });
                            void loadList();
                            void loadDetail(enq.id);
                          } else {
                            setNotice({ type: "error", text: res.message });
                          }
                        }}
                        className="rounded-lg border border-primary/30 bg-primary/5 p-4 grid gap-3 sm:grid-cols-2 text-xs"
                      >
                        <p className="sm:col-span-2 font-semibold text-sm text-foreground">
                          Confirm Direct Wholesale Order ({enq.product_name} · {enq.quantity} {enq.unit})
                        </p>
                        <label>
                          Confirmed Unit Price (₹) *
                          <input name="unitPrice" type="number" step="0.01" min="0" required className={`${adminInput} mt-1`} />
                        </label>
                        <label>
                          GST Rate (%) *
                          <input name="gstRate" type="number" step="0.01" min="0" max="100" defaultValue="5" required className={`${adminInput} mt-1`} />
                        </label>
                        <label>
                          Discount (₹)
                          <input name="discount" type="number" step="0.01" min="0" defaultValue="0" className={`${adminInput} mt-1`} />
                        </label>
                        <label>
                          Freight (₹)
                          <input name="freight" type="number" step="0.01" min="0" defaultValue="0" className={`${adminInput} mt-1`} />
                        </label>
                        <label>
                          Expected Delivery Date
                          <input name="expectedDeliveryDate" type="date" className={`${adminInput} mt-1`} />
                        </label>
                        <label>
                          Delivery Address
                          <input name="deliveryAddress" defaultValue={enq.delivery_location} required className={`${adminInput} mt-1`} />
                        </label>
                        <label className="sm:col-span-2">
                          Order Notes
                          <input name="notes" placeholder="Confirmed availability & payment terms…" className={`${adminInput} mt-1`} />
                        </label>
                        <div className="sm:col-span-2 flex gap-2">
                          <button type="submit" disabled={busy} className={adminBtnPrimary}>
                            Confirm &amp; Create Order
                          </button>
                          <button type="button" onClick={() => setDirectOrderOpen(false)} className={adminBtnSecondary}>
                            Cancel
                          </button>
                        </div>
                      </form>
                    )}

                    {/* Status Pipeline & Assignment */}
                    <div className="grid gap-3 sm:grid-cols-2 rounded-lg bg-secondary/40 p-3.5">
                      <label className="text-xs font-semibold text-muted-foreground">
                        Pipeline Stage
                        <select
                          disabled={busy || !canManage}
                          value={enq.status}
                          onChange={(e) =>
                            void handleStatusChange(
                              enq.id,
                              e.target.value as EnquiryStatus,
                              lostReasonDraft,
                            )
                          }
                          className={`${adminInput} mt-1`}
                        >
                          {ENQUIRY_STATUSES.map((st) => (
                            <option key={st} value={st}>
                              {st}
                            </option>
                          ))}
                        </select>
                      </label>

                      <label className="text-xs font-semibold text-muted-foreground">
                        Assigned Staff
                        <select
                          disabled={busy || !canAssign}
                          value={enq.assigned_to ?? ""}
                          onChange={(e) => void handleAssign(enq.id, e.target.value)}
                          className={`${adminInput} mt-1`}
                        >
                          <option value="">Unassigned</option>
                          {data?.staffOptions.map((s) => (
                            <option key={s.id} value={s.id}>
                              {s.full_name}
                            </option>
                          ))}
                        </select>
                      </label>

                      {(pendingLostStatus || enq.status === "Lost") && (
                        <div className="sm:col-span-2 flex gap-2">
                          <input
                            value={lostReasonDraft}
                            onChange={(e) => setLostReasonDraft(e.target.value)}
                            placeholder="Reason enquiry was lost (required)…"
                            className={adminInput}
                          />
                          <button
                            type="button"
                            disabled={busy || !lostReasonDraft.trim()}
                            onClick={() => void handleStatusChange(enq.id, "Lost", lostReasonDraft)}
                            className={adminBtnPrimary}
                          >
                            Save Lost Reason
                          </button>
                        </div>
                      )}
                    </div>

                    {/* Editable Enquiry Fields */}
                    <details className="rounded-lg border border-border p-3.5">
                      <summary className="cursor-pointer text-sm font-semibold text-foreground">
                        View / Edit Complete Enquiry Fields
                      </summary>
                      <form onSubmit={handleEditDetails} className="mt-4 grid gap-3 sm:grid-cols-2 text-xs">
                        <label>
                          Contact Name
                          <input name="fullName" defaultValue={enq.full_name} className={`${adminInput} mt-1`} />
                        </label>
                        <label>
                          Company
                          <input name="companyName" defaultValue={enq.company_name} className={`${adminInput} mt-1`} />
                        </label>
                        <label>
                          Phone
                          <input name="phone" defaultValue={enq.phone} className={`${adminInput} mt-1`} />
                        </label>
                        <label>
                          Email
                          <input name="email" defaultValue={enq.email} className={`${adminInput} mt-1`} />
                        </label>
                        <label>
                          Quantity ({enq.unit})
                          <input name="quantity" type="number" step="any" defaultValue={enq.quantity} className={`${adminInput} mt-1`} />
                        </label>
                        <label>
                          Packaging Preference
                          <input name="packagingPreference" defaultValue={enq.packaging_preference} className={`${adminInput} mt-1`} />
                        </label>
                        <label className="sm:col-span-2">
                          Delivery Location
                          <input name="deliveryLocation" defaultValue={enq.delivery_location} className={`${adminInput} mt-1`} />
                        </label>
                        <label className="sm:col-span-2">
                          Requirements
                          <textarea name="requirements" rows={3} defaultValue={enq.requirements} className={`${adminInput} mt-1`} />
                        </label>
                        {canManage && (
                          <div className="sm:col-span-2">
                            <button type="submit" disabled={busy} className={adminBtnPrimary}>
                              Save Enquiry Changes
                            </button>
                          </div>
                        )}
                      </form>
                    </details>

                    {/* Linked Quotations */}
                    {detail.quotations.length > 0 && (
                      <div className="space-y-2">
                        <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                          Linked Quotations
                        </h4>
                        {detail.quotations.map((q) => (
                          <div
                            key={q.id}
                            className="flex items-center justify-between rounded-lg border border-border px-3 py-2 text-xs"
                          >
                            <span className="font-mono font-semibold">{q.quotation_number}</span>
                            <span>{formatINR(q.total_paise)}</span>
                            <StatusBadge status={q.status} />
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Follow-Ups */}
                    <div className="space-y-3 border-t border-border pt-4">
                      <h4 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                        <CalendarPlus className="h-3.5 w-3.5" /> Follow-Ups
                      </h4>
                      {canManage && (
                        <form onSubmit={handleScheduleFollowUp} className="grid gap-2 sm:grid-cols-2">
                          <input
                            type="datetime-local"
                            name="scheduledAt"
                            required
                            className={adminInput}
                          />
                          <select name="assignedTo" defaultValue={enq.assigned_to ?? ""} className={adminInput}>
                            <option value="">Assign to myself</option>
                            {data?.staffOptions.map((s) => (
                              <option key={s.id} value={s.id}>
                                {s.full_name}
                              </option>
                            ))}
                          </select>
                          <input
                            name="summary"
                            required
                            placeholder="Follow-up action (e.g. Confirm tin packaging rate)…"
                            className={`${adminInput} sm:col-span-2`}
                          />
                          <button type="submit" disabled={busy} className={`${adminBtnSecondary} sm:col-span-2`}>
                            Schedule Follow-Up
                          </button>
                        </form>
                      )}
                      <div className="space-y-2">
                        {detail.followUps.map((f) => (
                          <div
                            key={f.id}
                            className="flex items-center justify-between gap-2 rounded-lg border border-border p-2.5 text-xs"
                          >
                            <div>
                              <p className="font-medium text-foreground">{f.summary}</p>
                              <p className="text-muted-foreground">
                                {formatDateIN(f.scheduled_at)} {f.assigned_name ? `· ${f.assigned_name}` : ""}
                              </p>
                            </div>
                            <div className="flex items-center gap-2">
                              <StatusBadge status={f.status} />
                              {canManage && f.status === "Pending" && (
                                <button
                                  type="button"
                                  onClick={async () => {
                                    await updateFollowUpStatusFn({ data: { id: f.id, status: "Completed" } });
                                    void loadDetail(enq.id);
                                  }}
                                  className="text-emerald-700 hover:underline"
                                  title="Mark completed"
                                >
                                  <CheckCircle2 className="h-4 w-4" />
                                </button>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* Internal Notes */}
                    <div className="space-y-3 border-t border-border pt-4">
                      <h4 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                        <MessageSquarePlus className="h-3.5 w-3.5" /> Internal Notes
                      </h4>
                      {canManage && (
                        <form onSubmit={handleAddNote} className="flex gap-2">
                          <input
                            name="note"
                            required
                            placeholder="Add internal sales note…"
                            className={adminInput}
                          />
                          <button type="submit" disabled={busy} className={adminBtnPrimary}>
                            Add
                          </button>
                        </form>
                      )}
                      <div className="space-y-2 max-h-48 overflow-y-auto">
                        {detail.notes.length === 0 ? (
                          <p className="text-xs text-muted-foreground">No internal notes yet.</p>
                        ) : (
                          detail.notes.map((n) => (
                            <div key={n.id} className="rounded-lg bg-secondary/40 p-2.5 text-xs">
                              <p className="text-foreground whitespace-pre-wrap">{n.note}</p>
                              <p className="mt-1 text-[11px] text-muted-foreground">
                                {n.author_name} · {formatDateIN(n.created_at)}
                              </p>
                            </div>
                          ))
                        )}
                      </div>
                    </div>
                  </div>
                );
              })()
            )}
          </div>
        )}
      </div>
    </div>
  );
}
