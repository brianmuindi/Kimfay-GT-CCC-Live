"use client";

import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { api, type Issue } from "@/lib/api";
import { useApp, useDashboard, scopeArea, subAreas } from "@/lib/state";
import { nowMin, toMin } from "@/lib/format";
import { Card, Chip, LoadingPage, PageHead, Segmented, T, btn, input } from "@/components/ui";

const stateTone = (s: string) => (s === "Resolved" ? "good" : s === "Overdue" ? "act" : "watch");

function IssuesInner() {
  const { data: d, isLoading } = useDashboard();
  const { toast } = useApp();
  const qc = useQueryClient();
  const params = useSearchParams();
  const [filter, setFilter] = useState<"open" | "overdue" | "all">("open");
  const [form, setForm] = useState({ issue_type: "", rep: "", subregion: "", deadline: "16:30", detail: "", intervention: "", owner: "" });
  const pb = d?.settings.playbook ?? {};

  useEffect(() => {
    if (!d) return;
    const type = params.get("type") && pb[params.get("type")!] ? params.get("type")! : Object.keys(pb)[0];
    const rep = params.get("rep") ?? "";
    const r = d.reps.find((x) => x.rep === rep);
    const next = d.schedule.find((c) => toMin(c.time) > nowMin());
    setForm((f) => ({ ...f, issue_type: f.issue_type || type, intervention: f.intervention || pb[type]?.[0] || "", owner: f.owner || pb[type]?.[1] || "",
      rep: f.rep || rep, subregion: f.subregion || r?.subregion || d.subregion || d.subregions[0] || "", deadline: next?.time ?? "16:30" }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [d?.day, d?.region]);

  if (isLoading || !d) return <LoadingPage />;
  const refresh = () => qc.invalidateQueries({ queryKey: ["dashboard"] });
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.createIssue({ ...form, data_date: d.day, deadline: `${d.day}T${form.deadline}`, status: "Open" });
      toast("Issue logged");
      setForm((f) => ({ ...f, detail: "" }));
      refresh();
    } catch (err) { toast(`Could not log the issue: ${(err as Error).message}`); }
  };
  const update = async (i: Issue, body: Partial<Issue>, msg: string) => {
    try { await api.updateIssue(i.id, body); toast(msg); refresh(); } catch (err) { toast(`Could not update: ${(err as Error).message}`); }
  };
  const list = (d.issues ?? []).filter((i) => filter === "all" || (filter === "open" ? i.status !== "Resolved" : i.overdue));
  const sum = d.empty ? [] : [scopeArea(d)!, ...subAreas(d)];

  return (
    <>
      <PageHead title="Issues, solutions and owners" sub="Cases from the SFA (rep status and off-route requests) arrive with each upload. Log anything else here. Open cases stay on the list until resolved." />
      {!d.empty && (
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          {[["Logged", sum[0].issues_reported, null], ["Open", sum[0].issues_open, sum[0].issues_open ? "watch" : "good"], ["Resolved", sum[0].issues_resolved, "good"], ["Past deadline", sum[0].issues_overdue, sum[0].issues_overdue ? "act" : "good"]].map(([l, v, t]) => (
            <div key={l as string} className="rounded-2xl border border-line bg-panel p-4"><div className="text-[12px] font-medium uppercase tracking-wide text-muted">{l}</div><div className={`num mt-1 text-3xl font-semibold ${t ? `t-${t}` : ""}`}>{v as number}</div></div>
          ))}
        </div>
      )}
      <div className="grid gap-5 xl:grid-cols-[1fr_1.6fr]">
        <Card title="Log a new issue">
          <form onSubmit={submit} className="grid gap-3 sm:grid-cols-2">
            <label className="flex flex-col gap-1 text-[12px] text-muted">Issue
              <select className={input} value={form.issue_type} onChange={(e) => setForm({ ...form, issue_type: e.target.value, intervention: pb[e.target.value][0], owner: pb[e.target.value][1] })}>
                {Object.keys(pb).map((k) => <option key={k}>{k}</option>)}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-[12px] text-muted">Rep
              <select className={input} value={form.rep} onChange={(e) => { const r = d.reps.find((x) => x.rep === e.target.value); setForm({ ...form, rep: e.target.value, subregion: r?.subregion ?? form.subregion }); }}>
                <option value="">Whole area</option>{[...d.reps].sort((a, b) => a.rep.localeCompare(b.rep)).map((r) => <option key={r.key}>{r.rep}</option>)}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-[12px] text-muted">Subregion
              <select className={input} value={form.subregion} onChange={(e) => setForm({ ...form, subregion: e.target.value })}>{d.subregions.map((s) => <option key={s}>{s}</option>)}</select>
            </label>
            <label className="flex flex-col gap-1 text-[12px] text-muted">Deadline
              <input type="time" className={input} value={form.deadline} onChange={(e) => setForm({ ...form, deadline: e.target.value })} />
            </label>
            <label className="flex flex-col gap-1 text-[12px] text-muted sm:col-span-2">Detail
              <input className={input} placeholder="What happened, in a sentence" value={form.detail} onChange={(e) => setForm({ ...form, detail: e.target.value })} />
            </label>
            <label className="flex flex-col gap-1 text-[12px] text-muted sm:col-span-2">Intervention
              <input className={input} value={form.intervention} onChange={(e) => setForm({ ...form, intervention: e.target.value })} />
            </label>
            <label className="flex flex-col gap-1 text-[12px] text-muted">Owner
              <input className={input} value={form.owner} onChange={(e) => setForm({ ...form, owner: e.target.value })} />
            </label>
            <div className="flex items-end"><button type="submit" className={btn.primary}>Log issue</button></div>
          </form>
        </Card>
        <Card title="Issues log" right={<Segmented label="Show" value={filter} onChange={setFilter} options={[["open", "Open"], ["overdue", "Past deadline"], ["all", "All"]]} />} className="p-0 [&>div:first-child]:px-5 [&>div:first-child]:pt-5">
          <div className="overflow-x-auto">
            <table className={T.table}>
              <thead><tr>{["Logged", "Rep", "Issue", "Owner", "Deadline", "Status", "Verification"].map((h, i) => <th key={h} className={`${T.th} ${i === 0 ? "pl-5" : ""}`}>{h}</th>)}</tr></thead>
              <tbody>
                {list.map((i) => (
                  <tr key={i.id}>
                    <td className={`${T.td} pl-5 font-mono text-[12px]`}>{i.logged}</td>
                    <td className={T.td}><div className="font-medium">{i.rep || "Whole area"}</div><div className="text-[12px] text-muted">{i.subregion}</div></td>
                    <td className={T.td}><div>{i.issue_type} {i.source === "auto" && <Chip>From SFA</Chip>}</div><div className="max-w-[260px] text-[12px] text-muted">{i.detail}</div></td>
                    <td className={T.td}>{i.owner}</td>
                    <td className={`${T.td} whitespace-nowrap font-mono text-[12px] ${i.overdue ? "t-act" : ""}`}>{i.deadline_label}</td>
                    <td className={T.td}>
                      <div className="flex flex-col gap-1"><Chip tone={stateTone(i.state)}>{i.state}</Chip>
                        <select aria-label="Status" className={`${input} min-h-7 py-0.5 text-[12px]`} value={i.status} onChange={(e) => update(i, { status: e.target.value }, `Marked ${e.target.value.toLowerCase()}`)}>
                          {["Open", "In progress", "Resolved"].map((s) => <option key={s}>{s}</option>)}
                        </select></div>
                    </td>
                    <td className={T.td}><input aria-label="Verification" className={`${input} w-48`} defaultValue={i.verification} placeholder="Outcome" onBlur={(e) => e.target.value !== (i.verification ?? "") && update(i, { verification: e.target.value }, "Verification saved")} /></td>
                  </tr>
                ))}
                {!list.length && <tr><td colSpan={7} className={`${T.td} py-10 text-center text-muted`}>{filter === "all" ? "No issues logged." : "Nothing open. Every case is resolved."}</td></tr>}
              </tbody>
            </table>
          </div>
        </Card>
      </div>
      <Card title="Intervention playbook" className="p-0 [&>div:first-child]:px-5 [&>div:first-child]:pt-5">
        <div className="overflow-x-auto">
          <table className={T.table}>
            <thead><tr><th className={`${T.th} pl-5`}>Issue</th><th className={T.th}>Proposed intervention</th><th className={T.th}>Responsible</th></tr></thead>
            <tbody>{Object.entries(pb).map(([k, [w, o]]) => <tr key={k}><td className={`${T.td} pl-5 font-medium`}>{k}</td><td className={T.td}>{w}</td><td className={`${T.td} text-muted`}>{o}</td></tr>)}</tbody>
          </table>
        </div>
      </Card>
    </>
  );
}

export default function Issues() {
  return <Suspense fallback={<LoadingPage />}><IssuesInner /></Suspense>;
}
