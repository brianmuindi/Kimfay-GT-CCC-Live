"use client";

import { useMemo, useState } from "react";
import { ArrowDownRight, ArrowUpRight } from "lucide-react";
import type { CmpStats, Rep } from "@/lib/api";
import { useApp, useDashboard, subColor } from "@/lib/state";
import { F, longDate } from "@/lib/format";
import { Card, Empty, LoadingPage, PageHead, Segmented, T } from "@/components/ui";
import { Delta } from "@/components/delta";

type Basis = "same_time" | "close";
type Sort = "change" | "sales" | "drop";

const ROWS: { label: string; key: keyof CmpStats; kind: "kes" | "pct" | "dec1" | "int"; fmt: (v: number | null | undefined) => string }[] = [
  { label: "Sales", key: "sales", kind: "kes", fmt: F.kes },
  { label: "Target achieved", key: "achievement", kind: "pct", fmt: F.pct0 },
  { label: "Reps active", key: "reps_active", kind: "int", fmt: F.int },
  { label: "Visits done", key: "actual_visits", kind: "int", fmt: F.int },
  { label: "Check-in completion", key: "checkin_rate", kind: "pct", fmt: F.pct0 },
  { label: "Productivity", key: "productivity", kind: "pct", fmt: F.pct },
  { label: "LPPC", key: "lppc", kind: "dec1", fmt: F.dec1 },
  { label: "Orders", key: "orders", kind: "int", fmt: F.int },
  { label: "Average order", key: "avg_order_value", kind: "kes", fmt: F.kesk },
];

export default function ComparePage() {
  const { data: d, isLoading } = useDashboard();
  const { openRep } = useApp();
  const [basis, setBasis] = useState<Basis>("same_time");
  const [sort, setSort] = useState<Sort>("change");
  // With no same-time upload on the previous day, fall back to its close (the banner says so).
  const side = d?.compare ? (d.compare[basis] ?? d.compare.close) : null;

  const reps = useMemo(() => {
    if (!d || d.empty || !side) return [];
    const list = d.reps.map((r) => ({ r, then: side.reps[r.key] ?? null }));
    const key = (x: { r: Rep; then: CmpStats | null }) =>
      sort === "sales" ? -x.r.sales : sort === "drop" ? (x.then ? x.r.sales - x.then.sales : 1e12) : -(x.then ? x.r.sales - x.then.sales : -1e12);
    return list.sort((a, b) => key(a) - key(b));
  }, [d, side, sort]);

  if (isLoading || !d) return <LoadingPage />;
  if (d.empty) return <Empty title="No sales report for this day yet">Upload today's exports to compare with the previous day.</Empty>;
  if (!d.compare) return <Empty title="No earlier day to compare with">The comparison starts once there are two days of uploads. {d.day} is the earliest day loaded.</Empty>;
  const c = d.compare;
  const scope = d.subregion || d.region;
  const cols = [...(d.subregion ? [] : [d.region]), ...d.subregions.filter((s) => s !== d.region && (!d.subregion || s === d.subregion))];
  const nowArea = (n: string) => d.areas.find((a) => a.area === n) as unknown as CmpStats & { focus: Record<string, { cases: number }> };

  const withThen = reps.filter((x) => x.then && x.then.active);
  const movers = [...withThen].sort((a, b) => (b.r.sales - b.then!.sales) - (a.r.sales - a.then!.sales));
  const up = movers.filter((x) => x.r.sales - x.then!.sales > 500).slice(0, 3);
  const down = movers.filter((x) => x.r.sales - x.then!.sales < -500).reverse().slice(0, 3);

  return (
    <>
      <PageHead title={`Today vs ${c.prev_label}`}
        sub={<>{longDate(d.day)} as of <b className="text-ink">{d.as_of_label}</b>, against {basis === "same_time" && c.same_time ? <>{c.prev_label} at <b className="text-ink">{c.same_time.as_of_label}</b> (orders counted up to the same clock time)</> : <>{c.prev_label}&apos;s close ({c.close?.as_of_label})</>}.</>}
        right={<Segmented label="Compare with" value={basis} onChange={setBasis} options={[["same_time", `${c.prev_label}, same time`], ["close", `${c.prev_label}, full day`]]} />} />
      {basis === "same_time" && !c.same_time && (
        <p className="rounded-xl border border-watch bg-watch-bg px-4 py-3 text-sm">{c.prev_label} has no upload at or before {d.as_of_label}, so this shows its full day instead.</p>
      )}
      {side && (
        <>
          <Card title={`${scope} and its subregions`} note="Today, the previous day, and the change. Green is better." className="p-0 [&>div:first-child]:px-5 [&>div:first-child]:pt-5">
            <div className="overflow-x-auto">
              <table className={T.table}>
                <thead>
                  <tr>
                    <th className={`${T.th} pl-5`}>Measure</th>
                    {cols.map((n) => <th key={n} className={`${T.th} ${T.n}`} colSpan={1}>{n === d.region ? `${n} total` : n}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {ROWS.map((row) => (
                    <tr key={row.label}>
                      <td className={`${T.td} pl-5 text-muted`}>{row.label}</td>
                      {cols.map((n) => {
                        const now = nowArea(n)?.[row.key] as number | null | undefined;
                        const then = side.areas[n]?.[row.key] as number | null | undefined;
                        return (
                          <td key={n} className={`${T.td} ${T.n}`}>
                            <div className="font-semibold">{row.fmt(now)}</div>
                            <div className="text-[11.5px] text-muted">was {row.fmt(then)}</div>
                            <Delta now={now} then={then} kind={row.kind} small />
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                  {d.focus_lines.map((fl) => (
                    <tr key={fl}>
                      <td className={`${T.td} pl-5 text-muted`}>{fl} cases</td>
                      {cols.map((n) => {
                        const now = d.areas.find((a) => a.area === n)?.focus[fl]?.cases;
                        const then = side.areas[n]?.focus?.[fl];
                        return <td key={n} className={`${T.td} ${T.n}`}><div className="font-semibold">{F.cases(now)}</div><div className="text-[11.5px] text-muted">was {F.cases(then)}</div><Delta now={now} then={then} kind="dec1" small /></td>;
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>

          <div className="grid gap-5 md:grid-cols-2">
            <Card title={<span className="flex items-center gap-1.5"><ArrowUpRight className="size-4 text-good" />Biggest gains</span>} note={`Sales against ${c.prev_label}`}>
              {up.length ? <ul className="flex flex-col divide-y divide-line">{up.map(({ r, then }) => (
                <li key={r.key} className="flex items-center justify-between gap-3 py-2"><button type="button" className="font-medium hover:underline" onClick={() => openRep(r.key)}>{r.rep}</button><span className="text-[13px] text-muted">{F.kesk(then!.sales)} → <b className="text-ink">{F.kesk(r.sales)}</b> <Delta now={r.sales} then={then!.sales} small /></span></li>
              ))}</ul> : <p className="text-sm text-muted">No rep is ahead of {c.prev_label} yet.</p>}
            </Card>
            <Card title={<span className="flex items-center gap-1.5"><ArrowDownRight className="size-4 text-act" />Biggest drops</span>} note={`Sales against ${c.prev_label}`}>
              {down.length ? <ul className="flex flex-col divide-y divide-line">{down.map(({ r, then }) => (
                <li key={r.key} className="flex items-center justify-between gap-3 py-2"><button type="button" className="font-medium hover:underline" onClick={() => openRep(r.key)}>{r.rep}</button><span className="text-[13px] text-muted">{F.kesk(then!.sales)} → <b className="text-ink">{F.kesk(r.sales)}</b> <Delta now={r.sales} then={then!.sales} small /></span></li>
              ))}</ul> : <p className="text-sm text-muted">No rep is behind {c.prev_label}.</p>}
            </Card>
          </div>

          <Card title="Every rep" right={<Segmented label="Sort" value={sort} onChange={setSort} options={[["change", "Biggest gain"], ["drop", "Biggest drop"], ["sales", "Sales today"]]} />} className="p-0 [&>div:first-child]:px-5 [&>div:first-child]:pt-5">
            <div className="overflow-x-auto">
              <table className={T.table}>
                <thead><tr>
                  <th className={`${T.th} pl-5`}>Rep</th><th className={`${T.th} ${T.n}`}>Sales</th><th className={`${T.th} ${T.n}`}>Achieved</th>
                  <th className={`${T.th} ${T.n}`}>Visits</th><th className={`${T.th} ${T.n}`}>Productivity</th><th className={`${T.th} ${T.n}`}>LPPC</th>
                  <th className={`${T.th} ${T.n}`}>Orders</th><th className={`${T.th} ${T.n} pr-5`}>First check-in</th>
                </tr></thead>
                <tbody>
                  {reps.map(({ r, then }) => (
                    <tr key={r.key} className="cursor-pointer hover:bg-panel-2" onClick={() => openRep(r.key)}>
                      <td className={`${T.td} pl-5`}><div className="flex items-center gap-2 font-medium"><span className="size-2 rounded-full" style={{ background: subColor(d, r.subregion) }} />{r.rep}</div><div className="text-[12px] text-muted">{r.subregion}{then && !then.active ? ` · not active on ${c.prev_label}` : ""}{!then ? ` · not in ${c.prev_label}'s report` : ""}</div></td>
                      <td className={`${T.td} ${T.n}`}><div className="font-semibold">{F.kesk(r.sales)}</div><div className="text-[11.5px] text-muted">was {F.kesk(then?.sales)}</div><Delta now={r.sales} then={then?.sales} small /></td>
                      <td className={`${T.td} ${T.n}`}><div>{F.pct0(r.achievement)}</div><Delta now={r.achievement} then={then?.achievement} kind="pct" small /></td>
                      <td className={`${T.td} ${T.n}`}><div>{r.actual_visits}/{r.planned_visits}</div><Delta now={r.actual_visits} then={then?.actual_visits} kind="int" small /></td>
                      <td className={`${T.td} ${T.n}`}><div>{F.pct0(r.productivity)}</div><Delta now={r.productivity} then={then?.productivity} kind="pct" small /></td>
                      <td className={`${T.td} ${T.n}`}><div>{F.dec1(r.lppc)}</div><Delta now={r.lppc} then={then?.lppc} kind="dec1" small /></td>
                      <td className={`${T.td} ${T.n}`}><div>{r.orders}</div><Delta now={r.orders} then={then?.orders} kind="int" small /></td>
                      <td className={`${T.td} ${T.n} pr-5`}><div>{r.first_checkin ? r.first_checkin : "—"}</div><div className="text-[11.5px] text-muted">was {then?.first_checkin ? then.first_checkin.slice(11, 16) || then.first_checkin : "—"}</div></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </>
      )}
    </>
  );
}
