"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { X } from "lucide-react";
import { useApp, useDashboard, subColor } from "@/lib/state";
import { clock, F, toneClass } from "@/lib/format";
import { Avatar, Chip, Progress, T, btn } from "./ui";
import { RepHourly, SalesCurve } from "./charts";

function Stat({ label, value, tone, sub }: { label: string; value: string; tone?: string | null; sub?: string }) {
  return (
    <div className="rounded-xl bg-panel-2 p-3">
      <div className="text-[11px] font-medium uppercase tracking-wide text-muted">{label}</div>
      <div className={`num mt-1 text-xl font-semibold ${tone ? `t-${tone}` : ""}`}>{value}</div>
      {sub && <div className="mt-0.5 text-[11.5px] text-muted">{sub}</div>}
    </div>
  );
}

export function RepSheet() {
  const { repKey, openRep } = useApp();
  const { data: d } = useDashboard();
  const router = useRouter();
  const r = d?.reps.find((x) => x.key === repKey);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") openRep(null); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [openRep]);
  if (!d || !r) return null;
  const pb = d.settings.playbook;
  const color = subColor(d, r.subregion);
  const issues = d.issues.filter((i) => i.rep === r.rep);
  return (
    <div className="fixed inset-0 z-50" role="dialog" aria-modal="true" aria-label={`${r.rep} detail`}>
      <button type="button" aria-label="Close" className="absolute inset-0 bg-[rgba(8,14,24,.45)] backdrop-blur-[2px]" onClick={() => openRep(null)} />
      <div className="rise absolute inset-y-0 right-0 flex w-[min(640px,100vw)] flex-col overflow-y-auto bg-panel shadow-2xl">
        <div className="sticky top-0 z-10 flex items-start gap-4 border-b border-line bg-panel/95 px-6 py-5 backdrop-blur">
          <Avatar name={r.rep} color={color} />
          <div className="min-w-0 flex-1">
            <h2 className="num text-2xl font-semibold leading-tight">{r.rep}</h2>
            <p className="text-sm text-muted">{r.subregion} · {r.route || "route not known"}</p>
            <div className="mt-2 flex flex-wrap gap-1.5"><Chip tone={r.tone_state}>{r.state}</Chip>{r.flags.map((f) => <Chip key={f} tone={f === "Not active" ? "act" : "watch"}>{f}</Chip>)}</div>
          </div>
          <button type="button" onClick={() => openRep(null)} className="rounded-lg p-2 text-muted hover:bg-panel-2" aria-label="Close"><X className="size-5" /></button>
        </div>

        <div className="flex flex-col gap-6 px-6 py-6">
          {(r.quiet || r.late_sync) && (
            <div className="rounded-xl border border-watch bg-watch-bg px-4 py-3 text-[13.5px]">
              {r.quiet && <p><b>Nothing in the SFA since {clock(r.last_activity)}.</b> {r.late_sync ? "A sync delay is likely: " : "The rep may be idle, or their app hasn't synced. "}{r.late_sync ? "" : "Call to check which."}</p>}
              {r.late_sync && <p className={r.quiet ? "mt-1" : ""}><b>{r.late_sync.orders} {r.late_sync.orders === 1 ? "order" : "orders"} reached the SFA late today</b>, up to {r.late_sync.max_minutes >= 60 ? `${Math.floor(r.late_sync.max_minutes / 60)}h ${r.late_sync.max_minutes % 60}m` : `${r.late_sync.max_minutes}m`} after the visit. Ask the rep to sync after every visit; the figures here may be behind until they do.</p>}
            </div>
          )}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Stat label="Sales" value={F.kesk(r.sales)} sub={r.daily_target ? `of ${F.kesk(r.daily_target)}` : "no target"} />
            <Stat label="Vs pace" value={F.pct0(r.achievement_vs_pace)} tone={r.tone_achievement} sub={r.pace_gap != null ? `${r.pace_gap >= 0 ? "ahead" : "behind"} ${F.kesk(Math.abs(r.pace_gap))}` : undefined} />
            <Stat label="Projected" value={F.kesk(r.projected_sales)} tone={r.tone_projection} sub={r.projected_achievement != null ? `${F.pct0(r.projected_achievement)} of target` : "at current rate"} />
            <Stat label="Per hour" value={F.kesk(r.sales_per_hour)} sub={r.first_checkin ? `since ${clock(r.first_checkin)}` : "not started"} />
          </div>

          <div>
            <div className="mb-1 flex items-baseline justify-between text-[13px]"><span className="font-medium">Progress to daily target</span><span className="text-muted">tick = where pace says it should be</span></div>
            <Progress value={r.achievement} pace={d.elapsed} color={color} height={10} />
          </div>

          <div className="text-[14.5px] leading-relaxed">
            {r.actual_visits === 0 ? (
              <p>{r.rep} has not checked in today{r.status_note ? ` (${r.status_note.category}${r.status_note.notes ? `: ${r.status_note.notes}` : ""})` : ""}. The route has {r.planned_visits} planned outlets{r.daily_target ? ` and a ${F.kes(r.daily_target)} target` : ""}.</p>
            ) : (
              <>
                <p>First check-in {clock(r.first_checkin)}, last activity {clock(r.last_activity)}. Visited <b>{r.actual_visits} of {r.planned_visits}</b> planned outlets and <b>{r.productive_calls}</b> bought: Productivity <b className={toneClass(r.tone_productivity)}>{F.pct(r.productivity)}</b>. {r.orders} orders with {r.order_lines} lines: LPPC <b className={toneClass(r.tone_lppc)}>{F.dec1(r.lppc)}</b>{r.lppc_target ? ` against a monthly target of ${F.dec1(r.lppc_target)}` : ""}.</p>
                <p className="mt-2">Sales <b>{F.kes(r.sales)}</b>{r.daily_target ? <> (<b className={toneClass(r.tone_achievement)}>{F.pct0(r.achievement)}</b> of target). By {d.as_of_label} pace calls for {F.kes(r.expected_by_now)}.</> : "."} At {F.kesk(r.sales_per_hour)} an hour, the day ends near <b className={toneClass(r.tone_projection)}>{F.kes(r.projected_sales)}</b>. {r.sales_rank ? `Ranks ${r.sales_rank} of ${r.active_in_region} in ${d.region} on sales.` : ""}</p>
              </>
            )}
          </div>

          <section>
            <h3 className="mb-1 font-semibold">Sales through the day</h3>
            <p className="mb-2 text-[12.5px] text-muted">Running total of orders, the pace line to target, and the projection at the current rate</p>
            <SalesCurve d={d} r={r} />
          </section>

          <section>
            <h3 className="mb-2 font-semibold">Sales by hour</h3>
            <RepHourly d={d} r={r} />
          </section>

          <section className="grid gap-3 sm:grid-cols-2">
            {Object.entries(r.focus).map(([n, f]) => (
              <div key={n} className="rounded-xl border border-line p-3">
                <div className="text-[13px] font-medium">{n}</div>
                <div className={`num mt-1 text-xl font-semibold ${f.cases ? "" : "t-act"}`}>{F.cases(f.cases)} cases</div>
                <div className="text-[12px] text-muted">{F.kesk(f.value)} · {f.outlets} outlets{f.target ? ` · target ${F.cases(f.target)}` : ""}</div>
              </div>
            ))}
          </section>

          <section>
            <h3 className="mb-2 font-semibold">Next steps</h3>
            {r.flags.length ? (
              <ol className="flex list-decimal flex-col gap-2 pl-5 text-[14px]">
                {r.flags.map((f) => { const [what, who] = pb[f] ?? ["Follow up", "Supervisor"]; return <li key={f}><b className={f === "Not active" ? "t-act" : "t-watch"}>{f}</b> · {what}. <span className="text-[12px] text-muted">{who}</span></li>; })}
              </ol>
            ) : <p className="text-sm text-muted">On track. Keep to the route plan.</p>}
            <button type="button" className={`${btn.ghost} mt-3`} onClick={() => { openRep(null); router.push(`/issues?rep=${encodeURIComponent(r.rep)}&type=${encodeURIComponent(r.flags[0] ?? "Low productivity")}`); }}>Log an issue for {r.rep.split(" ")[0]}</button>
          </section>

          <section>
            <h3 className="mb-2 font-semibold">Orders today ({r.orders_list.length})</h3>
            {r.orders_list.length ? (
              <div className="overflow-x-auto rounded-xl border border-line">
                <table className={T.table}>
                  <thead><tr><th className={T.th}>Time</th><th className={T.th}>Outlet</th><th className={`${T.th} ${T.n}`}>Lines</th><th className={`${T.th} ${T.n}`}>Cases</th><th className={`${T.th} ${T.n}`}>Value</th></tr></thead>
                  <tbody>{r.orders_list.map((o) => (
                    <tr key={o.id}><td className={`${T.td} font-mono text-[12px]`}>{clock(o.time)}</td><td className={T.td}>{o.customer}</td><td className={`${T.td} ${T.n}`}>{o.lines}</td><td className={`${T.td} ${T.n}`}>{F.cases(o.cases)}</td><td className={`${T.td} ${T.n} font-medium`}>{F.kes(o.value)}</td></tr>
                  ))}</tbody>
                </table>
              </div>
            ) : <p className="text-sm text-muted">No orders yet.</p>}
          </section>

          <section>
            <h3 className="mb-2 font-semibold">Cases</h3>
            {issues.length ? issues.map((i) => <p key={i.id} className="text-sm"><Chip tone={i.state === "Resolved" ? "good" : i.state === "Overdue" ? "act" : "watch"}>{i.state}</Chip> {i.issue_type}: {i.detail} · <span className="text-muted">{i.owner}</span></p>)
              : <p className="text-sm text-muted">No cases logged today.</p>}
          </section>
        </div>
      </div>
    </div>
  );
}
