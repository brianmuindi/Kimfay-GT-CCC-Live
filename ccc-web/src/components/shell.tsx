"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import clsx from "clsx";
import { Bell, BellOff, CalendarOff, Smartphone, Rows3, Store, Trophy, GitCompareArrows, MessagesSquare, MessageCircleQuestion, ClipboardList, Combine, Gauge, Layers, ListChecks, LogOut, Menu, NotebookPen, MapPinned, Settings, ShieldCheck, Upload, UserCog, Users, X } from "lucide-react";
import { useAuth } from "@/lib/auth";
import { useApp, useDashboard } from "@/lib/state";
import { nowMin, shortDate, toMin, todayISO } from "@/lib/format";
import { remindersOn, setReminders } from "./reminders";
import { input } from "./ui";
import { RepSheet } from "./rep-sheet";
import { ThemeSwitch } from "./theme-switch";
import { BrandSplash } from "./splash";

const NAV = [
  { href: "/", label: "Overview", icon: Gauge, admin: false },
  { href: "/my", label: "MyGTApp", icon: Smartphone, admin: false },
  { href: "/reps", label: "Rep tracker", icon: Users, admin: false },
  { href: "/leaderboard", label: "Leaderboard", icon: Trophy, admin: false },
  { href: "/secondary-outlets", label: "Secondary sales outlets", icon: Store, admin: false },
  { href: "/duplicate-outlets", label: "Duplicate outlets", icon: Combine, admin: false },
  { href: "/actions", label: "Actions", icon: ListChecks, admin: false },
  { href: "/summary", label: "Day summary", icon: NotebookPen, admin: false },
  { href: "/lppc", label: "LPPC", icon: Rows3, admin: false },
  { href: "/compare", label: "Vs yesterday", icon: GitCompareArrows, admin: false },
  { href: "/coaching", label: "Coaching log", icon: MessagesSquare, admin: false },
  { href: "/questions", label: "Question bank", icon: MessageCircleQuestion, admin: false },
  { href: "/focus", label: "Focus lines", icon: Layers, admin: false },
  { href: "/issues", label: "Issues", icon: ClipboardList, admin: false },
  { href: "/data", label: "Data uploads", icon: Upload, admin: true },
  { href: "/users", label: "Users", icon: UserCog, admin: true },
  { href: "/assignments", label: "Rep assignments", icon: MapPinned, admin: true },
  { href: "/leave", label: "Leave and exits", icon: CalendarOff, admin: true },
  { href: "/settings", label: "Settings", icon: Settings, admin: true },
];

const scopeText = (u: ReturnType<typeof useAuth>["user"]) =>
  u.role === "rsm" ? u.regions.join(", ") : u.role === "asm" ? u.subregions.join(", ") : "All regions";

/** Logo, sections, who is signed in and data freshness: the desktop sidebar, and the phone menu. */
function SideContent({ path, onNavigate, status, rem, toggleRem }: {
  path: string; onNavigate?: () => void; status: { fresh: string; line1: string; line2: string; cache: string }; rem: boolean; toggleRem: () => void;
}) {
  const { user, signOut } = useAuth();
  return (
    <>
      <nav aria-label="Sections" className="flex flex-col gap-1 px-3 pb-3">
        {NAV.filter((n) => !n.admin || user.role === "admin").map(({ href, label, icon: Icon }) => {
          const on = href === "/" ? path === "/" : path.startsWith(href);
          return (
            <Link key={href} href={href} onClick={onNavigate} aria-current={on ? "page" : undefined}
              className={clsx("flex items-center gap-3 whitespace-nowrap rounded-lg px-3 py-2.5 text-[14px] font-medium transition-colors",
                on ? "bg-side-on text-side-on-ink shadow-sm" : "text-side-ink/85 hover:bg-white/10 hover:text-white")}>
              <Icon className="size-[18px]" />{label}
            </Link>
          );
        })}
      </nav>
      <div className="px-4 pb-6 pt-4">
        <div className="mb-3 rounded-xl bg-white/5 p-4 text-[12.5px]">
          <div className="flex items-center gap-2 font-medium text-white"><ShieldCheck className="size-4" />{user.name}</div>
          <div className="mt-1 text-side-muted">{user.role_label}</div>
          <div className="text-side-muted">Sees: {scopeText(user)}</div>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" onClick={signOut} className="inline-flex items-center gap-1.5 rounded-md bg-white/10 px-2.5 py-1 text-[12px] text-white hover:bg-white/15"><LogOut className="size-3.5" />Sign out</button>
            {user.role === "admin" && (
              <button type="button" onClick={toggleRem} className="inline-flex items-center gap-1.5 rounded-md bg-white/10 px-2.5 py-1 text-[12px] text-white hover:bg-white/15 lg:hidden">
                {rem ? <Bell className="size-3.5" /> : <BellOff className="size-3.5" />}{rem ? "Reminders on" : "Reminders off"}
              </button>
            )}
          </div>
        </div>
        <div className="mb-3 rounded-xl bg-white/5 p-3 text-[12.5px]">
          <div className="mb-2 px-1 text-side-muted">Theme</div>
          <ThemeSwitch tone="side" />
        </div>
        <div className="rounded-xl bg-white/5 p-4 text-[12.5px]">
          <div className="flex items-center gap-2 text-white">
            <span className={clsx("size-2 shrink-0 rounded-full", status.fresh === "good" ? "bg-[var(--good)]" : status.fresh === "watch" ? "bg-[var(--watch)]" : "bg-[var(--act)]")} />
            {status.line1}
          </div>
          <div className="mt-1 text-side-muted">{status.line2}</div>
          <div className="mt-3 flex items-center justify-between text-side-muted">
            <span>Cache</span>
            <span className="rounded bg-white/10 px-1.5 py-0.5 font-mono text-[11px] text-white">{status.cache}</span>
          </div>
        </div>
      </div>
    </>
  );
}

/** Kim-Fay logo (transparent PNG). On the white strip in light mode; on a white chip in dark mode. */
export function KimFayMark({ className }: { className?: string }) {
  return (
    <span className={clsx("inline-flex shrink-0 items-center rounded-lg bg-[var(--logo-chip)]", className)}>
      {/* the image keeps its own shape (about 3.9 : 1); only its height is set */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/kimfay-logo.png" alt="Kim-Fay" width={610} height={157} className="block h-full w-auto max-w-none object-contain" />
    </span>
  );
}

/** Logo on top at its natural shape, the app name and subtitle under it. */
function Logo({ name }: { name: string }) {
  return (
    <div className="flex min-w-0 flex-col items-start gap-2">
      <KimFayMark className="h-11 px-2 py-1" />
      <div className="min-w-0">
        <div className="num text-[15px] font-semibold leading-tight text-strip-ink">KIMFAY GT CCC</div>
        <div className="truncate text-[11.5px] text-strip-muted">{name}</div>
      </div>
    </div>
  );
}

/**
 * MyGTApp (/my) has its own phone layout, without the CCC sidebar and filters.
 * Sales reps (DSR) only have MyGTApp: any other page sends them there.
 */
export function Shell({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  const router = useRouter();
  const { user } = useAuth();
  const dsr = user.role === "dsr" || user.role === "viewer"; // MyGTApp-only accounts
  const bare = path.startsWith("/my");
  useEffect(() => { if (dsr && !bare) router.replace("/my"); }, [dsr, bare, router]);
  if (bare) return <div className="min-h-dvh bg-bg">{children}</div>;
  if (dsr) return <BrandSplash />;
  return <FullShell>{children}</FullShell>;
}

function FullShell({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  const { data, isFetching } = useDashboard();
  const { setFilters, toast } = useApp();
  const { user } = useAuth();
  const [rem, setRem] = useState(false);
  const [menu, setMenu] = useState(false);
  // shown inside MyGTApp (admin "More" → a CCC page): MyGTApp gives the header and the way back
  const [framedInApp, setFramedInApp] = useState(false);
  useEffect(() => { try { setFramedInApp(window.self !== window.top); } catch { setFramedInApp(true); } }, []);
  const scroller = useRef<HTMLDivElement>(null);
  const [, setTick] = useState(0);
  useEffect(() => {
    setRem(remindersOn());
    const on = () => setRem(remindersOn());
    window.addEventListener("ccc:reminders", on);
    const t = setInterval(() => setTick((x) => x + 1), 30_000);
    return () => { window.removeEventListener("ccc:reminders", on); clearInterval(t); };
  }, []);
  // close the phone menu on navigation and with Escape; stop the page scrolling under it
  // on laptops only the content area scrolls, so a new page starts it at the top
  useEffect(() => { setMenu(false); scroller.current?.scrollTo({ top: 0 }); }, [path]);
  useEffect(() => {
    if (!menu) return;
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setMenu(false); };
    window.addEventListener("keydown", esc);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { window.removeEventListener("keydown", esc); document.body.style.overflow = prev; };
  }, [menu]);

  const isToday = data?.day === todayISO();
  const next = isToday ? data?.schedule.find((c) => toMin(c.time) >= nowMin()) : null;
  const mins = next ? toMin(next.time) - nowMin() : null;
  const age = data && !data.empty && isToday ? nowMin() - toMin(data.as_of.slice(11, 16)) : 0;
  const fresh = !data || data.empty ? "act" : age > 150 ? "watch" : "good";
  const status = {
    fresh,
    line1: data && !data.empty ? `Sales as of ${data.as_of_label}${data.visits_as_of_label && data.visits_as_of_label !== data.as_of_label ? `, visits ${data.visits_as_of_label}` : ""}` : "No data for this day",
    line2: next ? `Next report ${next.label}${mins != null && mins <= 120 ? ` · in ${mins} min` : ""}` : isToday ? "All checkpoints done" : "Viewing a past day",
    cache: `${data?.cache ?? "—"}${isFetching ? " · syncing" : ""}`,
  };
  const appName = data?.settings.app_name ?? "Commercial Control Centre";
  const toggleRem = async () => {
    await setReminders(!rem);
    toast(!rem ? ("Notification" in window && Notification.permission === "granted" ? "Reminders on, with system notifications" : "Reminders on, shown in this tab") : "Reminders off");
  };
  const sel = `${input} w-full min-w-0 sm:w-auto`;
  const lab = "flex min-w-0 flex-col gap-1 text-[11px] font-medium uppercase tracking-wide text-muted";

  return (
    // laptop: the window never scrolls; the sidebar and the content area scroll on their own. Phone: the page scrolls as usual.
    <div className="min-h-screen lg:grid lg:h-dvh lg:grid-cols-[248px_minmax(0,1fr)] lg:overflow-hidden">
      {/* desktop sidebar */}
      <aside className="hidden bg-side text-side-ink lg:block lg:h-dvh lg:overflow-y-auto lg:overscroll-contain">
        <div className="mb-4 border-b border-strip-line bg-strip px-5 py-4"><Logo name={appName} /></div>
        <SideContent path={path} status={status} rem={rem} toggleRem={toggleRem} />
      </aside>

      {/* phone and tablet menu */}
      {menu && (
        <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true" aria-label="Menu">
          <button type="button" aria-label="Close menu" className="absolute inset-0 bg-black/40" onClick={() => setMenu(false)} />
          <div className="rise absolute inset-y-0 left-0 flex w-[min(300px,85vw)] flex-col overflow-y-auto bg-side text-side-ink shadow-2xl">
            <div className="mb-4 flex items-start justify-between gap-3 border-b border-strip-line bg-strip px-5 py-4">
              <Logo name={appName} />
              <button type="button" onClick={() => setMenu(false)} aria-label="Close menu" className="grid size-9 shrink-0 place-items-center rounded-lg text-strip-ink hover:bg-black/5"><X className="size-5" /></button>
            </div>
            <SideContent path={path} onNavigate={() => setMenu(false)} status={status} rem={rem} toggleRem={toggleRem} />
          </div>
        </div>
      )}

      <div ref={scroller} className="min-w-0 overflow-x-clip lg:h-dvh lg:overflow-y-auto lg:overscroll-contain">
        <header className="sticky top-0 z-30 border-b border-line bg-bg/90 backdrop-blur-md">
          {/* phone bar: menu, name, freshness, upload */}
          <div className={clsx("flex items-center gap-2 border-b border-line bg-side px-3 py-2 text-white lg:hidden", framedInApp && "hidden")}>
            <button type="button" onClick={() => setMenu(true)} aria-label="Open menu" aria-expanded={menu} className="grid size-10 place-items-center rounded-lg hover:bg-white/10"><Menu className="size-5" /></button>
            <span className="num whitespace-nowrap font-semibold">KIMFAY GT CCC</span>
            <span className="ml-1 flex min-w-0 items-center gap-1.5 text-[12px] text-side-muted">
              <span className={clsx("size-2 shrink-0 rounded-full", fresh === "good" ? "bg-[var(--good)]" : fresh === "watch" ? "bg-[var(--watch)]" : "bg-[var(--act)]")} />
              <span className="truncate">{data && !data.empty ? `as of ${data.as_of_label}` : "no data"}</span>
            </span>
            {user.role === "admin" && (
              <Link href="/data" aria-label="Upload" className="ml-auto grid size-10 place-items-center rounded-lg bg-accent text-white"><Upload className="size-[18px]" /></Link>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-3 px-3 py-2.5 sm:px-6 sm:py-3 lg:px-8">
            <div className="grid w-full grid-cols-[0.8fr_1fr_1fr] items-end gap-2 sm:flex sm:w-auto sm:flex-wrap sm:gap-3">
              <label className={lab}>Day
                <select className={sel} value={data?.day ?? ""} onChange={(e) => setFilters({ day: e.target.value })}>
                  {(data?.days.length ? data.days : data ? [data.day] : []).map((d) => <option key={d} value={d}>{shortDate(d)}</option>)}
                </select>
              </label>
              <label className={lab}>Region
                <select className={sel} value={data?.region ?? ""} onChange={(e) => setFilters({ region: e.target.value, subregion: null })}>
                  {Object.keys(data?.regions ?? {}).map((r) => <option key={r} value={r}>{r}</option>)}
                </select>
              </label>
              <label className={lab}>Subregion
                <select className={sel} value={data?.subregion ?? ""} onChange={(e) => setFilters({ subregion: e.target.value || null })}>
                  <option value="">All</option>
                  {(data?.subregions ?? []).map((s) => <option key={s} value={s}>{s}</option>)}
                </select>
              </label>
            </div>
            {user.role === "admin" && (
              <div className="ml-auto hidden items-center gap-2 lg:flex">
                <button type="button" onClick={toggleRem}
                  className={clsx("inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-sm font-medium", rem ? "border-good bg-good-bg text-good" : "border-line bg-panel text-muted")}>
                  {rem ? <Bell className="size-4" /> : <BellOff className="size-4" />}{rem ? "Reminders on" : "Reminders off"}
                </button>
                <Link href="/data" className="inline-flex items-center gap-2 rounded-lg bg-accent px-3.5 py-2 text-sm font-medium text-white shadow-sm hover:opacity-90"><Upload className="size-4" />Upload</Link>
              </div>
            )}
          </div>
        </header>
        <main className="mx-auto flex max-w-[1500px] flex-col gap-5 px-3 py-4 sm:gap-6 sm:px-6 sm:py-6 lg:px-8">{children}</main>
      </div>
      <RepSheet />
    </div>
  );
}
