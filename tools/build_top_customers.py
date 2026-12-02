"""Regional "Top Customers: November Purchase Status" workbooks, plus duplicate-outlet alerts.

Usage:
  python tools/build_top_customers.py --prev OCT_EXPORT_MASTER.csv --curr NOV_EXPORT_MASTER.csv \
      [--out reports/top_customers] [--asof 2026-11-18] [--radius 50]

Both inputs are SFA "export master" order-line files. --prev is the full base month
(top customers are picked from it), --curr is the month to date.

Per region it writes <Region>_Top_Customers_<Mon>_Status.xlsx with four sheets:
  Summary, Top Customers, Not Yet Bought - Follow Up, Duplicate Outlets
and one Duplicate_Outlets_All_Regions.xlsx, then zips everything.

Top customers = each rep's base-month customers ranked by value sold until they make up
80% of that rep's base-month sales (the customer that crosses 80% is included).
"Bought" = any order for that customer ID in the current month, by any rep.

Duplicate outlets = two or more customer IDs in the same region whose names match after
cleaning (case, spaces, punctuation) and whose order GPS points sit within --radius metres
of each other. Names that differ only by spacing, filler words
("SHOP", "GEN", "WA"...) or a one-letter typo are listed as "Possible" so a supervisor can confirm.
"""
import argparse, collections, csv, datetime, math, os, re, statistics, zipfile

from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill

TOP_SHARE = 0.80
# SFA region label -> report region. WEST COAST reps are part of the Coast region.
REGION_ALIAS = {"WEST COAST": "COAST"}
REGION_TITLE = {"NAIROBI CBD": "Nairobi CBD"}
# Supervisor named in each region's title (as in the 18 Nov pack). Regions not listed get no name.
REGION_SUPERVISOR = {
    "EASTERN": "Johnsam Kioko", "LOWER MOUNTAIN": "Moses Mwaka", "NAIROBI EAST": "Kathleen Karimi",
    "NAIROBI WEST": "Peter Nzuki", "NORTH RIFT": "Lawrence Kipkemoi", "SOUTH NYANZA": "Johnson Mbatia",
    "SOUTH RIFT": "Jackson Musyoka", "UPPER MOUNTAIN": "Dan Kaberia", "WEST NYANZA": "Johnson Mbatia",
}
# Reps left out of the pack (Fred Juma is a consumer sales rep, not a DSR route).
EXCLUDE_REPS = {"Fred Juma"}

HEAD_FILL = PatternFill("solid", fgColor="1F4E78")
GROUP_FILL = PatternFill("solid", fgColor="DDEBF7")
ALERT_FILL = PatternFill("solid", fgColor="FCE4D6")
HEAD_FONT = Font(bold=True, size=10, color="FFFFFF")
BODY = Font(size=10)
BOLD = Font(size=10, bold=True)
YES = Font(size=10, bold=True, color="007A33")
NO = Font(size=10, bold=True, color="C00000")
KES = '[>=1000000]#,##0.00,,"M";#,##0'


def region_title(r):
    return REGION_TITLE.get(r, r.title())


def parse_time(s):
    return datetime.datetime.strptime(s[:19], "%Y-%m-%d %H:%M:%S")


def num(s):
    try:
        return float(s)
    except (TypeError, ValueError):
        return 0.0


def load(path):
    with open(path, encoding="utf-8-sig", newline="") as f:
        rd = csv.reader(f)
        head = next(rd)
        ix = {}
        for k, n in enumerate(head):
            ix.setdefault(n, k)  # CUSTOMER_REGION appears twice; keep the first
        out = []
        for r in rd:
            if len(r) < len(head) or r[ix["ENTRY_TYPE"]] != "Order":
                continue
            g = lambda n: r[ix[n]].strip()
            out.append({
                "entry": g("ENTRY_ID"), "rep": re.sub(r"\s*-\s*\d+$", "", g("SALES_REP")).title(), "sup": g("SUPERVISOR").title(),
                "cid": g("CUSTOMER_ID"), "cname": g("CUSTOMER_NAME"), "cat": g("CUSTOMER_CATEGORY"),
                "loc": g("LOCATION_NAME"), "region": REGION_ALIAS.get(g("REGION_NAME"), g("REGION_NAME")),
                "route": g("ROUTE_NAME"), "value": num(g("VALUE_SOLD")), "time": parse_time(g("ENTRY_TIME")),
                "lat": num(g("LATITUDE")), "lon": num(g("LONGITUDE")),
            })
    return out


def metres(a, b):
    (la1, lo1), (la2, lo2) = a, b
    p = math.pi / 180
    h = math.sin((la2 - la1) * p / 2) ** 2 + math.cos(la1 * p) * math.cos(la2 * p) * math.sin((lo2 - lo1) * p / 2) ** 2
    return 2 * 6371000 * math.asin(math.sqrt(h))


def clean_name(s):
    return re.sub(r"[^A-Z0-9]+", " ", s.upper()).strip()


# Words that do not tell two outlets apart ("BADRUU" vs "BADRUU SHOP", "MORAA SHOP" vs "BA MORAA SHOP").
FILLER = {"SHOP", "SHOPS", "GEN", "GENERAL", "STORE", "STORES", "SUPERMARKET", "SUPERMKT", "MINIMART", "MINI", "MART",
          "WHOLESALE", "WHOLESALERS", "WHOLESALER", "ENTERPRISE", "ENTERPRISES", "TRADERS", "TRADER", "TRADING",
          "LTD", "LIMITED", "CO", "AND", "THE", "WA", "BA", "KWA", "DUKA", "KIOSK", "CEREALS", "HARDWARE"}


def same_outlet_name(a, b):
    """Near-identical names only: spacing, filler words, or a one-letter typo. Never A vs B or No.1 vs No.24."""
    ta, tb = a.split(), b.split()
    if {t for t in ta if any(ch.isdigit() for ch in t)} != {t for t in tb if any(ch.isdigit() for ch in t)}:
        return False
    if {t for t in ta if len(t) == 1} != {t for t in tb if len(t) == 1}:
        return False
    if a.replace(" ", "") == b.replace(" ", ""):
        return True
    ca, cb = [t for t in ta if t not in FILLER], [t for t in tb if t not in FILLER]
    if ca and ca == cb:
        return True
    ja, jb = "".join(ca), "".join(cb)
    # one-letter typo (DOCAT/DOCATT, HOMWAY/HOMEWAY); same first letter so IMANI/AMANI, WENDO/PENDO stay apart
    if min(len(ja), len(jb)) >= 6 and ja[0] == jb[0] and _edits_at_most_one(ja, jb):
        return True
    return False


def _edits_at_most_one(a, b):
    if abs(len(a) - len(b)) > 1:
        return False
    if len(a) > len(b):
        a, b = b, a
    i = 0
    while i < len(a) and a[i] == b[i]:
        i += 1
    return a[i + (len(a) == len(b)):] == b[i + 1:]


def header(ws, title, note, cols, widths):
    ws["A1"] = title
    ws["A1"].font = Font(bold=True, size=12)
    ws["A2"] = note
    ws["A2"].font = Font(size=9)
    for i, (c, w) in enumerate(zip(cols, widths), 1):
        cell = ws.cell(4, i, c)
        cell.font, cell.fill = HEAD_FONT, HEAD_FILL
        cell.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
        ws.column_dimensions[cell.column_letter].width = w
    ws.row_dimensions[4].height = 45
    ws.freeze_panes = "B5"


def put(ws, row, values, font=BODY, fill=None, formats=None):
    for i, v in enumerate(values, 1):
        c = ws.cell(row, i, v)
        c.font = font
        if fill:
            c.fill = fill
        if formats and formats.get(i):
            c.number_format = formats[i]


def find_duplicates(rows, radius):
    """Groups of customer IDs that look like one outlet: same region, same/similar name, same spot."""
    by = collections.defaultdict(list)
    for r in rows:
        by[r["cid"]].append(r)
    outlets = []
    for cid, rs in by.items():
        pts = [(r["lat"], r["lon"]) for r in rs if r["lat"] and r["lon"]]
        last = max(rs, key=lambda r: r["time"])
        orders = {r["entry"] for r in rs}
        outlets.append({
            "cid": cid, "name": last["cname"], "key": clean_name(last["cname"]), "cat": last["cat"],
            "loc": last["loc"], "region": collections.Counter(r["region"] for r in rs).most_common(1)[0][0],
            "reps": sorted({r["rep"] for r in rs}), "routes": sorted({r["route"] for r in rs}),
            "pt": (statistics.median(p[0] for p in pts), statistics.median(p[1] for p in pts)) if pts else None,
            "orders": len(orders), "value": sum(r["value"] for r in rs), "last": last["time"],
            "first": min(r["time"] for r in rs),
        })
    groups = []
    for region in sorted({o["region"] for o in outlets}):
        os_ = [o for o in outlets if o["region"] == region and o["pt"]]
        parent = {o["cid"]: o["cid"] for o in os_}
        kind = {}

        def find(x):
            while parent[x] != x:
                parent[x] = parent[parent[x]]
                x = parent[x]
            return x

        # Bucket points on a ~radius grid so we only compare neighbours.
        cell = radius / 111000
        grid = collections.defaultdict(list)
        for o in os_:
            grid[(int(o["pt"][0] // cell), int(o["pt"][1] // cell))].append(o)
        for (gx, gy), bucket in grid.items():
            near = [o for dx in (-1, 0, 1) for dy in (-1, 0, 1) for o in grid.get((gx + dx, gy + dy), [])]
            for a in bucket:
                for b in near:
                    if a["cid"] >= b["cid"] or metres(a["pt"], b["pt"]) > radius:
                        continue
                    if a["key"] == b["key"]:
                        k = "Confirmed"
                    elif same_outlet_name(a["key"], b["key"]):
                        k = "Possible"
                    else:
                        continue
                    ra, rb = find(a["cid"]), find(b["cid"])
                    if ra != rb:
                        parent[rb] = ra
                    kind[(a["cid"], b["cid"])] = k
        comp = collections.defaultdict(list)
        for o in os_:
            comp[find(o["cid"])].append(o)
        for members in comp.values():
            if len(members) < 2:
                continue
            ids = {m["cid"] for m in members}
            exact = len({m["key"] for m in members}) == 1
            spread = max(metres(a["pt"], b["pt"]) for a in members for b in members)
            members.sort(key=lambda m: (-m["orders"], -m["last"].timestamp(), m["cid"]))  # busiest ID first
            groups.append({
                "region": region, "members": members, "level": "Confirmed" if exact else "Possible",
                "spread": spread, "value": sum(m["value"] for m in members),
                "same_rep": len(set.intersection(*[set(m["reps"]) for m in members])) > 0,
            })
    groups.sort(key=lambda g: (g["region"], g["level"] != "Confirmed", -g["value"]))
    return groups


def write_duplicates(ws, title, groups, radius, with_region):
    note = (f"A possible duplicate is two or more customer IDs in the same region at the same spot (median order GPS "
            f"within {radius:.0f} m). Confirmed = identical name after removing case, spaces and punctuation. "
            "Possible = same name apart from spacing, filler words (SHOP, GEN, WA...) or a one-letter typo. Keep the ID with the most orders (listed first) and merge or "
            "deactivate the rest in the SFA. Source: SFA export master, Oct and Nov orders.")
    cols = ["Group", "Alert", "Customer ID", "Customer Name", "Category", "Location", "Sales Rep(s)", "Route(s)",
            "Latitude", "Longitude", "Metres Apart (max)", "Orders", "Sales (KES)", "First Order", "Last Order",
            "Same Rep on All IDs?", "Suggested Action"]
    widths = [8, 11, 10, 34, 13, 16, 26, 26, 10, 10, 10, 8, 13, 12, 12, 10, 34]
    if with_region:
        cols.insert(1, "Region")
        widths.insert(1, 16)
    header(ws, title, note, cols, widths)
    off = 1 if with_region else 0
    fm = {11 + off: "0", 13 + off: KES, 14 + off: "dd-mmm-yyyy", 15 + off: "dd-mmm-yyyy", 9 + off: "0.000000",
          10 + off: "0.000000"}
    row = 5
    if not groups:
        ws.cell(row, 1, "No duplicate outlets found.").font = BOLD
        return
    for n, g in enumerate(groups, 1):
        for k, m in enumerate(g["members"]):
            keep = k == 0
            action = ("Keep: most orders" if keep else
                      f"Merge into {g['members'][0]['cid']} / deactivate")
            vals = [n, g["level"], int(m["cid"]) if m["cid"].isdigit() else m["cid"], m["name"], m["cat"], m["loc"],
                    ", ".join(m["reps"]), ", ".join(m["routes"]), round(m["pt"][0], 6), round(m["pt"][1], 6),
                    round(g["spread"]), m["orders"], round(m["value"], 2), m["first"], m["last"],
                    "Yes" if g["same_rep"] else "No", action]
            if with_region:
                vals.insert(1, region_title(g["region"]))
            put(ws, row, vals, fill=GROUP_FILL if n % 2 else None, formats=fm)
            ws.cell(row, 2 + off).font = NO if g["level"] == "Confirmed" else BOLD
            row += 1


def build(prev_rows, curr_rows, out, asof, radius, dup_rows=None):
    os.makedirs(out, exist_ok=True)
    prev_mon = prev_rows[0]["time"].strftime("%b")
    curr_mon = curr_rows[0]["time"].strftime("%b")
    prev_long = prev_rows[0]["time"].strftime("%b %Y")
    c0, c1 = min(r["time"] for r in curr_rows), max(r["time"] for r in curr_rows)
    curr_full = c0.strftime("%B")
    period = f"{c0.day}–{c1.day} {curr_mon} {c1.year}"
    note = (f'Top customers = each rep\'s {prev_long} customers ranked by value sold until they make up 80% of that '
            f'rep\'s {prev_mon} sales. "Bought in {curr_mon}" = any SFA order for that customer {period} (any rep). '
            "Source: SFA export master.")
    asof_s = asof.strftime("%d %b %Y").lstrip("0")

    rep_region = {}
    for rep, rs in _group(prev_rows + curr_rows, "rep").items():
        rep_region[rep] = collections.Counter(r["region"] for r in rs).most_common(1)[0][0]
    prev_by_rep = _group(prev_rows, "rep")
    curr_by_cid = _group(curr_rows, "cid")
    all_by_cid = _group(prev_rows + curr_rows, "cid")
    rep_last = {rep: max(r["time"] for r in rs) for rep, rs in _group(prev_rows + curr_rows, "rep").items()}
    cust_info = {cid: max(rs, key=lambda r: r["time"]) for cid, rs in all_by_cid.items()}
    dups = find_duplicates(dup_rows or prev_rows + curr_rows, radius)

    written = []
    for region in sorted({rep_region[r] for r in prev_by_rep}):
        reps = [r for r in prev_by_rep if rep_region[r] == region]
        title = region_title(region)
        reps_data = []
        for rep in reps:
            rs = prev_by_rep[rep]
            total = sum(r["value"] for r in rs)
            per = collections.defaultdict(float)
            orders = collections.defaultdict(set)
            for r in rs:
                per[r["cid"]] += r["value"]
                orders[r["cid"]].add(r["entry"])
            ranked = sorted(per.items(), key=lambda kv: (-round(kv[1], 2), _sortid(kv[0])))
            top, cum = [], 0.0
            for cid, v in ranked:
                if total <= 0 or cum / total >= TOP_SHARE:
                    break
                cum += v
                top.append((cid, v, cum))
            rows = []
            for rank, (cid, v, c) in enumerate(top, 1):
                nov = curr_by_cid.get(cid, [])
                info = cust_info[cid]
                reps_nov = sorted({r["rep"] for r in nov})
                rows.append({
                    "rank": rank, "cid": cid, "name": info["cname"], "cat": info["cat"], "loc": info["loc"],
                    "val": v, "share": v / total, "cum": c / total, "bought": bool(nov),
                    "n_orders": len({r["entry"] for r in nov}), "n_sales": sum(r["value"] for r in nov),
                    "last_nov": max(r["time"] for r in nov) if nov else None, "via": reps_nov,
                    "last_any": max(r["time"] for r in all_by_cid[cid]), "prev_orders": len(orders[cid]),
                })
            reps_data.append((rep, total, rows))
        reps_data.sort(key=lambda t: -t[1])

        wb = Workbook()
        ws = wb.active
        ws.title = "Summary"
        head = f"{title} – Top Customers: {curr_full} Purchase Status"
        if region in REGION_SUPERVISOR:
            head += f"  |  Supervisor: {REGION_SUPERVISOR[region]}"
        header(ws, head, note,
               ["Sales Rep", f"{prev_mon} Sales (KES)", f"Customers Generating 80% of {prev_mon} Sales",
                f"{prev_mon} Sales from Those Customers (KES)", f"Bought in {curr_mon}",
                f"Not Yet Bought in {curr_mon}", f"% Bought in {curr_mon}",
                f"{curr_mon} Sales from Those Customers (KES)", "Of Which Ordered via Another Rep"],
               [26, 14, 14, 16, 10, 11, 10, 16, 13])
        fm = {2: KES, 4: KES, 7: "0%", 8: KES}
        row = 5
        for rep, total, rows in reps_data:
            put(ws, row, [rep, round(total, 2), len(rows), round(sum(r["val"] for r in rows), 2),
                          sum(r["bought"] for r in rows), f"=C{row}-E{row}", f"=IFERROR(E{row}/C{row},0)",
                          round(sum(r["n_sales"] for r in rows), 2),
                          sum(1 for r in rows if r["bought"] and rep not in r["via"])], formats=fm)
            row += 1
        last = row - 1
        put(ws, row, [f"{title} total"] + [f"=SUM({c}5:{c}{last})" for c in "BCDEF"] +
            [f"=IFERROR(E{row}/C{row},0)"] + [f"=SUM({c}5:{c}{last})" for c in "HI"], font=BOLD, fill=GROUP_FILL,
            formats=fm)
        region_dups = [g for g in dups if g["region"] == region]
        if region_dups:
            row += 2
            conf = sum(g["level"] == "Confirmed" for g in region_dups)
            ids = sum(len(g["members"]) for g in region_dups)
            ws.cell(row, 1, f"Duplicate outlet alert: {len(region_dups)} groups ({conf} confirmed, "
                            f"{len(region_dups) - conf} possible) covering {ids} customer IDs. "
                            "See the Duplicate Outlets sheet.").font = NO

        ws = wb.create_sheet("Top Customers")
        header(ws, f"{title} – {prev_mon} top customers per rep and {curr_mon} purchase status", note,
               ["Sales Rep", "Rank", "Customer ID", "Customer Name", "Category", "Location", f"{prev_mon} Sales (KES)",
                f"% of Rep {prev_mon} Sales", "Cumulative %", f"Bought in {curr_mon}?", f"{curr_mon} Orders",
                f"{curr_mon} Sales (KES)", f"Last {curr_mon} Order", f"{curr_mon} Ordered via"],
               [24, 6, 10, 38, 13, 16, 13, 9, 10, 9, 8, 13, 10, 24])
        dup_ids = {m["cid"] for g in dups for m in g["members"]}
        fm = {7: KES, 8: "0%", 9: "0%", 12: KES}
        row = 5
        for rep, total, rows in reps_data:
            if row > 5:
                row += 1  # blank line between reps
            b = sum(r["bought"] for r in rows)
            pct = f"{b / len(rows):.0%}" if rows else "0%"
            put(ws, row, [rep, None, None, f"{b} of {len(rows)} top customers have bought in {curr_mon} ({pct})"]
                + [None] * 10, font=BOLD, fill=GROUP_FILL)
            row += 1
            for r in rows:
                put(ws, row, [rep, r["rank"], _id(r["cid"]), r["name"], r["cat"], r["loc"], round(r["val"], 2),
                              r["share"], r["cum"], "Yes" if r["bought"] else "No", r["n_orders"] or None,
                              round(r["n_sales"], 2) if r["bought"] else None,
                              r["last_nov"].strftime("%d-%b") if r["last_nov"] else None,
                              ", ".join(r["via"]) or None], formats=fm)
                ws.cell(row, 10).font = YES if r["bought"] else NO
                if r["cid"] in dup_ids:
                    ws.cell(row, 4).fill = ALERT_FILL
                row += 1

        ws = wb.create_sheet("Not Yet Bought - Follow Up")
        header(ws, f"{title} – top customers with no order yet in {curr_mon} ({period.rsplit(' ', 1)[0]}), "
                   "grouped by rep, longest since last order first",
               note + f" Last order = latest SFA order for the customer by any rep (export covers 1 {prev_mon} "
                      f"onwards). Days counted to {asof_s}.",
               ["Sales Rep", "Customer ID", "Customer Name", "Category", "Location", "Last Order Date",
                "Days Since Last Order", f"{prev_mon} Sales (KES)", f"{prev_mon} Orders", "Action / Comment"],
               [24, 10, 38, 13, 16, 22, 11, 13, 9, 34])
        fm = {6: "dd-mmm-yyyy", 8: KES}
        row = 5
        for rep, total, rows in reps_data:
            miss = sorted((r for r in rows if not r["bought"]), key=lambda r: (r["last_any"], _sortid(r["cid"])))
            if row > 5:
                row += 1
            put(ws, row, [rep, None, f"{len(miss)} of {len(rows)} top customers not yet ordered in {curr_mon}", None,
                          None, f"Rep last SFA order: {rep_last[rep].strftime('%d-%b-%Y')}"] + [None] * 4,
                font=BOLD, fill=GROUP_FILL)
            row += 1
            for r in miss:
                put(ws, row, [rep, _id(r["cid"]), r["name"], r["cat"], r["loc"], r["last_any"],
                              (asof - r["last_any"].date()).days, round(r["val"], 2), r["prev_orders"],
                              "Possible duplicate outlet: check the Duplicate Outlets sheet"
                              if r["cid"] in dup_ids else None], formats=fm)
                ws.cell(row, 7).font = NO
                row += 1

        ws = wb.create_sheet("Duplicate Outlets")
        write_duplicates(ws, f"{title} – possible duplicate outlets (same name, same region, same location)",
                         region_dups, radius, with_region=False)

        name = f"{title.replace(' ', '_')}_Top_Customers_{curr_mon}_Status.xlsx"
        wb.save(os.path.join(out, name))
        written.append(name)

    wb = Workbook()
    ws = wb.active
    ws.title = "Summary"
    header(ws, "Duplicate outlet alerts – all regions", f"Same name, same region, same location within "
           f"{radius:.0f} m. Source: SFA export master, {prev_mon} and {curr_mon} orders.",
           ["Region", "Duplicate Groups", "Confirmed", "Possible", "Customer IDs Involved", "Extra IDs to Merge",
            "Groups on One Rep", "Sales Through Duplicates (KES)"], [18, 11, 11, 11, 12, 12, 12, 16])
    row = 5
    for region in sorted({g["region"] for g in dups}):
        gs = [g for g in dups if g["region"] == region]
        put(ws, row, [region_title(region), len(gs), sum(g["level"] == "Confirmed" for g in gs),
                      sum(g["level"] == "Possible" for g in gs), sum(len(g["members"]) for g in gs),
                      sum(len(g["members"]) - 1 for g in gs), sum(g["same_rep"] for g in gs),
                      round(sum(g["value"] for g in gs), 2)], formats={8: KES})
        row += 1
    put(ws, row, ["Total"] + [f"=SUM({c}5:{c}{row - 1})" for c in "BCDEFGH"], font=BOLD, fill=GROUP_FILL,
        formats={8: KES})
    write_duplicates(wb.create_sheet("Duplicate Outlets"), "Possible duplicate outlets – all regions", dups,
                     radius, with_region=True)
    wb.save(os.path.join(out, "Duplicate_Outlets_All_Regions.xlsx"))
    written.append("Duplicate_Outlets_All_Regions.xlsx")

    zpath = os.path.join(out, f"Regional_Top_Customers_{curr_mon}_Status.zip")
    with zipfile.ZipFile(zpath, "w", zipfile.ZIP_DEFLATED) as z:
        for n in written:
            z.write(os.path.join(out, n), n)
    return written, zpath, dups


def _group(rows, key):
    g = collections.defaultdict(list)
    for r in rows:
        g[r[key]].append(r)
    return g


def _sortid(cid):
    return (0, int(cid), "") if cid.isdigit() else (1, 0, cid)


def _id(cid):
    return int(cid) if cid.isdigit() else cid


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--prev", required=True, help="export master for the full base month (e.g. October)")
    ap.add_argument("--curr", required=True, help="export master for the current month to date")
    ap.add_argument("--out", default="reports/top_customers")
    ap.add_argument("--asof", help="date days are counted to (default: latest order date in --curr)")
    ap.add_argument("--radius", type=float, default=50, help="metres within which two IDs count as one spot")
    ap.add_argument("--exclude-rep", action="append", help="rep name to leave out (repeatable)")
    a = ap.parse_args()
    skip = EXCLUDE_REPS | set(a.exclude_rep or [])
    prev_all = load(a.prev)
    prev = [r for r in prev_all if r["rep"] not in skip]
    curr = load(a.curr)  # keep every rep here: a customer bought in Nov whoever took the order
    asof = (datetime.date.fromisoformat(a.asof) if a.asof else max(r["time"] for r in curr).date())
    written, zpath, dups = build(prev, curr, a.out, asof, a.radius, dup_rows=prev_all + curr)
    conf = sum(g["level"] == "Confirmed" for g in dups)
    print(f"Wrote {len(written)} workbooks and {zpath}")
    print(f"Duplicate outlet groups: {len(dups)} ({conf} confirmed, {len(dups) - conf} possible)")


if __name__ == "__main__":
    main()
