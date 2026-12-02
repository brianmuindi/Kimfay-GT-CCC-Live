"use client";

import { History, Store } from "lucide-react";
import type { PromiseStatus, RepPromises } from "@/lib/api";
import { Chip } from "./ui";

const TONE = { kept: "good", missed: "act", open: "watch", noted: "none" } as const;
const LABEL: Record<PromiseStatus, string> = { kept: "Kept", missed: "Not kept", open: "Not yet", noted: "On record" };

export function StatusChip({ status }: { status: PromiseStatus }) {
  return <Chip tone={TONE[status]}>{LABEL[status]}</Chip>;
}

export function TagList({ tags }: { tags: string[] }) {
  if (!tags.length) return null;
  return <span className="inline-flex flex-wrap gap-1">{tags.map((t) => <span key={t} className="rounded-md bg-panel px-1.5 py-0.5 text-[11px] text-muted ring-1 ring-line">{t}</span>)}</span>;
}

/** Plain-text version for "Copy for WhatsApp". */
export function promisesText(p: RepPromises): string {
  const icon = { kept: "✅", missed: "❌", open: "⏳", noted: "📝" } as const;
  return [`Yesterday (${p.prev_label}) you said:`,
    ...p.items.map((i) => `${icon[i.status]} "${i.answer}" (${i.evidence})`),
    ...p.outlets.map((o) => `${o.bought ? "✅" : "⏳"} ${o.name}: ${o.bought ? `bought at ${o.time}` : "no order yet"}`)].join("\n");
}

/** What the rep answered on the previous day, and whether today's data shows they did it. */
export function PromisesBox({ p, first }: { p: RepPromises; first: string }) {
  const total = p.kept + p.missed + p.open;
  return (
    <div className="mt-4 rounded-xl border border-line bg-panel-2/60 p-4">
      <h4 className="mb-2 flex flex-wrap items-center gap-2 text-[12px] font-semibold uppercase tracking-wide text-muted">
        <History className="size-3.5" />{first}&apos;s answers on {p.prev_label}, checked against today
        {total > 0 && <span className="normal-case tracking-normal"><span className="t-good">{p.kept} kept</span> · <span className="t-act">{p.missed} not kept</span>{p.open ? <> · <span className="t-watch">{p.open} not yet</span></> : null}</span>}
      </h4>
      <ul className="flex flex-col gap-2.5">
        {p.items.map((i) => (
          <li key={i.question} className="grid gap-1 text-[13px] sm:grid-cols-[minmax(0,1fr)_auto] sm:gap-3">
            <div className="min-w-0">
              <p className="text-muted">{i.question}</p>
              <p className="mt-0.5">“{i.answer}”{i.answered_by ? <span className="text-[11.5px] text-muted"> · recorded by {i.answered_by}</span> : null}</p>
              <div className="mt-1 flex flex-wrap items-center gap-2"><span className="text-[12.5px] font-medium">{i.evidence}</span><TagList tags={i.tags} /></div>
            </div>
            <div className="sm:pt-0.5"><StatusChip status={i.status} /></div>
          </li>
        ))}
      </ul>
      {p.outlets.length > 0 && (
        <div className="mt-3 border-t border-line pt-3">
          <p className="mb-1.5 flex items-center gap-1.5 text-[12px] font-semibold text-muted"><Store className="size-3.5" />Outlets named in the answers</p>
          <ul className="flex flex-wrap gap-2">
            {p.outlets.map((o) => (
              <li key={o.name} className="flex items-center gap-1.5 rounded-lg bg-panel px-2 py-1 text-[12.5px] ring-1 ring-line">
                {o.name}<span className={o.bought ? "t-good" : "text-muted"}>{o.bought ? `bought ${o.time}` : "no order yet"}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
