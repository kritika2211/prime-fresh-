import { useState, type FormEvent } from "react";
import { Eye, EyeOff, KeyRound, Lock, ShieldCheck, UserPlus } from "lucide-react";
import { ownerKeySignIn, setupInitialSuperAdmin, staffSignIn } from "@backend/routes/admin.routes";
import { AdminAlert, adminBtnPrimary, adminInput } from "./admin-ui";

export function AdminAuthScreen({
  needsBootstrap,
  needsSetupKey,
  ownerKeyEnabled,
  configError = "",
  onSuccess,
}: {
  needsBootstrap: boolean;
  needsSetupKey?: boolean | undefined;
  ownerKeyEnabled: boolean;
  configError?: string;
  onSuccess: () => void;
}) {
  const [mode, setMode] = useState<"staff" | "owner">("staff");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [showAccessKey, setShowAccessKey] = useState(false);

  async function handleBootstrap(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError("");
    const fd = new FormData(e.currentTarget);
    const password = String(fd.get("password") ?? "");
    const confirm = String(fd.get("confirmPassword") ?? "");
    if (password !== confirm) {
      setError("Passwords do not match.");
      return;
    }
    setBusy(true);
    try {
      const res = await setupInitialSuperAdmin({
        data: {
          fullName: String(fd.get("fullName") ?? ""),
          email: String(fd.get("email") ?? ""),
          phone: String(fd.get("phone") ?? ""),
          password,
          setupKey: String(fd.get("setupKey") ?? ""),
        },
      });
      if (!res.ok) {
        setError(res.message);
        return;
      }
      onSuccess();
    } catch {
      setError("Setup failed. Please check your details and try again.");
    } finally {
      setBusy(false);
    }
  }

  async function handleStaffLogin(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError("");
    const fd = new FormData(e.currentTarget);
    setBusy(true);
    try {
      const res = await staffSignIn({
        data: {
          email: String(fd.get("email") ?? ""),
          password: String(fd.get("password") ?? ""),
        },
      });
      if (!res.ok) {
        setError(res.message);
        return;
      }
      onSuccess();
    } catch {
      setError("Sign-in failed. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  async function handleOwnerLogin(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError("");
    const fd = new FormData(e.currentTarget);
    setBusy(true);
    try {
      const res = await ownerKeySignIn({
        data: { key: String(fd.get("accessKey") ?? "") },
      });
      if (!res.ok) {
        setError(res.message);
        return;
      }
      onSuccess();
    } catch {
      setError("Access key sign-in failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="admin-shell flex min-h-screen flex-col items-center justify-center px-3.5 py-6 sm:px-4 sm:py-12">
      <div className="w-full max-w-[410px] space-y-4 sm:space-y-6">
        <div className="text-center">
          <img
            src="/images/emblem.png"
            alt="Prime Fresh Oil Mills"
            className="mx-auto h-10 w-10 sm:h-13 sm:w-13 rounded-full bg-card p-1 sm:p-1.5 ring-1 ring-primary/30 shadow-lg"
          />
          <p className="mt-2.5 sm:mt-4 text-[10px] sm:text-[11px] font-semibold uppercase tracking-[0.22em] text-primary">
            Prime Fresh Oil Mills
          </p>
          <h1 className="mt-1 sm:mt-1.5 text-xl sm:text-2xl font-semibold tracking-tight text-foreground">
            {needsBootstrap ? "Create Owner Account" : "Admin Sign In"}
          </h1>
          <p className="mt-1 sm:mt-1.5 text-[13px] leading-relaxed text-muted-foreground">
            {needsBootstrap
              ? "Create your owner account to manage enquiries, orders, stock, and payments."
              : "Sign in to manage orders, enquiries, stock, and payments."}
          </p>
        </div>

        <div className="admin-card rounded-xl sm:rounded-2xl p-4 sm:p-7">
          {error ? (
            <AdminAlert type="error" message={error} onDismiss={() => setError("")} />
          ) : configError ? (
            <AdminAlert type="error" message={configError} />
          ) : null}

          {needsBootstrap ? (
            <form onSubmit={handleBootstrap} className="space-y-3 sm:space-y-4">
              <div className="rounded-lg border border-primary/20 bg-primary/5 p-2.5 sm:p-3 text-xs text-foreground flex items-start gap-2">
                <UserPlus className="h-4 w-4 shrink-0 text-primary mt-0.5" />
                <span>
                  This setup screen is available only once before the first administrator account is
                  created.
                </span>
              </div>
              {needsSetupKey ? (
                <label className="block text-xs sm:text-sm font-medium">
                  Setup Key (the ADMIN_ACCESS_KEY secret)
                  <input
                    name="setupKey"
                    type="password"
                    required
                    maxLength={512}
                    autoComplete="off"
                    className={`${adminInput} mt-1`}
                  />
                </label>
              ) : null}
              <label className="block text-xs sm:text-sm font-medium">
                Full Name
                <input name="fullName" required maxLength={120} className={`${adminInput} mt-1`} />
              </label>
              <label className="block text-xs sm:text-sm font-medium">
                Admin Email
                <input
                  name="email"
                  type="email"
                  required
                  maxLength={254}
                  autoComplete="email"
                  className={`${adminInput} mt-1`}
                />
              </label>
              <label className="block text-xs sm:text-sm font-medium">
                Phone (optional)
                <input name="phone" type="tel" maxLength={30} className={`${adminInput} mt-1`} />
              </label>
              <label className="block text-xs sm:text-sm font-medium">
                Password (min. 12 characters)
                <div className="relative mt-1">
                  <input
                    name="password"
                    type={showPassword ? "text" : "password"}
                    required
                    minLength={12}
                    maxLength={128}
                    autoComplete="new-password"
                    className={`${adminInput} pr-10`}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? "Hide password" : "Show password"}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-muted-foreground hover:text-foreground cursor-pointer"
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </label>
              <label className="block text-xs sm:text-sm font-medium">
                Confirm Password
                <div className="relative mt-1">
                  <input
                    name="confirmPassword"
                    type={showConfirmPassword ? "text" : "password"}
                    required
                    minLength={12}
                    maxLength={128}
                    autoComplete="new-password"
                    className={`${adminInput} pr-10`}
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirmPassword((v) => !v)}
                    aria-label={
                      showConfirmPassword ? "Hide confirm password" : "Show confirm password"
                    }
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-muted-foreground hover:text-foreground cursor-pointer"
                  >
                    {showConfirmPassword ? (
                      <EyeOff className="h-4 w-4" />
                    ) : (
                      <Eye className="h-4 w-4" />
                    )}
                  </button>
                </div>
              </label>
              <button type="submit" disabled={busy} className={`${adminBtnPrimary} w-full`}>
                <ShieldCheck className="h-4 w-4" />
                {busy ? "Creating Account…" : "Create Owner Account"}
              </button>
            </form>
          ) : (
            <>
              {ownerKeyEnabled && (
                <div className="mb-4 grid grid-cols-2 gap-1 rounded-xl bg-secondary p-1 text-[13px] font-medium">
                  <button
                    type="button"
                    onClick={() => setMode("staff")}
                    className={`min-h-10 rounded-lg py-2 transition cursor-pointer ${
                      mode === "staff"
                        ? "bg-card text-foreground shadow-sm"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    Email &amp; Password
                  </button>
                  <button
                    type="button"
                    onClick={() => setMode("owner")}
                    className={`min-h-10 rounded-lg py-2 transition cursor-pointer ${
                      mode === "owner"
                        ? "bg-card text-foreground shadow-sm"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    Access Key
                  </button>
                </div>
              )}

              {mode === "staff" ? (
                <form onSubmit={handleStaffLogin} className="space-y-3.5 sm:space-y-4">
                  <label className="block text-[13px] font-medium">
                    Email
                    <input
                      name="email"
                      type="email"
                      required
                      autoComplete="email"
                      className={`${adminInput} mt-1.5`}
                    />
                  </label>
                  <label className="block text-[13px] font-medium">
                    Password
                    <div className="relative mt-1.5">
                      <input
                        name="password"
                        type={showPassword ? "text" : "password"}
                        required
                        autoComplete="current-password"
                        className={`${adminInput} pr-11`}
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((v) => !v)}
                        aria-label={showPassword ? "Hide password" : "Show password"}
                        className="absolute right-1.5 top-1/2 -translate-y-1/2 inline-flex h-9 w-9 items-center justify-center rounded-lg text-muted-foreground hover:text-foreground cursor-pointer"
                      >
                        {showPassword ? (
                          <EyeOff className="h-4 w-4" />
                        ) : (
                          <Eye className="h-4 w-4" />
                        )}
                      </button>
                    </div>
                  </label>
                  <button type="submit" disabled={busy} className={`${adminBtnPrimary} w-full`}>
                    <Lock className="h-4 w-4" />
                    {busy ? "Signing in…" : "Sign In"}
                  </button>
                </form>
              ) : (
                <form onSubmit={handleOwnerLogin} className="space-y-3.5 sm:space-y-4">
                  <label className="block text-[13px] font-medium">
                    Owner Access Key
                    <div className="relative mt-1.5">
                      <input
                        name="accessKey"
                        type={showAccessKey ? "text" : "password"}
                        required
                        autoComplete="current-password"
                        className={`${adminInput} pr-11`}
                      />
                      <button
                        type="button"
                        onClick={() => setShowAccessKey((v) => !v)}
                        aria-label={showAccessKey ? "Hide access key" : "Show access key"}
                        className="absolute right-1.5 top-1/2 -translate-y-1/2 inline-flex h-9 w-9 items-center justify-center rounded-lg text-muted-foreground hover:text-foreground cursor-pointer"
                      >
                        {showAccessKey ? (
                          <EyeOff className="h-4 w-4" />
                        ) : (
                          <Eye className="h-4 w-4" />
                        )}
                      </button>
                    </div>
                  </label>
                  <button type="submit" disabled={busy} className={`${adminBtnPrimary} w-full`}>
                    <KeyRound className="h-4 w-4" />
                    {busy ? "Verifying…" : "Sign In with Key"}
                  </button>
                </form>
              )}
            </>
          )}
        </div>

        <p className="text-center text-xs text-muted-foreground">
          <a href="/" className="hover:text-primary hover:underline">
            ← Return to Prime Fresh Oil Mills public website
          </a>
        </p>
      </div>
    </div>
  );
}
