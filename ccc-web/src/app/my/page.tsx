"use client";

import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { AlarmClock, BarChart3, Bell, BellRing, Check, ChevronDown, ChevronRight, Copy, CalendarX2, Home, LayoutGrid, Route as RouteIcon, Share2, Store, Trophy, User as UserIcon, UserX, Users } from "lucide-react";
import clsx from "clsx";
import { api, type MyAlertRegion, type MyAlertsData, type MyCustomersData, type MyKeyData, type MyKeyRep, type MyProduct, type MyUnvisitedData, type MyUnvisitedRep } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { KimFayMark } from "@/components/shell";
import { PERIODS, TONE_PILL, TONE_TEXT, cap, clock, dec, firstName, initials, kes, kesN, mins, pct, rankIn, setDayWord, type Period, type Tone } from "./gt-lib";
import { DsrHome, Failed, LapsedBlock, Loading, MoreView, PageFrame, ProfileView, RegionsList, RepDetail, RoadView, RouteView, TeamView } from "./gt-screens";

/** Blue summary card (KF Sight style), used by Alerts and Customers. */
function Hero({ children }: { children: React.ReactNode }) {
  return <section className="rise relative overflow-hidden rounded-2xl bg-[#0058B8] p-4 text-white"><div className="relative">{children}</div></section>;
}

function HeroStat({ value, label, sub, tone }: { value: string; label: string; sub?: string; tone?: Tone }) {
  return (
    <div className="min-w-0 rounded-[10px] bg-white/[.12] px-3 py-2">
      <div className="flex items-center gap-1.5">
        {tone && tone !== "none" && <span className={clsx("size-2 shrink-0 rounded-full", tone === "good" ? "bg-[#6ee7a8]" : tone === "watch" ? "bg-[#fcd34d]" : "bg-[#fca5a5]")} />}
        <span className="num truncate text-[17px] font-bold leading-tight">{value}</span>
      </div>
      <div className="truncate text-[11px] text-[#CFE1F7]">{label}</div>
      {sub && <div className="truncate text-[10.5px] text-[#CFE1F7]/80">{sub}</div>}
    </div>
  );
}

function Avatar({ name, tone }: { name: string; tone: Tone }) {
  return <div className={clsx("grid size-10 shrink-0 place-items-center rounded-full text-[13px] font-semibold", TONE_PILL[tone])}>{initials(name)}</div>;
}

/** WhatsApp text for one alert, for the regions on screen. */
function message(kind: "late" | "missing" | "eod", a: MyAlertsData, regions: MyAlertRegion[]) {
  if (kind === "late") {
    const body = regions.filter((g) => g.late.length).map((g) => `_${g.region}_\n${g.late.map((x) => `• ${x.rep} (${x.subregion}): ${x.time}, ${mins(x.late_by)} late`).join("\n")}`);
    return `*Late check-ins, ${a.day_label}* (after ${clock(a.first_checkin_by)})\n\n${body.join("\n\n") || "Everyone checked in on time. 👏"}`;
  }
  if (kind === "missing") {
    const body = regions.filter((g) => g.missing.length).map((g) => `_${g.region}_\n${g.missing.map((x) => `• ${x.rep} (${x.subregion}): ${x.since ? `first check-in ${x.since}` : "no check-in yet"}${x.note ? ` · ${x.note}` : ""}`).join("\n")}`);
    return `*Not checked in by noon, ${a.day_label}* (reps on leave left out)\n\n${body.join("\n\n") || "Everyone not on leave had checked in by noon. 👏"}`;
  }
  const body = regions.map((g) => {
    const p = g.performance;
    return `_${g.region}_: ${kes(p.sales)}${p.target ? ` (${pct(p.achievement)} of target)` : ""}, LPPC ${dec(p.lppc)}, productivity ${pct(p.productivity)}, coverage ${pct(p.coverage)}`
      + (g.top.length ? `\n🏆 ${g.top.map((x, i) => `${i + 1}. ${x.rep} (${x.score})`).join(", ")}` : "")
      + (g.bottom.length ? `\n⚠️ Lowest: ${g.bottom.map((x) => `${x.rep} (${x.score})`).join(", ")}` : "");
  });
  return `*End of day, ${a.day_label}*\n\n${body.join("\n\n")}\n\nScore = share of KPIs on target (sales vs target, productivity, LPPC, coverage).`;
}

/** Copy that also works over plain http on a phone, where the clipboard API is blocked. */
async function copyText(t: string) {
  try { if (navigator.clipboard && window.isSecureContext) { await navigator.clipboard.writeText(t); return true; } } catch { /* fall back */ }
  const el = document.createElement("textarea");
  el.value = t; el.setAttribute("readonly", ""); el.style.position = "fixed"; el.style.opacity = "0";
  document.body.appendChild(el); el.select();
  let ok = false;
  try { ok = document.execCommand("copy"); } catch { ok = false; }
  el.remove();
  return ok;
}

function ShareBar({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="mt-3 flex gap-2">
      <a href={`https://wa.me/?text=${encodeURIComponent(text)}`} target="_blank" rel="noreferrer"
        className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#1f9d55] py-2.5 text-[14px] font-semibold text-white active:opacity-90">
        <Share2 className="size-4" />Share on WhatsApp
      </a>
      <button type="button" onClick={async () => { if (await copyText(text)) { setCopied(true); setTimeout(() => setCopied(false), 1800); } }}
        className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-line bg-panel px-3 py-2.5 text-[14px] font-medium">
        {copied ? <Check className="size-4 text-good" /> : <Copy className="size-4" />}{copied ? "Copied" : "Copy"}
      </button>
    </div>
  );
}

function AlertCard({ icon, title, count, tone, sub, children, text }: {
  icon: React.ReactNode; title: string; count: number | null; tone: "act" | "watch" | "good" | "muted"; sub: React.ReactNode; children?: React.ReactNode; text: string | null;
}) {
  return (
    <section className="rise rounded-3xl border border-line bg-panel p-4 shadow-sm">
      <div className="flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-[13px] font-semibold uppercase tracking-wide text-muted">{icon}{title}</h2>
        {count != null && (
          <span className={clsx("num rounded-full px-2.5 py-0.5 text-[13px] font-semibold",
            tone === "act" ? "bg-act-bg text-act" : tone === "watch" ? "bg-watch-bg text-watch" : tone === "good" ? "bg-good-bg text-good" : "bg-panel-2 text-muted")}>{count}</span>
        )}
      </div>
      <div className="mt-1 text-[13px] text-muted">{sub}</div>
      {children}
      {text && <ShareBar text={text} />}
    </section>
  );
}

/** Managers' alerts, region by region: late check-ins, no check-in by noon (not on leave), and the end of day with a top 5 and bottom 5. */
function AlertsView({ a }: { a: MyAlertsData }) {
  const names = a.regions.map((g) => g.region);
  const [region, setRegion] = useState<string>("all");
  const regions = region === "all" ? a.regions : a.regions.filter((g) => g.region === region);
  const late = regions.reduce((n, g) => n + g.late.length, 0);
  const missing = regions.reduce((n, g) => n + g.missing.length, 0);
  const many = regions.length > 1;
  const head = (g: MyAlertRegion) => many && <div className="mt-3 text-[12px] font-semibold uppercase tracking-wide text-accent">{g.region}</div>;
  const rankRow = (x: MyAlertsData["regions"][number]["top"][number], i: number | null) => (
    <li key={x.rep} className="flex items-center gap-2 py-1.5 text-[14px]">
      {i != null && <span className={clsx("num w-5 text-center font-semibold", i === 0 ? "t-good" : "text-muted")}>{i + 1}</span>}
      <span className="min-w-0 flex-1 truncate">{x.rep}<span className="text-[12px] text-muted"> · {x.subregion}</span></span>
      <span className="num shrink-0 text-[12.5px] text-muted">{kes(x.sales)}</span>
      <span className={clsx("num w-10 shrink-0 text-right font-semibold", x.score >= 75 ? "t-good" : x.score >= 50 ? "t-watch" : "t-act")}>{x.score}</span>
    </li>
  );

  return (
    <div className="flex flex-col gap-3">
      {names.length > 1 && (
        <label className="flex items-center gap-2 text-[13px] text-muted">
          Region
          <select value={region} onChange={(e) => setRegion(e.target.value)} className="flex-1 rounded-xl border border-line bg-panel px-3 py-2 text-[14px] text-ink">
            <option value="all">All {names.length} regions</option>
            {names.map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
        </label>
      )}

      <AlertCard icon={<AlarmClock className="size-4" />} title="Late check-ins" count={late} tone={late ? "watch" : "good"} text={late ? message("late", a, regions) : null}
        sub={<>First check-in after {clock(a.first_checkin_by)}.{late ? " Latest first." : " Everyone so far checked in on time."}</>}>
        {regions.filter((g) => g.late.length).map((g) => (
          <div key={g.region}>
            {head(g)}
            <ul className="divide-y divide-line">
              {g.late.map((x) => (
                <li key={x.rep} className="flex items-center gap-2 py-1.5 text-[14px]">
                  <span className="min-w-0 flex-1 truncate">{x.rep}<span className="text-[12px] text-muted"> · {x.subregion}</span></span>
                  <span className="num shrink-0">{x.time}</span>
                  <span className="num w-16 shrink-0 text-right text-[12.5px] t-watch">+{mins(x.late_by)}</span>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </AlertCard>

      <AlertCard icon={<UserX className="size-4" />} title="Not checked in by noon" count={a.noon_ready ? missing : null} tone={missing ? "act" : "good"}
        text={a.noon_ready && missing ? message("missing", a, regions) : null}
        sub={a.noon_ready ? <>No check-in by {clock(a.noon)}. Reps on leave (approved or pending) are left out.{missing ? "" : " Everyone else is out."}</> : <>Shows from {clock(a.noon)}.</>}>
        {a.noon_ready && regions.filter((g) => g.missing.length).map((g) => (
          <div key={g.region}>
            {head(g)}
            <ul className="divide-y divide-line">
              {g.missing.map((x) => (
                <li key={x.rep} className="py-1.5 text-[14px]">
                  <div className="flex items-center gap-2">
                    <span className="min-w-0 flex-1 truncate">{x.rep}<span className="text-[12px] text-muted"> · {x.subregion}</span></span>
                    <span className={clsx("shrink-0 text-[12.5px]", x.since ? "t-watch" : "t-act")}>{x.since ? `first at ${x.since}` : "no check-in"}</span>
                  </div>
                  {x.note && <div className="mt-0.5 text-[12px] text-muted">{x.note}</div>}
                </li>
              ))}
            </ul>
          </div>
        ))}
      </AlertCard>

      <AlertCard icon={<Trophy className="size-4" />} title="End of day" count={null} tone="muted" text={a.eod_ready ? message("eod", a, regions) : null}
        sub={a.eod_ready ? <>Performance and the leaderboard. Score = share of KPIs on target (sales vs target, productivity, LPPC, coverage).</> : <>Shows from {clock(a.eod)}, the last checkpoint.</>}>
        {a.eod_ready && regions.map((g) => {
          const p = g.performance;
          return (
            <div key={g.region} className="mt-3 rounded-2xl bg-panel-2 p-3">
              <div className="flex items-baseline justify-between gap-2">
                <span className="font-semibold">{g.region}</span>
                <span className="text-[11.5px] text-muted">as of {g.as_of}</span>
              </div>
              <div className="mt-2 grid grid-cols-4 gap-2 text-center">
                {([["Sales", kesN(p.sales), p.target ? `${pct(p.achievement)} of target` : "no target"], ["LPPC", dec(p.lppc), ""], ["Product.", pct(p.productivity), ""], ["Coverage", pct(p.coverage), ""]] as [string, string, string][]).map(([l, v, s2]) => (
                  <div key={l} className="min-w-0">
                    <div className="num truncate text-[15px] font-semibold">{v}</div>
                    <div className="text-[10.5px] uppercase tracking-wide text-muted">{l}</div>
                    {s2 && <div className="text-[10.5px] text-muted">{s2}</div>}
                  </div>
                ))}
              </div>
              {g.top.length > 0 && <><div className="mt-3 text-[12px] font-semibold t-good">Top {g.top.length}</div><ul className="divide-y divide-line">{g.top.map((x, i) => rankRow(x, i))}</ul></>}
              {g.bottom.length > 0 && <><div className="mt-2 text-[12px] font-semibold t-act">Bottom {g.bottom.length}</div><ul className="divide-y divide-line">{g.bottom.map((x) => rankRow(x, null))}</ul></>}
            </div>
          );
        })}
      </AlertCard>
      <p className="text-[11.5px] text-muted">Refreshes every 5 minutes{a.now ? ` · checked ${clock(a.now)}` : ` · ${a.day_label}, full day`}.</p>
    </div>
  );
}

/** Phone notifications while the app is open, where the browser allows it (HTTPS or localhost). */
function useAlertNotifications(a: MyAlertsData | undefined) {
  const [perm, setPerm] = useState<NotificationPermission | "unsupported">("unsupported");
  useEffect(() => { if (typeof Notification !== "undefined" && window.isSecureContext) setPerm(Notification.permission); }, []);
  useEffect(() => {
    if (!a || perm !== "granted" || !a.is_today) return;
    const key = `mygt:seen:${a.day}`;
    let seen: { late: number; missing: number; eod: boolean } = { late: 0, missing: 0, eod: false };
    try { seen = { ...seen, ...JSON.parse(localStorage.getItem(key) || "{}") }; } catch { /* storage blocked */ }
    const notes: string[] = [];
    if (a.counts.late > seen.late) notes.push(`${a.counts.late} late check-ins`);
    if (a.noon_ready && a.counts.missing > seen.missing) notes.push(`${a.counts.missing} not checked in by noon`);
    if (a.eod_ready && !seen.eod) notes.push("End-of-day leaderboard is ready");
    if (notes.length) {
      const show = (reg?: ServiceWorkerRegistration) => {
        try { if (reg) reg.showNotification("MyGTApp", { body: notes.join(" · "), icon: "/mygt-192.png", tag: "mygt-alerts" }); else new Notification("MyGTApp", { body: notes.join(" · ") }); } catch { /* not allowed */ }
      };
      if ("serviceWorker" in navigator) navigator.serviceWorker.getRegistration().then(show).catch(() => show()); else show();
    }
    try { localStorage.setItem(key, JSON.stringify({ late: a.counts.late, missing: a.noon_ready ? a.counts.missing : 0, eod: a.eod_ready })); } catch { /* storage blocked */ }
  }, [a, perm]);
  const ask = async () => { try { setPerm(await Notification.requestPermission()); } catch { /* blocked */ } };
  return { perm, ask };
}


/** WhatsApp text: one rep's unvisited outlets. */
const unvisitedText = (r: MyUnvisitedRep, u: MyUnvisitedData) =>
  `*Unvisited outlets: ${r.rep}* (${r.subregion}, ${u.label})\n${r.count} missed ${r.count === 1 ? "visit" : "visits"} at ${r.distinct} ${r.distinct === 1 ? "outlet" : "outlets"}\n\n`
  + byRoute(r.outlets).map(([route, list]) => `*${route}* (${list.length})\n` + list.map((o) => `• ${o.shop}: ${o.dates.map((x) => x.label).join(", ")}`).join("\n")).join("\n\n")
  + (r.lapsed_count ? `

Plus ${r.lapsed_count} lapsed ${r.lapsed_count === 1 ? "outlet" : "outlets"} on the plan (no order lately): please confirm if still trading.` : "");

/** One rep: the count, and on tap each outlet with the dates it was missed. */
/** Missed outlets grouped by their route, the route with most missed outlets first. */
const byRoute = (outlets: MyUnvisitedRep["outlets"]) => {
  const m = new Map<string, MyUnvisitedRep["outlets"]>();
  outlets.forEach((o) => { const k = o.route || "Route not recorded"; m.set(k, [...(m.get(k) ?? []), o]); });
  return [...m.entries()].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]));
};

function UnvisitedRepRow({ r, u, open, onToggle }: { r: MyUnvisitedRep; u: MyUnvisitedData; open: boolean; onToggle: () => void }) {
  return (
    <div className={clsx("rounded-3xl border bg-panel shadow-sm transition", open ? "border-accent/40" : "border-line")}>
      <button type="button" onClick={onToggle} aria-expanded={open} className="flex w-full items-center gap-3 p-3 text-left">
        <Avatar name={r.rep} tone={r.count ? "act" : "good"} />
        <div className="min-w-0 flex-1">
          <div className="truncate text-[14.5px] font-semibold">{r.rep}</div>
          <div className="truncate text-[12px] text-muted">{r.subregion} · {r.count} missed {r.count === 1 ? "visit" : "visits"}{r.lapsed_count ? ` · ${r.lapsed_count} lapsed` : ""}</div>
        </div>
        <span className="shrink-0 text-right leading-none"><span className="num block text-[20px] font-semibold t-act">{r.distinct}</span><span className="text-[10px] text-muted">{r.distinct === 1 ? "outlet" : "outlets"}</span></span>
        <ChevronDown className={clsx("size-4 shrink-0 text-muted transition-transform", open && "rotate-180")} />
      </button>
      {open && (
        <div className="border-t border-line px-3 pb-3">
          {byRoute(r.outlets).map(([route, list]) => (
            <section key={route} className="mt-2.5">
              <div className="flex items-baseline justify-between gap-2 rounded-xl bg-accent-soft px-3 py-2">
                <span className="flex min-w-0 items-center gap-1.5 truncate text-[12.5px] font-semibold text-accent"><RouteIcon className="size-3.5 shrink-0" />{route}</span>
                <span className="num shrink-0 text-[12px] font-semibold text-accent">{list.length} {list.length === 1 ? "outlet" : "outlets"}</span>
              </div>
              <ul className="divide-y divide-line">
                {list.map((o) => (
                  <li key={o.shop_id} className="py-2.5">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="min-w-0 truncate text-[14px] font-medium">{o.shop}</span>
                      {o.dates.length > 1 && <span className="num shrink-0 text-[12px] font-semibold t-act">missed {o.dates.length}×</span>}
                    </div>
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      {o.dates.map((x) => (
                        <span key={x.day} className="inline-flex items-center gap-1 rounded-full bg-panel-2 px-2 py-0.5 text-[11.5px] text-muted">
                          <CalendarX2 className="size-3" />{x.label}{u.is_today && x.day === u.to ? " · not yet" : ""}
                        </span>
                      ))}
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          ))}
          {!r.outlets.length && <p className="py-3 text-[13px] text-good">Every active outlet on the plan was visited.</p>}
          <div className="-mx-3 mt-2"><LapsedBlock items={r.lapsed ?? []} since={u.active_since} /></div>
          <ShareBar text={unvisitedText(r, u)} />
        </div>
      )}
    </div>
  );
}

/** Unvisited outlets: outlets on the route plan (PJP) the rep didn't check in at. Region → rep → outlet and dates. */
function UnvisitedView({ u, self }: { u: MyUnvisitedData; self: boolean }) {
  const [openRegion, setOpenRegion] = useState<string | null>(u.regions.length === 1 ? u.regions[0].region : null);
  const [openRep, setOpenRep] = useState<string | null>(self ? (u.regions[0]?.reps[0]?.key ?? null) : null);
  if (!u.available) {
    return (
      <div className="rounded-3xl border border-line bg-panel px-5 py-8 text-center">
        <CalendarX2 className="mx-auto size-8 text-muted" />
        <div className="mt-3 text-[15px] font-semibold">No outlet visit data yet</div>
        <p className="mt-1 text-[13px] text-muted">Unvisited outlets come from the SFA connection: each outlet on the day&apos;s route plan without a check-in. They appear after the next successful SFA sync.</p>
      </div>
    );
  }
  const reps = u.regions.flatMap((g) => g.reps);
  return (
    <div className="flex flex-col gap-3">
      <Hero>
        <div className="text-[12px] uppercase tracking-wider opacity-80">{u.label}</div>
        <div className="mt-1 flex items-baseline gap-2">
          <span className="num text-[40px] font-semibold leading-none">{u.distinct}</span>
          <span className="text-[15px] opacity-90">{u.distinct === 1 ? "outlet" : "outlets"} not visited</span>
        </div>
        <div className="mt-2 text-[13px] opacity-90">
          {u.total} missed {u.total === 1 ? "visit" : "visits"} on the route plan{self ? "" : ` · ${reps.length} ${reps.length === 1 ? "rep" : "reps"}`}{u.is_today && u.period === "day" ? " · today's are outlets not visited yet" : ""}
        </div>
        {u.leave_days_left_out > 0 && <div className="mt-1 text-[12px] opacity-75">Days on leave are left out ({u.leave_days_left_out}).</div>}
      </Hero>
      {!u.total ? (
        <p className="rounded-3xl border border-line bg-panel px-4 py-6 text-center text-[14px] text-muted">Every outlet on the plan was visited {u.label.toLowerCase().startsWith("this") ? u.label.toLowerCase() : `on ${u.label}`}. 👏</p>
      ) : self ? (
        reps.map((r) => <UnvisitedRepRow key={r.key} r={r} u={u} open={openRep === r.key} onToggle={() => setOpenRep(openRep === r.key ? null : r.key)} />)
      ) : (
        u.regions.map((g) => {
          const open = openRegion === g.region;
          return (
            <section key={g.region} className="flex flex-col gap-2">
              {u.regions.length > 1 ? (
                <button type="button" onClick={() => setOpenRegion(open ? null : g.region)} aria-expanded={open}
                  className="flex w-full items-center gap-3 rounded-3xl border border-line bg-panel p-4 text-left shadow-sm">
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[15px] font-semibold">{g.region}</div>
                    <div className="text-[12px] text-muted">{g.reps.length} {g.reps.length === 1 ? "rep" : "reps"} · {g.count} missed {g.count === 1 ? "visit" : "visits"}</div>
                  </div>
                  <span className="shrink-0 text-right leading-none"><span className="num block text-[24px] font-semibold t-act">{g.distinct}</span><span className="text-[10.5px] text-muted">outlets</span></span>
                  <ChevronDown className={clsx("size-4 shrink-0 text-muted transition-transform", open && "rotate-180")} />
                </button>
              ) : (
                <h2 className="px-1 text-[13px] font-semibold uppercase tracking-wide text-muted">{g.region} · reps with most missed first</h2>
              )}
              {open && (
                <div className={clsx("flex flex-col gap-2", u.regions.length > 1 && "border-l-2 border-accent/30 pl-3")}>
                  {g.reps.map((r) => <UnvisitedRepRow key={r.key} r={r} u={u} open={openRep === r.key} onToggle={() => setOpenRep(openRep === r.key ? null : r.key)} />)}
                </div>
              )}
            </section>
          );
        })
      )}
      <p className="px-1 text-[11.5px] text-muted">An outlet counts as unvisited when it&apos;s on the rep&apos;s route plan (PJP) for the day and the rep didn&apos;t check in there. Tap a rep for the outlets and dates.</p>
    </div>
  );
}

/* ---------------- Customers: 80/20, unvisited, channels, products ---------------- */

type CustSection = "key" | "unvisited" | "channels" | "products";
const CUST_SECTIONS: [CustSection, string][] = [["key", "80/20"], ["unvisited", "Unvisited"], ["channels", "Channels"], ["products", "Products"]];
const plain = (n: string) => n.toLowerCase().replace(/(^|[\s(/-])(\p{L})/gu, (_m, a: string, b: string) => a + b.toUpperCase());
const ago = (d: number | null) => (d == null ? "no order on record" : d === 0 ? "bought today" : d === 1 ? "last bought yesterday" : `last bought ${d} days ago`);

/** ▲ 12% / ▼ 8% against the period before. */
function Delta({ v, className }: { v: number | null; className?: string }) {
  if (v == null || !isFinite(v)) return <span className={clsx("text-[11.5px] text-muted", className)}>new</span>;
  const up = v >= 0;
  return <span className={clsx("num text-[12px] font-semibold", up ? "t-good" : "t-act", className)}>{up ? "▲" : "▼"} {Math.abs(Math.round(v * 100))}%</span>;
}

/** A share bar; `mark` (0–1) draws where on-track is by now. */
function Share({ v, tone = "accent", mark }: { v: number | null; tone?: "accent" | "good" | "act"; mark?: number | null }) {
  return (
    <div className="relative mt-1.5 h-1.5 rounded-full bg-grid">
      <div className={clsx("h-full rounded-full", tone === "good" ? "bg-[var(--good)]" : tone === "act" ? "bg-[var(--act)]" : "bg-accent")} style={{ width: `${Math.max(2, Math.min(100, (v ?? 0) * 100))}%` }} />
      {mark != null && mark > 0 && <span title="On track by now" className="absolute -top-1 h-3.5 w-0.5 rounded-full bg-ink/70" style={{ left: `calc(${Math.min(100, mark * 100)}% - 1px)` }} />}
    </div>
  );
}

function Panel({ title, note, children }: { title: string; note?: string; children: React.ReactNode }) {
  return (
    <section className="rise rounded-3xl border border-line bg-panel p-4 shadow-sm">
      <h3 className="text-[13px] font-semibold uppercase tracking-wide text-muted">{title}</h3>
      {note && <p className="mt-0.5 text-[12px] text-muted">{note}</p>}
      <div className="mt-2">{children}</div>
    </section>
  );
}

/** An order cycle is a window, not a date: "5–8 Dec", or "30 Nov–2 Dec" across months. */
const dueWindow = (from: string, to?: string) => {
  const f = new Date(`${from}T00:00`), t = new Date(`${to || from}T00:00`);
  const dm = (d: Date) => d.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
  if (+f === +t) return dm(f);
  return f.getMonth() === t.getMonth() ? `${f.getDate()}–${dm(t)}` : `${dm(f)}–${dm(t)}`;
};

const keyText = (r: MyKeyRep, k: MyKeyData) =>
  `*Top outlets to win back: ${r.rep}* (${r.subregion})\n${r.bought} of your ${r.base_outlets} top outlets from ${k.base_label} have bought in ${k.current_label}.\n\n`
  + r.outlets.slice(0, 15).map((o) => `• ${o.outlet}${o.location ? ` (${o.location})` : ""}: ${o.status === "Overdue" ? "OVERDUE" : `due ${dueWindow(o.due_by, o.due_to)}`}, ${ago(o.days_since)}`).join("\n")
  + (r.outlets.length > 15 ? `\n…and ${r.outlets.length - 15} more.` : "") + "\n\nPlease visit or call each one and get their order in.";

function KeyRepRow({ r, k, open, onToggle }: { r: MyKeyRep; k: MyKeyData; open: boolean; onToggle: () => void }) {
  const tone: Tone = r.on_pace ? "none" : "act";
  return (
    <div className={clsx("rounded-3xl border bg-panel shadow-sm", open ? "border-accent/40" : "border-line")}>
      <button type="button" onClick={onToggle} aria-expanded={open} className="flex w-full items-center gap-3 p-3 text-left">
        <Avatar name={r.rep} tone={tone} />
        <div className="min-w-0 flex-1">
          <div className="truncate text-[14.5px] font-semibold">{r.rep}{r.inactive && <span className="ml-1.5 text-[11px] font-normal text-muted">(not on today&apos;s report)</span>}</div>
          <div className="truncate text-[12px] text-muted">{r.bought} of {r.base_outlets} bought · <span className={clsx("font-semibold", r.overdue ? "t-act" : "t-good")}>{r.overdue} overdue</span></div>
          <Share v={r.rate} tone={r.on_pace ? "accent" : "act"} mark={r.base_outlets ? r.expected / r.base_outlets : null} />
        </div>
        <span className={clsx("num shrink-0 text-[18px] font-semibold", r.on_pace ? "text-accent" : "t-act")}>{pct(r.rate)}</span>
        <ChevronDown className={clsx("size-4 shrink-0 text-muted transition-transform", open && "rotate-180")} />
      </button>
      {open && (
        <div className="border-t border-line px-3 pb-3">
          {!r.outlets.length ? <p className="py-3 text-[13px] text-muted">Every top outlet has bought this month. 👏</p> : (
            <ul className="divide-y divide-line">
              {r.outlets.map((o) => (
                <li key={o.id} className="py-2.5">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="min-w-0 truncate text-[14px] font-medium">{o.outlet}</span>
                    <span className={clsx("shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold", o.status === "Overdue" ? "bg-act-bg text-act" : "bg-watch-bg text-watch")}>
                      {o.status === "Overdue" ? "Overdue" : `Due ${dueWindow(o.due_by, o.due_to)}`}
                    </span>
                  </div>
                  <div className="mt-0.5 text-[12px] text-muted">{[o.segment, o.location].filter(Boolean).join(" · ")}</div>
                  <div className="mt-0.5 text-[12px] text-muted">{kes(o.base_sales)} in {k.base_label} · usually every {o.cycle} days · {ago(o.days_since)}</div>
                </li>
              ))}
            </ul>
          )}
          {r.outlets.length > 0 && <ShareBar text={keyText(r, k)} />}
        </div>
      )}
    </div>
  );
}

/** 80/20 month on month: last month's top outlets (80% of each rep's sales) and whether they've bought this month. */
function KeyView({ k, self }: { k: MyKeyData; self: boolean }) {
  const [openRegion, setOpenRegion] = useState<string | null>(k.regions?.length === 1 ? k.regions[0].region : null);
  const [openRep, setOpenRep] = useState<string | null>(self ? (k.regions?.[0]?.reps[0]?.key ?? null) : null);
  if (k.empty) return <p className="rounded-3xl border border-line bg-panel px-4 py-6 text-center text-[14px] text-muted">No 80/20 figures yet: they need last month&apos;s orders.</p>;
  const behind = Math.max(0, Math.round(k.expected - k.bought));
  const repRows = (reps: MyKeyRep[]) => reps.map((r) => <KeyRepRow key={r.key} r={r} k={k} open={openRep === r.key} onToggle={() => setOpenRep(openRep === r.key ? null : r.key)} />);
  return (
    <div className="flex flex-col gap-3">
      <Hero>
        <div className="flex items-center gap-4">
          <div className="relative size-[84px] shrink-0">
            <svg viewBox="0 0 72 72" className="size-full -rotate-90" aria-hidden>
              <circle cx="36" cy="36" r="30" fill="none" stroke="rgba(255,255,255,.22)" strokeWidth="7" />
              <circle cx="36" cy="36" r="30" fill="none" stroke="#fff" strokeWidth="7" strokeLinecap="round" strokeDasharray={2 * Math.PI * 30} strokeDashoffset={2 * Math.PI * 30 * (1 - (k.rate ?? 0))} />
            </svg>
            <div className="absolute inset-0 grid place-items-center"><span className="num text-[22px] font-semibold">{pct(k.rate)}</span></div>
          </div>
          <div className="min-w-0">
            <div className="text-[12px] uppercase tracking-wider opacity-80">Top outlets · {k.base_label} → {k.current_label}</div>
            <div className="text-[18px] font-semibold leading-snug">{k.bought} of {k.base_outlets} have bought this month</div>
            <div className="mt-1 text-[12.5px] opacity-90">Day {k.days_into_month} of {k.days_in_month} · {Math.round(k.expected)} usually buy by now · {behind ? `${behind} behind` : "on track"}</div>
          </div>
        </div>
        <div className="mt-4 grid grid-cols-3 gap-2">
          <HeroStat value={String(k.overdue)} label="overdue" sub={`${k.grace ?? 3}+ days past usual`} tone={k.overdue ? "act" : "good"} />
          <HeroStat value={String(k.due_later)} label="due later" sub="still in rhythm" />
          <HeroStat value={kesN(k.not_bought_sales)} label="at stake" sub={`${k.base_label.split(" ")[0]} sales`} />
        </div>
      </Hero>
      {self ? repRows(k.regions.flatMap((g) => g.reps)) : k.regions.map((g) => {
        const open = openRegion === g.region;
        return (
          <section key={g.region} className="flex flex-col gap-2">
            {k.regions.length > 1 ? (
              <button type="button" onClick={() => setOpenRegion(open ? null : g.region)} aria-expanded={open} className="flex w-full items-center gap-3 rounded-3xl border border-line bg-panel p-4 text-left shadow-sm">
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[15px] font-semibold">{g.region}</div>
                  <div className="text-[12px] text-muted">{g.bought} of {g.base_outlets} bought · <span className={clsx("font-semibold", g.overdue ? "t-act" : "t-good")}>{g.overdue} overdue</span> · {kesN(g.not_bought_sales)} at stake</div>
                  <Share v={g.rate} tone={g.bought >= g.expected ? "accent" : "act"} mark={g.base_outlets ? g.expected / g.base_outlets : null} />
                </div>
                <span className={clsx("num shrink-0 text-[20px] font-semibold", g.bought >= g.expected ? "text-accent" : "t-act")}>{pct(g.rate)}</span>
                <ChevronDown className={clsx("size-4 shrink-0 text-muted transition-transform", open && "rotate-180")} />
              </button>
            ) : <h2 className="px-1 text-[13px] font-semibold uppercase tracking-wide text-muted">{g.region} · most overdue first</h2>}
            {open && <div className={clsx("flex flex-col gap-2", k.regions.length > 1 && "border-l-2 border-accent/30 pl-3")}>{repRows(g.reps)}</div>}
          </section>
        );
      })}
      <p className="px-1 text-[11.5px] text-muted">Top outlets are the shops that made 80% of each rep&apos;s sales last month. Overdue means past the day it usually reorders by; an order through any rep counts.</p>
    </div>
  );
}

/** The outlets in one channel, opened under its row: biggest first, with town, rep, orders and last order. */
function ChannelOutletList({ name, period, region }: { name: string; period: Period; region: string | null }) {
  const q = useQuery({ queryKey: ["my-channel", name, period, region], queryFn: () => api.myChannelOutlets(name, period, region), staleTime: 60_000 });
  const [all, setAll] = useState(false);
  if (q.isLoading) return <div className="mt-2 h-14 animate-pulse rounded-xl bg-grid" />;
  if (q.isError || !q.data) return <p className="mt-2 rounded-xl bg-act-bg px-3 py-2 text-[13px] text-act">Couldn&apos;t load the outlets.</p>;
  const list = q.data.outlets, shown = all ? list : list.slice(0, 15);
  const text = `${name} outlets · ${q.data.from === q.data.to ? q.data.to : `${q.data.from} to ${q.data.to}`}\n` + list.map((o, i) => `${i + 1}. ${o.name}${o.location ? ` (${o.location})` : ""}: KES ${kesN(o.sales)}, ${o.orders} order${o.orders === 1 ? "" : "s"}`).join("\n");
  return (
    <div className="mt-2 rounded-xl border border-line bg-panel-2">
      <ul className="divide-y divide-line">
        {shown.map((o, i) => (
          <li key={o.id} className="flex items-start gap-2.5 px-3 py-2">
            <span className="num mt-0.5 w-6 shrink-0 text-right text-[12px] text-muted">{i + 1}</span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[13.5px] font-semibold">{o.name}</span>
              <span className="block truncate text-[11.5px] text-muted">{[o.location, o.reps.join(", "), o.last_label ? `last ${o.last_label}` : null].filter(Boolean).join(" · ")}</span>
            </span>
            <span className="shrink-0 text-right"><span className="num block text-[13.5px] font-semibold">{kesN(o.sales)}</span><span className="block text-[11px] text-muted">{o.orders} order{o.orders === 1 ? "" : "s"} · {o.lines} lines</span></span>
          </li>
        ))}
      </ul>
      <div className="flex items-center justify-between gap-2 border-t border-line px-3 py-2">
        {list.length > 15 ? <button type="button" onClick={() => setAll(!all)} className="text-[13px] font-semibold text-accent">{all ? "Show fewer" : `Show all ${list.length}`}</button> : <span className="text-[12px] text-muted">{list.length} outlet{list.length === 1 ? "" : "s"}</span>}
        <ShareBar text={text} />
      </div>
    </div>
  );
}

function ChannelsView({ c }: { c: MyCustomersData }) {
  const [open, setOpen] = useState<string | null>(null);
  // channels that sold nothing in the period are left out
  const ch = { ...c.channels, rows: c.channels.rows.filter((r) => r.sales > 0) };
  const change = ch.prev_sales ? ch.sales / ch.prev_sales - 1 : null;
  const up = ch.rows.filter((r) => r.change != null && r.sales >= 0.03 * ch.sales).sort((a, b) => (b.change ?? 0) - (a.change ?? 0));
  const best = up[0], worst = up[up.length - 1];
  return (
    <div className="flex flex-col gap-3">
      <Hero>
        <div className="text-[12px] uppercase tracking-wider opacity-80">Sales by channel · {c.label}</div>
        <div className="mt-1 flex items-baseline gap-2"><span className="num text-[34px] font-semibold leading-none">{kes(ch.sales)}</span>
          {change != null && <span className="num text-[14px] font-semibold">{change >= 0 ? "▲" : "▼"} {Math.abs(Math.round(change * 100))}%</span>}</div>
        <div className="mt-1 text-[12.5px] opacity-90">against {c.prev_label} ({kes(ch.prev_sales)})</div>
      </Hero>
      {(best || ch.rows[0]) && (
        <Panel title="What stands out">
          <ul className="flex flex-col gap-1.5 text-[13.5px]">
            {ch.rows[0] && <li><b>{ch.rows[0].name}</b> brings {pct(ch.rows[0].share)} of sales from {ch.rows[0].outlets} outlets.</li>}
            {best && best.change! > 0 && <li><b>{best.name}</b> is growing fastest: <span className="t-good">▲ {Math.round(best.change! * 100)}%</span>.</li>}
            {worst && worst !== best && worst.change! < 0 && <li><b>{worst.name}</b> is down <span className="t-act">▼ {Math.abs(Math.round(worst.change! * 100))}%</span>: check stock and visits there.</li>}
          </ul>
        </Panel>
      )}
      <Panel title="Channels" note={`Share of sales ${c.label.toLowerCase().startsWith("this") ? c.label.toLowerCase() : `on ${c.label}`}, change against ${c.prev_label}.`}>
        <ul className="divide-y divide-line">
          {ch.rows.map((r) => (
            <li key={r.name} className="py-2.5">
              <button type="button" onClick={() => setOpen(open === r.name ? null : r.name)} aria-expanded={open === r.name} className="block w-full text-left">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="flex min-w-0 items-center gap-1 truncate text-[14px] font-semibold">{r.name}<ChevronDown className={clsx("size-4 shrink-0 text-muted transition", open === r.name && "rotate-180")} /></span>
                  <span className="flex shrink-0 items-baseline gap-2"><span className="num text-[14px] font-semibold">{kesN(r.sales)}</span><Delta v={r.change} /></span>
                </div>
                <Share v={r.share} />
                <div className="mt-1 flex gap-3 text-[11.5px] text-muted">
                  <span>{r.share != null && r.share > 0 && r.share < 0.01 ? "<1%" : pct(r.share)} of sales</span><span className="font-semibold text-accent">{r.outlets} outlets</span><span>ABV {kesN(r.abv)}</span><span>LPPC {dec(r.lppc)}</span>
                </div>
              </button>
              {open === r.name && <ChannelOutletList name={r.name} period={c.period} region={c.region} />}
            </li>
          ))}
        </ul>
      </Panel>
    </div>
  );
}

function ProductList({ items, value }: { items: MyProduct[]; value: (p: MyProduct) => React.ReactNode }) {
  return (
    <ul className="divide-y divide-line">
      {items.map((p, i) => (
        <li key={p.name} className="flex items-center gap-3 py-2">
          <span className="num w-5 shrink-0 text-center text-[12px] font-semibold text-muted">{i + 1}</span>
          <div className="min-w-0 flex-1">
            <div className="truncate text-[13.5px] font-medium">{plain(p.name)}</div>
            <div className="truncate text-[11.5px] text-muted">{p.owner === "partner" && <span className="mr-1 rounded bg-[var(--s2)]/15 px-1 py-px text-[10px] font-semibold text-[var(--s2)]">Partner</span>}{p.brand} · {p.category}</div>
          </div>
          <div className="shrink-0 text-right">{value(p)}</div>
        </li>
      ))}
    </ul>
  );
}

function ProductsView({ c }: { c: MyCustomersData }) {
  const p = c.products;
  const lead = p.top[0], rise = p.risers[0], fall = p.fallers[0], cat = p.categories[0];
  return (
    <div className="flex flex-col gap-3">
      <Hero>
        <div className="text-[12px] uppercase tracking-wider opacity-80">Products · {c.label}</div>
        <div className="mt-1 flex items-baseline gap-2"><span className="num text-[34px] font-semibold leading-none">{p.count}</span><span className="text-[15px] opacity-90">products sold</span></div>
        <div className="mt-1 text-[12.5px] opacity-90">{kes(p.sales)} across {p.categories.filter((x) => x.sales > 0).length} categories</div>
        {p.owners.length === 2 && p.sales > 0 && (
          <div className="mt-4">
            <div className="flex h-2.5 overflow-hidden rounded-full" style={{ background: "rgba(255,255,255,.2)" }}>
              <div className="h-full bg-white" style={{ width: `${(p.owners[0].share ?? 0) * 100}%` }} />
            </div>
            <div className="mt-1.5 flex justify-between text-[12px]">
              <span><b>{pct(p.owners[0].share)}</b> Kim-Fay brands</span><span className="opacity-85"><b>{pct(p.owners[1].share)}</b> partner brands</span>
            </div>
          </div>
        )}
      </Hero>
      <Panel title="Insights" note={`Against ${c.prev_label}.`}>
        <ul className="flex flex-col gap-1.5 text-[13.5px]">
          {p.owners.length === 2 && <li><b>Partner brands</b> are {pct(p.owners[1].share)} of sales{p.owners[1].change != null ? <> (<Delta v={p.owners[1].change} />)</> : null}{p.owners[1].brands[0] ? <>, led by <b>{p.owners[1].brands[0].name}</b></> : null}.</li>}
          {cat && <li><b>{cat.name}</b> is the biggest category: {pct(cat.share)} of sales{cat.change != null ? <> (<Delta v={cat.change} />)</> : null}.</li>}
          {lead && <li><b>{plain(lead.name)}</b> sells most: {kes(lead.sales)}, in {lead.outlets} {lead.outlets === 1 ? "outlet" : "outlets"}.</li>}
          {rise && <li>Biggest rise: <b>{plain(rise.name)}</b>, <span className="t-good">+{kes(rise.diff)}</span>.</li>}
          {fall && <li>Biggest fall: <b>{plain(fall.name)}</b>, <span className="t-act">−{kes(-fall.diff)}</span>. Check stock and push it on the next visits.</li>}
        </ul>
      </Panel>
      {p.owners.map((o) => (
        <Panel key={o.key} title={o.label} note={o.key === "kimfay" ? "Our own brands." : "Brands Kim-Fay distributes for partners."}>
          <div className="flex items-baseline justify-between gap-2">
            <span className="num text-[22px] font-semibold">{kes(o.sales)}</span>
            <span className="flex items-baseline gap-2 text-[12px] text-muted">{pct(o.share)} of sales <Delta v={o.change} /></span>
          </div>
          {o.brands.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {o.brands.filter((b) => b.sales > 0).slice(0, 8).map((b) => (
                <span key={b.name} className={clsx("rounded-full px-2 py-0.5 text-[11.5px] font-medium", o.key === "kimfay" ? "bg-accent-soft text-accent" : "bg-panel-2 text-muted")}>{b.name} · {kesN(b.sales)}</span>
              ))}
            </div>
          )}
          <ul className="mt-2 divide-y divide-line">
            {o.categories.filter((x) => x.sales > 0).map((x) => (
              <li key={x.name} className="py-2">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="min-w-0 truncate text-[13.5px] font-medium">{x.name}</span>
                  <span className="flex shrink-0 items-baseline gap-2"><span className="num text-[13.5px] font-semibold">{kesN(x.sales)}</span><Delta v={x.change} /></span>
                </div>
                <Share v={o.sales ? x.sales / o.sales : null} tone={o.key === "kimfay" ? "accent" : "good"} />
                <div className="mt-0.5 text-[11px] text-muted">{o.sales ? (x.sales / o.sales < 0.01 ? "<1%" : pct(x.sales / o.sales)) : "—"} of {o.key === "kimfay" ? "Kim-Fay" : "partner"} sales</div>
              </li>
            ))}
          </ul>
          {o.categories.some((x) => x.sales <= 0) && <p className="mt-1 text-[11.5px] text-muted">No sales {c.label.toLowerCase().startsWith("this") ? c.label.toLowerCase() : `on ${c.label}`}: {o.categories.filter((x) => x.sales <= 0).map((x) => x.name).join(", ")}.</p>}
        </Panel>
      ))}
      <Panel title="Best sellers"><ProductList items={p.top} value={(x) => <><div className="num text-[13.5px] font-semibold">{kesN(x.sales)}</div><Delta v={x.change} /></>} /></Panel>
      {p.risers.length > 0 && <Panel title="Rising"><ProductList items={p.risers} value={(x) => <div className="num text-[13px] font-semibold t-good">+{kesN(x.diff)}</div>} /></Panel>}
      {p.fallers.length > 0 && <Panel title="Falling"><ProductList items={p.fallers} value={(x) => <div className="num text-[13px] font-semibold t-act">−{kesN(-x.diff)}</div>} /></Panel>}
      <Panel title="Widest reach" note="Bought by the most outlets."><ProductList items={p.reach} value={(x) => <div className="num text-[13px] font-semibold">{x.outlets} outlets</div>} /></Panel>
    </div>
  );
}

/** The Customers tab: a row of sections, an optional region filter, then the section. */
function CustomersView({ period, dsr, section, setSection, region, setRegion }: {
  period: Period; dsr: boolean; section: CustSection; setSection: (s: CustSection) => void; region: string | null; setRegion: (r: string | null) => void;
}) {
  const qc = useQuery({ queryKey: ["my-customers", period, region], queryFn: () => api.myCustomers(period, region), enabled: section !== "unvisited", staleTime: 60_000, refetchInterval: 10 * 60_000 });
  const qu = useQuery({ queryKey: ["my-unvisited", period], queryFn: () => api.myUnvisited(period), enabled: section === "unvisited", staleTime: 60_000, refetchInterval: 5 * 60_000 });
  const regions = qc.data?.regions ?? [];
  const loading = <div className="flex flex-col gap-3"><div className="h-40 animate-pulse rounded-3xl bg-grid" />{[0, 1, 2].map((i) => <div key={i} className="h-20 animate-pulse rounded-3xl bg-grid" />)}</div>;
  const error = (what: string) => <p className="rounded-2xl bg-act-bg px-3 py-3 text-[14px] text-act">Couldn&apos;t load {what}. Check your connection and try again.</p>;
  const u = qu.data && region ? { ...qu.data, regions: qu.data.regions.filter((g) => g.region === region) } : qu.data;
  return (
    <div className="flex flex-col gap-3">
      <div role="tablist" aria-label="Customer reports" className="grid grid-cols-4 gap-1 rounded-2xl border border-line bg-panel p-1 shadow-sm">
        {CUST_SECTIONS.map(([v, l]) => (
          <button key={v} type="button" role="tab" aria-selected={section === v} onClick={() => setSection(v)}
            className={clsx("rounded-xl py-2 text-[13px] font-semibold transition", section === v ? "bg-accent text-white shadow" : "text-muted")}>{l}</button>
        ))}
      </div>
      {!dsr && regions.length > 1 && (
        <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1">
          {[null, ...regions].map((x) => (
            <button key={x ?? "all"} type="button" onClick={() => setRegion(x)}
              className={clsx("shrink-0 rounded-full border px-3.5 py-1.5 text-[13px] font-medium", region === x ? "border-ink bg-ink text-panel" : "border-line bg-panel text-muted")}>{x ?? "All regions"}</button>
          ))}
        </div>
      )}
      {section === "unvisited" ? (
        qu.isLoading || (!u && !qu.isError) ? loading : qu.isError || !u ? error("unvisited outlets") : <UnvisitedView key={`${period}-${region}`} u={u} self={dsr} />
      ) : qc.isLoading || (!qc.data && !qc.isError) ? loading : qc.isError || !qc.data ? error("customer figures") : (
        section === "key" ? <KeyView key={region ?? "all"} k={qc.data.key} self={dsr} /> : section === "channels" ? <ChannelsView c={qc.data} /> : <ProductsView c={qc.data} />
      )}
      {section === "key" && <p className="-mt-1 px-1 text-[11.5px] text-muted">80/20 is month on month, so the Today / week / month buttons don&apos;t change it.</p>}
    </div>
  );
}


type Tab = "home" | "route" | "alerts" | "customers" | "road" | "more" | "profile";

/**
 * MyGTApp, in the KF Sight GT module design. Each person sees their own part of the business:
 *  - Sales rep (DSR): Today (my numbers), Route (today's outlets), Customers, Road to 30K, Profile.
 *  - ASM / RSM: Team (reps lowest first, tap for a rep), Alerts, Customers, 30K, Profile. RSMs with several regions start from the regions.
 *  - NSM, managers (view only) and admin: nationwide, then region, then rep.
 * View only: check-ins and skips stay in the SFA.
 */
export default function MyGtApp() {
  const { user, signOut } = useAuth();
  const dsr = user.role === "dsr";
  const viewer = user.role === "viewer";
  const national = user.role === "admin" || user.role === "nsm" || viewer;
  const hasAlerts = !dsr && !viewer;
  const [period, setPeriod] = useState<Period>("day");
  const [tab, setTab] = useState<Tab>("home");
  const [custSection, setCustSection] = useState<CustSection>("key");
  const [custRegion, setCustRegion] = useState<string | null>(null);
  const [nav, setNav] = useState<{ region?: string; rep?: string; route?: boolean }>({});
  const [framed, setFramed] = useState<{ href: string; label: string } | null>(null);
  const q = useQuery({ queryKey: ["my", period], queryFn: () => api.my(period), staleTime: 60_000, refetchInterval: 5 * 60_000 });
  const qa = useQuery({ queryKey: ["my-alerts"], queryFn: api.myAlerts, enabled: hasAlerts, staleTime: 60_000, refetchInterval: 5 * 60_000 });
  const d = q.data;
  const todayIso = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  const stale = !!d && d.day !== todayIso;
  setDayWord(stale && d ? `on ${new Date(`${d.day}T00:00`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" })}` : "today");
  const alerts = qa.data;
  const badge = alerts ? alerts.counts.late + (alerts.noon_ready ? alerts.counts.missing : 0) : 0;
  const note = useAlertNotifications(hasAlerts ? alerts : undefined);

  // lets phones install it (home-screen icon, full screen) where the browser allows it: HTTPS, or localhost
  useEffect(() => {
    if ("serviceWorker" in navigator && window.isSecureContext) navigator.serviceWorker.register("/mygt-sw.js").catch(() => {});
  }, []);

  const reps = useMemo(() => d?.reps ?? [], [d]);
  const regions = useMemo(() => [...new Set(reps.map((r) => r.region))], [reps]);
  const multi = !dsr && (national || regions.length > 1);
  const rep = dsr ? reps[0] : reps.find((r) => r.key === nav.rep);
  const regionReps = (name?: string) => (name ? reps.filter((r) => r.region === name) : reps);
  const top = () => window.scrollTo({ top: 0 });
  const go = (n: typeof nav) => { setNav(n); top(); };
  const open = (t: Tab) => { setTab(t); if (t === "home" && tab === "home") setNav({}); if (t === "more") setFramed(null); top(); };
  const periods: [Period, string][] = PERIODS.map(([v, l]) => [v, v === "day" && stale ? "Latest day" : l]);
  const areaTitle = user.role === "asm" && user.subregions.length ? user.subregions.join(" · ") : regions.length === 1 ? regions[0] : "Your area";

  const alertNote = hasAlerts && alerts && badge > 0 ? (
    <button type="button" onClick={() => open("alerts")} className="flex w-full items-center gap-2.5 rounded-[14px] border border-[#F3D9A8] bg-watch-bg px-3.5 py-3 text-left text-ink dark:border-watch/30">
      <AlarmClock className="size-5 shrink-0 text-watch" />
      <span className="min-w-0 flex-1 text-[13px]">
        {[alerts.counts.late ? `${alerts.counts.late} late check-in${alerts.counts.late === 1 ? "" : "s"}` : null,
          alerts.noon_ready && alerts.counts.missing ? `${alerts.counts.missing} not in by noon` : null].filter(Boolean).map((x, i) => <span key={i}>{i ? " · " : ""}{i ? x : <b>{x}</b>}</span>)}
      </span>
      <ChevronRight className="size-4 shrink-0 text-watch" />
    </button>
  ) : null;

  const navItems: { t: Tab; label: string; icon: React.ReactNode }[] = [
    { t: "home", label: dsr ? "Today" : multi && !nav.region ? "Overview" : "Team", icon: dsr ? <Home className="size-6" /> : <Users className="size-6" /> },
    ...(dsr ? [{ t: "route" as Tab, label: "Route", icon: <RouteIcon className="size-6" /> }] : []),
    // Alerts: opened from the bell in the header (with the count), so no tab here
    { t: "customers", label: "Customers", icon: <Store className="size-6" /> },
    { t: "road", label: "30K", icon: <BarChart3 className="size-6" /> },
    ...(user.role === "admin" ? [{ t: "more" as Tab, label: "More", icon: <LayoutGrid className="size-6" /> }] : []),
    { t: "profile", label: "Profile", icon: <UserIcon className="size-6" /> },
  ];

  const noReps = <p className="rounded-2xl border border-line bg-panel px-4 py-6 text-center text-[14px] text-muted">{dsr ? "Your account isn't linked to a rep in today's sales report yet. Ask the CCC admin to check it." : "No reps in your area on the latest sales report."}</p>;
  const staleNote = stale && d ? <div className="rounded-xl bg-watch-bg px-3 py-2 text-[12.5px] text-watch">No figures for today yet. These are the latest, from {new Date(`${d.day}T00:00`).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "short" })}.</div> : null;
  const periodPills = (
    <div role="tablist" aria-label="Period" className="grid grid-cols-3 rounded-xl bg-line p-1">
      {periods.map(([v, l]) => <button key={v} type="button" role="tab" aria-selected={period === v} onClick={() => setPeriod(v)} className={clsx("h-10 rounded-[9px] text-[12.5px] font-semibold", period === v ? "bg-panel text-accent shadow-sm" : "text-muted")}>{l}</button>)}
    </div>
  );

  let body: React.ReactNode;
  if (tab === "route" && dsr) body = <RouteView rep={null} />;
  else if (tab === "road") body = <RoadView />;
  else if (tab === "more" && user.role === "admin") body = framed ? <PageFrame href={framed.href} label={framed.label} onBack={() => { setFramed(null); top(); }} /> : <MoreView onOpen={(href, label) => { setFramed({ href, label }); top(); }} />;
  else if (tab === "profile") body = <ProfileView user={user} onSignOut={signOut} />;
  else if (tab === "alerts" && hasAlerts) {
    body = (
      <>
        <div><div className="text-[13px] text-muted">{alerts ? alerts.day_label : "…"}</div><h1 className="text-[20px] font-bold leading-tight">Alerts</h1></div>
        {note.perm === "default" && (
          <button type="button" onClick={note.ask} className="inline-flex items-center justify-center gap-2 rounded-2xl border border-accent/40 bg-accent-soft/40 py-2.5 text-[14px] font-medium text-accent"><BellRing className="size-4" />Notify me on this device</button>
        )}
        {qa.isLoading || (!alerts && !qa.isError) ? <Loading /> : qa.isError || !alerts ? <Failed what="the alerts" /> : !alerts.regions.length ? <p className="rounded-2xl border border-line bg-panel px-4 py-6 text-center text-[14px] text-muted">No reps in your area on the latest sales report.</p> : <AlertsView a={alerts} />}
      </>
    );
  } else if (tab === "customers") {
    body = (
      <>
        <div><div className="text-[13px] text-muted">{dsr ? "Your customers" : national ? "Nationwide" : user.role_label}</div><h1 className="text-[20px] font-bold leading-tight">Customers</h1></div>
        {periodPills}
        <CustomersView period={period} dsr={dsr} section={custSection} setSection={setCustSection} region={custRegion} setRegion={setCustRegion} />
      </>
    );
  } else if (q.isLoading || (!d && !q.isError)) body = <Loading />;
  else if (q.isError || !d) body = <Failed what="your figures" />;
  else if (!reps.length) body = noReps;
  else if (dsr && rep) body = <>{staleNote}<DsrHome r={rep} d={d} period={period} setPeriod={setPeriod} user={user} onRoute={() => open("route")} periods={periods} /></>;
  else if (rep && nav.route) body = <RouteView rep={rep.key} onBack={() => go({ region: nav.region, rep: rep.key })} />;
  else if (rep) body = <RepDetail r={rep} d={d} rank={rankIn(regionReps(rep.region), rep.key)} onBack={() => go({ region: nav.region })} onRoute={() => go({ region: nav.region, rep: rep.key, route: true })} />;
  else if (multi && !nav.region) body = <>{staleNote}<RegionsList title={national ? "Kenya" : "My regions"} kicker={`${user.role_label} · ${when2(period)}`} reps={reps} d={d} onRegion={(x) => go({ region: x })} alertNote={alertNote} periods={periods} period={period} setPeriod={setPeriod} /></>;
  else body = <>{staleNote}<TeamView key={nav.region ?? "area"} title={nav.region ? nav.region : "My team"} kicker={`${nav.region ? "Region" : `${user.role_label} · ${areaTitle}`} · ${when2(period)}`} reps={regionReps(nav.region)} d={d} onRep={(k) => go({ region: nav.region, rep: k })} alertNote={nav.region && multi ? null : alertNote} periods={periods} period={period} setPeriod={setPeriod} /></>;

  const backToRegions = multi && nav.region && !nav.rep && tab === "home";

  return (
    <div className="mx-auto flex min-h-dvh max-w-md flex-col bg-bg">
      <header className="sticky top-0 z-20 flex items-center justify-between border-b border-line bg-panel px-4 pb-2.5 pt-[max(0.875rem,env(safe-area-inset-top))]">
        <button type="button" onClick={() => { setTab("home"); setNav({}); top(); }} aria-label="Home" className="flex items-center"><KimFayMark className="h-[38px] px-1.5 py-1" /></button>
        <div className="flex items-center gap-2">
          {hasAlerts && (
            <button type="button" onClick={() => open("alerts")} aria-label="Alerts" className="relative grid size-11 place-items-center rounded-xl bg-accent-soft text-accent">
              <Bell className="size-[22px]" />{badge > 0 && <span className="num absolute -right-1 -top-1 min-w-[18px] rounded-full bg-[var(--act)] px-1 text-center text-[10.5px] font-semibold leading-[18px] text-white dark:text-[#2a0f0c]">{badge}</span>}
            </button>
          )}
          <button type="button" onClick={() => open("profile")} aria-label="Profile" className="grid size-11 place-items-center rounded-full bg-[#0A2A5C] text-[15px] font-semibold text-white">{initials(user.name)}</button>
        </div>
      </header>

      <main className="flex flex-1 flex-col gap-3.5 px-4 pb-28 pt-4">
        {backToRegions && <button type="button" onClick={() => go({})} className="-mb-1 self-start text-[13px] font-semibold text-accent">← All regions</button>}
        {body}
        {d?.as_of && (tab === "home") && <p className="px-1 text-[11.5px] text-muted">Updated {d.as_of}, {new Date(`${d.day}T00:00`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" })}</p>}
      </main>

      <nav aria-label="MyGTApp" className="fixed inset-x-0 bottom-0 z-20 border-t border-line bg-panel pb-[max(10px,env(safe-area-inset-bottom))]">
        <div className="mx-auto grid h-[66px] max-w-md" style={{ gridTemplateColumns: `repeat(${navItems.length}, minmax(0, 1fr))` }}>
          {navItems.map((n) => (
            <button key={n.t} type="button" onClick={() => open(n.t)} aria-current={tab === n.t ? "page" : undefined}
              className={clsx("flex flex-col items-center justify-center gap-1 text-[11px]", tab === n.t ? "font-semibold text-accent" : "font-medium text-muted")}>
              {n.icon}{n.label}
            </button>
          ))}
        </div>
      </nav>
    </div>
  );
}

const when2 = (p: Period) => (p === "day" ? "today" : p === "week" ? "this week" : "this month");
