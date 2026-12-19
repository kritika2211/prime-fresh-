import { createHash, randomBytes } from "node:crypto";
import { getSupabaseAdmin, getSupabaseAuthClient } from "@backend/config/supabase.server";
import type { PermissionCode } from "@backend/middlewares/rbac";
import type { StaffPrincipal } from "@backend/models/types";

const SESSION_TTL_MS = 8 * 60 * 60 * 1000;

function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

export async function sbRecordAuditLog(
  actor: { id?: string | null; email: string },
  action: string,
  entityType: string,
  entityId = "",
  details: Record<string, unknown> = {},
) {
  const sb = getSupabaseAdmin();
  await sb.from("audit_logs").insert({
    actor_id: actor.id && actor.id !== "owner-key" ? actor.id : null,
    actor_email: actor.email,
    action,
    entity_type: entityType,
    entity_id: entityId,
    details_json: details,
  });
}

async function loadRolePermissions(roleId: string): Promise<PermissionCode[]> {
  const sb = getSupabaseAdmin();
  const { data } = await sb
    .from("role_permissions")
    .select("permissions(code)")
    .eq("role_id", roleId);
  const codes: PermissionCode[] = [];
  for (const row of (data ?? []) as unknown as {
    permissions?: { code?: string } | { code?: string }[];
  }[]) {
    const p = Array.isArray(row.permissions) ? row.permissions[0] : row.permissions;
    if (p?.code) codes.push(p.code as PermissionCode);
  }
  return codes;
}

export async function sbGetProfileCount(): Promise<number> {
  const sb = getSupabaseAdmin();
  const { count, error } = await sb.from("profiles").select("id", { count: "exact", head: true });
  if (error) throw new Error(`Supabase profiles check failed: ${error.message}`);
  return count ?? 0;
}

export async function sbBootstrapSuperAdmin(input: {
  fullName: string;
  email: string;
  phone: string;
  password: string;
}) {
  const sb = getSupabaseAdmin();
  const email = input.email.trim().toLowerCase();

  const count = await sbGetProfileCount();
  if (count > 0) {
    throw new Error("Initial administrator setup has already been completed.");
  }

  const { data: role, error: roleErr } = await sb
    .from("roles")
    .select("id, name")
    .eq("name", "Super Admin")
    .single();
  if (roleErr || !role) {
    throw new Error("Super Admin role not found. Please run SQL migrations 001–003 first.");
  }

  // Create real Supabase Auth user
  const { data: createdAuth, error: authErr } = await sb.auth.admin.createUser({
    email,
    password: input.password,
    email_confirm: true,
    user_metadata: { full_name: input.fullName.trim(), role: "Super Admin" },
  });
  if (authErr || !createdAuth.user) {
    throw new Error(authErr?.message || "Failed to create Supabase Auth user.");
  }

  const { data: profile, error: profErr } = await sb
    .from("profiles")
    .insert({
      auth_user_id: createdAuth.user.id,
      email,
      full_name: input.fullName.trim(),
      phone: input.phone.trim(),
      role_id: role.id,
      password_hash: "supabase-auth-managed",
      is_active: true,
      last_login_at: new Date().toISOString(),
    })
    .select("id")
    .single();

  if (profErr || !profile) {
    // Clean up auth user if profile insert failed
    await sb.auth.admin.deleteUser(createdAuth.user.id);
    throw new Error(profErr?.message || "Failed to create administrator profile.");
  }

  const rawToken = randomBytes(32).toString("hex");
  await sb.from("staff_sessions").insert({
    token_hash: sha256(rawToken),
    profile_id: profile.id,
    expires_at: new Date(Date.now() + SESSION_TTL_MS).toISOString(),
  });

  await sb.from("login_history").insert({
    profile_id: profile.id,
    email,
    succeeded: true,
    reason: "Initial Super Admin setup (Supabase Auth)",
  });

  await sbRecordAuditLog(
    { id: profile.id, email },
    "bootstrap_super_admin",
    "profile",
    profile.id,
    {
      fullName: input.fullName.trim(),
    },
  );

  return { profileId: profile.id as string, token: rawToken };
}

export async function sbSignInStaff(input: { email: string; password: string }) {
  const sb = getSupabaseAdmin();
  const authClient = getSupabaseAuthClient();
  const email = input.email.trim().toLowerCase();

  // Persistent DB-backed rate limit across all Cloudflare Worker isolates (10 failed attempts / 15 min)
  const windowStartIso = new Date(Date.now() - 15 * 60 * 1000).toISOString();
  const { count: recentFailures } = await sb
    .from("login_history")
    .select("id", { count: "exact", head: true })
    .eq("email", email)
    .eq("succeeded", false)
    .gte("created_at", windowStartIso);
  if ((recentFailures ?? 0) >= 10) {
    throw new Error("Too many sign-in attempts. Please wait 15 minutes and try again.");
  }

  const { data: authData, error: authErr } = await authClient.auth.signInWithPassword({
    email,
    password: input.password,
  });

  if (authErr || !authData.user) {
    await sb.from("login_history").insert({
      profile_id: null,
      email,
      succeeded: false,
      reason: authErr?.message || "Invalid email or password",
    });
    throw new Error("Invalid email or password.");
  }

  // Safe parameterized lookups (no raw PostgREST .or() string interpolation)
  let { data: profile, error: profErr } = await sb
    .from("profiles")
    .select("id, email, full_name, role_id, is_active, auth_user_id, roles(name)")
    .eq("auth_user_id", authData.user.id)
    .limit(1)
    .maybeSingle();

  if (!profErr && !profile) {
    const byEmail = await sb
      .from("profiles")
      .select("id, email, full_name, role_id, is_active, auth_user_id, roles(name)")
      .eq("email", email)
      .limit(1)
      .maybeSingle();
    profile = byEmail.data;
    profErr = byEmail.error;
  }

  if (profErr || !profile || !profile.is_active) {
    await sb.from("login_history").insert({
      profile_id: profile?.id ?? null,
      email,
      succeeded: false,
      reason: !profile ? "No staff profile linked" : "Account disabled",
    });
    throw new Error("Invalid email or password.");
  }

  if (!profile.auth_user_id) {
    await sb.from("profiles").update({ auth_user_id: authData.user.id }).eq("id", profile.id);
  }

  const rawToken = randomBytes(32).toString("hex");
  await sb.from("staff_sessions").delete().lte("expires_at", new Date().toISOString());
  await sb.from("staff_sessions").insert({
    token_hash: sha256(rawToken),
    profile_id: profile.id,
    expires_at: new Date(Date.now() + SESSION_TTL_MS).toISOString(),
  });

  await sb
    .from("profiles")
    .update({ last_login_at: new Date().toISOString() })
    .eq("id", profile.id);

  await sb.from("login_history").insert({
    profile_id: profile.id,
    email: profile.email,
    succeeded: true,
    reason: "Supabase Auth sign-in",
  });

  await sbRecordAuditLog(
    { id: profile.id, email: profile.email },
    "staff_login",
    "session",
    profile.id,
  );

  const permissions = await loadRolePermissions(profile.role_id);
  const roleRel = profile.roles as unknown as { name?: string } | { name?: string }[] | null;
  const roleName = (Array.isArray(roleRel) ? roleRel[0]?.name : roleRel?.name) ?? "Staff";

  const principal: StaffPrincipal = {
    id: profile.id,
    email: profile.email,
    fullName: profile.full_name,
    roleId: profile.role_id,
    roleName,
    permissions,
  };

  return { token: rawToken, principal };
}

export async function sbGetStaffByToken(token: string | undefined): Promise<StaffPrincipal | null> {
  if (!token || !/^[0-9a-f]{64}$/.test(token)) return null;
  const sb = getSupabaseAdmin();
  const { data: session } = await sb
    .from("staff_sessions")
    .select("profile_id, expires_at")
    .eq("token_hash", sha256(token))
    .gt("expires_at", new Date().toISOString())
    .maybeSingle();

  if (!session) return null;

  const { data: profile } = await sb
    .from("profiles")
    .select("id, email, full_name, role_id, is_active, roles(name)")
    .eq("id", session.profile_id)
    .eq("is_active", true)
    .maybeSingle();

  if (!profile) return null;
  const permissions = await loadRolePermissions(profile.role_id);
  const roleRel = profile.roles as unknown as { name?: string } | { name?: string }[] | null;
  const roleName = (Array.isArray(roleRel) ? roleRel[0]?.name : roleRel?.name) ?? "Staff";

  return {
    id: profile.id,
    email: profile.email,
    fullName: profile.full_name,
    roleId: profile.role_id,
    roleName,
    permissions,
  };
}

export async function sbSignOutStaff(token: string) {
  const sb = getSupabaseAdmin();
  await sb.from("staff_sessions").delete().eq("token_hash", sha256(token));
}

export async function sbRecordOwnerKeyLogin(succeeded: boolean, reason: string) {
  const sb = getSupabaseAdmin();
  await sb.from("login_history").insert({
    profile_id: null,
    email: "owner-key",
    succeeded,
    reason,
  });
  if (succeeded) {
    await sbRecordAuditLog({ id: null, email: "owner-key" }, "owner_key_login", "session", "");
  }
}
