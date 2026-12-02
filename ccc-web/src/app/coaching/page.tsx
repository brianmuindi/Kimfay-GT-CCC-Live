"use client";

import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronDown, ChevronRight, Search } from "lucide-react";
import { api, type CoachingLogRep } from "@/lib/api";
import { useApp, useDashboard, subColor } from "@/lib/state";
import { Card, Empty, Kpi, LoadingPage, PageHead, Segmented, T, input } from "@/components/ui";
import { StatusChip, TagList } from "@/components/promises";

type Range = "6" | "12" | "25";
type Where = "region" | "all";

function RepRow({ r, color, onOpen }: { r: CoachingLogRep; color: string; onOpen?: () => void }) {
  const [open, setOpen] = useState(false);
  const checked = r.kept + r.missed;
  const top = Object.entries(r.tags).slice(0, 3).map(([t, n]) => `${t} ×${n}`);
  return (
    <>
      <tr className="cursor-pointer hover:bg-panel-2" onClick={() => setOpen(!open)}>
        <td className={`${T.td} pl-5`}>
          <div className="flex items-center gap-2 font-medium">
            {open ? <ChevronDown className="size-4 text-muted" /> : <ChevronRight className="size-4 text-muted" />}
            <span className="size-2 rounded-full" style={{ background: color }} />{r.rep}
          </div>
          <div className="pl-6 text-[12px] text-muted">{r.subregion}</div>
        </td>
        <td className={`${T.td} ${T.n}`}>{r.answers}</td>
        <td className={`${T.td} ${T.n}`}>{r.days}</td>
        <td className={`${T.td} ${T.n}`}><span className="t-good">{r.kept}</span></td>
        <td className={`${T.td} ${T.n}`}><span className={r.missed ? "t-act" : ""}>{r.missed}</span></td>
        <td className={`${T.td} ${T.n}`}>{checked ? `${Math.round((r.kept / checked) * 100)}%` : "—"}</td>
        <td className={`${T.td} pr-5 text-[12.5px] text-muted`}>{top.join(" · ") || "—"}</td>
      </tr>
      {open && (
        <tr>
          <td colSpan={7} className="border-b border-line bg-panel-2/50 px-5 py-3">
            <ul className="flex flex-col gap-3">
              {r.entries.map((e, i) => (
                <li key={i} className="grid gap-1 text-[13px] md:grid-cols-[110px_minmax(0,1fr)_minmax(0,0.9fr)] md:gap-4">
                  <div className="font-medium">{e.day_label}</div>
                  <div className="min-w-0">
                    <p className="text-muted">{e.question}</p>
                    <p className="mt-0.5">“{e.answer}”{e.answered_by ? <span className="text-[11.5px] text-muted"> · {e.answered_by}</span> : null}</p>
                    <div className="mt-1"><TagList tags={e.tags} /></div>
                  </div>
                  <div className="min-w-0">
                    {e.check ? (
                      <div className="flex flex-col items-start gap-1">
                        <StatusChip status={e.check.status} />
                        <span className="text-[12.5px]">{e.check.on_label}: {e.check.evidence}</span>
                      </div>
                    ) : <span className="text-[12.5px] text-muted">Checked on the next selling day</span>}
                  </div>
                </li>
              ))}
            </ul>
            {onOpen && <button type="button" onClick={onOpen} className="mt-3 text-[12.5px] font-medium text-accent hover:underline">Open {r.rep.split(" ")[0]}&apos;s day →</button>}
          </td>
        </tr>
      )}
    </>
  );
}

export default function CoachingLogPage() {
  const { data: d, isLoading } = useDashboard();
  const { openRep } = useApp();
  const [range, setRange] = useState<Range>("6");
  const [where, setWhere] = useState<Where>("region");
  const [find, setFind] = useState("");
  const log = useQuery({ queryKey: ["coaching-log", d?.day, range], queryFn: () => api.coachingLog(d!.day, Number(range)), enabled: !!d?.day, staleTime: 30_000 });

  const reps = useMemo(() => {
    const all = log.data?.reps ?? [];
    return all
      .filter((r) => where === "all" || (d && r.region === d.region && (!d.subregion || r.subregion === d.subregion)))
      .filter((r) => !find || `${r.rep} ${r.subregion}`.toLowerCase().includes(find.toLowerCase()));
  }, [log.data, where, d, find]);

  if (isLoading || !d) return <LoadingPage />;
  const scopeName = where === "all" ? "All regions" : d.subregion || d.region;
  const tot = reps.reduce((a, r) => ({ answers: a.answers + r.answers, kept: a.kept + r.kept, missed: a.missed + r.missed }), { answers: 0, kept: 0, missed: 0 });
  // reasons for the reps shown
  const reasons = new Map<string, { count: number; reps: Set<string>; example?: { rep: string; day_label: string; answer: string } }>();
  reps.forEach((r) => r.entries.forEach((e) => e.tags.forEach((t) => {
    const x = reasons.get(t) ?? { count: 0, reps: new Set<string>() };
    x.count++; x.reps.add(r.rep); x.example ??= { rep: r.rep, day_label: e.day_label, answer: e.answer };
    reasons.set(t, x);
  })));
  const reasonList = [...reasons.entries()].sort((a, b) => b[1].count - a[1].count);
  const maxR = reasonList[0]?.[1].count ?? 1;
  const checked = tot.kept + tot.missed;

  return (
    <>
      <PageHead title="Coaching log"
        sub={<>Answers reps gave {log.data?.from_label ? <>from <b className="text-ink">{log.data.from_label}</b> to <b className="text-ink">{log.data.to_label}</b></> : "this week"}, the reasons behind them, and whether the next day&apos;s data showed they did what they said.</>}
        right={<div className="flex flex-wrap gap-2">
          <Segmented label="Area" value={where} onChange={setWhere} options={[["region", d.subregion || d.region], ["all", "All my regions"]]} />
          <Segmented label="Period" value={range} onChange={setRange} options={[["6", "6 days"], ["12", "12 days"], ["25", "25 days"]]} />
        </div>} />

      {log.isLoading ? <LoadingPage /> : !reps.length ? (
        <Empty title={`No coaching answers for ${scopeName} in this period`}>Record reps&apos; answers on the Day summary page. They appear here with the next day&apos;s check.</Empty>
      ) : (
        <>
          <div className="grid gap-4 [grid-template-columns:repeat(auto-fit,minmax(180px,1fr))]">
            <Kpi label="Answers recorded" value={tot.answers} sub={`${reps.length} ${reps.length === 1 ? "rep" : "reps"}`} />
            <Kpi label="Promises kept" value={<span className="t-good">{tot.kept}</span>} sub="the next day's data shows it" />
            <Kpi label="Not kept" value={<span className={tot.missed ? "t-act" : ""}>{tot.missed}</span>} sub="same problem the next day" />
            <Kpi label="Kept rate" value={checked ? `${Math.round((tot.kept / checked) * 100)}%` : "—"} tone={!checked ? "none" : tot.kept / checked >= 0.7 ? "good" : tot.kept / checked >= 0.4 ? "watch" : "act"} sub="of answers that could be checked" />
          </div>

          <Card title="Reasons reps gave" note="Picked out from the words in each answer. A reason several reps give is usually a supply, price or credit problem to escalate once, not a coaching point.">
            {reasonList.length ? (
              <ul className="flex flex-col gap-3">
                {reasonList.map(([tag, x]) => (
                  <li key={tag} className="grid gap-1 md:grid-cols-[200px_minmax(0,1fr)] md:gap-4">
                    <div>
                      <div className="flex items-center justify-between text-[13.5px] font-medium"><span>{tag}</span><span className="num text-muted">{x.count}</span></div>
                      <div className="mt-1 h-1.5 rounded-full bg-panel-2"><div className="h-1.5 rounded-full bg-accent" style={{ width: `${(x.count / maxR) * 100}%` }} /></div>
                    </div>
                    <div className="min-w-0 text-[13px]">
                      <span className="text-muted">{[...x.reps].slice(0, 4).join(", ")}{x.reps.size > 4 ? ` and ${x.reps.size - 4} more` : ""}</span>
                      {x.example && <p className="mt-0.5 truncate">“{x.example.answer}” <span className="text-[11.5px] text-muted">· {x.example.rep}, {x.example.day_label}</span></p>}
                    </div>
                  </li>
                ))}
              </ul>
            ) : <p className="text-sm text-muted">No common reasons picked out yet.</p>}
          </Card>

          <Card title="Every rep" note="Most promises not kept first. Click a rep for each answer and its check." className="p-0 [&>div:first-child]:px-5 [&>div:first-child]:pt-5"
            right={<label className="relative w-full sm:w-auto"><Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted" /><input className={`${input} w-full pl-8 sm:w-48`} placeholder="Find a rep" value={find} onChange={(e) => setFind(e.target.value)} aria-label="Find a rep" /></label>}>
            <div className="overflow-x-auto">
              <table className={T.table}>
                <thead><tr>
                  <th className={`${T.th} pl-5`}>Rep</th><th className={`${T.th} ${T.n}`}>Answers</th><th className={`${T.th} ${T.n}`}>Days</th>
                  <th className={`${T.th} ${T.n}`}>Kept</th><th className={`${T.th} ${T.n}`}>Not kept</th><th className={`${T.th} ${T.n}`}>Kept rate</th><th className={`${T.th} pr-5`}>Main reasons</th>
                </tr></thead>
                <tbody>
                  {reps.map((r) => (
                    <RepRow key={r.key} r={r} color={subColor(d, r.subregion)}
                      onOpen={d.reps.some((x) => x.key === r.key) ? () => openRep(r.key) : undefined} />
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
