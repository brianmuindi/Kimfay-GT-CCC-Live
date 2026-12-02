"use client";

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Copy, FileSpreadsheet, KeyRound, Pencil, Plus, Trash2, X } from "lucide-react";
import { api, type User } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useApp } from "@/lib/state";
import { Card, Chip, LoadingPage, NoAccess, PageHead, T, btn, input } from "@/components/ui";
import { UserImportPanel } from "@/components/user-import-panel";

/** A password just set by the system, shown once so the admin can pass it on. */
type Issued = { name: string; email: string; password: string; why: string };

function IssuedPassword({ issued, onClose }: { issued: Issued; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  const text = `Email: ${issued.email}\nTemporary password: ${issued.password}\nYou will be asked to choose your own password when you sign in.`;
  return (
    <div className="rise rounded-2xl border border-accent bg-accent-soft p-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="font-semibold">{issued.why}: {issued.name}</div>
          <p className="mt-1 text-[12.5px] text-muted">Pass this on to them. It is shown only now. They choose their own password at their next sign-in.</p>
        </div>
        <button type="button" className={btn.ghost} onClick={onClose} aria-label="Close"><X className="size-4" /></button>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <span className="text-sm text-muted">{issued.email}</span>
        <code className="rounded-lg bg-panel px-3 py-1.5 font-mono text-base font-semibold tracking-wider">{issued.password}</code>
        <button type="button" className={btn.ghost} onClick={async () => { try { await navigator.clipboard.writeText(text); setCopied(true); } catch { /* clipboard blocked */ } }}>
          <Copy className="size-3.5" />{copied ? "Copied" : "Copy message"}
        </button>
      </div>
    </div>
  );
}

type Draft = { id?: number; name: string; email: string; role: User["role"]; regions: string[]; subregions: string[]; active: boolean; password: string; rep_key: string };
const blank: Draft = { name: "", email: "", role: "asm", regions: [], subregions: [], active: true, password: "", rep_key: "" };

const ROLE_HELP: Record<User["role"], string> = {
  admin: "Sees everything. Uploads data, changes settings and manages users.",
  nsm: "Sees the whole country: every region, subregion and rep. Can log and update issues.",
  rsm: "Sees only the regions chosen below, with all their subregions and reps.",
  asm: "Sees only the subregions chosen below and their reps.",
  dsr: "A sales rep. Signs in to MyGTApp only, and sees only their own figures (the rep chosen below).",
  viewer: "A manager outside sales, e.g. marketing. Signs in to MyGTApp only and sees nationwide figures, by region and rep. Can't change anything.",
};

function UsersInner() {
  const { user: me } = useAuth();
  const { toast } = useApp();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["users"], queryFn: api.users });
  const reps = useQuery({ queryKey: ["reps-assign"], queryFn: api.reps, staleTime: 5 * 60_000 });
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<number | null>(null);
  const [confirmReset, setConfirmReset] = useState<number | null>(null);
  const [importing, setImporting] = useState(false);
  const [issued, setIssued] = useState<Issued | null>(null);
  const requests = useQuery({ queryKey: ["reset-requests"], queryFn: api.resetRequests, refetchInterval: 60_000 });
  if (q.isLoading || !q.data) return <LoadingPage />;
  const { users, roles, regions } = q.data;

  const repName = (k?: string | null) => reps.data?.reps.find((r) => r.key === k)?.rep ?? k ?? "—";
  const scope = (u: User) => (u.role === "rsm" ? u.regions.join(", ") : u.role === "asm" ? u.subregions.join(", ") : u.role === "dsr" ? `MyGTApp: ${repName(u.rep_key)}` : "All regions");
  const toggle = (list: string[], v: string) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft) return;
    setBusy(true);
    try {
      const body = { name: draft.name, email: draft.email, role: draft.role, regions: draft.regions, subregions: draft.subregions, active: draft.active, rep_key: draft.role === "dsr" ? draft.rep_key : null, ...(draft.password ? { password: draft.password } : {}) };
      if (draft.id) await api.updateUser(draft.id, body);
      else {
        const u = await api.createUser(body);
        setIssued({ name: u.name, email: u.email, password: u.temp_password ?? draft.password, why: "Account created" });
      }
      toast(draft.id ? "Account updated" : "Account created");
      setDraft(null);
      qc.invalidateQueries({ queryKey: ["users"] });
    } catch (err) { toast((err as Error).message); } finally { setBusy(false); }
  };
  const remove = async (u: User) => {
    try { await api.deleteUser(u.id); toast(`${u.name} removed`); setConfirmDelete(null); qc.invalidateQueries({ queryKey: ["users"] }); }
    catch (err) { toast((err as Error).message); }
  };
  const reset = async (id: number, name: string, email: string) => {
    try {
      const r = await api.resetPassword(id);
      setIssued({ name, email, password: r.temp_password, why: "Password reset" });
      setConfirmReset(null);
      qc.invalidateQueries({ queryKey: ["reset-requests"] });
      qc.invalidateQueries({ queryKey: ["users"] });
    } catch (err) { toast((err as Error).message); }
  };
  const dismiss = async (id: number) => {
    try { await api.dismissResetRequest(id); qc.invalidateQueries({ queryKey: ["reset-requests"] }); }
    catch (err) { toast((err as Error).message); }
  };
  const pending = requests.data?.requests ?? [];

  return (
    <>
      <PageHead title="Users and access" sub="Who can sign in, and what each person sees. Area managers only ever receive their own area's figures from the server."
        right={<div className="flex flex-wrap gap-2">
          <button type="button" className={btn.ghost} onClick={() => { setImporting(true); setDraft(null); }}><FileSpreadsheet className="size-4" />Import from Excel / CSV</button>
          <button type="button" className={btn.primary} onClick={() => { setDraft({ ...blank }); setImporting(false); }}><Plus className="size-4" />Add user</button>
        </div>} />

      {issued && <IssuedPassword issued={issued} onClose={() => setIssued(null)} />}

      {pending.length > 0 && (
        <Card title={`Password reset requests (${pending.length})`} note="Sent from “Forgot password?” on the sign-in page. Reset gives them a temporary password to pass on.">
          <ul className="divide-y divide-line">
            {pending.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center gap-3 py-2.5">
                <div className="min-w-0 flex-1"><div className="font-medium">{p.name}</div><div className="text-[12px] text-muted">{p.email} · {p.role_label} · asked {p.requested_at.slice(0, 16).replace("T", " ")}</div></div>
                <button type="button" className={btn.primary} onClick={() => reset(p.user_id, p.name, p.email)}><KeyRound className="size-4" />Reset password</button>
                <button type="button" className={btn.ghost} onClick={() => dismiss(p.id)}>Dismiss</button>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {importing && (
        <UserImportPanel roles={roles} regions={regions} reps={(reps.data?.reps ?? []).map((r) => ({ rep: r.rep, subregion: r.subregion }))}
          onClose={() => setImporting(false)} onCreated={() => qc.invalidateQueries({ queryKey: ["users"] })} toast={toast} />
      )}

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        {(Object.keys(roles) as User["role"][]).map((r) => (
          <div key={r} className="rounded-2xl border border-line bg-panel p-4">
            <div className="flex items-center justify-between"><span className="font-semibold">{roles[r]}</span><span className="num text-2xl font-semibold">{users.filter((u) => u.role === r).length}</span></div>
            <p className="mt-1 text-[12.5px] text-muted">{ROLE_HELP[r]}</p>
          </div>
        ))}
      </div>

      {draft && (
        <Card title={draft.id ? `Edit ${draft.name}` : "New user"}>
          <form onSubmit={save} className="grid gap-4 lg:grid-cols-2">
            <label className="flex flex-col gap-1 text-[12px] text-muted">Name<input required className={input} value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} /></label>
            <label className="flex flex-col gap-1 text-[12px] text-muted">Email<input required type="email" className={input} value={draft.email} onChange={(e) => setDraft({ ...draft, email: e.target.value })} /></label>
            <label className="flex flex-col gap-1 text-[12px] text-muted">Role
              <select className={input} value={draft.role} onChange={(e) => setDraft({ ...draft, role: e.target.value as User["role"] })}>
                {Object.entries(roles).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
              <span className="mt-1 text-[12px]">{ROLE_HELP[draft.role]}</span>
            </label>
            <label className="flex flex-col gap-1 text-[12px] text-muted">{draft.id ? "New password (leave blank to keep; or use Reset password)" : "Password (leave blank to generate one)"}
              <input type="password" autoComplete="new-password" minLength={8} className={input} value={draft.password} onChange={(e) => setDraft({ ...draft, password: e.target.value })} />
              <span className="text-[12px]">They choose their own password the first time they sign in.</span>
            </label>

            {draft.role === "rsm" && (
              <fieldset className="lg:col-span-2">
                <legend className="mb-2 text-[12px] text-muted">Regions this RSM sees</legend>
                <div className="flex flex-wrap gap-2">
                  {Object.keys(regions).map((rg) => (
                    <label key={rg} className={`flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-1.5 text-sm ${draft.regions.includes(rg) ? "border-accent bg-accent-soft" : "border-line"}`}>
                      <input type="checkbox" checked={draft.regions.includes(rg)} onChange={() => setDraft({ ...draft, regions: toggle(draft.regions, rg) })} />{rg}
                    </label>
                  ))}
                </div>
              </fieldset>
            )}
            {draft.role === "asm" && (
              <fieldset className="lg:col-span-2">
                <legend className="mb-2 text-[12px] text-muted">Subregions this ASM sees</legend>
                <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                  {Object.entries(regions).map(([rg, subs]) => (
                    <div key={rg} className="rounded-xl border border-line p-3">
                      <div className="mb-2 text-[12px] font-medium text-muted">{rg}</div>
                      <div className="flex flex-wrap gap-2">
                        {subs.map((sb) => (
                          <label key={sb} className={`flex cursor-pointer items-center gap-2 rounded-lg border px-2.5 py-1 text-[13px] ${draft.subregions.includes(sb) ? "border-accent bg-accent-soft" : "border-line"}`}>
                            <input type="checkbox" checked={draft.subregions.includes(sb)} onChange={() => setDraft({ ...draft, subregions: toggle(draft.subregions, sb) })} />{sb}
                          </label>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </fieldset>
            )}
            {draft.role === "dsr" && (
              <label className="flex flex-col gap-1 text-[12px] text-muted lg:col-span-2">The rep this account belongs to (as named in the SFA)
                <select required className={input} value={draft.rep_key} onChange={(e) => setDraft({ ...draft, rep_key: e.target.value, name: draft.name || (reps.data?.reps.find((r) => r.key === e.target.value)?.rep ?? "") })}>
                  <option value="">Choose a rep…</option>
                  {(reps.data?.reps ?? []).map((r) => <option key={r.key} value={r.key}>{r.rep} · {r.subregion}</option>)}
                </select>
              </label>
            )}
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={draft.active} onChange={(e) => setDraft({ ...draft, active: e.target.checked })} />Account active (can sign in)</label>
            <div className="flex justify-end gap-2 lg:col-span-2">
              <button type="button" className={btn.ghost} onClick={() => setDraft(null)}>Cancel</button>
              <button type="submit" disabled={busy} className={btn.primary}>{busy ? "Saving…" : draft.id ? "Save changes" : "Create account"}</button>
            </div>
          </form>
        </Card>
      )}

      <Card className="p-0">
        <div className="overflow-x-auto">
          <table className={T.table}>
            <thead><tr><th className={`${T.th} pl-5`}>Name</th><th className={T.th}>Role</th><th className={T.th}>Sees</th><th className={T.th}>Status</th><th className={`${T.th} pr-5 text-right`}>Actions</th></tr></thead>
            <tbody>
              {users.map((u) => (
                <tr key={u.id}>
                  <td className={`${T.td} pl-5`}><div className="font-semibold">{u.name}{u.id === me.id && <span className="ml-2"><Chip>you</Chip></span>}</div><div className="text-[12px] text-muted">{u.email}</div></td>
                  <td className={T.td}>{u.role_label}</td>
                  <td className={T.td}>{scope(u)}</td>
                  <td className={T.td}>
                    <div className="flex flex-wrap gap-1.5">
                      <Chip tone={u.active ? "good" : "act"}>{u.active ? "Active" : "Disabled"}</Chip>
                      {u.must_change_password && <Chip tone="watch">First sign-in pending</Chip>}
                    </div>
                  </td>
                  <td className={`${T.td} pr-5`}>
                    <div className="flex justify-end gap-2">
                      {u.id !== me.id && (confirmReset === u.id
                        ? <><button type="button" className={`${btn.ghost} border-accent text-accent`} onClick={() => reset(u.id, u.name, u.email)}>Reset {u.name.split(" ")[0]}&apos;s password</button><button type="button" className={btn.ghost} onClick={() => setConfirmReset(null)}>Cancel</button></>
                        : <button type="button" className={btn.ghost} aria-label={`Reset ${u.name}'s password`} title="Reset password" onClick={() => setConfirmReset(u.id)}><KeyRound className="size-3.5" /></button>)}
                      <button type="button" className={btn.ghost} onClick={() => setDraft({ id: u.id, name: u.name, email: u.email, role: u.role, regions: u.regions, subregions: u.subregions, active: u.active, password: "", rep_key: u.rep_key ?? "" })}><Pencil className="size-3.5" />Edit</button>
                      {u.id !== me.id && (confirmDelete === u.id
                        ? <><button type="button" className={`${btn.ghost} border-act text-act`} onClick={() => remove(u)}>Remove {u.name.split(" ")[0]}</button><button type="button" className={btn.ghost} onClick={() => setConfirmDelete(null)}>Keep</button></>
                        : <button type="button" className={btn.ghost} aria-label={`Remove ${u.name}`} onClick={() => setConfirmDelete(u.id)}><Trash2 className="size-3.5" /></button>)}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </>
  );
}

export default function UsersPage() {
  const { user } = useAuth();
  return user.role === "admin" ? <UsersInner /> : <NoAccess />;
}
