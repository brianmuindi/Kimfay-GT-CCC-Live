/**
 * Excel downloads for Secondary sales outlets (80/20), built in the browser from the API's figures, so a user only
 * ever downloads the areas they can see. ExcelJS is loaded only when a download is asked for.
 *
 * Productivity first: each rep's outlets giving 80% of last month's sales, and whether each has bought this month.
 * Order-cycle detail (rhythm, lapsing, trends, lost) follows on sheets marked "Cycle".
 */
import type { KeyMonth, KeyOutletsData, KeyRegionSummary, KeyTask } from "@/lib/api";
import { monthName, productivityMessage } from "@/lib/productivity";

type Cell = string | number | Date | null | undefined;
type ExcelJSType = typeof import("exceljs");
type Book = import("exceljs").Workbook;
type Sheet = import("exceljs").Worksheet;
type Region = KeyOutletsData & { region: string };

const NAVY = "FF1F4E78";
const TOTAL = "FFDDEBF7";
const RED = "FFC00000";
const AMBER = "FFA86400";
const GREEN = "FF007A33";
const KES = '[>=1000000]#,##0.00,,"M";#,##0';
const PCT = "0%";
const DATE = "dd-mmm-yyyy";
const STATUS_COLOR: Record<string, string> = { Lapsing: RED, Missed: RED, "Due today": AMBER, "Bought today": GREEN };
const TREND_COLOR: Record<string, string> = { Dropping: RED, Declining: AMBER, Growing: GREEN };

const CYCLE_DEF = "Order cycle view: each rep's outlets ranked by what that rep sold there over the last 28 days (incl. VAT) until they make 80% of the rep's sales. Source: SFA export master.";

/** Calendar dates as Excel dates (UTC midnight, so Excel shows the same day everywhere). */
const day = (s?: string | null) => (s ? new Date(`${s}T00:00:00Z`) : null);
const dShort = (s: string) => new Date(`${s}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
const idOf = (id: string) => (/^\d+$/.test(id) ? Number(id) : id);
const kes = (v: number) => `KES ${Math.round(v).toLocaleString("en-KE")}`;
const pct = (v: number | null | undefined) => `${Math.round((v ?? 0) * 100)}%`;

function prodDef(m: Pick<KeyMonth, "base_label" | "current_label" | "current_from" | "current_to" | "days_into_month" | "days_in_month">) {
  const B = monthName(m.base_label), C = monthName(m.current_label);
  return `Top outlets = each rep's outlets ranked by what the rep sold there in ${m.base_label} (incl. VAT) until they make 80% of the rep's ${B} sales. `
    + `Target: every one of them orders in ${C}, from any rep. Productivity = share that have so far (${dShort(m.current_from)} – ${dShort(m.current_to)}). `
    + `Pace follows each outlet's own rhythm: one that ordered on 4 days in ${B} buys about every 8 days, so it should have bought by day 8; expected by now = what those rhythms add up to on day ${m.days_into_month} of ${m.days_in_month}. Source: SFA export master.`;
}

type Period = Pick<KeyOutletsData, "from" | "day" | "trend_ready" | "prev_from" | "prev_to" | "prev_days" | "prev_scaled">;
function periodNote(x: Period) {
  let n = `Last 28 days: ${dShort(x.from)} – ${dShort(x.day)} ${x.day.slice(0, 4)}.`;
  if (x.trend_ready) n += ` Compared with ${dShort(x.prev_from)} – ${dShort(x.prev_to)}${x.prev_scaled ? ` (${x.prev_days} days, scaled to 28).` : "."}`;
  return n;
}

function header(ws: Sheet, title: string, note: string, cols: string[], widths: number[], freezeCols = 2) {
  ws.getCell("A1").value = title;
  ws.getCell("A1").font = { bold: true, size: 12 };
  ws.getCell("A2").value = note;
  ws.getCell("A2").font = { size: 9 };
  const row = ws.getRow(4);
  cols.forEach((c, i) => {
    const cell = row.getCell(i + 1);
    cell.value = c;
    cell.font = { bold: true, size: 10, color: { argb: "FFFFFFFF" } };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: NAVY } };
    cell.alignment = { horizontal: "center", vertical: "middle", wrapText: true };
    ws.getColumn(i + 1).width = widths[i];
  });
  row.height = 45;
  ws.views = [{ state: "frozen", xSplit: freezeCols, ySplit: 4 }];
}

function put(ws: Sheet, r: number, values: Cell[], opts: { bold?: boolean; total?: boolean; formats?: Record<number, string> } = {}) {
  const row = ws.getRow(r);
  values.forEach((v, i) => {
    const cell = row.getCell(i + 1);
    cell.value = v ?? null;
    cell.font = { size: 10, bold: !!opts.bold };
    if (opts.total) cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: TOTAL } };
    const f = opts.formats?.[i + 1];
    if (f) cell.numFmt = f;
  });
}

const color = (ws: Sheet, r: number, c: number, argb?: string, bold = true) => {
  if (argb) ws.getRow(r).getCell(c).font = { size: 10, bold, color: { argb } };
};

function filter(ws: Sheet, cols: number, last: number, first = 4) {
  if (last > first) ws.autoFilter = { from: { row: first, column: 1 }, to: { row: last, column: cols } };
}

function notes(ws: Sheet, r: number, lines: string[]) {
  for (const l of lines.filter(Boolean)) { ws.getCell(`A${r}`).value = l; ws.getCell(`A${r}`).font = { size: 10 }; r++; }
  return r;
}

const byRepSales = <T extends Pick<KeyTask, "rep_sales">>(tasks: T[]) => [...tasks].sort((a, b) => b.rep_sales - a.rep_sales);
/** Productivity tone: green when every outlet that should have bought has (or 95%+ overall), red when behind the rhythm. */
const prodColor = (rate: number | null, expected: number | null) => (rate == null ? undefined : rate >= 0.95 || (expected != null && rate >= expected) ? GREEN : RED);
/** "On pace", or "Behind by N" outlets against what their rhythm says should have bought by now. */
const vsExpected = (gap: number) => (gap >= 0 ? "On pace" : `Behind by ${Math.abs(gap)}`);

// ───────────────────────────── productivity sheets (region) ─────────────────────────────

function prodSummarySheet(wb: Book, x: Region) {
  const m = x.month;
  const B = monthName(m.base_label), C = monthName(m.current_label);
  const ws = wb.addWorksheet("Summary");
  const cols = ["Sales Rep", "Subregion", `${B} Sales (KES)`, `Top Outlets (80% of ${B})`, `Bought in ${C}`, "Productivity", "Expected by Now", "Expected %",
    "vs Expected", "Overdue", "Due Later", `Overdue Outlets' ${B} Sales (KES)`, `${C} Sales so Far (KES)`, `${C} as % of ${B}`, "Bought via Another Rep", "Note"];
  header(ws, `${x.region} – Productivity on the outlets giving 80% of sales`, prodDef(m), cols, [26, 15, 14, 12, 10, 11, 10, 10, 13, 9, 9, 15, 14, 10, 10, 26]);
  const fm = { 3: KES, 6: PCT, 7: "0", 8: PCT, 12: KES, 13: KES, 14: PCT };
  let r = 5;
  for (const p of m.reps) {
    put(ws, r, [p.rep, p.subregion, p.base_rep_sales, p.base_outlets, p.bought, p.rate, Math.round(p.expected), p.expected_rate, vsExpected(p.gap),
      p.overdue, p.due_later, p.overdue_sales, p.current_sales, p.base_sales ? p.current_sales / p.base_sales : null, p.via_other || null,
      p.inactive ? "Not in current sales report" : null], { formats: fm });
    color(ws, r, 6, prodColor(p.rate, p.expected_rate));
    color(ws, r, 9, p.on_pace ? GREEN : RED);
    if (p.overdue) color(ws, r, 10, RED);
    if (p.inactive) color(ws, r, 16, AMBER);
    r++;
  }
  const t = m.totals;
  put(ws, r, [`${x.region} total`, null, m.reps.reduce((a, p) => a + p.base_rep_sales, 0), t.base_outlets, t.bought, t.rate, Math.round(t.expected), t.expected_rate,
    vsExpected(t.gap), t.overdue, t.due_later, t.overdue_sales, t.current_sales, t.base_sales ? t.current_sales / t.base_sales : null, t.via_other || null, null],
  { bold: true, total: true, formats: fm });
  const behind = m.reps.filter((p) => !p.on_pace).sort((a, b) => a.gap - b.gap);
  notes(ws, r + 2, [
    `Target: all ${t.base_outlets.toLocaleString("en-KE")} top outlets from ${B} buy by the end of ${C}. So far ${t.bought.toLocaleString("en-KE")} (${pct(t.rate)}) have.`,
    `By their usual rhythm, ${Math.round(t.expected).toLocaleString("en-KE")} (${pct(t.expected_rate)}) should have bought by today: ${t.on_pace ? "on pace" : `${Math.abs(t.gap)} outlets behind`}.`,
    `${t.overdue} are overdue (past the day they usually buy by), worth ${kes(t.overdue_sales)} in ${B}; ${t.due_later} aren't due yet. The Not Yet Bought sheet lists overdue first, biggest first: start at the top.`,
    behind.length ? `Behind their outlets' rhythm: ${behind.map((p) => `${p.rep} (${vsExpected(p.gap).toLowerCase()})`).join(", ")}.` : "Every rep is on pace with their outlets' rhythm.",
    t.via_other ? `${t.via_other} top outlets bought ${C} through a different rep than in ${B}: check the 'Ordered via' column on the Top Outlets sheet.` : "",
    "Sheets: Not Yet Bought = the action list. Top Outlets = every outlet with its status. Rep Messages = what to send each rep. Sheets starting 'Cycle' break it down by order cycle (lapsing, trends, lost outlets).",
  ]);
}

function notYetSheet(wb: Book, x: Region) {
  const m = x.month;
  const B = monthName(m.base_label), C = monthName(m.current_label);
  const ws = wb.addWorksheet("Not Yet Bought");
  const cols = ["Sales Rep", "Rep Rank", "Customer ID", "Outlet", "Outlet Type", "Location", "Status", "Usually Buys Every (days)", "Should Have Bought By",
    `${B} Sales (KES)`, "% of Rep's Sales", `${B} Order Days`, "Last Order (any rep)", "Days Since Last Order", "Duplicate IDs", "Action Taken / Comment", "Follow-up Date", "Subregion"];
  header(ws, `${x.region} – top outlets from ${B} with no order in ${C} yet`,
    `The action list. Overdue = past the day it usually buys by (from its ${B} rhythm); Due later = not due yet, but still expected before month end. Per rep: overdue first, biggest ${B} sales first. `
    + `Fill in the action taken and the follow-up date. Check 'Duplicate IDs' before chasing: the outlet may be ordering under another ID. ${prodDef(m)}`,
    cols, [24, 7, 10, 32, 12, 15, 11, 10, 12, 13, 9, 8, 12, 9, 16, 36, 12, 15], 3);
  const fm = { 9: DATE, 10: KES, 11: PCT, 13: DATE, 17: DATE };
  const order = new Map(m.reps.map((p, i) => [p.rep_key, i]));
  const st: Record<string, number> = { Overdue: 0, "Due later": 1, Bought: 2 };
  const rows = m.outlets.filter((o) => !o.bought)
    .sort((a, b) => (order.get(a.rep_key) ?? 999) - (order.get(b.rep_key) ?? 999) || st[a.status] - st[b.status] || b.base_sales - a.base_sales);
  let r = 5;
  for (const o of rows) {
    put(ws, r, [o.rep, o.rank, idOf(o.id), o.outlet, o.segment, o.location, o.status, o.cycle, day(o.due_by), o.base_sales, o.base_share, o.base_order_days,
      day(o.last_any), o.days_since, o.duplicate ? `${o.duplicate.ids.join(", ")} (keep ${o.duplicate.keep})` : null, null, null, o.subregion], { formats: fm });
    color(ws, r, 7, o.status === "Overdue" ? RED : AMBER);
    r++;
  }
  if (r === 5) { ws.getCell("A5").value = `Every top outlet from ${B} has ordered in ${C}.`; ws.getCell("A5").font = { size: 10, bold: true }; }
  filter(ws, cols.length, r - 1);
}

function topOutletsSheet(wb: Book, x: Region) {
  const m = x.month;
  const B = monthName(m.base_label), C = monthName(m.current_label);
  const ws = wb.addWorksheet("Top Outlets");
  const cols = ["Sales Rep", "Rep Rank", "Customer ID", "Outlet", "Outlet Type", "Location", `${B} Sales (KES)`, "% of Rep's Sales", "Cumulative %", `${B} Order Days`,
    "Usually Buys Every (days)", "Should Have Bought By", `${C} Status`, `${C} Orders`, `${C} Sales (KES)`, "Last Order (any rep)", "Days Since", `${C} Ordered via`, "Duplicate IDs", "Subregion"];
  header(ws, `${x.region} – every rep's top outlets of ${B} (80% of sales) and their ${C} status`, `Use the filters on row 4. ${prodDef(m)}`,
    cols, [24, 7, 10, 32, 12, 15, 13, 9, 10, 8, 10, 12, 11, 8, 13, 12, 7, 26, 16, 15], 3);
  const fm = { 7: KES, 8: PCT, 9: PCT, 12: DATE, 15: KES, 16: DATE };
  const order = new Map(m.reps.map((p, i) => [p.rep_key, i]));
  const rows = [...m.outlets].sort((a, b) => (order.get(a.rep_key) ?? 999) - (order.get(b.rep_key) ?? 999) || a.rank - b.rank);
  let r = 5;
  for (const o of rows) {
    put(ws, r, [o.rep, o.rank, idOf(o.id), o.outlet, o.segment, o.location, o.base_sales, o.base_share, o.cum_share, o.base_order_days, o.cycle, day(o.due_by), o.status,
      o.bought ? o.orders : null, o.bought ? o.sales : null, day(o.last_any), o.days_since, o.via.join(", ") || null,
      o.duplicate ? `${o.duplicate.ids.join(", ")} (keep ${o.duplicate.keep})` : null, o.subregion], { formats: fm });
    color(ws, r, 13, o.status === "Bought" ? GREEN : o.status === "Overdue" ? RED : AMBER);
    if (o.via_other) color(ws, r, 18, AMBER, false);
    r++;
  }
  filter(ws, cols.length, r - 1);
}

function prodMessagesSheet(wb: Book, x: Region) {
  const ws = wb.addWorksheet("Rep Messages");
  header(ws, `${x.region} – message to send each rep`, "Copy a rep's message into WhatsApp. It lists their top outlets from last month that haven't ordered this month yet, biggest first.",
    ["Sales Rep", "Subregion", "Productivity", "Message"], [24, 15, 11, 120], 1);
  let r = 5;
  for (const p of x.month.reps) {
    put(ws, r, [p.rep, p.subregion, p.rate, productivityMessage(p, x.month.outlets, x.month)], { formats: { 3: PCT } });
    ws.getRow(r).getCell(4).alignment = { wrapText: true, vertical: "top" };
    [1, 2, 3].forEach((c) => { ws.getRow(r).getCell(c).alignment = { vertical: "top" }; });
    color(ws, r, 3, prodColor(p.rate, p.expected_rate));
    r++;
  }
}

// ───────────────────────────── order-cycle sheets (region) ─────────────────────────────

function cycleRepsSheet(wb: Book, x: Region) {
  const ws = wb.addWorksheet("Cycle – Reps");
  const cols = ["Sales Rep", "Subregion", "Sales, last 28 days (KES)", "vs Before", "Outlets Buying", "Outlets for 80% (28 days)", "% of Outlets for 80%",
    "Top 5 Outlets' Share", "Overdue (lapsing + missed)", "Declining / Dropping", "Lost from 80%", "Range Upside (KES)"];
  header(ws, `${x.region} – order cycle: each rep's 80/20 over the last 28 days`, `${CYCLE_DEF} ${periodNote(x)}`, cols, [26, 15, 15, 10, 10, 13, 11, 11, 12, 11, 9, 14]);
  const fm = { 3: KES, 4: PCT, 7: PCT, 8: PCT, 12: KES };
  const reps = byRepSales(x.tasks);
  let r = 5;
  for (const t of reps) {
    put(ws, r, [t.rep, t.subregion, t.rep_sales, t.change, t.buying, t.outlets, t.key_rate, t.top5_share, t.lapsing + t.missed, t.declining, t.lost.length, t.upside], { formats: fm });
    if (t.change != null) color(ws, r, 4, t.change < -0.1 ? RED : t.change > 0.1 ? GREEN : undefined);
    if (t.lapsing + t.missed) color(ws, r, 9, RED);
    r++;
  }
  const prev = x.prev_total_sales;
  put(ws, r, [`${x.region} total`, null, reps.reduce((a, t) => a + t.rep_sales, 0), prev ? (x.total_sales - prev) / prev : null, x.outlets_buying,
    reps.reduce((a, t) => a + t.outlets, 0), x.outlets_buying ? x.key_count / x.outlets_buying : null, null,
    reps.reduce((a, t) => a + t.lapsing + t.missed, 0), reps.reduce((a, t) => a + t.declining, 0), reps.reduce((a, t) => a + t.lost.length, 0),
    reps.reduce((a, t) => a + t.upside, 0)], { bold: true, total: true, formats: fm });
  notes(ws, r + 2, [
    `Overdue: ${x.status.Lapsing} lapsing (two full buying cycles with no order) and ${x.status.Missed} missed, usual orders worth ${kes(x.risk.overdue_orders)}.`,
    x.trend_ready ? `Declining: ${x.trends.Declining + x.trends.Dropping} outlets down 20%+ (${kes(x.risk.slipping)} less). Lost from 80%: ${x.lost_count} outlets (${kes(x.risk.lost_sales)} less).` : "",
    `Range upside: ${kes(x.risk.upside)} from core lines (toilet paper, serviettes, foil, cling film) these outlets don't take yet, valued at similar outlets that do.`,
    "Top 5 outlets' share = how much of the rep's sales comes from their five biggest outlets: high means the rep is exposed if one stops.",
  ]);
}

function cycleOutletsSheet(wb: Book, x: Region) {
  const ws = wb.addWorksheet("Cycle – Outlets");
  const cols = ["Sales Rep", "Rep Rank", "Customer ID", "Outlet", "Outlet Type", "Location", "Route", "Rep's Sales, 28 days (KES)", "% of Rep's Sales",
    "Cumulative %", "Outlet Sales, all reps (KES)", "Before (KES)", "Change", "Trend", "Orders, 28 days", "Average Order (KES)", "Buys Every (days)", "Last Order",
    "Days Since", "Next Expected", "Status", "Usually Buys", "Not Buying (offer)", "Range Upside (KES)", "Other Reps Selling Here", "Duplicate IDs", "Subregion"];
  header(ws, `${x.region} – order cycle: outlets giving 80% of each rep's last 28 days`,
    `${CYCLE_DEF} ${periodNote(x)} Buys every = the outlet's own median days between orders (route cycle if it ordered fewer than 3 times). Lapsing = two full cycles with no order.`,
    cols, [24, 7, 10, 32, 12, 15, 24, 13, 9, 10, 13, 12, 8, 10, 8, 11, 8, 12, 7, 12, 12, 30, 26, 11, 22, 16, 15], 3);
  const fm = { 8: KES, 9: PCT, 10: PCT, 11: KES, 12: KES, 13: PCT, 16: KES, 18: DATE, 20: DATE, 24: KES };
  const order = new Map(byRepSales(x.tasks).map((t, i) => [t.rep_key, i]));
  const rows = [...x.outlets].sort((a, b) => (order.get(a.rep_key) ?? 999) - (order.get(b.rep_key) ?? 999) || a.rep_rank - b.rep_rank);
  let r = 5;
  for (const k of rows) {
    put(ws, r, [k.rep, k.rep_rank, idOf(k.id), k.outlet, k.segment, k.location, k.route, k.rep_sales, k.rep_share, k.cum_share, k.sales, k.prev_sales,
      k.change, k.trend, k.orders, k.avg_order, k.cycle, day(k.last), k.since, day(k.next), k.status, k.buys.slice(0, 3).map((b) => b.category).join(", "),
      k.not_buying.join(", "), k.upside || null, k.other_reps.join(", ") || null, k.duplicate ? `${k.duplicate.ids.join(", ")} (keep ${k.duplicate.keep})` : null, k.subregion],
    { formats: fm });
    color(ws, r, 21, STATUS_COLOR[k.status]);
    if (k.trend) color(ws, r, 14, TREND_COLOR[k.trend]);
    r++;
  }
  filter(ws, cols.length, r - 1);
}

function cycleFollowUpSheet(wb: Book, x: Region) {
  const ws = wb.addWorksheet("Cycle – Follow Up");
  const cols = ["Sales Rep", "Customer ID", "Outlet", "Why", "Last Order", "Days Since", "Buys Every (days)", "Rep's Sales, 28 days (KES)", "Change",
    "Average Order (KES)", "Offer", "Action Taken / Comment", "Follow-up Date", "Subregion"];
  header(ws, `${x.region} – order cycle: outlets overdue against their usual rhythm`,
    `Lapsing and missed first, then due today, then dropping (down 50%+) and declining (down 20%+). ${periodNote(x)}`,
    cols, [24, 10, 32, 30, 12, 7, 8, 13, 8, 11, 26, 36, 12, 15]);
  const fm = { 5: DATE, 8: KES, 9: PCT, 10: KES, 13: DATE };
  const order = new Map(byRepSales(x.tasks).map((t, i) => [t.rep_key, i]));
  const urgency: Record<string, number> = { Lapsing: 0, Missed: 1, "Due today": 2 };
  const picked = x.outlets.flatMap((k) => {
    const down = k.change != null ? `${Math.round(-k.change * 100)}% down` : "";
    const why = k.status === "Lapsing" ? `Lapsing: no order for ${k.since} days` : k.status === "Missed" ? `Missed: expected ${dShort(k.next)}`
      : k.status === "Due today" ? "Due today" : k.trend === "Dropping" ? `Dropping: ${down}` : k.trend === "Declining" ? `Declining: ${down}` : null;
    return why ? [{ k, why, o: urgency[k.status] ?? (k.trend === "Dropping" ? 6 : 7) }] : [];
  }).sort((a, b) => (order.get(a.k.rep_key) ?? 999) - (order.get(b.k.rep_key) ?? 999) || a.o - b.o || b.k.rep_sales - a.k.rep_sales);
  let r = 5;
  for (const { k, why } of picked) {
    put(ws, r, [k.rep, idOf(k.id), k.outlet, why, day(k.last), k.since, k.cycle, k.rep_sales, k.change, k.avg_order, k.not_buying.slice(0, 2).join(", ") || null,
      null, null, k.subregion], { formats: fm });
    color(ws, r, 4, /^(Lapsing|Missed|Dropping)/.test(why) ? RED : AMBER);
    r++;
  }
  filter(ws, cols.length, r - 1);
}

function cycleLostSheet(wb: Book, x: Region) {
  const ws = wb.addWorksheet("Cycle – Lost from 80%");
  const cols = ["Sales Rep", "Customer ID", "Outlet", "Outlet Type", "Location", "Status", "Rep's Sales Before (KES)", "Rep's Sales, last 28 days (KES)", "Drop (KES)",
    "Last Order (any rep)", "Other Reps Selling Here Now", "Duplicate IDs", "Action Taken / Comment", "Subregion"];
  header(ws, `${x.region} – order cycle: outlets that were in a rep's 80% before and aren't now`,
    `Stopped buying = no order from this rep in the last 28 days. Buying less = still ordering, but no longer in the rep's top 80%. ${periodNote(x)}`,
    cols, [24, 10, 32, 12, 15, 14, 13, 13, 12, 12, 26, 16, 36, 15]);
  if (!x.trend_ready) { ws.getCell("A5").value = "Needs the 4 weeks before this period to be loaded."; return; }
  const fm = { 7: KES, 8: KES, 9: KES, 10: DATE };
  const order = new Map(byRepSales(x.tasks).map((t, i) => [t.rep_key, i]));
  const rows = [...x.lost].sort((a, b) => (order.get(a.rep_key) ?? 999) - (order.get(b.rep_key) ?? 999) || (b.prev_sales - b.sales) - (a.prev_sales - a.sales));
  let r = 5;
  for (const l of rows) {
    put(ws, r, [l.rep, idOf(l.id), l.outlet, l.segment, l.location, l.status, l.prev_sales, l.sales, l.prev_sales - l.sales, day(l.last), l.other_reps.join(", ") || null,
      l.duplicate ? `${l.duplicate.ids.join(", ")} (keep ${l.duplicate.keep})` : null, null, l.subregion], { formats: fm });
    color(ws, r, 6, l.status === "Stopped buying" ? RED : AMBER);
    r++;
  }
  filter(ws, cols.length, r - 1);
}

// ───────────────────────────── save ─────────────────────────────

async function save(build: (wb: Book) => void, filename: string) {
  const ExcelJS = (await import("exceljs")).default as unknown as ExcelJSType;
  const wb = new ExcelJS.Workbook();
  wb.creator = "KIMFAY GT CCC Control Room";
  wb.created = new Date();
  build(wb);
  const buf = await wb.xlsx.writeBuffer();
  const url = URL.createObjectURL(new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

const tag = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).replace(/ /g, "");
const safe = (s: string) => s.replace(/[^A-Za-z0-9]+/g, "_");

/** One region: productivity sheets first (Summary, Not Yet Bought, Top Outlets, Rep Messages), then the order-cycle breakdown. */
export async function downloadRegion(x: KeyOutletsData, region: string) {
  const data = { ...x, region };
  await save((wb) => {
    prodSummarySheet(wb, data); notYetSheet(wb, data); topOutletsSheet(wb, data); prodMessagesSheet(wb, data);
    cycleRepsSheet(wb, data); cycleOutletsSheet(wb, data); cycleFollowUpSheet(wb, data); cycleLostSheet(wb, data);
  }, `${safe(region)}_Top_Outlets_Productivity_${tag(x.day)}.xlsx`);
}

/** Every region the user can see: productivity by region and rep with highlights, then the order-cycle figures. */
export async function downloadAllRegions(day: string, regions: KeyRegionSummary[]) {
  const x0 = regions[0];
  const m0 = x0.month;
  const B = monthName(m0.base_label), C = monthName(m0.current_label);
  const sorted = [...regions].sort((a, b) => b.month.totals.base_sales - a.month.totals.base_sales);
  const sum = (f: (x: KeyRegionSummary) => number) => regions.reduce((a, x) => a + f(x), 0);
  await save((wb) => {
    // ---- Regions: productivity first, then order cycle
    const ws = wb.addWorksheet("Regions");
    const cols = ["Region", `Top Outlets (80% of ${B})`, `Bought in ${C}`, "Productivity", "Expected by Now", "Expected %", "vs Expected", "Overdue", "Due Later",
      `Overdue Outlets' ${B} Sales (KES)`, `${B} Sales from Top Outlets (KES)`, `${C} Sales so Far (KES)`, `${C} as % of ${B}`,
      "Cycle: Sales, last 28 days (KES)", "Cycle: Outlets for 80%", "Cycle: Overdue", "Cycle: Declining", "Cycle: Lost from 80%", "Cycle: Range Upside (KES)", "Duplicate IDs"];
    header(ws, `Productivity on the outlets giving 80% of sales – all regions`, prodDef(m0), cols, [18, 12, 10, 11, 10, 10, 13, 9, 9, 15, 15, 14, 10, 15, 11, 9, 9, 10, 14, 10], 1);
    const fm = { 4: PCT, 5: "0", 6: PCT, 10: KES, 11: KES, 12: KES, 13: PCT, 14: KES, 19: KES };
    let r = 5;
    for (const x of sorted) {
      const t = x.month.totals;
      put(ws, r, [x.region, t.base_outlets, t.bought, t.rate, Math.round(t.expected), t.expected_rate, vsExpected(t.gap), t.overdue, t.due_later, t.overdue_sales,
        t.base_sales, t.current_sales, t.base_sales ? t.current_sales / t.base_sales : null,
        x.total_sales, x.key_count, x.status.Lapsing + x.status.Missed, x.trends.Declining + x.trends.Dropping, x.lost_count, x.risk.upside, x.risk.duplicates], { formats: fm });
      color(ws, r, 4, prodColor(t.rate, t.expected_rate));
      color(ws, r, 7, t.on_pace ? GREEN : RED);
      if (t.overdue) color(ws, r, 8, RED);
      r++;
    }
    const base = sum((x) => x.month.totals.base_outlets), bought = sum((x) => x.month.totals.bought), expected = sum((x) => x.month.totals.expected);
    const bs = sum((x) => x.month.totals.base_sales), cs = sum((x) => x.month.totals.current_sales);
    const gap = Math.round(bought - expected), overdue = sum((x) => x.month.totals.overdue), dueLater = sum((x) => x.month.totals.due_later);
    put(ws, r, ["All regions", base, bought, base ? bought / base : null, Math.round(expected), base ? expected / base : null, vsExpected(gap), overdue, dueLater,
      sum((x) => x.month.totals.overdue_sales), bs, cs, bs ? cs / bs : null, sum((x) => x.total_sales), sum((x) => x.key_count),
      sum((x) => x.status.Lapsing + x.status.Missed), sum((x) => x.trends.Declining + x.trends.Dropping), sum((x) => x.lost_count), sum((x) => x.risk.upside),
      sum((x) => x.risk.duplicates)], { bold: true, total: true, formats: fm });

    // highlights: productivity first, then order cycle
    r += 2;
    ws.getCell(`A${r}`).value = "Highlights";
    ws.getCell(`A${r}`).font = { bold: true, size: 11 };
    r++;
    const maxBy = <T,>(xs: T[], f: (x: T) => number) => xs.reduce((a, b) => (f(b) > f(a) ? b : a));
    const minBy = <T,>(xs: T[], f: (x: T) => number) => xs.reduce((a, b) => (f(b) < f(a) ? b : a));
    const withBase = regions.filter((x) => x.month.totals.base_outlets > 0);
    const hi = maxBy(withBase, (x) => x.month.totals.rate ?? 0), lo = minBy(withBase, (x) => x.month.totals.rate ?? 1);
    const reps = regions.flatMap((x) => x.month.reps.map((p) => ({ ...p, region: x.region })));
    const behind = reps.filter((p) => p.base_outlets >= 10 && !p.on_pace).sort((a, b) => a.gap - b.gap);
    const conc = minBy(regions, (x) => (x.outlets_buying ? x.key_count / x.outlets_buying : 1));
    const dups = maxBy(regions, (x) => x.risk.duplicates);
    r = notes(ws, r, [
      `• Target: all ${base.toLocaleString("en-KE")} top outlets from ${B} buy by the end of ${C}. ${bought.toLocaleString("en-KE")} (${pct(base ? bought / base : 0)}) have so far (day ${m0.days_into_month} of ${m0.days_in_month}).`,
      `• By each outlet's usual rhythm, ${Math.round(expected).toLocaleString("en-KE")} (${pct(base ? expected / base : 0)}) should have bought by now: ${gap >= 0 ? "on pace" : `${Math.abs(gap).toLocaleString("en-KE")} outlets behind`}.`,
      `• ${overdue.toLocaleString("en-KE")} are overdue (past the day they usually buy by), worth ${kes(sum((x) => x.month.totals.overdue_sales))} in ${B}; ${dueLater.toLocaleString("en-KE")} aren't due yet.`,
      `• Highest productivity: ${hi.region} (${pct(hi.month.totals.rate)}). Lowest: ${lo.region} (${pct(lo.month.totals.rate)}).`,
      `• ${C} sales from these outlets so far: ${kes(cs)}, ${pct(bs ? cs / bs : 0)} of their ${B} ${kes(bs)}.`,
      behind.length ? `• ${behind.length} reps (with 10+ top outlets) are behind their outlets' rhythm, furthest: ${behind.slice(0, 4).map((p) => `${p.rep} (${p.region}, behind by ${Math.abs(p.gap)}${p.inactive ? ", not in current sales report" : ""})`).join(", ")}.` : "• Every rep with 10+ top outlets is on pace with their outlets' rhythm.",
      `• Order cycle: ${conc.region} is the most concentrated (${pct(conc.outlets_buying ? conc.key_count / conc.outlets_buying : 0)} of outlets make 80% of 28-day sales).`,
      dups.risk.duplicates ? `• Duplicate IDs: ${dups.region} has the most (${dups.risk.duplicates}) among top outlets. Merge them so an outlet doesn't look unbought when it ordered under its other ID.` : "",
    ]);

    // ---- Reps: productivity first, then order cycle
    const wr = wb.addWorksheet("Reps");
    const rc = ["Region", "Sales Rep", "Subregion", `Top Outlets (80% of ${B})`, `Bought in ${C}`, "Productivity", "Expected by Now", "Expected %", "vs Expected",
      "Overdue", "Due Later", `${B} Sales from Top Outlets (KES)`, `${C} Sales so Far (KES)`, "Cycle: Sales, last 28 days (KES)", "Cycle: Outlets for 80%",
      "Cycle: Declining", "Cycle: Lost from 80%", "Note"];
    header(wr, "Each rep's productivity on their top outlets – all regions", prodDef(m0), rc, [16, 24, 15, 12, 10, 11, 10, 10, 13, 9, 9, 15, 14, 15, 11, 9, 10, 26]);
    const rfm = { 6: PCT, 7: "0", 8: PCT, 12: KES, 13: KES, 14: KES };
    r = 5;
    for (const x of [...regions].sort((a, b) => a.region.localeCompare(b.region))) {
      const cyc = new Map(x.tasks.map((t) => [t.rep_key, t]));
      for (const p of x.month.reps) {
        const t = cyc.get(p.rep_key);
        put(wr, r, [x.region, p.rep, p.subregion, p.base_outlets, p.bought, p.rate, Math.round(p.expected), p.expected_rate, vsExpected(p.gap), p.overdue, p.due_later,
          p.base_sales, p.current_sales, t?.rep_sales ?? null, t?.outlets ?? null, t?.declining ?? null, t ? t.lost.length : null,
          p.inactive ? "Not in current sales report" : null], { formats: rfm });
        color(wr, r, 6, prodColor(p.rate, p.expected_rate));
        color(wr, r, 9, p.on_pace ? GREEN : RED);
        if (p.overdue) color(wr, r, 10, RED);
        if (p.inactive) color(wr, r, 18, AMBER);
        r++;
      }
    }
    filter(wr, rc.length, r - 1);
  }, `All_Regions_Top_Outlets_Productivity_${tag(day)}.xlsx`);
}
