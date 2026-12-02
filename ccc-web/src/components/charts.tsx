"use client";

import { useMemo, useState } from "react";
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { Dashboard, Rep } from "@/lib/api";
import { clock, F } from "@/lib/format";
import { subAreas, subColor } from "@/lib/state";

const ms = (day: string, hhmm: string) => new Date(`${day}T${hhmm.slice(0, 5)}:00`).getTime();
const hourTick = (v: number) => {
  const h = new Date(v).getHours();
  return `${h % 12 || 12}${h < 12 ? "am" : "pm"}`;
};
const tipStyle = { background: "var(--panel)", border: "1px solid var(--line)", borderRadius: 10, fontSize: 12, boxShadow: "0 8px 24px rgba(0,0,0,.12)" };

/** Share of daily target booked at each upload, per subregion and region, against the straight pace line. */
export function PaceChart({ d }: { d: Dashboard }) {
  const t0 = ms(d.day, d.settings.day_start), t1 = ms(d.day, d.settings.day_end);
  const names = [...subAreas(d).map((a) => a.area), ...(d.subregion && subAreas(d).length ? [] : [d.region])];
  const series = names.map((n) => ({
    name: n,
    color: n === d.region ? "var(--ink)" : subColor(d, n),
    data: [{ t: t0, pct: 0, sales: 0 }, ...d.timeline.map((row) => {
      const a = row.areas[n];
      return { t: new Date(row.time).getTime(), pct: a && a.target ? a.sales / a.target : 0, sales: a ? a.sales : 0 };
    })],
  }));
  const ymax = Math.max(1, ...series.flatMap((s) => s.data.map((p) => p.pct)));
  return (
    <ResponsiveContainer width="100%" height={280}>
      <LineChart margin={{ top: 10, right: 24, bottom: 0, left: -8 }}>
        <CartesianGrid vertical={false} />
        <XAxis type="number" dataKey="t" domain={[t0, t1]} ticks={Array.from({ length: Math.floor((t1 - t0) / 36e5) + 1 }, (_, i) => t0 + i * 36e5)} tickFormatter={hourTick} tickLine={false} axisLine={false} />
        <YAxis type="number" domain={[0, Math.ceil(ymax * 4) / 4]} tickFormatter={(v) => `${Math.round(v * 100)}%`} tickLine={false} axisLine={false} width={48} />
        {d.settings.checkpoints.map((c) => <ReferenceLine key={c.time} x={ms(d.day, c.time)} stroke="var(--grid)" strokeDasharray="3 3" label={{ value: clock(c.time), position: "insideTop", fontSize: 10, fill: "var(--muted)" }} />)}
        <ReferenceLine segment={[{ x: t0, y: 0 }, { x: t1, y: 1 }]} stroke="var(--pace)" strokeDasharray="6 5" strokeWidth={1.5} />
        <Tooltip contentStyle={tipStyle} labelFormatter={(v) => new Date(v as number).toLocaleTimeString("en-GB", { hour: "numeric", minute: "2-digit" })}
          formatter={(v: number, name: string) => [`${Math.round(v * 100)}% of target`, name]} />
        {series.map((s) => (
          <Line key={s.name} data={s.data} dataKey="pct" name={s.name} type="linear" stroke={s.color} strokeWidth={s.name === d.region ? 3 : 2.25}
            dot={{ r: 3.5, fill: s.color, strokeWidth: 0 }} activeDot={{ r: 5 }} isAnimationActive={false} />
        ))}
      </LineChart>
    </ResponsiveContainer>
  );
}

/** Sales booked in each hour, stacked by subregion. */
export function HourlyBars({ d }: { d: Dashboard }) {
  const subs = subAreas(d);
  const rows = d.hours.map((h) => {
    const row: Record<string, number | string> = { hour: `${h % 12 || 12}${h < 12 ? "am" : "pm"}` };
    subs.forEach((a) => { row[a.area] = a.hourly_sales.find((x) => x.hour === h)?.sales ?? 0; });
    return row;
  });
  return (
    <ResponsiveContainer width="100%" height={240}>
      <BarChart data={rows} margin={{ top: 6, right: 8, bottom: 0, left: -8 }}>
        <CartesianGrid vertical={false} />
        <XAxis dataKey="hour" tickLine={false} axisLine={false} />
        <YAxis tickFormatter={(v) => F.short(v)} tickLine={false} axisLine={false} width={48} />
        <Tooltip contentStyle={tipStyle} cursor={{ fill: "var(--grid)", opacity: 0.5 }} formatter={(v: number, n: string) => [F.kes(v), n]} />
        {subs.map((a, i) => (
          <Bar key={a.area} dataKey={a.area} stackId="s" fill={subColor(d, a.area)} radius={i === subs.length - 1 ? [4, 4, 0, 0] : 0} maxBarSize={36} isAnimationActive={false} />
        ))}
      </BarChart>
    </ResponsiveContainer>
  );
}

/** Each rep: sales so far, projected end of day (ghost), daily target (tick). */
export function Leaderboard({ d, reps, onPick }: { d: Dashboard; reps: Rep[]; onPick: (k: string) => void }) {
  const sorted = [...reps].sort((a, b) => b.sales - a.sales);
  const max = Math.max(1, ...sorted.map((r) => Math.max(r.sales, r.daily_target ?? 0, r.projected_sales ?? 0)));
  return (
    <ol className="flex flex-col gap-2.5">
      {sorted.map((r, i) => (
        <li key={r.key}>
          <button type="button" onClick={() => onPick(r.key)} className="group grid w-full grid-cols-[22px_minmax(110px,170px)_1fr_auto] items-center gap-3 rounded-lg px-1 py-1 text-left hover:bg-panel-2">
            <span className="num text-[13px] text-muted">{i + 1}</span>
            <span className="truncate text-[13px] font-medium">{r.rep}</span>
            <span className="relative h-5">
              <span className="absolute inset-y-1 left-0 rounded bg-grid" style={{ width: `${((r.projected_sales ?? r.sales) / max) * 100}%`, opacity: 0.9 }} title={`Projected ${F.kes(r.projected_sales)}`} />
              <span className="absolute inset-y-1 left-0 rounded" style={{ width: `${(r.sales / max) * 100}%`, background: subColor(d, r.subregion) }} />
              {r.daily_target ? <span className="absolute -inset-y-0 w-0.5 bg-ink" style={{ left: `${(r.daily_target / max) * 100}%` }} title={`Target ${F.kes(r.daily_target)}`} /> : null}
            </span>
            <span className="num w-[86px] text-right text-[14px] font-semibold">{F.kesk(r.sales)}</span>
          </button>
        </li>
      ))}
    </ol>
  );
}

/** Reps × hours: how much each rep sold in each hour of the day. */
export function Heatmap({ d, reps, onPick }: { d: Dashboard; reps: Rep[]; onPick: (k: string) => void }) {
  const max = Math.max(1, ...reps.flatMap((r) => r.hourly_sales.map((h) => h.sales)));
  const nowH = new Date(d.as_of).getHours();
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-separate border-spacing-1 text-[12px]">
        <thead>
          <tr>
            <th className="text-left font-medium text-muted">Rep</th>
            {d.hours.map((h) => <th key={h} className={`px-1 text-center font-medium ${h === nowH ? "text-ink" : "text-muted"}`}>{h % 12 || 12}{h < 12 ? "a" : "p"}</th>)}
            <th className="text-right font-medium text-muted">Total</th>
          </tr>
        </thead>
        <tbody>
          {reps.map((r) => (
            <tr key={r.key} className="cursor-pointer" onClick={() => onPick(r.key)}>
              <td className="whitespace-nowrap pr-2 font-medium">{r.rep}</td>
              {r.hourly_sales.map((h) => {
                const k = h.sales / max;
                return (
                  <td key={h.hour} title={`${r.rep}, ${h.hour % 12 || 12}${h.hour < 12 ? "am" : "pm"}: ${F.kes(h.sales)}`}
                    className="h-8 min-w-9 rounded-md text-center align-middle text-[10.5px] font-medium"
                    style={{ background: h.sales ? `color-mix(in srgb, ${subColor(d, r.subregion)} ${Math.round(15 + k * 80)}%, transparent)` : h.hour > nowH ? "transparent" : "var(--grid)",
                      color: k > 0.45 ? "white" : "var(--ink)", outline: h.hour > nowH ? "1px dashed var(--line)" : undefined }}>
                    {h.sales ? F.short(h.sales) : ""}
                  </td>
                );
              })}
              <td className="num whitespace-nowrap pl-2 text-right text-[13px] font-semibold">{F.kesk(r.sales)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** A rep's day on one line: first check-in, orders as dots sized by value, and the latest upload. */
export function RepStrip({ d, r, maxOrder }: { d: Dashboard; r: Rep; maxOrder: number }) {
  const t0 = ms(d.day, d.settings.day_start), t1 = ms(d.day, d.settings.day_end);
  const W = 300, H = 34;
  const x = (t: number) => 4 + ((t - t0) / (t1 - t0)) * (W - 8);
  const asOf = new Date(d.as_of).getTime();
  const color = subColor(d, r.subregion);
  const [hover, setHover] = useState<string | null>(null);
  const first = r.first_checkin ? ms(d.day, r.first_checkin) : null;
  return (
    <div className="relative">
      <svg viewBox={`0 0 ${W} ${H}`} className="block h-[34px] w-full min-w-[220px]" preserveAspectRatio="none" role="img" aria-label={`${r.rep}: ${r.orders} orders today`}>
        <rect x={4} y={15} width={W - 8} height={4} rx={2} fill="var(--grid)" />
        {first != null && <rect x={x(first)} y={15} width={Math.max(0, x(asOf) - x(first))} height={4} rx={2} fill={color} opacity={0.3} />}
        {d.settings.checkpoints.map((c) => <line key={c.time} x1={x(ms(d.day, c.time))} x2={x(ms(d.day, c.time))} y1={5} y2={29} stroke="var(--line)" />)}
        {first != null && <line x1={x(first)} x2={x(first)} y1={7} y2={27} stroke={color} strokeWidth={2} />}
        {r.orders_list.map((o) => (
          <circle key={o.id} cx={x(ms(d.day, o.time))} cy={17} r={2.5 + Math.sqrt(o.value / Math.max(1, maxOrder)) * 6.5} fill={color} stroke="var(--panel)" strokeWidth={1}
            onMouseEnter={() => setHover(`${clock(o.time)} · ${o.customer} · ${F.kes(o.value)}`)} onMouseLeave={() => setHover(null)} />
        ))}
        <line x1={x(asOf)} x2={x(asOf)} y1={2} y2={32} stroke="var(--ink)" strokeWidth={1.5} />
      </svg>
      {hover && <div className="pointer-events-none absolute -top-8 left-0 z-20 whitespace-nowrap rounded-md border border-line bg-panel px-2 py-1 text-[11.5px] shadow-lg">{hover}</div>}
    </div>
  );
}

/** Running total of a rep's orders against the pace line, with a dashed projection to the end of the day. */
export function SalesCurve({ d, r }: { d: Dashboard; r: Rep }) {
  const t0 = ms(d.day, d.settings.day_start), t1 = ms(d.day, d.settings.day_end);
  const asOf = new Date(d.as_of).getTime();
  const data = useMemo(() => {
    let cum = 0;
    const pts: { t: number; sales?: number; proj?: number; pace?: number }[] = [{ t: t0, sales: 0 }];
    r.orders_list.forEach((o) => { cum += o.value; pts.push({ t: ms(d.day, o.time), sales: cum }); });
    const last = Math.max(cum, r.sales);
    pts.push({ t: asOf, sales: last, proj: last });
    if (r.projected_sales != null) pts.push({ t: t1, proj: r.projected_sales });
    return pts;
  }, [d.day, r, t0, t1, asOf]);
  const target = r.daily_target ?? 0;
  const ymax = Math.max(target, r.projected_sales ?? 0, r.sales, 1);
  const color = subColor(d, r.subregion);
  return (
    <ResponsiveContainer width="100%" height={220}>
      <AreaChart data={data} margin={{ top: 10, right: 12, bottom: 0, left: -4 }}>
        <defs>
          <linearGradient id="curve" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0" stopColor={color} stopOpacity={0.3} />
            <stop offset="1" stopColor={color} stopOpacity={0} />
          </linearGradient>
        </defs>
        <CartesianGrid vertical={false} />
        <XAxis type="number" dataKey="t" domain={[t0, t1]} ticks={Array.from({ length: Math.floor((t1 - t0) / 72e5) + 1 }, (_, i) => t0 + i * 72e5)} tickFormatter={hourTick} tickLine={false} axisLine={false} />
        <YAxis domain={[0, Math.ceil((ymax * 1.08) / 10000) * 10000]} tickCount={5} tickFormatter={(v) => F.short(v)} tickLine={false} axisLine={false} width={52} />
        {target > 0 && <ReferenceLine segment={[{ x: t0, y: 0 }, { x: t1, y: target }]} stroke="var(--pace)" strokeDasharray="6 5" strokeWidth={1.5} />}
        {target > 0 && <ReferenceLine y={target} stroke="var(--pace)" label={{ value: "Target", position: "insideTopLeft", fontSize: 10, fill: "var(--muted)" }} />}
        <ReferenceLine x={asOf} stroke="var(--ink)" strokeDasharray="2 2" />
        <Tooltip contentStyle={tipStyle} labelFormatter={(v) => new Date(v as number).toLocaleTimeString("en-GB", { hour: "numeric", minute: "2-digit" })}
          formatter={(v: number, n: string) => [F.kes(v), n === "sales" ? "Booked" : "Projected"]} />
        <Area type="stepAfter" dataKey="sales" stroke={color} strokeWidth={2.25} fill="url(#curve)" connectNulls isAnimationActive={false} dot={false} />
        <Line type="linear" dataKey="proj" stroke={color} strokeDasharray="4 4" strokeWidth={1.75} dot={false} connectNulls isAnimationActive={false} />
      </AreaChart>
    </ResponsiveContainer>
  );
}

/** Small bar of one rep's sales by hour. */
export function RepHourly({ d, r }: { d: Dashboard; r: Rep }) {
  const rows = r.hourly_sales.map((h) => ({ hour: `${h.hour % 12 || 12}${h.hour < 12 ? "am" : "pm"}`, sales: h.sales }));
  return (
    <ResponsiveContainer width="100%" height={150}>
      <BarChart data={rows} margin={{ top: 4, right: 4, bottom: 0, left: -12 }}>
        <CartesianGrid vertical={false} />
        <XAxis dataKey="hour" tickLine={false} axisLine={false} />
        <YAxis tickFormatter={(v) => F.short(v)} tickLine={false} axisLine={false} width={40} />
        <Tooltip contentStyle={tipStyle} cursor={{ fill: "var(--grid)", opacity: 0.5 }} formatter={(v: number) => [F.kes(v), "Sales"]} />
        <Bar dataKey="sales" fill={subColor(d, r.subregion)} radius={[4, 4, 0, 0]} maxBarSize={28} isAnimationActive={false} />
      </BarChart>
    </ResponsiveContainer>
  );
}
