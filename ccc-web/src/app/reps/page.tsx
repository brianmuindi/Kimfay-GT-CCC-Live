"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Activity, CircleDollarSign, Search, ShoppingCart, Timer, Users } from "lucide-react";
import { useApp, useDashboard, scopeArea, subColor } from "@/lib/state";
import { clock, F, toneClass } from "@/lib/format";
import type { Rep } from "@/lib/api";
import { Avatar, Card, Chip, Empty, Kpi, LoadingPage, PageHead, Progress, Segmented, StateDot, T, input } from "@/components/ui";
import { Heatmap, Leaderboard, RepStrip } from "@/components/charts";
import { Delta } from "@/components/delta";

type View = "live" | "sales" | "matrix";
type Filter = "all" | "active" | "quiet" | "sync" | "off" | "flagged";
type Sort = "sales" | "pace" | "projected" | "rate" | "visits" | "productivity" | "first";

const SORTS: [Sort, string][] = [["sales", "Sales"], ["pace", "Vs pace"], ["projected", "Projected close"], ["rate", "Sales per hour"], ["visits", "Visits"], ["productivity", "Productivity"], ["first", "First check-in"]];

export default function RepTracker() {
  const { data: d, isLoading } = useDashboard();
  const { openRep } = useApp();
  const [view, setView] = useState<View>("live");
  const [filter, setFilter] = useState<Filter>("all");
  const [sort, setSort] = useState<Sort>("sales");
  const [q, setQ] = useState("");
  useEffect(() => {
    try { const v = localStorage.getItem("ccc:repView"); if (v) setView(v as View); } catch { /* storage blocked */ }
  }, []);
  const changeView = (v: View) => { setView(v); try { localStorage.setItem("ccc:repView", v); } catch { /* storage blocked */ } };

  const reps = useMemo(() => {
    if (!d || d.empty) return [];
    const list = d.reps.filter((r) =>
      (filter === "all" || (filter === "active" && (r.state === "Active" || r.state.startsWith("Finished"))) || (filter === "quiet" && r.quiet) || (filter === "sync" && !!r.late_sync) ||
        (filter === "off" && r.actual_visits === 0 && !r.on_leave) || (filter === "flagged" && r.flags.length > 0)) &&
      (!q || `${r.rep} ${r.route} ${r.subregion}`.toLowerCase().includes(q.toLowerCase())));
    const key: Record<Sort, (r: Rep) => number | string> = {
      sales: (r) => -r.sales, pace: (r) => -(r.achievement_vs_pace ?? -1), projected: (r) => -(r.projected_sales ?? -1),
      rate: (r) => -(r.sales_per_hour ?? -1), visits: (r) => -r.actual_visits, productivity: (r) => -(r.productivity ?? -1), first: (r) => r.first_checkin || "99",
    };
    return [...list].sort((a, b) => (key[sort](a) < key[sort](b) ? -1 : key[sort](a) > key[sort](b) ? 1 : 0));
  }, [d, filter, sort, q]);

  if (isLoading || !d) return <LoadingPage />;
  if (d.empty) return <Empty title="No sales report for this day yet">Upload sales by reps and export master. <Link className="text-accent underline" href="/data">Go to Data uploads</Link></Empty>;
  const A = scopeArea(d)!;
  const counts = { active: d.reps.filter((r) => r.state === "Active" || r.state.startsWith("Finished")).length, idle: d.reps.filter((r) => r.quiet).length, sync: d.reps.filter((r) => r.late_sync).length, off: d.reps.filter((r) => r.actual_visits === 0 && !r.on_leave).length, flagged: d.reps.filter((r) => r.flags.length).length };
  const rate = d.reps.reduce((s, r) => s + (r.sales_per_hour ?? 0), 0);
  const maxOrder = Math.max(1, ...d.reps.flatMap((r) => r.orders_list.map((o) => o.value)));

  return (
    <>
      <PageHead title="Rep tracker" sub={<>Every rep's day so far, from first check-in to the {d.as_of_label} upload: where they are, what they've sold, and where they'll finish at today's rate.</>}
        right={<Segmented label="View" value={view} onChange={changeView} options={[["live", "Live"], ["sales", "Sales"], ["matrix", "By checkpoint"]]} />} />

      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,185px),1fr))] gap-4">
        <Kpi label="Sales so far" icon={<CircleDollarSign className="size-4" />} value={F.kesk(A.sales)}
          sub={<>{A.daily_target ? <><span className={toneClass(A.tone_achievement)}>{F.pct0(A.achievement)}</span> of {F.kesk(A.daily_target)}</> : "No target"}<div className="mt-2"><Progress value={A.achievement} pace={d.elapsed} height={7} /></div></>} />
        <Kpi label="Projected close" icon={<Activity className="size-4" />} value={F.kesk(A.projected_sales)} tone={A.tone_projection} sub={`${F.pct0(A.projected_achievement)} of target if every rep keeps today's rate`} />
        <Kpi label="Selling rate" icon={<Timer className="size-4" />} value={`${F.kesk(rate)}/h`} sub={`Across ${counts.active + counts.idle} reps in the field`} />
        <Kpi label="Orders" icon={<ShoppingCart className="size-4" />} value={F.int(A.orders)} sub={`${F.int(A.order_lines)} lines · average ${F.kesk(A.avg_order_value)}`} />
        <Kpi label="In the field" icon={<Users className="size-4" />} value={<span><span className="t-good">{counts.active}</span><span className="text-muted"> · </span><span className="t-watch">{counts.idle}</span><span className="text-muted"> · </span><span className="t-act">{counts.off}</span></span>}
          sub={`Active · no activity for ${d.settings.active_window_minutes}+ min (idle or not synced) · not started${counts.sync ? ` · ${counts.sync} syncing late` : ""}`} />
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <Segmented label="Show" value={filter} onChange={setFilter} options={[["all", `All ${d.reps.length}`], ["active", `Active ${counts.active}`], ["quiet", `No activity ${counts.idle}`], ["sync", `Late sync ${counts.sync}`], ["off", `Not started ${counts.off}`], ["flagged", `Flagged ${counts.flagged}`]]} />
        <label className="relative w-full sm:w-auto">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted" />
          <input className={`${input} w-full pl-8 sm:w-56`} placeholder="Find a rep or route" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Find a rep or route" />
        </label>
        <select className={input} value={sort} onChange={(e) => setSort(e.target.value as Sort)} aria-label="Sort reps">
          {SORTS.map(([v, t]) => <option key={v} value={v}>Sort by {t.toLowerCase()}</option>)}
        </select>
      </div>

      {view === "live" && <LiveTable reps={reps} maxOrder={maxOrder} />}
      {view === "sales" && (
        <>
          <div className="grid gap-5 xl:grid-cols-[1fr_1.25fr]">
            <Card title="Sales leaderboard" note="Coloured bar is sold so far, grey is projected close, black tick is the daily target"><Leaderboard d={d} reps={reps} onPick={openRep} /></Card>
            <Card title="Sales by hour" note="What each rep sold in each hour. Dashed cells are still to come."><Heatmap d={d} reps={reps} onPick={openRep} /></Card>
          </div>
          <SalesTable reps={reps} />
        </>
      )}
      {view === "matrix" && <Matrix reps={reps} />}
    </>
  );
}

function LiveTable({ reps, maxOrder }: { reps: Rep[]; maxOrder: number }) {
  const { data: d } = useDashboard();
  const { openRep } = useApp();
  if (!d) return null;
  const vs = d.compare ? (d.compare.same_time ?? d.compare.close) : null;
  return (
    <Card className="p-0">
      <div className="overflow-x-auto">
        <table className={T.table}>
          <thead>
            <tr>
              <th className={`${T.th} pl-5`}>Rep</th><th className={T.th}>Status</th><th className={`${T.th} min-w-[240px]`}>Day so far</th>
              <th className={`${T.th} ${T.n}`}>Visits</th><th className={`${T.th} ${T.n}`}>Prod.</th><th className={`${T.th} ${T.n}`}>LPPC</th>
              <th className={`${T.th} min-w-[170px]`}>Sales vs target</th><th className={`${T.th} ${T.n}`}>Per hour</th><th className={`${T.th} ${T.n}`}>Projected</th>
              <th className={T.th}>Last order</th><th className={`${T.th} pr-5`}>Since last upload</th>
            </tr>
          </thead>
          <tbody>
            {reps.map((r) => (
              <tr key={r.key} className="cursor-pointer hover:bg-panel-2" onClick={() => openRep(r.key)}>
                <td className={`${T.td} pl-5`}>
                  <div className="flex items-center gap-3">
                    <Avatar name={r.rep} color={subColor(d, r.subregion)} />
                    <div className="min-w-0">
                      <div className="font-semibold">{r.rep}</div>
                      <div className="max-w-[180px] truncate text-[12px] text-muted">{r.subregion} · {r.route || "route not known"}</div>
                      {r.flags.length > 0 && <div className="mt-1 flex flex-wrap gap-1">{r.flags.slice(0, 2).map((f) => <Chip key={f} tone={f === "Not active" ? "act" : "watch"}>{f}</Chip>)}{r.flags.length > 2 && <Chip>+{r.flags.length - 2}</Chip>}</div>}
                    </div>
                  </div>
                </td>
                <td className={T.td}>
                  <div className="flex items-center gap-2 whitespace-nowrap font-medium" title={r.quiet_reason ?? undefined}><StateDot tone={r.tone_state} />{r.state}</div>
                  {r.quiet && <div className="whitespace-nowrap text-[11.5px] t-watch">{r.late_sync ? "Likely not synced" : "Idle or not synced"}</div>}
                  {r.late_sync && !r.quiet && <div className="whitespace-nowrap text-[11.5px] t-watch">Late sync: {r.late_sync.orders} {r.late_sync.orders === 1 ? "order" : "orders"}</div>}
                  <div className="whitespace-nowrap text-[12px] text-muted">{r.first_checkin ? `In ${clock(r.first_checkin)} · last ${clock(r.last_activity)}` : "No check-in"}</div>
                </td>
                <td className={T.td}><RepStrip d={d} r={r} maxOrder={maxOrder} /></td>
                <td className={`${T.td} ${T.n}`}>
                  <div className="font-medium">{r.actual_visits}<span className="text-muted">/{r.planned_visits}</span></div>
                  <div className="ml-auto mt-1 w-16"><Progress value={r.checkin_rate} pace={d.elapsed} color={subColor(d, r.subregion)} height={4} /></div>
                </td>
                <td className={`${T.td} ${T.n} font-medium ${toneClass(r.tone_productivity)}`}>{F.pct0(r.productivity)}</td>
                <td className={`${T.td} ${T.n} font-medium ${toneClass(r.tone_lppc)}`} title={r.lppc_target ? `Monthly target ${F.dec1(r.lppc_target)}` : undefined}>{F.dec1(r.lppc)}</td>
                <td className={T.td}>
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="num text-[16px] font-semibold">{F.kesk(r.sales)}</span>
                    <span className={`text-[12px] font-semibold ${toneClass(r.tone_achievement)}`}>{F.pct0(r.achievement_vs_pace)} of pace</span>
                  </div>
                  <div className="my-1.5"><Progress value={r.achievement} pace={d.elapsed} color={subColor(d, r.subregion)} height={6} /></div>
                  <div className="text-[11.5px] text-muted">{r.daily_target ? `${F.pct0(r.achievement)} of ${F.kesk(r.daily_target)}` : "no target"}</div>
                  {vs?.reps[r.key] && <div className="flex items-center gap-1 text-[11.5px] text-muted">vs {d.compare?.prev_label}: <Delta now={r.sales} then={vs.reps[r.key].sales} small /></div>}
                </td>
                <td className={`${T.td} ${T.n} font-medium`}>{r.sales_per_hour ? F.kesk(r.sales_per_hour) : "—"}</td>
                <td className={`${T.td} ${T.n}`}>
                  <div className={`font-semibold ${toneClass(r.tone_projection)}`}>{F.kesk(r.projected_sales)}</div>
                  <div className="text-[11.5px] text-muted">{r.projected_achievement != null ? `${F.pct0(r.projected_achievement)} of target` : ""}</div>
                </td>
                <td className={T.td}>
                  {r.last_order ? <><div className="font-medium">{F.kesk(r.last_order.value)}</div><div className="max-w-[140px] truncate text-[11.5px] text-muted">{clock(r.last_order.time)} · {r.last_order.customer}</div></> : <span className="text-muted">No orders</span>}
                </td>
                <td className={`${T.td} pr-5`}>
                  {r.delta ? <><div className={`font-medium ${r.delta.sales > 0 ? "t-good" : "text-muted"}`}>{r.delta.sales > 0 ? `+${F.kesk(r.delta.sales)}` : "No new sales"}</div><div className="text-[11.5px] text-muted">+{r.delta.check_ins} visits since {r.delta.since}</div></> : <span className="text-[12px] text-muted">First upload today</span>}
                </td>
              </tr>
            ))}
            {!reps.length && <tr><td colSpan={11} className={`${T.td} py-10 text-center text-muted`}>No reps match.</td></tr>}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

function SalesTable({ reps }: { reps: Rep[] }) {
  const { data: d } = useDashboard();
  const { openRep } = useApp();
  if (!d) return null;
  return (
    <Card title="Sales detail" className="p-0 [&>div:first-child]:px-5 [&>div:first-child]:pt-5">
      <div className="overflow-x-auto">
        <table className={T.table}>
          <thead><tr>
            <th className={`${T.th} pl-5`}>Rep</th><th className={`${T.th} ${T.n}`}>Sales</th><th className={`${T.th} ${T.n}`}>Target</th><th className={`${T.th} ${T.n}`}>Achieved</th>
            <th className={`${T.th} ${T.n}`}>Ahead / behind pace</th><th className={`${T.th} ${T.n}`}>Projected</th><th className={`${T.th} ${T.n}`}>Orders</th><th className={`${T.th} ${T.n}`}>Avg order</th>
            {d.focus_lines.map((n) => <th key={n} className={`${T.th} ${T.n}`}>{n} cs</th>)}<th className={`${T.th} ${T.n} pr-5`}>Rank</th>
          </tr></thead>
          <tbody>
            {reps.map((r) => (
              <tr key={r.key} className="cursor-pointer hover:bg-panel-2" onClick={() => openRep(r.key)}>
                <td className={`${T.td} whitespace-nowrap pl-5 font-medium`}><span className="mr-2 inline-block size-2 rounded-full" style={{ background: subColor(d, r.subregion) }} />{r.rep}</td>
                <td className={`${T.td} ${T.n} font-semibold`}>{F.kes(r.sales)}</td>
                <td className={`${T.td} ${T.n} text-muted`}>{F.kes(r.daily_target)}</td>
                <td className={`${T.td} ${T.n} font-medium ${toneClass(r.tone_achievement)}`}>{F.pct0(r.achievement)}</td>
                <td className={`${T.td} ${T.n} ${(r.pace_gap ?? 0) >= 0 ? "t-good" : "t-act"}`}>{r.pace_gap == null ? "—" : `${r.pace_gap >= 0 ? "+" : ""}${F.kesk(r.pace_gap)}`}</td>
                <td className={`${T.td} ${T.n} ${toneClass(r.tone_projection)}`}>{F.kesk(r.projected_sales)}</td>
                <td className={`${T.td} ${T.n}`}>{r.orders}</td>
                <td className={`${T.td} ${T.n}`}>{F.kesk(r.avg_order_value)}</td>
                {d.focus_lines.map((n) => <td key={n} className={`${T.td} ${T.n} ${r.actual_visits && !r.focus[n].cases ? "t-act" : ""}`}>{F.cases(r.focus[n].cases)}</td>)}
                <td className={`${T.td} ${T.n} pr-5 text-muted`}>{r.sales_rank ? `${r.sales_rank} of ${r.active_in_region}` : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

function Matrix({ reps }: { reps: Rep[] }) {
  const { data: d } = useDashboard();
  const { openRep } = useApp();
  if (!d) return null;
  return (
    <Card title="Sales and visits at each upload" note={d.snapshots.length === 1 ? "One upload so far today. Each new sales report adds a column, so you can see who moved between checkpoints." : "Each sales report upload is a column. Green is new sales since the previous upload."} className="p-0 [&>div:first-child]:px-5 [&>div:first-child]:pt-5">
      <div className="overflow-x-auto">
        <table className={T.table}>
          <thead><tr><th className={`${T.th} pl-5`}>Rep</th>{d.snapshots.map((s) => <th key={s.time} className={`${T.th} ${T.n}`}>{s.label}<div className="normal-case tracking-normal">{clock(s.slot)} checkpoint</div></th>)}<th className={`${T.th} ${T.n} pr-5`}>Projected close</th></tr></thead>
          <tbody>
            {reps.map((r) => (
              <tr key={r.key} className="cursor-pointer hover:bg-panel-2" onClick={() => openRep(r.key)}>
                <td className={`${T.td} pl-5 font-medium`}>{r.rep}<div className="text-[12px] font-normal text-muted">{r.subregion}</div></td>
                {d.snapshots.map((s, i) => {
                  const h = r.history.find((x) => x.time === s.time);
                  const prev = i ? r.history.find((x) => x.time === d.snapshots[i - 1].time) : r.history[0];
                  if (!h) return <td key={s.time} className={`${T.td} ${T.n} text-muted`}>—</td>;
                  const dv = prev ? h.sales - prev.sales : 0;
                  return (
                    <td key={s.time} className={`${T.td} ${T.n}`}>
                      <div className="font-semibold">{F.kesk(h.sales)}</div>
                      <div className={`text-[11.5px] ${dv > 0 ? "t-good" : "text-muted"}`}>{dv > 0 ? `+${F.kesk(dv)}` : "no new sales"} · {h.check_ins} visits</div>
                    </td>
                  );
                })}
                <td className={`${T.td} ${T.n} pr-5 font-semibold ${toneClass(r.tone_projection)}`}>{F.kesk(r.projected_sales)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}
