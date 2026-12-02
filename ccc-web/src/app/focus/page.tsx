"use client";

import { useApp, useDashboard, scopeArea, subAreas, subColor } from "@/lib/state";
import { F, toneClass } from "@/lib/format";
import { Card, Empty, LoadingPage, PageHead, Progress, T } from "@/components/ui";

export default function Focus() {
  const { data: d, isLoading } = useDashboard();
  const { openRep } = useApp();
  if (isLoading || !d) return <LoadingPage />;
  if (d.empty) return <Empty title="No sales report for this day yet">Upload the day's exports first.</Empty>;
  const A = scopeArea(d)!;
  return (
    <>
      <PageHead title="Focus lines" sub="Cases show volume; buying outlets show how widely each line is being placed. Targets come from the DSR monthly targets, spread over the month's selling days." />
      <div className="grid gap-5 lg:grid-cols-2">
        {d.focus_lines.map((n) => {
          const f = A.focus[n];
          return (
            <Card key={n} title={n} right={<span className={`num text-3xl font-semibold ${toneClass(f.tone)}`}>{f.target ? F.pct0(f.achievement) : `${F.cases(f.cases)} cs`}</span>}
              note={f.target ? `${F.cases(f.cases)} of ${F.cases(f.target)} cases · ${F.kesk(f.value)} · ${f.outlets} buying outlets` : `${F.cases(f.cases)} cases · ${F.kesk(f.value)} · ${f.outlets} buying outlets · no case target`}>
              {f.target ? <Progress value={f.achievement} pace={d.elapsed} height={10} color="var(--ink)" /> : null}
              <div className="mt-4 flex flex-col gap-3">
                {subAreas(d).map((a) => (
                  <div key={a.area} className="grid grid-cols-[120px_1fr_auto] items-center gap-3 text-[13px]">
                    <span className="flex items-center gap-2"><span className="size-2 rounded-full" style={{ background: subColor(d, a.area) }} />{a.area}</span>
                    <Progress value={a.focus[n].achievement ?? (f.cases ? a.focus[n].cases / f.cases : 0)} pace={a.focus[n].target ? d.elapsed : undefined} color={subColor(d, a.area)} />
                    <span className="whitespace-nowrap text-right">{F.cases(a.focus[n].cases)}{a.focus[n].target ? ` / ${F.cases(a.focus[n].target)}` : ""} cs · {a.focus[n].outlets} outlets</span>
                  </div>
                ))}
              </div>
              <p className="mt-4 text-[13px]">{f.not_sold_by.length ? <>Not yet sold by <b className="t-act">{f.not_sold_by.join(", ")}</b></> : <span className="t-good">Every active rep has sold it today</span>}</p>
            </Card>
          );
        })}
      </div>
      <Card title="By rep" className="p-0 [&>div:first-child]:px-5 [&>div:first-child]:pt-5">
        <div className="overflow-x-auto">
          <table className={T.table}>
            <thead><tr><th className={`${T.th} pl-5`}>Rep</th>{d.focus_lines.map((n) => [<th key={n} className={`${T.th} ${T.n}`}>{n} cases</th>, <th key={`${n}o`} className={`${T.th} ${T.n}`}>Outlets</th>])}<th className={`${T.th} ${T.n} pr-5`}>Total sales</th></tr></thead>
            <tbody>
              {d.reps.filter((r) => r.actual_visits > 0).map((r) => (
                <tr key={r.key} className="cursor-pointer hover:bg-panel-2" onClick={() => openRep(r.key)}>
                  <td className={`${T.td} pl-5 font-medium`}>{r.rep}<div className="text-[12px] font-normal text-muted">{r.subregion}</div></td>
                  {d.focus_lines.map((n) => [
                    <td key={n} className={`${T.td} ${T.n} font-medium ${r.focus[n].cases ? "" : "t-act"}`}>{F.cases(r.focus[n].cases)}{r.focus[n].target ? <span className="block text-[11.5px] font-normal text-muted">of {F.cases(r.focus[n].target)}</span> : null}</td>,
                    <td key={`${n}o`} className={`${T.td} ${T.n}`}>{r.focus[n].outlets}</td>,
                  ])}
                  <td className={`${T.td} ${T.n} pr-5 font-semibold`}>{F.kesk(r.sales)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </>
  );
}
