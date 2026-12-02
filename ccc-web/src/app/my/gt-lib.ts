/** Shared figures and formatting for MyGTApp screens. */
import type { MyData, MyKpi, MyRep } from "@/lib/api";

export type Period = MyData["period"];
export type Targets = MyData["targets"];
export type Rank = Partial<Record<MyKpi, { rank: number; of: number } | null>>;
export type Tone = "good" | "watch" | "act" | "none";

export const PERIODS: [Period, string][] = [["day", "Today"], ["week", "This week"], ["month", "This month"]];
// rounded down so a figure never looks on target when it isn't
export const down = (v: number, p: number) => Math.floor(v * 10 ** p + 1e-9) / 10 ** p;
export const pct = (v: number | null) => (v == null ? "—" : `${down(v * 100, 0)}%`);
export const dec = (v: number | null) => (v == null ? "—" : down(v, 2).toFixed(2));
export const kesN = (v: number | null) => (v == null ? "—" : v >= 1e6 ? `${down(v / 1e6, 2)}M` : v >= 1e3 ? `${down(v / 1e3, 1)}K` : String(Math.floor(v)));
// "today", or "on Mon 30 Nov" when the latest figures are from an earlier day (set by the app on each render)
export let dayWord = "today";
export const setDayWord = (w: string) => { dayWord = w; };
export const when = (p: Period) => (p === "day" ? dayWord : p === "week" ? "this week" : "this month");
export const cap = (w: string) => (w ? w[0].toUpperCase() + w.slice(1).toLowerCase() : w);
export const initials = (n: string) => n.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join("").toUpperCase();
export const firstName = (n: string) => cap(n.split(/\s+/)[0] ?? n);
export const ratio = (a: number, b: number | null | undefined) => (b ? a / b : null);

export const toneOf = (v: number | null, t: number | null): Tone => (v == null || !t ? "none" : v >= t - 1e-9 ? "good" : v >= t * 0.85 ? "watch" : "act");
export const TONE_LABEL: Record<Tone, string> = { good: "On target", watch: "Almost there", act: "Needs a push", none: "No target" };
export const TONE_PILL: Record<Tone, string> = { good: "bg-good-bg text-good", watch: "bg-watch-bg text-watch", act: "bg-act-bg text-act", none: "bg-panel-2 text-muted" };
export const TONE_BAR: Record<Tone, string> = { good: "bg-[var(--good)]", watch: "bg-[var(--watch)]", act: "bg-[var(--act)]", none: "bg-grid" };
export const TONE_TEXT: Record<Tone, string> = { good: "t-good", watch: "t-watch", act: "t-act", none: "text-muted" };

/** The figures shared by a rep and a group of reps. */
export type Fig = {
  sales: number; target: number | null; achievement: number | null; productivity: number | null; lppc: number | null;
  abv: number | null; abvTarget: number | null; active: number; activeMonth: number; activeTarget: number | null; pjp: number | null; last30: number;
  adherence: number | null; planned: number; onPlan: number; visits: number; buying: number; lines: number; orders: number;
};
export const figOf = (r: MyRep): Fig => ({
  sales: r.sales, target: r.target, achievement: ratio(r.sales, r.target), productivity: r.productivity, lppc: r.lppc, abv: r.abv, abvTarget: r.abv_target,
  active: r.active.period, activeMonth: r.active.month, activeTarget: r.active.target, pjp: r.active.universe, last30: r.active.last30,
  adherence: r.adherence, planned: r.planned, onPlan: r.on_plan, visits: r.visits, buying: r.buying, lines: r.lines, orders: r.orders,
});

/** Totals for a group of reps (a subregion, a region, the country). Targets add up over the reps that have one. */
export function agg(rs: MyRep[]): Fig & { reps: number; working: number } {
  const s = (f: (r: MyRep) => number) => rs.reduce((n, r) => n + f(r), 0);
  const withT = rs.filter((r) => r.target);
  const target = withT.reduce((n, r) => n + (r.target ?? 0), 0) || null;
  const abvT = rs.filter((r) => r.abv_target && r.orders);
  const lines = s((r) => r.lines), orders = s((r) => r.orders), planned = s((r) => r.planned), visits = s((r) => r.visits), sales = s((r) => r.sales);
  const pjp = s((r) => r.active.universe ?? 0) || null;
  return {
    reps: rs.length, working: rs.filter((r) => r.days_worked > 0).length,
    sales, target, achievement: target ? withT.reduce((n, r) => n + r.sales, 0) / target : null,
    productivity: visits ? s((r) => r.buying) / visits : null, lppc: orders ? lines / orders : null,
    abv: orders ? sales / orders : null,
    abvTarget: abvT.length ? abvT.reduce((n, r) => n + (r.abv_target ?? 0) * r.orders, 0) / abvT.reduce((n, r) => n + r.orders, 0) : null,
    active: s((r) => r.active.period), activeMonth: s((r) => r.active.month), activeTarget: s((r) => r.active.target ?? 0) || null, pjp, last30: s((r) => r.active.last30),
    adherence: planned ? s((r) => r.on_plan) / planned : null, planned, onPlan: s((r) => r.on_plan), visits, buying: s((r) => r.buying), lines, orders,
  };
}

/** Targets met, out of those that apply: sales vs target, productivity, LPPC. */
export function scoreOf(f: Fig, t: Targets) {
  const k = [toneOf(f.achievement, 1), toneOf(f.productivity, t.productivity), toneOf(f.lppc, t.lppc)].filter((x) => x !== "none");
  return { hit: k.filter((x) => x === "good").length, of: k.length };
}
/** Active customers this month against the monthly target, paced to the selling days gone. */
export const activeTone = (f: Fig, pace: number) => toneOf(f.activeMonth, f.activeTarget ? f.activeTarget * pace : null);

/** A rep's rank in each measure among the reps who worked in the group (#1 = best). */
export function rankIn(rs: MyRep[], key: string): Rank {
  const f: Partial<Record<MyKpi, (r: MyRep) => number | null>> = {
    sales: (r) => ratio(r.sales, r.target), abv: (r) => (r.orders >= 3 ? r.abv : null), active: (r) => r.active.period,
    lppc: (r) => (r.orders >= 3 ? r.lppc : null), adherence: (r) => r.adherence, productivity: (r) => (r.visits >= 5 ? r.productivity : null),
  };
  const out: Rank = {};
  (Object.keys(f) as MyKpi[]).forEach((k) => {
    const v = rs.filter((r) => r.days_worked > 0).map((r) => ({ key: r.key, v: f[k]!(r) })).filter((x) => x.v != null).sort((a, b) => (b.v as number) - (a.v as number));
    const i = v.findIndex((x) => x.key === key);
    out[k] = i < 0 ? null : { rank: i + 1, of: v.length };
  });
  return out;
}
export const byScore = (t: Targets) => (a: MyRep, b: MyRep) => {
  const x = scoreOf(figOf(a), t), y = scoreOf(figOf(b), t);
  return (y.of ? y.hit / y.of : -1) - (x.of ? x.hit / x.of : -1) || (ratio(b.sales, b.target) ?? 0) - (ratio(a.sales, a.target) ?? 0) || b.sales - a.sales;
};

export const clock = (hm: string) => { const [h, m] = hm.split(":").map(Number); return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`; };
export const kes = (v: number) => `KES ${kesN(v)}`;
export const mins = (n: number) => (n >= 60 ? `${Math.floor(n / 60)}h ${n % 60}m` : `${n}m`);

