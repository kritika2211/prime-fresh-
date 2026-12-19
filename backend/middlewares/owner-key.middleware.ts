import { createHash, timingSafeEqual } from "node:crypto";
import {
  clearSession,
  getCookie,
  useSession,
  setResponseHeader,
} from "@tanstack/react-start/server";
import { getServerEnv } from "@backend/config/env.server";

const cookieName = "prime-fresh-staff";

function accessKey() {
  const key = getServerEnv("ADMIN_ACCESS_KEY");
  return key && key.length >= 32 ? key : undefined;
}

function config(key: string) {
  return {
    password: createHash("sha256").update("prime-fresh/session/v1:").update(key).digest("hex"),
    name: cookieName,
    maxAge: 8 * 60 * 60,
    sessionHeader: false as const,
    cookie: {
      httpOnly: true,
      secure: !import.meta.env.DEV,
      sameSite: "strict" as const,
      path: "/",
    },
  };
}

export async function staffAccess() {
  setResponseHeader("Cache-Control", "private, no-store");
  const key = accessKey();
  if (!key) return "unconfigured" as const;
  if (!getCookie(cookieName)) return "locked" as const;
  // useSession is a server helper, not a React hook.
  // eslint-disable-next-line react-hooks/rules-of-hooks
  const session = await useSession<{ staff: boolean }>(config(key));
  return session.data.staff === true ? ("staff" as const) : ("locked" as const);
}

export async function signIn(keyInput: string) {
  setResponseHeader("Cache-Control", "private, no-store");
  const key = accessKey();
  if (!key) return false;
  const digest = (value: string) => createHash("sha256").update(value).digest();
  if (!timingSafeEqual(digest(keyInput), digest(key))) return false;
  // useSession is a server helper, not a React hook.
  // eslint-disable-next-line react-hooks/rules-of-hooks
  const session = await useSession<{ staff: boolean }>(config(key));
  await session.update({ staff: true });
  return true;
}

export async function signOut() {
  setResponseHeader("Cache-Control", "private, no-store");
  const key = accessKey();
  if (key) await clearSession(config(key));
}
