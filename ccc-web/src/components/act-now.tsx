"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import type { Dashboard } from "@/lib/api";
import { useApp } from "@/lib/state";
import { Card, Segmented } from "./ui";
import { ActionList, ActionSummary } from "./actions";

/** "Act on before the next checkpoint" for the region and each of its subregions. */
export function ActNowCard({ d }: { d: Dashboard }) {
  const { openRep } = useApp();
  const areas = [d.region, ...d.subregions.filter((s) => s !== d.region)].filter((a) => d.actions?.[a]);
  const [tab, setTab] = useState(d.subregion || d.region);
  useEffect(() => setTab(d.subregion || d.region), [d.subregion, d.region]);
  const current = d.actions?.[tab] ?? d.actions?.[d.region];
  if (!current) return null;
  const label = (a: string) => `${a === d.region && areas.length > 1 ? "All" : a} · ${d.actions[a].summary.count}`;
  return (
    <Card title="Act on before the next checkpoint" note="Overdue cases first, then reps by shillings at stake"
      right={<Link href="/actions" className="text-[13px] font-medium text-accent hover:underline">All regions</Link>}>
      {areas.length > 1 && !d.subregion && (
        <div className="mb-3 overflow-x-auto"><Segmented label="Area" value={tab} onChange={setTab} options={areas.map((a) => [a, label(a)] as [string, string])} /></div>
      )}
      <ActionSummary area={current} />
      <ActionList area={current} day={d.day} onOpenRep={openRep} limit={5} />
    </Card>
  );
}
