"use client";

import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowDown, ArrowUp, Minus, Scale, Trophy } from "lucide-react";
import clsx from "clsx";
import { api, type Board, type BoardRow, type LeaderboardScoring, type ScoreKpi } from "@/lib/api";
import { useDashboard, subColor } from "@/lib/state";
import { F, todayISO } from "@/lib/format";
import { Card, Empty, LoadingPage, PageHead, Segmented, T } from "@/components/ui";

type Period = Board["period"];
type Key = "score" | "contribution" | "productivity" | "lppc" | "achievement" | "sales" | "coverage";
type Measure = Exclude<Key, "score">;
type Row = Pick<BoardRow, "key" | "sales" | "achievement" | "lppc" | "productivity" | "coverage" | "visits" | "orders"> & Partial<BoardRow> & { contribution: number | null; eligible?: boolean };

const PERIODS: [Period, string][] = [["day", "Today"], ["week", "This week"], ["month", "This month"], ["quarter", "This quarter"], ["year", "This year"]];
const KEYS: [Key, string][] = [["score", "Overall score"], ["achievement", "% of target"], ["productivity", "Productivity"], ["lppc", "LPPC"], ["coverage", "Coverage"], ["contribution", "Sales contribution"]];
const LABEL: Record<Key, string> = Object.fromEntries([...KEYS, ["sales", "Sales"]]) as Record<Key, string>;
const KPIS: ScoreKpi[] = ["achievement", "productivity", "lppc", "coverage", "contribution"];
// small samples swing wildly (1 visit = 100%), so these need a minimum to be ranked
const MIN_VISITS = 5, MIN_ORDERS = 3;
const MEDAL = ["🥇", "🥈", "🥉"];
// used until an admin saves their own weights (same as the API defaults)
const DEFAULT_SCORING: LeaderboardScoring = {
  mode: "hit",
  cap: 1.2,
  kpis: {
    achievement: { label: "% of target", weight: 25, target: 1 },
    productivity: { label: "Productivity", weight: 25, target: 0.9 },
    lppc: { label: "LPPC", weight: 25, target: 4 },
    coverage: { label: "Coverage", weight: 25, target: 1 },
    contribution: { label: "Sales contribution (vs the average rep)", weight: 0, target: 1 },
  },
};

const value = (r: Row, k: Measure): number | null => {
  // rates are only ranked for reps who worked at least half the selling days in the period
  if (r.eligible === false && (k === "productivity" || k === "lppc" || k === "coverage" || k === "achievement")) return null;
  if (k === "productivity") return r.visits >= MIN_VISITS ? r.productivity : null;
  if (k === "lppc") return r.orders >= MIN_ORDERS ? r.lppc : null;
  return r[k] as number | null;
};
// Scored KPIs are rounded DOWN, with an extra decimal, so a value never looks on target when it isn't
// (at 1 decimal, LPPC 3.95 showed as "4"; at 0 decimals, productivity 89.6% showed as "90%").
const down = (v: number, places: number) => Math.floor(v * 10 ** places + 1e-9) / 10 ** places;
const show = (k: Measure, v: number | null | undefined) => (v == null ? "—" : k === "sales" ? F.kesk(v) : k === "lppc" ? down(v, 2).toFixed(2)
  : k === "contribution" ? F.pct(v) : `${down(v * 100, 1).toFixed(1).replace(/\.0$/, "")}%`);
const showTarget = (k: ScoreKpi, t: number) => (k === "lppc" ? F.dec1(t) : k === "contribution" ? `${F.dec1(t)}× the average rep` : F.pct0(t));

type Part = { value: number | null; ratio: number | null; hit: boolean | null; points: number | null; weight: number };
/** score: the ranking score. closeness: the proportional score (value ÷ target, capped), the score in proportional mode. */
type Scored = { score: number | null; closeness: number | null; parts: Partial<Record<ScoreKpi, Part>> };

/**
 * The overall score. Each KPI is judged against its own target, not against other reps, so a rep's score doesn't depend on who else is listed.
 * - Hit or miss (default): a KPI at or above target scores its full weight, below target 0. Scores move in steps (25 each with four equal KPIs).
 * - Proportional: a KPI scores value ÷ target × weight, capped at cap × weight; 100 = every KPI exactly on target.
 * - Productivity / LPPC too thin to measure (under 5 visits / 3 orders) score 0: no activity is not neutral.
 * - % of target with no target set, or coverage with no planned visits, is left out and the other weights share its place.
 * - Reps who worked under half the selling days get no score (listed, not ranked).
 * - Sales contribution compares a rep's sales with the average rep here (1.0 = average).
 */
function scoreOf(r: Row, n: number, sc: LeaderboardScoring): Scored {
  if (r.eligible === false) return { score: null, closeness: null, parts: {} };
  const hitMode = (sc.mode ?? "hit") === "hit";
  let sum = 0, hits = 0, weights = 0;
  const parts: Scored["parts"] = {};
  for (const k of KPIS) {
    const { weight, target } = sc.kpis[k] ?? { weight: 0, target: 1 };
    if (!weight || !target) continue;
    let v: number | null;
    if (k === "contribution") v = r.contribution != null ? r.contribution * n : null;
    else v = value(r, k);
    const thin = (k === "productivity" && r.visits < MIN_VISITS) || (k === "lppc" && r.orders < MIN_ORDERS);
    if (v == null && !thin) { parts[k] = { value: null, ratio: null, hit: null, points: null, weight }; continue; } // not measurable: weight shared out
    const raw = v == null ? 0 : Math.max(v / target, 0);
    const ratio = Math.min(raw, sc.cap);
    const hit = raw >= 1 - 1e-9;
    parts[k] = { value: v, ratio, hit, points: 0, weight };
    sum += ratio * weight;
    hits += hit ? weight : 0;
    weights += weight;
  }
  if (!weights) return { score: null, closeness: null, parts };
  for (const k of KPIS) {
    const p = parts[k];
    if (p && p.ratio != null) p.points = ((hitMode ? (p.hit ? 1 : 0) : p.ratio) * p.weight * 100) / weights;
  }
  const closeness = (sum / weights) * 100;
  return { score: hitMode ? (hits / weights) * 100 : closeness, closeness, parts };
}

/** Sales contribution, the rank in each measure, and the overall rank by score (ties go to the bigger sales contribution). */
function rankAll<R extends Omit<Row, "contribution">>(input: R[], sc: LeaderboardScoring) {
  const total = input.reduce((n, r) => n + r.sales, 0);
  const rows: (R & { contribution: number | null })[] = input.map((r) => ({ ...r, contribution: total > 0 ? r.sales / total : null }));
  const ranks: Record<string, Partial<Record<Key, number>>> = Object.fromEntries(rows.map((r) => [r.key, {}]));
  (["contribution", "productivity", "lppc", "achievement", "sales", "coverage"] as const).forEach((k) => {
    [...rows].filter((r) => value(r, k) != null).sort((a, b) => (value(b, k) ?? 0) - (value(a, k) ?? 0)).forEach((r, i) => { ranks[r.key][k] = i + 1; });
  });
  const scores: Record<string, Scored> = Object.fromEntries(rows.map((r) => [r.key, scoreOf(r, rows.length, sc)]));
  [...rows].filter((r) => scores[r.key].score != null)
    .sort((a, b) => (scores[b.key].score ?? 0) - (scores[a.key].score ?? 0) || (b.contribution ?? 0) - (a.contribution ?? 0))
    .forEach((r, i) => { ranks[r.key].score = i + 1; });
  return { rows, ranks, scores };
}

function Move({ now, before }: { now: number | undefined; before: number | undefined }) {
  if (now == null) return null;
  if (before == null) return <span className="text-[11.5px] text-muted">new</span>;
  const d = before - now;
  if (d === 0) return <Minus className="size-3.5 text-muted" aria-label="no change" />;
  return d > 0
    ? <span className="inline-flex items-center text-[12px] font-medium t-good" aria-label={`up ${d}`}><ArrowUp className="size-3.5" />{d}</span>
    : <span className="inline-flex items-center text-[12px] font-medium t-act" aria-label={`down ${-d}`}><ArrowDown className="size-3.5" />{-d}</span>;
}

const RankChip = ({ n }: { n: number | undefined }) => n == null ? null
  : <span className={clsx("ml-1.5 inline-block min-w-[2.2em] rounded-full px-1.5 py-px text-center text-[11px] font-semibold", n === 1 ? "bg-watch-bg text-watch" : n <= 3 ? "bg-good-bg text-good" : "bg-panel-2 text-muted")}>#{n}</span>;

const scoreTone = (s: number | null) => (s == null ? "text-muted" : s >= 100 ? "t-good" : s >= 75 ? "" : s >= 50 ? "t-watch" : "t-act");

/** Score with a bar: the tick marks 100 (every weighted KPI on target). */
function ScoreBar({ s, cap, hit }: { s: number | null; cap: number; hit: boolean }) {
  if (s == null) return <span className="text-muted">—</span>;
  const max = hit ? 100 : cap * 100;
  return (
    <div className="flex min-w-[130px] items-center gap-2">
      <span className={clsx("num w-9 text-right text-[15px] font-semibold", scoreTone(s))}>{Math.round(s)}</span>
      <div className="relative h-2 flex-1 rounded-full bg-grid">
        <div className="h-2 rounded-full" style={{ width: `${(Math.min(s, max) / max) * 100}%`, background: s >= 100 ? "var(--good)" : s >= 80 ? "var(--s1)" : s >= 60 ? "var(--watch)" : "var(--act)" }} />
        {!hit && <div className="absolute -top-1 h-4 w-0.5 rounded" style={{ left: `${(100 / max) * 100}%`, background: "var(--pace)" }} title="100 = every weighted KPI on target" />}
      </div>
    </div>
  );
}

export default function LeaderboardPage() {
  const { data: d } = useDashboard();
  const [period, setPeriod] = useState<Period>("week");
  const [key, setKey] = useState<Key>("score");
  const [area, setArea] = useState<"region" | "all">("region");
  const sc = d?.settings.leaderboard ?? DEFAULT_SCORING;
  const hitMode = (sc.mode ?? "hit") === "hit";
  const q = useQuery({
    queryKey: ["leaderboard", period, area, d?.day, d?.region, d?.subregion],
    queryFn: () => api.leaderboard({ period, area, day: d?.day, region: d?.region, subregion: d?.subregion }),
    enabled: !!d && !d.empty, staleTime: 60_000,
  });
  const b = q.data;
  const now = useMemo(() => rankAll((b?.rows ?? []) as Omit<Row, "contribution">[], sc), [b, sc]);
  // older cached data may lack visits/orders on the previous period: treat as 0
  const before = useMemo(() => rankAll(((b?.prev_rows ?? []) as Omit<Row, "contribution">[]).map((r) => ({ ...r, visits: r.visits ?? 0, orders: r.orders ?? 0 })), sc), [b, sc]);
  const ordered = useMemo(() => [...now.rows].sort((x, y) => (now.ranks[x.key][key] ?? 9999) - (now.ranks[y.key][key] ?? 9999)), [now, key]);

  if (!d || q.isLoading) return <LoadingPage />;
  if (d.empty || !b) return <Empty title="No sales report for this day yet">The leaderboard appears once sales reports are uploaded.</Empty>;

  const isToday = b.day === todayISO();
  const all = area === "all";
  const weighted = KPIS.filter((k) => sc.kpis[k]?.weight > 0);
  const weightTotal = weighted.reduce((n, k) => n + sc.kpis[k].weight, 0);
  const formula = weighted.map((k) => `${Math.round((sc.kpis[k].weight / weightTotal) * 100)}% ${sc.kpis[k].label.split(" (")[0].toLowerCase()}`).join(" + ");
  const note = [
    b.partial ? `Data in the CCC starts on ${new Date(`${b.data_from}T00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}, so ${b.label} covers the ${b.days_loaded} selling ${b.days_loaded === 1 ? "day" : "days"} loaded so far.` : `${b.days_loaded} selling ${b.days_loaded === 1 ? "day" : "days"}.`,
    isToday ? "Today counts so far." : "",
    b.prev?.days_loaded ? `Arrows compare with ${b.prev.label}.` : "No earlier period loaded yet, so no arrows.",
  ].filter(Boolean).join(" ");
  const headline = (r: Row) => key === "score"
    ? <span className={clsx("num text-[28px] font-semibold leading-none", scoreTone(now.scores[r.key].score))}>{now.scores[r.key].score == null ? "—" : Math.round(now.scores[r.key].score!)}<span className="ml-1 text-[13px] font-medium text-muted">points</span></span>
    : <span className="num text-[28px] font-semibold leading-none">{show(key, value(r, key))}</span>;
  const unscored = now.rows.filter((r) => now.scores[r.key].score == null).length;

  return (
    <>
      <PageHead title="Leaderboard" sub={<>{b.area} · {b.label}. {note}</>}
        right={<Segmented label="Area" value={area} onChange={setArea} options={[["region", d.subregion || d.region], ["all", "All regions"]]} />} />

      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
        <Segmented label="Period" value={period} onChange={setPeriod} options={PERIODS} />
        <div className="flex items-center gap-2 text-[12.5px] text-muted">Rank by <Segmented label="Rank by" value={key} onChange={setKey} options={KEYS} /></div>
      </div>

      {/* how the overall score is built */}
      <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-line bg-panel px-4 py-3 text-[12.5px]">
        <span className="inline-flex items-center gap-1.5 font-semibold"><Scale className="size-4 text-accent" />Overall score</span>
        {weighted.length ? weighted.map((k) => (
          <span key={k} className="rounded-full bg-panel-2 px-2.5 py-1">
            <b className="num">{Math.round((sc.kpis[k].weight / weightTotal) * 100)}%</b> {sc.kpis[k].label} <span className="text-muted">· target {showTarget(k, sc.kpis[k].target)}</span>
          </span>
        )) : <span className="text-muted">No KPI has a weight yet: set them in Settings.</span>}
        <span className="text-muted">{hitMode
          ? "A KPI on target scores its full weight; below target it scores 0. 100 = every KPI on target. Ties go to the rep with the bigger sales contribution."
          : `Each KPI scores its value ÷ target (capped at ${Math.round(sc.cap * 100)}), so 100 = every weighted KPI on target.`} Admins change weights, targets and the scoring in Settings.</span>
      </div>

      {now.rows.length === 0 ? <Empty title="No rep worked in this period">Pick another period or area.</Empty> : (
        <>
          {/* podium for the chosen ranking */}
          <div className="grid gap-3 sm:grid-cols-3">
            {ordered.filter((r) => now.ranks[r.key][key] != null).slice(0, 3).map((r, i) => (
              <div key={r.key} className={clsx("rise flex flex-col gap-1 rounded-2xl border p-4 shadow-sm", i === 0 ? "border-[var(--watch)]/50 bg-watch-bg/40" : "border-line bg-panel")}>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-2xl" aria-label={`Number ${i + 1}`}>{MEDAL[i]}</span>
                  <Move now={now.ranks[r.key][key]} before={before.ranks[r.key]?.[key]} />
                </div>
                <div className="truncate text-[16px] font-semibold">{r.rep}</div>
                <div className="truncate text-[12.5px] text-muted">{r.subregion}{all ? ` · ${r.region}` : ""}</div>
                <div className="mt-1">{headline(r)}</div>
                <div className="text-[12.5px] text-muted">
                  {key === "score"
                    ? weighted.map((k) => `${sc.kpis[k].label.split(" (")[0]} ${show(k, now.scores[r.key].parts[k]?.value ?? null)}`).join(" · ")
                    : `${LABEL[key]} · ${F.kesk(r.sales)} sales (${F.pct(r.contribution)})`}
                </div>
              </div>
            ))}
          </div>

          <Card title={<span className="flex items-center gap-2"><Trophy className="size-4 text-watch" />Every rep</span>}
            note={`Ranked by ${LABEL[key].toLowerCase()}${key === "score" ? ` = ${formula}, ${hitMode ? "each scored in full when on target and 0 when not (ties go to the rep with the bigger sales contribution)" : "each scored against its target"}` : ""}. Under each KPI: ${hitMode ? "✓ on target or ✗ not, with the points it adds" : "the points it adds to the score"}, and #n, the rep's rank on that KPI alone. Productivity under ${MIN_VISITS} visits or LPPC under ${MIN_ORDERS} orders scores 0. % of target with no target set, or coverage with no planned visits, is left out and the other weights share its place. Reps who worked under half the selling days are listed but not scored.${unscored ? ` ${unscored} not scored here.` : ""}`}
            className="p-0 [&>div:first-child]:px-5 [&>div:first-child]:pt-5">
            <div className="overflow-x-auto">
              <table className={T.table}>
                <thead><tr>
                  <th className={`${T.th} pl-5`}>#</th><th className={T.th} /><th className={T.th}>Rep</th><th className={clsx(T.th, key === "score" && "text-ink")}>Score</th>
                  {KPIS.map((k) => <th key={k} className={clsx(T.th, T.n, key === k && "text-ink")}>{LABEL[k]}{sc.kpis[k]?.weight ? <span className="ml-1 normal-case text-accent">{Math.round((sc.kpis[k].weight / weightTotal) * 100)}%</span> : null}</th>)}
                  <th className={clsx(T.th, T.n)}>Sales</th><th className={`${T.th} ${T.n} pr-5`}>Days worked</th>
                </tr></thead>
                <tbody>
                  {ordered.map((r) => {
                    const rk = now.ranks[r.key];
                    const pos = rk[key];
                    const s = now.scores[r.key];
                    return (
                      <tr key={r.key} className={clsx(pos != null && pos <= 3 && "bg-panel-2/40")}>
                        <td className={`${T.td} pl-5 num font-semibold`}>{pos == null ? "—" : pos <= 3 ? MEDAL[pos - 1] : pos}</td>
                        <td className={T.td}><Move now={pos} before={before.ranks[r.key]?.[key]} /></td>
                        <td className={T.td}>
                          <div className="flex items-center gap-2 whitespace-nowrap font-medium"><span className="size-2 shrink-0 rounded-full" style={{ background: subColor(d, r.subregion ?? "") }} />{r.rep}</div>
                          <div className="pl-4 text-[12px] text-muted">{r.subregion}{all ? ` · ${r.region}` : ""}</div>
                        </td>
                        <td className={T.td}><ScoreBar s={s.score} cap={sc.cap} hit={hitMode} /></td>
                        {KPIS.map((k) => {
                          const p = s.parts[k];
                          return (
                            <td key={k} className={clsx(T.td, T.n, key === k && "font-semibold")}>
                              <div>{show(k, value(r, k))}<RankChip n={rk[k]} /></div>
                              {p && <div className={clsx("text-[11.5px]", p.points == null ? "text-muted" : p.hit ? "t-good" : hitMode || (p.ratio ?? 0) < 0.8 ? "t-act" : "text-muted")}
                                title={p.points == null ? "Not measurable for this rep: left out of the score" : `${Math.round((p.ratio ?? 0) * 100)}% of target${hitMode ? (p.hit ? ": target met" : ": target not met") : " × weight"}`}>
                                {p.points == null ? "not scored" : hitMode ? `${p.hit ? "✓" : "✗"} ${F.dec1(p.points)} pts` : `${F.dec1(p.points)} pts`}</div>}
                            </td>
                          );
                        })}
                        <td className={`${T.td} ${T.n}`}>{F.kesk(r.sales)}</td>
                        <td className={clsx(T.td, T.n, "pr-5", r.eligible === false ? "t-watch" : "text-muted")} title={r.eligible === false ? "Worked under half the days: not scored" : undefined}>{r.days_worked} of {r.days}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Card>
        </>
      )}
    </>
  );
}
