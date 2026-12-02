/**
 * Bulk user import: read a CSV or Excel sheet into rows, and build the template and credentials workbooks.
 * The server checks every row (POST /api/users/import), so this only reads cells.
 */
import type { ImportUserRow, ImportUsersResult } from "./api";

type ExcelJSType = typeof import("exceljs");
const XLSX_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

const FIELDS: (keyof ImportUserRow)[] = ["name", "email", "role", "regions", "subregions", "rep", "password", "active"];
/** header text (lower case, letters only) → field */
const HEADER: Record<string, keyof ImportUserRow> = {
  name: "name", fullname: "name", username: "name", staffname: "name",
  email: "email", emailaddress: "email", mail: "email",
  role: "role", userrole: "role", access: "role",
  regions: "regions", region: "regions",
  subregions: "subregions", subregion: "subregions", area: "subregions", areas: "subregions",
  rep: "rep", repname: "rep", sfaname: "rep", sfarep: "rep", repkey: "rep", dsr: "rep",
  password: "password", temporarypassword: "password", temppassword: "password",
  active: "active", status: "active", enabled: "active",
};

const key = (h: unknown) => String(h ?? "").toLowerCase().replace(/[^a-z]/g, "");

/** Simple CSV reader: commas or semicolons, quoted fields, "" inside quotes. */
function parseCsv(text: string): string[][] {
  const t = text.replace(/^﻿/, "");
  const first = t.split(/\r?\n/, 1)[0] ?? "";
  const sep = (first.match(/;/g)?.length ?? 0) > (first.match(/,/g)?.length ?? 0) ? ";" : ",";
  const rows: string[][] = [];
  let row: string[] = [], cell = "", q = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (q) {
      if (c === '"' && t[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') q = false; else cell += c;
    } else if (c === '"') q = true;
    else if (c === sep) { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && t[i + 1] === "\n") i++;
      row.push(cell); rows.push(row); row = []; cell = "";
    } else cell += c;
  }
  if (cell !== "" || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

function cellText(v: unknown): string {
  if (v == null) return "";
  if (typeof v === "object") {
    const o = v as { text?: string; result?: unknown; richText?: { text: string }[]; hyperlink?: string };
    if (o.richText) return o.richText.map((r) => r.text).join("");
    if (o.text != null) return String(o.text);
    if (o.result != null) return String(o.result);
    if (o.hyperlink) return o.hyperlink.replace(/^mailto:/, "");
  }
  return String(v);
}

async function readGrid(file: File): Promise<string[][]> {
  if (/\.csv$/i.test(file.name) || file.type === "text/csv") return parseCsv(await file.text());
  if (!/\.xlsx$/i.test(file.name)) throw new Error("Use an Excel .xlsx file or a .csv file. Old .xls files: save them as .xlsx first.");
  const ExcelJS = (await import("exceljs")).default as unknown as ExcelJSType;
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(await file.arrayBuffer());
  // the first sheet with a recognisable header row (skips a Help sheet placed first)
  for (const ws of wb.worksheets) {
    const grid: string[][] = [];
    ws.eachRow({ includeEmpty: false }, (r) => {
      const vals = r.values as unknown[];
      grid.push(vals.slice(1).map(cellText));
    });
    if (grid.some((g) => g.some((h) => HEADER[key(h)] === "email"))) return grid;
  }
  throw new Error("No sheet in this file has an Email column.");
}

/** Reads the sheet into import rows. The header row can be anywhere in the first 10 rows, with columns in any order. */
export async function readUserSheet(file: File): Promise<ImportUserRow[]> {
  const grid = await readGrid(file);
  const hi = grid.slice(0, 10).findIndex((r) => r.some((h) => HEADER[key(h)] === "email") && r.some((h) => HEADER[key(h)] === "name"));
  if (hi < 0) throw new Error("The sheet needs a header row with at least Name and Email columns. Download the template to see the layout.");
  const cols = grid[hi].map((h) => HEADER[key(h)] ?? null);
  const rows: ImportUserRow[] = [];
  for (const r of grid.slice(hi + 1)) {
    const o = Object.fromEntries(FIELDS.map((f) => [f, ""])) as unknown as ImportUserRow;
    cols.forEach((f, i) => { if (f && !o[f]) o[f] = String(r[i] ?? "").trim(); });
    if (FIELDS.some((f) => o[f])) rows.push(o);
  }
  if (!rows.length) throw new Error("The sheet has a header row but no people under it.");
  return rows;
}

function save(buf: ArrayBuffer, name: string) {
  const url = URL.createObjectURL(new Blob([buf], { type: XLSX_TYPE }));
  const a = document.createElement("a");
  a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

const head = (ws: import("exceljs").Worksheet) => {
  const r = ws.getRow(1);
  r.font = { bold: true, color: { argb: "FFFFFFFF" } };
  r.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF0058B8" } };
  ws.views = [{ state: "frozen", ySplit: 1 }];
};

/** Template with the columns, three example rows and a Help sheet listing roles, regions, subregions and reps. */
export async function downloadUserTemplate(roles: Record<string, string>, regions: Record<string, string[]>, reps: { rep: string; subregion: string }[]) {
  const ExcelJS = (await import("exceljs")).default as unknown as ExcelJSType;
  const wb = new ExcelJS.Workbook();
  wb.creator = "KIMFAY GT CCC Control Room";
  const ws = wb.addWorksheet("Users");
  ws.columns = [
    { header: "Name", key: "name", width: 26 }, { header: "Email", key: "email", width: 32 }, { header: "Role", key: "role", width: 10 },
    { header: "Regions", key: "regions", width: 22 }, { header: "Subregions", key: "subregions", width: 26 }, { header: "Rep", key: "rep", width: 26 },
    { header: "Password", key: "password", width: 16 }, { header: "Active", key: "active", width: 8 },
  ];
  const sub = Object.values(regions)[0]?.[0] ?? "West Nyanza";
  const region = Object.keys(regions)[0] ?? "Lake Region";
  ws.addRows([
    { name: "Jane Example", email: "jane.example@kimfay.com", role: "rsm", regions: region, active: "yes" },
    { name: "John Example", email: "john.example@kimfay.com", role: "asm", subregions: sub, active: "yes" },
    { name: reps[0]?.rep ?? "Rep Name As In SFA", email: "rep.example@kimfay.com", role: "dsr", rep: reps[0]?.rep ?? "Rep Name As In SFA", active: "yes" },
  ]);
  head(ws);
  for (let n = 2; n <= 400; n++) ws.getCell(`C${n}`).dataValidation = { type: "list", allowBlank: true, formulae: [`"${Object.keys(roles).join(",")}"`] };

  const help = wb.addWorksheet("Help");
  help.columns = [{ header: "Column", key: "a", width: 14 }, { header: "What to put in it", key: "b", width: 100 }];
  help.addRows([
    { a: "Name", b: "Full name. Required." },
    { a: "Email", b: "The email they sign in with. Required, and must not already have an account." },
    { a: "Role", b: `Required. One of: ${Object.entries(roles).map(([k, v]) => `${k} (${v})`).join(", ")}.` },
    { a: "Regions", b: "RSM only: the regions they see, separated by ; e.g. Lake Region; Coast" },
    { a: "Subregions", b: "ASM only: the subregions they see, separated by ; e.g. West Nyanza; South Nyanza" },
    { a: "Rep", b: "DSR only: the rep's name exactly as in the SFA (see the Reps sheet). If blank, the Name is used." },
    { a: "Password", b: "Optional, 8+ characters. Leave blank and a temporary password is generated. Everyone chooses their own at first sign-in." },
    { a: "Active", b: "Optional. yes (default) or no." },
  ]);
  head(help);
  const areas = wb.addWorksheet("Regions");
  areas.columns = [{ header: "Region", key: "r", width: 22 }, { header: "Subregion", key: "s", width: 26 }];
  Object.entries(regions).forEach(([r, subs]) => (subs.length ? subs : [""]).forEach((s) => areas.addRow({ r, s })));
  head(areas);
  const rs = wb.addWorksheet("Reps");
  rs.columns = [{ header: "Rep (as in SFA)", key: "rep", width: 32 }, { header: "Subregion", key: "subregion", width: 24 }];
  reps.forEach((r) => rs.addRow(r));
  head(rs);
  save(await wb.xlsx.writeBuffer(), "KIMFAY GT CCC user import template.xlsx");
}

/** The accounts just created, with their temporary passwords, to hand out. */
export async function downloadCredentials(result: Pick<ImportUsersResult, "rows">, signInAt: string) {
  const ExcelJS = (await import("exceljs")).default as unknown as ExcelJSType;
  const wb = new ExcelJS.Workbook();
  wb.creator = "KIMFAY GT CCC Control Room";
  const ws = wb.addWorksheet("Credentials");
  ws.columns = [
    { header: "Name", key: "name", width: 26 }, { header: "Email", key: "email", width: 32 }, { header: "Role", key: "role", width: 30 },
    { header: "Temporary password", key: "password", width: 20 }, { header: "Sign in at", key: "url", width: 36 },
  ];
  const origin = signInAt.replace(/\/+$/, "");
  result.rows.filter((r) => r.created && r.password).forEach((r) =>
    ws.addRow({ name: r.name, email: r.email, role: r.role_label, password: r.password, url: r.role === "dsr" || r.role === "viewer" ? `${origin}/my` : origin }));
  head(ws);
  ws.addRow([]);
  ws.addRow(["Each person is asked to choose their own password the first time they sign in. Delete this file once the passwords are handed out."]).font = { italic: true };
  save(await wb.xlsx.writeBuffer(), `KIMFAY GT CCC credentials ${new Date().toISOString().slice(0, 10)}.xlsx`);
}
