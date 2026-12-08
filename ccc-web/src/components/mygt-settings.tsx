"use client";

import { useQuery } from "@tanstack/react-query";
import { api, type MyGtSettings } from "@/lib/api";
import { Card, T, btn, input } from "./ui";

export const MYGT_DEFAULT: MyGtSettings = {
  adherence_target: 0.9, active_target: null, active_per_day: 25, coverage_per_day: 25, dormant_days: 30, order_grace: 3,
  road: { title: "Road to 30K", goal: 30000, goal_month: "2027-12", regions: {}, growth: {}, route_stretch: 0.2, rep_min: 250, rep_max: 400, baseline_from: "2026-10", baseline_to: "2026-11", mapped_outlets: null, new_routes_outlets: null },
};

const num = (v: string) => (v.trim() === "" ? null : Number(v));

/**
 * Settings: MyGTApp targets and the Road to 30K goals. Productivity and LPPC targets are the "on track" alert thresholds
 * above, so they are edited there. Saved with the rest of the settings.
 */
export function MyGtSettingsCard({ value, onChange, thresholds }: { value: MyGtSettings; onChange: (v: MyGtSettings) => void; thresholds: { productivity?: number; lppc?: number } }) {
  const road = useQuery({ queryKey: ["my-road"], queryFn: api.myRoad, staleTime: 5 * 60_000 });
  const v = { ...MYGT_DEFAULT, ...value, road: { ...MYGT_DEFAULT.road, ...(value.road ?? {}) } };
  const setRoad = (r: Partial<MyGtSettings["road"]>) => onChange({ ...v, road: { ...v.road, ...r } });
  // rep-first: the factor and each region's reps / outlets come from the Road data; goals preview with the factors typed here
  const growth = v.road.growth ?? {};
  const repsLast = (road.data?.regions ?? []).reduce((n, r) => n + (r.reps_last ?? 0), 0);
  const base = repsLast ? v.road.goal / repsLast : null;
  const stretch = v.road.route_stretch ?? 0.2;
  const floor = v.road.rep_min ?? 250;
  const ceiling = Math.max(floor, v.road.rep_max ?? 400);
  const rows = (road.data?.regions ?? []).filter((r) => (r.reps ?? []).length).map((r) => {
    const f = growth[r.region] ?? base;
    const goal = f ? (r.reps ?? []).reduce((n, x) => n + (x.last ? Math.round(x.last * f) : 0), 0) : 0;
    // what the region's reps can hold on their routes (a preview: Save settings for the exact, balanced figures)
    const reach = f ? (r.reps ?? []).reduce((n, x) => {
      if (!x.last) return n;
      const cap = x.route != null ? Math.max(x.last, Math.round(x.route * (1 + stretch))) : x.last;
      return n + Math.min(ceiling, Math.max(floor, Math.min(cap, Math.round(x.last * f))));
    }, 0) : 0;
    return { region: r.region, reps: (r.reps ?? []).length, last: r.reps_last ?? 0, route: r.route ?? 0, goal, reach, gap: Math.max(0, goal - reach) };
  }).sort((a, b) => b.last - a.last);
  const total = rows.reduce((n, r) => n + r.goal, 0);
  const reachAll = rows.reduce((n, r) => n + r.reach, 0);
  const lab = "flex flex-col gap-1 text-[12px] text-muted";

  return (
    <Card title="MyGTApp targets and Road to 30K" note="What reps and managers see in MyGTApp. Productivity and LPPC targets are the “on track” levels under Alert thresholds.">
      <div className="grid gap-3 sm:grid-cols-3">
        <label className={lab}>Route adherence target (%)
          <input type="number" min={0} max={100} step={1} className={input} value={Math.round(v.adherence_target * 100)} onChange={(e) => onChange({ ...v, adherence_target: Number(e.target.value) / 100 })} />
        </label>
        <label className={lab}>Active customers per route day
          <input type="number" min={1} step={1} className={input} value={v.active_per_day ?? 25} onChange={(e) => onChange({ ...v, active_per_day: Math.max(1, Number(e.target.value) || 25) })} />
          <span className="text-[11.5px]">Every rep, every day they work: at least this many outlets buying. Week and month use the average per day worked.</span>
        </label>
        <label className={lab}>Expected coverage (outlets visited a day)
          <input type="number" min={1} step={1} className={input} value={v.coverage_per_day ?? 25} onChange={(e) => onChange({ ...v, coverage_per_day: Math.max(1, Number(e.target.value) || 25) })} />
          <span className="text-[11.5px]">Every rep, every day they work: at least this many different outlets checked in at.</span>
        </label>
        <label className={`${lab} sm:col-span-3`}>Subregions on a route rotation (comma-separated)
          <input className={input} value={(v.rotation_subregions ?? ["Upper Mountain", "Lower Mountain", "Nairobi West"]).join(", ")}
            onChange={(e) => onChange({ ...v, rotation_subregions: e.target.value.split(",").map((x) => x.trim()).filter(Boolean) })} />
          <span className="text-[11.5px]">Reps here work their routes in turn (week 1, 2, 3, then week 1 again). Their route each day is taken from where they actually visit, not the SFA&apos;s week of the month.</span>
        </label>
        <label className={lab}>“Hasn&apos;t bought” after (days)
          <input type="number" min={1} step={1} className={input} value={v.dormant_days} onChange={(e) => onChange({ ...v, dormant_days: Number(e.target.value) || 30 })} />
        </label>
        <label className={lab}>80/20 overdue after (days past usual)
          <input type="number" min={0} max={10} step={1} className={input} value={v.order_grace ?? 3} onChange={(e) => onChange({ ...v, order_grace: Math.max(0, Math.min(10, Number(e.target.value) || 0)) })} />
          <span className="text-[11.5px]">A top outlet&apos;s order cycle is a window: it counts as overdue only this many days after the day it usually buys by.</span>
        </label>
      </div>
      <p className="mt-2 text-[12px] text-muted">Productivity target now: {thresholds.productivity != null ? `${Math.round(thresholds.productivity * 100)}%` : "—"} · LPPC target now: {thresholds.lppc ?? "—"}</p>

      <div className="mt-5 border-t border-line pt-4">
        <div className="mb-3 text-[13px] font-semibold">Road to 30K</div>
        <div className="grid gap-3 sm:grid-cols-3">
          <label className={lab}>Screen title<input className={input} value={v.road.title} onChange={(e) => setRoad({ title: e.target.value })} /></label>
          <label className={lab}>National goal (outlets a month)<input type="number" min={1} step={100} className={input} value={v.road.goal} onChange={(e) => setRoad({ goal: Number(e.target.value) || 0 })} /></label>
          <label className={lab}>Reach it by<input type="month" className={input} value={v.road.goal_month} onChange={(e) => setRoad({ goal_month: e.target.value })} /></label>
          <label className={lab}>Mapped outlets on no route (lever)
            <input type="number" min={0} step={1} className={input} placeholder="Not known yet" value={v.road.mapped_outlets ?? ""} onChange={(e) => setRoad({ mapped_outlets: num(e.target.value) })} />
          </label>
          <label className={lab}>Outlets from new routes &amp; DSRs (lever)
            <input type="number" min={0} step={1} className={input} placeholder="Not planned yet" value={v.road.new_routes_outlets ?? ""} onChange={(e) => setRoad({ new_routes_outlets: num(e.target.value) })} />
          </label>
        </div>
        <div className="mt-4 rounded-xl bg-panel-2 p-3 text-[12.5px] text-muted">
          Goals start from each rep: <b className="text-ink">unique outlets the rep served in the baseline months × the growth factor</b>.
          The national factor is the national goal ÷ all reps&apos; outlets served{base ? <> = {v.road.goal.toLocaleString()} ÷ {repsLast.toLocaleString()} = <b className="text-ink">×{base.toFixed(2)}</b></> : null}, so reps&apos; goals add up to the national goal.
          A rep&apos;s goal is never more than the outlets on their routes plus the room below; what reps can&apos;t hold goes to the region&apos;s reps with room, then to new routes &amp; DSRs.
          Give a region its own factor to push it harder or easier; leave it blank to use the national one.
        </div>
        <div className="mt-3 grid gap-3 sm:grid-cols-3">
          <label className={lab}>Baseline from<input type="month" className={input} value={v.road.baseline_from ?? "2026-10"} onChange={(e) => setRoad({ baseline_from: e.target.value })} /></label>
          <label className={lab}>Baseline to<input type="month" className={input} value={v.road.baseline_to ?? "2026-11"} onChange={(e) => setRoad({ baseline_to: e.target.value })} /></label>
          <span className="self-end text-[11.5px] text-muted">Each outlet counts once if it bought at least once in these months: the starting point for every rep and region.</span>
        </div>
        <label className={`${lab} mt-3 max-w-xs`}>Room to add outlets to existing routes (%)
          <input type="number" min={0} max={200} step={5} className={input} value={Math.round(stretch * 100)} onChange={(e) => setRoad({ route_stretch: Math.max(0, Number(e.target.value) || 0) / 100 })} />
          <span className="text-[11.5px]">A rep&apos;s most outlets a month = outlets on their routes × (1 + this). 20% means a route of 300 outlets tops out at 360.</span>
        </label>
        <label className={`${lab} mt-3 max-w-xs`}>Lowest goal for any rep (outlets a month)
          <input type="number" min={0} step={10} className={input} value={floor} onChange={(e) => setRoad({ rep_min: Math.max(0, Number(e.target.value) || 0) })} />
          <span className="text-[11.5px]">Whatever the region. A rep whose routes hold fewer is raised to this and needs outlets added to their routes.</span>
        </label>
        <label className={`${lab} mt-3 max-w-xs`}>Highest goal for any rep (outlets a month)
          <input type="number" min={0} step={10} className={input} value={ceiling} onChange={(e) => setRoad({ rep_max: Math.max(0, Number(e.target.value) || 0) })} />
          <span className="text-[11.5px]">Whatever the region. What a rep can&apos;t take goes to others in the region with room, then to new routes &amp; DSRs.</span>
        </label>
        <div className="mt-3 overflow-x-auto">
          <table className={T.table}>
            <thead><tr><th className={T.th}>Region</th><th className={T.th}>Reps</th><th className={T.th}>Unique outlets ({road.data?.baseline_label ?? "baseline"})</th><th className={T.th}>On their routes</th><th className={T.th}>Growth factor</th><th className={T.th}>Goal by {v.road.goal_month || "—"}</th><th className={T.th}>Reps can reach</th><th className={T.th}>New routes &amp; DSRs</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.region}>
                  <td className={T.td}>{r.region}</td>
                  <td className={`${T.td} num`}>{r.reps}</td>
                  <td className={`${T.td} num`}>{r.last.toLocaleString()}</td>
                  <td className={`${T.td} num`}>{r.route.toLocaleString()}</td>
                  <td className={T.td}>
                    <input type="number" min={0} step={0.05} aria-label={`${r.region} growth factor`} className={`${input} w-24`} placeholder={base ? base.toFixed(2) : "—"} value={growth[r.region] ?? ""}
                      onChange={(e) => { const g = { ...growth }; const n = num(e.target.value); if (n == null || n <= 0) delete g[r.region]; else g[r.region] = n; setRoad({ growth: g }); }} />
                  </td>
                  <td className={`${T.td} num font-semibold`}>{r.goal ? r.goal.toLocaleString() : "—"}</td>
                  <td className={`${T.td} num`}>{r.reach.toLocaleString()}</td>
                  <td className={`${T.td} num ${r.gap ? "t-watch" : ""}`}>{r.gap.toLocaleString()}</td>
                </tr>
              ))}
              {!rows.length && <tr><td className={T.td} colSpan={8}>{road.isLoading ? "Loading regions…" : "No reps with orders yet."}</td></tr>}
            </tbody>
          </table>
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <p className={`text-[12px] ${Math.abs(total - v.road.goal) > rows.length ? "text-watch" : "text-muted"}`}>
            Reps&apos; goals add up to {total.toLocaleString()}{Math.abs(total - v.road.goal) > rows.length ? ` — not the national ${v.road.goal.toLocaleString()}, because some regions have their own factor` : ""}. Current reps can reach about {reachAll.toLocaleString()} on their routes; the other {Math.max(0, total - reachAll).toLocaleString()} needs new routes &amp; DSRs. New reps get a goal after their first full month.
          </p>
          {Object.keys(growth).length > 0 && <button type="button" className={btn.ghost} onClick={() => setRoad({ growth: {} })}>Use the national factor everywhere</button>}
        </div>
      </div>
    </Card>
  );
}
