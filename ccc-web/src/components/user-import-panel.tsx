"use client";

import { useRef, useState } from "react";
import { CheckCircle2, Download, FileSpreadsheet, Upload, X } from "lucide-react";
import { api, type ImportUserRow, type ImportUsersResult } from "@/lib/api";
import { downloadCredentials, downloadUserTemplate, readUserSheet } from "@/lib/user-import";
import { Card, Chip, T, btn, input } from "./ui";

/**
 * Admin: create many accounts at once from an Excel or CSV sheet.
 * 1. download the template, 2. choose the filled sheet (every row is checked on the server, nothing saved),
 * 3. create the rows that passed, 4. download the credentials sheet with the temporary passwords.
 */
export function UserImportPanel({ roles, regions, reps, onClose, onCreated, toast }: {
  roles: Record<string, string>; regions: Record<string, string[]>; reps: { rep: string; subregion: string }[];
  onClose: () => void; onCreated: () => void; toast: (m: string) => void;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState("");
  const [rows, setRows] = useState<ImportUserRow[] | null>(null);
  const [check, setCheck] = useState<ImportUsersResult | null>(null);
  const [done, setDone] = useState<ImportUsersResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [signInAt, setSignInAt] = useState(() => (typeof window !== "undefined" ? window.location.origin : ""));

  const choose = async (f: File | undefined) => {
    if (!f) return;
    setError(""); setCheck(null); setDone(null); setRows(null); setFileName(f.name); setBusy(true);
    try {
      const r = await readUserSheet(f);
      setRows(r);
      setCheck(await api.importUsers(r, true));
    } catch (err) { setError((err as Error).message); } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };
  const create = async () => {
    if (!rows) return;
    setBusy(true); setError("");
    try {
      const r = await api.importUsers(rows, false);
      setDone(r); setCheck(null);
      onCreated();
      toast(`${r.created} account${r.created === 1 ? "" : "s"} created`);
    } catch (err) { setError((err as Error).message); } finally { setBusy(false); }
  };

  const shown = done ?? check;
  const host = (() => { try { return new URL(signInAt).hostname; } catch { return ""; } })();

  return (
    <Card title="Import users from Excel or CSV" note="Create many accounts at once. Nothing is saved until you press Create."
      right={<button type="button" className={btn.ghost} onClick={onClose} aria-label="Close import"><X className="size-4" /></button>}>
      <ol className="grid gap-3 text-sm md:grid-cols-3">
        <li className="rounded-xl border border-line p-4">
          <div className="font-semibold">1. Get the template</div>
          <p className="mt-1 text-[12.5px] text-muted">Columns: Name, Email, Role, Regions (RSM), Subregions (ASM), Rep (DSR), Password (optional), Active. Its Help, Regions and Reps sheets list the allowed values.</p>
          <button type="button" className={`${btn.ghost} mt-3`} onClick={() => downloadUserTemplate(roles, regions, reps).catch((e) => toast((e as Error).message))}><Download className="size-4" />Download template</button>
        </li>
        <li className="rounded-xl border border-line p-4">
          <div className="font-semibold">2. Choose the filled sheet</div>
          <p className="mt-1 text-[12.5px] text-muted">An .xlsx or .csv file. Columns can be in any order. Every row is checked first; nothing is saved yet.</p>
          <input ref={fileRef} type="file" accept=".xlsx,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" className="hidden" onChange={(e) => choose(e.target.files?.[0])} />
          <button type="button" disabled={busy} className={`${btn.primary} mt-3`} onClick={() => fileRef.current?.click()}><Upload className="size-4" />{busy && !rows ? "Reading…" : "Choose file"}</button>
          {fileName && <div className="mt-2 flex items-center gap-1.5 truncate text-[12.5px] text-muted"><FileSpreadsheet className="size-3.5 shrink-0" />{fileName}</div>}
        </li>
        <li className="rounded-xl border border-line p-4">
          <div className="font-semibold">3. Create and hand out</div>
          <p className="mt-1 text-[12.5px] text-muted">Rows with problems are skipped. Blank passwords are generated. Everyone chooses their own password at first sign-in.</p>
          <label className="mt-3 flex flex-col gap-1 text-[12px] text-muted">Sign-in address for the credentials sheet
            <input className={input} value={signInAt} onChange={(e) => setSignInAt(e.target.value)} />
          </label>
          {(host === "localhost" || host === "127.0.0.1") && <p className="mt-1 text-[12px] text-watch">This address only works on this laptop. For phones on the office Wi-Fi use the laptop&apos;s network address, e.g. http://192.168.10.70:3000.</p>}
        </li>
      </ol>

      {error && <p role="alert" className="mt-4 rounded-lg bg-act-bg px-3 py-2 text-sm text-act">{error}</p>}

      {shown && (
        <div className="mt-5">
          <div className="mb-3 flex flex-wrap items-center gap-2">
            {done ? (
              <>
                <span className="flex items-center gap-2 text-sm font-semibold text-good"><CheckCircle2 className="size-4" />{done.created} account{done.created === 1 ? "" : "s"} created</span>
                {done.problems > 0 && <Chip tone="act">{done.problems} skipped</Chip>}
                {done.created > 0 && <button type="button" className={`${btn.primary} ml-auto`} onClick={() => downloadCredentials(done, signInAt).catch((e) => toast((e as Error).message))}><Download className="size-4" />Download credentials (Excel)</button>}
              </>
            ) : (
              <>
                <Chip tone="good">{shown.ok} ready</Chip>
                {shown.problems > 0 && <Chip tone="act">{shown.problems} with problems</Chip>}
                <span className="text-[12.5px] text-muted">{shown.problems > 0 ? "Fix them in the sheet and choose it again, or create the ready ones now." : "All rows look right."}</span>
                <button type="button" disabled={busy || shown.ok === 0} className={`${btn.primary} ml-auto`} onClick={create}>{busy ? "Creating…" : `Create ${shown.ok} account${shown.ok === 1 ? "" : "s"}`}</button>
              </>
            )}
          </div>
          {done && done.created > 0 && <p className="mb-3 rounded-lg bg-watch-bg px-3 py-2 text-[12.5px] text-watch">Download the credentials now: the temporary passwords are not shown again. If one is lost, use Reset password on that person.</p>}
          <div className="max-h-[420px] overflow-auto rounded-xl border border-line">
            <table className={T.table}>
              <thead className="sticky top-0 bg-panel"><tr><th className={`${T.th} pl-4`}>Row</th><th className={T.th}>Name</th><th className={T.th}>Email</th><th className={T.th}>Role</th><th className={T.th}>Sees</th><th className={`${T.th} pr-4`}>Check</th></tr></thead>
              <tbody>
                {shown.rows.map((r) => (
                  <tr key={r.row}>
                    <td className={`${T.td} pl-4 text-muted`}>{r.row}</td>
                    <td className={T.td}>{r.name || "—"}</td>
                    <td className={T.td}>{r.email || "—"}</td>
                    <td className={T.td}>{r.role_label || "—"}</td>
                    <td className={T.td}>{r.role === "rsm" ? r.regions.join(", ") : r.role === "asm" ? r.subregions.join(", ") : r.role === "dsr" ? r.rep_key ?? "—" : r.role ? "All regions" : "—"}</td>
                    <td className={`${T.td} pr-4`}>
                      {r.errors.length ? <ul className="text-[12.5px] text-act">{r.errors.map((e) => <li key={e}>{e}</li>)}</ul>
                        : r.created ? <Chip tone="good">Created</Chip> : done ? <Chip tone="act">Skipped</Chip> : <Chip tone="good">Ready</Chip>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </Card>
  );
}
