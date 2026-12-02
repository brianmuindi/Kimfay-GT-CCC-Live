"use client";

import { Fragment, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { CalendarCheck, Search, Zap } from "lucide-react";
import { api } from "@/lib/api";
import { Card, Empty, LoadingPage, PageHead, input } from "@/components/ui";

/** "You are {gap} behind pace" with the {gap} slot shown as a placeholder chip. */
function Wording({ text }: { text: string }) {
  return (
    <>
      {text.split(/(\{\w+\})/).map((part, i) =>
        /^\{\w+\}$/.test(part)
          ? <span key={i} className="mx-0.5 rounded bg-accent/10 px-1 py-px font-mono text-[11.5px] text-accent">{part.slice(1, -1)}</span>
          : <Fragment key={i}>{part}</Fragment>)}
    </>
  );
}

export default function QuestionsPage() {
  const bank = useQuery({ queryKey: ["question-bank"], queryFn: api.questionBank, staleTime: 5 * 60_000 });
  const [find, setFind] = useState("");
  const [group, setGroup] = useState("");
  const groups = useMemo(() => {
    const n: Record<string, number> = {};
    (bank.data ?? []).forEach((k) => { n[k.group] = (n[k.group] ?? 0) + 1; });
    return Object.entries(n);
  }, [bank.data]);
  const list = useMemo(() => {
    const q = find.trim().toLowerCase();
    return (bank.data ?? []).filter((k) => (!group || k.group === group) && (!q || [k.topic, k.when, k.check, ...k.wordings].join(" ").toLowerCase().includes(q)));
  }, [bank.data, find, group]);

  if (bank.isLoading) return <LoadingPage />;
  return (
    <div className="flex flex-col gap-5">
      <PageHead title="Question bank"
        sub={`Every coaching question the Day summary can ask: ${bank.data?.length ?? 0} kinds, in the order they go on a rep's card. The first five that apply to a rep go on the card; the rest sit under "more questions". Each has a few wordings, so reps next to each other hear different ones.`}
        right={
          <label className="relative w-full sm:w-auto">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted" />
            <input className={`${input} w-full pl-8 sm:w-64`} placeholder="Find a question" value={find} onChange={(e) => setFind(e.target.value)} />
          </label>
        } />
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter by group">
        {[["", bank.data?.length ?? 0] as [string, number], ...groups].map(([g, n]) => (
          <button key={g || "all"} type="button" onClick={() => setGroup(g)} aria-pressed={group === g}
            className={`rounded-full px-3 py-1 text-[12.5px] font-medium ring-1 ${group === g ? "bg-accent text-white ring-accent" : "bg-panel text-muted ring-line hover:text-ink"}`}>
            {g || "All"} <span className="num opacity-70">{n}</span>
          </button>
        ))}
      </div>
      {!list.length ? <Empty title="No question matches">Try another word.</Empty> : (
        <div className="grid gap-4 xl:grid-cols-2">
          {list.map((k) => (
            <Card key={k.kind} title={<span><span className="num mr-2 text-muted">{(bank.data ?? []).indexOf(k) + 1}.</span>{k.topic}</span>} right={<span className="text-[11.5px] text-muted">{k.group}</span>}>
              <dl className="grid gap-2 text-[13px]">
                <div className="flex gap-2"><Zap className="mt-0.5 size-3.5 shrink-0 text-watch" /><div><dt className="inline font-medium">Asked when: </dt><dd className="inline text-muted">{k.when}</dd></div></div>
                <div className="flex gap-2"><CalendarCheck className="mt-0.5 size-3.5 shrink-0 text-good" /><div><dt className="inline font-medium">Next day: </dt><dd className="inline text-muted">{k.check}</dd></div></div>
              </dl>
              <ol className="mt-3 flex flex-col gap-1.5">
                {k.wordings.map((w, i) => (
                  <li key={i} className="rounded-lg border border-line bg-panel-2 px-3 py-2 text-[13px]"><Wording text={w} /></li>
                ))}
              </ol>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
