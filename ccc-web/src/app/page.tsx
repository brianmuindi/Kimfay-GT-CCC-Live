"use client";

import Link from "next/link";
import { Activity, CircleDollarSign, Gauge, Layers, ShoppingCart, Users } from "lucide-react";
import { useApp, useDashboard, usePrefetchRegion, scopeArea, subAreas, subColor } from "@/lib/state";
import { F, longDate, toneClass } from "@/lib/format";
import type { Dashboard } from "@/lib/api";
import { Card, Chip, Empty, Kpi, LoadingPage, PageHead, Progress, T } from "@/components/ui";
import { HourlyBars, PaceChart } from "@/components/charts";
import { ActNowCard } from "@/components/act-now";
import { Delta } from "@/components/delta";

function Split({ d, render }: { d: Dashboard; render: (a: Dashboard["areas"][number]) => React.ReactNode }) {
  const subs = d.areas.filter((a) => a.level === "subregion");
  if (d.subregion || subs.length < 2) return null;
  return (
    <div className="grid grid-cols-2 gap-2">
      {subs.map((a) => (
        <div key={a.area} className="min-w-0">
          <div className="flex items-center gap-1.5 truncate text-muted"><span className="size-2 rounded-full" style={{ background: subColor(d, a.area) }} />{a.area}</div>
          <div className="font-medium">{render(a)}</div>
        </div>
      ))}
    </div>
  );
}

export default function Overview() {
  const { data: d, isLoading, error } = useDashboard();
  const { openRep, setFilters } = useApp();
  const prefetch = usePrefetchRegion();
  if (isLoading || !d) return error ? <Empty title="The API did not answer">{String(error)}</Empty> : <LoadingPage />;
  if (d.empty) return <Empty title="No sales report for this day yet">Upload sales by reps and export master to start the day. <Link className="text-accent underline" href="/data">Go to Data uploads</Link></Empty>;
  const A = scopeArea(d)!;
  const name = d.subregion || d.region;
  const fl = d.focus_lines[0];
  const reps = d.reps;
  const onLeave = reps.filter((r) => r.on_leave);
  const notStarted = reps.filter((r) => r.actual_visits === 0 && !r.on_leave);
  const working = A.reps_total - onLeave.length;
  const idle = reps.filter((r) => r.quiet);
  const act = reps.filter((r) => r.actual_visits > 0);
  const top = [...act].sort((a, b) => b.sales - a.sales)[0];
  const low = [...act].filter((r) => r.achievement_vs_pace != null).sort((a, b) => (a.achievement_vs_pace ?? 0) - (b.achievement_vs_pace ?? 0))[0];
  const subs = subAreas(d).filter((a) => a.achievement != null).sort((a, b) => (b.achievement ?? 0) - (a.achievement ?? 0));
  const vsSide = d.compare ? (d.compare.same_time ?? d.compare.close) : null;
  const vsArea = vsSide?.areas[name] ?? null;
  const vsLabel = d.compare ? (d.compare.same_time ? `${d.compare.prev_label} same time` : `${d.compare.prev_label} close`) : "";

  return (
    <>
      <PageHead title={`${name}: today so far`} sub={<>{longDate(d.day)} · sales as of <b className="text-ink">{d.as_of_label}</b>{d.visits_as_of_label && d.visits_as_of_label !== d.as_of_label ? <> (orders export; visits and check-ins as of {d.visits_as_of_label}, the latest sales report)</> : null} · {F.pct0(d.elapsed)} of the selling day gone · targets for {d.month} over {d.selling_days} selling days</>} />

      <div className="grid gap-5 xl:grid-cols-[1fr_1.15fr]">
        <Card title="Where things stand" className="bg-gradient-to-br from-panel to-accent-soft/40">
          <div className="flex flex-col gap-3 text-[15px] leading-relaxed">
            <p>By {d.as_of_label}, {name} has booked <b>{F.kes(A.sales)}</b>{A.daily_target ? <>, <b className={toneClass(A.tone_achievement)}>{F.pct0(A.achievement)}</b> of the {F.kesk(A.daily_target)} daily target{A.reps_on_leave?.length ? <> (leaving out {A.reps_on_leave.join(", ")}, on leave)</> : null}. With {F.pct0(d.elapsed)} of the day gone, that is <b className={(A.pace_gap ?? 0) >= 0 ? "t-good" : "t-act"}>{(A.pace_gap ?? 0) >= 0 ? "ahead of" : "behind"} pace by {F.kesk(Math.abs(A.pace_gap ?? 0))}</b>. At the current rate the day ends near <b className={toneClass(A.tone_projection)}>{F.kesk(A.projected_sales)}</b> ({F.pct0(A.projected_achievement)} of target).</> : ". Targets for this month are not loaded."}</p>
            <p>{subs.length > 1 && <>{subs[0].area} leads at <b className={toneClass(subs[0].tone_achievement)}>{F.pct0(subs[0].achievement)}</b>; {subs[subs.length - 1].area} trails at <b className={toneClass(subs[subs.length - 1].tone_achievement)}>{F.pct0(subs[subs.length - 1].achievement)}</b>. </>}
              {A.reps_active} of {working} {onLeave.length ? "working " : ""}reps have checked in{notStarted.length ? <>; <b className="t-act">{notStarted.map((r) => r.rep).join(", ")}</b> {notStarted.length === 1 ? "has" : "have"} not started</> : ""}
              {onLeave.length ? <>; {onLeave.map((r) => r.rep + (r.leave && !r.leave.approved ? " (not yet approved in the SFA)" : "")).join(", ")} {onLeave.length === 1 ? "is" : "are"} on leave</> : ""}{idle.length ? <>; <b className="t-watch">{idle.map((r) => r.rep).join(", ")}</b> {idle.length === 1 ? "has" : "have"} shown no activity for over {d.settings.active_window_minutes} min (idle, or their app hasn&apos;t synced)</> : ""}.</p>
            <p>Field execution: {A.actual_visits} of {A.planned_visits} planned visits, Productivity <b className={toneClass(A.tone_productivity)}>{F.pct(A.productivity)}</b>, LPPC <b className={toneClass(A.tone_lppc)}>{F.dec1(A.lppc)}</b>, {A.orders} orders averaging {F.kesk(A.avg_order_value)}.</p>
            {top && <p>Top seller <button type="button" className="font-semibold underline decoration-line underline-offset-4" onClick={() => openRep(top.key)}>{top.rep}</button> with {F.kes(top.sales)}{low && low !== top ? <>; furthest behind <button type="button" className="font-semibold text-act underline decoration-line underline-offset-4" onClick={() => openRep(low.key)}>{low.rep}</button> at {F.pct0(low.achievement_vs_pace)} of pace</> : ""}.</p>}
            {d.focus_lines.map((n) => { const f = A.focus[n]; return <p key={n}>{n}: {F.cases(f.cases)} cases to {f.outlets} outlets{f.target ? <>, <b className={toneClass(f.tone)}>{F.pct0(f.achievement)} of target</b></> : ""}{f.not_sold_by.length ? <>; not yet sold by <b className="t-act">{f.not_sold_by.join(", ")}</b></> : ""}.</p>; })}
          </div>
        </Card>
        <ActNowCard d={d} />
      </div>

      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,240px),1fr))] gap-4">
        <div>
          <Kpi label="Sales booked" icon={<CircleDollarSign className="size-4" />} value={F.kes(A.sales)}
            sub={A.daily_target ? <><span className={toneClass(A.tone_achievement)}>{F.pct0(A.achievement)}</span> of {F.kesk(A.daily_target)} · {(A.pace_gap ?? 0) >= 0 ? "ahead" : "behind"} {F.kesk(Math.abs(A.pace_gap ?? 0))}<div className="mt-2"><Progress value={A.achievement} pace={d.elapsed} height={8} /></div>{vsArea && <div className="mt-2 flex flex-wrap items-center gap-1.5">vs {vsLabel}: <Delta now={A.sales} then={vsArea.sales} small /></div>}</> : "No targets loaded"}
            foot={<Split d={d} render={(a) => <span className={toneClass(a.tone_achievement)}>{F.kesk(a.sales)} · {F.pct0(a.achievement)}</span>} />} />
        </div>
        <Kpi label="Projected close" icon={<Activity className="size-4" />} value={F.kesk(A.projected_sales)} tone={A.tone_projection} sub={`${F.pct0(A.projected_achievement)} of target at today's selling rate`}
          foot={<Split d={d} render={(a) => <span className={toneClass(a.tone_projection)}>{F.pct0(a.projected_achievement)}</span>} />} />
        <Kpi label="Active reps" icon={<Users className="size-4" />} value={`${A.reps_active}/${A.reps_total}`} tone={A.reps_active < A.reps_total ? "watch" : "good"} sub={`${A.actual_visits} of ${A.planned_visits} visits (${F.pct0(A.checkin_rate)})`}
          foot={<Split d={d} render={(a) => `${a.reps_active}/${a.reps_total}`} />} />
        <Kpi label="Productivity" icon={<Gauge className="size-4" />} value={F.pct(A.productivity)} tone={A.tone_productivity} sub={<>LPPC <b className={toneClass(A.tone_lppc)}>{F.dec1(A.lppc)}</b> · {A.orders} orders</>}
          foot={<Split d={d} render={(a) => <span className={toneClass(a.tone_productivity)}>{F.pct0(a.productivity)} · {F.dec1(a.lppc)}</span>} />} />
        {fl && <Kpi label={fl} icon={<Layers className="size-4" />} value={`${F.cases(A.focus[fl].cases)} cs`} tone={A.focus[fl].tone} sub={A.focus[fl].target ? `${F.pct0(A.focus[fl].achievement)} of ${F.cases(A.focus[fl].target)} cases` : "No case target"}
          foot={<Split d={d} render={(a) => `${F.cases(a.focus[fl].cases)} cs`} />} />}
      </div>

      <div className="grid gap-5 xl:grid-cols-[1.5fr_1fr]">
        <Card title="Sales pace through the day" note="Share of daily target at each upload. Above the dashed line means ahead of pace."
          right={<div className="flex flex-wrap gap-3 text-[12px] text-muted">{subAreas(d).map((a) => <span key={a.area} className="flex items-center gap-1.5"><span className="size-2.5 rounded-sm" style={{ background: subColor(d, a.area) }} />{a.area}</span>)}{!d.subregion && <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-sm bg-ink" />{d.region}</span>}</div>}>
          <PaceChart d={d} />
        </Card>
        <Card title="Sales by hour" note="When orders are coming in, by subregion" right={<span className="flex items-center gap-1.5 text-[12px] text-muted"><ShoppingCart className="size-3.5" />{A.orders} orders</span>}>
          <HourlyBars d={d} />
        </Card>
      </div>

      <div className="grid gap-5 xl:grid-cols-2">
        <Card title="Subregion comparison">
          <div className="overflow-x-auto">
            <table className={T.table}>
              <thead><tr><th className={T.th}>Indicator</th>{[...subAreas(d), ...(d.subregion && subAreas(d).length ? [] : [A])].map((c) => <th key={`${c.level}:${c.area}`} className={`${T.th} ${T.n}`}>{c.level === "region" ? `${c.area} total` : c.area}</th>)}</tr></thead>
              <tbody>
                {([
                  ["Reps active", (a) => `${a.reps_active} / ${a.reps_total}`],
                  ["Visits done / planned", (a) => `${a.actual_visits} / ${a.planned_visits}`],
                  ["Productivity", (a) => F.pct(a.productivity), "tone_productivity"],
                  ["LPPC", (a) => F.dec1(a.lppc), "tone_lppc"],
                  ["Daily target", (a) => F.kes(a.daily_target)],
                  ["Sales", (a) => F.kes(a.sales)],
                  ["Achieved", (a) => F.pct0(a.achievement), "tone_achievement"],
                  ["Vs pace", (a) => (a.pace_gap == null ? "—" : `${a.pace_gap >= 0 ? "+" : ""}${F.kesk(a.pace_gap)}`), "tone_achievement"],
                  ["Projected close", (a) => `${F.kesk(a.projected_sales)} · ${F.pct0(a.projected_achievement)}`, "tone_projection"],
                  ...d.focus_lines.map((n) => [`${n} cases`, (a: Dashboard["areas"][number]) => `${F.cases(a.focus[n].cases)}${a.focus[n].target ? ` / ${F.cases(a.focus[n].target)}` : ""}`]),
                  ["Issues open / overdue", (a) => `${a.issues_open} / ${a.issues_overdue}`],
                ] as [string, (a: Dashboard["areas"][number]) => string, string?][]).map(([label, f, t]) => (
                  <tr key={label}><td className={`${T.td} text-muted`}>{label}</td>{[...subAreas(d), ...(d.subregion && subAreas(d).length ? [] : [A])].map((c) => <td key={`${c.level}:${c.area}`} className={`${T.td} ${T.n} font-medium ${t ? toneClass(c[t as keyof typeof c] as never) : ""}`}>{f(c)}</td>)}</tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
        <Card title={d.all_regions.length > 1 ? "All regions" : "Your region"} note={d.all_regions.length > 1 ? "Every region you can see in today's sales report. Click one to switch." : "Your access covers this region only."}>
          <div className="overflow-x-auto">
            <table className={T.table}>
              <thead><tr><th className={T.th}>Region</th><th className={`${T.th} ${T.n}`}>Reps</th><th className={`${T.th} ${T.n}`}>Productivity</th><th className={`${T.th} ${T.n}`}>Sales</th><th className={`${T.th} ${T.n}`}>Achieved</th></tr></thead>
              <tbody>
                {d.all_regions.map((r) => (
                  <tr key={r.area} onMouseEnter={() => prefetch(r.area)} onClick={() => setFilters({ region: r.area, subregion: null })} className={`cursor-pointer hover:bg-panel-2 ${r.area === d.region ? "bg-accent-soft/50" : ""}`}>
                    <td className={`${T.td} font-medium`}>{r.area}{r.area === d.region && <span className="ml-2"><Chip>viewing</Chip></span>}</td>
                    <td className={`${T.td} ${T.n}`}>{r.reps_active}/{r.reps_total}</td>
                    <td className={`${T.td} ${T.n} ${toneClass(r.tone_productivity)}`}>{F.pct0(r.productivity)}</td>
                    <td className={`${T.td} ${T.n}`}>{F.kesk(r.sales)}</td>
                    <td className={`${T.td} ${T.n} font-semibold ${toneClass(r.tone_achievement)}`}>{F.pct0(r.achievement)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      </div>
    </>
  );
}
