"use client";

import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Check, Combine, Copy, MapPin, Search } from "lucide-react";
import clsx from "clsx";
import { api, type DupGroup, type DupRep } from "@/lib/api";
import { useApp, useDashboard, subColor } from "@/lib/state";
import { F } from "@/lib/format";
import { Card, Chip, Empty, Kpi, LoadingPage, PageHead, Segmented, T, input } from "@/components/ui";

const dShort = (d: string) => new Date(`${d}T00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short" });

function CopyBtn({ text }: { text: string }) {
  const { toast } = useApp();
  const [done, setDone] = useState(false);
  return (
    <button type="button" onClick={async () => {
      try { await navigator.clipboard.writeText(text); setDone(true); setTimeout(() => setDone(false), 2000); }
      catch { toast("Copying is blocked in this browser. Select the text and copy it instead."); }
    }} className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-line bg-panel px-2.5 py-1 text-[12.5px] font-medium hover:bg-panel-2">
      {done ? <Check className="size-3.5 text-good" /> : <Copy className="size-3.5" />}{done ? "Copied" : "Copy message"}
    </button>
  );
}

function RepCard({ r, color, byGroup }: { r: DupRep; color: string; byGroup: Map<number, DupGroup> }) {
  const groups = r.items.map((n) => byGroup.get(n)).filter((g): g is DupGroup => !!g);
  return (
    <li className="flex flex-col gap-2 rounded-xl border border-line bg-panel-2 p-3.5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-2 font-semibold"><span className="size-2 shrink-0 rounded-full" style={{ background: color }} />{r.rep}</div>
          <div className="text-[12.5px] text-muted">{r.groups} {r.groups === 1 ? "outlet" : "outlets"} under {r.groups + r.extra_ids} IDs · {r.extra_ids} extra to close · {r.subregion}</div>
        </div>
        <CopyBtn text={r.message} />
      </div>
      <ul className="flex flex-col gap-1 text-[13px]">
        {groups.slice(0, 6).map((g) => (
          <li key={g.group} className="flex flex-wrap items-baseline gap-x-1.5">
            <b className="font-medium">{g.members[0].name}</b>
            <span className="text-[12px] text-muted">keep {g.keep}, close {g.members.slice(1).map((m) => m.id).join(", ")}</span>
            {g.level === "Possible" && <span className="t-watch text-[12px]">confirm</span>}
          </li>
        ))}
        {groups.length > 6 && <li className="text-[12px] text-muted">…and {groups.length - 6} more</li>}
      </ul>
    </li>
  );
}

export default function DuplicateOutletsPage() {
  const { data: d } = useDashboard();
  const [area, setArea] = useState<"region" | "all">("region");
  const [level, setLevel] = useState<"" | "Confirmed" | "Possible">("");
  const [find, setFind] = useState("");
  const q = useQuery({
    queryKey: ["duplicate-outlets", area, d?.day, d?.region, d?.subregion],
    queryFn: () => api.duplicateOutlets({ area, day: d?.day, region: d?.region, subregion: d?.subregion }),
    enabled: !!d && !d.empty, staleTime: 60_000,
  });
  const x = q.data;
  const byGroup = useMemo(() => new Map((x?.groups ?? []).map((g) => [g.group, g])), [x]);
  const rows = useMemo(() => (x?.groups ?? []).filter((g) => (!level || g.level === level)
    && (!find || g.members.some((m) => `${m.id} ${m.name} ${m.location} ${m.reps.join(" ")}`.toLowerCase().includes(find.toLowerCase())))), [x, level, find]);

  if (!d || q.isLoading) return <LoadingPage />;
  if (q.isError) return <Empty title="Could not load duplicate outlets">{(q.error as Error).message}</Empty>;
  if (d.empty || !x || x.empty) return <Empty title="No orders loaded yet">Duplicate outlets appear once order exports are uploaded.</Empty>;
  if (!x.lines_with_gps) return <Empty title="No GPS on the loaded orders">Upload an order export (export master) again: GPS is kept from now on and duplicates show here.</Empty>;

  const all = area === "all";
  const possible = x.groups_count - x.confirmed;

  return (
    <>
      <PageHead title="Duplicate outlets"
        sub={<>{x.area}: <b className="text-ink">{x.groups_count} outlets sit under {x.ids} customer IDs</b> (same name, same spot within {x.radius} m), so {x.extra_ids} IDs should be closed. Orders {dShort(x.data_from)} to {dShort(x.data_to)}, {F.int(x.outlets_checked)} outlets checked. Duplicates split an outlet&apos;s history across IDs, so it can look like it hasn&apos;t bought when it has.</>}
        right={<Segmented label="Area" value={area} onChange={setArea} options={[["region", d.subregion || d.region], ["all", "All regions"]]} />} />

      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <Kpi label="Duplicate outlets" value={x.groups_count} icon={<Combine className="size-4" />} tone={x.groups_count ? "act" : "good"} sub={<>{x.ids} customer IDs involved</>} />
        <Kpi label="Confirmed" value={x.confirmed} tone={x.confirmed ? "act" : "good"} sub="Identical name at the same spot" />
        <Kpi label="Possible" value={possible} tone={possible ? "watch" : "none"} sub="Name differs by spacing, SHOP/GEN or one letter" />
        <Kpi label="Extra IDs to close" value={x.extra_ids} sub={<>{x.same_rep} of {x.groups_count} on one rep</>} />
      </div>

      {all && x.by_subregion.length > 0 && (
        <Card title="By area" className="p-0 [&>div:first-child]:px-5 [&>div:first-child]:pt-5">
          <div className="overflow-auto">
            <table className={T.table}>
              <thead><tr>
                <th className={`${T.th} pl-5`}>Area</th><th className={`${T.th} ${T.n}`}>Duplicates</th><th className={`${T.th} ${T.n}`}>Confirmed</th>
                <th className={`${T.th} ${T.n}`}>Possible</th><th className={`${T.th} ${T.n}`}>IDs</th><th className={`${T.th} ${T.n}`}>Extra IDs</th><th className={`${T.th} ${T.n} pr-5`}>Sales through them</th>
              </tr></thead>
              <tbody>
                {x.by_subregion.map((s) => (
                  <tr key={s.subregion}>
                    <td className={`${T.td} pl-5`}><span className="inline-flex items-center gap-1.5"><span className="size-2 rounded-full" style={{ background: subColor(d, s.subregion) }} />{s.subregion}</span></td>
                    <td className={`${T.td} ${T.n}`}>{s.groups}</td><td className={`${T.td} ${T.n}`}>{s.confirmed}</td><td className={`${T.td} ${T.n}`}>{s.possible}</td>
                    <td className={`${T.td} ${T.n}`}>{s.ids}</td><td className={`${T.td} ${T.n}`}>{s.extra_ids}</td><td className={`${T.td} ${T.n} pr-5`}>{F.kesk(s.sales)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {x.reps.length > 0 && (
        <Card title="Per rep" note="Duplicates are listed under the rep who books the most on that outlet. Copy the message and send it to the rep: which ID to keep, and which to stop using.">
          <ul className="grid gap-3 lg:grid-cols-2">
            {x.reps.map((r) => <RepCard key={r.rep_key} r={r} color={subColor(d, r.subregion)} byGroup={byGroup} />)}
          </ul>
        </Card>
      )}

      <Card title="Every duplicate" note="Keep the ID with the most orders (listed first) and ask for the others to be closed or merged in the SFA. 'Possible' needs the supervisor to confirm it is one shop. Location is the median GPS of the orders taken there."
        className="p-0 [&>div:first-child]:px-5 [&>div:first-child]:pt-5"
        right={
          <label className="relative w-full sm:w-auto">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted" />
            <input className={`${input} w-full pl-8 sm:w-52`} placeholder="Find an outlet, ID or rep" value={find} onChange={(e) => setFind(e.target.value)} />
          </label>
        }>
        <div className="flex flex-wrap gap-1.5 px-5 pb-3">
          {([["", `All ${x.groups_count}`], ["Confirmed", `Confirmed ${x.confirmed}`], ["Possible", `Possible ${possible}`]] as ["" | "Confirmed" | "Possible", string][]).map(([v, l]) => (
            <button key={v || "all"} type="button" onClick={() => setLevel(v)} aria-pressed={level === v}
              className={clsx("rounded-full px-3 py-1 text-[12.5px] font-medium ring-1", level === v ? "bg-accent text-white ring-accent" : "bg-panel text-muted ring-line hover:text-ink")}>{l}</button>
          ))}
        </div>
        <div className="max-h-[70vh] overflow-auto">
          <table className={T.table}>
            <thead><tr>
              <th className={`${T.th} pl-5`}>Customer ID</th><th className={T.th}>Outlet</th><th className={T.th}>Rep</th>
              <th className={`${T.th} ${T.n}`}>Orders</th><th className={`${T.th} ${T.n}`}>Sales</th><th className={T.th}>First / last order</th><th className={`${T.th} pr-5`}>Action</th>
            </tr></thead>
            {rows.map((g) => (
              <tbody key={g.group} className="border-t-2 border-line">
                <tr>
                  <td colSpan={7} className="bg-panel-2 px-5 py-2 text-[12.5px]">
                    <span className="inline-flex flex-wrap items-center gap-2">
                      <Chip tone={g.level === "Confirmed" ? "act" : "watch"}>{g.level}</Chip>
                      <b className="font-semibold">{g.members[0].name}</b>
                      <span className="text-muted">{g.members.length} IDs · {g.spread} m apart{all ? ` · ${g.subregion}` : ""}{g.same_rep ? " · same rep on every ID" : ""}</span>
                      <a className="inline-flex items-center gap-1 text-accent hover:underline" target="_blank" rel="noreferrer"
                        href={`https://www.google.com/maps/search/?api=1&query=${g.members[0].lat},${g.members[0].lon}`}><MapPin className="size-3.5" />map</a>
                    </span>
                  </td>
                </tr>
                {g.members.map((m, i) => (
                  <tr key={m.id}>
                    <td className={`${T.td} pl-5 num`}>{m.id}</td>
                    <td className={T.td}><div className="font-medium">{m.name}</div><div className="text-[12px] text-muted">{[m.category, m.location].filter(Boolean).join(" · ")}</div></td>
                    <td className={`${T.td} text-[12.5px]`}>{m.reps.join(", ")}<div className="max-w-[220px] truncate text-[12px] text-muted">{m.routes.join(", ")}</div></td>
                    <td className={`${T.td} ${T.n}`}>{m.orders}</td>
                    <td className={`${T.td} ${T.n}`}>{F.kesk(m.sales)}</td>
                    <td className={`${T.td} whitespace-nowrap text-[12.5px]`}>{dShort(m.first)} – {dShort(m.last)}</td>
                    <td className={`${T.td} pr-5 whitespace-nowrap`}>{i === 0 ? <Chip tone="good">Keep</Chip> : <span className="t-act text-[12.5px] font-medium">Close / merge into {g.keep}</span>}</td>
                  </tr>
                ))}
              </tbody>
            ))}
          </table>
          {!rows.length && <p className="px-5 py-6 text-center text-[13px] text-muted">{x.groups_count ? "No duplicate matches." : "No duplicate outlets found in this area."}</p>}
        </div>
      </Card>
    </>
  );
}
