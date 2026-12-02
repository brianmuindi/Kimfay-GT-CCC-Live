"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronDown } from "lucide-react";
import clsx from "clsx";
import { api } from "@/lib/api";
import { useApp, useDashboard } from "@/lib/state";
import { F } from "@/lib/format";
import { Card, Empty, LoadingPage, PageHead, Segmented } from "@/components/ui";
import { ActionList, ActionSummary } from "@/components/actions";

export default function ActionsPage() {
  const { data: d } = useDashboard();
  const { filters, setFilters, openRep } = useApp();
  const q = useQuery({ queryKey: ["actions", filters.day ?? d?.day], queryFn: () => api.actions(filters.day ?? d?.day), staleTime: 30_000, refetchInterval: 60_000 });
  const [tabs, setTabs] = useState<Record<string, string>>({});
  const [closed, setClosed] = useState<Record<string, boolean>>({});
  if (q.isLoading || !q.data) return <LoadingPage />;
  const regions = q.data.regions;
  if (!regions.length) return <Empty title="No sales report for this day yet">Actions appear once the day's sales report is uploaded.</Empty>;

  const total = regions.reduce((s, r) => s + r.actions[r.region].summary.at_stake, 0);
  const count = regions.reduce((s, r) => s + r.actions[r.region].summary.count, 0);
  const deadline = regions[0].actions[regions[0].region].summary.deadline;
  // Open a rep from another region: switch the dashboard to that region, then open the rep.
  const open = (region: string) => (key: string) => { if (d?.region !== region) setFilters({ region, subregion: null }); openRep(key); };

  return (
    <>
      <PageHead title="Actions" sub={<>Every rep who needs a call {deadline}, by region and subregion, ranked by shillings at stake. Data as of {regions[0].as_of_label}.</>} />
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,200px),1fr))] gap-4">
        <div className="rounded-2xl border border-line bg-panel p-4"><div className="text-[12px] font-medium uppercase tracking-wide text-muted">At stake</div><div className="num mt-1 text-3xl font-semibold t-act">{F.kesk(total)}</div><div className="mt-1 text-[12.5px] text-muted">Gap to pace, plus full targets of reps not started</div></div>
        <div className="rounded-2xl border border-line bg-panel p-4"><div className="text-[12px] font-medium uppercase tracking-wide text-muted">Actions</div><div className="num mt-1 text-3xl font-semibold">{count}</div><div className="mt-1 text-[12.5px] text-muted">Across {regions.length} {regions.length === 1 ? "region" : "regions"}</div></div>
        {regions.slice(0, 3).map((r) => (
          <button key={r.region} type="button" onClick={() => document.getElementById(`region-${r.region}`)?.scrollIntoView({ behavior: "smooth" })} className="rounded-2xl border border-line bg-panel p-4 text-left hover:bg-panel-2">
            <div className="text-[12px] font-medium uppercase tracking-wide text-muted">{r.region}</div>
            <div className="num mt-1 text-3xl font-semibold">{F.kesk(r.actions[r.region].summary.at_stake)}</div>
            <div className="mt-1 text-[12.5px] text-muted">{r.actions[r.region].summary.count} actions</div>
          </button>
        ))}
      </div>

      {regions.map((r) => {
        const subs = r.subregions.filter((s) => s !== r.region && r.actions[s]);
        const tab = tabs[r.region] ?? r.region;
        const area = r.actions[tab] ?? r.actions[r.region];
        const isClosed = closed[r.region] ?? false;
        return (
          <section key={r.region} id={`region-${r.region}`} className="scroll-mt-24">
            <Card title={<button type="button" onClick={() => setClosed({ ...closed, [r.region]: !isClosed })} className="flex items-center gap-2 text-left"><ChevronDown className={clsx("size-4 transition-transform", isClosed && "-rotate-90")} />{r.region}</button>}
              right={<ActionSummary area={r.actions[r.region]} />}>
              {!isClosed && (
                <>
                  {subs.length > 1 && (
                    <div className="mb-2 overflow-x-auto">
                      <Segmented label={`${r.region} subregion`} value={tab} onChange={(v) => setTabs({ ...tabs, [r.region]: v })}
                        options={[[r.region, `All · ${r.actions[r.region].summary.count}`] as [string, string], ...subs.map((s) => [s, `${s} · ${r.actions[s].summary.count} · ${F.kesk(r.actions[s].summary.at_stake)}`] as [string, string])]} />
                    </div>
                  )}
                  <ActionList area={area} day={q.data.day} onOpenRep={open(r.region)} limit={6} />
                </>
              )}
            </Card>
          </section>
        );
      })}
    </>
  );
}
