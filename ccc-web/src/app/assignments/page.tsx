"use client";

import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Search } from "lucide-react";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useApp } from "@/lib/state";
import { Card, Chip, LoadingPage, NoAccess, PageHead, T, btn, input } from "@/components/ui";

function AssignmentsInner() {
  const { toast } = useApp();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["reps-assign"], queryFn: api.reps });
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [find, setFind] = useState("");
  const [onlyOpen, setOnlyOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [hideLeft, setHideLeft] = useState(true);
  const [leaving, setLeaving] = useState<string | null>(null);
  const [leftDate, setLeftDate] = useState<Record<string, string>>({});
  useEffect(() => { if (q.data) setDraft({ ...q.data.assignments }); }, [q.data]);

  const groups = useMemo(() => {
    const g: Record<string, string[]> = {};
    (q.data?.subregions ?? []).forEach((x) => { (g[x.region] ??= []).push(x.subregion); });
    return g;
  }, [q.data]);
  if (q.isLoading || !q.data) return <LoadingPage />;

  const changed = JSON.stringify(Object.entries(draft).filter(([, v]) => v).sort()) !== JSON.stringify(Object.entries(q.data.assignments).sort());
  const unassigned = q.data.reps.filter((r) => !draft[r.key] && r.subregion.includes("not yet assigned"));
  const rows = q.data.reps.filter((r) => (!find || `${r.rep} ${r.sfa_region} ${r.subregion}`.toLowerCase().includes(find.toLowerCase())) && (!onlyOpen || (!draft[r.key] && r.subregion.includes("not yet assigned"))) && (!hideLeft || !r.left_on));

  const repRows = q.data.reps;
  const dayMs = (d: string) => new Date(`${d}T00:00`).getTime();
  const fmt = (d: string) => new Date(`${d}T00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
  const idleDays = (r: (typeof repRows)[number]) => (r.last_active && q.data.day ? Math.round((dayMs(q.data.day) - dayMs(r.last_active)) / 86400000) : null);
  const status = (r: (typeof repRows)[number]): [string, "good" | "watch" | "act" | undefined] => {
    if (r.left_on) return [`Left from ${fmt(r.left_on)}`, undefined];
    if (r.on_leave) return [`On leave: ${r.on_leave}`, "watch"];
    const idle = idleDays(r);
    if (!r.last_active) return ["Never checked in", "act"];
    if (idle != null && idle >= 7) return [`No check-in since ${fmt(r.last_active)}`, "act"];
    return ["Active", "good"];
  };
  const markLeft = async (r: (typeof repRows)[number]) => {
    const date = leftDate[r.key];
    if (!date) return;
    setBusy(true);
    try {
      await api.saveExit({ rep_key: r.key, rep: r.rep, left_on: date, note: "Marked on Rep assignments" });
      toast(`${r.rep} marked as left from ${fmt(date)}. They drop out of every page, target and question from that day.`);
      setLeaving(null);
      await Promise.all([qc.invalidateQueries({ queryKey: ["reps-assign"] }), qc.invalidateQueries({ queryKey: ["dashboard"] })]);
    } catch (e) { toast(`Could not save: ${(e as Error).message}`); } finally { setBusy(false); }
  };
  const undoLeft = async (r: (typeof repRows)[number]) => {
    setBusy(true);
    try {
      await api.deleteExit(r.key);
      toast(`${r.rep} is back in the CCC.`);
      await Promise.all([qc.invalidateQueries({ queryKey: ["reps-assign"] }), qc.invalidateQueries({ queryKey: ["dashboard"] })]);
    } catch (e) { toast(`Could not save: ${(e as Error).message}`); } finally { setBusy(false); }
  };
  const nextDay = (d: string) => { const t = new Date(`${d}T00:00`); t.setDate(t.getDate() + 1); return t.toISOString().slice(0, 10); };
  const stale = repRows.filter((r) => !r.left_on && !r.on_leave && (!r.last_active || (idleDays(r) ?? 0) >= 7));

  const save = async () => {
    setBusy(true);
    try {
      const clean = Object.fromEntries(Object.entries(draft).filter(([, v]) => v));
      await api.saveSettings({ rep_assignments: clean });
      toast("Rep assignments saved");
      await Promise.all([qc.invalidateQueries({ queryKey: ["reps-assign"] }), qc.invalidateQueries({ queryKey: ["dashboard"] })]);
    } catch (e) { toast(`Could not save: ${(e as Error).message}`); } finally { setBusy(false); }
  };

  return (
    <>
      <PageHead title="Rep assignments" sub="Which subregion each rep counts under, and whether they are still with us. The SFA's region is used unless you set one here (needed for Coast). Mark a rep who has been dropped as left: from that day they leave every page, target and question; earlier days stay as they were."
        right={<button type="button" className={btn.primary} disabled={!changed || busy} onClick={save}>{busy ? "Saving…" : "Save assignments"}</button>} />
      {unassigned.length > 0 && (
        <div className="rounded-2xl border border-watch bg-watch-bg px-5 py-4 text-sm">
          <b>{unassigned.length} {unassigned.length === 1 ? "rep needs" : "reps need"} a subregion:</b> {unassigned.map((r) => r.rep).join(", ")}. Until then they count under the Coast region as &ldquo;Coast (not yet assigned)&rdquo;.
        </div>
      )}
      {stale.length > 0 && (
        <div className="rounded-2xl border border-line bg-panel-2 px-5 py-4 text-sm">
          <b>{stale.length} {stale.length === 1 ? "rep has" : "reps have"} not checked in for a week or more:</b> {stale.map((r) => `${r.rep}${r.last_active ? ` (last ${fmt(r.last_active)})` : ""}`).join(", ")}. If they have been dropped, mark them as left below.
        </div>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <label className="relative w-full sm:w-auto">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted" />
          <input className={`${input} w-full pl-8 sm:w-64`} placeholder="Find a rep or region" value={find} onChange={(e) => setFind(e.target.value)} aria-label="Find a rep or region" />
        </label>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={onlyOpen} onChange={(e) => setOnlyOpen(e.target.checked)} />Only reps still to assign</label>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={hideLeft} onChange={(e) => setHideLeft(e.target.checked)} />Hide reps who have left ({repRows.filter((r) => r.left_on).length})</label>
        <span className="text-[13px] text-muted">{q.data.reps.length} reps in the {q.data.day} sales report</span>
      </div>
      <Card className="p-0">
        <div className="max-h-[70vh] overflow-auto">
          <table className={T.table}>
            <thead><tr><th className={`${T.th} pl-5`}>Rep</th><th className={T.th}>Region in the SFA</th><th className={T.th}>Counts under</th><th className={T.th}>Region</th><th className={T.th}>Status</th><th className={`${T.th} pr-5`} /></tr></thead>
            <tbody>
              {rows.map((r) => {
                const value = draft[r.key] ?? "";
                const shown = value || r.subregion;
                const region = q.data.subregions.find((x) => x.subregion === shown)?.region ?? r.region;
                return (
                  <tr key={r.key}>
                    <td className={`${T.td} pl-5 font-medium`}>{r.rep}</td>
                    <td className={`${T.td} text-muted`}>{r.sfa_region}</td>
                    <td className={T.td}>
                      <select aria-label={`Subregion for ${r.rep}`} className={`${input} min-w-56`} value={value} onChange={(e) => setDraft({ ...draft, [r.key]: e.target.value })}>
                        <option value="">As in the SFA ({r.sfa_region === "Nairobi Cbd" ? "Nairobi CBD" : r.sfa_region})</option>
                        {Object.entries(groups).map(([rg, subs]) => (
                          <optgroup key={rg} label={rg}>{subs.filter((x) => !x.includes("not yet assigned")).map((x) => <option key={x} value={x}>{x}</option>)}</optgroup>
                        ))}
                      </select>
                    </td>
                    <td className={T.td}>{shown.includes("not yet assigned") ? <Chip tone="watch">Coast, not yet assigned</Chip> : <span>{region}{value && <span className="ml-2"><Chip tone="good">set here</Chip></span>}</span>}</td>
                    <td className={T.td}>
                      {(() => { const [label, tone] = status(r); return <Chip tone={tone}>{label}</Chip>; })()}
                      {r.last_active && !r.left_on && <div className="mt-0.5 text-[12px] text-muted">last check-in {fmt(r.last_active)}</div>}
                    </td>
                    <td className={`${T.td} pr-5 text-right`}>
                      {r.left_on ? (
                        <button type="button" disabled={busy} className="text-[12.5px] font-medium text-accent hover:underline" onClick={() => undoLeft(r)}>Undo</button>
                      ) : leaving === r.key ? (
                        <span className="inline-flex flex-wrap items-center justify-end gap-1.5">
                          <label className="text-[12px] text-muted">First day not working
                            <input type="date" className={`${input} ml-1.5 min-h-8 py-1`} value={leftDate[r.key] ?? ""} onChange={(e) => setLeftDate({ ...leftDate, [r.key]: e.target.value })} />
                          </label>
                          <button type="button" disabled={busy || !leftDate[r.key]} className={`${btn.primary} px-2.5 py-1 text-[12.5px]`} onClick={() => markLeft(r)}>Mark as left</button>
                          <button type="button" className="text-[12.5px] text-muted hover:underline" onClick={() => setLeaving(null)}>Cancel</button>
                        </span>
                      ) : (
                        <button type="button" className="whitespace-nowrap text-[12.5px] font-medium text-act hover:underline"
                          onClick={() => { setLeaving(r.key); setLeftDate({ ...leftDate, [r.key]: leftDate[r.key] ?? (r.last_active ? nextDay(r.last_active) : (q.data.day ?? "")) }); }}>Mark as left…</button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>
    </>
  );
}

export default function Assignments() {
  const { user } = useAuth();
  return user.role === "admin" ? <AssignmentsInner /> : <NoAccess />;
}
