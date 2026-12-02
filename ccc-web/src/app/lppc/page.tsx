"use client";

import { Fragment, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Check, ChevronDown, ChevronRight, Clock3, Copy, Layers3, ListX, MessageSquareText, PhoneCall, Rows3 } from "lucide-react";
import clsx from "clsx";
import { api, type LppcRep, type LppcStats, type OneLiner } from "@/lib/api";
import { useApp, useDashboard, subColor } from "@/lib/state";
import { F, todayISO, toneClass, type Tone } from "@/lib/format";
import { Card, Chip, Empty, Kpi, LoadingPage, PageHead, Segmented, T } from "@/components/ui";
import { CallFirst, FixTodayList, RepairPanel, RepairTracker } from "@/components/lppc-repair";

const tone = (v: number | null | undefined, bench: number): Tone => (v == null ? "none" : v >= bench ? "good" : v >= bench * 0.75 ? "watch" : "act");
const singleTone = (v: number | null | undefined): Tone => (v == null ? "none" : v <= 0.15 ? "good" : v <= 0.3 ? "watch" : "act");
const delta = (now: number | null, then: number | null, pct = false) => {
  if (now == null || then == null) return null;
  const d = now - then;
  const txt = pct ? `${d >= 0 ? "+" : "−"}${Math.abs(Math.round(d * 100))} pts` : `${d >= 0 ? "+" : "−"}${Math.abs(d).toFixed(1)}`;
  return txt;
};

/** One small bar per day this week, with the benchmark as a line. */
function WeekBars({ week, bench }: { week: LppcRep["week"]; bench: number }) {
  const max = Math.max(bench * 1.5, ...week.map((w) => w.lppc ?? 0));
  return (
    <div className="relative flex h-9 items-end gap-1" aria-label={week.map((w) => `${w.label} ${w.lppc ?? "no orders"}`).join(", ")}>
      <div className="pointer-events-none absolute inset-x-0 border-t border-dashed border-ink/30" style={{ bottom: `${(bench / max) * 100}%` }} />
      {week.map((w) => (
        <div key={w.day} className="flex w-4 flex-col items-center" title={`${w.label}: ${w.lppc ?? "no orders"}`}>
          <div className={clsx("w-full rounded-sm", w.lppc == null ? "bg-grid" : w.lppc >= bench ? "bg-[var(--good)]" : w.lppc >= bench * 0.75 ? "bg-[var(--watch)]" : "bg-[var(--act)]")}
            style={{ height: `${Math.max(6, ((w.lppc ?? 0) / max) * 100)}%`, minHeight: 3 }} />
        </div>
      ))}
    </div>
  );
}

function OneLinerList({ list, label }: { list: OneLiner[]; label: string }) {
  if (!list.length) return <p className="text-[13px] text-muted">No one-line orders {label}.</p>;
  return (
    <ul className="grid gap-1.5 sm:grid-cols-2">
      {list.map((o, i) => (
        <li key={i} className="flex items-baseline justify-between gap-3 rounded-lg border border-line bg-panel px-3 py-2 text-[13px]">
          <span className="min-w-0"><b className="font-medium">{o.outlet}</b><span className="text-muted"> took {o.bought} only ({F.kesk(o.value)})</span></span>
          <span className="shrink-0 whitespace-nowrap font-medium text-accent">→ {o.offer}</span>
        </li>
      ))}
    </ul>
  );
}

function CopyBtn({ text, label = "Copy" }: { text: string; label?: string }) {
  const { toast } = useApp();
  const [done, setDone] = useState(false);
  return (
    <button type="button" onClick={async () => {
      try { await navigator.clipboard.writeText(text); setDone(true); setTimeout(() => setDone(false), 2000); }
      catch { toast("Copying is blocked in this browser. Select the text and copy it instead."); }
    }} className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-line bg-panel px-2.5 py-1 text-[12.5px] font-medium hover:bg-panel-2">
      {done ? <Check className="size-3.5 text-good" /> : <Copy className="size-3.5" />}{done ? "Copied" : label}
    </button>
  );
}

export default function LppcPage() {
  const { filters } = useApp();
  const { data: d } = useDashboard();
  const q = useQuery({ queryKey: ["lppc", d?.day, d?.region, d?.subregion], queryFn: () => api.lppc({ day: d?.day, region: d?.region, subregion: d?.subregion }),
    enabled: !!d && !d.empty, staleTime: 30_000, refetchInterval: 60_000 });
  const [open, setOpen] = useState<string | null>(null);
  const x = q.data;
  const isToday = x?.day === todayISO();
  // in the morning the useful message is about yesterday's orders; later in the day, about today's
  const [src, setSrc] = useState<"auto" | "day" | "prev">("auto");
  const source = src === "auto" ? (isToday && new Date().getHours() < 13 && x?.prev_day ? "prev" : "day") : src;
  const messages = useMemo(() => (x ? (source === "prev" ? x.messages?.prev : x.messages?.day) ?? [] : []), [x, source]);

  if (!d || q.isLoading) return <LoadingPage />;
  if (d.empty || !x || x.empty) return <Empty title="No sales report for this day yet">LPPC appears once the day's orders are uploaded.</Empty>;
  void filters;

  const bench = x.benchmark;
  // older cached data may not have repair plans yet
  const repair = x.repair ?? {};
  const fix = x.fix_today ?? [];
  const openPlan = (key: string) => {
    setOpen(key);
    setTimeout(() => document.getElementById(`lppc-${key}`)?.scrollIntoView({ behavior: "smooth", block: "start" }), 50);
  };
  const t = x.team.today, p = x.team.prev;
  const prevName = x.prev_label ? `vs ${x.prev_label}` : "";
  const srcLabel = source === "prev" ? x.prev_label : x.day_label;
  const statCell = (s: LppcStats) => (
    <>
      <td className={`${T.td} ${T.n}`}><span className={clsx("font-semibold", toneClass(tone(s.lppc, bench)))}>{F.dec1(s.lppc)}</span></td>
      <td className={`${T.td} ${T.n}`}><span className={toneClass(singleTone(s.single_share))}>{s.orders ? `${s.single} of ${s.orders}` : "—"}</span></td>
      <td className={`${T.td} ${T.n}`}>{F.pct0(s.four_plus_share)}</td>
      <td className={`${T.td} ${T.n}`}>{F.dec1(s.cats_per_order)}</td>
    </>
  );

  return (
    <>
      <PageHead title="LPPC"
        sub={<>Lines per order (each outlet that bought), {x.day_label}{isToday ? " so far" : ""}. Benchmark {bench}. The fastest way up is to stop one-line orders: offer the next line (serviettes with toilet paper, cling film with foil) before leaving the outlet.</>} />

      <div className="grid gap-5 xl:grid-cols-2">
        <Card title={<span className="flex items-center gap-2"><PhoneCall className="size-4 text-act" />Call these reps first</span>}
          note="Below this week's step target (their usual LPPC + 0.5), with the most one-line orders and the biggest gap first. Copy the script, call, then open the plan to save what they commit to.">
          <CallFirst plans={repair} reps={x.reps} fix={fix} onOpen={openPlan} />
        </Card>
        <Card title={<span className="flex items-center gap-2"><Clock3 className="size-4 text-watch" />Fix today: one-line orders {isToday ? "so far" : `on ${x.day_label}`}</span>}
          note={isToday ? "Newest first. While the rep is still on the route, a quick call can still add the second line (phone the shop, or top up before delivery)." : "These are from a past day: use the morning messages below for the next visit."}>
          <FixTodayList fix={fix} onOpen={openPlan} />
        </Card>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <Kpi label="Lines per order" value={F.dec1(t.lppc)} tone={tone(t.lppc, bench)} icon={<Rows3 className="size-4" />}
          sub={<>{t.orders} orders · {delta(t.lppc, p.lppc) ?? "—"} {prevName}</>} />
        <Kpi label="One-line orders" value={F.pct0(t.single_share)} tone={singleTone(t.single_share)} icon={<ListX className="size-4" />}
          sub={<>{t.single} of {t.orders} · {delta(t.single_share, p.single_share, true) ?? "—"} {prevName}</>} />
        <Kpi label="Orders with 4+ lines" value={F.pct0(t.four_plus_share)} icon={<Layers3 className="size-4" />}
          sub={<>{delta(t.four_plus_share, p.four_plus_share, true) ?? "—"} {prevName}</>} />
        <Kpi label="Categories per order" value={F.dec1(t.cats_per_order)}
          sub={<>{delta(t.cats_per_order, p.cats_per_order) ?? "—"} {prevName}</>} />
      </div>

      <Card title="Every rep" note="Most one-line orders first. Click a rep for their repair plan: performance, diagnosis, the 2 SKUs to push and where, what to say on the call, and their commitment. Bars show each day this week; the dashed line is the benchmark."
        className="p-0 [&>div:first-child]:px-5 [&>div:first-child]:pt-5">
        <div className="overflow-x-auto">
          <table className={T.table}>
            <thead><tr>
              <th className={`${T.th} pl-5`}>Rep</th><th className={`${T.th} ${T.n}`}>LPPC</th><th className={`${T.th} ${T.n}`}>One-line orders</th>
              <th className={`${T.th} ${T.n}`}>4+ lines</th><th className={`${T.th} ${T.n}`}>Categories / order</th><th className={`${T.th} ${T.n}`}>Target</th>
              <th className={`${T.th} ${T.n}`}>{x.prev_label ?? "Previous"}</th><th className={`${T.th} pr-5`}>This week</th>
            </tr></thead>
            <tbody>
              {x.reps.map((r) => {
                const on = open === r.key;
                return (
                  <Fragment key={r.key}>
                    <tr id={`lppc-${r.key}`} className="scroll-mt-24 cursor-pointer hover:bg-panel-2" onClick={() => setOpen(on ? null : r.key)} aria-expanded={on}>
                      <td className={`${T.td} pl-5`}>
                        <div className="flex items-center gap-2 font-medium">
                          {on ? <ChevronDown className="size-4 text-muted" /> : <ChevronRight className="size-4 text-muted" />}
                          <span className="size-2 shrink-0 rounded-full" style={{ background: subColor(d, r.subregion) }} />
                          <span className="whitespace-nowrap">{r.rep}</span>
                          {repair[r.key]?.flagged && <Chip tone="act">Needs repair</Chip>}
                        </div>
                      </td>
                      {statCell(r.today)}
                      <td className={`${T.td} ${T.n} text-muted`}>{r.target ?? "—"}</td>
                      <td className={`${T.td} ${T.n}`}><span className={toneClass(tone(r.prev.lppc, bench))}>{F.dec1(r.prev.lppc)}</span></td>
                      <td className={`${T.td} pr-5`}><WeekBars week={r.week} bench={bench} /></td>
                    </tr>
                    {on && (
                      <tr><td colSpan={8} className="border-b border-line bg-panel-2/50 px-5 py-4">
                        <div className="flex flex-col gap-4">
                          {repair[r.key] && <RepairPanel key={`${r.key}-${x.day}`} plan={repair[r.key]} rep={r.rep} repKey={r.key} day={x.day} dayLabel={x.day_label} prevLabel={x.prev_label} />}
                          <div>
                            <h4 className="mb-2 text-[12px] font-semibold uppercase tracking-wide text-muted">One-line orders, {x.day_label}</h4>
                            <OneLinerList list={r.one_liners} label={isToday ? "so far today" : `on ${x.day_label}`} />
                          </div>
                          {x.prev_label && (
                            <div>
                              <h4 className="mb-2 text-[12px] font-semibold uppercase tracking-wide text-muted">One-line orders, {x.prev_label}</h4>
                              <OneLinerList list={r.one_liners_prev} label={`on ${x.prev_label}`} />
                            </div>
                          )}
                        </div>
                      </td></tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>

      <Card title="LPPC repair tracker" note={`Reps whose plan was saved on ${x.prev_label ?? "the previous day"}: what they committed to, and whether ${x.day_label} moved. A call only counts if the numbers move.`}
        className="p-0 [&>div:first-child]:px-5 [&>div:first-child]:pt-5">
        <div className="px-5 pb-5"><RepairTracker plans={repair} reps={x.reps} prevLabel={x.prev_label} dayLabel={x.day_label} /></div>
      </Card>

      <Card title={<span className="flex items-center gap-2"><MessageSquareText className="size-4 text-accent" />Morning messages</span>}
        note={`One WhatsApp message per rep, listing their one-line orders from ${srcLabel} and the line to offer each outlet next time. Copy and send to each rep.`}
        right={
          <div className="flex flex-wrap items-center gap-2">
            {x.prev_day && <Segmented label="Orders from" value={source} onChange={(v) => setSrc(v)} options={[["prev", x.prev_label ?? "Previous"], ["day", x.day_label]]} />}
            {messages.length > 0 && <CopyBtn text={messages.map((m) => `*${m.rep}*\n${m.text}`).join("\n\n— — —\n\n")} label="Copy all" />}
          </div>
        }>
        {messages.length ? (
          <ul className="grid gap-3 lg:grid-cols-2">
            {messages.map((m) => (
              <li key={m.key} className="flex flex-col gap-2 rounded-xl border border-line bg-panel-2 p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium">{m.rep}</span>
                  <span className="flex items-center gap-2">
                    <span className={clsx("text-[12px]", m.one_liners ? "t-watch" : "t-good")}>{m.one_liners ? `${m.one_liners} one-line ${m.one_liners === 1 ? "order" : "orders"}` : "No one-line orders"}</span>
                    <CopyBtn text={m.text} />
                  </span>
                </div>
                <p className="whitespace-pre-wrap text-[13px] leading-relaxed text-ink/90">{m.text}</p>
              </li>
            ))}
          </ul>
        ) : <p className="text-[13px] text-muted">No orders on {srcLabel} yet{source === "day" && x.prev_day ? `. Switch to ${x.prev_label} for this morning's messages.` : "."}</p>}
      </Card>
    </>
  );
}
