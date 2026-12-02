"use client";

import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarCheck, Check, Copy, HelpCircle, ListChecks, MessageSquareQuote, Search, ThumbsUp, TrendingUp } from "lucide-react";
import clsx from "clsx";
import { api, type CoachingAnswer, type DaySummary, type Rep, type RepPromises } from "@/lib/api";
import { PromisesBox, promisesText } from "@/components/promises";
import { useApp, useDashboard, subColor } from "@/lib/state";
import { useAuth } from "@/lib/auth";
import { longDate } from "@/lib/format";
import { Avatar, Card, Chip, Empty, LoadingPage, PageHead, Segmented, input } from "@/components/ui";

const asText = (title: string, s: DaySummary, extra?: string, qs: string[] = s.questions) =>
  [`*${title}* · ${s.verdict}`, s.headline, "",
    s.positives.length ? "What went well:" : "", ...s.positives.map((p) => `✅ ${p}`), s.positives.length ? "" : "",
    s.improvements.length ? "To improve:" : "", ...s.improvements.map((p) => `⚠️ ${p}`), s.improvements.length ? "" : "",
    qs.length ? "Questions to answer:" : "", ...qs.map((q, i) => `${i + 1}. ${q}`), extra ?? ""]
    .filter((l, i, a) => !(l === "" && a[i - 1] === "")).join("\n").trim();

function CopyButton({ text, label = "Copy for WhatsApp" }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  const { toast } = useApp();
  return (
    <button type="button" onClick={async () => {
      try { await navigator.clipboard.writeText(text); setDone(true); setTimeout(() => setDone(false), 2000); }
      catch { toast("Copying is blocked in this browser. Select the text and copy it instead."); }
    }} className="inline-flex items-center gap-1.5 rounded-md border border-line bg-panel px-2.5 py-1 text-[12.5px] font-medium hover:bg-panel-2">
      {done ? <Check className="size-3.5 text-good" /> : <Copy className="size-3.5" />}{done ? "Copied" : label}
    </button>
  );
}

function Lists({ s, compact }: { s: DaySummary; compact?: boolean }) {
  return (
    <div className={clsx("grid gap-4", !compact && "md:grid-cols-2")}>
      <div>
        <h4 className="mb-1.5 flex items-center gap-1.5 text-[12px] font-semibold uppercase tracking-wide text-good"><ThumbsUp className="size-3.5" />What went well</h4>
        {s.positives.length ? <ul className="flex flex-col gap-1 text-[13.5px]">{s.positives.map((p) => <li key={p} className="flex gap-2"><span className="t-good">✓</span><span>{p}</span></li>)}</ul>
          : <p className="text-[13px] text-muted">Nothing stood out yet.</p>}
      </div>
      <div>
        <h4 className="mb-1.5 flex items-center gap-1.5 text-[12px] font-semibold uppercase tracking-wide text-watch"><TrendingUp className="size-3.5" />To improve</h4>
        {s.improvements.length ? <ul className="flex flex-col gap-1 text-[13.5px]">{s.improvements.map((p) => <li key={p} className="flex gap-2"><span className="t-watch">•</span><span>{p}</span></li>)}</ul>
          : <p className="text-[13px] text-muted">Nothing to flag. Keep it up.</p>}
      </div>
    </div>
  );
}

function Question({ q, n, day, repKey, saved }: { q: string; n: number; day: string; repKey: string; saved?: CoachingAnswer }) {
  const qc = useQueryClient();
  const { toast } = useApp();
  const [value, setValue] = useState(saved?.answer ?? "");
  const [state, setState] = useState<"" | "saving" | "saved">("");
  const save = async () => {
    if ((saved?.answer ?? "") === value.trim()) return;
    setState("saving");
    try {
      await api.saveCoaching({ day, rep_key: repKey, question: q, answer: value });
      setState("saved");
      qc.invalidateQueries({ queryKey: ["coaching", day] });
      qc.invalidateQueries({ queryKey: ["coaching-log"] });
    } catch (e) { setState(""); toast(`Could not save the answer: ${(e as Error).message}`); }
  };
  return (
    <li className="rounded-xl border border-line bg-panel-2 p-3">
      <p className="text-[13.5px] font-medium"><span className="num mr-1.5 text-accent">{n}.</span>{q}</p>
      <textarea rows={2} value={value} onChange={(e) => { setValue(e.target.value); setState(""); }} onBlur={save}
        placeholder="Record the rep's answer after the call…" aria-label={`Answer to: ${q}`}
        className={`${input} mt-2 w-full resize-y bg-panel text-[13px]`} />
      <div className="mt-1 text-[11.5px] text-muted">
        {state === "saving" ? "Saving…" : state === "saved" ? "Saved" : saved ? `Answered · recorded by ${saved.answered_by ?? "a manager"}, ${saved.updated_at.slice(11, 16)}` : "Not answered yet"}
      </div>
    </li>
  );
}

/** Every question for a rep, card questions first, with each one's kind (falls back to the text). */
const allQs = (s: DaySummary) => [...s.questions, ...(s.more_questions ?? [])];
const kindOf = (s: DaySummary, i: number) => s.kinds?.[i] || allQs(s)[i];
/** The questions to ask: the ones you chose, else the five on the card. */
const askQs = (s: DaySummary, chosen: string[]) => {
  if (!chosen.length) return s.questions;
  const picked = allQs(s).filter((_, i) => chosen.includes(kindOf(s, i)));
  return picked.length ? picked : s.questions;
};

function RepCard({ r, s, day, answers, color, promises, chosen, onChoose }: {
  r: Rep; s: DaySummary; day: string; answers: CoachingAnswer[]; color: string; promises?: RepPromises; chosen: string[]; onChoose: (kinds: string[]) => void;
}) {
  const { openRep, toast } = useApp();
  const { user } = useAuth();
  const qc = useQueryClient();
  const [confirming, setConfirming] = useState(false);
  const lv = r.leave;
  const confirmLeave = async () => {
    if (!lv) return;
    setConfirming(true);
    try {
      await api.saveLeave({ rep_key: r.key, rep: r.rep, category: lv.category, from: lv.from, to: lv.to, note: "Confirmed in the CCC" });
      toast(`${r.rep}'s leave confirmed in the CCC for ${lv.dates}.`);
      qc.invalidateQueries({ queryKey: ["dashboard"] });
      qc.invalidateQueries({ queryKey: ["rep-status"] });
    } catch (e) { toast((e as Error).message); } finally { setConfirming(false); }
  };
  const [picking, setPicking] = useState(false);
  const all = allQs(s);
  const kinds = all.map((_, i) => kindOf(s, i));
  const mine = chosen.filter((k) => kinds.includes(k));
  const ask = askQs(s, mine);
  const more = s.more_questions ?? [];
  const answered = ask.filter((q) => answers.some((a) => a.question === q)).length;
  const answeredText = answers.filter((a) => ask.includes(a.question)).map((a) => `\nQ: ${a.question}\nA: ${a.answer}`).join("\n");
  const first = r.rep.split(" ")[0];
  const toggle = (k: string) => onChoose(mine.includes(k) ? mine.filter((x) => x !== k) : [...mine, k]);
  const btn = "inline-flex items-center gap-1.5 rounded-md border border-line bg-panel px-2.5 py-1 text-[12px] font-medium normal-case tracking-normal hover:bg-panel-2";
  return (
    <Card>
      <div className="flex flex-wrap items-start gap-3">
        <Avatar name={r.rep} color={color} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={() => openRep(r.key)} className="text-[16px] font-semibold hover:underline">{r.rep}</button>
            <Chip tone={s.tone}>{s.verdict}</Chip>
            <span className="text-[12.5px] text-muted">{r.subregion}</span>
          </div>
          <p className="mt-1 text-[14px]">{s.headline}</p>
        </div>
        {user.role === "admin" && lv && !lv.approved && (
          <button type="button" disabled={confirming} onClick={confirmLeave} className="inline-flex items-center gap-1.5 rounded-md border border-accent/40 bg-panel px-2.5 py-1 text-[12.5px] font-medium text-accent hover:bg-panel-2 disabled:opacity-50">
            <CalendarCheck className="size-3.5" />Confirm leave
          </button>
        )}
        <CopyButton text={asText(r.rep, s, [promises ? `\n${promisesText(promises)}` : "", answeredText ? `\nAnswers:${answeredText}` : ""].join(""), ask)} />
      </div>
      {promises && <PromisesBox p={promises} first={first} />}
      <div className="mt-4"><Lists s={s} /></div>
      {all.length > 0 && (
        <div className="mt-4">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <h4 className="flex items-center gap-1.5 text-[12px] font-semibold uppercase tracking-wide text-accent">
              <HelpCircle className="size-3.5" />
              {picking ? `Choose the questions to ask ${first} · ${mine.length} chosen`
                : <>Questions for {first} to answer · {answered} of {ask.length} answered{mine.length > 0 && <span className="font-medium normal-case tracking-normal text-muted">(you chose {mine.length} of {all.length})</span>}</>}
            </h4>
            <div className="flex items-center gap-2">
              {picking ? (
                <>
                  {mine.length > 0 && <button type="button" className={btn} onClick={() => onChoose([])}>Clear</button>}
                  <button type="button" className={clsx(btn, "border-accent/40 text-accent")} onClick={() => setPicking(false)}><Check className="size-3.5" />Done</button>
                </>
              ) : (
                <>
                  {mine.length > 0 && <button type="button" className={btn} onClick={() => onChoose([])}>Show the suggested {s.questions.length}</button>}
                  <button type="button" className={btn} onClick={() => setPicking(true)}><ListChecks className="size-3.5" />{mine.length ? "Change choice" : `Choose questions (${all.length})`}</button>
                </>
              )}
            </div>
          </div>
          {picking ? (
            <ul className="grid gap-1.5 lg:grid-cols-2">
              {all.map((q, i) => {
                const on = mine.includes(kinds[i]);
                return (
                  <li key={q}>
                    <label className={clsx("flex cursor-pointer gap-2.5 rounded-xl border p-3 text-[13.5px]", on ? "border-accent/50 bg-accent-soft/40" : "border-line bg-panel-2 hover:border-accent/30")}>
                      <input type="checkbox" className="mt-0.5 size-4 shrink-0 accent-[var(--color-accent)]" checked={on} onChange={() => toggle(kinds[i])} />
                      <span><span className="num mr-1.5 text-accent">{i + 1}.</span>{q}{i >= s.questions.length && <span className="ml-1.5 text-[11.5px] text-muted">(extra)</span>}</span>
                    </label>
                  </li>
                );
              })}
            </ul>
          ) : (
            <>
              <ol className="grid gap-2 lg:grid-cols-2">
                {ask.map((q, i) => <Question key={q} q={q} n={i + 1} day={day} repKey={r.key} saved={answers.find((a) => a.question === q)} />)}
              </ol>
              {!mine.length && more.length > 0 && (
                <details className="group mt-2" open={more.some((q) => answers.some((a) => a.question === q))}>
                  <summary className="cursor-pointer select-none text-[12.5px] font-medium text-accent hover:underline">
                    {more.length} more {more.length === 1 ? "question" : "questions"} you could ask
                  </summary>
                  <ol className="mt-2 grid gap-2 lg:grid-cols-2">
                    {more.map((q, i) => <Question key={q} q={q} n={s.questions.length + i + 1} day={day} repKey={r.key} saved={answers.find((a) => a.question === q)} />)}
                  </ol>
                </details>
              )}
            </>
          )}
        </div>
      )}
    </Card>
  );
}

/** Questions you chose per rep, kept in this browser for the day. */
function useChosen(day?: string) {
  const key = `ccc-chosen:${day ?? ""}`;
  const [map, setMap] = useState<Record<string, string[]>>({});
  useEffect(() => {
    try { setMap(day ? JSON.parse(localStorage.getItem(key) ?? "{}") : {}); } catch { setMap({}); }
  }, [day, key]);
  const set = (rep: string, kinds: string[]) => setMap((m) => {
    const next = { ...m, [rep]: kinds };
    if (!kinds.length) delete next[rep];
    try { localStorage.setItem(key, JSON.stringify(next)); } catch { /* storage blocked: keep it for this visit */ }
    return next;
  });
  return [map, set] as const;
}

type Filter = "all" | "act" | "watch" | "good";

export default function SummaryPage() {
  const { data: d, isLoading } = useDashboard();
  const [filter, setFilter] = useState<Filter>("all");
  const [find, setFind] = useState("");
  const [chosen, setChosen] = useChosen(d?.day);
  const coaching = useQuery({ queryKey: ["coaching", d?.day], queryFn: () => api.coaching(d!.day), enabled: !!d?.day, staleTime: 15_000 });
  const reps = useMemo(() => {
    if (!d || d.empty) return [];
    const order = { act: 0, watch: 1, good: 2, none: 3 } as Record<string, number>;
    return [...d.reps]
      .filter((r) => d.summary?.reps[r.key])
      .filter((r) => filter === "all" || d.summary.reps[r.key].tone === filter)
      .filter((r) => !find || `${r.rep} ${r.subregion}`.toLowerCase().includes(find.toLowerCase()))
      .sort((a, b) => (order[d.summary.reps[a.key].tone ?? "none"] - order[d.summary.reps[b.key].tone ?? "none"]) || a.rep.localeCompare(b.rep));
  }, [d, filter, find]);
  if (isLoading || !d) return <LoadingPage />;
  if (d.empty || !d.summary) return <Empty title="No sales report for this day yet">The summary appears once the day's sales report is uploaded.</Empty>;

  const scopeName = d.subregion || d.region;
  const top = d.summary.areas[scopeName];
  const subs = d.subregion ? [] : d.subregions.filter((s) => s !== d.region && d.summary.areas[s]);
  const closing = d.next_checkpoint === null;
  const answers = coaching.data ?? [];
  const counts = { act: 0, watch: 0, good: 0 } as Record<string, number>;
  d.reps.forEach((r) => { const t = d.summary.reps[r.key]?.tone; if (t && t in counts) counts[t]++; });
  const qsFor = (k: string) => (d.summary.reps[k] ? askQs(d.summary.reps[k], chosen[k] ?? []) : []);
  const totalQ = d.reps.reduce((n, r) => n + qsFor(r.key).length, 0);
  const totalA = d.reps.reduce((n, r) => n + (qsFor(r.key).filter((q) => answers.some((a) => a.rep_key === r.key && a.question === q)).length ?? 0), 0);
  const fullText = [asText(`${scopeName}, ${longDate(d.day)}${closing ? "" : ` (as of ${d.as_of_label})`}`, top),
    ...subs.map((s) => asText(s, d.summary.areas[s]))].join("\n\n— — —\n\n");

  return (
    <>
      <PageHead title="Day summary" sub={<>{longDate(d.day)} · {closing ? "closing figures" : <>so far, as of <b className="text-ink">{d.as_of_label}</b></>} · what went well, what to improve, and the questions each rep should answer.</>}
        right={<CopyButton text={fullText} label={`Copy ${scopeName} summary`} />} />

      <Card title={<span className="flex flex-wrap items-center gap-2">{scopeName}<Chip tone={top.tone}>{top.verdict}</Chip></span>} note={top.headline}>
        <Lists s={top} />
        {top.questions.length > 0 && (
          <div className="mt-5 rounded-xl border border-accent/30 bg-accent-soft/40 p-4">
            <h4 className="mb-2 flex items-center gap-1.5 text-[12px] font-semibold uppercase tracking-wide text-accent"><MessageSquareQuote className="size-3.5" />For the team huddle</h4>
            <ol className="flex list-decimal flex-col gap-1.5 pl-5 text-[14px]">{top.questions.map((q) => <li key={q}>{q}</li>)}</ol>
          </div>
        )}
      </Card>

      {subs.length > 1 && (
        <div className="grid gap-5 lg:grid-cols-2">
          {subs.map((s) => {
            const x = d.summary.areas[s];
            return (
              <Card key={s} title={<span className="flex flex-wrap items-center gap-2"><span className="size-2.5 rounded-full" style={{ background: subColor(d, s) }} />{s}<Chip tone={x.tone}>{x.verdict}</Chip></span>}
                note={x.headline} right={<CopyButton text={asText(s, x)} label="Copy" />}>
                <Lists s={x} compact />
              </Card>
            );
          })}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">Every rep</h2>
          <p className="text-[13px] text-muted">{totalA} of {totalQ} coaching questions answered. Call each rep, ask the questions, and type their answers in: they are saved for follow-up tomorrow. Use Choose questions on a card to ask only the ones you pick.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Segmented label="Show" value={filter} onChange={setFilter} options={[["all", `All ${d.reps.length}`], ["act", `Needs support ${counts.act}`], ["watch", `Mixed ${counts.watch}`], ["good", `Strong ${counts.good}`]]} />
          <label className="relative w-full sm:w-auto">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted" />
            <input className={`${input} w-full pl-8 sm:w-52`} placeholder="Find a rep" value={find} onChange={(e) => setFind(e.target.value)} aria-label="Find a rep" />
          </label>
        </div>
      </div>
      <div className="flex flex-col gap-5">
        {reps.map((r) => <RepCard key={r.key} r={r} s={d.summary.reps[r.key]} day={d.day} answers={answers.filter((a) => a.rep_key === r.key)} color={subColor(d, r.subregion)} promises={d.promises?.[r.key]} chosen={chosen[r.key] ?? []} onChoose={(k) => setChosen(r.key, k)} />)}
        {!reps.length && <p className="py-8 text-center text-muted">No reps match.</p>}
      </div>
    </>
  );
}
