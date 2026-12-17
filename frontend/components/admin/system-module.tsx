import { businessSettingsSchema } from "@backend/models/types";
import { useEffect, useState, type FormEvent } from "react";
import { CheckCircle2, KeyRound, Shield, UserPlus, XCircle } from "lucide-react";
import {
  createStaffMemberFn,
  fetchAdminAuditLogs,
  fetchAdminSettings,
  fetchAdminStaff,
  resetStaffPasswordFn,
  saveAdminSettingsFn,
  updateRolePermissionsFn,
  updateStaffMemberFn,
} from "@backend/routes/admin.routes";
import {
  formatDateIN,
  type BusinessProfile,
  type IntegrationsConfig,
} from "@backend/models/types";
import {
  AdminAlert,
  AdminLoading,
  adminBtnPrimary,
  adminBtnSecondary,
  adminInput,
} from "./admin-ui";

type StaffData = Extract<Awaited<ReturnType<typeof fetchAdminStaff>>, { ok: true }>["data"];
type SettingsData = Extract<Awaited<ReturnType<typeof fetchAdminSettings>>, { ok: true }>["data"];
type AuditData = Extract<Awaited<ReturnType<typeof fetchAdminAuditLogs>>, { ok: true }>["data"];

export function SystemModule({
  section,
}: {
  section: "staff" | "settings" | "audit";
}) {
  const [staffData, setStaffData] = useState<StaffData | null>(null);
  const [settingsData, setSettingsData] = useState<SettingsData | null>(null);
  const [auditData, setAuditData] = useState<AuditData | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ type: "success" | "error"; text: string } | null>(null);

  async function load() {
    setLoading(true);
    if (section === "staff") {
      const res = await fetchAdminStaff();
      if (res.ok) setStaffData(res.data);
      else setNotice({ type: "error", text: res.message });
    } else if (section === "settings") {
      const res = await fetchAdminSettings();
      if (res.ok) setSettingsData(res.data);
      else setNotice({ type: "error", text: res.message });
    } else {
      const res = await fetchAdminAuditLogs();
      if (res.ok) setAuditData(res.data);
      else setNotice({ type: "error", text: res.message });
    }
    setLoading(false);
  }

  useEffect(() => {
    void load();
  }, [section]);

  if (loading) return <AdminLoading label={`Loading ${section}…`} />;

  // 1. STAFF & PERMISSIONS
  if (section === "staff" && staffData) {
    return (
      <div className="space-y-6">
        {notice && <AdminAlert type={notice.type} message={notice.text} onDismiss={() => setNotice(null)} />}

        <form
          onSubmit={async (e) => {
            e.preventDefault();
            const form = e.currentTarget;
            const fd = new FormData(form);
            setBusy(true);
            const res = await createStaffMemberFn({
              data: {
                fullName: String(fd.get("fullName") ?? ""),
                email: String(fd.get("email") ?? ""),
                phone: String(fd.get("phone") ?? ""),
                roleId: String(fd.get("roleId") ?? ""),
                password: String(fd.get("password") ?? ""),
              },
            });
            setBusy(false);
            if (res.ok) {
              form.reset();
              setNotice({ type: "success", text: "Staff account created." });
              void load();
            } else {
              setNotice({ type: "error", text: res.message });
            }
          }}
          className="rounded-xl border border-border bg-card p-5 grid gap-4 sm:grid-cols-3"
        >
          <h3 className="sm:col-span-3 flex items-center gap-2 text-base font-semibold">
            <UserPlus className="h-4 w-4 text-primary" /> Create Staff Account
          </h3>
          <label className="text-xs font-medium">
            Full Name *
            <input name="fullName" required className={`${adminInput} mt-1`} />
          </label>
          <label className="text-xs font-medium">
            Staff Email *
            <input name="email" type="email" required className={`${adminInput} mt-1`} />
          </label>
          <label className="text-xs font-medium">
            Phone
            <input name="phone" className={`${adminInput} mt-1`} />
          </label>
          <label className="text-xs font-medium">
            Assigned Role *
            <select name="roleId" required className={`${adminInput} mt-1`}>
              {staffData.roles.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
          </label>
          <label className="text-xs font-medium">
            Initial Password (12+ chars) *
            <input name="password" type="password" required minLength={12} className={`${adminInput} mt-1`} />
          </label>
          <div className="flex items-end">
            <button type="submit" disabled={busy} className={adminBtnPrimary}>
              Create Staff Member
            </button>
          </div>
        </form>

        {/* Staff Directory */}
        <div className="space-y-3">
          <h3 className="text-sm font-semibold">Staff Accounts ({staffData.profiles.length})</h3>
          {staffData.profiles.map((member) => (
            <details key={member.id} className="rounded-xl border border-border bg-card p-4">
              <summary className="flex cursor-pointer flex-wrap items-center justify-between gap-2 text-sm">
                <span>
                  <strong>{member.full_name}</strong> ({member.email}) ·{" "}
                  <span className="text-primary font-medium">{member.role_name}</span>
                </span>
                <span className="text-xs text-muted-foreground">
                  {member.is_active ? "Active" : "Disabled"} · Last login:{" "}
                  {formatDateIN(member.last_login_at)}
                </span>
              </summary>
              <div className="mt-4 grid gap-4 border-t border-border pt-4 md:grid-cols-2">
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    const fd = new FormData(e.currentTarget);
                    setBusy(true);
                    const res = await updateStaffMemberFn({
                      data: {
                        id: member.id,
                        fullName: String(fd.get("fullName") ?? member.full_name),
                        phone: String(fd.get("phone") ?? member.phone),
                        roleId: String(fd.get("roleId") ?? member.role_id),
                        isActive: fd.has("isActive"),
                      },
                    });
                    setBusy(false);
                    if (res.ok) {
                      setNotice({ type: "success", text: `Updated ${member.email}.` });
                      void load();
                    } else {
                      setNotice({ type: "error", text: res.message });
                    }
                  }}
                  className="space-y-3 text-xs"
                >
                  <label className="block">
                    Full Name
                    <input name="fullName" defaultValue={member.full_name} className={`${adminInput} mt-1`} />
                  </label>
                  <label className="block">
                    Role
                    <select name="roleId" defaultValue={member.role_id} className={`${adminInput} mt-1`}>
                      {staffData.roles.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="inline-flex items-center gap-2">
                    <input type="checkbox" name="isActive" defaultChecked={Boolean(member.is_active)} />
                    Account Active
                  </label>
                  <div>
                    <button type="submit" disabled={busy} className={adminBtnSecondary}>
                      Save Role &amp; Status
                    </button>
                  </div>
                </form>

                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    const form = e.currentTarget;
                    const pw = String(new FormData(form).get("password") ?? "");
                    setBusy(true);
                    const res = await resetStaffPasswordFn({ data: { id: member.id, password: pw } });
                    setBusy(false);
                    if (res.ok) {
                      form.reset();
                      setNotice({ type: "success", text: "Password reset and active sessions revoked." });
                    } else {
                      setNotice({ type: "error", text: res.message });
                    }
                  }}
                  className="space-y-3 text-xs"
                >
                  <label className="block">
                    Reset Password (min. 12 characters)
                    <input name="password" type="password" required minLength={12} className={`${adminInput} mt-1`} />
                  </label>
                  <button type="submit" disabled={busy} className={adminBtnSecondary}>
                    <KeyRound className="h-3.5 w-3.5" /> Reset Password
                  </button>
                </form>
              </div>
            </details>
          ))}
        </div>

        {/* Role Permission Matrix */}
        <div className="rounded-xl border border-border bg-card p-5 space-y-4">
          <h3 className="flex items-center gap-2 text-sm font-semibold">
            <Shield className="h-4 w-4 text-primary" /> Role-Based Permission Matrix (Server-Enforced)
          </h3>
          {staffData.roles.map((role) => {
            const assigned = new Set(
              staffData.rolePerms.filter((rp) => rp.role_id === role.id).map((rp) => rp.permission_id),
            );
            return (
              <details key={role.id} className="rounded-lg border border-border p-3.5">
                <summary className="cursor-pointer text-sm font-semibold">
                  {role.name}{" "}
                  <span className="text-xs font-normal text-muted-foreground">
                    — {role.description} ({assigned.size} permissions)
                  </span>
                </summary>
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    const fd = new FormData(e.currentTarget);
                    const ids = fd.getAll("perm").map(String);
                    setBusy(true);
                    const res = await updateRolePermissionsFn({
                      data: { roleId: role.id, permissionIds: ids },
                    });
                    setBusy(false);
                    if (res.ok) {
                      setNotice({ type: "success", text: `Updated permissions for ${role.name}.` });
                      void load();
                    } else {
                      setNotice({ type: "error", text: res.message });
                    }
                  }}
                  className="mt-3 space-y-3"
                >
                  <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3 text-xs">
                    {staffData.permissions.map((perm) => (
                      <label key={perm.id} className="flex items-start gap-2 rounded border border-border/60 p-2">
                        <input
                          type="checkbox"
                          name="perm"
                          value={perm.id}
                          disabled={role.name === "Super Admin"}
                          defaultChecked={assigned.has(perm.id)}
                          className="mt-0.5"
                        />
                        <span>
                          <strong className="block">{perm.code}</strong>
                          <span className="text-muted-foreground">{perm.description}</span>
                        </span>
                      </label>
                    ))}
                  </div>
                  {role.name !== "Super Admin" && (
                    <button type="submit" disabled={busy} className={adminBtnPrimary}>
                      Save {role.name} Permissions
                    </button>
                  )}
                </form>
              </details>
            );
          })}
        </div>
      </div>
    );
  }

  // 2. SETTINGS & INTEGRATIONS
  if (section === "settings" && settingsData) {
    const b = settingsData.business;
    const i = settingsData.integrations;

    async function handleSaveSettings(e: FormEvent<HTMLFormElement>) {
      e.preventDefault();
      const fd = new FormData(e.currentTarget);
      const business: BusinessProfile = {
        ...b,
        legalName: String(fd.get("legalName") ?? b.legalName),
        tradeName: String(fd.get("tradeName") ?? b.tradeName),
        addressLine1: String(fd.get("addressLine1") ?? b.addressLine1),
        addressLine2: String(fd.get("addressLine2") ?? b.addressLine2),
        city: String(fd.get("city") ?? b.city),
        state: String(fd.get("state") ?? b.state),
        country: String(fd.get("country") ?? b.country),
        gstin: String(fd.get("gstin") ?? b.gstin),
        fssai: String(fd.get("fssai") ?? b.fssai),
        phone: String(fd.get("phone") ?? b.phone),
        email: String(fd.get("email") ?? b.email),
        whatsappNumber: String(fd.get("whatsappNumber") ?? b.whatsappNumber),
        quotationPrefix: String(fd.get("quotationPrefix") ?? b.quotationPrefix),
        orderPrefix: String(fd.get("orderPrefix") ?? b.orderPrefix),
        defaultGstRatePercent: Number(fd.get("defaultGstRatePercent") ?? b.defaultGstRatePercent),
        defaultPaymentTerms: String(fd.get("defaultPaymentTerms") ?? b.defaultPaymentTerms),
        businessHours: String(fd.get("businessHours") ?? b.businessHours ?? ""),
        bankAccountName: String(fd.get("bankAccountName") ?? b.bankAccountName ?? ""),
        bankName: String(fd.get("bankName") ?? b.bankName ?? ""),
        bankAccountNumber: String(fd.get("bankAccountNumber") ?? b.bankAccountNumber ?? ""),
        bankIfsc: String(fd.get("bankIfsc") ?? b.bankIfsc ?? ""),
        bankBranch: String(fd.get("bankBranch") ?? b.bankBranch ?? ""),
        upiId: String(fd.get("upiId") ?? b.upiId ?? ""),
      };
      const integrations: IntegrationsConfig = {
        email: {
          ...i.email,
          enabled: fd.has("emailEnabled"),
          fromAddress: String(fd.get("emailFrom") ?? ""),
          notifyAdminEmail: String(fd.get("notifyAdminEmail") ?? b.email),
        },
        whatsapp: {
          ...i.whatsapp,
          enabled: fd.has("whatsappEnabled"),
          phoneNumber: String(fd.get("whatsappNumber") ?? ""),
        },
        maps: {
          ...i.maps,
          enabled: true,
          embedUrl: String(fd.get("mapsEmbedUrl") ?? ""),
          searchUrl: String(fd.get("mapsSearchUrl") ?? i.maps.searchUrl),
        },
        analytics: {
          ...i.analytics,
          enabled: fd.has("analyticsEnabled"),
          provider: String(fd.get("analyticsProvider") ?? "None"),
          measurementId: String(fd.get("analyticsId") ?? ""),
        },
      };
      setBusy(true);
      const parsed = businessSettingsSchema.safeParse({ business, integrations });
      if (!parsed.success) {
        const issue = parsed.error.issues[0]!;
        setNotice({ type: "error", text: issue.path.join(" › ") + " — " + issue.message });
        setBusy(false);
        return;
      }
      const res = await saveAdminSettingsFn({ data: parsed.data }).catch(() => ({ ok: false as const, message: "Could not save business settings. Please retry." }));
      setBusy(false);
      if (res.ok) {
        setNotice({ type: "success", text: "Business settings and integration preferences saved." });
        void load();
      } else {
        setNotice({ type: "error", text: res.message });
      }
    }

    return (
      <div className="space-y-6">
        {notice && <AdminAlert type={notice.type} message={notice.text} onDismiss={() => setNotice(null)} />}

        <form onSubmit={handleSaveSettings} className="space-y-6">
          <div className="rounded-xl border border-border bg-card p-5 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div>
              <p className="text-sm font-semibold text-foreground">
                Database &amp; Storage Backend:{" "}
                <span className="text-primary">
                  {settingsData.envStatus.supabaseStatus?.connected
                    ? `Supabase (${settingsData.envStatus.supabaseStatus.projectHost})`
                    : "Local SQLite Fallback"}
                </span>
              </p>
              <p className="mt-0.5 text-muted-foreground">
                {settingsData.envStatus.supabaseStatus?.message}
              </p>
            </div>
            <span
              className={`rounded-full border px-3 py-1 font-medium ${
                settingsData.envStatus.supabaseStatus?.schemaReady
                  ? "border-emerald-500/25 bg-emerald-500/15 text-emerald-300"
                  : "border-amber-500/25 bg-amber-500/15 text-amber-300"
              }`}
            >
              {settingsData.envStatus.supabaseStatus?.schemaReady
                ? "Supabase Connected"
                : "Awaiting Supabase Credentials"}
            </span>
          </div>

          <div className="rounded-xl border border-border bg-card p-6 grid gap-4 sm:grid-cols-2">
            <h3 className="sm:col-span-2 font-display text-2xl">Business &amp; Statutory Settings</h3>
            <label className="text-xs font-medium">
              Legal Business Name
              <input name="legalName" defaultValue={b.legalName} className={`${adminInput} mt-1`} />
            </label>
            <label className="text-xs font-medium">
              Trade Name
              <input name="tradeName" defaultValue={b.tradeName} className={`${adminInput} mt-1`} />
            </label>
            <label className="text-xs font-medium">
              GSTIN
              <input name="gstin" defaultValue={b.gstin} className={`${adminInput} mt-1 font-mono`} />
            </label>
            <label className="text-xs font-medium">
              FSSAI Number
              <input name="fssai" defaultValue={b.fssai} className={`${adminInput} mt-1 font-mono`} />
            </label>
            <label className="text-xs font-medium">
              Phone
              <input type="tel" name="phone" defaultValue={b.phone} className={`${adminInput} mt-1`} />
            </label>
            <label className="text-xs font-medium">
              Email
              <input type="email" name="email" defaultValue={b.email} className={`${adminInput} mt-1`} />
            </label>
            <label className="text-xs font-medium">
              Address Line 1
              <input name="addressLine1" defaultValue={b.addressLine1} className={`${adminInput} mt-1`} />
            </label>
            <label className="text-xs font-medium">
              Address Line 2
              <input name="addressLine2" defaultValue={b.addressLine2} className={`${adminInput} mt-1`} />
            </label>
            <label className="text-xs font-medium">
              City
              <input name="city" required defaultValue={b.city} className={adminInput} />
            </label>
            <label className="text-xs font-medium">State
              <input name="state" required defaultValue={b.state} className={adminInput} />
            </label>
            <label className="text-xs font-medium">Country
              <input name="country" required defaultValue={b.country} className={adminInput} />
            </label>
            <label className="text-xs font-medium">
              Quotation Prefix
              <input name="quotationPrefix" defaultValue={b.quotationPrefix} className={`${adminInput} mt-1`} />
            </label>
            <label className="text-xs font-medium">
              Default GST Rate (%)
              <input name="defaultGstRatePercent" type="number" step="0.01" defaultValue={b.defaultGstRatePercent} className={`${adminInput} mt-1`} />
            </label>
            <label className="text-xs font-medium">
              Business Hours (optional)
              <input
                name="businessHours"
                placeholder="e.g. Mon–Sat, 9:00 AM – 7:00 PM"
                defaultValue={b.businessHours ?? ""}
                className={`${adminInput} mt-1`}
              />
            </label>
            <label className="text-xs font-medium">
              Default Payment Terms
              <input name="defaultPaymentTerms" defaultValue={b.defaultPaymentTerms} className={`${adminInput} mt-1`} />
            </label>
          </div>

          <div className="rounded-xl border border-border bg-card p-6 grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <h3 className="font-display text-2xl">Bank &amp; UPI Payment Details (Optional)</h3>
              <p className="mt-0.5 text-xs text-muted-foreground">
                When filled in, these details automatically print on Quotations, Proforma Invoices, and GST Tax Invoices.
              </p>
            </div>
            <label className="text-xs font-medium">
              Account Holder Name
              <input
                name="bankAccountName"
                placeholder="e.g. PRIME FRESH OIL MILLS"
                defaultValue={b.bankAccountName ?? ""}
                className={`${adminInput} mt-1`}
              />
            </label>
            <label className="text-xs font-medium">
              Bank Name
              <input
                name="bankName"
                placeholder="e.g. HDFC Bank / State Bank of India"
                defaultValue={b.bankName ?? ""}
                className={`${adminInput} mt-1`}
              />
            </label>
            <label className="text-xs font-medium">
              Account Number
              <input
                name="bankAccountNumber"
                defaultValue={b.bankAccountNumber ?? ""}
                className={`${adminInput} mt-1 font-mono`}
              />
            </label>
            <label className="text-xs font-medium">
              IFSC Code
              <input
                name="bankIfsc"
                defaultValue={b.bankIfsc ?? ""}
                className={`${adminInput} mt-1 font-mono uppercase`}
              />
            </label>
            <label className="text-xs font-medium">
              Branch
              <input
                name="bankBranch"
                defaultValue={b.bankBranch ?? ""}
                className={`${adminInput} mt-1`}
              />
            </label>
            <label className="text-xs font-medium">
              UPI ID (optional)
              <input
                name="upiId"
                placeholder="e.g. primefresh@upi"
                defaultValue={b.upiId ?? ""}
                className={`${adminInput} mt-1`}
              />
            </label>
          </div>

          {/* Integrations Status & Config */}
          <div className="rounded-xl border border-border bg-card p-6 space-y-5">
            <h3 className="font-display text-2xl">Configurable Integrations</h3>
            <div className="grid gap-4 md:grid-cols-2 text-xs">
              <div className="rounded-lg border border-border p-4 space-y-2.5">
                <div className="flex items-center justify-between">
                  <strong className="text-sm">Business Email Notifications</strong>
                  <span className={settingsData.envStatus.emailCredentialsPresent ? "text-emerald-700 font-semibold" : "text-amber-700 font-semibold"}>
                    {settingsData.envStatus.emailCredentialsPresent ? "Credentials Active" : "Not Configured"}
                  </span>
                </div>
                <p className="text-muted-foreground">{i.email.statusNote}</p>
                <label className="inline-flex items-center gap-2">
                  <input type="checkbox" name="emailEnabled" defaultChecked={i.email.enabled} /> Enable when credentials present
                </label>
                <input type="email" name="notifyAdminEmail" defaultValue={i.email.notifyAdminEmail} placeholder="Admin alert email" className={adminInput} />
                <input type="email" name="emailFrom" defaultValue={i.email.fromAddress} placeholder="Sender address" className={adminInput} />
              </div>

              <div className="rounded-lg border border-border p-4 space-y-2.5">
                <div className="flex items-center justify-between">
                  <strong className="text-sm">WhatsApp Notifications</strong>
                  <span className={settingsData.envStatus.whatsappCredentialsPresent ? "text-emerald-700 font-semibold" : "text-amber-700 font-semibold"}>
                    {settingsData.envStatus.whatsappCredentialsPresent ? "API Configured" : "Click-to-Chat Only"}
                  </span>
                </div>
                <p className="text-muted-foreground">{i.whatsapp.statusNote}</p>
                <label className="inline-flex items-center gap-2">
                  <input type="checkbox" name="whatsappEnabled" defaultChecked={i.whatsapp.enabled} /> Enable WhatsApp Business API when token set
                </label>
                <input type="tel" name="whatsappNumber" defaultValue={b.whatsappNumber} placeholder="WhatsApp business number" className={adminInput} />
              </div>

              <div className="rounded-lg border border-border p-4 space-y-2.5">
                <strong className="text-sm">Maps &amp; Business Location</strong>
                <p className="text-muted-foreground">{i.maps.statusNote}</p>
                <input type="url" name="mapsSearchUrl" defaultValue={i.maps.searchUrl} placeholder="Google Maps search link" className={adminInput} />
                <input type="url" name="mapsEmbedUrl" defaultValue={i.maps.embedUrl} placeholder="Verified Google Maps iframe embed URL (optional)" className={adminInput} />
              </div>

              <div className="rounded-lg border border-border p-4 space-y-2.5">
                <strong className="text-sm">Website Analytics</strong>
                <p className="text-muted-foreground">{i.analytics.statusNote}</p>
                <label className="inline-flex items-center gap-2">
                  <input type="checkbox" name="analyticsEnabled" defaultChecked={i.analytics.enabled} /> Enable analytics
                </label>
                <input name="analyticsProvider" defaultValue={i.analytics.provider} placeholder="Provider (e.g. Plausible / GA4)" className={adminInput} />
                <input name="analyticsId" defaultValue={i.analytics.measurementId} placeholder="Measurement ID" className={adminInput} />
              </div>
            </div>
          </div>

          <button type="submit" disabled={busy} className={adminBtnPrimary}>
            {busy ? "Saving…" : "Save All Settings"}
          </button>
        </form>
      </div>
    );
  }

  // 3. AUDIT LOGS, LOGIN HISTORY & NOTIFICATION DELIVERY LOGS
  if (!auditData) return <AdminAlert type="error" message="Unable to load audit logs." />;

  return (
    <div className="space-y-6">
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="rounded-xl border border-border bg-card p-5 space-y-3">
          <h3 className="text-sm font-semibold">Admin Activity Audit Trail</h3>
          <div className="divide-y divide-border max-h-[460px] overflow-y-auto text-xs">
            {auditData.auditLogs.length === 0 ? (
              <p className="py-6 text-muted-foreground">No audit events recorded yet.</p>
            ) : (
              auditData.auditLogs.map((log) => (
                <div key={log.id} className="py-2.5">
                  <p className="font-semibold text-foreground">
                    {log.action} <span className="font-normal text-muted-foreground">({log.entity_type})</span>
                  </p>
                  <p className="text-muted-foreground mt-0.5">
                    By {log.actor_email} · {formatDateIN(log.created_at)}
                  </p>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="rounded-xl border border-border bg-card p-5 space-y-3">
          <h3 className="text-sm font-semibold">Staff Login History</h3>
          <div className="divide-y divide-border max-h-[460px] overflow-y-auto text-xs">
            {auditData.loginHistory.length === 0 ? (
              <p className="py-6 text-muted-foreground">No sign-in attempts logged yet.</p>
            ) : (
              auditData.loginHistory.map((h) => (
                <div key={h.id} className="flex items-start justify-between gap-2 py-2.5">
                  <div className="flex items-start gap-2">
                    {h.succeeded ? (
                      <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" />
                    ) : (
                      <XCircle className="h-4 w-4 text-rose-600 shrink-0 mt-0.5" />
                    )}
                    <div>
                      <p className="font-semibold text-foreground">{h.email}</p>
                      <p className="text-muted-foreground">{h.reason}</p>
                    </div>
                  </div>
                  <span className="text-muted-foreground whitespace-nowrap">
                    {formatDateIN(h.created_at)}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Centralized Notification Delivery Logs (WhatsApp / SMS / Email) */}
      <div className="rounded-xl border border-border bg-card p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold">Notification Delivery Logs</h3>
            <p className="text-xs text-muted-foreground">
              Every customer WhatsApp, SMS, and Email delivery attempt across orders and payments.
            </p>
          </div>
          <span className="text-xs text-muted-foreground">
            {(auditData.notificationLogs ?? []).length} recent records
          </span>
        </div>
        {(auditData.notificationLogs ?? []).length === 0 ? (
          <p className="py-4 text-xs text-muted-foreground">
            No outbound customer notifications logged yet.
          </p>
        ) : (
          <div className="overflow-x-auto max-h-[420px] overflow-y-auto">
            <table className="responsive-table w-full text-left text-xs">
              <thead className="border-b border-border bg-secondary/40 text-[11px] uppercase text-muted-foreground">
                <tr>
                  <th className="px-3 py-2">Event</th>
                  <th className="px-3 py-2">Channel</th>
                  <th className="px-3 py-2">Recipient</th>
                  <th className="px-3 py-2">Status</th>
                  <th className="px-3 py-2">Note / Provider</th>
                  <th className="px-3 py-2 text-right">Date</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {(auditData.notificationLogs ?? []).map((n) => (
                  <tr key={n.id}>
                    <td data-label="Event" className="px-3 py-2 font-medium capitalize text-foreground">
                      {n.eventType.replace(/_/g, " ")}
                    </td>
                    <td data-label="Channel" className="px-3 py-2 uppercase text-muted-foreground">{n.channel}</td>
                    <td data-label="Recipient" className="px-3 py-2 font-mono text-[11px]">{n.recipient || "—"}</td>
                    <td data-label="Status" className="px-3 py-2">
                      <span
                        className={`rounded-full border px-2 py-0.5 text-[10px] font-medium ${
                          n.status === "sent"
                            ? "border-emerald-500/30 bg-emerald-500/15 text-emerald-300"
                            : n.status === "failed"
                              ? "border-rose-500/30 bg-rose-500/15 text-rose-300"
                              : "border-amber-500/30 bg-amber-500/15 text-amber-300"
                        }`}
                      >
                        {n.status === "sent"
                          ? "Sent"
                          : n.status === "failed"
                            ? "Failed"
                            : "Not Configured"}
                      </span>
                    </td>
                    <td data-label="Note / Provider" className="px-3 py-2 text-muted-foreground max-w-xs truncate">
                      {n.errorMessage || n.providerName || "—"}
                    </td>
                    <td data-label="Date" className="px-3 py-2 text-right text-muted-foreground whitespace-nowrap">
                      {formatDateIN(n.createdAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
