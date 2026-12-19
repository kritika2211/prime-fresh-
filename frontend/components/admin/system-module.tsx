import { businessSettingsSchema, type StaffPrincipal } from "@backend/models/types";
import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  Bell,
  CheckCheck,
  CheckCircle2,
  ChevronRight,
  KeyRound,
  Plus,
  Shield,
  UserPlus,
  X,
  XCircle,
} from "lucide-react";
import {
  createStaffMemberFn,
  fetchAdminAuditLogs,
  fetchAdminDashboard,
  fetchAdminSettings,
  fetchAdminStaff,
  markNotificationsReadFn,
  resetStaffPasswordFn,
  saveAdminSettingsFn,
  updateRolePermissionsFn,
  updateStaffMemberFn,
} from "@backend/routes/admin.routes";
import { hasPermission } from "@backend/middlewares/rbac";
import { formatDateIN, type BusinessProfile, type IntegrationsConfig } from "@backend/models/types";
import {
  AdminAlert,
  AdminEmpty,
  AdminExpandable,
  AdminLoading,
  AdminSegmentedTabs,
  adminBtnCompact,
  adminBtnPrimary,
  adminBtnSecondary,
  adminInput,
  cleanAlertText,
  humanizeActionLabel,
} from "./admin-ui";

type StaffData = Extract<Awaited<ReturnType<typeof fetchAdminStaff>>, { ok: true }>["data"];
type SettingsData = Extract<Awaited<ReturnType<typeof fetchAdminSettings>>, { ok: true }>["data"];
type AuditData = Extract<Awaited<ReturnType<typeof fetchAdminAuditLogs>>, { ok: true }>["data"];
type DashboardData = Extract<Awaited<ReturnType<typeof fetchAdminDashboard>>, { ok: true }>["data"];

const AUDIT_SEEN_STORAGE_KEY = "pf_admin_audit_seen_v1";
type AuditSeenState = { alerts?: string; activity?: string; logins?: string };

function readAuditSeenState(): AuditSeenState {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(AUDIT_SEEN_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === "object" ? (parsed as AuditSeenState) : {};
  } catch {
    return {};
  }
}

function writeAuditSeenState(next: AuditSeenState) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(AUDIT_SEEN_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota errors
  }
}

function getLatestTimestamp(timestamps: (string | null | undefined)[]): string | null {
  let maxMs = -1;
  let maxIso: string | null = null;
  for (const ts of timestamps) {
    if (!ts) continue;
    const ms = Date.parse(ts);
    if (Number.isFinite(ms) && ms > maxMs) {
      maxMs = ms;
      maxIso = ts;
    }
  }
  return maxIso;
}

function countUnseenByTimestamp(
  timestamps: (string | null | undefined)[],
  seenAt?: string,
): number {
  if (timestamps.length === 0) return 0;
  if (!seenAt) return timestamps.length;
  const seenMs = Date.parse(seenAt);
  if (!Number.isFinite(seenMs)) return 0;
  let count = 0;
  for (const ts of timestamps) {
    if (!ts) continue;
    const ms = Date.parse(ts);
    if (Number.isFinite(ms) && ms > seenMs) count += 1;
  }
  return count;
}

export function SystemModule({
  section,
  principal,
  onNavigateEntity,
  onNotificationsRead,
}: {
  section: "staff" | "settings" | "audit";
  principal?: StaffPrincipal;
  onNavigateEntity?: (entityType: string, entityId: string) => void;
  onNotificationsRead?: () => void;
}) {
  const [staffData, setStaffData] = useState<StaffData | null>(null);
  const [settingsData, setSettingsData] = useState<SettingsData | null>(null);
  const [auditData, setAuditData] = useState<AuditData | null>(null);
  const [inboxData, setInboxData] = useState<{
    notifications: DashboardData["notifications"];
    unreadNotifications: number;
  }>({ notifications: [], unreadNotifications: 0 });
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ type: "success" | "error"; text: string } | null>(null);
  const [auditTab, setAuditTab] = useState<"inbox" | "alerts" | "activity" | "logins">("inbox");
  const [auditSeen, setAuditSeen] = useState<AuditSeenState>(() => readAuditSeenState());
  const [showAddStaff, setShowAddStaff] = useState(false);

  const canAudit = principal ? hasPermission(principal.permissions, "audit.view") : true;
  const canDashboard = principal ? hasPermission(principal.permissions, "dashboard.view") : true;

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
      const [dashRes, auditRes] = await Promise.all([
        canDashboard ? fetchAdminDashboard().catch(() => null) : Promise.resolve(null),
        canAudit ? fetchAdminAuditLogs().catch(() => null) : Promise.resolve(null),
      ]);
      if (dashRes && dashRes.ok) {
        setInboxData({
          notifications: dashRes.data.notifications ?? [],
          unreadNotifications: dashRes.data.unreadNotifications ?? 0,
        });
      }
      if (auditRes && auditRes.ok) {
        setAuditData(auditRes.data);
      } else if (auditRes && !auditRes.ok && !dashRes?.ok) {
        setNotice({ type: "error", text: auditRes.message });
      }
    }
    setLoading(false);
  }

  const autoMarkedReadRef = useRef(false);

  useEffect(() => {
    autoMarkedReadRef.current = false;
    void load();
  }, [section]);

  useEffect(() => {
    if (
      section !== "audit" ||
      auditTab !== "inbox" ||
      loading ||
      inboxData.unreadNotifications <= 0 ||
      autoMarkedReadRef.current
    ) {
      return;
    }
    autoMarkedReadRef.current = true;
    void (async () => {
      try {
        const res = await markNotificationsReadFn();
        if (res.ok) {
          setInboxData((prev) => ({
            notifications: prev.notifications.map((n) => ({ ...n, is_read: 1 })),
            unreadNotifications: 0,
          }));
          onNotificationsRead?.();
        } else {
          autoMarkedReadRef.current = false;
        }
      } catch {
        autoMarkedReadRef.current = false;
      }
    })();
  }, [section, auditTab, loading, inboxData.unreadNotifications]);

  // Automatically mark Sent Alerts, Activity, and Sign-Ins as viewed (clearing their counts to 0)
  useEffect(() => {
    if (section !== "audit" || loading || !auditData) return;
    if (auditTab === "alerts" && auditData.notificationLogs.length > 0) {
      const latest = getLatestTimestamp(auditData.notificationLogs.map((n) => n.createdAt));
      if (latest && latest !== auditSeen.alerts) {
        const next = { ...auditSeen, alerts: latest };
        setAuditSeen(next);
        writeAuditSeenState(next);
      }
    } else if (auditTab === "activity" && auditData.auditLogs.length > 0) {
      const latest = getLatestTimestamp(auditData.auditLogs.map((a) => a.created_at));
      if (latest && latest !== auditSeen.activity) {
        const next = { ...auditSeen, activity: latest };
        setAuditSeen(next);
        writeAuditSeenState(next);
      }
    } else if (auditTab === "logins" && auditData.loginHistory.length > 0) {
      const latest = getLatestTimestamp(auditData.loginHistory.map((l) => l.created_at));
      if (latest && latest !== auditSeen.logins) {
        const next = { ...auditSeen, logins: latest };
        setAuditSeen(next);
        writeAuditSeenState(next);
      }
    }
  }, [section, auditTab, loading, auditData, auditSeen]);

  if (loading)
    return <AdminLoading label={`Loading ${section === "audit" ? "notifications" : section}…`} />;

  // 1. STAFF & PERMISSIONS
  if (section === "staff" && staffData) {
    return (
      <div className="space-y-4 lg:space-y-5">
        {notice && (
          <AdminAlert type={notice.type} message={notice.text} onDismiss={() => setNotice(null)} />
        )}

        <div className="flex items-center justify-between gap-3">
          <p className="text-[13px] font-medium text-muted-foreground">
            {staffData.profiles.length} team{" "}
            {staffData.profiles.length === 1 ? "member" : "members"}
          </p>
          <button
            type="button"
            onClick={() => setShowAddStaff((v) => !v)}
            className={adminBtnPrimary}
          >
            {showAddStaff ? (
              <>
                <X className="h-4 w-4" /> Close
              </>
            ) : (
              <>
                <Plus className="h-4 w-4" /> Add Team Member
              </>
            )}
          </button>
        </div>

        {showAddStaff && (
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
                setShowAddStaff(false);
                setNotice({ type: "success", text: "Team member account created." });
                void load();
              } else {
                setNotice({ type: "error", text: res.message });
              }
            }}
            className="admin-card rounded-2xl p-4 sm:p-5 grid gap-3 sm:grid-cols-3"
          >
            <h3 className="sm:col-span-3 flex items-center gap-2 text-base font-semibold">
              <UserPlus className="h-4 w-4 text-primary" /> New Team Member
            </h3>
            <label className="text-xs font-medium">
              Full Name *
              <input name="fullName" required className={`${adminInput} mt-1`} />
            </label>
            <label className="text-xs font-medium">
              Email *
              <input name="email" type="email" required className={`${adminInput} mt-1`} />
            </label>
            <label className="text-xs font-medium">
              Phone
              <input name="phone" className={`${adminInput} mt-1`} />
            </label>
            <label className="text-xs font-medium">
              Role *
              <select name="roleId" required className={`${adminInput} mt-1`}>
                {staffData.roles.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-xs font-medium">
              Password (12+ chars) *
              <input
                name="password"
                type="password"
                required
                minLength={12}
                className={`${adminInput} mt-1`}
              />
            </label>
            <div className="flex items-end">
              <button
                type="submit"
                disabled={busy}
                className={`${adminBtnPrimary} w-full sm:w-auto`}
              >
                Create Account
              </button>
            </div>
          </form>
        )}

        {/* Staff Directory */}
        <div className="space-y-2.5">
          {staffData.profiles.map((member) => (
            <AdminExpandable
              key={member.id}
              title={
                <span className="min-w-0 truncate">
                  <span className="font-semibold text-foreground">{member.full_name}</span>
                  <span className="ml-2 text-xs font-medium text-primary">{member.role_name}</span>
                </span>
              }
              badge={member.is_active ? "Active" : "Disabled"}
            >
              <div className="space-y-4">
                <p className="text-xs text-muted-foreground break-all">
                  {member.email} · Last login: {formatDateIN(member.last_login_at)}
                </p>
                <div className="grid gap-4 md:grid-cols-2">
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
                        setNotice({ type: "success", text: `Updated ${member.full_name}.` });
                        void load();
                      } else {
                        setNotice({ type: "error", text: res.message });
                      }
                    }}
                    className="space-y-3 text-xs"
                  >
                    <label className="block font-medium">
                      Full Name
                      <input
                        name="fullName"
                        defaultValue={member.full_name}
                        className={`${adminInput} mt-1`}
                      />
                    </label>
                    <label className="block font-medium">
                      Role
                      <select
                        name="roleId"
                        defaultValue={member.role_id}
                        className={`${adminInput} mt-1`}
                      >
                        {staffData.roles.map((r) => (
                          <option key={r.id} value={r.id}>
                            {r.name}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="inline-flex items-center gap-2 text-sm">
                      <input
                        type="checkbox"
                        name="isActive"
                        defaultChecked={Boolean(member.is_active)}
                      />
                      Account Active
                    </label>
                    <div>
                      <button type="submit" disabled={busy} className={adminBtnCompact}>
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
                      const res = await resetStaffPasswordFn({
                        data: { id: member.id, password: pw },
                      });
                      setBusy(false);
                      if (res.ok) {
                        form.reset();
                        setNotice({
                          type: "success",
                          text: "Password reset and active sessions revoked.",
                        });
                      } else {
                        setNotice({ type: "error", text: res.message });
                      }
                    }}
                    className="space-y-3 text-xs"
                  >
                    <label className="block font-medium">
                      Reset Password (12+ chars)
                      <input
                        name="password"
                        type="password"
                        required
                        minLength={12}
                        className={`${adminInput} mt-1`}
                      />
                    </label>
                    <button type="submit" disabled={busy} className={adminBtnCompact}>
                      <KeyRound className="h-3.5 w-3.5" /> Reset Password
                    </button>
                  </form>
                </div>
              </div>
            </AdminExpandable>
          ))}
        </div>

        {/* Role Permissions */}
        <AdminExpandable
          title={
            <span className="flex items-center gap-2">
              <Shield className="h-4 w-4 text-primary" />
              Role Permissions
            </span>
          }
          badge={staffData.roles.length}
        >
          <div className="space-y-3">
            {staffData.roles.map((role) => {
              const assigned = new Set(
                staffData.rolePerms
                  .filter((rp) => rp.role_id === role.id)
                  .map((rp) => rp.permission_id),
              );
              return (
                <details key={role.id} className="rounded-xl border border-border p-3.5">
                  <summary className="cursor-pointer text-sm font-semibold">
                    {role.name}{" "}
                    <span className="text-xs font-normal text-muted-foreground">
                      ({assigned.size} permissions)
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
                        setNotice({
                          type: "success",
                          text: `Updated permissions for ${role.name}.`,
                        });
                        void load();
                      } else {
                        setNotice({ type: "error", text: res.message });
                      }
                    }}
                    className="mt-3 space-y-3"
                  >
                    <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3 text-xs">
                      {staffData.permissions.map((perm) => (
                        <label
                          key={perm.id}
                          className="flex items-start gap-2 rounded-lg border border-border/60 p-2.5"
                        >
                          <input
                            type="checkbox"
                            name="perm"
                            value={perm.id}
                            disabled={role.name === "Super Admin"}
                            defaultChecked={assigned.has(perm.id)}
                            className="mt-0.5"
                          />
                          <span className="min-w-0 break-words">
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
        </AdminExpandable>
      </div>
    );
  }

  // 2. BUSINESS INFO & SETTINGS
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
          phoneNumber: String(fd.get("whatsappNumber") ?? b.whatsappNumber),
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
      const res = await saveAdminSettingsFn({ data: parsed.data }).catch(() => ({
        ok: false as const,
        message: "Could not save business settings. Please retry.",
      }));
      setBusy(false);
      if (res.ok) {
        setNotice({ type: "success", text: "Business details saved." });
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

        <form onSubmit={handleSaveSettings} className="space-y-4 lg:space-y-5">
          <div className="admin-card rounded-2xl p-4 sm:p-5 grid gap-3 sm:grid-cols-2">
            <h3 className="sm:col-span-2 text-base font-semibold text-foreground">
              Business &amp; GST Details
            </h3>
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
              <input
                name="gstin"
                defaultValue={b.gstin}
                className={`${adminInput} mt-1 font-mono`}
              />
            </label>
            <label className="text-xs font-medium">
              FSSAI Number
              <input
                name="fssai"
                defaultValue={b.fssai}
                className={`${adminInput} mt-1 font-mono`}
              />
            </label>
            <label className="text-xs font-medium">
              Phone
              <input
                type="tel"
                name="phone"
                defaultValue={b.phone}
                className={`${adminInput} mt-1`}
              />
            </label>
            <label className="text-xs font-medium">
              WhatsApp Number
              <input
                type="tel"
                name="whatsappNumber"
                defaultValue={b.whatsappNumber}
                className={`${adminInput} mt-1`}
              />
            </label>
            <label className="text-xs font-medium">
              Email
              <input
                type="email"
                name="email"
                defaultValue={b.email}
                className={`${adminInput} mt-1`}
              />
            </label>
          </div>

          <AdminExpandable title="Address & Business Hours">
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="text-xs font-medium">
                Address Line 1
                <input
                  name="addressLine1"
                  defaultValue={b.addressLine1}
                  className={`${adminInput} mt-1`}
                />
              </label>
              <label className="text-xs font-medium">
                Address Line 2
                <input
                  name="addressLine2"
                  defaultValue={b.addressLine2}
                  className={`${adminInput} mt-1`}
                />
              </label>
              <label className="text-xs font-medium">
                City
                <input
                  name="city"
                  required
                  defaultValue={b.city}
                  className={`${adminInput} mt-1`}
                />
              </label>
              <label className="text-xs font-medium">
                State
                <input
                  name="state"
                  required
                  defaultValue={b.state}
                  className={`${adminInput} mt-1`}
                />
              </label>
              <label className="text-xs font-medium">
                Country
                <input
                  name="country"
                  required
                  defaultValue={b.country}
                  className={`${adminInput} mt-1`}
                />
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
              <label className="text-xs font-medium sm:col-span-2">
                Default Payment Terms
                <input
                  name="defaultPaymentTerms"
                  defaultValue={b.defaultPaymentTerms}
                  className={`${adminInput} mt-1`}
                />
              </label>
            </div>
          </AdminExpandable>

          <AdminExpandable title="Bank & UPI Details">
            <div className="grid gap-3 sm:grid-cols-2">
              <p className="sm:col-span-2 text-xs text-muted-foreground">
                Shown on Quotations, Proforma Invoices, and GST Tax Invoices.
              </p>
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
          </AdminExpandable>

          {/* Mounted in DOM for FormData submission */}
          <AdminExpandable
            title="Numbering, Integrations & Database Status"
            badge={settingsData.envStatus.supabaseStatus?.schemaReady ? "Connected" : "Optional"}
          >
            <div className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-3">
                <label className="text-xs font-medium">
                  Quotation Prefix
                  <input
                    name="quotationPrefix"
                    defaultValue={b.quotationPrefix}
                    className={`${adminInput} mt-1`}
                  />
                </label>
                <label className="text-xs font-medium">
                  Order Prefix
                  <input
                    name="orderPrefix"
                    defaultValue={b.orderPrefix}
                    className={`${adminInput} mt-1`}
                  />
                </label>
                <label className="text-xs font-medium">
                  Default GST Rate (%)
                  <input
                    name="defaultGstRatePercent"
                    type="number"
                    step="0.01"
                    defaultValue={b.defaultGstRatePercent}
                    className={`${adminInput} mt-1`}
                  />
                </label>
              </div>

              <div className="rounded-xl border border-border bg-background/40 p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div>
                  <p className="font-semibold text-foreground">
                    Storage:{" "}
                    <span className="text-primary">
                      {settingsData.envStatus.supabaseStatus?.connected
                        ? `Supabase (${settingsData.envStatus.supabaseStatus.projectHost})`
                        : "Local SQLite"}
                    </span>
                  </p>
                  <p className="mt-0.5 text-muted-foreground">
                    {settingsData.envStatus.supabaseStatus?.message}
                  </p>
                </div>
                <span
                  className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${
                    settingsData.envStatus.supabaseStatus?.schemaReady
                      ? "border-emerald-500/25 bg-emerald-500/15 text-emerald-300"
                      : "border-amber-500/25 bg-amber-500/15 text-amber-300"
                  }`}
                >
                  {settingsData.envStatus.supabaseStatus?.schemaReady
                    ? "Supabase Connected"
                    : "Local Storage"}
                </span>
              </div>

              <div className="grid gap-3 md:grid-cols-2 text-xs">
                <div className="rounded-xl border border-border p-3.5 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <strong className="text-sm">Business Email (Primary Channel)</strong>
                    <span
                      className={
                        settingsData.envStatus.emailCredentialsPresent
                          ? "text-emerald-400 font-semibold"
                          : "text-amber-400 font-semibold"
                      }
                    >
                      {settingsData.envStatus.emailCredentialsPresent ? "Active" : "Not Set"}
                    </span>
                  </div>
                  <p className="text-muted-foreground">
                    All customer updates (order confirmations, quotations, payment receipts,
                    delivery updates &amp; buyer login OTPs) are delivered via Email.
                  </p>
                  <label className="inline-flex items-center gap-2">
                    <input type="checkbox" name="emailEnabled" defaultChecked={i.email.enabled} />{" "}
                    Enable when credentials present
                  </label>
                  <input
                    type="email"
                    name="notifyAdminEmail"
                    defaultValue={i.email.notifyAdminEmail}
                    placeholder="Admin alert email"
                    className={adminInput}
                  />
                  <input
                    type="email"
                    name="emailFrom"
                    defaultValue={i.email.fromAddress}
                    placeholder="Sender address"
                    className={adminInput}
                  />
                </div>

                <div className="rounded-xl border border-border p-3.5 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <strong className="text-sm">WhatsApp Storefront Shortcut</strong>
                    <span className="text-muted-foreground font-semibold">Optional Chat Only</span>
                  </div>
                  <p className="text-muted-foreground">
                    Optional direct chat shortcut on storefront contact links. Mandatory customer
                    notifications and OTPs never depend on SMS or WhatsApp.
                  </p>
                  <label className="inline-flex items-center gap-2">
                    <input
                      type="checkbox"
                      name="whatsappEnabled"
                      defaultChecked={i.whatsapp.enabled}
                    />{" "}
                    Show optional WhatsApp contact shortcut
                  </label>
                </div>

                <div className="rounded-xl border border-border p-3.5 space-y-2.5">
                  <strong className="text-sm">Maps &amp; Location</strong>
                  <p className="text-muted-foreground">{i.maps.statusNote}</p>
                  <input
                    type="url"
                    name="mapsSearchUrl"
                    defaultValue={i.maps.searchUrl}
                    placeholder="Google Maps search link"
                    className={adminInput}
                  />
                  <input
                    type="url"
                    name="mapsEmbedUrl"
                    defaultValue={i.maps.embedUrl}
                    placeholder="Google Maps embed URL (optional)"
                    className={adminInput}
                  />
                </div>

                <div className="rounded-xl border border-border p-3.5 space-y-2.5">
                  <strong className="text-sm">Website Analytics</strong>
                  <p className="text-muted-foreground">{i.analytics.statusNote}</p>
                  <label className="inline-flex items-center gap-2">
                    <input
                      type="checkbox"
                      name="analyticsEnabled"
                      defaultChecked={i.analytics.enabled}
                    />{" "}
                    Enable analytics
                  </label>
                  <input
                    name="analyticsProvider"
                    defaultValue={i.analytics.provider}
                    placeholder="Provider (e.g. Plausible / GA4)"
                    className={adminInput}
                  />
                  <input
                    name="analyticsId"
                    defaultValue={i.analytics.measurementId}
                    placeholder="Measurement ID"
                    className={adminInput}
                  />
                </div>
              </div>
            </div>
          </AdminExpandable>

          <button type="submit" disabled={busy} className={`${adminBtnPrimary} w-full sm:w-auto`}>
            {busy ? "Saving…" : "Save Business Details"}
          </button>
        </form>
      </div>
    );
  }

  // 3. NOTIFICATIONS INBOX, SENT ALERTS & ACTIVITY LOGS
  const notificationLogs = auditData?.notificationLogs ?? [];
  const auditLogs = auditData?.auditLogs ?? [];
  const loginHistory = auditData?.loginHistory ?? [];

  const unseenAlertsCount = countUnseenByTimestamp(
    notificationLogs.map((n) => n.createdAt),
    auditSeen.alerts,
  );
  const unseenActivityCount = countUnseenByTimestamp(
    auditLogs.map((a) => a.created_at),
    auditSeen.activity,
  );
  const unseenLoginsCount = countUnseenByTimestamp(
    loginHistory.map((l) => l.created_at),
    auditSeen.logins,
  );

  async function handleMarkAllRead() {
    setBusy(true);
    const res = await markNotificationsReadFn();
    setBusy(false);
    if (res.ok) {
      setInboxData((prev) => ({
        notifications: prev.notifications.map((n) => ({ ...n, is_read: 1 })),
        unreadNotifications: 0,
      }));
      onNotificationsRead?.();
      setNotice({ type: "success", text: "All notifications marked as read." });
    } else {
      setNotice({ type: "error", text: res.message });
    }
  }

  return (
    <div className="space-y-3">
      {notice && (
        <AdminAlert type={notice.type} message={notice.text} onDismiss={() => setNotice(null)} />
      )}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <AdminSegmentedTabs
          active={auditTab}
          variant="chips"
          onChange={setAuditTab}
          ariaLabel="Notifications and activity"
          tabs={[
            {
              key: "inbox",
              label: "Inbox",
              count: inboxData.unreadNotifications,
              highlight: inboxData.unreadNotifications > 0,
            },
            ...(canAudit
              ? [
                  {
                    key: "alerts" as const,
                    label: "Sent Alerts",
                    count: unseenAlertsCount,
                    highlight: unseenAlertsCount > 0,
                  },
                  {
                    key: "activity" as const,
                    label: "Activity",
                    count: unseenActivityCount,
                    highlight: unseenActivityCount > 0,
                  },
                  {
                    key: "logins" as const,
                    label: "Sign-Ins",
                    count: unseenLoginsCount,
                    highlight: unseenLoginsCount > 0,
                  },
                ]
              : []),
          ]}
        />

        {auditTab === "inbox" && inboxData.unreadNotifications > 0 && (
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleMarkAllRead()}
            className={adminBtnCompact}
          >
            <CheckCheck className="h-3.5 w-3.5 text-primary" /> Mark all read
          </button>
        )}
      </div>

      {auditTab === "inbox" && (
        <div className="space-y-2.5">
          {inboxData.notifications.length === 0 ? (
            <AdminEmpty
              icon={<Bell className="h-5 w-5" />}
              title="No notifications yet"
              description="New enquiries, orders, and buyer updates will appear here."
            />
          ) : (
            <div className="divide-y divide-border/70 overflow-hidden rounded-2xl border border-border bg-card">
              {inboxData.notifications.map((n) => {
                const isUnread = !n.is_read;
                const canJump =
                  Boolean(onNavigateEntity) &&
                  (n.entity_type === "order" || n.entity_type === "enquiry") &&
                  Boolean(n.entity_id);
                return (
                  <button
                    key={n.id}
                    type="button"
                    disabled={!canJump}
                    onClick={() => {
                      if (canJump && onNavigateEntity) {
                        onNavigateEntity(n.entity_type, n.entity_id);
                      }
                    }}
                    className={`flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left transition ${
                      canJump
                        ? "hover:bg-white/[0.03] active:bg-white/[0.05] cursor-pointer"
                        : "cursor-default"
                    } ${isUnread ? "bg-primary/[0.05]" : ""}`}
                  >
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex items-center gap-2">
                        {isUnread && <span className="h-2 w-2 shrink-0 rounded-full bg-primary" />}
                        <p className="truncate text-[14px] font-semibold text-foreground">
                          {cleanAlertText(n.title)}
                        </p>
                      </div>
                      {n.body && (
                        <p className="text-[13px] text-muted-foreground line-clamp-2">
                          {cleanAlertText(n.body)}
                        </p>
                      )}
                      <p className="text-xs text-muted-foreground/80">
                        {formatDateIN(n.created_at)}
                      </p>
                    </div>
                    {canJump && <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {auditTab === "alerts" && canAudit && (
        <div className="space-y-3">
          {notificationLogs.length === 0 ? (
            <div className="admin-card rounded-2xl p-6 text-center text-sm text-muted-foreground">
              No outbound customer notifications logged yet.
            </div>
          ) : (
            <>
              <div className="space-y-2.5 lg:hidden">
                {notificationLogs.map((n) => (
                  <div key={n.id} className="admin-card rounded-2xl p-4 space-y-1.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-foreground">
                          {humanizeActionLabel(n.eventType)}
                        </p>
                        <p className="text-[13px] text-muted-foreground">
                          {n.channel.toUpperCase()} · {n.recipient || "—"}
                        </p>
                      </div>
                      <span
                        className={`shrink-0 rounded-full border px-2.5 py-0.5 text-xs font-medium ${
                          n.status === "sent"
                            ? "border-emerald-500/30 bg-emerald-500/15 text-emerald-300"
                            : n.status === "failed"
                              ? "border-rose-500/30 bg-rose-500/15 text-rose-300"
                              : "border-amber-500/30 bg-amber-500/15 text-amber-300"
                        }`}
                      >
                        {n.status === "sent" ? "Sent" : n.status === "failed" ? "Failed" : "Queued"}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                      <span className="truncate">{n.errorMessage || n.providerName || "—"}</span>
                      <span className="shrink-0">{formatDateIN(n.createdAt)}</span>
                    </div>
                  </div>
                ))}
              </div>

              <div className="hidden lg:block overflow-hidden rounded-2xl border border-border bg-card">
                <div className="overflow-x-auto max-h-[520px] overflow-y-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-border bg-secondary/40 text-[11px] uppercase text-muted-foreground">
                      <tr>
                        <th className="px-4 py-3">Event</th>
                        <th className="px-4 py-3">Channel</th>
                        <th className="px-4 py-3">Recipient</th>
                        <th className="px-4 py-3">Status</th>
                        <th className="px-4 py-3">Note / Provider</th>
                        <th className="px-4 py-3 text-right">Date</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {notificationLogs.map((n) => (
                        <tr key={n.id}>
                          <td className="px-4 py-3 font-medium text-foreground">
                            {humanizeActionLabel(n.eventType)}
                          </td>
                          <td className="px-4 py-3 uppercase text-muted-foreground">{n.channel}</td>
                          <td className="px-4 py-3 font-mono text-[11px]">{n.recipient || "—"}</td>
                          <td className="px-4 py-3">
                            <span
                              className={`rounded-full border px-2 py-0.5 text-[11px] font-medium ${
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
                                  : "Queued"}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-muted-foreground max-w-xs truncate">
                            {n.errorMessage || n.providerName || "—"}
                          </td>
                          <td className="px-4 py-3 text-right text-muted-foreground whitespace-nowrap">
                            {formatDateIN(n.createdAt)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {auditTab === "activity" && canAudit && (
        <div className="rounded-2xl border border-border bg-card p-4 sm:p-5">
          <div className="divide-y divide-border/70 max-h-[520px] overflow-y-auto text-[13px]">
            {auditLogs.length === 0 ? (
              <p className="py-6 text-center text-muted-foreground">No activity recorded yet.</p>
            ) : (
              auditLogs.map((log) => (
                <div key={log.id} className="py-3">
                  <p className="font-semibold text-foreground">
                    {humanizeActionLabel(log.action)}{" "}
                    <span className="font-normal text-muted-foreground">({log.entity_type})</span>
                  </p>
                  <p className="text-muted-foreground mt-0.5 text-xs break-all sm:break-normal">
                    {log.actor_email} · {formatDateIN(log.created_at)}
                  </p>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {auditTab === "logins" && canAudit && (
        <div className="rounded-2xl border border-border bg-card p-4 sm:p-5">
          <div className="divide-y divide-border/70 max-h-[520px] overflow-y-auto text-[13px]">
            {loginHistory.length === 0 ? (
              <p className="py-6 text-center text-muted-foreground">
                No sign-in attempts logged yet.
              </p>
            ) : (
              loginHistory.map((h) => (
                <div key={h.id} className="flex flex-wrap items-start justify-between gap-2 py-3">
                  <div className="flex min-w-0 items-start gap-2.5">
                    {h.succeeded ? (
                      <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0 mt-0.5" />
                    ) : (
                      <XCircle className="h-4 w-4 text-rose-400 shrink-0 mt-0.5" />
                    )}
                    <div className="min-w-0">
                      <p className="font-semibold text-foreground break-all">{h.email}</p>
                      <p className="text-xs text-muted-foreground">{h.reason}</p>
                    </div>
                  </div>
                  <span className="text-xs text-muted-foreground whitespace-nowrap">
                    {formatDateIN(h.created_at)}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
