"use client";

import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Check, ClipboardList, Copy, Gauge, Plus, Stethoscope, Target, Trash2, Wrench } from "lucide-react";
import clsx from "clsx";
import { api, type DayOutcome, type FixToday, type Objection, type RepairPlan } from "@/lib/api";
import { useApp } from "@/lib/state";
import { F } from "@/lib/format";
import { Chip, T, btn, input } from "./ui";

const REASONS: Objection["reason"][] = ["Price", "Stock", "Demand", "Competition", "Other"];

function Box({ icon, title, children }: { icon: React.ReactNode; title: string; children: React.ReactNode }) {
  return (
    <section className="min-w-0 rounded-xl border border-line bg-panel p-3.5">
      <h5 className="mb-2 flex items-center gap-1.5 text-[12px] font-semibold uppercase tracking-wide text-muted">{icon}{title}</h5>
      <div className="flex flex-col gap-1.5 text-[13px]">{children}</div>
    </section>
  );
}

/** The four-part repair plan for one rep: performance, diagnosis, repair action, accountability. */
export function RepairPanel({ plan, rep, repKey, day, dayLabel, prevLabel }: { plan: RepairPlan; rep: string; repKey: string; day: string; dayLabel: string; prevLabel: string | null }) {
  const { toast } = useApp();
  const qc = useQueryClient();
  const p = plan.performance, dg = plan.diagnosis;
  const saved = plan.plan;
  const [commitment, setCommitment] = useState(saved?.commitment ?? "");
  const [support, setSupport] = useState(saved?.support ?? "");
  const [objections, setObjections] = useState<Objection[]>(saved?.objections?.length ? saved.objections : []);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const first = rep.split(" ")[0];

  const save = async () => {
    setBusy(true);
    try {
      await api.saveLppcPlan({ day, rep_key: repKey, rep, commitment, support, objections });
      toast(`${first}'s LPPC plan saved for ${dayLabel}. Tomorrow's figures will show whether it worked.`);
      qc.invalidateQueries({ queryKey: ["lppc"] });
    } catch (e) { toast(`Could not save: ${(e as Error).message}`); } finally { setBusy(false); }
  };
  const copy = async () => {
    try { await navigator.clipboard.writeText(plan.script); setCopied(true); setTimeout(() => setCopied(false), 2000); }
    catch { toast("Copying is blocked in this browser. Select the text and copy it instead."); }
  };
  const setObj = (i: number, patch: Partial<Objection>) => setObjections((o) => o.map((x, j) => (j === i ? { ...x, ...patch } : x)));

  return (
    <div className="flex flex-col gap-3">
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
        <Box icon={<Gauge className="size-3.5" />} title="Performance · this week">
          <div className="num text-2xl font-semibold leading-none">{p.current.toFixed(1)} <span className="text-[13px] font-normal text-muted">of {p.step.toFixed(1)} step target</span></div>
          <div className="h-1.5 overflow-hidden rounded-full bg-grid"><div className={clsx("h-full rounded-full", (p.achieved ?? 0) >= 1 ? "bg-[var(--good)]" : (p.achieved ?? 0) >= 0.9 ? "bg-[var(--watch)]" : "bg-[var(--act)]")} style={{ width: `${Math.min(100, (p.achieved ?? 0) * 100)}%` }} /></div>
          <div className="text-muted">Usually {p.baseline.toFixed(1)}; step target = usual + 0.5{p.file_target ? <>, on the way to the full target of {p.file_target.toFixed(1)}</> : null}</div>
          <div className="text-muted">Gap: <b className="text-ink">{p.gap > 0 ? `${p.gap.toFixed(1)} lines per call` : "none, on track"}</b> · last {p.days} days: {p.orders} calls, {p.lines} lines</div>
        </Box>
        <Box icon={<Stethoscope className="size-3.5" />} title="Diagnosis">
          <div><span className="text-muted">Most-sold:</span> {dg.top_skus.map((s) => `${s.sku} (${F.pct0(s.share)})`).join(", ") || "—"}</div>
          {dg.concentration != null && <div className="text-muted">Top 2 SKUs are <b className="text-ink">{F.pct0(dg.concentration)}</b> of all lines</div>}
          <div><span className="text-muted">Never sold, though common elsewhere:</span> {dg.missing.length ? dg.missing.join(", ") : "none"}</div>
          <div><span className="text-muted">{dg.focus.name} in</span> <b>{F.pct0(dg.focus.rep)}</b> <span className="text-muted">of orders, against {F.pct0(dg.focus.area)} company-wide</span></div>
        </Box>
        <Box icon={<Wrench className="size-3.5" />} title="Repair action">
          {plan.priority_skus.length ? plan.priority_skus.map((s, i) => (
            <div key={i}><b className="font-medium">{i + 1}. {s.sku}</b><div className="text-[12px] text-muted">{s.category}: {s.why}</div></div>
          )) : <div className="text-muted">No category gap stands out. Push a second pack size of what each outlet already buys.</div>}
          {plan.outlets.length > 0 && <div className="mt-1 text-muted">Start at:</div>}
          <ul className="flex flex-col gap-0.5">
            {plan.outlets.map((o, i) => <li key={i}><b className="font-medium">{o.outlet}</b> <span className="text-muted">({o.day}, {o.lines} {o.lines === 1 ? "line" : "lines"}: {o.bought})</span> → <span className="text-accent">{o.offer}</span></li>)}
          </ul>
        </Box>
        <Box icon={<Target className="size-3.5" />} title="Accountability">
          <div><span className="text-muted">Support person:</span> {plan.support_person ?? "not on file"}</div>
          <OutcomeMini prev={plan.outcome.prev} day={plan.outcome.day} prevLabel={prevLabel} dayLabel={dayLabel} />
          {plan.plan_prev?.commitment && <div className="rounded-lg bg-panel-2 p-2 text-[12.5px]"><span className="text-muted">Committed {prevLabel}:</span> {plan.plan_prev.commitment}</div>}
        </Box>
      </div>

      <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
        <section className="rounded-xl border border-accent/30 bg-accent-soft/30 p-3.5">
          <div className="mb-2 flex items-center justify-between gap-2">
            <h5 className="text-[12px] font-semibold uppercase tracking-wide text-accent">What to say to {first}</h5>
            <button type="button" onClick={copy} className="inline-flex items-center gap-1.5 rounded-md border border-line bg-panel px-2.5 py-1 text-[12.5px] font-medium hover:bg-panel-2">
              {copied ? <Check className="size-3.5 text-good" /> : <Copy className="size-3.5" />}{copied ? "Copied" : "Copy"}
            </button>
          </div>
          <p className="whitespace-pre-wrap text-[13px] leading-relaxed">{plan.script}</p>
        </section>

        <section className="rounded-xl border border-line bg-panel p-3.5">
          <h5 className="mb-2 flex items-center gap-1.5 text-[12px] font-semibold uppercase tracking-wide text-muted"><ClipboardList className="size-3.5" />After the call, {dayLabel}</h5>
          <div className="flex flex-col gap-2.5">
            <label className="flex flex-col gap-1 text-[12px] text-muted">{first} commits to
              <textarea rows={2} className={`${input} w-full resize-y text-[13px]`} value={commitment} onChange={(e) => setCommitment(e.target.value)}
                placeholder={`e.g. add ${plan.priority_skus[0]?.sku ?? "a second line"} at every shop that buys one line; 4+ lines at ${plan.outlets[0]?.outlet ?? "the first three outlets"}`} />
            </label>
            <div className="flex flex-col gap-1.5">
              <span className="text-[12px] text-muted">Products shops refused, and why</span>
              {objections.map((o, i) => (
                <div key={i} className="grid grid-cols-[minmax(0,1.2fr)_minmax(0,0.8fr)_minmax(0,1fr)_auto] gap-1.5">
                  <input className={`${input} min-w-0 text-[13px]`} list={`skus-${repKey}`} placeholder="Product" value={o.product} onChange={(e) => setObj(i, { product: e.target.value })} />
                  <select className={`${input} min-w-0 text-[13px]`} value={o.reason} onChange={(e) => setObj(i, { reason: e.target.value as Objection["reason"] })}>
                    <option value="">Reason…</option>{REASONS.map((r) => <option key={r}>{r}</option>)}
                  </select>
                  <input className={`${input} min-w-0 text-[13px]`} placeholder="Note" value={o.note} onChange={(e) => setObj(i, { note: e.target.value })} />
                  <button type="button" aria-label="Remove" onClick={() => setObjections((x) => x.filter((_, j) => j !== i))} className="grid size-9 place-items-center rounded-lg text-muted hover:bg-panel-2 hover:text-act"><Trash2 className="size-4" /></button>
                </div>
              ))}
              <datalist id={`skus-${repKey}`}>{[...plan.priority_skus.map((s) => s.sku), ...plan.diagnosis.top_skus.map((s) => s.sku)].map((s) => <option key={s} value={s} />)}</datalist>
              <button type="button" onClick={() => setObjections((x) => [...x, { product: plan.priority_skus[0]?.sku ?? "", reason: "", note: "" }])}
                className="inline-flex w-fit items-center gap-1.5 text-[12.5px] font-medium text-accent hover:underline"><Plus className="size-3.5" />Add a refusal</button>
            </div>
            <label className="flex flex-col gap-1 text-[12px] text-muted">Support needed (and from whom)
              <input className={`${input} w-full text-[13px]`} value={support} onChange={(e) => setSupport(e.target.value)} placeholder={`e.g. ${plan.support_person ?? "supervisor"} to check cling film stock with the distributor`} />
            </label>
            <div className="flex items-center gap-3">
              <button type="button" className={btn.primary} disabled={busy} onClick={save}>{busy ? "Saving…" : saved ? "Update plan" : "Save plan"}</button>
              {saved && <span className="text-[12px] text-muted">Saved by {saved.by ?? "—"}, {saved.at?.slice(11, 16)}</span>}
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}

function OutcomeMini({ prev, day, prevLabel, dayLabel }: { prev: DayOutcome; day: DayOutcome; prevLabel: string | null; dayLabel: string }) {
  const rows: [string, keyof DayOutcome][] = [["LPPC", "lppc"], ["Productive calls", "orders"], ["Lines", "lines"], ["Focus lines", "focus_lines"]];
  return (
    <table className="w-full text-[12.5px]">
      <thead><tr className="text-muted"><th className="text-left font-normal" /><th className="text-right font-normal">{prevLabel?.split(" ")[0] ?? "Before"}</th><th className="text-right font-normal">{dayLabel.split(" ")[0]}</th></tr></thead>
      <tbody>
        {rows.map(([l, k]) => {
          const a = prev[k], b = day[k];
          const up = a != null && b != null && b > a;
          return <tr key={k}><td className="text-muted">{l}</td><td className="num text-right">{a ?? "—"}</td><td className={clsx("num text-right font-medium", up ? "t-good" : "")}>{b ?? "—"}</td></tr>;
        })}
      </tbody>
    </table>
  );
}

function CopySmall({ text, label = "Copy" }: { text: string; label?: string }) {
  const { toast } = useApp();
  const [done, setDone] = useState(false);
  return (
    <button type="button" onClick={async (e) => {
      e.stopPropagation();
      try { await navigator.clipboard.writeText(text); setDone(true); setTimeout(() => setDone(false), 2000); }
      catch { toast("Copying is blocked in this browser. Select the text and copy it instead."); }
    }} className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-line bg-panel px-2.5 py-1 text-[12.5px] font-medium hover:bg-panel-2">
      {done ? <Check className="size-3.5 text-good" /> : <Copy className="size-3.5" />}{done ? "Copied" : label}
    </button>
  );
}

/** The reps to call first: below their step target, with the most one-line orders today and yesterday, biggest gap first. */
export function CallFirst({ plans, reps, fix, onOpen }: {
  plans: Record<string, RepairPlan>; reps: { key: string; rep: string; today: { single: number }; prev: { single: number } }[]; fix: FixToday[]; onOpen: (key: string) => void;
}) {
  const todayCount = Object.fromEntries(fix.map((f) => [f.key, f.count]));
  const list = reps.filter((r) => plans[r.key]?.flagged)
    .map((r) => ({ r, p: plans[r.key], score: (todayCount[r.key] ?? 0) * 2 + r.prev.single + (plans[r.key].performance.gap / Math.max(plans[r.key].performance.step, 1)) * 10 }))
    .sort((a, b) => b.score - a.score).slice(0, 5);
  if (!list.length) return <p className="text-[13px] text-muted">Every rep is at or above their step target this week. 🎉</p>;
  return (
    <ol className="flex flex-col divide-y divide-line">
      {list.map(({ r, p }, i) => (
        <li key={r.key} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3">
          <span className="num grid size-7 shrink-0 place-items-center rounded-full bg-act-bg text-[13px] font-semibold text-act">{i + 1}</span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-baseline gap-x-2">
              <button type="button" onClick={() => onOpen(r.key)} className="text-[15px] font-semibold hover:underline">{r.rep}</button>
              <span className="text-[13px] text-muted">this week <b className="t-act">{p.performance.current.toFixed(1)}</b> → step target <b className="text-ink">{p.performance.step.toFixed(1)}</b>
                {todayCount[r.key] ? <> · <b className="t-watch">{todayCount[r.key]} one-line {todayCount[r.key] === 1 ? "order" : "orders"} today</b></> : null}</span>
            </div>
            <div className="mt-0.5 text-[13px]">
              Push {p.priority_skus.length ? p.priority_skus.map((s) => <b key={s.sku} className="font-medium">{s.category}</b>).reduce<React.ReactNode[]>((a, x, j) => (j ? [...a, " and ", x] : [x]), []) : "a second pack size"}
              {p.outlets[0] ? <span className="text-muted">, starting at {p.outlets[0].outlet}</span> : null}
            </div>
          </div>
          <div className="flex items-center gap-2">
            <CopySmall text={p.script} label="Copy call script" />
            <button type="button" onClick={() => onOpen(r.key)} className="inline-flex items-center gap-1.5 rounded-md border border-line bg-panel px-2.5 py-1 text-[12.5px] font-medium hover:bg-panel-2">Open plan</button>
          </div>
        </li>
      ))}
    </ol>
  );
}

/** Today's one-line orders, newest first: call while the rep is still on the route. */
export function FixTodayList({ fix, onOpen }: { fix: FixToday[]; onOpen: (key: string) => void }) {
  if (!fix.length) return <p className="text-[13px] text-muted">No one-line orders so far today.</p>;
  return (
    <ul className="grid gap-3 lg:grid-cols-2">
      {fix.map((f) => (
        <li key={f.key} className="flex flex-col gap-2 rounded-xl border border-line bg-panel-2 p-3">
          <div className="flex items-center justify-between gap-2">
            <button type="button" onClick={() => onOpen(f.key)} className="font-medium hover:underline">{f.rep}</button>
            <span className="flex items-center gap-2"><span className="text-[12px] t-watch">{f.count} one-line {f.count === 1 ? "order" : "orders"}</span><CopySmall text={f.text} label="Copy nudge" /></span>
          </div>
          <ul className="flex flex-col gap-0.5 text-[13px]">
            {f.items.map((o, i) => (
              <li key={i} className="flex flex-wrap gap-x-1.5"><span className="num w-16 shrink-0 text-muted">{clockOf(o.time)}</span><b className="font-medium">{o.outlet}</b><span className="text-muted">{o.bought} only</span><span className="text-accent">→ {o.offer}</span></li>
            ))}
            {f.count > f.items.length && <li className="text-[12px] text-muted">…and {f.count - f.items.length} more</li>}
          </ul>
        </li>
      ))}
    </ul>
  );
}

const clockOf = (t: string | null) => {
  if (!t) return "—";
  const [h, m] = t.split(":").map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
};

/** Reps with a plan from the previous day, and whether today's figures moved. */
export function RepairTracker({ plans, reps, prevLabel, dayLabel }: { plans: Record<string, RepairPlan>; reps: { key: string; rep: string }[]; prevLabel: string | null; dayLabel: string }) {
  const rows = reps.filter((r) => plans[r.key]?.plan_prev);
  if (!rows.length) return <p className="text-[13px] text-muted">No LPPC plans saved for {prevLabel ?? "the previous day"} yet. Open a rep above, call them, and save their plan: tomorrow this shows whether it worked.</p>;
  return (
    <div className="overflow-x-auto">
      <table className={T.table}>
        <thead><tr>
          <th className={`${T.th} pl-5`}>Rep</th><th className={T.th}>Committed {prevLabel}</th>
          <th className={`${T.th} ${T.n}`}>LPPC</th><th className={`${T.th} ${T.n}`}>Calls</th><th className={`${T.th} ${T.n}`}>Lines</th><th className={`${T.th} ${T.n}`}>Focus lines</th><th className={`${T.th} pr-5`}>Outcome</th>
        </tr></thead>
        <tbody>
          {rows.map((r) => {
            const pl = plans[r.key];
            const a = pl.outcome.prev, b = pl.outcome.day;
            const better = a.lppc != null && b.lppc != null ? b.lppc > a.lppc : null;
            const cell = (x: number | null, y: number | null) => <>{x ?? "—"} → <b className={clsx(x != null && y != null && y > x ? "t-good" : x != null && y != null && y < x ? "t-act" : "")}>{y ?? "—"}</b></>;
            return (
              <tr key={r.key}>
                <td className={`${T.td} pl-5 font-medium whitespace-nowrap`}>{r.rep}</td>
                <td className={`${T.td} max-w-[320px] text-[12.5px]`}>{pl.plan_prev?.commitment || "—"}{pl.plan_prev?.objections?.length ? <div className="text-muted">Refused: {pl.plan_prev.objections.map((o) => `${o.product}${o.reason ? ` (${o.reason.toLowerCase()})` : ""}`).join(", ")}</div> : null}</td>
                <td className={`${T.td} ${T.n}`}>{cell(a.lppc, b.lppc)}</td>
                <td className={`${T.td} ${T.n}`}>{cell(a.orders, b.orders)}</td>
                <td className={`${T.td} ${T.n}`}>{cell(a.lines, b.lines)}</td>
                <td className={`${T.td} ${T.n}`}>{cell(a.focus_lines, b.focus_lines)}</td>
                <td className={`${T.td} pr-5`}>{b.orders === 0 ? <Chip>No orders yet {dayLabel}</Chip> : better ? <Chip tone="good">Improved</Chip> : <Chip tone="watch">Not yet</Chip>}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
