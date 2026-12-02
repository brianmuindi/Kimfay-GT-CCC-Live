"use client";

import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { api, getToken, setToken, type User } from "./api";
import { BrandSplash } from "@/components/splash";

interface AuthCtx { user: User; signOut: () => Promise<void> }
const C = createContext<AuthCtx | null>(null);

export const useAuth = () => {
  const c = useContext(C);
  if (!c) throw new Error("AuthGate missing");
  return c;
};

const clearCaches = () => {
  try {
    Object.keys(localStorage).filter((k) => k.startsWith("ccc:cache")).forEach((k) => localStorage.removeItem(k));
  } catch { /* storage blocked */ }
};

const appTitle = () => (typeof window !== "undefined" && window.location.pathname.startsWith("/my") ? "MyGTApp" : "KIMFAY GT CCC");

/** Shows the sign-in screen until there is a valid session, then renders the app for that user. */
export function AuthGate({ children }: { children: (user: User) => React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [checking, setChecking] = useState(true);

  useEffect(() => {
    const out = () => { setUser(null); clearCaches(); };
    window.addEventListener("ccc:signed-out", out);
    if (getToken()) {
      api.me().then(setUser).catch(() => setUser(null)).finally(() => setChecking(false));
    } else setChecking(false);
    return () => window.removeEventListener("ccc:signed-out", out);
  }, []);

  const signOut = useCallback(async () => {
    try { await api.logout(); } catch { /* token already gone */ }
    setToken(null);
    clearCaches();
    setUser(null);
  }, []);

  if (checking) {
    return <BrandSplash />;
  }
  if (!user) return <Login onSignedIn={(u) => { clearCaches(); setUser(u); }} />;
  // an admin set this password (new account, import or reset): the person picks their own before going in
  if (user.must_change_password) return <SetOwnPassword user={user} onDone={setUser} onCancel={signOut} />;
  return <C.Provider value={{ user, signOut }}>{children(user)}</C.Provider>;
}

/** Logo on top, name under it, centred above the form. */
function BrandHead({ className = "" }: { className?: string }) {
  return (
    <div className={`flex flex-col items-center text-center ${className}`}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/kimfay-logo.png" alt="Kim-Fay" className="h-16 w-auto rounded-xl bg-white px-3 py-2 shadow-sm ring-1 ring-line" />
      <div className="num mt-4 text-xl font-semibold leading-tight">{appTitle()}</div>
      <div className="text-[12.5px] text-muted">Commercial Control Centre</div>
    </div>
  );
}

const field = "min-h-11 rounded-lg border border-line bg-panel px-3 text-[15px] font-normal";
const primary = "mt-6 w-full rounded-lg bg-accent px-4 py-2.5 font-medium text-white shadow-sm hover:opacity-90 disabled:opacity-60";

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid min-h-screen lg:grid-cols-[1.1fr_1fr]">
      <div className="relative hidden overflow-hidden bg-side p-12 text-side-ink lg:flex lg:flex-col lg:justify-between">
        <div className="absolute -right-24 -top-24 size-96 rounded-full bg-[var(--s1)] opacity-25 blur-3xl" />
        <div className="absolute -bottom-32 left-10 size-96 rounded-full bg-[var(--s2)] opacity-20 blur-3xl" />
        <div className="relative">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/kimfay-logo.png" alt="Kim-Fay" className="mb-5 h-16 w-auto rounded-xl bg-white px-3 py-2" />
          <div className="num text-2xl font-semibold text-white">{appTitle()}</div>
          <div className="text-side-muted">Commercial Control Centre</div>
        </div>
        <div className="relative max-w-md">
          <p className="num text-4xl font-semibold leading-tight text-white">Every rep, every checkpoint, every shilling, as the day happens.</p>
          <p className="mt-4 text-side-muted">Admins and national managers see the whole country. Regional and area managers see their own teams.</p>
        </div>
        <div className="relative text-[12px] text-side-muted">General trade · daily performance and intervention</div>
      </div>
      <div className="flex items-center justify-center px-6 py-12">
        <div className="w-full max-w-sm">
          {/* phones and narrow windows: the brand panel is hidden, so the logo and name sit above the form */}
          <BrandHead className="mb-10 lg:hidden" />
          {children}
        </div>
      </div>
    </div>
  );
}

function Login({ onSignedIn }: { onSignedIn: (u: User) => void }) {
  const [mode, setMode] = useState<"signin" | "forgot" | "sent">("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const r = await api.login(email.trim(), password);
      setToken(r.token);
      onSignedIn(r.user);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const requestReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await api.requestPasswordReset(email.trim());
      setMode("sent");
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const back = () => { setMode("signin"); setError(""); };

  if (mode === "sent") {
    return (
      <Shell>
        <h1 className="text-2xl font-semibold tracking-tight">Request sent</h1>
        <p className="mt-3 text-sm text-muted">If <span className="font-medium text-ink">{email.trim()}</span> has an account, the CCC admins can now see your request on the Users page. They will give you a temporary password, and you choose your own the first time you sign in with it.</p>
        <button type="button" onClick={back} className={primary}>Back to sign in</button>
      </Shell>
    );
  }
  if (mode === "forgot") {
    return (
      <Shell>
        <form onSubmit={requestReset}>
          <h1 className="text-2xl font-semibold tracking-tight">Forgot your password?</h1>
          <p className="mt-1 text-sm text-muted">Enter the email you sign in with. A CCC admin will reset your password and give you a temporary one.</p>
          <label className="mt-8 flex flex-col gap-1.5 text-sm font-medium">Email
            <input type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} className={field} />
          </label>
          {error && <p role="alert" className="mt-4 rounded-lg bg-act-bg px-3 py-2 text-sm text-act">{error}</p>}
          <button type="submit" disabled={busy} className={primary}>{busy ? "Sending…" : "Ask an admin to reset it"}</button>
          <button type="button" onClick={back} className="mt-4 w-full text-center text-sm font-medium text-accent hover:underline">Back to sign in</button>
        </form>
      </Shell>
    );
  }
  return (
    <Shell>
      <form onSubmit={submit}>
        <h1 className="text-2xl font-semibold tracking-tight">Sign in</h1>
        <p className="mt-1 text-sm text-muted">Use the email and password your admin gave you.</p>
        <label className="mt-8 flex flex-col gap-1.5 text-sm font-medium">Email
          <input type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} id="login-email" className={field} />
        </label>
        <label className="mt-4 flex flex-col gap-1.5 text-sm font-medium">
          <span className="flex items-center justify-between">Password
            <button type="button" onClick={() => { setMode("forgot"); setError(""); }} className="text-[13px] font-medium text-accent hover:underline">Forgot password?</button>
          </span>
          <input type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} id="login-password" className={field} />
        </label>
        {error && <p role="alert" className="mt-4 rounded-lg bg-act-bg px-3 py-2 text-sm text-act">{error}</p>}
        <button type="submit" disabled={busy} className={primary}>{busy ? "Signing in…" : "Sign in"}</button>
      </form>
    </Shell>
  );
}

/** After signing in with a password an admin set: choose your own before using the app. */
function SetOwnPassword({ user, onDone, onCancel }: { user: User; onDone: (u: User) => void; onCancel: () => void }) {
  const [current, setCurrent] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    if (password.length < 8) return setError("Use at least 8 characters.");
    if (password !== confirm) return setError("The two new passwords are not the same.");
    if (password === current) return setError("Choose a password different from the temporary one.");
    setBusy(true);
    try {
      await api.changePassword(current, password);
      onDone({ ...user, must_change_password: false });
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Shell>
      <form onSubmit={submit}>
        <h1 className="text-2xl font-semibold tracking-tight">Choose your own password</h1>
        <p className="mt-1 text-sm text-muted">Welcome, {user.name.split(" ")[0]}. You signed in with a password an admin set. Choose your own to continue.</p>
        <label className="mt-8 flex flex-col gap-1.5 text-sm font-medium">Temporary password
          <input type="password" autoComplete="current-password" required value={current} onChange={(e) => setCurrent(e.target.value)} className={field} />
        </label>
        <label className="mt-4 flex flex-col gap-1.5 text-sm font-medium">New password (at least 8 characters)
          <input type="password" autoComplete="new-password" required minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} className={field} />
        </label>
        <label className="mt-4 flex flex-col gap-1.5 text-sm font-medium">New password again
          <input type="password" autoComplete="new-password" required minLength={8} value={confirm} onChange={(e) => setConfirm(e.target.value)} className={field} />
        </label>
        {error && <p role="alert" className="mt-4 rounded-lg bg-act-bg px-3 py-2 text-sm text-act">{error}</p>}
        <button type="submit" disabled={busy} className={primary}>{busy ? "Saving…" : "Save and continue"}</button>
        <button type="button" onClick={onCancel} className="mt-4 w-full text-center text-sm font-medium text-muted hover:underline">Sign out</button>
      </form>
    </Shell>
  );
}
