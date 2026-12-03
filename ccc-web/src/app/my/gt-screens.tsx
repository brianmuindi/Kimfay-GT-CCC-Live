"use client";

/**
 * MyGTApp screens in the KF Sight GT module design (artboards 42–46):
 *  42 DSR home (my numbers) · 43 DSR route & adherence (PJP) · 44 ASM team · 45 rep drill-down · 46 Road to 30K.
 * View only: check-ins and skips are recorded in the SFA.
 */
import { useMemo, useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import clsx from "clsx";
import { AlertTriangle, ArrowLeft, CalendarOff, ChevronRight, ClipboardList, Clock3, Combine, Gauge, GitCompareArrows, KeyRound, LayoutDashboard, Layers, ListChecks, LogOut, MapPinned, MessageCircle, MessageCircleQuestion, MessagesSquare, NotebookPen, Route as RouteIcon, Rows3, Settings as SettingsIcon, Store, Trophy, Upload, UserCog, Users as UsersIcon } from "lucide-react";
import { ThemeSwitch } from "@/components/theme-switch";
import { api, type MyData, type MyRep, type MyRoadData, type MyRouteData, type MyRouteOutlet, type User } from "@/lib/api";
import {
  agg, dec, figOf, firstName, initials, kes, kesN, pct, ratio, toneOf, when,
  type Period, type Rank, type Tone,
} from "./gt-lib";

const BLUE = "#0058B8";
const TXT: Record<Tone, string> = { good: "text-good", watch: "text-watch", act: "text-act", none: "text-ink" };
const BAR: Record<Tone, string> = { good: "bg-[var(--good)]", watch: "bg-[var(--watch)]", act: "bg-[var(--act)]", none: "bg-accent" };
const CHIP: Record<Tone, string> = { good: "bg-good-bg text-good", watch: "bg-watch-bg text-watch", act: "bg-act-bg text-act", none: "bg-accent-soft text-accent" };
/** watch band for a KPI: below target but within 85% of it */
const tone = (v: number | null | undefined, t: number | null | undefined): Tone => (v == null || !t ? "none" : v >= t - 1e-9 ? "good" : v >= t * 0.85 ? "watch" : "act");
const num = (n: number) => n.toLocaleString("en-KE");
const toMin = (hm: string) => { const [h, m] = hm.split(":").map(Number); return h * 60 + m; };
const ampm = (hm: string) => { const [h, m] = hm.split(":").map(Number); return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`; };

// ---------- shared pieces ----------

export function Segmented<T extends string>({ items, value, onChange, label }: { items: [T, string][]; value: T; onChange: (v: T) => void; label: string }) {
  return (
    <div role="tablist" aria-label={label} className="grid rounded-xl bg-line p-1" style={{ gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))` }}>
      {items.map(([v, l]) => (
        <button key={v} type="button" role="tab" aria-selected={value === v} onClick={() => onChange(v)}
          className={clsx("h-10 truncate rounded-[9px] px-1 text-[12.5px] font-semibold transition", value === v ? "bg-panel text-accent shadow-sm" : "text-muted")}>{l}</button>
      ))}
    </div>
  );
}

function BlueCard({ children, className }: { children: React.ReactNode; className?: string }) {
  return <section className={clsx("rise flex flex-col gap-2 rounded-2xl p-4 text-white", className)} style={{ background: BLUE }}>{children}</section>;
}
function WhiteBar({ value }: { value: number | null }) {
  return <div className="h-2 rounded bg-white/20"><div className="h-2 rounded bg-white" style={{ width: `${Math.max(0, Math.min(100, (value ?? 0) * 100))}%` }} /></div>;
}
function Tile({ v, l }: { v: string; l: string }) {
  return <div className="min-w-0 rounded-[10px] bg-white/[.12] px-1 py-2 text-center"><div className="num truncate text-[17px] font-bold">{v}</div><div className="truncate text-[11px] text-[#CFE1F7]">{l}</div></div>;
}
function Panel({ children, className }: { children: React.ReactNode; className?: string }) {
  return <section className={clsx("rise rounded-2xl border border-line bg-panel", className)}>{children}</section>;
}
function Bar({ value, t = "none" }: { value: number | null; t?: Tone }) {
  return <div className="h-1.5 rounded-full bg-accent-soft"><div className={clsx("h-1.5 rounded-full", BAR[t])} style={{ width: `${Math.max(value ? 2 : 0, Math.min(100, (value ?? 0) * 100))}%` }} /></div>;
}
function Callout({ children, onClick, icon }: { children: React.ReactNode; onClick?: () => void; icon?: React.ReactNode }) {
  const body = <>{icon ?? <AlertTriangle className="size-5 shrink-0 text-watch" />}<span className="min-w-0 flex-1 text-[13px]">{children}</span>{onClick && <ChevronRight className="size-4 shrink-0 text-watch" />}</>;
  const cls = "flex w-full items-center gap-2.5 rounded-[14px] border border-[#F3D9A8] bg-watch-bg px-3.5 py-3 text-left text-ink dark:border-watch/30";
  return onClick ? <button type="button" onClick={onClick} className={cls}>{body}</button> : <div className={cls}>{body}</div>;
}
export function Loading() {
  return <div className="flex flex-col gap-3"><div className="h-36 animate-pulse rounded-2xl bg-line" />{[0, 1, 2].map((i) => <div key={i} className="h-20 animate-pulse rounded-2xl bg-line" />)}</div>;
}
export function Failed({ what }: { what: string }) {
  return <p className="rounded-2xl bg-act-bg px-3 py-3 text-[14px] text-act">Couldn&apos;t load {what}. Check your connection and try again.</p>;
}

/** Check-in chip: green on time, amber late, red not in. */
function CheckinChip({ r, by }: { r: MyRep; by: string }) {
  const t = r.first_checkin;
  const late = t && toMin(t) > toMin(by);
  const c: Tone = !t ? "act" : late ? "watch" : "good";
  return <span className={clsx("shrink-0 whitespace-nowrap rounded-lg px-2 py-[3px] text-[11px] font-bold", CHIP[c])}>{t ? `In ${ampm(t).replace(" AM", "").replace(" PM", "pm")}` : "Not in"}</span>;
}

/**
 * Active customers are judged per route day: every rep should have at least `targets.active_day` (25) outlets buying
 * each day they work. Today: today's count. This week / month: the average per day worked (each day's buyers, summed,
 * ÷ days worked). `value` is null when the rep hasn't worked in the period.
 */
function activeDay(r: MyRep, d: MyData) {
  const aim = d.targets.active_day ?? 25;
  const value = d.period === "day" ? (r.days_worked ? r.active.period : null) : r.days_worked ? r.orders / r.days_worked : null;
  return { aim, value, fill: value == null ? null : value / aim };
}
/** The same for a group of reps: today, the outlets buying against the aim × reps out; otherwise the average per rep-day. */
function activeDayGroup(rs: MyRep[], d: MyData) {
  const aim = d.targets.active_day ?? 25;
  const worked = rs.filter((r) => r.days_worked > 0);
  if (d.period === "day") {
    const sum = worked.reduce((n, r) => n + r.active.period, 0);
    return { aim, value: sum, target: aim * worked.length, perDay: worked.length ? sum / worked.length : null };
  }
  const days = worked.reduce((n, r) => n + r.days_worked, 0);
  const perDay = days ? worked.reduce((n, r) => n + r.orders, 0) / days : null;
  return { aim, value: perDay, target: aim, perDay };
}
const one = (v: number | null) => (v == null ? "—" : (Math.floor(v * 10) / 10).toFixed(1).replace(/\.0$/, ""));
const activeLabel = (d: MyData) => (d.period === "day" ? `Active customers ${when(d.period)}` : `Active customers a day · ${d.period === "week" ? "this week" : "this month"}`);

// ---------- 42 · DSR home ----------

export function DsrHome({ r, d, period, setPeriod, user, onRoute, periods }: {
  r: MyRep; d: MyData; period: Period; setPeriod: (p: Period) => void; user: User; onRoute: () => void; periods: [Period, string][];
}) {
  const route = useQuery({ queryKey: ["my-route", "me"], queryFn: () => api.myRoute(null), staleTime: 60_000, refetchInterval: 5 * 60_000 });
  const t = d.targets;
  const f = figOf(r);
  const act = activeDay(r, d);
  const w = when(d.period);
  const strike = r.active.universe ? r.active.last30 / r.active.universe : null;
  const kpis: { label: string; value: string; sub: string; t: Tone }[] = [
    { label: "Route adherence", value: pct(r.adherence), sub: `${r.on_plan} of ${r.planned} planned · target ${pct(t.adherence)}`, t: tone(r.adherence, t.adherence) },
    { label: "Productivity", value: pct(r.productivity), sub: `${r.buying} of ${r.visits} visits ordered · target ${pct(t.productivity)}`, t: tone(r.productivity, t.productivity) },
    { label: "LPPC", value: dec(r.lppc), sub: `lines per order · target ${t.lppc}`, t: tone(r.lppc, t.lppc) },
    d.period === "month"
      ? { label: "Strike on PJP", value: pct(strike), sub: r.active.universe ? `${r.active.last30} of ${r.active.universe} route outlets bought` : "no route plan loaded", t: "none" as Tone }
      : { label: "Off-route visits", value: String(r.off_route), sub: d.period === "day" ? "not on today's PJP" : "not on PJP", t: (r.off_route ? "act" : "good") as Tone },
    { label: "Sales", value: kesN(f.sales), sub: f.target ? `${pct(f.achievement)} of KES ${kesN(f.target)}` : "no sales target loaded", t: tone(f.achievement, f.target ? 1 : null) },
    { label: "ABV", value: f.abv == null ? "—" : kesN(f.abv), sub: f.abvTarget ? `per order · target ${kesN(f.abvTarget)}` : `per order · ${f.orders} orders`, t: tone(f.abv, f.abvTarget) },
  ];
  const rt = route.data;

  return (
    <div className="flex flex-col gap-3.5">
      <div className="flex flex-col gap-1.5">
        <div className="text-[13px] text-muted">{greeting()}, {firstName(user.name)}</div>
        <h1 className="text-[20px] font-bold leading-tight">My numbers</h1>
        <span className="self-start rounded-[10px] bg-accent-soft px-2.5 py-1 text-[12px] font-semibold text-accent">{r.subregion}{r.routes_today?.[0] ? ` · ${r.routes_today[0]}` : ""}</span>
      </div>

      <Segmented label="Period" items={periods} value={period} onChange={setPeriod} />

      <BlueCard>
        <span className="text-[13px] text-[#CFE1F7]">{activeLabel(d)}</span>
        <div className="flex items-baseline gap-2">
          <span className="num text-[32px] font-bold tracking-tight">{d.period === "day" ? num(r.active.period) : one(act.value)}</span>
          <span className="text-[14px] text-[#CFE1F7]">of {act.aim} a day target</span>
        </div>
        <WhiteBar value={act.fill} />
        <span className="text-[12px] text-[#CFE1F7]">
          {d.period === "day"
            ? (act.value == null ? "Not out today yet" : act.value >= act.aim ? "Today's target reached" : `${act.aim - act.value} more outlets to buy today`)
            : `${r.days_worked} day${r.days_worked === 1 ? "" : "s"} worked · ${num(r.active.period)} different outlets ${w}`}
          {` · ${num(r.active.month)} different outlets this month`}
        </span>
      </BlueCard>

      <div className="grid grid-cols-2 gap-2.5">
        {kpis.map((k) => (
          <div key={k.label} className="rise flex min-w-0 flex-col gap-1 rounded-[14px] border border-line bg-panel px-3.5 py-3">
            <span className="truncate text-[12px] font-semibold text-muted">{k.label}</span>
            <span className={clsx("num text-[22px] font-bold leading-tight", TXT[k.t])}>{k.value}</span>
            <span className="text-[12px] leading-snug text-muted">{k.sub}</span>
          </div>
        ))}
      </div>

      {(
        <Panel className="flex flex-col gap-2.5 p-3.5">
          <div className="flex items-baseline justify-between gap-2">
            <h2 className="text-[15px] font-semibold">Today&apos;s route</h2>
            <span className="text-[12px] text-muted">{rt?.first_checkin ? `Checked in ${ampm(rt.first_checkin)}` : rt ? "Not checked in yet" : ""}</span>
          </div>
          {rt ? (
            <>
              <div className="flex justify-between text-[13px]"><span>{rt.counts.on_plan} of {rt.counts.planned} planned outlets visited</span><span className="font-bold">{pct(rt.adherence)}</span></div>
              <Bar value={rt.adherence} t="none" />
              <div className="flex items-center justify-between gap-2.5 rounded-[10px] bg-bg px-3 py-2.5">
                <span className="flex min-w-0 flex-col gap-0.5">
                  <span className="text-[12px] text-muted">{rt.has_todo_list ? "Still to visit" : "Orders today"}</span>
                  <span className="truncate text-[14px] font-semibold">{rt.has_todo_list ? `${rt.counts.to_visit} outlets` : `${rt.counts.ordered} outlets · ${rt.counts.off_plan} off-plan`}</span>
                </span>
                <button type="button" onClick={onRoute} className="flex h-10 shrink-0 items-center rounded-[10px] px-3.5 text-[13px] font-semibold text-white" style={{ background: BLUE }}>Open route</button>
              </div>
            </>
          ) : route.isError ? <span className="text-[13px] text-muted">Route not available.</span> : <div className="h-16 animate-pulse rounded-xl bg-line" />}
        </Panel>
      )}

      {rt && rt.has_todo_list && rt.dormant_on_plan > 0 && (
        <Callout onClick={onRoute}><b>{rt.dormant_on_plan} outlet{rt.dormant_on_plan === 1 ? "" : "s"} on today&apos;s plan</b> haven&apos;t bought in {rt.dormant_days} days. Push them first.</Callout>
      )}
      {d.area && (
        <p className="px-1 text-[12px] text-muted">
          You rank #{d.area.rank.active?.rank ?? "—"} for active customers and #{d.area.rank.adherence?.rank ?? "—"} for adherence among {d.area.region.reps} reps in {d.area.region.name}.
        </p>
      )}
    </div>
  );
}
const greeting = () => { const h = new Date().getHours(); return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening"; };

// ---------- 43 · route & adherence ----------

type RouteTab = "all" | "to_visit" | "ordered" | "off_plan";
const STATUS: Record<MyRouteOutlet["status"], { label: string; cls: string }> = {
  ordered: { label: "Ordered", cls: "bg-good-bg text-good" },
  to_visit: { label: "To visit", cls: "bg-accent-soft text-accent" },
  off_plan: { label: "Off-plan", cls: "bg-[#EFEAFB] text-[#4A2FA8] dark:bg-[#2a2246] dark:text-[#c4b5fd]" },
};
const lastOrder = (o: MyRouteOutlet, dormant: number) =>
  o.days_since == null ? "no order on record" : o.days_since >= dormant ? `no order in ${o.days_since} days` : o.days_since === 0 ? "ordered today" : `last order ${o.days_since} day${o.days_since === 1 ? "" : "s"} ago`;

export function RouteView({ rep, onBack }: { rep: string | null; onBack?: () => void }) {
  const q = useQuery({ queryKey: ["my-route", rep ?? "me"], queryFn: () => api.myRoute(rep), staleTime: 60_000, refetchInterval: 5 * 60_000 });
  const [tab, setTab] = useState<RouteTab>("all");
  if (q.isLoading || (!q.data && !q.isError)) return <Loading />;
  if (q.isError || !q.data) return <Failed what="the route" />;
  const r = q.data;
  const rows = r.outlets.filter((o) => tab === "all" || o.status === tab);
  const n = (s: RouteTab) => (s === "all" ? r.outlets.length : r.outlets.filter((o) => o.status === s).length);
  return (
    <div className="-mx-4 -mt-4 flex flex-col">
      <header className="flex flex-col gap-3 px-4 pb-3.5 pt-4 text-white" style={{ background: BLUE }}>
        <div className="flex items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2.5">
            {onBack && <button type="button" onClick={onBack} aria-label="Back" className="grid size-10 shrink-0 place-items-center rounded-xl bg-white/15"><ArrowLeft className="size-5" /></button>}
            <div className="min-w-0">
              <div className="line-clamp-2 break-words text-[12.5px] leading-snug text-[#CFE1F7]">PJP · {r.routes.length ? r.routes.join(" · ") : "no route planned"} · {r.day_label}</div>
              <h1 className="truncate text-[20px] font-bold leading-tight">{rep ? r.rep : "Today's outlets"}</h1>
            </div>
          </div>
          <div className="shrink-0 text-right"><div className="num text-[24px] font-bold">{pct(r.adherence)}</div><div className="text-[11px] text-[#CFE1F7]">route adherence</div></div>
        </div>
        <div className="grid grid-cols-4 gap-1.5">
          <Tile v={String(r.counts.planned)} l="Planned" /><Tile v={String(r.counts.visited)} l="Visited" />
          <Tile v={String(r.counts.ordered)} l="Ordered" /><Tile v={String(r.counts.off_plan)} l="Off-plan" />
        </div>
      </header>
      <div className="flex flex-col gap-3 px-4 pt-3.5">
        <Segmented<RouteTab> label="Outlets" value={tab} onChange={setTab}
          items={[["all", `All · ${n("all")}`], ["to_visit", `To visit · ${n("to_visit")}`], ["ordered", `Ordered · ${n("ordered")}`], ["off_plan", `Off-plan · ${n("off_plan")}`]]} />
        <p className="text-[12px] text-muted">
          Adherence = planned outlets visited ÷ planned outlets. Off-plan visits don&apos;t count.
          {r.counts.no_order_visits > 0 && <> {r.counts.no_order_visits === 1 ? "1 visit without an order isn't" : `${r.counts.no_order_visits} visits without an order aren't`} listed by name.</>}
        </p>
        {r.has_todo_list && (r.counts.to_visit_listed ?? 0) > r.counts.to_visit && (
          <p className="rounded-xl border border-line bg-panel px-3 py-2.5 text-[12.5px] text-muted">The plan leaves {r.counts.to_visit} outlets to visit, but the SFA lists {r.counts.to_visit_listed}: its list can include another week&apos;s route for {new Date(`${r.day}T00:00`).toLocaleDateString("en-GB", { weekday: "long" })}.</p>
        )}
        {!r.has_todo_list && (
          <p className="rounded-xl border border-line bg-panel px-3 py-2.5 text-[12.5px] text-muted">The outlets still to visit come from the live SFA sync, which isn&apos;t connected here. You see the outlets that ordered.</p>
        )}
        <div className="flex flex-col gap-2">
          {rows.map((o, i) => (
            <article key={`${o.status}-${o.id}`} className="flex items-start gap-3 rounded-[14px] border border-line bg-panel px-3.5 py-3">
              <span className={clsx("grid size-7 shrink-0 place-items-center rounded-full text-[12px] font-bold", o.status === "to_visit" ? "bg-accent-soft text-accent" : "bg-bg text-muted")}>{o.status === "off_plan" ? "+" : i + 1}</span>
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <div className="flex items-start justify-between gap-2">
                  <span className="min-w-0 text-[14px] font-semibold">{o.name ?? `Outlet #${o.id}`}</span>
                  <span className={clsx("shrink-0 whitespace-nowrap rounded-lg px-2 py-[3px] text-[11px] font-bold", STATUS[o.status].cls)}>{STATUS[o.status].label}</span>
                </div>
                <span className="text-[12px] text-muted">
                  {o.status === "to_visit" ? lastOrder(o, r.dormant_days)
                    : <>{o.lines} line{o.lines === 1 ? "" : "s"} · {kes(o.value)}{o.time ? ` · ${ampm(o.time)}` : ""}{o.status === "off_plan" ? " · not on today's PJP" : ""}</>}
                </span>
              </div>
            </article>
          ))}
          {!rows.length && <p className="rounded-[14px] border border-line bg-panel px-4 py-6 text-center text-[13.5px] text-muted">Nothing here yet.</p>}
        </div>
        <p className="px-1 pb-2 text-[11.5px] text-muted">View only: check in and record skips in the SFA app as usual.</p>
      </div>
    </div>
  );
}

// ---------- 44 · ASM team ----------

type SortKey = "adh" | "prod" | "lppc" | "act" | "sales";
const SORTS: [SortKey, string][] = [["adh", "Adherence"], ["prod", "Productivity"], ["lppc", "LPPC"], ["act", "Active vs target"], ["sales", "Sales vs target"]];

function sortVal(r: MyRep, k: SortKey, d: MyData) {
  if (r.days_worked === 0) return -1;
  return k === "adh" ? r.adherence ?? -1 : k === "prod" ? r.productivity ?? -1 : k === "lppc" ? r.lppc ?? -1 : k === "act" ? activeDay(r, d).fill ?? -1 : ratio(r.sales, r.target) ?? -1;
}

function Metric({ v, l, t }: { v: string; l: string; t: Tone }) {
  return <span className="flex min-w-0 flex-col gap-0.5"><span className={clsx("num truncate text-[15px] font-bold", TXT[t])}>{v}</span><span className="truncate text-[11px] text-muted">{l}</span></span>;
}

export function TeamView({ title, kicker, reps, d, onRep, alertNote, periods, period, setPeriod }: {
  title: string; kicker: string; reps: MyRep[]; d: MyData; onRep: (k: string) => void; alertNote?: React.ReactNode;
  periods: [Period, string][]; period: Period; setPeriod: (p: Period) => void;
}) {
  const t = d.targets;
  const [sort, setSort] = useState<SortKey>("adh");
  const subs = useMemo(() => [...new Set(reps.map((r) => r.subregion))].sort(), [reps]);
  const [only, setOnly] = useState<string | null>(null);
  const shown = (only ? reps.filter((r) => r.subregion === only) : reps).slice().sort((a, b) => sortVal(a, sort, d) - sortVal(b, sort, d) || a.rep.localeCompare(b.rep));
  const a = agg(only ? shown : reps);
  const out = (only ? shown : reps).filter((r) => r.first_checkin).length;
  const grp = activeDayGroup(only ? shown : reps, d);
  const by = d.first_checkin_by ?? "09:00";
  return (
    <div className="flex flex-col gap-3.5">
      <div>
        <div className="text-[13px] text-muted">{kicker}</div>
        <h1 className="text-[20px] font-bold leading-tight">{only ?? title}</h1>
      </div>
      <Segmented label="Period" items={periods} value={period} onChange={setPeriod} />
      <BlueCard className="gap-3">
        <div className="flex items-baseline justify-between gap-2"><span className="text-[13px] text-[#CFE1F7]">{d.period === "day" ? activeLabel(d) : "Active customers a day, per rep"}</span><span className="text-[12px] text-[#CFE1F7]">{out} of {a.reps} reps checked in</span></div>
        <div className="flex items-baseline gap-2">
          <span className="num text-[30px] font-bold">{d.period === "day" ? num(grp.value ?? 0) : one(grp.value)}</span>
          <span className="text-[14px] text-[#CFE1F7]">{d.period === "day" ? (grp.target ? `of ${num(grp.target)} target · ${grp.aim} a rep` : "outlets bought") : `of ${grp.aim} a day target`}</span>
        </div>
        <WhiteBar value={grp.target && grp.value != null ? grp.value / grp.target : null} />
        <div className="grid grid-cols-4 gap-1.5">
          <Tile v={pct(a.adherence)} l="Adherence" /><Tile v={pct(a.productivity)} l="Productivity" /><Tile v={dec(a.lppc)} l="LPPC" /><Tile v={kesN(a.sales)} l="Sales" />
        </div>
      </BlueCard>
      {alertNote}
      {subs.length > 1 && (
        <div className="-mx-4 flex gap-1.5 overflow-x-auto px-4 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {[null, ...subs].map((x) => (
            <button key={x ?? "all"} type="button" onClick={() => setOnly(x)} className={clsx("h-9 shrink-0 rounded-full px-3.5 text-[13px] font-semibold", only === x ? "bg-ink text-panel" : "border border-line bg-panel text-ink")}>{x ?? "All areas"}</button>
          ))}
        </div>
      )}
      <div className="flex flex-col gap-2">
        <div className="flex items-baseline justify-between"><h2 className="text-[15px] font-semibold">Reps · lowest first</h2><span className="text-[12px] text-muted">Sort by</span></div>
        <div className="-mx-4 flex gap-1.5 overflow-x-auto px-4 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {SORTS.map(([k, l]) => (
            <button key={k} type="button" onClick={() => setSort(k)} className={clsx("h-9 shrink-0 rounded-full px-3.5 text-[13px] font-semibold", sort === k ? "text-white" : "border border-line bg-panel text-ink")} style={sort === k ? { background: BLUE } : undefined}>{l}</button>
          ))}
        </div>
      </div>
      <div className="flex flex-col gap-2">
        {shown.map((r) => {
          const act = activeDay(r, d);
          return (
            <button key={r.key} type="button" onClick={() => onRep(r.key)} className="flex w-full flex-col gap-2.5 rounded-[14px] border border-line bg-panel px-3.5 py-3 text-left transition active:scale-[.99]">
              <span className="flex w-full items-start justify-between gap-2">
                <span className="flex min-w-0 flex-col gap-0.5"><span className="truncate text-[14px] font-semibold">{r.rep}</span><span className="truncate text-[12px] text-muted">{r.routes_today?.[0] ?? r.subregion}</span></span>
                <CheckinChip r={r} by={by} />
              </span>
              <span className="grid w-full grid-cols-4 gap-1">
                <Metric v={pct(r.adherence)} l="Adherence" t={tone(r.adherence, t.adherence)} />
                <Metric v={pct(r.productivity)} l="Productivity" t={tone(r.productivity, t.productivity)} />
                <Metric v={dec(r.lppc)} l="LPPC" t={tone(r.lppc, t.lppc)} />
                <Metric v={act.value == null ? "—" : `${d.period === "day" ? act.value : one(act.value)}/${act.aim}`} l={d.period === "day" ? "Active" : "Active/day"} t={tone(act.value, act.aim)} />
              </span>
            </button>
          );
        })}
        {!shown.length && <p className="rounded-[14px] border border-line bg-panel px-4 py-6 text-center text-[13.5px] text-muted">No reps here on the latest sales report.</p>}
      </div>
    </div>
  );
}

/** Nationwide or several regions: the totals, then each region (tap for its team). */
export function RegionsList({ title, kicker, reps, d, onRegion, alertNote, periods, period, setPeriod }: {
  title: string; kicker: string; reps: MyRep[]; d: MyData; onRegion: (r: string) => void; alertNote?: React.ReactNode;
  periods: [Period, string][]; period: Period; setPeriod: (p: Period) => void;
}) {
  const t = d.targets;
  const a = agg(reps);
  const groups = useMemo(() => {
    const m = new Map<string, MyRep[]>();
    reps.forEach((r) => m.set(r.region, [...(m.get(r.region) ?? []), r]));
    return [...m.entries()].map(([name, rs]) => ({ name, a: agg(rs), out: rs.filter((r) => r.first_checkin).length, act: activeDayGroup(rs, d) }))
      .sort((x, y) => (x.a.adherence ?? -1) - (y.a.adherence ?? -1));
  }, [reps, d]);
  const out = reps.filter((r) => r.first_checkin).length;
  const all = activeDayGroup(reps, d);
  return (
    <div className="flex flex-col gap-3.5">
      <div><div className="text-[13px] text-muted">{kicker}</div><h1 className="text-[20px] font-bold leading-tight">{title}</h1></div>
      <Segmented label="Period" items={periods} value={period} onChange={setPeriod} />
      <BlueCard className="gap-3">
        <div className="flex items-baseline justify-between gap-2"><span className="text-[13px] text-[#CFE1F7]">Active customers a day, per rep</span><span className="text-[12px] text-[#CFE1F7]">{out} of {a.reps} reps checked in</span></div>
        <div className="flex items-baseline gap-2"><span className="num text-[30px] font-bold">{one(all.perDay)}</span><span className="text-[14px] text-[#CFE1F7]">of {all.aim} a day target{d.period === "day" ? ` · ${num(all.value ?? 0)} outlets today` : ""}</span></div>
        <WhiteBar value={all.perDay != null ? all.perDay / all.aim : null} />
        <div className="grid grid-cols-4 gap-1.5"><Tile v={pct(a.adherence)} l="Adherence" /><Tile v={pct(a.productivity)} l="Productivity" /><Tile v={dec(a.lppc)} l="LPPC" /><Tile v={kesN(a.sales)} l="Sales" /></div>
      </BlueCard>
      {alertNote}
      <div className="flex items-baseline justify-between"><h2 className="text-[15px] font-semibold">Regions · lowest adherence first</h2><span className="text-[12px] text-muted">{groups.length}</span></div>
      <div className="flex flex-col gap-2">
        {groups.map(({ name, a: g, out: o, act }) => (
          <button key={name} type="button" onClick={() => onRegion(name)} className="flex w-full flex-col gap-2.5 rounded-[14px] border border-line bg-panel px-3.5 py-3 text-left transition active:scale-[.99]">
            <span className="flex w-full items-baseline justify-between gap-2"><span className="truncate text-[14px] font-semibold">{name}</span><span className="shrink-0 text-[12px] text-muted">{o} of {g.reps} in</span></span>
            <span className="grid w-full grid-cols-4 gap-1">
              <Metric v={pct(g.adherence)} l="Adherence" t={tone(g.adherence, t.adherence)} />
              <Metric v={pct(g.productivity)} l="Productivity" t={tone(g.productivity, t.productivity)} />
              <Metric v={dec(g.lppc)} l="LPPC" t={tone(g.lppc, t.lppc)} />
              <Metric v={act.perDay == null ? "—" : `${one(act.perDay)}/${act.aim}`} l="Active/day" t={tone(act.perDay, act.aim)} />
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}

// ---------- 45 · rep drill-down ----------

export function RepDetail({ r, d, rank, onBack, onRoute }: { r: MyRep; d: MyData; rank: Rank; onBack: () => void; onRoute: () => void }) {
  const t = d.targets;
  const missed = useQuery({ queryKey: ["my-unvisited", "week"], queryFn: () => api.myUnvisited("week"), staleTime: 60_000 });
  const [showAll, setShowAll] = useState(false);
  const raw = missed.data?.available ? missed.data.regions.flatMap((g) => g.reps).find((x) => x.key === r.key) : undefined;
  // the latest day isn't over, so its outlets aren't "missed" yet
  const outlets = (raw?.outlets ?? []).map((o) => ({ ...o, dates: o.dates.filter((x) => x.day !== d.day) })).filter((o) => o.dates.length);
  const mine = raw ? { ...raw, outlets, distinct: outlets.length } : undefined;
  const act = activeDay(r, d);
  const f = figOf(r);
  const rows: { label: string; value: string; target: string; fill: number | null; t: Tone }[] = [
    { label: d.period === "day" ? "Active customers" : "Active customers a day", value: act.value == null ? "—" : d.period === "day" ? num(act.value) : one(act.value), target: String(act.aim), fill: act.fill, t: tone(act.value, act.aim) },
    { label: "Route adherence", value: pct(r.adherence), target: pct(t.adherence), fill: r.adherence != null ? r.adherence / t.adherence : null, t: tone(r.adherence, t.adherence) },
    { label: "Productivity", value: pct(r.productivity), target: pct(t.productivity), fill: r.productivity != null ? r.productivity / t.productivity : null, t: tone(r.productivity, t.productivity) },
    { label: "LPPC", value: dec(r.lppc), target: String(t.lppc), fill: r.lppc != null ? r.lppc / t.lppc : null, t: tone(r.lppc, t.lppc) },
    { label: "Sales", value: kesN(f.sales), target: f.target ? kesN(f.target) : "—", fill: f.achievement, t: tone(f.achievement, f.target ? 1 : null) },
  ];
  const share = `${r.rep} · ${d.label}\nActive customers ${d.period === "day" ? r.active.period : `${one(act.value)} a day`} (target ${act.aim} a day) · Adherence ${pct(r.adherence)} · Productivity ${pct(r.productivity)} · LPPC ${dec(r.lppc)} · Sales ${kes(r.sales)}`;
  const better = rank.adherence;
  return (
    <div className="-mx-4 -mt-4 flex flex-col">
      <header className="flex items-center gap-2.5 border-b border-line bg-panel px-4 py-3">
        <button type="button" onClick={onBack} aria-label="Back to team" className="grid size-11 shrink-0 place-items-center rounded-xl bg-accent-soft text-accent"><ArrowLeft className="size-5" /></button>
        <div className="min-w-0 flex-1"><div className="truncate text-[16px] font-bold">{r.rep}</div><div className="truncate text-[12px] text-muted">DSR · {r.routes_today?.[0] ?? "no route today"} · {r.subregion}</div></div>
        <CheckinChip r={r} by={d.first_checkin_by ?? "09:00"} />
      </header>
      <div className="flex flex-col gap-3.5 px-4 pt-3.5">
        <div className="flex gap-2">
          <button type="button" onClick={onRoute} className="flex h-11 flex-1 items-center justify-center gap-2 rounded-[10px] text-[14px] font-semibold text-white" style={{ background: BLUE }}><RouteIcon className="size-[18px]" />Today&apos;s route</button>
          <a href={`https://wa.me/?text=${encodeURIComponent(share)}`} target="_blank" rel="noreferrer" className="flex h-11 flex-1 items-center justify-center gap-2 rounded-[10px] border border-line bg-panel text-[14px] font-semibold text-ink"><MessageCircle className="size-[18px] text-good" />WhatsApp</a>
        </div>
        <Panel className="flex flex-col gap-3 p-3.5">
          <div className="flex items-baseline justify-between"><h2 className="text-[15px] font-semibold">{d.period === "month" ? "This month" : d.period === "week" ? "This week" : d.label} vs target</h2>{better && <span className="text-[12px] text-muted">Adherence rank {better.rank} of {better.of}</span>}</div>
          {rows.map((m) => (
            <div key={m.label} className="flex flex-col gap-1">
              <div className="flex justify-between text-[13px]"><span>{m.label}</span><span><b className={TXT[m.t]}>{m.value}</b><span className="text-muted"> / {m.target}</span></span></div>
              <Bar value={m.fill} t={m.t} />
            </div>
          ))}
        </Panel>
        <Panel className="flex flex-col gap-3 p-3.5">
          <div className="flex items-baseline justify-between"><h2 className="text-[15px] font-semibold">Route adherence by day</h2><span className="text-[12px] text-muted">Target {pct(t.adherence)}</span></div>
          <div className="grid h-[120px] items-end gap-2" style={{ gridTemplateColumns: `repeat(${r.trend.length || 1}, minmax(0, 1fr))` }}>
            {r.trend.map((x) => {
              const v = x.adherence;
              return (
                <div key={x.day} className="flex h-full flex-col items-center justify-end gap-1">
                  <span className="text-[11px] font-bold">{v == null ? "—" : pct(v)}</span>
                  <div className={clsx("w-full rounded-t-md rounded-b-sm", v == null ? "bg-line" : BAR[tone(v, t.adherence)])} style={{ height: `${Math.max(2, (v ?? 0) * 80)}px` }} />
                  <span className="text-[11px] text-muted">{x.label}</span>
                </div>
              );
            })}
          </div>
        </Panel>
        <Panel className="flex flex-col">
          <h2 className="px-3.5 pb-2 pt-3.5 text-[15px] font-semibold">Planned outlets missed this week{mine ? ` · ${mine.distinct}` : ""}<span className="block text-[12px] font-normal text-muted">Before today · today's outlets are on the route</span></h2>
          {missed.isLoading ? <div className="mx-3.5 mb-3.5 h-16 animate-pulse rounded-xl bg-line" />
            : !missed.data?.available ? <p className="border-t border-line px-3.5 py-3 text-[12.5px] text-muted">Comes from the live SFA sync, which isn&apos;t connected here.</p>
              : !mine || !mine.outlets.length ? <p className="border-t border-line px-3.5 py-3 text-[13px] text-good">No planned outlets missed this week.</p>
                : (showAll ? mine.outlets : mine.outlets.slice(0, 12)).map((o) => (
                  <div key={o.shop_id} className="flex items-center justify-between gap-2.5 border-t border-line px-3.5 py-2.5">
                    <span className="flex min-w-0 flex-col gap-0.5"><span className="truncate text-[14px] font-semibold">{o.shop || `Outlet #${o.shop_id}`}</span>{o.route && <span className="truncate text-[12px] text-muted">{o.route}</span>}<span className="text-[12px] text-muted">{o.dates.map((x) => x.label).join(", ")}</span></span>
                    <span className="shrink-0 text-right text-[12px] font-semibold text-watch">{o.dates.length > 1 ? `Missed ${o.dates.length}×` : "Not visited"}</span>
                  </div>
                ))}
          {mine && mine.outlets.length > 12 && (
            <button type="button" onClick={() => setShowAll(!showAll)}
              className="flex items-center justify-center gap-1.5 border-t border-line px-3.5 py-3 text-[13.5px] font-semibold text-accent">
              {showAll ? "Show fewer" : `Show all ${mine.outlets.length} outlets`}
              <ChevronRight className={clsx("size-4 transition", showAll ? "-rotate-90" : "rotate-90")} />
            </button>
          )}
        </Panel>
      </div>
    </div>
  );
}

// ---------- 46 · Road to 30K ----------

export function RoadView() {
  const q = useQuery({ queryKey: ["my-road"], queryFn: api.myRoad, staleTime: 5 * 60_000, refetchInterval: 15 * 60_000 });
  if (q.isLoading || (!q.data && !q.isError)) return <Loading />;
  if (q.isError || !q.data) return <Failed what="the Road to 30K" />;
  return <Road r={q.data} />;
}

/** One line of a goal: name, served last month of goal, a bar, and what's needed each month. */
function GoalRow({ name, sub, last, goal, perMonth, current, pace }: { name: string; sub?: string; last: number; goal: number | null; perMonth: number | null; current: number; pace: number }) {
  const p = goal ? last / goal : null;
  return (
    <div className="flex flex-col gap-1 border-t border-line px-3.5 py-2.5">
      <div className="flex justify-between gap-2 text-[13px]">
        <span className="min-w-0"><span className="block truncate font-semibold">{name}</span>{sub && <span className="block truncate text-[11.5px] text-muted">{sub}</span>}</span>
        <span className="shrink-0 text-right"><b>{num(last)}</b><span className="text-muted"> · {goal ? `goal ${num(goal)}` : "no goal yet"}</span>
          <span className="block text-[11.5px] text-muted">{goal ? `+${num(perMonth ?? 0)} a month · ` : ""}{num(current)} so far this month</span></span>
      </div>
      {goal ? <Bar value={p} t={p != null && p >= pace ? "none" : "watch"} /> : null}
    </div>
  );
}

/** A rep's, ASM's or RSM's own Road to 30K: their goal (shared out of the region goal), their reps, then Kenya. */
function ScopedRoad({ r }: { r: MyRoadData }) {
  const s = r.scope!;
  if (s.level === "national") return null;
  const lastLabel = r.last_full_label ?? r.month_label;
  const monthName = r.last_full_label?.split(" ")[0] ?? r.month_label;
  const mine = s.level === "rep" ? s.rep : null;
  const total = s.level === "rep" ? (mine ? { last: mine.last, current: mine.current, goal: mine.goal, share: mine.share, per_month: mine.per_month } : null) : s;
  const regionNoGoal = s.level === "rep" ? s.context && !s.context.goal : !s.goal;
  return (
    <div className="flex flex-col gap-3.5">
      <div><div className="text-[13px] text-muted">{s.level === "rep" ? `${mine?.subregion ?? ""} · ${mine?.region ?? ""}` : s.level === "region" ? "Your region" : "Your area"} · outlets served per month</div>
        <h1 className="text-[20px] font-bold leading-tight">{s.level === "rep" ? "My road to 30K" : `${s.title}: road to 30K`}</h1></div>
      {s.level === "rep" && s.missing ? (
        <Panel className="p-4 text-[13.5px] text-muted">Your account isn&apos;t linked to a rep with orders yet, so there&apos;s no goal to show.</Panel>
      ) : total && (
        <BlueCard>
          <span className="text-[13px] text-[#CFE1F7]">{s.level === "rep" ? "Outlets you served" : "Outlets served"} in {lastLabel}</span>
          <div className="flex items-baseline gap-2"><span className="num text-[32px] font-bold tracking-tight">{num(total.last)}</span><span className="text-[14px] text-[#CFE1F7]">{total.goal ? `of ${num(total.goal)} goal` : "· no goal set yet"}</span></div>
          {total.goal ? <>
            <WhiteBar value={total.share} />
            <div className="flex justify-between text-[12px] text-[#CFE1F7]"><span>{pct(total.share)} of the way</span><span>Goal: {r.goal_label}</span></div>
            <div className="rounded-[10px] bg-white/[.14] px-2.5 py-2 text-[13px]"><b>+{num(total.per_month ?? 0)} outlets every month</b> keeps {s.level === "rep" ? "you" : "your team"} on track</div>
          </> : null}
          <span className="text-[12px] text-[#CFE1F7]">{r.month_label} so far: {num(total.current)}</span>
        </BlueCard>
      )}
      {regionNoGoal && <Callout>No goal is set for {s.level === "rep" ? mine?.region : "your region"} yet. Admins set each region&apos;s goal in Settings; it&apos;s then shared out to reps by the outlets they serve.</Callout>}
      {s.level === "rep" && s.context && (
        <Panel className="flex flex-col"><h2 className="px-3.5 pb-2 pt-3.5 text-[15px] font-semibold">{s.context.title}</h2>
          <GoalRow name="Whole region" last={s.context.last} goal={s.context.goal} perMonth={s.context.per_month} current={s.context.current} pace={r.share} />
        </Panel>
      )}
      {s.level !== "rep" && s.subregions.length > 1 && (
        <Panel className="flex flex-col"><h2 className="px-3.5 pb-2 pt-3.5 text-[15px] font-semibold">By area · {monthName}</h2>
          {s.subregions.map((g) => <GoalRow key={g.name} name={g.name} last={g.last} goal={g.goal} perMonth={g.per_month} current={g.current} pace={r.share} />)}
        </Panel>
      )}
      {s.level !== "rep" && (
        <Panel className="flex flex-col"><h2 className="px-3.5 pb-2 pt-3.5 text-[15px] font-semibold">Each rep&apos;s goal · lowest progress first</h2>
          {s.reps.map((x) => <GoalRow key={x.key} name={x.rep} sub={x.subregion} last={x.last} goal={x.goal} perMonth={x.per_month} current={x.current} pace={r.share} />)}
          {!s.reps.length && <p className="border-t border-line px-3.5 py-3 text-[13px] text-muted">No reps with orders in your area yet.</p>}
        </Panel>
      )}
      <Panel className="flex items-center justify-between gap-3 p-3.5">
        <span className="min-w-0"><span className="block text-[13px] font-semibold">Kenya · {r.title}</span><span className="block text-[12px] text-muted">{num(r.last_full)} of {num(r.goal)} in {monthName} · goal {r.goal_label}</span></span>
        <span className="num shrink-0 text-[20px] font-bold text-accent">{pct(r.share)}</span>
      </Panel>
      <p className="px-1 text-[11.5px] text-muted">Your goal is your region&apos;s goal shared out by the outlets each rep served in {monthName}, so reps&apos; goals add up to the region&apos;s. An outlet counts once a month if it bought at least once.</p>
    </div>
  );
}

function Road({ r }: { r: MyRoadData }) {
  if (r.scope && r.scope.level !== "national") return <ScopedRoad r={r} />;
  const k = (n: number) => (n >= 1000 ? `${(n / 1000).toFixed(1)}K` : String(n));
  const bars = [...r.actuals.map((a) => ({ label: a.label, v: a.value, actual: true, partial: a.partial })), ...r.milestones.map((m) => ({ label: m.label, v: m.goal, actual: false, partial: false }))];
  const max = Math.max(r.goal, ...bars.map((b) => b.v), 1);
  return (
    <div className="flex flex-col gap-3.5">
      <div><div className="text-[13px] text-muted">GT · outlets served per month through distributors</div><h1 className="text-[20px] font-bold leading-tight">{r.title}</h1></div>
      <BlueCard>
        <span className="text-[13px] text-[#CFE1F7]">Served in {r.last_full_label ?? r.month_label}</span>
        <div className="flex items-baseline gap-2"><span className="num text-[32px] font-bold tracking-tight">{num(r.last_full)}</span><span className="text-[14px] text-[#CFE1F7]">of {num(r.goal)} goal</span></div>
        <WhiteBar value={r.share} />
        <div className="flex justify-between text-[12px] text-[#CFE1F7]"><span>{pct(r.share)} of the way</span><span>Goal: {r.goal_label}</span></div>
        <div className="rounded-[10px] bg-white/[.14] px-2.5 py-2 text-[13px]"><b>+{num(r.per_month)} outlets every month</b> keeps us on track</div>
        {r.last_full_month && <span className="text-[12px] text-[#CFE1F7]">{r.month_label} so far: {num(r.current)}</span>}
      </BlueCard>
      <Panel className="flex flex-col gap-3 p-3.5">
        <div className="flex items-baseline justify-between gap-2">
          <h2 className="text-[15px] font-semibold">Trajectory</h2>
          <span className="flex gap-2.5 text-[11px] text-muted">
            <span className="flex items-center gap-1"><span className="size-2.5 rounded-sm" style={{ background: BLUE }} />Actual</span>
            <span className="flex items-center gap-1"><span className="size-2.5 rounded-sm bg-[#B9D3F0]" />Milestone</span>
          </span>
        </div>
        <div className="grid h-[150px] items-end gap-1.5" style={{ gridTemplateColumns: `repeat(${bars.length}, minmax(0, 1fr))` }}>
          {bars.map((b, i) => (
            <div key={i} className="flex h-full flex-col items-center justify-end gap-1">
              <span className="text-[10.5px] font-bold">{k(b.v)}</span>
              <div className="w-full rounded-t-md rounded-b-sm" style={{ height: `${Math.max(3, (b.v / max) * 108)}px`, background: b.actual ? BLUE : "#B9D3F0", opacity: b.partial ? 0.55 : 1 }} />
              <span className="truncate text-[10.5px] text-muted">{b.label}</span>
            </div>
          ))}
        </div>
        {r.actuals.some((a) => a.partial) && <p className="text-[11.5px] text-muted">The faded bar is this month so far.</p>}
      </Panel>
      <Panel className="flex flex-col">
        <h2 className="px-3.5 pt-3.5 text-[15px] font-semibold">Where the next {k(r.gap)} come from</h2>
        <p className="px-3.5 pb-2 text-[12px] text-muted">Current routes alone can&apos;t reach the goal. The route universe has to grow.</p>
        {r.levers.map((l) => (
          <div key={l.key} className="flex items-center justify-between gap-2.5 border-t border-line px-3.5 py-2.5">
            <span className="flex min-w-0 flex-col gap-0.5"><span className="text-[14px] font-semibold">{l.label}</span><span className="text-[12px] text-muted">{l.sub}</span></span>
            <span className={clsx("shrink-0 text-[15px] font-bold", l.value == null ? "text-muted" : "text-accent")}>{l.value == null ? "not set" : `~${k(l.value)}`}</span>
          </div>
        ))}
      </Panel>
      <Panel className="flex flex-col">
        <h2 className="px-3.5 pb-2 pt-3.5 text-[15px] font-semibold">By region · {r.last_full_label?.split(" ")[0] ?? r.month_label}</h2>
        {r.regions.map((g) => {
          const p = g.goal ? g.last / g.goal : null;
          return (
            <div key={g.region} className="flex flex-col gap-1 border-t border-line px-3.5 py-2.5">
              <div className="flex justify-between gap-2 text-[13px]"><span className="truncate font-semibold">{g.region}</span><span className="shrink-0"><b>{num(g.last)}</b><span className="text-muted"> · {g.goal ? `goal ${num(g.goal)}` : "no goal set"}</span></span></div>
              {g.goal ? <Bar value={p} t={p != null && p >= r.share ? "none" : "watch"} /> : null}
            </div>
          );
        })}
      </Panel>
      <p className="px-1 text-[11.5px] text-muted">An outlet counts once a month if it bought at least once. Goals are set by admins in Settings.{r.history_from ? ` Order history from ${new Date(`${r.history_from}-01T00:00`).toLocaleDateString("en-GB", { month: "long", year: "numeric" })}.` : ""}</p>
    </div>
  );
}

// ---------- profile ----------

export function ProfileView({ user, onSignOut }: { user: User; onSignOut: () => void }) {
  const [open, setOpen] = useState(false);
  const [cur, setCur] = useState(""), [pw, setPw] = useState(""), [pw2, setPw2] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (pw.length < 8) return setMsg({ ok: false, text: "Use at least 8 characters." });
    if (pw !== pw2) return setMsg({ ok: false, text: "The two new passwords are not the same." });
    setBusy(true);
    try { await api.changePassword(cur, pw); setMsg({ ok: true, text: "Password changed." }); setCur(""); setPw(""); setPw2(""); setOpen(false); }
    catch (err) { setMsg({ ok: false, text: (err as Error).message }); } finally { setBusy(false); }
  };
  const scope = user.role === "rsm" ? user.regions.join(", ") : user.role === "asm" ? user.subregions.join(", ") : user.role === "dsr" ? "Your own figures" : "All regions";
  const field = "min-h-11 rounded-lg border border-line bg-panel px-3 text-[15px]";
  return (
    <div className="flex flex-col gap-3.5">
      <Panel className="flex items-center gap-3 p-4">
        <div className="grid size-14 shrink-0 place-items-center rounded-full bg-[#0A2A5C] text-[18px] font-semibold text-white">{initials(user.name)}</div>
        <div className="min-w-0"><div className="truncate text-[17px] font-bold">{user.name}</div><div className="truncate text-[13px] text-muted">{user.role_label} · {scope}</div><div className="truncate text-[12.5px] text-muted">{user.email}</div></div>
      </Panel>
      {user.can.dashboard && (
        <Link href="/" className="flex items-center gap-3 rounded-2xl border border-line bg-panel px-4 py-3.5 text-[14.5px] font-semibold"><LayoutDashboard className="size-5 text-accent" /><span className="flex-1">Open the CCC dashboard</span><ChevronRight className="size-4 text-muted" /></Link>
      )}
      <Panel className="flex flex-col gap-2.5 p-4">
        <div className="flex items-baseline justify-between"><span className="text-[14.5px] font-semibold">Appearance</span><span className="text-[12px] text-muted">Auto follows your phone</span></div>
        <ThemeSwitch />
      </Panel>
      <Panel className="flex flex-col">
        <button type="button" onClick={() => { setOpen(!open); setMsg(null); }} className="flex items-center gap-3 px-4 py-3.5 text-left text-[14.5px] font-semibold"><KeyRound className="size-5 text-accent" /><span className="flex-1">Change password</span><ChevronRight className={clsx("size-4 text-muted transition", open && "rotate-90")} /></button>
        {open && (
          <form onSubmit={save} className="flex flex-col gap-3 border-t border-line px-4 py-4">
            <label className="flex flex-col gap-1.5 text-[13px] font-medium">Current password<input type="password" autoComplete="current-password" required value={cur} onChange={(e) => setCur(e.target.value)} className={field} /></label>
            <label className="flex flex-col gap-1.5 text-[13px] font-medium">New password<input type="password" autoComplete="new-password" required minLength={8} value={pw} onChange={(e) => setPw(e.target.value)} className={field} /></label>
            <label className="flex flex-col gap-1.5 text-[13px] font-medium">New password again<input type="password" autoComplete="new-password" required minLength={8} value={pw2} onChange={(e) => setPw2(e.target.value)} className={field} /></label>
            <button type="submit" disabled={busy} className="h-11 rounded-[10px] text-[14px] font-semibold text-white disabled:opacity-60" style={{ background: BLUE }}>{busy ? "Saving…" : "Save new password"}</button>
          </form>
        )}
        {msg && <p className={clsx("border-t border-line px-4 py-2.5 text-[13px]", msg.ok ? "text-good" : "text-act")}>{msg.text}</p>}
      </Panel>
      <button type="button" onClick={onSignOut} className="flex items-center justify-center gap-2 rounded-2xl border border-line bg-panel px-4 py-3.5 text-[14.5px] font-semibold text-act"><LogOut className="size-5" />Sign out</button>
      <p className="flex items-center gap-1.5 px-1 text-[11.5px] text-muted"><Clock3 className="size-3.5" />Figures refresh every few minutes from the SFA.</p>
    </div>
  );
}

// ---------- More (admins only): every CCC page, grouped, for the phone ----------

const CCC_GROUPS: { title: string; pages: { href: string; label: string; note: string; icon: React.ComponentType<{ className?: string }> }[] }[] = [
  { title: "Daily", pages: [
    { href: "/", label: "Overview", note: "Today so far, by region", icon: Gauge },
    { href: "/reps", label: "Rep tracker", note: "Every rep, live check-ins and sales", icon: UsersIcon },
    { href: "/actions", label: "Actions", note: "What to act on before the next checkpoint", icon: ListChecks },
    { href: "/summary", label: "Day summary", note: "The day's story, ready to send", icon: NotebookPen },
    { href: "/compare", label: "Vs yesterday", note: "Today against the day before", icon: GitCompareArrows },
    { href: "/issues", label: "Issues", note: "Cases, owners and deadlines", icon: ClipboardList },
  ] },
  { title: "Performance", pages: [
    { href: "/leaderboard", label: "Leaderboard", note: "Reps ranked on the overall score", icon: Trophy },
    { href: "/lppc", label: "LPPC", note: "Lines per order, rep by rep", icon: Rows3 },
    { href: "/focus", label: "Focus lines", note: "TP + Serviettes and Kim-Fay brands", icon: Layers },
    { href: "/coaching", label: "Coaching log", note: "Answers and promises, checked", icon: MessagesSquare },
    { href: "/questions", label: "Question bank", note: "What to ask, and when", icon: MessageCircleQuestion },
  ] },
  { title: "Outlets", pages: [
    { href: "/secondary-outlets", label: "Secondary sales outlets", note: "80/20: top outlets and who hasn't bought", icon: Store },
    { href: "/duplicate-outlets", label: "Duplicate outlets", note: "Same shop under two SFA numbers", icon: Combine },
  ] },
  { title: "Admin", pages: [
    { href: "/data", label: "Data uploads", note: "Uploads and the SFA sync", icon: Upload },
    { href: "/users", label: "Users", note: "Accounts, imports and password resets", icon: UserCog },
    { href: "/assignments", label: "Rep assignments", note: "Which region and area each rep is in", icon: MapPinned },
    { href: "/leave", label: "Leave and exits", note: "Leave, and reps who have left", icon: CalendarOff },
    { href: "/settings", label: "Settings", note: "Targets, goals, checkpoints and regions", icon: SettingsIcon },
  ] },
];

/** Admins: the CCC pages, grouped. Tapping one opens it inside MyGTApp at phone width (see PageFrame). */
export function MoreView({ onOpen }: { onOpen: (href: string, label: string) => void }) {
  return (
    <div className="flex flex-col gap-3.5">
      <div><div className="text-[13px] text-muted">Super admin</div><h1 className="text-[20px] font-bold leading-tight">CCC pages</h1></div>
      {CCC_GROUPS.map((g) => (
        <Panel key={g.title} className="flex flex-col">
          <h2 className="px-3.5 pb-1 pt-3 text-[12px] font-semibold uppercase tracking-wide text-muted">{g.title}</h2>
          {g.pages.map(({ href, label, note, icon: Icon }) => (
            <button type="button" key={href} onClick={() => onOpen(href, label)} className="flex w-full items-center gap-3 border-t border-line px-3.5 py-3 text-left first-of-type:border-t-0 active:bg-panel-2">
              <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-accent-soft text-accent"><Icon className="size-[18px]" /></span>
              <span className="min-w-0 flex-1"><span className="block truncate text-[14.5px] font-semibold">{label}</span><span className="block truncate text-[12px] text-muted">{note}</span></span>
              <ChevronRight className="size-4 shrink-0 text-muted" />
            </button>
          ))}
        </Panel>
      ))}
    </div>
  );
}

/**
 * A CCC page shown inside MyGTApp. It is loaded in a frame as wide as the phone column, so the page lays itself out
 * for a phone even when MyGTApp is open on a wide desktop browser. Same sign-in (same site), same data.
 */
export function PageFrame({ href, label, onBack }: { href: string; label: string; onBack: () => void }) {
  const [loaded, setLoaded] = useState(false);
  return (
    <div className="-mx-4 -mt-4 flex flex-col">
      <div className="flex items-center gap-2.5 border-b border-line bg-panel px-4 py-2.5">
        <button type="button" onClick={onBack} aria-label="Back to CCC pages" className="grid size-10 shrink-0 place-items-center rounded-xl bg-accent-soft text-accent"><ArrowLeft className="size-5" /></button>
        <div className="min-w-0 flex-1"><div className="text-[11.5px] text-muted">CCC pages</div><div className="truncate text-[16px] font-bold leading-tight">{label}</div></div>
      </div>
      <div className="relative">
        {!loaded && <div className="absolute inset-x-4 top-4"><Loading /></div>}
        <iframe key={href} src={`${href}${href.includes("?") ? "&" : "?"}embed=1`} title={label} onLoad={() => setLoaded(true)}
          className="block w-full border-0 bg-bg" style={{ height: "calc(100dvh - 205px)" }} />
      </div>
    </div>
  );
}
