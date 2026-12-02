/** Month-on-month productivity on the outlets giving 80% of sales: shared by the page and the Excel downloads. */
import type { KeyMonth, KeyMonthRep, KeyMonthRow } from "@/lib/api";
import { F } from "@/lib/format";

export const monthName = (label: string) => label.split(" ")[0];
const dDay = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

/** Share of the month gone: productivity at or above it is on pace. */
export const monthPace = (m: Pick<KeyMonth, "days_into_month" | "days_in_month">) => m.days_into_month / m.days_in_month;

/** WhatsApp message: the rep's top outlets of last month with no order this month: overdue first, then due later, biggest first. */
export function productivityMessage(r: KeyMonthRep, rows: KeyMonthRow[], m: KeyMonth) {
  const first = r.rep.split(" ")[0];
  const B = monthName(m.base_label), C = monthName(m.current_label);
  const mine = rows.filter((x) => x.rep_key === r.rep_key && !x.bought).sort((a, b) => b.base_sales - a.base_sales);
  if (!mine.length) return `Hi ${first}, all ${r.base_outlets} of your top outlets from ${B} (the ones giving 80% of your sales) have already ordered in ${C}. Well done: keep their orders full.`;
  const overdue = mine.filter((x) => x.status === "Overdue"), later = mine.filter((x) => x.status !== "Overdue");
  const line = (x: KeyMonthRow) => `• ${x.outlet}: usually buys every ~${x.cycle} days${x.last_any ? `, last ordered ${dDay(x.last_any)} (${x.days_since} days ago)` : ""}. Bought ${F.kesk(x.base_sales)} in ${B}.`;
  const lines = [
    ...(overdue.length ? [`OVERDUE (should have ordered by now):`, ...overdue.slice(0, 10).map(line), ...(overdue.length > 10 ? [`…and ${overdue.length - 10} more.`] : [])] : []),
    ...(later.length ? [`${overdue.length ? "\n" : ""}Due later this month:`, ...later.slice(0, 6).map((x) => `• ${x.outlet}: due by ${dDay(x.due_by)}. Bought ${F.kesk(x.base_sales)} in ${B}.`), ...(later.length > 6 ? [`…and ${later.length - 6} more.`] : [])] : []),
  ];
  const status = r.gap >= 0 ? "you're on pace" : `you're ${Math.abs(r.gap)} behind where their buying rhythm says you should be`;
  return `Hi ${first}, every one of your ${r.base_outlets} top outlets from ${B} (the ones giving 80% of your sales) should order in ${C}. ${r.bought} have so far: ${status}.\n\n${lines.join("\n")}\n\nPlease visit or call each one and get their ${C} order in. Tell me if any has a problem (stock, price, credit, competitor).`;
}
