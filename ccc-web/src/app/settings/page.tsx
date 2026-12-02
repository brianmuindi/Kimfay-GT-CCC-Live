"use client";

import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { api, type LeaderboardScoring, type ScoreKpi, type Settings } from "@/lib/api";
import { useApp, useDashboard } from "@/lib/state";
import { todayISO } from "@/lib/format";
import { useAuth } from "@/lib/auth";
import { NoAccess, Card, LoadingPage, PageHead, T, btn, input } from "@/components/ui";
import { notify, setReminders } from "@/components/reminders";
import { MYGT_DEFAULT, MyGtSettingsCard } from "@/components/mygt-settings";

const SCORE_DEFAULT: LeaderboardScoring = {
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
const SCORE_KPIS: ScoreKpi[] = ["achievement", "productivity", "lppc", "coverage", "contribution"];
// targets are stored as ratios (0.9 = 90%) except LPPC (lines per order) and contribution (× the average rep)
const asPct = (k: ScoreKpi) => k === "achievement" || k === "productivity" || k === "coverage";

function SettingsPageInner() {
  const { data: d, isLoading } = useDashboard();
  const { toast } = useApp();
  const qc = useQueryClient();
  const [s, setS] = useState<Settings | null>(null);
  const [regions, setRegions] = useState("");
  const [cover, setCover] = useState("");
  const [sd, setSd] = useState("");
  useEffect(() => {
    if (!d) return;
    setS({ ...structuredClone(d.settings), leaderboard: structuredClone(d.settings.leaderboard ?? SCORE_DEFAULT), mygt: structuredClone(d.settings.mygt ?? MYGT_DEFAULT) });
    setRegions(JSON.stringify(d.settings.regions, null, 2));
    setCover(JSON.stringify(d.settings.target_cover, null, 2));
    setSd(String(d.settings.selling_days[d.month ?? todayISO().slice(0, 7)] ?? ""));
  }, [d]);
  if (isLoading || !d || !s) return <LoadingPage />;
  const month = d.month ?? todayISO().slice(0, 7);

  const lb = s.leaderboard ?? SCORE_DEFAULT;
  const weightSum = SCORE_KPIS.reduce((n, k) => n + (Number(lb.kpis[k]?.weight) || 0), 0);
  const setKpi = (k: ScoreKpi, f: "weight" | "target", v: number) => setS({ ...s, leaderboard: { ...lb, kpis: { ...lb.kpis, [k]: { ...lb.kpis[k], [f]: v } } } });

  const save = async () => {
    if (weightSum !== 100) { toast(`Leaderboard weights add up to ${weightSum}%: make them 100%`); return; }
    let reg, cov;
    try { reg = JSON.parse(regions); cov = JSON.parse(cover); } catch { toast("Regions or target cover is not valid JSON"); return; }
    const selling = { ...s.selling_days };
    if (sd) selling[month] = Number(sd); else delete selling[month];
    try {
      await api.saveSettings({ checkpoints: [...s.checkpoints].filter((c) => c.time).sort((a, b) => a.time.localeCompare(b.time)), notify_lead_minutes: Number(s.notify_lead_minutes),
        active_window_minutes: Number(s.active_window_minutes), day_start: s.day_start, first_checkin_by: s.first_checkin_by, day_end: s.day_end, thresholds: s.thresholds, selling_days: selling, regions: reg, target_cover: cov, leaderboard: lb, mygt: s.mygt ?? MYGT_DEFAULT });
      toast("Settings saved");
      qc.invalidateQueries({ queryKey: ["dashboard"] });
      qc.invalidateQueries({ queryKey: ["my-road"] });
      qc.invalidateQueries({ queryKey: ["my"] });
    } catch (e) { toast(`Could not save: ${(e as Error).message}`); }
  };

  return (
    <>
      <PageHead title="Settings" sub="These apply to everyone using the control room." right={<button type="button" onClick={save} className={btn.primary}>Save settings</button>} />
      <div className="grid gap-5 xl:grid-cols-2">
        <Card title="Reporting checkpoints" note="When reports are due and what each covers">
          <div className="flex flex-col gap-2">
            {s.checkpoints.map((c, i) => (
              <div key={i} className="grid grid-cols-[120px_1fr_auto] gap-2">
                <input type="time" aria-label="Checkpoint time" className={input} value={c.time} onChange={(e) => { const cp = [...s.checkpoints]; cp[i] = { ...c, time: e.target.value }; setS({ ...s, checkpoints: cp }); }} />
                <input aria-label="What this checkpoint covers" className={input} value={c.focus} onChange={(e) => { const cp = [...s.checkpoints]; cp[i] = { ...c, focus: e.target.value }; setS({ ...s, checkpoints: cp }); }} />
                <button type="button" className={btn.ghost} onClick={() => setS({ ...s, checkpoints: s.checkpoints.filter((_, j) => j !== i) })}>Remove</button>
              </div>
            ))}
            <button type="button" className={`${btn.ghost} self-start`} onClick={() => setS({ ...s, checkpoints: [...s.checkpoints, { time: "12:00", focus: "" }] })}>Add checkpoint</button>
          </div>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <label className="flex flex-col gap-1 text-[12px] text-muted">Remind this many minutes before
              <input type="number" min={1} className={input} value={s.notify_lead_minutes} onChange={(e) => setS({ ...s, notify_lead_minutes: Number(e.target.value) })} /></label>
            <label className="flex flex-col gap-1 text-[12px] text-muted">Count a rep as active if seen within (minutes)
              <input type="number" min={5} className={input} value={s.active_window_minutes} onChange={(e) => setS({ ...s, active_window_minutes: Number(e.target.value) })} /></label>
          </div>
        </Card>
        <Card title="Selling day and targets">
          <div className="grid gap-3 sm:grid-cols-4">
            <label className="flex flex-col gap-1 text-[12px] text-muted">Selling day starts<input type="time" className={input} value={s.day_start} onChange={(e) => setS({ ...s, day_start: e.target.value })} /></label>
            <label className="flex flex-col gap-1 text-[12px] text-muted">First check-in by<input type="time" className={input} value={s.first_checkin_by ?? "09:00"} onChange={(e) => setS({ ...s, first_checkin_by: e.target.value })} /></label>
            <label className="flex flex-col gap-1 text-[12px] text-muted">Selling day ends<input type="time" className={input} value={s.day_end} onChange={(e) => setS({ ...s, day_end: e.target.value })} /></label>
            <label className="flex flex-col gap-1 text-[12px] text-muted">Selling days in {month}<input type="number" className={input} placeholder={`Auto: ${d.selling_days ?? ""}`} value={sd} onChange={(e) => setSd(e.target.value)} /></label>
          </div>
          <p className="mt-3 text-[13px] text-muted">Pace spreads the daily target evenly over the selling day. Leave selling days blank to count Monday to Saturday.</p>
          <label className="mt-4 flex flex-col gap-1 text-[12px] text-muted">Target cover: rep in the sales report → rep whose target they carry
            <textarea className={`${input} min-h-24 font-mono text-[12px]`} value={cover} onChange={(e) => setCover(e.target.value)} /></label>
        </Card>
        <Card title="Alert thresholds" note="On track at or above the first number, watch at or above the second, act below. Check-ins, achievement and focus lines are a share of pace." className="p-0 [&>div:first-child]:px-5 [&>div:first-child]:pt-5">
          <div className="overflow-x-auto"><table className={T.table}><thead><tr><th className={`${T.th} pl-5`}>Measure</th><th className={T.th}>On track from</th><th className={`${T.th} pr-5`}>Watch from</th></tr></thead>
            <tbody>{Object.entries(s.thresholds).map(([k, v]) => (
              <tr key={k}><td className={`${T.td} pl-5`}>{v.label}</td>
                {(["good", "watch"] as const).map((f) => <td key={f} className={T.td}><input type="number" step="any" aria-label={`${v.label} ${f}`} className={`${input} w-24`} value={v[f]} onChange={(e) => setS({ ...s, thresholds: { ...s.thresholds, [k]: { ...v, [f]: Number(e.target.value) } } })} /></td>)}</tr>
            ))}</tbody></table></div>
        </Card>
        <Card title="Leaderboard scoring" note="How the overall score is built. Each KPI is judged against its own target, so a rep's score doesn't depend on who else is listed. Weights must add up to 100%; a KPI at 0% is shown but not scored."
          className="p-0 [&>div:first-child]:px-5 [&>div:first-child]:pt-5"
          right={
            <label className="flex items-center gap-2 text-[12px] text-muted">Scoring
              <select aria-label="Scoring" className={input} value={lb.mode ?? "hit"} onChange={(e) => setS({ ...s, leaderboard: { ...lb, mode: e.target.value as "hit" | "ratio" } })}>
                <option value="hit">Hit or miss: full weight on target, 0 below</option>
                <option value="ratio">Proportional: value ÷ target, capped</option>
              </select>
            </label>
          }>
          <div className="overflow-x-auto"><table className={T.table}>
            <thead><tr><th className={`${T.th} pl-5`}>KPI</th><th className={T.th}>Weight (%)</th><th className={`${T.th} pr-5`}>Target</th></tr></thead>
            <tbody>
              {SCORE_KPIS.map((k) => {
                const v = lb.kpis[k] ?? SCORE_DEFAULT.kpis[k];
                return (
                  <tr key={k}><td className={`${T.td} pl-5`}>{v.label}</td>
                    <td className={T.td}><input type="number" min={0} max={100} step={5} aria-label={`${v.label} weight`} className={`${input} w-24`} value={v.weight} onChange={(e) => setKpi(k, "weight", Number(e.target.value))} /></td>
                    <td className={`${T.td} pr-5`}>
                      <span className="inline-flex items-center gap-1.5">
                        <input type="number" min={0} step={asPct(k) ? 5 : 0.1} aria-label={`${v.label} target`} className={`${input} w-24`}
                          value={asPct(k) ? Math.round(v.target * 100) : v.target} onChange={(e) => setKpi(k, "target", asPct(k) ? Number(e.target.value) / 100 : Number(e.target.value))} />
                        <span className="text-[12px] text-muted">{asPct(k) ? "%" : k === "lppc" ? "lines per order" : "× the average rep"}</span>
                      </span>
                    </td>
                  </tr>
                );
              })}
              <tr className="bg-panel-2"><td className={`${T.td} pl-5 font-semibold`}>Total</td><td className={`${T.td} font-semibold ${weightSum === 100 ? "t-good" : "t-act"}`}>{weightSum}%{weightSum !== 100 && " (must be 100%)"}</td>
                <td className={`${T.td} pr-5`}>{(lb.mode ?? "hit") === "hit" ? <span className="text-[12px] text-muted">Score = sum of the weights of the KPIs on target</span> : <label className="inline-flex items-center gap-1.5 text-[12px] text-muted">Cap each KPI at
                  <input type="number" min={100} max={200} step={10} aria-label="Score cap" className={`${input} w-20`} value={Math.round(lb.cap * 100)} onChange={(e) => setS({ ...s, leaderboard: { ...lb, cap: Number(e.target.value) / 100 } })} />% of target</label>}</td></tr>
            </tbody>
          </table></div>
        </Card>
        <MyGtSettingsCard value={s.mygt ?? MYGT_DEFAULT} onChange={(mygt) => setS({ ...s, mygt })} thresholds={{ productivity: s.thresholds.productivity?.good, lppc: s.thresholds.lppc?.good }} />
        <Card title="Regions" note="Which SFA regions make up each CCC region. SFA regions not listed show as regions of their own. Add a region here when the CCC expands.">
          <textarea aria-label="Region mapping" className={`${input} min-h-44 w-full font-mono text-[12px]`} value={regions} onChange={(e) => setRegions(e.target.value)} />
        </Card>
      </div>
      <Card title="Reminders on this device" note="Reminders appear in the app and as a system notification when you allow it. They fire while the control room is open in a browser tab.">
        <div className="flex flex-wrap gap-2">
          <button type="button" className={btn.ghost} onClick={async () => { await setReminders(true); toast("Reminders on"); }}>Turn on and allow notifications</button>
          <button type="button" className={btn.ghost} onClick={() => notify("KIMFAY GT CCC test reminder", "This is how a checkpoint reminder looks.", "ccc-test")}>Send a test reminder</button>
        </div>
      </Card>
    </>
  );
}

export default function Guarded() {
  const { user } = useAuth();
  return user.role === "admin" ? <SettingsPageInner /> : <NoAccess />;
}
