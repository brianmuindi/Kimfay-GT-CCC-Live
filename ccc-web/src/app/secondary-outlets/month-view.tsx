"use client";

import { useMemo, useState } from "react";
import { CalendarCheck, Check, Copy, Search } from "lucide-react";
import clsx from "clsx";
import type { Dashboard, KeyMonth } from "@/lib/api";
import { useApp, subColor } from "@/lib/state";
import { F } from "@/lib/format";
import { productivityMessage } from "@/lib/productivity";
import { Card, Chip, Kpi, T, input } from "@/components/ui";

const dDay = (d: string) => new Date(`${d}T00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
const mon = (label: string) => label.split(" ")[0];

function CopyBtn({ text }: { text: string }) {
  const { toast } = useApp();
  const [done, setDone] = useState(false);
  return (
    <button type="button" title="Copy a WhatsApp message for this rep" onClick={async () => {
      try { await navigator.clipboard.writeText(text); setDone(true); setTimeout(() => setDone(false), 2000); }
      catch { toast("Copying is blocked in this browser. Select the text and copy it instead."); }
    }} className="inline-flex items-center gap-1 rounded-md border border-line bg-panel px-2 py-0.5 text-[12px] font-medium hover:bg-panel-2">
      {done ? <Check className="size-3.5 text-good" /> : <Copy className="size-3.5" />}{done ? "Copied" : "Message"}
    </button>
  );
}

/** Share bought; the tick marks how many should have bought by now given each outlet's rhythm. The bar's end (100%) is the month-end target. */
function RateBar({ rate, expected }: { rate: number | null; expected: number | null }) {
  const v = rate ?? 0;
  const ok = expected == null || v >= expected - 1e-9;
  return (
    <div className="flex items-center gap-2">
      <div className="relative h-2 flex-1 rounded-full bg-grid">
        <div className="h-2 rounded-full" style={{ width: `${v * 100}%`, background: ok ? "var(--good)" : "var(--act)" }} />
        {expected != null && <div className="absolute -top-1 h-4 w-0.5 rounded" style={{ left: `${Math.min(expected, 1) * 100}%`, background: "var(--ink)" }} title={`${Math.round(expected * 100)}% should have bought by now, by their rhythm`} />}
      </div>
      <span className="num w-10 text-right text-[12.5px] font-medium">{F.pct0(rate)}</span>
    </div>
  );
}

export function MonthView({ m, d, all }: { m: KeyMonth; d: Dashboard; all: boolean }) {
  const [show, setShow] = useState<"not" | "bought" | "all">("not");
  const [rep, setRep] = useState("");
  const [find, setFind] = useState("");
  const t = m.totals;
  const B = mon(m.base_label), C = mon(m.current_label);
  const rows = useMemo(() => m.outlets.filter((x) => (show === "all" || (show === "not" ? !x.bought : x.bought)) && (!rep || x.rep_key === rep)
    && (!find || `${x.outlet} ${x.id} ${x.location} ${x.rep}`.toLowerCase().includes(find.toLowerCase()))), [m, show, rep, find]);

  if (!t.base_outlets) return <Card title="Month on month"><p className="text-[13px] text-muted">No orders loaded for {m.base_label} yet.</p></Card>;

  return (
    <>
      <Card title={`Productivity: have ${B}'s top outlets (80% of sales) bought in ${C}?`}
        note={`Target: every one of each rep's top outlets of ${m.base_label} (the ones giving 80% of the rep's ${B} sales) orders in ${C}, from any rep. Pace follows each outlet's own rhythm: one that ordered on 4 days in ${B} buys about every 8 days, so it should have bought by ${C} 8. Day ${m.days_into_month} of ${m.days_in_month}.${m.base_complete ? "" : ` Note: ${B} is only partly loaded.`}`}>
        <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-5">
          <Kpi label={`Bought in ${C}`} value={F.pct0(t.rate)} icon={<CalendarCheck className="size-4" />} tone={t.on_pace ? "good" : "act"}
            sub={<>{F.int(t.bought)} of {F.int(t.base_outlets)} top outlets. Target: all by {C} {m.days_in_month}</>} />
          <Kpi label="Expected by now" value={F.pct0(t.expected_rate)} tone={t.on_pace ? "good" : "act"}
            sub={<>{F.int(Math.round(t.expected))} by their rhythm: {t.on_pace ? "on pace" : <b>{Math.abs(t.gap)} outlets behind</b>}</>} />
          <Kpi label="Overdue" value={F.int(t.overdue)} tone={t.overdue ? "act" : "good"} sub={<>Past the day they usually buy by · {F.kesk(t.overdue_sales)} in {B}</>} />
          <Kpi label="Due later" value={F.int(t.due_later)} tone="none" sub="Not due yet by their rhythm, but expected before month end" />
          <Kpi label={`${C} so far`} value={F.kesk(t.current_sales)} sub={<>{F.pct0(t.base_sales ? t.current_sales / t.base_sales : null)} of their {B} {F.kesk(t.base_sales)}{t.via_other ? ` · ${t.via_other} via another rep` : ""}</>} />
        </div>
      </Card>

      <Card title="Per rep" note={`Productivity = share of the rep's top ${B} outlets that have ordered in ${C} (target 100% by month end). The dark tick on each bar is how many should have bought by now, by their rhythm: green at or past it, red behind. Copy a rep's message to send them the outlets still to order.`}
        className="p-0 [&>div:first-child]:px-5 [&>div:first-child]:pt-5">
        <div className="overflow-auto">
          <table className={T.table}>
            <thead><tr>
              <th className={`${T.th} pl-5`}>Rep</th><th className={`${T.th} ${T.n}`}>Top outlets ({B})</th><th className={`${T.th} ${T.n}`}>Bought</th>
              <th className={T.th}>Productivity</th><th className={`${T.th} ${T.n}`}>Expected by now</th><th className={T.th}>vs expected</th>
              <th className={`${T.th} ${T.n}`}>Overdue</th><th className={`${T.th} ${T.n}`}>Due later</th><th className={`${T.th} ${T.n}`}>{B} sales</th>
              <th className={`${T.th} ${T.n}`}>{C} so far</th><th className={`${T.th} ${T.n}`}>Via other rep</th><th className={`${T.th} pr-5`} />
            </tr></thead>
            <tbody>
              {m.reps.map((r) => (
                <tr key={r.rep_key} className={clsx(rep === r.rep_key && "bg-accent-soft")}>
                  <td className={`${T.td} pl-5`}>
                    <button type="button" onClick={() => setRep(rep === r.rep_key ? "" : r.rep_key)} className="inline-flex items-center gap-1.5 whitespace-nowrap font-medium hover:underline">
                      <span className="size-2 shrink-0 rounded-full" style={{ background: subColor(d, r.subregion) }} />{r.rep}
                    </button>
                    {r.inactive && <div className="t-watch text-[12px]">not in current sales report</div>}
                    {all && <div className="text-[12px] text-muted">{r.subregion}</div>}
                  </td>
                  <td className={`${T.td} ${T.n}`}>{r.base_outlets}</td>
                  <td className={`${T.td} ${T.n}`}>{r.bought}</td>
                  <td className={`${T.td} min-w-[160px]`}><RateBar rate={r.rate} expected={r.expected_rate} /></td>
                  <td className={`${T.td} ${T.n}`}>{Math.round(r.expected)}<div className="text-[12px] text-muted">{F.pct0(r.expected_rate)}</div></td>
                  <td className={clsx(T.td, "whitespace-nowrap font-medium", r.on_pace ? "t-good" : "t-act")}>{r.on_pace ? "On pace" : `Behind by ${Math.abs(r.gap)}`}</td>
                  <td className={clsx(T.td, T.n, r.overdue > 0 && "t-act font-medium")}>{r.overdue}</td>
                  <td className={`${T.td} ${T.n}`}>{r.due_later}</td>
                  <td className={`${T.td} ${T.n}`}>{F.kesk(r.base_sales)}</td>
                  <td className={`${T.td} ${T.n}`}>{F.kesk(r.current_sales)}<div className="text-[12px] text-muted">{F.pct0(r.base_sales ? r.current_sales / r.base_sales : null)}</div></td>
                  <td className={`${T.td} ${T.n}`}>{r.via_other || "—"}</td>
                  <td className={`${T.td} pr-5`}><CopyBtn text={productivityMessage(r, m.outlets, m)} /></td>
                </tr>
              ))}
              <tr className="bg-panel-2 font-semibold">
                <td className={`${T.td} pl-5`}>Total</td><td className={`${T.td} ${T.n}`}>{F.int(t.base_outlets)}</td><td className={`${T.td} ${T.n}`}>{F.int(t.bought)}</td>
<td className={T.td}><RateBar rate={t.rate} expected={t.expected_rate} /></td>
                <td className={`${T.td} ${T.n}`}>{F.int(Math.round(t.expected))}</td><td className={clsx(T.td, t.on_pace ? "t-good" : "t-act")}>{t.on_pace ? "On pace" : `Behind by ${Math.abs(t.gap)}`}</td>
                <td className={`${T.td} ${T.n}`}>{F.int(t.overdue)}</td><td className={`${T.td} ${T.n}`}>{F.int(t.due_later)}</td>
                <td className={`${T.td} ${T.n}`}>{F.kesk(t.base_sales)}</td><td className={`${T.td} ${T.n}`}>{F.kesk(t.current_sales)}</td><td className={`${T.td} ${T.n}`}>{t.via_other || "—"}</td><td className={T.td} />
              </tr>
            </tbody>
          </table>
        </div>
      </Card>

      <Card title="Outlet by outlet" note={`Overdue first, then due later, biggest ${B} buyers first. 'Buys every' is the outlet's rhythm from its ${B} order days; 'Should have bought by' is ${C} 1 plus that rhythm. 'Last order' is the latest order from any rep. Check duplicate IDs before chasing: the outlet may be ordering under another ID.`}
        className="p-0 [&>div:first-child]:px-5 [&>div:first-child]:pt-5"
        right={
          <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
            <select className={`${input} w-full sm:w-auto`} value={rep} onChange={(e) => setRep(e.target.value)} aria-label="Rep">
              <option value="">All reps</option>{m.reps.map((r) => <option key={r.rep_key} value={r.rep_key}>{r.rep}</option>)}
            </select>
            <label className="relative w-full sm:w-auto">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted" />
              <input className={`${input} w-full pl-8 sm:w-52`} placeholder="Find an outlet or ID" value={find} onChange={(e) => setFind(e.target.value)} />
            </label>
          </div>
        }>
        <div className="flex flex-wrap gap-1.5 px-5 pb-3">
          {([["not", `Not yet bought ${t.not_bought} (${t.overdue} overdue)`], ["bought", `Bought ${t.bought}`], ["all", `All ${t.base_outlets}`]] as ["not" | "bought" | "all", string][]).map(([v, l]) => (
            <button key={v} type="button" onClick={() => setShow(v)} aria-pressed={show === v}
              className={clsx("rounded-full px-3 py-1 text-[12.5px] font-medium ring-1", show === v ? "bg-accent text-white ring-accent" : "bg-panel text-muted ring-line hover:text-ink")}>{l}</button>
          ))}
        </div>
        <div className="max-h-[70vh] overflow-auto">
          <table className={T.table}>
            <thead><tr>
              <th className={`${T.th} pl-5`}>Rep rank</th><th className={T.th}>Outlet</th><th className={T.th}>Rep ({B})</th><th className={`${T.th} ${T.n}`}>{B} sales</th>
              <th className={T.th}>{C} status</th><th className={T.th}>Buys every</th><th className={`${T.th} ${T.n}`}>{C} sales</th><th className={T.th}>Last order</th><th className={`${T.th} pr-5`}>{C} ordered via</th>
            </tr></thead>
            <tbody>
              {rows.slice(0, 1500).map((x) => (
                <tr key={`${x.rep_key}|${x.id}`}>
                  <td className={`${T.td} pl-5 num text-muted`}>#{x.rank}</td>
                  <td className={T.td}>
                    <div className="font-medium">{x.outlet}</div>
                    <div className="max-w-[240px] truncate text-[12px] text-muted">{x.id} · {x.segment}{x.location ? ` · ${x.location}` : ""}</div>
                    {x.duplicate && <div className="t-watch text-[12px]">also ID {x.duplicate.ids.join(", ")}</div>}
                  </td>
                  <td className={T.td}><div className="whitespace-nowrap">{x.rep}</div>{all && <div className="text-[12px] text-muted">{x.subregion}</div>}</td>
                  <td className={`${T.td} ${T.n}`}><div>{F.kesk(x.base_sales)}</div><div className="text-[12px] text-muted">{F.pct(x.base_share)} of rep · {x.base_orders}×</div></td>
                  <td className={`${T.td} whitespace-nowrap`}>{x.bought ? <Chip tone="good">Bought · {x.orders}×</Chip> : x.status === "Overdue" ? <Chip tone="act">Overdue</Chip> : <Chip tone="watch">Due later</Chip>}
                    {!x.bought && <div className="mt-0.5 text-[12px] text-muted">should buy {x.due_to && x.due_to !== x.due_by ? <>{dDay(x.due_by)} – {dDay(x.due_to)}</> : <>by {dDay(x.due_by)}</>}</div>}</td>
                  <td className={`${T.td} whitespace-nowrap text-[12.5px]`}>~{x.cycle} days<div className="text-[12px] text-muted">{x.base_order_days} order days in {B}</div></td>
                  <td className={`${T.td} ${T.n}`}>{x.bought ? F.kesk(x.sales) : "—"}</td>
                  <td className={`${T.td} whitespace-nowrap`}>{x.last_any ? <>{dDay(x.last_any)}<div className={clsx("text-[12px]", !x.bought ? "t-act" : "text-muted")}>{x.days_since === 0 ? "today" : `${x.days_since} days ago`}</div></> : "—"}</td>
                  <td className={`${T.td} pr-5 text-[12.5px]`}>{x.via.join(", ") || "—"}{x.via_other && <div className="t-watch text-[12px]">not the {B} rep</div>}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {!rows.length && <p className="px-5 py-6 text-center text-[13px] text-muted">{show === "not" ? `Every top outlet has bought in ${C}.` : "No outlet matches."}</p>}
          {rows.length > 1500 && <p className="px-5 py-3 text-center text-[12.5px] text-muted">Showing the first 1,500 of {F.int(rows.length)}. Pick a rep or search to narrow it, or download the Excel file.</p>}
        </div>
      </Card>
    </>
  );
}
