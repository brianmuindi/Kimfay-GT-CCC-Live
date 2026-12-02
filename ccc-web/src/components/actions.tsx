"use client";

import { useState } from "react";
import Link from "next/link";
import { useQueryClient } from "@tanstack/react-query";
import { CheckCheck, ClipboardPlus, Clock, Copy, PhoneCall, UserRound } from "lucide-react";
import clsx from "clsx";
import { api, type ActionArea, type ActionItem } from "@/lib/api";
import { useApp } from "@/lib/state";
import { F } from "@/lib/format";
import { Chip } from "./ui";

/** One action: who, why (with numbers), every problem, what to do by when, who to call, and two buttons. */
export function ActionCard({ item, rank, day, onOpenRep }: { item: ActionItem; rank: number; day: string; onOpenRep?: (key: string) => void }) {
  const { toast } = useApp();
  const qc = useQueryClient();
  const [busy, setBusy] = useState<"" | "log" | "dismiss">("");
  const refresh = () => Promise.all([qc.invalidateQueries({ queryKey: ["dashboard"] }), qc.invalidateQueries({ queryKey: ["actions"] })]);

  const log = async () => {
    setBusy("log");
    try {
      await api.createIssue({
        data_date: day, subregion: item.subregion, rep: item.rep, issue_type: item.issue_type ?? item.primary, detail: item.issue_detail ?? item.evidence.join(". "),
        intervention: item.action_full, owner: item.supervisor ? `${item.supervisor} (${item.owner})` : item.owner,
        deadline: `${day}T${item.deadline_time ?? "16:30"}`, status: "Open",
      });
      toast(`Logged as an issue for ${item.rep}. It's now tracked under Issues.`);
      await refresh();
    } catch (e) { toast(`Could not log it: ${(e as Error).message}`); } finally { setBusy(""); }
  };
  const copyMessage = async () => {
    if (!item.message) return;
    try { await navigator.clipboard.writeText(item.message); toast(`Message for ${item.supervisor ?? "the ASM / RSM"} copied. Paste it into WhatsApp.`); }
    catch { toast("Copying is blocked in this browser. Select the text and copy it instead."); }
  };
  const dismiss = async () => {
    if (!item.rep_key) return;
    setBusy("dismiss");
    try {
      await api.dismissAction(item.rep_key, day);
      toast(`${item.rep} hidden until the next upload`);
      await refresh();
    } catch (e) { toast(`Could not dismiss: ${(e as Error).message}`); } finally { setBusy(""); }
  };

  return (
    <li className="grid grid-cols-[28px_minmax(0,1fr)] gap-3 py-3.5">
      <span className={clsx("num mt-0.5 grid size-7 place-items-center rounded-full text-[13px] font-semibold", item.tone === "act" ? "bg-act-bg text-act" : "bg-watch-bg text-watch")}>{rank}</span>
      <div className="min-w-0">
        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
          {item.rep_key && onOpenRep
            ? <button type="button" className="text-[15px] font-semibold hover:underline" onClick={() => onOpenRep(item.rep_key!)}>{item.rep}</button>
            : <span className="text-[15px] font-semibold">{item.rep}</span>}
          <span className="text-[12.5px] text-muted">{item.subregion}</span>
          {item.at_stake ? <span className={clsx("ml-auto num text-[15px] font-semibold", item.tone === "act" ? "t-act" : "t-watch")}>{F.kesk(item.at_stake)} at stake</span> : null}
        </div>
        <div className="mt-1.5 flex flex-wrap gap-1">{item.flags.map((f) => <Chip key={f.label} tone={f.tone}>{f.label}</Chip>)}</div>
        <ul className="mt-2 flex flex-col gap-0.5 text-[13px] text-muted">
          {item.evidence.map((e) => <li key={e}>{e}</li>)}
        </ul>
        <p className="mt-2 text-[13.5px]" title={item.action_full}>
          <span className="font-semibold text-ink">→ {item.action}</span>{" "}
          <span className="inline-flex items-center gap-1 whitespace-nowrap text-muted"><Clock className="size-3.5" />{item.deadline}</span>
          {item.orders_needed ? <span className="text-muted"> · about {item.orders_needed} {item.orders_needed === 1 ? "order" : "orders"} ({F.kesk(item.needed_by_next)}) at {F.kesk(item.aov_used)} each to be back on pace</span> : null}
        </p>
        <div className="mt-2.5 flex flex-wrap items-center gap-2 text-[12.5px]">
          <span className="inline-flex items-center gap-1.5 rounded-md bg-panel-2 px-2 py-1">
            {item.supervisor ? <PhoneCall className="size-3.5 text-accent" /> : <UserRound className="size-3.5 text-muted" />}
            {item.supervisor ? <>Supervisor: <b className="font-medium">{item.supervisor}</b></> : <span className="text-muted">Supervisor not in the exports yet</span>}
          </span>
          {item.message && (
            <button type="button" onClick={copyMessage} title={item.message} className="inline-flex items-center gap-1.5 rounded-md border border-accent/40 bg-panel px-2.5 py-1 font-medium text-accent hover:bg-panel-2">
              <Copy className="size-3.5" />Copy message to {item.supervisor ? item.supervisor.split(" ")[0] : "ASM / RSM"}
            </button>
          )}
          {item.type === "rep" ? (
            <>
              <button type="button" disabled={!!busy} onClick={log} className="inline-flex items-center gap-1.5 rounded-md border border-line bg-panel px-2.5 py-1 font-medium hover:bg-panel-2 disabled:opacity-50"><ClipboardPlus className="size-3.5" />{busy === "log" ? "Logging…" : "Log as issue"}</button>
              <button type="button" disabled={!!busy} onClick={dismiss} title="Hide until the next sales upload, e.g. after you've called the rep" className="inline-flex items-center gap-1.5 rounded-md border border-line bg-panel px-2.5 py-1 text-muted hover:bg-panel-2 disabled:opacity-50"><CheckCheck className="size-3.5" />{busy === "dismiss" ? "Hiding…" : "Handled, hide"}</button>
            </>
          ) : <Link href="/issues" className="inline-flex items-center gap-1.5 rounded-md border border-line bg-panel px-2.5 py-1 font-medium hover:bg-panel-2">Open in Issues</Link>}
        </div>
      </div>
    </li>
  );
}

export function ActionSummary({ area }: { area: ActionArea }) {
  const s = area.summary;
  return (
    <p className="text-[13px] text-muted">
      <b className="text-ink">{s.count} {s.count === 1 ? "action" : "actions"}</b>{s.at_stake ? <> · <b className="t-act">{F.kesk(s.at_stake)}</b> at stake</> : null} · {s.deadline}
      {s.overdue ? <> · <b className="t-act">{s.overdue} overdue {s.overdue === 1 ? "case" : "cases"}</b></> : null}
      {s.logged.length ? <> · {s.logged.length} already logged as issues</> : null}
      {s.dismissed.length ? <> · {s.dismissed.length} handled since the last upload</> : null}
    </p>
  );
}

export function ActionList({ area, day, onOpenRep, limit }: { area: ActionArea; day: string; onOpenRep?: (key: string) => void; limit?: number }) {
  const [all, setAll] = useState(false);
  const items = limit && !all ? area.items.slice(0, limit) : area.items;
  if (!area.items.length) {
    return <p className="py-6 text-center text-sm text-muted">Nothing needs action. Every rep here is on pace and no case is overdue.</p>;
  }
  return (
    <>
      <ol className="divide-y divide-line">{items.map((it, i) => <ActionCard key={it.id} item={it} rank={i + 1} day={day} onOpenRep={onOpenRep} />)}</ol>
      {limit && area.items.length > limit && (
        <button type="button" onClick={() => setAll(!all)} className="mt-1 text-[13px] font-medium text-accent hover:underline">{all ? "Show fewer" : `Show all ${area.items.length}`}</button>
      )}
    </>
  );
}
