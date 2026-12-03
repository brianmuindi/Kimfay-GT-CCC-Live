"use client";

import { useQuery } from "@tanstack/react-query";
import { api, type MyGtSettings } from "@/lib/api";
import { Card, T, btn, input } from "./ui";

export const MYGT_DEFAULT: MyGtSettings = {
  adherence_target: 0.9, active_target: null, active_per_day: 25, dormant_days: 30,
  road: { title: "Road to 30K", goal: 30000, goal_month: "2027-12", regions: {}, mapped_outlets: null, new_routes_outlets: null },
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
  const regionNames = [...new Set([...(road.data?.regions.map((r) => r.region) ?? []), ...Object.keys(v.road.regions ?? {})])];
  const goalSum = Object.values(v.road.regions ?? {}).reduce((n, g) => n + (Number(g) || 0), 0);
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
        <label className={lab}>“Hasn&apos;t bought” after (days)
          <input type="number" min={1} step={1} className={input} value={v.dormant_days} onChange={(e) => onChange({ ...v, dormant_days: Number(e.target.value) || 30 })} />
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
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <button type="button" className={btn.ghost} disabled={!road.data?.last_full}
            onClick={() => {
              const d = road.data!;
              const total = d.regions.reduce((n, r) => n + r.last, 0) || 1;
              const regions: Record<string, number> = {};
              d.regions.forEach((r) => { if (r.last) regions[r.region] = Math.round((v.road.goal * r.last) / total / 10) * 10; });
              // rounding to 10s can leave the total a few off: give the difference to the biggest region, so it adds up exactly
              const diff = v.road.goal - Object.values(regions).reduce((n, g) => n + g, 0);
              const top = Object.keys(regions).sort((a, b) => regions[b] - regions[a])[0];
              if (top && diff) regions[top] += diff;
              setRoad({ regions });
            }}>Fill from each region&apos;s share</button>
          <span className="text-[12px] text-muted">Starts every region at its share of last month&apos;s outlets × the national goal. Adjust, then Save settings. Each region&apos;s goal is shared out to its reps the same way.</span>
        </div>
        <div className="mt-3 overflow-x-auto">
          <table className={T.table}>
            <thead><tr><th className={T.th}>Region</th><th className={T.th}>Last full month</th><th className={T.th}>Goal by {v.road.goal_month || "—"}</th></tr></thead>
            <tbody>
              {regionNames.map((r) => {
                const row = road.data?.regions.find((x) => x.region === r);
                return (
                  <tr key={r}>
                    <td className={T.td}>{r}</td>
                    <td className={`${T.td} num`}>{row ? row.last.toLocaleString() : "—"}</td>
                    <td className={T.td}>
                      <input type="number" min={0} step={50} aria-label={`${r} goal`} className={`${input} w-28`} placeholder="—" value={v.road.regions?.[r] ?? ""}
                        onChange={(e) => { const regions = { ...(v.road.regions ?? {}) }; const n = num(e.target.value); if (n == null) delete regions[r]; else regions[r] = n; setRoad({ regions }); }} />
                    </td>
                  </tr>
                );
              })}
              {!regionNames.length && <tr><td className={T.td} colSpan={3}>{road.isLoading ? "Loading regions…" : "No regions in the order data yet."}</td></tr>}
            </tbody>
          </table>
        </div>
        <p className={`mt-2 text-[12px] ${goalSum && goalSum !== v.road.goal ? "text-watch" : "text-muted"}`}>
          Regional goals add up to {goalSum.toLocaleString()}{goalSum && goalSum !== v.road.goal ? ` — not the national ${v.road.goal.toLocaleString()}` : ""}. Leave a region blank to show it without a goal.
        </p>
      </div>
    </Card>
  );
}
