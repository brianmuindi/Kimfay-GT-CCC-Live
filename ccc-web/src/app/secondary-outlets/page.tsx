"use client";

import { useMemo, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { Area, AreaChart, Bar, BarChart, CartesianGrid, ReferenceDot, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { ArrowDownRight, ArrowUpRight, Check, Copy, Download, FileSpreadsheet, Loader2, Search, Store } from "lucide-react";
import clsx from "clsx";
import { api, type KeyLost, type KeyOutlet, type KeyOutletsData, type KeyStatus, type KeyTask, type KeyTrend } from "@/lib/api";
import { useApp, useDashboard, subColor } from "@/lib/state";
import { downloadAllRegions, downloadRegion } from "@/lib/export-8020";
import { MonthView } from "./month-view";
import { F, type Tone } from "@/lib/format";
import { Card, Chip, Empty, Kpi, LoadingPage, PageHead, Segmented, T, input } from "@/components/ui";

const STATUS_TONE: Record<KeyStatus, Tone> = { Lapsing: "act", Missed: "act", "Due today": "watch", "Due this week": "none", "Bought today": "good", "On track": "none" };
const STATUSES: KeyStatus[] = ["Lapsing", "Missed", "Due today", "Due this week", "Bought today", "On track"];
const TREND_TONE: Record<KeyTrend, Tone> = { Growing: "good", Steady: "none", Declining: "watch", Dropping: "act", New: "none" };
const TRENDS: KeyTrend[] = ["Growing", "Steady", "Declining", "Dropping", "New"];
const dShort = (d: string) => new Date(`${d}T00:00`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
const dDay = (d: string) => new Date(`${d}T00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
const tipStyle = { background: "var(--panel)", border: "1px solid var(--line)", borderRadius: 10, fontSize: 12, boxShadow: "0 8px 24px rgba(0,0,0,.12)" };
const signed = (v: number | null | undefined) => (v == null ? "—" : `${v > 0 ? "+" : v < 0 ? "−" : ""}${Math.round(Math.abs(v) * 100)}%`);

function CopyBtn({ text, label = "Copy message" }: { text: string; label?: string }) {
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

/** Excel downloads: the all-regions summary, and one workbook per region the user can see. */
function Downloads({ day, regions }: { day: string; regions: string[] }) {
  const { toast } = useApp();
  const [busy, setBusy] = useState<string | null>(null);
  const run = async (key: string, job: () => Promise<void>) => {
    setBusy(key);
    try { await job(); } catch (e) { toast(`Download failed: ${(e as Error).message}`); } finally { setBusy(null); }
  };
  const btn = "inline-flex items-center gap-1.5 rounded-lg border border-line bg-panel px-3 py-1.5 text-[12.5px] font-medium hover:bg-panel-2 disabled:opacity-50";
  return (
    <Card title="Download for the teams" note="Excel workbooks on the outlets giving 80% of sales, productivity first: each rep's top outlets of last month, which have bought this month, which are overdue by their usual rhythm and which are due later (the action list, with space for follow-up), every outlet's status and each rep's WhatsApp message. Sheets marked 'Cycle' then break it down by order cycle. The summary compares all regions and reps, with highlights.">
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" disabled={!!busy} className={clsx(btn, "border-accent text-accent")}
          onClick={() => run("all", async () => { const s = await api.keyOutletsSummary(day); if (!s.regions.length) throw new Error("no regions with orders"); await downloadAllRegions(s.day, s.regions); })}>
          {busy === "all" ? <Loader2 className="size-3.5 animate-spin" /> : <FileSpreadsheet className="size-3.5" />}All regions summary
        </button>
        <span className="mx-1 hidden h-5 w-px bg-line sm:block" />
        {regions.map((r) => (
          <button key={r} type="button" disabled={!!busy} className={btn}
            onClick={() => run(r, async () => { const x = await api.keyOutlets({ area: "region", day, region: r }); if (x.empty) throw new Error(`no orders loaded for ${r}`); await downloadRegion(x, r); })}>
            {busy === r ? <Loader2 className="size-3.5 animate-spin" /> : <Download className="size-3.5" />}{r}
          </button>
        ))}
      </div>
    </Card>
  );
}

/** Eight weekly bars, oldest first; the latest week is darker. Hover a bar for its value. */
function Spark({ weeks, from }: { weeks: number[]; from: string }) {
  const max = Math.max(...weeks, 1);
  const end = new Date(`${from}T00:00`);
  return (
    <svg width={8 * 9} height={26} role="img" aria-label={`Weekly sales, last 8 weeks: ${weeks.map((w) => F.short(w)).join(", ")}`}>
      {weeks.map((w, i) => {
        const h = w > 0 ? Math.max(2, (w / max) * 24) : 1;
        const wkEnd = new Date(end.getTime() - (weeks.length - 1 - i) * 7 * 864e5); // weeks are oldest first, the last one ends today
        return (
          <g key={i}>
            <rect x={i * 9} y={0} width={8} height={26} fill="transparent"><title>{`Week to ${wkEnd.toLocaleDateString("en-GB", { day: "numeric", month: "short" })}: ${F.kes(w)}`}</title></rect>
            <rect x={i * 9 + 1} y={26 - h} width={6} height={h} rx={1.5} fill={w > 0 ? (i === 7 ? "var(--s1)" : "color-mix(in srgb, var(--s1) 55%, transparent)") : "var(--grid)"} pointerEvents="none" />
          </g>
        );
      })}
    </svg>
  );
}

function Trend({ k }: { k: Pick<KeyOutlet, "trend" | "change"> }) {
  if (!k.trend) return <span className="text-muted">—</span>;
  return (
    <span className="inline-flex flex-col items-end gap-0.5">
      <Chip tone={TREND_TONE[k.trend]}>{k.trend}</Chip>
      {k.change != null && <span className={clsx("num text-[12px]", k.change >= 0.2 ? "t-good" : k.change <= -0.2 ? "t-act" : "text-muted")}>{signed(k.change)}</span>}
    </span>
  );
}

/** Pareto curve: share of sales against share of outlets, with the 50 / 80 / 95% points marked. */
function ParetoChart({ x }: { x: KeyOutletsData }) {
  const marks = x.concentration.marks;
  return (
    <div>
      <ResponsiveContainer width="100%" height={260}>
        <AreaChart data={x.concentration.curve} margin={{ top: 12, right: 16, bottom: 4, left: -8 }}>
          <CartesianGrid vertical={false} />
          <XAxis type="number" dataKey="x" domain={[0, 1]} ticks={[0, 0.2, 0.4, 0.6, 0.8, 1]} tickFormatter={(v) => `${Math.round(v * 100)}%`} tickLine={false} axisLine={false}
            label={{ value: "Share of buying outlets, biggest first", position: "insideBottom", offset: -2, fontSize: 11, fill: "var(--muted)" }} height={36} />
          <YAxis type="number" domain={[0, 1]} ticks={[0, 0.25, 0.5, 0.75, 1]} tickFormatter={(v) => `${Math.round(v * 100)}%`} tickLine={false} axisLine={false} width={44} />
          <ReferenceLine segment={[{ x: 0, y: 0 }, { x: 1, y: 1 }]} stroke="var(--pace)" strokeDasharray="5 5" strokeWidth={1} />
          <Tooltip contentStyle={tipStyle} cursor={{ stroke: "var(--pace)", strokeDasharray: "3 3" }}
            labelFormatter={() => ""} formatter={(v: number, _n, p) => [`${Math.round((p.payload as { x: number }).x * 100)}% of outlets make ${Math.round(v * 100)}% of sales`, ""]} separator="" />
          <Area type="monotone" dataKey="y" stroke="var(--s1)" strokeWidth={2} fill="var(--s1)" fillOpacity={0.12} isAnimationActive={false} activeDot={{ r: 4 }} />
          {marks.map((m) => (
            <ReferenceDot key={m.share} x={m.outlet_share} y={m.share} r={5} fill="var(--s1)" stroke="var(--panel)" strokeWidth={2}
              label={{ value: `${F.pct0(m.outlet_share)} → ${F.pct0(m.share)}`, position: m.share >= 0.95 ? "bottom" : "right", fontSize: 11, fill: "var(--ink)", offset: 8 }} />
          ))}
        </AreaChart>
      </ResponsiveContainer>
      <ul className="mt-2 grid gap-1.5 text-[12.5px] sm:grid-cols-3">
        {marks.map((m) => (
          <li key={m.share} className="rounded-lg bg-panel-2 px-3 py-2">
            <b className="num text-[15px]">{F.int(m.outlets)}</b> outlets <span className="text-muted">({F.pct0(m.outlet_share)})</span>
            <div className="text-muted">make {F.pct0(m.share)} of the area&apos;s sales</div>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Weekly sales, today's secondary sales outlets vs every other outlet, stacked. */
function WeeklyChart({ x }: { x: KeyOutletsData }) {
  const rows = x.weekly.filter((w) => w.loaded).map((w) => ({ ...w, label: dDay(w.week_end) }));
  const last = rows[rows.length - 1];
  const share = last && last.key + last.other > 0 ? last.key / (last.key + last.other) : null;
  return (
    <div>
      <div className="mb-2 flex flex-wrap items-center gap-4 text-[12.5px] text-muted">
        <span className="inline-flex items-center gap-1.5"><span className="size-2.5 rounded-sm" style={{ background: "var(--s1)" }} />Today&apos;s secondary sales outlets</span>
        <span className="inline-flex items-center gap-1.5"><span className="size-2.5 rounded-sm" style={{ background: "var(--pace)" }} />Every other outlet</span>
        {share != null && <span className="ml-auto">Last week: secondary sales outlets were <b className="text-ink">{F.pct0(share)}</b> of sales</span>}
      </div>
      <ResponsiveContainer width="100%" height={248}>
        <BarChart data={rows} margin={{ top: 6, right: 8, bottom: 0, left: -8 }} barCategoryGap="22%">
          <CartesianGrid vertical={false} />
          <XAxis dataKey="label" tickLine={false} axisLine={false} tickFormatter={(v) => `to ${v}`} />
          <YAxis tickFormatter={(v) => F.short(v)} tickLine={false} axisLine={false} width={48} />
          <Tooltip contentStyle={tipStyle} cursor={{ fill: "var(--grid)", opacity: 0.5 }}
            labelFormatter={(_l, p) => (p?.[0] ? `${dDay((p[0].payload as { week_start: string }).week_start)} – ${dDay((p[0].payload as { week_end: string }).week_end)}` : "")}
            formatter={(v: number, n: string) => [F.kes(v), n === "key" ? "Secondary sales outlets" : "Other outlets"]} />
          <Bar dataKey="key" stackId="w" fill="var(--s1)" maxBarSize={44} isAnimationActive={false} stroke="var(--panel)" strokeWidth={1} />
          <Bar dataKey="other" stackId="w" fill="var(--pace)" radius={[4, 4, 0, 0]} maxBarSize={44} isAnimationActive={false} stroke="var(--panel)" strokeWidth={1} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

function MoverList({ title, note, rows, empty }: { title: string; note: string; rows: { id: string; name: string; sub: ReactNode; from: number; to: number }[]; empty: string }) {
  const max = Math.max(1, ...rows.map((r) => Math.max(r.from, r.to)));
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <div><div className="font-semibold">{title}</div><div className="text-[12px] text-muted">{note}</div></div>
      {rows.length ? (
        <ul className="flex flex-col gap-2">
          {rows.map((r) => {
            const up = r.to >= r.from;
            return (
              <li key={r.id} className="rounded-lg bg-panel-2 px-3 py-2">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="truncate font-medium">{r.name}</span>
                  <span className={clsx("num inline-flex shrink-0 items-center gap-0.5 text-[12.5px] font-medium", up ? "t-good" : "t-act")}>
                    {up ? <ArrowUpRight className="size-3.5" /> : <ArrowDownRight className="size-3.5" />}{F.kesk(Math.abs(r.to - r.from))}
                  </span>
                </div>
                <div className="truncate text-[12px] text-muted">{r.sub}</div>
                <div className="mt-1.5 flex flex-col gap-0.5" aria-hidden>
                  <div className="h-1.5 rounded-full" style={{ width: `${(r.from / max) * 100}%`, background: "var(--pace)" }} title={`Before: ${F.kes(r.from)}`} />
                  <div className="h-1.5 rounded-full" style={{ width: `${Math.max(0.5, (r.to / max) * 100)}%`, background: "var(--s1)" }} title={`Last 28 days: ${F.kes(r.to)}`} />
                </div>
                <div className="mt-0.5 text-[11.5px] text-muted">{F.kesk(r.from)} → {F.kesk(r.to)}</div>
              </li>
            );
          })}
        </ul>
      ) : <p className="rounded-lg bg-panel-2 px-3 py-4 text-center text-[12.5px] text-muted">{empty}</p>}
    </div>
  );
}

function TaskCard({ t, color, byId, lostById }: { t: KeyTask; color: string; byId: Map<string, KeyOutlet>; lostById: Map<string, KeyLost> }) {
  const [all, setAll] = useState(false);
  const items = t.items.map((id) => byId.get(id)).filter((k): k is KeyOutlet => !!k);
  const urgent = items.filter((k) => k.status === "Lapsing" || k.status === "Missed" || k.status === "Due today" || k.status === "Due this week" || k.trend === "Dropping");
  const list = all ? items : urgent.slice(0, 5);
  const lost = t.lost.map((id) => lostById.get(`${t.rep_key}|${id}`)).filter((l): l is KeyLost => !!l);
  return (
    <li className="flex flex-col gap-2 rounded-xl border border-line bg-panel-2 p-3.5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-2 font-semibold"><span className="size-2 shrink-0 rounded-full" style={{ background: color }} />{t.rep}</div>
          <div className="text-[12.5px] text-muted">{t.outlets} of {t.buying} outlets make 80% of sales · {F.kesk(t.rep_sales)}{t.change != null ? <>, rep sales <span className={t.change < 0 ? "t-act" : "t-good"}>{signed(t.change)}</span> vs before</> : null} · {t.subregion}</div>
        </div>
        <CopyBtn text={t.message} />
      </div>
      <div className="grid grid-cols-3 gap-2 text-[12px]">
        <div className="rounded-md bg-panel px-2 py-1.5"><div className="text-muted">Outlets for 80%</div><b className="num text-[13px]">{F.pct0(t.key_rate)}</b></div>
        <div className="rounded-md bg-panel px-2 py-1.5" title="Share of this rep's sales from their 5 biggest outlets: high = exposed if one stops"><div className="text-muted">Top 5 outlets</div><b className={clsx("num text-[13px]", (t.top5_share ?? 0) >= 0.5 && "t-watch")}>{F.pct0(t.top5_share)}</b></div>
        <div className="rounded-md bg-panel px-2 py-1.5"><div className="text-muted">Range upside</div><b className="num text-[13px]">{F.kesk(t.upside)}</b></div>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {t.lapsing > 0 && <Chip tone="act">{t.lapsing} lapsing</Chip>}
        {t.missed > 0 && <Chip tone="act">{t.missed} missed</Chip>}
        {t.due_today > 0 && <Chip tone="watch">{t.due_today} due today</Chip>}
        {t.due_soon > 0 && <Chip>{t.due_soon} due this week</Chip>}
        {t.declining > 0 && <Chip tone="watch">{t.declining} declining · {F.kesk(t.slipping)}</Chip>}
        {lost.length > 0 && <Chip tone="act">{lost.length} lost from the 80%</Chip>}
        {t.bought_today > 0 && <Chip tone="good">{t.bought_today} bought today</Chip>}
        {!urgent.length && !t.declining && <Chip tone="good">All on track</Chip>}
      </div>
      {list.length > 0 && (
        <ul className="flex flex-col gap-1 text-[13px]">
          {list.map((k) => (
            <li key={k.id} className="flex flex-wrap items-baseline gap-x-1.5">
              <b className="font-medium">{k.outlet}</b>
              <span className={clsx("text-[12px]", k.status === "Lapsing" || k.status === "Missed" ? "t-act" : k.status === "Due today" ? "t-watch" : "text-muted")}>
                {k.status === "Lapsing" ? `no order for ${k.since} days` : k.status === "Missed" ? `missed, expected ${dShort(k.next)}` : k.status === "Due today" ? "due today" : k.status === "Due this week" ? `due ${dShort(k.next)}` : k.status.toLowerCase()}
              </span>
              {k.trend && k.change != null && (k.trend === "Declining" || k.trend === "Dropping") && <span className="t-act text-[12px]">{signed(k.change)}</span>}
              <span className="text-[12px] text-muted">· {k.cycle_label}</span>
              {k.not_buying.length > 0 && <span className="text-[12px] text-accent">→ offer {k.not_buying.slice(0, 2).join(", ")}</span>}
            </li>
          ))}
        </ul>
      )}
      {items.length > list.length || all ? (
        <button type="button" onClick={() => setAll(!all)} className="w-fit text-[12.5px] font-medium text-accent hover:underline">{all ? "Show only what needs action" : `Show all ${items.length} secondary sales outlets`}</button>
      ) : null}
    </li>
  );
}

export default function KeyOutletsPage() {
  const { data: d } = useDashboard();
  const [area, setArea] = useState<"region" | "all">("region");
  const [view, setView] = useState<"cycle" | "month">("month");
  const [status, setStatus] = useState<KeyStatus | "">("");
  const [trend, setTrend] = useState<KeyTrend | "">("");
  const [segment, setSegment] = useState("");
  const [rep, setRep] = useState("");
  const [find, setFind] = useState("");
  const [lostAll, setLostAll] = useState(false);
  const q = useQuery({
    queryKey: ["key-outlets-v5", area, d?.day, d?.region, d?.subregion],
    queryFn: () => api.keyOutlets({ area, day: d?.day, region: d?.region, subregion: d?.subregion }),
    enabled: !!d && !d.empty, staleTime: 60_000,
  });
  const x = q.data;
  const byId = useMemo(() => new Map((x?.outlets ?? []).map((k) => [k.id, k])), [x]);
  const lostById = useMemo(() => new Map((x?.lost ?? []).map((k) => [`${k.rep_key}|${k.id}`, k])), [x]);
  const rows = useMemo(() => (x?.outlets ?? []).filter((k) => (!status || k.status === status) && (!trend || k.trend === trend)
    && (!segment || k.segment === segment) && (!rep || k.rep_key === rep)
    && (!find || `${k.outlet} ${k.id} ${k.route} ${k.rep} ${k.location}`.toLowerCase().includes(find.toLowerCase())))
    .sort((a, b) => (rep ? a.rep_rank - b.rep_rank : b.sales - a.sales)), [x, status, trend, segment, rep, find]);

  // an answer saved by an older version of this page lacks the newer fields: wait for the fresh one
  if (!d || q.isLoading || (x && !x.empty && (!x.trends || !x.risk || !x.concentration || x.basis !== "rep" || !x.month || x.month.totals.expected == null))) return <LoadingPage />;
  if (q.isError) return <Empty title="Could not load secondary sales outlets">{(q.error as Error).message}</Empty>;
  if (d.empty || !x || x.empty) return <Empty title="No orders loaded yet">Secondary sales outlets appear once order exports are uploaded.</Empty>;

  const all = area === "all";
  const period = `${dShort(x.from)} – ${dShort(x.day)}`;
  const before = x.trend_ready ? `${dDay(x.prev_from)}–${dDay(x.prev_to)}${x.prev_scaled ? ` (${x.prev_days} days, scaled to 28)` : ""}` : null;
  const overdue = x.status.Lapsing + x.status.Missed;
  const declining = x.trends.Declining + x.trends.Dropping;
  const totalChange = x.prev_total_sales ? (x.total_sales - x.prev_total_sales) / x.prev_total_sales : null;
  const growers = [...x.outlets].filter((k) => k.prev_sales != null && k.prev_sales > 0 && k.sales > k.prev_sales).sort((a, b) => (b.sales - (b.prev_sales ?? 0)) - (a.sales - (a.prev_sales ?? 0))).slice(0, 6);
  const fallers = [...x.outlets].filter((k) => k.prev_sales != null && k.sales < k.prev_sales).sort((a, b) => (a.sales - (a.prev_sales ?? 0)) - (b.sales - (b.prev_sales ?? 0))).slice(0, 6);
  const segments = x.segments.map((s) => s.segment);

  return (
    <>
      <PageHead title="Secondary sales outlets (80/20)"
        sub={<>{x.area}, {period}. Each rep&apos;s own 80/20: their outlets ranked by what they sold there until they make 80% of that rep&apos;s sales.
          {" "}Across {x.reps_count} reps that is <b className="text-ink">{x.key_count} of {F.int(x.outlets_buying)} buying outlets ({F.pct0(x.key_share_of_outlets)})</b>, carrying {F.kesk(x.key_sales)} of {F.kesk(x.total_sales)} ({F.pct0(x.total_sales ? x.key_sales / x.total_sales : null)}).
          {totalChange != null && <> Sales across all outlets are <b className={totalChange < 0 ? "t-act" : "t-good"}>{signed(totalChange)}</b> on {before}.</>}</>}
        right={<div className="flex flex-wrap items-center gap-2">
          <Segmented label="View" value={view} onChange={setView} options={[["month", "Productivity"], ["cycle", "Order cycle"]]} />
          <Segmented label="Area" value={area} onChange={setArea} options={[["region", d.subregion || d.region], ["all", "All regions"]]} />
        </div>} />

      <Downloads day={x.day} regions={Object.keys(d.regions).sort()} />

      {view === "month" ? <MonthView m={x.month} d={d} all={all} /> : (<>

      <div className="grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-3 xl:grid-cols-6">
        <Kpi label="Secondary sales outlets" value={x.key_count} icon={<Store className="size-4" />} sub={<>Making 80% of sales across {x.reps_count} reps</>} />
        <Kpi label="Overdue" value={overdue} tone={overdue ? "act" : "good"} sub={<>{x.status.Lapsing} lapsing, {x.status.Missed} missed · usual orders worth {F.kesk(x.risk.overdue_orders)}</>} />
        <Kpi label="Declining" value={x.trend_ready ? declining : "—"} tone={declining ? "watch" : "none"} sub={x.trend_ready ? <>Down 20%+ on {before?.split(" (")[0]} · {F.kesk(x.risk.slipping)} less</> : "Needs 14 more days of orders"} />
        <Kpi label="Lost from the 80%" value={x.trend_ready ? x.lost_count : "—"} tone={x.lost_count ? "act" : "none"} sub={x.trend_ready ? <>In a rep&apos;s 80% before, not now · {F.kesk(x.risk.lost_sales)} less</> : "Needs the previous 4 weeks"} />
        <Kpi label="Range upside" value={F.kesk(x.risk.upside)} sub="Core lines secondary sales outlets don't take yet, valued at similar outlets that do" />
        <Kpi label="Duplicate IDs" value={x.risk.duplicates} tone={x.risk.duplicates ? "watch" : "none"} sub="Secondary sales outlets that also exist under another customer ID" />
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        <Card title="How concentrated the area is" note="Every outlet in the area that bought in the last 28 days, biggest first, whichever rep sold to it. The steeper the curve, the more a few outlets carry the area. The dashed line is every outlet buying the same. Each rep&apos;s own split is in the table below.">
          <ParetoChart x={x} />
        </Card>
        <Card title="Weekly sales: secondary sales outlets vs the rest" note="Today's secondary sales outlets traced back week by week. If their bar shrinks while the rest holds, the 80% is weakening.">
          <WeeklyChart x={x} />
        </Card>
      </div>

      <Card title="Each rep's 80/20" note="Every rep's outlets ranked by what that rep sold there. 'Outlets for 80%' is how much of the rep's book it takes to make 80% of their sales: low means a few shops carry the rep. Pick a rep to filter the lists below."
        className="p-0 [&>div:first-child]:px-5 [&>div:first-child]:pt-5">
        <div className="overflow-auto">
          <table className={T.table}>
            <thead><tr>
              <th className={`${T.th} pl-5`}>Rep</th><th className={`${T.th} ${T.n}`}>Sales (28d)</th><th className={`${T.th} ${T.n}`}>vs before</th>
              <th className={`${T.th} ${T.n}`}>Outlets buying</th><th className={T.th}>Outlets for 80%</th>
              <th className={`${T.th} ${T.n}`}>Top 5 share</th><th className={`${T.th} ${T.n}`}>Overdue</th><th className={`${T.th} ${T.n}`}>Declining</th>
              <th className={`${T.th} ${T.n}`}>Lost</th><th className={`${T.th} ${T.n} pr-5`}>Range upside</th>
            </tr></thead>
            <tbody>
              {[...x.tasks].sort((a, b) => b.rep_sales - a.rep_sales).map((t) => (
                <tr key={t.rep_key} className={clsx(rep === t.rep_key && "bg-accent-soft")}>
                  <td className={`${T.td} pl-5`}>
                    <button type="button" onClick={() => setRep(rep === t.rep_key ? "" : t.rep_key)} className="inline-flex items-center gap-1.5 whitespace-nowrap font-medium hover:underline">
                      <span className="size-2 shrink-0 rounded-full" style={{ background: subColor(d, t.subregion) }} />{t.rep}
                    </button>
                    {all && <div className="text-[12px] text-muted">{t.subregion}</div>}
                  </td>
                  <td className={`${T.td} ${T.n}`}>{F.kesk(t.rep_sales)}</td>
                  <td className={clsx(T.td, T.n, t.change != null && (t.change < -0.1 ? "t-act" : t.change > 0.1 ? "t-good" : ""))}>{signed(t.change)}</td>
                  <td className={`${T.td} ${T.n}`}>{F.int(t.buying)}</td>
                  <td className={`${T.td} min-w-[150px]`}>
                    <div className="flex items-center gap-2" title={`${t.outlets} of ${t.buying} outlets make 80% of ${t.rep}'s sales`}>
                      <div className="h-2 flex-1 rounded-full bg-grid"><div className="h-2 rounded-full" style={{ width: `${(t.key_rate ?? 0) * 100}%`, background: "var(--s1)" }} /></div>
                      <span className="num w-[70px] text-right text-[12px]">{t.outlets} · {F.pct0(t.key_rate)}</span>
                    </div>
                  </td>
                  <td className={clsx(T.td, T.n, (t.top5_share ?? 0) >= 0.5 && "t-watch")}>{F.pct0(t.top5_share)}</td>
                  <td className={clsx(T.td, T.n, t.lapsing + t.missed > 0 && "t-act")}>{t.lapsing + t.missed}</td>
                  <td className={clsx(T.td, T.n, t.declining > 0 && "t-watch")}>{t.declining}</td>
                  <td className={clsx(T.td, T.n, t.lost.length > 0 && "t-act")}>{t.lost.length}</td>
                  <td className={`${T.td} ${T.n} pr-5`}>{F.kesk(t.upside)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <Card title="Where the 80% is moving" note={before ? `Last 28 days against ${before}.` : "Trends appear once the 4 weeks before this window are loaded."}>
        {x.trend_ready ? (
          <>
            <div className="mb-3 flex flex-wrap gap-1.5">
              {TRENDS.map((t) => <Chip key={t} tone={TREND_TONE[t]}>{x.trends[t]} {t.toLowerCase()}</Chip>)}
            </div>
            <div className="grid gap-4 lg:grid-cols-3">
              <MoverList title="Growing most" note="Biggest gains among secondary sales outlets" empty="No secondary sales outlet grew."
                rows={growers.map((k) => ({ id: k.id, name: k.outlet, sub: <>{k.rep} · {k.segment}</>, from: k.prev_sales ?? 0, to: k.sales }))} />
              <MoverList title="Dropping most" note="Biggest falls among secondary sales outlets: call these first" empty="No secondary sales outlet is buying less."
                rows={fallers.map((k) => ({ id: k.id, name: k.outlet, sub: <>{k.rep} · last bought {dDay(k.last)}</>, from: k.prev_sales ?? 0, to: k.sales }))} />
              <MoverList title="Lost from the 80%" note={`${x.lost_count} outlets were in a rep's 80% before and aren't now`} empty="No secondary sales outlet dropped out."
                rows={x.lost.slice(0, 6).map((l) => ({ id: `${l.rep_key}|${l.id}`, name: l.outlet, sub: <>{l.rep} · {l.status.toLowerCase()}{l.last ? `, last ${dDay(l.last)}` : ""}{l.duplicate ? " · has another ID" : ""}</>, from: l.prev_sales, to: l.sales }))} />
            </div>
            {x.lost_count > 6 && (
              <div className="mt-3">
                <button type="button" onClick={() => setLostAll(!lostAll)} className="text-[12.5px] font-medium text-accent hover:underline">{lostAll ? "Hide the full lost list" : `Show all ${x.lost_count} lost outlets`}</button>
                {lostAll && (
                  <div className="mt-2 max-h-[50vh] overflow-auto rounded-lg border border-line">
                    <table className={T.table}>
                      <thead><tr><th className={`${T.th} pl-4`}>Outlet</th><th className={T.th}>Rep</th><th className={T.th}>Status</th><th className={`${T.th} ${T.n}`}>Before</th><th className={`${T.th} ${T.n}`}>Last 28 days</th><th className={`${T.th} pr-4`}>Last order</th></tr></thead>
                      <tbody>
                        {x.lost.map((l) => (
                          <tr key={`${l.rep_key}|${l.id}`}>
                            <td className={`${T.td} pl-4`}><div className="font-medium">{l.outlet}</div><div className="text-[12px] text-muted">{l.id} · {l.segment} · {l.location}{l.duplicate ? ` · also ID ${l.duplicate.ids.join(", ")}` : ""}</div></td>
                            <td className={T.td}>{l.rep}{l.other_reps.length > 0 && <div className="text-[12px] text-muted">now also {l.other_reps.join(", ")}</div>}{all && <div className="text-[12px] text-muted">{l.subregion}</div>}</td>
                            <td className={T.td}><Chip tone={l.status === "Stopped buying" ? "act" : "watch"}>{l.status}</Chip></td>
                            <td className={`${T.td} ${T.n}`}>{F.kesk(l.prev_sales)}</td>
                            <td className={`${T.td} ${T.n}`}>{F.kesk(l.sales)}</td>
                            <td className={`${T.td} pr-4 whitespace-nowrap`}>{l.last ? dShort(l.last) : "—"}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}
          </>
        ) : <p className="text-[13px] text-muted">Upload order exports going back 8 weeks to see which secondary sales outlets are growing, slipping or lost.</p>}
      </Card>

      <Card title="By outlet type" note="How each customer category contributes. 'Share in 80%' is the share of its buying outlets that are in a rep's 80%; a low rate with high sales means a few big outlets carry it."
        className="p-0 [&>div:first-child]:px-5 [&>div:first-child]:pt-5">
        <div className="overflow-auto">
          <table className={T.table}>
            <thead><tr>
              <th className={`${T.th} pl-5`}>Outlet type</th><th className={`${T.th} ${T.n}`}>Buying</th><th className={`${T.th} ${T.n}`}>In 80%</th><th className={`${T.th} ${T.n}`}>Share in 80%</th>
              <th className={`${T.th} ${T.n}`}>Sales</th><th className={T.th}>Share of sales</th><th className={`${T.th} ${T.n}`}>Avg per outlet in 80%</th><th className={`${T.th} ${T.n} pr-5`}>vs before</th>
            </tr></thead>
            <tbody>
              {x.segments.map((s) => (
                <tr key={s.segment}>
                  <td className={`${T.td} pl-5 font-medium`}><button type="button" className="hover:underline" onClick={() => setSegment(segment === s.segment ? "" : s.segment)}>{s.segment}</button></td>
                  <td className={`${T.td} ${T.n}`}>{F.int(s.outlets)}</td><td className={`${T.td} ${T.n}`}>{F.int(s.key)}</td><td className={`${T.td} ${T.n}`}>{F.pct0(s.key_rate)}</td>
                  <td className={`${T.td} ${T.n}`}>{F.kesk(s.sales)}</td>
                  <td className={`${T.td} min-w-[140px]`}>
                    <div className="flex items-center gap-2"><div className="h-2 flex-1 rounded-full bg-grid"><div className="h-2 rounded-full" style={{ width: `${s.share * 100}%`, background: "var(--s1)" }} /></div><span className="num w-10 text-right text-[12px]">{F.pct0(s.share)}</span></div>
                  </td>
                  <td className={`${T.td} ${T.n}`}>{F.kesk(s.avg_key_sales)}</td>
                  <td className={clsx(T.td, T.n, "pr-5", s.change != null && (s.change < -0.1 ? "t-act" : s.change > 0.1 ? "t-good" : ""))}>{signed(s.change)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <Card title="Tasks per rep" note="Each rep's secondary sales outlets: lapsing and missed first, then due, then dropping, with their usual rhythm and what to offer. 'Top 5 outlets' shows how much of the rep's business hangs on five shops. Copy the message and send it to the rep.">
        <ul className="grid gap-3 lg:grid-cols-2">
          {x.tasks.map((t) => <TaskCard key={t.rep_key} t={t} color={subColor(d, t.subregion)} byId={byId} lostById={lostById} />)}
        </ul>
      </Card>

      <Card title="Every secondary sales outlet" note="Every rep&apos;s secondary sales outlets together, biggest first; pick a rep to see their list in their own order. Rep rank = the outlet&apos;s place in that rep&apos;s outlets. Rhythm is the outlet's own median days between orders over the last 13 weeks (or the route cycle when it has ordered fewer than 3 times). Lapsing = two full cycles with no order. Upside = what the missing core lines sell for at similar secondary sales outlets."
        className="p-0 [&>div:first-child]:px-5 [&>div:first-child]:pt-5"
        right={
          <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
            <select className={`${input} w-full sm:w-auto`} value={rep} onChange={(e) => setRep(e.target.value)} aria-label="Rep">
              <option value="">All reps</option>{x.tasks.map((t) => <option key={t.rep_key} value={t.rep_key}>{t.rep}</option>)}
            </select>
            <select className={`${input} w-full sm:w-auto`} value={segment} onChange={(e) => setSegment(e.target.value)} aria-label="Outlet type">
              <option value="">All outlet types</option>{segments.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
            <label className="relative w-full sm:w-auto">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted" />
              <input className={`${input} w-full pl-8 sm:w-52`} placeholder="Find an outlet or ID" value={find} onChange={(e) => setFind(e.target.value)} />
            </label>
          </div>
        }>
        <div className="flex flex-col gap-2 px-5 pb-3">
          <div className="flex flex-wrap gap-1.5">
            {([["", `All ${x.key_count}`], ...STATUSES.map((st) => [st, `${st} ${x.status[st]}`])] as [KeyStatus | "", string][]).map(([v, l]) => (
              <button key={v || "all"} type="button" onClick={() => setStatus(v)} aria-pressed={status === v}
                className={clsx("rounded-full px-3 py-1 text-[12.5px] font-medium ring-1", status === v ? "bg-accent text-white ring-accent" : "bg-panel text-muted ring-line hover:text-ink")}>{l}</button>
            ))}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {x.trend_ready && ([["", "Any trend"], ...TRENDS.map((t) => [t, `${t} ${x.trends[t]}`])] as [KeyTrend | "", string][]).map(([v, l]) => (
              <button key={v || "anytrend"} type="button" onClick={() => setTrend(v)} aria-pressed={trend === v}
                className={clsx("rounded-full px-3 py-1 text-[12.5px] font-medium ring-1", trend === v ? "bg-ink text-panel ring-ink" : "bg-panel text-muted ring-line hover:text-ink")}>{l}</button>
            ))}
          </div>
        </div>
        <div className="max-h-[75vh] overflow-auto">
          <table className={T.table}>
            <thead><tr>
              <th className={`${T.th} pl-5`}>Rep rank</th><th className={T.th}>Outlet</th><th className={T.th}>Rep</th><th className={`${T.th} ${T.n}`}>Sales (28d)</th>
              <th className={T.th}>8 weeks</th><th className={`${T.th} ${T.n}`}>Trend</th><th className={T.th}>Rhythm</th><th className={T.th}>Status</th>
              <th className={`${T.th} pr-5`}>Buys / offer</th>
            </tr></thead>
            <tbody>
              {rows.map((k) => (
                <tr key={k.id}>
                  <td className={`${T.td} pl-5 num text-muted`} title={`#${k.rep_rank} in ${k.rep}'s outlets`}>#{k.rep_rank}</td>
                  <td className={T.td}>
                    <div className="font-medium">{k.outlet}</div>
                    <div className="max-w-[240px] truncate text-[12px] text-muted">{k.id} · {k.segment}{k.location ? ` · ${k.location}` : ""}</div>
                    {k.duplicate && <div className="t-watch text-[12px]">also ID {k.duplicate.ids.join(", ")}{k.duplicate.keep !== k.id ? ` (keep ${k.duplicate.keep})` : ""}</div>}
                  </td>
                  <td className={T.td}>
                    <div className="flex items-center gap-1.5 whitespace-nowrap"><span className="size-2 shrink-0 rounded-full" style={{ background: subColor(d, k.subregion) }} />{k.rep}</div>
                    {k.other_reps.length > 0 && <div className="text-[12px] text-muted">also {k.other_reps.join(", ")}</div>}
                    {all && <div className="text-[12px] text-muted">{k.subregion}</div>}
                  </td>
                  <td className={`${T.td} ${T.n}`}><div>{F.kesk(k.sales)}</div><div className="text-[12px] text-muted">{F.pct(k.rep_share)} of rep · {k.orders}× {F.kesk(k.avg_order)}</div>{k.key_for > 1 && <div className="text-[12px] text-accent">key for {k.key_for} reps</div>}</td>
                  <td className={T.td}><Spark weeks={k.weeks} from={x.day} /></td>
                  <td className={`${T.td} ${T.n}`}><Trend k={k} /></td>
                  <td className={`${T.td} text-[12.5px]`}>
                    <div className="whitespace-nowrap">{k.cycle_label}</div>
                    <div className="text-[12px] text-muted">{k.regularity != null ? `${k.regularity >= 0.6 ? "regular" : k.regularity >= 0.3 ? "fairly regular" : "irregular"} · ` : ""}{k.lines_per_order} lines/order</div>
                  </td>
                  <td className={`${T.td} whitespace-nowrap`}>
                    <Chip tone={STATUS_TONE[k.status]}>{k.status}</Chip>
                    <div className="mt-0.5 text-[12px] text-muted">{k.status === "Lapsing" ? `${k.since} days since last order` : k.status === "Bought today" ? "today" : `last ${dDay(k.last)} · next ${dDay(k.next)}`}</div>
                  </td>
                  <td className={`${T.td} pr-5 text-[12.5px]`}>
                    <div>{k.buys.slice(0, 3).map((b) => b.category).join(", ")}</div>
                    {k.not_buying.length > 0 && <div className="text-accent">offer {k.not_buying.join(", ")}{k.upside > 0 ? ` · ~${F.kesk(k.upside)}` : ""}</div>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!rows.length && <p className="px-5 py-6 text-center text-[13px] text-muted">No secondary sales outlet matches.</p>}
        </div>
      </Card>
      </>)}
    </>
  );
}
