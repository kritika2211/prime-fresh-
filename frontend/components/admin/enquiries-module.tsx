import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  ArrowLeft,
  CalendarPlus,
  CheckCircle2,
  ChevronRight,
  Download,
  FileText,
  MessageSquarePlus,
  Phone,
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
  AdminExpandable,
  AdminLoading,
  AdminSegmentedTabs,
  StatusBadge,
  adminBtnCompact,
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
  onStartQuotation: (ctx: {
    customerId: string;
    enquiryId: string;
    productName: string;
    quantity: number;
    unit: string;
    packaging: string;
  }) => void;
}) {
  const [data, setData] = useState<EnquiriesPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState(initialStatus || "All");
  const [page, setPage] = useState(1);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<EnquiryDetailData | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);

  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ type: "success" | "error"; text: string } | null>(null);
  const [lostReasonDraft, setLostReasonDraft] = useState("");
  const [pendingLostStatus, setPendingLostStatus] = useState(false);
  const [directOrderOpen, setDirectOrderOpen] = useState(false);

  const detailRef = useRef<HTMLDivElement | null>(null);
  const canManage = hasPermission(principal.permissions, "enquiries.manage");
  const canAssign = hasPermission(principal.permissions, "enquiries.assign");
  const canConvert = hasPermission(principal.permissions, "customers.manage");
  const canQuote = hasPermission(principal.permissions, "quotations.manage");
  const canConfirmOrder = hasPermission(principal.permissions, "orders.manage");

  async function loadList() {
    setLoading(true);
    const res = await fetchAdminEnquiries({
      data: { search, status, assignedTo: "All", sortBy: "newest", page, pageSize: 15 },
    });
    if (res.ok) setData(res.data);
    else setNotice({ type: "error", text: res.message });
    setLoading(false);
  }

  async function loadDetail(id: string) {
    setSelectedId(id);
    setDetailLoading(true);
    setPendingLostStatus(false);
    setDirectOrderOpen(false);
    const res = await fetchAdminEnquiryDetail({ data: { id } });
    if (res.ok) {
      setDetail(res.data);
      setLostReasonDraft(String(res.data.enquiry["lost_reason"] ?? ""));
    } else {
      setNotice({ type: "error", text: res.message });
    }
    setDetailLoading(false);
    if (typeof window !== "undefined") {
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  }

  useEffect(() => {
    void loadList();
  }, [status, page]);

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
      setNotice({ type: "success", text: `Updated status to ${formatStatusLabel(nextStatus)}.` });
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
      setNotice({ type: "success", text: "Staff assignment updated." });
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
      setNotice({ type: "success", text: "Enquiry details saved." });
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
      setNotice({ type: "success", text: "Note added." });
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
      text: res.data.alreadyLinked ? "Buyer profile linked." : "Saved as customer.",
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
    <div className="space-y-3">
      {notice && (
        <AdminAlert type={notice.type} message={notice.text} onDismiss={() => setNotice(null)} />
      )}

      {/* Compact Filter & Search Bar (hidden on mobile while focused detail is open) */}
      <div className={`${selectedId ? "hidden xl:block" : "block"} space-y-2`}>
        <AdminSegmentedTabs
          ariaLabel="Enquiry status filter"
          variant="chips"
          active={status}
          onChange={(val) => {
            setStatus(val);
            setPage(1);
          }}
          tabs={[
            { key: "All", label: "All" },
            { key: "New", label: "New" },
            { key: "Contacted", label: "In Progress" },
            { key: "Quotation Sent", label: "Quoted" },
            { key: "Won", label: "Won" },
            { key: "Lost", label: "Lost" },
          ]}
        />

        <div className="flex items-center gap-1.5">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              setPage(1);
              void loadList();
            }}
            className="relative min-w-0 flex-1"
          >
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search enquiries…"
              className="w-full min-w-0 h-9 rounded-lg border border-input bg-[#0D0C0A] pl-8 pr-3 text-xs sm:text-sm text-foreground placeholder:text-muted-foreground/55 outline-none transition focus:border-primary/70 focus:ring-2 focus:ring-primary/20"
            />
          </form>
          <button
            type="button"
            onClick={exportCsv}
            aria-label="Export enquiries CSV"
            className="inline-flex h-9 shrink-0 items-center justify-center gap-1 rounded-lg border border-white/[0.1] bg-white/[0.045] px-2.5 text-xs font-medium text-foreground transition hover:bg-white/[0.08] cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" />{" "}
            <span className="hidden min-[360px]:inline">CSV</span>
          </button>
        </div>
      </div>

      {/* Main Split: List + Focused Detail */}
      <div className={selectedId ? "grid gap-4 xl:grid-cols-[1.2fr_1fr]" : ""}>
        <div className={selectedId ? "hidden xl:block" : ""}>
          {loading ? (
            <AdminLoading label="Loading enquiries…" />
          ) : !data || data.rows.length === 0 ? (
            <AdminEmpty
              title="No matching enquiries"
              description="Bulk quote enquiries from your website appear here automatically."
            />
          ) : (
            <div className="space-y-2 lg:space-y-0 lg:overflow-hidden lg:rounded-xl lg:border lg:border-border/80 lg:bg-card">
              {/* Mobile Enquiry Cards */}
              <div className="space-y-2 lg:hidden">
                {data.rows.map((row) => {
                  const cleanPhone = row.phone.replace(/[^\d]/g, "");
                  const waNum = cleanPhone.length === 10 ? `91${cleanPhone}` : cleanPhone;
                  return (
                    <div
                      key={row.id}
                      role="button"
                      tabIndex={0}
                      onClick={() => void loadDetail(row.id)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          void loadDetail(row.id);
                        }
                      }}
                      className={`admin-card-interactive rounded-xl p-3 space-y-1.5 cursor-pointer ${
                        selectedId === row.id ? "!border-primary" : ""
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-xs font-semibold text-primary truncate">
                          {row.enquiry_code}
                        </span>
                        <div className="flex shrink-0 items-center gap-1">
                          <StatusBadge status={row.status} />
                          <ChevronRight className="h-3.5 w-3.5 text-muted-foreground" />
                        </div>
                      </div>

                      <p className="text-sm font-semibold text-foreground truncate">
                        {row.company_name || row.full_name}
                      </p>
                      <p className="text-xs text-muted-foreground truncate">
                        {row.product_name} · {row.quantity.toLocaleString("en-IN")} {row.unit}
                      </p>

                      <div
                        onClick={(e) => e.stopPropagation()}
                        onKeyDown={(e) => e.stopPropagation()}
                        className="flex flex-wrap items-center gap-1.5 border-t border-border/60 pt-2"
                      >
                        <a
                          href={`tel:${row.phone.replace(/[^+\d]/g, "")}`}
                          className="inline-flex h-8 items-center gap-1 rounded-lg border border-white/[0.1] bg-white/[0.04] px-2.5 text-xs font-medium text-foreground hover:bg-white/[0.08]"
                        >
                          <Phone className="h-3 w-3" /> Call
                        </a>
                        <a
                          href={`https://wa.me/${waNum}?text=${encodeURIComponent(
                            `Hello ${row.full_name}, regarding your enquiry ${row.enquiry_code} for ${row.product_name} with Prime Fresh Oil Mills.`,
                          )}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex h-8 items-center gap-1 rounded-lg border border-white/[0.1] bg-white/[0.04] px-2.5 text-xs font-medium text-foreground hover:bg-white/[0.08]"
                        >
                          WhatsApp
                        </a>
                        {canQuote && row.status !== "Won" && row.status !== "Lost" && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleConvert(row, true)}
                            className="ml-auto inline-flex h-8 items-center justify-center rounded-lg bg-primary px-3 text-xs font-semibold text-primary-foreground transition hover:brightness-105 disabled:opacity-50 cursor-pointer"
                          >
                            Quote
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Desktop Table */}
              <div className="hidden lg:block overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-border/80 bg-secondary/35 text-[11px] uppercase tracking-wider text-muted-foreground">
                    <tr>
                      <th className="px-3 py-2.5">Enquiry ID</th>
                      <th className="px-3 py-2.5">Customer</th>
                      <th className="px-3 py-2.5">Product &amp; Qty</th>
                      <th className="px-3 py-2.5">Status</th>
                      <th className="px-3 py-2.5 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/70">
                    {data.rows.map((row) => (
                      <tr
                        key={row.id}
                        className={`transition hover:bg-secondary/30 ${
                          selectedId === row.id ? "bg-accent/40" : ""
                        }`}
                      >
                        <td className="px-3 py-2.5 align-middle whitespace-nowrap font-mono font-semibold text-primary">
                          {row.enquiry_code}
                        </td>
                        <td className="px-3 py-2.5 align-middle font-medium text-foreground">
                          {row.company_name || row.full_name}
                        </td>
                        <td className="px-3 py-2.5 align-middle text-muted-foreground">
                          <span className="text-foreground">{row.product_name}</span> ·{" "}
                          {row.quantity.toLocaleString("en-IN")} {row.unit}
                        </td>
                        <td className="px-3 py-2.5 align-middle">
                          <StatusBadge status={row.status} />
                        </td>
                        <td className="px-3 py-2.5 align-middle text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => void loadDetail(row.id)}
                            className="inline-flex h-7 items-center rounded-lg border border-white/[0.1] bg-white/[0.04] px-2.5 text-xs font-medium text-foreground hover:border-primary/40 hover:text-primary cursor-pointer"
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
              {totalPages > 1 && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-border bg-card px-3.5 py-2.5 lg:rounded-none lg:border-x-0 lg:border-b-0 text-xs text-muted-foreground">
                  <span>
                    Page {page} of {totalPages} ({data.total} total)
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
              )}
            </div>
          )}
        </div>

        {/* Focused Enquiry Detail */}
        {selectedId && (
          <div ref={detailRef} className="space-y-3.5">
            <div className="flex items-center justify-between gap-2 xl:hidden">
              <button
                type="button"
                onClick={() => {
                  setSelectedId(null);
                  setDetail(null);
                }}
                className={adminBtnSecondary}
              >
                <ArrowLeft className="h-4 w-4" /> All Enquiries
              </button>
              <span className="font-mono text-xs font-semibold text-primary">
                {String(detail?.enquiry["enquiry_code"] ?? "")}
              </span>
            </div>

            <div className="admin-card rounded-2xl p-4 sm:p-5 space-y-4">
              <div className="flex items-start justify-between gap-3 border-b border-border pb-3">
                <div className="min-w-0">
                  <p className="hidden xl:block font-mono text-xs font-semibold text-primary">
                    {String(detail?.enquiry["enquiry_code"] ?? "")}
                  </p>
                  <h3 className="text-lg sm:text-xl font-semibold text-foreground">
                    {String(
                      detail?.enquiry["company_name"] || detail?.enquiry["full_name"] || "Enquiry",
                    )}
                  </h3>
                  {detail && (
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {String(detail.enquiry["full_name"])} ·{" "}
                      {String(detail.enquiry["delivery_location"])}
                    </p>
                  )}
                </div>
                {detail && (
                  <button
                    type="button"
                    onClick={() => {
                      const link = `${window.location.origin}/quote/${String(detail.enquiry["id"])}`;
                      navigator.clipboard.writeText(link).then(
                        () => setNotice({ type: "success", text: "Quote link copied." }),
                        () => setNotice({ type: "error", text: `Copy this quote link: ${link}` }),
                      );
                    }}
                    className="ml-auto shrink-0 rounded-xl border border-border px-2.5 py-1.5 text-xs font-medium hover:bg-secondary cursor-pointer"
                  >
                    Copy quote link
                  </button>
                )}
                <button
                  type="button"
                  aria-label="Close detail"
                  onClick={() => {
                    setSelectedId(null);
                    setDetail(null);
                  }}
                  className="hidden xl:inline-flex rounded-xl border border-border p-1.5 hover:bg-secondary cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {detailLoading || !detail ? (
                <AdminLoading label="Loading enquiry…" />
              ) : (
                (() => {
                  const enq = detail.enquiry as unknown as EnquiryRow;
                  const cleanPhone = enq.phone.replace(/[^\d]/g, "");
                  const waNumber = cleanPhone.length === 10 ? `91${cleanPhone}` : cleanPhone;

                  return (
                    <div className="space-y-4">
                      {/* Requirement Highlight */}
                      <div className="rounded-xl border border-border bg-background/50 p-3 text-xs space-y-1">
                        <p className="text-sm font-semibold text-foreground">
                          {enq.product_name} · {enq.quantity.toLocaleString("en-IN")} {enq.unit}
                        </p>
                        {enq.packaging_preference && (
                          <p className="text-muted-foreground">
                            Packaging: {enq.packaging_preference}
                          </p>
                        )}
                        {enq.requirements && (
                          <p className="text-foreground/85 pt-1">{enq.requirements}</p>
                        )}
                      </div>

                      {/* Primary Action + Contact */}
                      <div className="grid grid-cols-2 gap-2">
                        {canQuote && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleConvert(enq, true)}
                            className={`${adminBtnPrimary} col-span-2`}
                          >
                            <FileText className="h-4 w-4" /> Send Price Quote
                          </button>
                        )}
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
                      </div>

                      {/* Pipeline Status & Staff */}
                      <div
                        className={`grid gap-2.5 rounded-xl bg-secondary/40 p-3 ${
                          canAssign && ((data?.staffOptions.length ?? 0) > 1 || enq.assigned_to)
                            ? "grid-cols-1 min-[360px]:grid-cols-2"
                            : "grid-cols-1"
                        }`}
                      >
                        <label className="text-xs font-medium text-muted-foreground">
                          Stage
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
                                {formatStatusLabel(st)}
                              </option>
                            ))}
                          </select>
                        </label>

                        {canAssign && ((data?.staffOptions.length ?? 0) > 1 || enq.assigned_to) && (
                          <label className="text-xs font-medium text-muted-foreground">
                            Assigned To
                            <select
                              disabled={busy}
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
                        )}

                        {(pendingLostStatus || enq.status === "Lost") && (
                          <div className="col-span-full flex flex-col sm:flex-row gap-2">
                            <input
                              value={lostReasonDraft}
                              onChange={(e) => setLostReasonDraft(e.target.value)}
                              placeholder="Reason enquiry closed (required)…"
                              className={adminInput}
                            />
                            <button
                              type="button"
                              disabled={busy || !lostReasonDraft.trim()}
                              onClick={() =>
                                void handleStatusChange(enq.id, "Lost", lostReasonDraft)
                              }
                              className={adminBtnPrimary}
                            >
                              Save Reason
                            </button>
                          </div>
                        )}
                      </div>

                      {/* Linked Quotations */}
                      {detail.quotations.length > 0 && (
                        <div className="space-y-2">
                          <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                            Quotes Sent
                          </h4>
                          {detail.quotations.map((q) => (
                            <div
                              key={q.id}
                              className="flex flex-wrap items-center justify-between gap-1.5 rounded-xl border border-border px-3 py-2 text-xs"
                            >
                              <span className="font-mono font-semibold text-primary">
                                {q.quotation_number}
                              </span>
                              <span className="font-semibold tabular-nums">
                                {formatINR(q.total_paise)}
                              </span>
                              <StatusBadge status={q.status} />
                            </div>
                          ))}
                        </div>
                      )}

                      {/* Direct Order / Convert to Buyer */}
                      {(canConfirmOrder || (canConvert && !enq.customer_id)) && (
                        <div className="flex flex-wrap gap-2 border-t border-border pt-3">
                          {canConvert && !enq.customer_id && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleConvert(enq, false)}
                              className={adminBtnSecondary}
                            >
                              <UserCheck className="h-3.5 w-3.5" /> Save as Customer
                            </button>
                          )}
                          {canConfirmOrder && enq.status !== "Won" && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => setDirectOrderOpen((v) => !v)}
                              className={adminBtnSecondary}
                            >
                              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" /> Direct Order
                            </button>
                          )}
                        </div>
                      )}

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
                                deliveryAddress: String(
                                  fd.get("deliveryAddress") ?? enq.delivery_location,
                                ),
                                expectedDeliveryDate:
                                  String(fd.get("expectedDeliveryDate") ?? "") || undefined,
                                notes: String(fd.get("notes") ?? ""),
                              },
                            });
                            setBusy(false);
                            if (res.ok) {
                              setDirectOrderOpen(false);
                              setNotice({
                                type: "success",
                                text: `Order ${res.data.orderNumber} confirmed (${formatINR(res.data.totalPaise)}).`,
                              });
                              void loadList();
                              void loadDetail(enq.id);
                            } else {
                              setNotice({ type: "error", text: res.message });
                            }
                          }}
                          className="rounded-xl border border-primary/30 bg-primary/5 p-3.5 grid gap-2.5 sm:grid-cols-2 text-xs"
                        >
                          <p className="sm:col-span-2 font-semibold text-sm text-foreground">
                            Confirm Direct Order ({enq.product_name})
                          </p>
                          <label>
                            Rate / {enq.unit} (₹) *
                            <input
                              name="unitPrice"
                              type="number"
                              step="0.01"
                              min="0"
                              required
                              className={`${adminInput} mt-1`}
                            />
                          </label>
                          <label>
                            GST % *
                            <input
                              name="gstRate"
                              type="number"
                              step="0.01"
                              min="0"
                              max="100"
                              defaultValue="5"
                              required
                              className={`${adminInput} mt-1`}
                            />
                          </label>
                          <label>
                            Discount (₹)
                            <input
                              name="discount"
                              type="number"
                              step="0.01"
                              min="0"
                              defaultValue="0"
                              className={`${adminInput} mt-1`}
                            />
                          </label>
                          <label>
                            Transport (₹)
                            <input
                              name="freight"
                              type="number"
                              step="0.01"
                              min="0"
                              defaultValue="0"
                              className={`${adminInput} mt-1`}
                            />
                          </label>
                          <label>
                            Delivery Date
                            <input
                              name="expectedDeliveryDate"
                              type="date"
                              className={`${adminInput} mt-1`}
                            />
                          </label>
                          <label>
                            Delivery Address
                            <input
                              name="deliveryAddress"
                              defaultValue={enq.delivery_location}
                              required
                              className={`${adminInput} mt-1`}
                            />
                          </label>
                          <label className="sm:col-span-2">
                            Notes
                            <input
                              name="notes"
                              placeholder="Payment & loading terms…"
                              className={`${adminInput} mt-1`}
                            />
                          </label>
                          <div className="sm:col-span-2 flex gap-2">
                            <button type="submit" disabled={busy} className={adminBtnPrimary}>
                              Create Order
                            </button>
                            <button
                              type="button"
                              onClick={() => setDirectOrderOpen(false)}
                              className={adminBtnSecondary}
                            >
                              Cancel
                            </button>
                          </div>
                        </form>
                      )}

                      {/* Follow-Ups & Notes Accordion */}
                      <AdminExpandable
                        title="Follow-Ups & Notes"
                        badge={detail.followUps.length + detail.notes.length}
                      >
                        <div className="space-y-4 text-xs">
                          <div className="space-y-2.5">
                            <h4 className="flex items-center gap-1.5 font-semibold text-muted-foreground">
                              <CalendarPlus className="h-3.5 w-3.5" /> Follow-Ups
                            </h4>
                            {canManage && (
                              <form
                                onSubmit={handleScheduleFollowUp}
                                className="grid gap-2 sm:grid-cols-2"
                              >
                                <input
                                  type="datetime-local"
                                  name="scheduledAt"
                                  required
                                  className={adminInput}
                                />
                                <select
                                  name="assignedTo"
                                  defaultValue={enq.assigned_to ?? ""}
                                  className={adminInput}
                                >
                                  <option value="">Assign to me</option>
                                  {data?.staffOptions.map((s) => (
                                    <option key={s.id} value={s.id}>
                                      {s.full_name}
                                    </option>
                                  ))}
                                </select>
                                <input
                                  name="summary"
                                  required
                                  placeholder="Reminder note…"
                                  className={`${adminInput} sm:col-span-2`}
                                />
                                <button
                                  type="submit"
                                  disabled={busy}
                                  className={`${adminBtnSecondary} sm:col-span-2`}
                                >
                                  Schedule Follow-Up
                                </button>
                              </form>
                            )}
                            {detail.followUps.map((f) => (
                              <div
                                key={f.id}
                                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border p-2.5"
                              >
                                <div className="min-w-0">
                                  <p className="font-medium text-foreground">{f.summary}</p>
                                  <p className="text-muted-foreground">
                                    {formatDateIN(f.scheduled_at)}{" "}
                                    {f.assigned_name ? `· ${f.assigned_name}` : ""}
                                  </p>
                                </div>
                                <div className="flex items-center gap-2">
                                  <StatusBadge status={f.status} />
                                  {canManage && f.status === "Pending" && (
                                    <button
                                      type="button"
                                      onClick={async () => {
                                        await updateFollowUpStatusFn({
                                          data: { id: f.id, status: "Completed" },
                                        });
                                        void loadDetail(enq.id);
                                      }}
                                      className="text-emerald-400 hover:underline cursor-pointer"
                                      title="Mark done"
                                    >
                                      <CheckCircle2 className="h-4 w-4" />
                                    </button>
                                  )}
                                </div>
                              </div>
                            ))}
                          </div>

                          <div className="space-y-2.5 border-t border-border pt-3">
                            <h4 className="flex items-center gap-1.5 font-semibold text-muted-foreground">
                              <MessageSquarePlus className="h-3.5 w-3.5" /> Internal Notes
                            </h4>
                            {canManage && (
                              <form onSubmit={handleAddNote} className="flex gap-2">
                                <input
                                  name="note"
                                  required
                                  placeholder="Add internal note…"
                                  className={adminInput}
                                />
                                <button type="submit" disabled={busy} className={adminBtnPrimary}>
                                  Add
                                </button>
                              </form>
                            )}
                            <div className="space-y-2 max-h-48 overflow-y-auto">
                              {detail.notes.length === 0 ? (
                                <p className="text-muted-foreground">No notes yet.</p>
                              ) : (
                                detail.notes.map((n) => (
                                  <div key={n.id} className="rounded-xl bg-secondary/40 p-2.5">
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
                      </AdminExpandable>

                      {/* Edit Enquiry Fields */}
                      <AdminExpandable title="Edit Buyer & Requirement Details">
                        <form
                          onSubmit={handleEditDetails}
                          className="grid gap-2.5 sm:grid-cols-2 text-xs"
                        >
                          <label>
                            Contact Name
                            <input
                              name="fullName"
                              defaultValue={enq.full_name}
                              className={`${adminInput} mt-1`}
                            />
                          </label>
                          <label>
                            Company
                            <input
                              name="companyName"
                              defaultValue={enq.company_name}
                              className={`${adminInput} mt-1`}
                            />
                          </label>
                          <label>
                            Phone
                            <input
                              name="phone"
                              defaultValue={enq.phone}
                              className={`${adminInput} mt-1`}
                            />
                          </label>
                          <label>
                            Email
                            <input
                              name="email"
                              defaultValue={enq.email}
                              className={`${adminInput} mt-1`}
                            />
                          </label>
                          <label>
                            Quantity ({enq.unit})
                            <input
                              name="quantity"
                              type="number"
                              step="any"
                              defaultValue={enq.quantity}
                              className={`${adminInput} mt-1`}
                            />
                          </label>
                          <label>
                            Packaging
                            <input
                              name="packagingPreference"
                              defaultValue={enq.packaging_preference}
                              className={`${adminInput} mt-1`}
                            />
                          </label>
                          <label className="sm:col-span-2">
                            Delivery Location
                            <input
                              name="deliveryLocation"
                              defaultValue={enq.delivery_location}
                              className={`${adminInput} mt-1`}
                            />
                          </label>
                          <label className="sm:col-span-2">
                            Requirements
                            <textarea
                              name="requirements"
                              rows={3}
                              defaultValue={enq.requirements}
                              className={`${adminInput} mt-1`}
                            />
                          </label>
                          {canManage && (
                            <div className="sm:col-span-2">
                              <button type="submit" disabled={busy} className={adminBtnPrimary}>
                                Save Changes
                              </button>
                            </div>
                          )}
                        </form>
                      </AdminExpandable>
                    </div>
                  );
                })()
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
