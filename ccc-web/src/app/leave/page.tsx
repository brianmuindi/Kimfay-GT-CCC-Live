"use client";

import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarCheck, UserMinus } from "lucide-react";
import { api, type LeaveEntry } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useApp } from "@/lib/state";
import { Card, Chip, LoadingPage, NoAccess, PageHead, Segmented, T, btn, input } from "@/components/ui";

const CATEGORIES = ["Annual Leave", "Sick Leave", "Compassionate Leave", "Maternity Leave", "Paternity Leave", "Off Day", "Other"];
const fmt = (d: string) => new Date(`${d}T00:00`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
const range = (a: string, b: string) => (a === b ? fmt(a) : `${fmt(a)} – ${fmt(b)}`);

function LeaveInner() {
  const { toast } = useApp();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["rep-status"], queryFn: api.repStatus });
  const [mode, setMode] = useState<"leave" | "left">("leave");
  const [repKey, setRepKey] = useState("");
  const [category, setCategory] = useState(CATEGORIES[0]);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [leftOn, setLeftOn] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  const day = q.data?.day ?? "";
  const reps = q.data?.reps ?? [];
  const leave = q.data?.leave ?? [];
  // pending SFA requests still current, and not already covered by leave set here
  const pending = useMemo(() => leave.filter((l) => l.source === "SFA" && l.status !== "Approved" && !["Rejected", "Declined", "Cancelled"].includes(l.status) && l.to >= day
    && !leave.some((c) => c.source === "CCC" && c.rep_key === l.rep_key && c.from <= l.to && c.to >= l.from)), [leave, day]);
  const current = leave.filter((l) => l.status === "Approved" && l.to >= day);
  const past = leave.filter((l) => l.status === "Approved" && l.to < day).slice(0, 15);

  if (q.isLoading || !q.data) return <LoadingPage />;
  const rep = reps.find((r) => r.key === repKey);

  const refresh = () => { qc.invalidateQueries({ queryKey: ["rep-status"] }); qc.invalidateQueries({ queryKey: ["dashboard"] }); };
  const run = async (fn: () => Promise<unknown>, done: string) => {
    setBusy(true);
    try { await fn(); toast(done); refresh(); } catch (e) { toast((e as Error).message); } finally { setBusy(false); }
  };
  const save = () => {
    if (!rep) return toast("Pick a rep first.");
    if (mode === "leave") {
      if (!from || !to) return toast("Set the first and last day of leave.");
      run(() => api.saveLeave({ rep_key: rep.key, rep: rep.rep, category, from, to, note }), `${rep.rep} marked on leave, ${range(from, to)}`)
        .then(() => { setFrom(""); setTo(""); setNote(""); });
    } else {
      if (!leftOn) return toast("Set the day they left.");
      run(() => api.saveExit({ rep_key: rep.key, rep: rep.rep, left_on: leftOn, note }), `${rep.rep} marked as left from ${fmt(leftOn)}`)
        .then(() => { setLeftOn(""); setNote(""); });
    }
  };
  const confirm = (l: LeaveEntry) => run(() => api.saveLeave({ rep_key: l.rep_key, rep: l.rep, category: l.category, from: l.from, to: l.to, note: "Confirmed in the CCC" }),
    `${l.rep}'s leave confirmed, ${range(l.from, l.to)}`);

  const leaveRow = (l: LeaveEntry) => (
    <tr key={l.id}>
      <td className={`${T.td} pl-5 font-medium`}>{l.rep}</td>
      <td className={T.td}>{l.category}</td>
      <td className={T.td}>{range(l.from, l.to)}</td>
      <td className={T.td}><Chip tone={l.source === "CCC" ? "good" : undefined}>{l.source === "CCC" ? "Set in CCC" : "SFA"}</Chip></td>
      <td className={`${T.td} text-[12.5px] text-muted`}>{l.by || "—"}{l.note ? ` · ${l.note}` : ""}</td>
      <td className={`${T.td} pr-5 text-right`}>
        {l.source === "CCC" && <button type="button" disabled={busy} className="text-[12.5px] font-medium text-act hover:underline"
          onClick={() => window.confirm(`Remove ${l.rep}'s leave (${range(l.from, l.to)})?`) && run(() => api.deleteLeave(l.id), "Leave removed")}>Remove</button>}
      </td>
    </tr>
  );

  return (
    <>
      <PageHead title="Leave and exits"
        sub="Mark a rep on leave, or as having left the company. Reps on leave drop out of their area's targets and get no coaching questions for those days. Reps who have left drop out of the CCC from the day they left. Leave from the SFA export shows here too." />

      <Card title="Update a rep's status">
        <div className="flex flex-col gap-4">
          <Segmented label="Status" value={mode} onChange={setMode} options={[["leave", "On leave"], ["left", "Left the company"]]} />
          <div className="grid gap-3 md:grid-cols-4">
            <label className="flex flex-col gap-1 text-[12px] text-muted md:col-span-2">Rep
              <select className={input} value={repKey} onChange={(e) => setRepKey(e.target.value)}>
                <option value="">Choose a rep…</option>
                {reps.map((r) => <option key={r.key} value={r.key}>{r.rep} · {r.subregion}</option>)}
              </select>
            </label>
            {mode === "leave" ? (
              <>
                <label className="flex flex-col gap-1 text-[12px] text-muted">Type
                  <select className={input} value={category} onChange={(e) => setCategory(e.target.value)}>{CATEGORIES.map((c) => <option key={c}>{c}</option>)}</select>
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <label className="flex flex-col gap-1 text-[12px] text-muted">From<input type="date" className={input} value={from} onChange={(e) => { setFrom(e.target.value); if (!to || to < e.target.value) setTo(e.target.value); }} /></label>
                  <label className="flex flex-col gap-1 text-[12px] text-muted">To<input type="date" className={input} value={to} min={from} onChange={(e) => setTo(e.target.value)} /></label>
                </div>
              </>
            ) : (
              <label className="flex flex-col gap-1 text-[12px] text-muted">Left on (first day not working)<input type="date" className={input} value={leftOn} onChange={(e) => setLeftOn(e.target.value)} /></label>
            )}
            <label className="flex flex-col gap-1 text-[12px] text-muted md:col-span-3">Note (optional)<input className={input} value={note} onChange={(e) => setNote(e.target.value)} placeholder={mode === "leave" ? "e.g. approved by phone, cover by …" : "e.g. resigned, route handed to …"} /></label>
            <div className="flex items-end"><button type="button" className={`${btn.primary} w-full justify-center`} disabled={busy || !repKey} onClick={save}>
              {mode === "leave" ? <><CalendarCheck className="size-4" />Mark on leave</> : <><UserMinus className="size-4" />Mark as left</>}
            </button></div>
          </div>
        </div>
      </Card>

      {pending.length > 0 && (
        <Card title={`Waiting for approval in the SFA · ${pending.length}`} note="These reps asked for leave in the SFA and it is not approved yet. They already count as on leave (out of targets and questions). Confirm here to record the leave in the CCC, or approve it in the SFA; a declined request brings the rep back on the next upload."
          className="p-0 [&>div:first-child]:px-5 [&>div:first-child]:pt-5">
          <div className="overflow-x-auto"><table className="w-full text-sm"><tbody>
            {pending.map((l) => (
              <tr key={l.id}>
                <td className={`${T.td} pl-5 font-medium`}>{l.rep}</td>
                <td className={T.td}>{l.category}</td>
                <td className={T.td}>{range(l.from, l.to)}</td>
                <td className={`${T.td} text-[12.5px] text-muted`}>{l.note || "—"}</td>
                <td className={`${T.td} pr-5 text-right`}><button type="button" className={btn.ghost} disabled={busy} onClick={() => confirm(l)}><CalendarCheck className="size-4" />Confirm leave</button></td>
              </tr>
            ))}
          </tbody></table></div>
        </Card>
      )}

      <Card title={`On leave now or coming up · ${current.length}`} className="p-0 [&>div:first-child]:px-5 [&>div:first-child]:pt-5">
        {current.length ? (
          <div className="overflow-x-auto"><table className="w-full text-sm">
            <thead><tr><th className={`${T.th} pl-5`}>Rep</th><th className={T.th}>Type</th><th className={T.th}>Dates</th><th className={T.th}>From</th><th className={T.th}>By / note</th><th className={`${T.th} pr-5`} /></tr></thead>
            <tbody>{current.map(leaveRow)}</tbody>
          </table></div>
        ) : <p className="px-5 pb-5 text-[13px] text-muted">No approved leave from today on.</p>}
      </Card>

      <Card title={`Left the company · ${q.data.exits.length}`} className="p-0 [&>div:first-child]:px-5 [&>div:first-child]:pt-5">
        {q.data.exits.length ? (
          <div className="overflow-x-auto"><table className="w-full text-sm"><tbody>
            {q.data.exits.map((x) => (
              <tr key={x.rep_key}>
                <td className={`${T.td} pl-5 font-medium`}>{x.rep}</td>
                <td className={T.td}>From {fmt(x.left_on)}</td>
                <td className={`${T.td} text-[12.5px] text-muted`}>{x.set_by || "—"}{x.note ? ` · ${x.note}` : ""}</td>
                <td className={`${T.td} pr-5 text-right`}><button type="button" disabled={busy} className="text-[12.5px] font-medium text-act hover:underline"
                  onClick={() => window.confirm(`Undo: bring ${x.rep} back into the CCC?`) && run(() => api.deleteExit(x.rep_key), `${x.rep} is back in the CCC`)}>Undo</button></td>
              </tr>
            ))}
          </tbody></table></div>
        ) : <p className="px-5 pb-5 text-[13px] text-muted">No one marked as left.</p>}
      </Card>

      {past.length > 0 && (
        <Card title="Recent leave" className="p-0 [&>div:first-child]:px-5 [&>div:first-child]:pt-5">
          <div className="overflow-x-auto"><table className="w-full text-sm"><tbody>{past.map(leaveRow)}</tbody></table></div>
        </Card>
      )}
    </>
  );
}

export default function LeavePage() {
  const { user } = useAuth();
  return user.role === "admin" ? <LeaveInner /> : <NoAccess />;
}
