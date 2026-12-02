"use client";

import { useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Database, FileUp, Loader2, RefreshCw, XCircle } from "lucide-react";
import clsx from "clsx";
import { api, type UploadResult } from "@/lib/api";
import { useApp, useDashboard } from "@/lib/state";
import { clock, F, longDate, nowMin, toMin, todayISO } from "@/lib/format";
import { useAuth } from "@/lib/auth";
import { NoAccess, Card, Chip, LoadingPage, PageHead, T, input } from "@/components/ui";

const GUIDE: [string, string, string][] = [
  ["Sales by reps", "Every checkpoint", "Visits, unique successful visits, sales and check-in times per rep. Each upload adds a point to the day's timeline."],
  ["Export master (order lines)", "Every checkpoint", "Order lines with SKU, cases, value and time. Drives LPPC, focus lines, hourly sales and the order dots on the rep tracker."],
  ["Rep status (KIMFAY SAT)", "Morning, and when it changes", "Off days, leave and unwell reps. Creates \"Not active\" cases."],
  ["Off-route requests", "When there are any", "Creates off-route cases."],
  ["Route plan", "When routes change", "Fills in route names for reps with no orders yet."],
  ["Leave management", "Each morning, or when leave changes", "Marks reps on approved leave (no action needed) and flags pending requests to approve or decline."],
  ["DSR monthly targets", "Once a month or when revised", "Value, TP + Serviettes, LPPC and outlet targets per rep."],
];

function DataPageInner() {
  const { data: d, isLoading } = useDashboard();
  const { toast, setFilters } = useApp();
  const qc = useQueryClient();
  const fileRef = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const [busy, setBusy] = useState(false);
  const [pulled, setPulled] = useState("");
  const [results, setResults] = useState<UploadResult[] | null>(null);
  const uploads = useQuery({ queryKey: ["uploads"], queryFn: api.uploads, staleTime: 15_000 });
  const targets = useQuery({ queryKey: ["targets"], queryFn: api.targets, staleTime: 60_000 });
  const sources = useQuery({ queryKey: ["sources"], queryFn: api.sources, staleTime: 3_600_000 });

  if (isLoading || !d) return <LoadingPage />;
  const isToday = d.day === todayISO();

  const send = async (list: FileList | File[] | null) => {
    const files = Array.from(list ?? []);
    if (!files.length) return;
    setBusy(true);
    setResults(null);
    try {
      const r = await api.upload(files, pulled ? `${d.day}T${pulled}` : undefined);
      setResults(r.results);
      const ok = r.results.filter((x) => x.status === "ok");
      const skipped = r.results.filter((x) => x.status === "skipped").length;
      toast(`${ok.length} merged${skipped ? `, ${skipped} already loaded` : ""}${r.results.length - ok.length - skipped ? `, ${r.results.length - ok.length - skipped} not loaded` : ""}`);
      const sales = ok.find((x) => x.kind === "sales_by_reps");
      if (sales?.data_date) setFilters({ day: sales.data_date });
      await Promise.all([qc.invalidateQueries({ queryKey: ["dashboard"] }), qc.invalidateQueries({ queryKey: ["uploads"] }), qc.invalidateQueries({ queryKey: ["targets"] })]);
    } catch (e) {
      toast(`Upload failed: ${(e as Error).message}`);
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const n = nowMin();
  return (
    <>
      <PageHead title="Data uploads" sub="This copy pulls its data straight from the SFA database every 20 minutes, 8:00 AM to 9:00 PM. Uploads below still work, e.g. for the monthly targets file." />
      <SfaCard />
      <div className="grid gap-5 xl:grid-cols-[1fr_1.3fr]">
        <Card title={`Checkpoints · ${longDate(d.day)}`}>
          <ol className="flex flex-col">
            {d.schedule.map((c) => {
              let state = `Reminder ${clock(c.notify_at)}`, tone: "good" | "watch" | "act" | null = null;
              if (c.uploaded) { state = `Uploaded ${clock(c.pulled)}`; tone = "good"; }
              else if (!isToday) { state = "No upload"; tone = "act"; }
              else if (n > toMin(c.time) + 30) { state = "Missed"; tone = "act"; }
              else if (n >= toMin(c.notify_at)) { state = "Due now"; tone = "watch"; }
              return (
                <li key={c.time} className="grid grid-cols-[92px_1fr_auto] items-center gap-3 border-b border-line py-3 last:border-0">
                  <span className="num text-lg font-semibold">{c.label}</span>
                  <span className="text-[13px] text-muted">{c.focus}</span>
                  <Chip tone={tone}>{state}</Chip>
                </li>
              );
            })}
          </ol>
        </Card>
        <Card title="Upload exports" note="Drop several files at once. Each is recognised from its columns and merged with what's already loaded: new records are added, changed ones updated, nothing is lost if a file covers a shorter window, and a file you've already loaded is skipped.">
          <button type="button" onClick={() => fileRef.current?.click()} onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
            onDrop={(e) => { e.preventDefault(); setOver(false); send(e.dataTransfer.files); }}
            className={clsx("flex w-full flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed px-6 py-10 text-center transition-colors",
              over ? "border-accent bg-accent-soft" : "border-line bg-panel-2 hover:border-accent/60")}>
            {busy ? <Loader2 className="size-8 animate-spin text-accent" /> : <FileUp className="size-8 text-accent" />}
            <span className="text-base font-semibold">{busy ? "Loading files…" : "Drop SFA exports here, or click to choose"}</span>
            <span className="text-[13px] text-muted">CSV or Excel: sales by reps, export master, rep status, off-route, route plan, leave management, targets</span>
          </button>
          <input ref={fileRef} type="file" multiple accept=".csv,.xlsx" hidden onChange={(e) => send(e.target.files)} />
          <div className="mt-3 flex flex-wrap items-center gap-3 text-[13px] text-muted">
            <label className="flex items-center gap-2">Pulled at <input type="time" className={input} value={pulled} onChange={(e) => setPulled(e.target.value)} /></label>
            <span>Leave blank to read the time from the file name.</span>
          </div>
          {results && (
            <ul className="mt-4 flex flex-col gap-2">
              {results.map((r) => (
                <li key={r.filename} className="flex items-start gap-3 rounded-xl border border-line p-3 text-[13px]">
                  {r.status === "ok" ? <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-good" /> : r.status === "skipped" ? <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-muted" /> : <XCircle className="mt-0.5 size-4 shrink-0 text-act" />}
                  <div className="min-w-0"><div className="truncate font-medium">{r.filename}</div><div className="text-muted">{r.label ?? "Not recognised"}{r.pulled_at ? ` · pulled ${clock(r.pulled_at.slice(11, 16))}` : ""} · {r.message}</div></div>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <Card title="Which files to export" className="p-0 [&>div:first-child]:px-5 [&>div:first-child]:pt-5">
        <div className="overflow-x-auto"><table className={T.table}><thead><tr><th className={`${T.th} pl-5`}>Export</th><th className={T.th}>When</th><th className={T.th}>What it gives the dashboard</th></tr></thead>
          <tbody>{GUIDE.map(([a, w, x]) => <tr key={a}><td className={`${T.td} pl-5 font-medium`}>{a}</td><td className={`${T.td} whitespace-nowrap`}>{w}</td><td className={`${T.td} text-muted`}>{x}</td></tr>)}</tbody></table></div>
      </Card>

      <div className="grid gap-5 xl:grid-cols-2">
        <Card title={`Targets loaded for ${d.month ?? todayISO().slice(0, 7)}`} className="p-0 [&>div:first-child]:px-5 [&>div:first-child]:pt-5">
          <div className="max-h-80 overflow-auto"><table className={T.table}><thead><tr><th className={`${T.th} pl-5`}>Subregion</th><th className={`${T.th} ${T.n}`}>Reps</th><th className={`${T.th} ${T.n} pr-5`}>Monthly value</th></tr></thead>
            <tbody>{(targets.data ?? []).filter((t) => t.month === (d.month ?? todayISO().slice(0, 7))).map((t) => <tr key={t.subregion}><td className={`${T.td} pl-5`}>{t.subregion}</td><td className={`${T.td} ${T.n}`}>{t.reps}</td><td className={`${T.td} ${T.n} pr-5`}>{F.kes(t.value)}</td></tr>)}
              {targets.data && !targets.data.length && <tr><td colSpan={3} className={`${T.td} pl-5 text-muted`}>No targets loaded. Upload the DSR monthly targets workbook.</td></tr>}</tbody></table></div>
        </Card>
        <Card title="Data sources" note="Every feed is a file upload for now. When the SFA API is connected, each switches to a live feed and uploads become the fallback.">
          <ul className="flex flex-col divide-y divide-line">{(sources.data ?? []).map((s) => <li key={s.kind} className="flex items-center justify-between py-2.5 text-[13.5px]"><span>{s.label}</span><Chip tone={s.mode === "upload" ? null : "good"}>{s.mode === "upload" ? "File upload" : "Live API"}</Chip></li>)}</ul>
        </Card>
      </div>

      <Card title="Upload history" className="p-0 [&>div:first-child]:px-5 [&>div:first-child]:pt-5">
        <div className="max-h-[420px] overflow-auto"><table className={T.table}><thead><tr>{["Uploaded", "File", "Type", "Day", "Pulled", "Result"].map((h, i) => <th key={h} className={`${T.th} ${i === 0 ? "pl-5" : ""}`}>{h}</th>)}</tr></thead>
          <tbody>{(uploads.data ?? []).map((u) => (
            <tr key={u.id}><td className={`${T.td} pl-5 whitespace-nowrap font-mono text-[12px]`}>{u.uploaded_at.replace("T", " ").slice(0, 16)}</td><td className={`${T.td} max-w-[260px] truncate`}>{u.filename}</td><td className={T.td}>{u.kind ?? "—"}</td>
              <td className={`${T.td} font-mono text-[12px]`}>{u.data_date ?? "—"}</td><td className={`${T.td} font-mono text-[12px]`}>{u.pulled_at?.slice(11, 16) ?? "—"}</td>
              <td className={T.td}><Chip tone={u.status === "ok" ? "good" : u.status === "skipped" ? null : "act"}>{u.status === "ok" ? "Merged" : u.status === "skipped" ? "Already loaded" : "Error"}</Chip> <span className="text-[12px] text-muted">{u.message}</span></td></tr>
          ))}</tbody></table></div>
      </Card>
    </>
  );
}

/** The SFA database sync: last run, next run, and a button to pull now. */
function SfaCard() {
  const qc = useQueryClient();
  const { toast } = useApp();
  const q = useQuery({ queryKey: ["sfa-status"], queryFn: api.sfaStatus, refetchInterval: 60_000 });
  const [busy, setBusy] = useState(false);
  const last = q.data?.last;
  const now = async () => {
    setBusy(true);
    try {
      const r = await api.sfaSyncNow();
      toast(r.ok ? "Pulled from the SFA database" : `Sync failed: ${r.message}`);
      qc.invalidateQueries();
    } catch (e) { toast(`Sync failed: ${(e as Error).message}`); } finally { setBusy(false); }
  };
  return (
    <Card title={<span className="flex items-center gap-2"><Database className="size-4 text-accent" />SFA database sync</span>}
      note={q.data ? `Every ${q.data.every} minutes, ${q.data.window}. ${q.data.next ? `Next run about ${clock(q.data.next)}.` : "No more runs today; it starts again at 8:00 AM."}` : "…"}
      right={<button type="button" disabled={busy} onClick={now} className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-3 py-1.5 text-sm font-medium text-white disabled:opacity-50">
        {busy ? <Loader2 className="size-4 animate-spin" /> : <RefreshCw className="size-4" />}{busy ? "Pulling…" : "Sync now"}</button>}>
      {last ? (
        <div className="flex flex-col gap-2 text-[13px]">
          <div className="flex items-center gap-2">
            {last.status === "ok" ? <CheckCircle2 className="size-4 text-good" /> : <XCircle className="size-4 text-act" />}
            <b>Last run {last.uploaded_at.slice(11, 16)}</b><span className="text-muted">for {longDate(last.data_date)}</span>
          </div>
          <p className="text-muted">{last.message}</p>
          <details className="text-[12.5px]"><summary className="cursor-pointer text-accent">Recent runs</summary>
            <ul className="mt-1 flex flex-col gap-0.5">{q.data?.runs.map((r, i) => <li key={i}><span className={r.status === "ok" ? "t-good" : "t-act"}>{r.status === "ok" ? "✓" : "✗"}</span> {r.uploaded_at.slice(0, 16).replace("T", " ")} · {r.data_date}</li>)}</ul>
          </details>
        </div>
      ) : <p className="text-[13px] text-muted">No runs yet.</p>}
    </Card>
  );
}

export default function Guarded() {
  const { user } = useAuth();
  return user.role === "admin" ? <DataPageInner /> : <NoAccess />;
}
