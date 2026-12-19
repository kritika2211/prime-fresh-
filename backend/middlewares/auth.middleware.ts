import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import {
  deleteCookie,
  getCookie,
  setCookie,
  setResponseHeader,
} from "@tanstack/react-start/server";
import { withB2BDb } from "@backend/config/database.server";
import { getServerEnv, isProductionRuntime } from "@backend/config/env.server";
import type { DbClient } from "@backend/config/sqlite-driver.server";
import {
  getSupabaseConfigErrorMessage,
  isSupabaseConfigured,
} from "@backend/config/supabase.server";
import {
  sbBootstrapSuperAdmin,
  sbGetProfileCount,
  sbGetStaffByToken,
  sbRecordOwnerKeyLogin,
  sbSignInStaff,
  sbSignOutStaff,
} from "@backend/services/supabase-auth.server";
import { ALL_PERMISSIONS, hasPermission, type PermissionCode } from "@backend/middlewares/rbac";
import type { StaffPrincipal } from "@backend/models/types";

const derive = promisify(scrypt);
const SESSION_COOKIE = "pf_admin_session";
const SESSION_TTL_MS = 8 * 60 * 60 * 1000;
const RATE_WINDOW_MS = 15 * 60 * 1000;

function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function cookieOptions() {
  return {
    httpOnly: true,
    sameSite: "strict" as const,
    secure: !import.meta.env.DEV,
    path: "/",
  };
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16).toString("hex");
  const key = (await derive(password, salt, 64)) as Buffer;
  return `${salt}.${key.toString("hex")}`;
}

export async function verifyPassword(password: string, storedHash: string): Promise<boolean> {
  const [salt, hashHex] = (storedHash || `${"0".repeat(32)}.${"0".repeat(128)}`).split(".");
  if (!salt || !hashHex) return false;
  const candidate = (await derive(password, salt, 64)) as Buffer;
  const expected = Buffer.from(hashHex, "hex");
  if (candidate.length !== expected.length) return false;
  return timingSafeEqual(candidate, expected);
}

async function checkRateLimit(db: DbClient, bucketKey: string, maxAttempts: number) {
  const now = Date.now();
  await db.run("DELETE FROM login_limits WHERE expires_at <= ?", [now]);
  for (const [bucket, limit] of [
    [sha256(bucketKey), maxAttempts],
    ["global_auth", 300],
  ] as const) {
    const row = await db.get<{ attempts: number }>(
      "SELECT attempts FROM login_limits WHERE bucket = ?",
      [bucket],
    );
    if (Number(row?.attempts ?? 0) >= limit) {
      throw new Error("Too many sign-in attempts. Please wait 15 minutes and try again.");
    }
    await db.run(
      "INSERT INTO login_limits (bucket, attempts, expires_at) VALUES (?, 1, ?) ON CONFLICT(bucket) DO UPDATE SET attempts = attempts + 1",
      [bucket, now + RATE_WINDOW_MS],
    );
  }
}

export async function recordAuditLog(
  db: DbClient,
  actor: { id?: string | null; email: string },
  action: string,
  entityType: string,
  entityId = "",
  details: Record<string, unknown> = {},
) {
  await db.run(
    "INSERT INTO audit_logs (id, actor_id, actor_email, action, entity_type, entity_id, details_json) VALUES (?, ?, ?, ?, ?, ?, ?)",
    [
      crypto.randomUUID(),
      actor.id && actor.id !== "owner-key" ? actor.id : null,
      actor.email,
      action,
      entityType,
      entityId,
      JSON.stringify(details),
    ],
  );
}

export async function authStatus() {
  setResponseHeader("Cache-Control", "private, no-store");
  const ownerKey = getServerEnv("ADMIN_ACCESS_KEY");
  const ownerKeyConfigured = Boolean(ownerKey && ownerKey.length >= 32);
  if (!isSupabaseConfigured() && isProductionRuntime()) {
    return {
      authenticated: false,
      principal: null,
      needsBootstrap: false,
      needsSetupKey: false,
      ownerKeyEnabled: ownerKeyConfigured,
      configError: getSupabaseConfigErrorMessage(),
    };
  }
  const profileCount = isSupabaseConfigured()
    ? await sbGetProfileCount()
    : await withB2BDb(async (db) => {
        const row = await db.get<{ n: number }>("SELECT COUNT(*) AS n FROM profiles");
        return Number(row?.n ?? 0);
      });
  const principal = await getCurrentStaffPrincipal();
  return {
    authenticated: Boolean(principal),
    principal,
    needsBootstrap: profileCount === 0,
    needsSetupKey: profileCount === 0 && isProductionRuntime(),
    ownerKeyEnabled: ownerKeyConfigured,
    configError: "",
  };
}

/** Without this, whoever reaches /admin first on a fresh deployment owns it. */
function assertSetupKey(setupKey: string) {
  const configured = getServerEnv("ADMIN_ACCESS_KEY");
  if (!configured || configured.length < 32) {
    throw new Error(
      "Set the ADMIN_ACCESS_KEY secret (32+ characters) before creating the first administrator.",
    );
  }
  if (!timingSafeEqual(Buffer.from(sha256(setupKey)), Buffer.from(sha256(configured)))) {
    throw new Error("Setup key was not accepted.");
  }
}

export async function bootstrapSuperAdmin(input: {
  fullName: string;
  email: string;
  phone: string;
  password: string;
  setupKey?: string;
}) {
  if (isProductionRuntime()) assertSetupKey(input.setupKey ?? "");
  if (isSupabaseConfigured()) {
    const res = await sbBootstrapSuperAdmin(input);
    try {
      setCookie(SESSION_COOKIE, res.token, {
        ...cookieOptions(),
        maxAge: Math.floor(SESSION_TTL_MS / 1000),
      });
    } catch {
      // Allowed in unit tests.
    }
    return res;
  }
  if (isProductionRuntime()) {
    throw new Error(getSupabaseConfigErrorMessage());
  }
  const email = input.email.trim().toLowerCase();
  const passwordHash = await hashPassword(input.password);
  const { profileId, token } = await withB2BDb(async (db) => {
    const countRow = await db.get<{ n: number }>("SELECT COUNT(*) AS n FROM profiles");
    if (Number(countRow?.n ?? 0) > 0) {
      throw new Error("Initial administrator setup has already been completed.");
    }
    const role = await db.get<{ id: string }>("SELECT id FROM roles WHERE name = 'Super Admin'");
    if (!role) throw new Error("Super Admin role missing.");
    const id = crypto.randomUUID();
    await db.run(
      "INSERT INTO profiles (id, email, full_name, phone, role_id, password_hash, is_active, last_login_at) VALUES (?, ?, ?, ?, ?, ?, 1, CURRENT_TIMESTAMP)",
      [id, email, input.fullName.trim(), input.phone.trim(), role.id, passwordHash],
    );
    const rawToken = randomBytes(32).toString("hex");
    await db.run(
      "INSERT INTO staff_sessions (token_hash, profile_id, expires_at) VALUES (?, ?, ?)",
      [sha256(rawToken), id, Date.now() + SESSION_TTL_MS],
    );
    await db.run(
      "INSERT INTO login_history (id, profile_id, email, succeeded, reason) VALUES (?, ?, ?, 1, 'Initial Super Admin setup')",
      [crypto.randomUUID(), id, email],
    );
    await recordAuditLog(db, { id, email }, "bootstrap_super_admin", "profile", id, {
      fullName: input.fullName.trim(),
    });
    return { profileId: id, token: rawToken };
  });

  try {
    setCookie(SESSION_COOKIE, token, {
      ...cookieOptions(),
      maxAge: Math.floor(SESSION_TTL_MS / 1000),
    });
  } catch {
    // Allowed in unit tests where HTTP request context is absent.
  }
  return { profileId, token };
}

export async function signInStaff(input: { email: string; password: string }) {
  if (isSupabaseConfigured()) {
    const res = await sbSignInStaff(input);
    try {
      setCookie(SESSION_COOKIE, res.token, {
        ...cookieOptions(),
        maxAge: Math.floor(SESSION_TTL_MS / 1000),
      });
    } catch {
      // Allowed in unit tests.
    }
    return res;
  }
  if (isProductionRuntime()) {
    throw new Error(getSupabaseConfigErrorMessage());
  }
  const email = input.email.trim().toLowerCase();
  const outcome = await withB2BDb(async (db) => {
    await checkRateLimit(db, `staff:${email}`, 12);
    const row = await db.get<{
      id: string;
      email: string;
      full_name: string;
      role_id: string;
      role_name: string;
      password_hash: string;
      is_active: number;
    }>(
      `SELECT p.id, p.email, p.full_name, p.role_id, r.name AS role_name, p.password_hash, p.is_active
       FROM profiles p JOIN roles r ON r.id = p.role_id WHERE p.email = ?`,
      [email],
    );
    const valid = await verifyPassword(input.password, row?.password_hash ?? "");
    if (!row || !valid || !row.is_active) {
      await db.run(
        "INSERT INTO login_history (id, profile_id, email, succeeded, reason) VALUES (?, ?, ?, 0, ?)",
        [
          crypto.randomUUID(),
          row?.id ?? null,
          email,
          !row ? "Unknown account" : !row.is_active ? "Account disabled" : "Invalid password",
        ],
      );
      return { ok: false as const, error: "Invalid email or password." };
    }
    const rawToken = randomBytes(32).toString("hex");
    await db.run("DELETE FROM staff_sessions WHERE expires_at <= ?", [Date.now()]);
    await db.run(
      "INSERT INTO staff_sessions (token_hash, profile_id, expires_at) VALUES (?, ?, ?)",
      [sha256(rawToken), row.id, Date.now() + SESSION_TTL_MS],
    );
    await db.run("UPDATE profiles SET last_login_at = CURRENT_TIMESTAMP WHERE id = ?", [row.id]);
    await db.run(
      "INSERT INTO login_history (id, profile_id, email, succeeded, reason) VALUES (?, ?, ?, 1, 'Password sign-in')",
      [crypto.randomUUID(), row.id, row.email],
    );
    await recordAuditLog(db, { id: row.id, email: row.email }, "staff_login", "session", row.id);

    const perms = await db.all<{ code: PermissionCode }>(
      `SELECT perm.code FROM role_permissions rp
       JOIN permissions perm ON perm.id = rp.permission_id WHERE rp.role_id = ?`,
      [row.role_id],
    );
    return {
      ok: true as const,
      token: rawToken,
      principal: {
        id: row.id,
        email: row.email,
        fullName: row.full_name,
        roleId: row.role_id,
        roleName: row.role_name,
        permissions: perms.map((p) => p.code),
      } satisfies StaffPrincipal,
    };
  });

  if (!outcome.ok) {
    throw new Error(outcome.error);
  }

  try {
    setCookie(SESSION_COOKIE, outcome.token, {
      ...cookieOptions(),
      maxAge: Math.floor(SESSION_TTL_MS / 1000),
    });
  } catch {
    // Allowed in unit tests.
  }
  return { token: outcome.token, principal: outcome.principal };
}

export async function signInWithOwnerKey(accessKey: string) {
  if (!isSupabaseConfigured() && isProductionRuntime()) {
    throw new Error(getSupabaseConfigErrorMessage());
  }
  const configured = getServerEnv("ADMIN_ACCESS_KEY");
  if (!configured || configured.length < 32) {
    throw new Error("Owner access key sign-in is not configured.");
  }
  const match = timingSafeEqual(
    createHash("sha256").update(accessKey).digest(),
    createHash("sha256").update(configured).digest(),
  );
  if (!match) {
    if (isSupabaseConfigured()) {
      await sbRecordOwnerKeyLogin(false, "Invalid owner key");
    } else {
      await withB2BDb(async (db) => {
        await db.run(
          "INSERT INTO login_history (id, profile_id, email, succeeded, reason) VALUES (?, NULL, 'owner-key', 0, 'Invalid owner key')",
          [crypto.randomUUID()],
        );
      });
    }
    throw new Error("Access key was not accepted.");
  }
  const { signIn } = await import("@backend/middlewares/owner-key.middleware");
  await signIn(accessKey);
  if (isSupabaseConfigured()) {
    await sbRecordOwnerKeyLogin(true, "Owner access key sign-in");
  } else {
    await withB2BDb(async (db) => {
      await db.run(
        "INSERT INTO login_history (id, profile_id, email, succeeded, reason) VALUES (?, NULL, 'owner-key', 1, 'Owner access key sign-in')",
        [crypto.randomUUID()],
      );
      await recordAuditLog(db, { id: null, email: "owner-key" }, "owner_key_login", "session", "");
    });
  }
}

export async function signOutStaff(explicitToken?: string) {
  let token = explicitToken;
  if (!token) {
    try {
      token = getCookie(SESSION_COOKIE);
    } catch {
      token = undefined;
    }
  }
  if (token) {
    if (isSupabaseConfigured()) {
      await sbSignOutStaff(token);
    } else if (!isProductionRuntime()) {
      await withB2BDb(async (db) => {
        await db.run("DELETE FROM staff_sessions WHERE token_hash = ?", [sha256(token!)]);
      });
    }
  }
  try {
    deleteCookie(SESSION_COOKIE, cookieOptions());
    const { signOut } = await import("@backend/middlewares/owner-key.middleware");
    await signOut();
  } catch {
    // Allowed in unit tests.
  }
}

export async function getStaffByToken(token: string | undefined): Promise<StaffPrincipal | null> {
  if (!token || !/^[0-9a-f]{64}$/.test(token)) return null;
  if (isSupabaseConfigured()) return sbGetStaffByToken(token);
  if (isProductionRuntime()) return null;
  return withB2BDb(async (db) => {
    const row = await db.get<{
      id: string;
      email: string;
      full_name: string;
      role_id: string;
      role_name: string;
    }>(
      `SELECT p.id, p.email, p.full_name, p.role_id, r.name AS role_name
       FROM staff_sessions s
       JOIN profiles p ON p.id = s.profile_id
       JOIN roles r ON r.id = p.role_id
       WHERE s.token_hash = ? AND p.is_active = 1 AND s.expires_at > ?`,
      [sha256(token), Date.now()],
    );
    if (!row) return null;
    const perms = await db.all<{ code: PermissionCode }>(
      `SELECT perm.code FROM role_permissions rp
       JOIN permissions perm ON perm.id = rp.permission_id WHERE rp.role_id = ?`,
      [row.role_id],
    );
    return {
      id: row.id,
      email: row.email,
      fullName: row.full_name,
      roleId: row.role_id,
      roleName: row.role_name,
      permissions: perms.map((p) => p.code),
    };
  });
}

export async function getCurrentStaffPrincipal(): Promise<StaffPrincipal | null> {
  let token: string | undefined;
  try {
    setResponseHeader("Cache-Control", "private, no-store");
    token = getCookie(SESSION_COOKIE);
  } catch {
    token = undefined;
  }
  const byCookie = await getStaffByToken(token);
  if (byCookie) return byCookie;

  try {
    const { staffAccess } = await import("@backend/middlewares/owner-key.middleware");
    if ((await staffAccess()) === "staff") {
      return {
        id: "owner-key",
        email: "owner-key",
        fullName: "Site Owner",
        roleId: "owner-key",
        roleName: "Super Admin",
        permissions: ALL_PERMISSIONS.map((p) => p.code),
        isOwnerKey: true,
      };
    }
  } catch {
    // Ignore when outside HTTP context.
  }
  return null;
}

export async function requireStaff(
  permission?: PermissionCode,
  overridePrincipal?: StaffPrincipal,
): Promise<StaffPrincipal> {
  const principal = overridePrincipal ?? (await getCurrentStaffPrincipal());
  if (!principal) {
    throw new Error("Authentication required. Please sign in.");
  }
  if (permission && !hasPermission(principal.permissions, permission)) {
    throw new Error("You do not have permission to perform this action.");
  }
  return principal;
}
