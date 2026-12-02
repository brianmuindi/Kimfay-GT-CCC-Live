"""Turn Kim-Fay SFA exports into the GT CCC dashboard's data files.

Usage:
  python tools/build_dashboard_data.py --sales SALES_BY_REPS.csv --orders EXPORT_MASTER.csv \
      --targets TARGETS.xlsx [--status KIMFAY_SAT.xlsx] [--offroute OFF_ROUTE.xlsx] \
      [--routes ROUTE_PLAN.csv] [--out data/live] [--month Nov] [--selling-days 25]

Each run adds one checkpoint snapshot (the time the sales report was pulled) to
<out>/checkpoints.csv, so running it at 9:00, 11:00, 2:00 and 4:30 builds the
day's pace line. A new day starts a fresh checkpoints file.
"""
import argparse, collections, csv, datetime, os, re, sys, zipfile
import xml.etree.ElementTree as ET

REGION = "Lake Region"
SUBREGIONS = {"WEST NYANZA": "West Nyanza", "SOUTH NYANZA": "South Nyanza"}
# Target re-assignments agreed with the CCC: rep in the sales report -> rep named in the targets file.
TARGET_COVER = {"EVANS RUOTI": "EVERLYNE AWITI OTIENDE"}
KIMFAY_BRANDS = {"TISHU POA", "COSY POA", "COSY", "SIFA", "FAY"}
TP_SERV = {"TOILET PAPER", "SERVIETTES"}
FOCUS = ["TP + Serviettes", "Kim-Fay brands"]
KIMFAY_TARGET_IN_CASES = False
CHECKPOINT_SLOTS = ["09:00", "11:00", "14:00", "16:30"]

NS = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"


def xlsx_sheets(path):
    """Read every sheet of an .xlsx as lists of strings, without a styles parser."""
    z = zipfile.ZipFile(path)
    ss = []
    if "xl/sharedStrings.xml" in z.namelist():
        for si in ET.fromstring(z.read("xl/sharedStrings.xml")).findall(NS + "si"):
            ss.append("".join(t.text or "" for t in si.iter(NS + "t")))
    rels = z.read("xl/_rels/workbook.xml.rels").decode()
    rid = {}
    for m in re.finditer(r"<Relationship [^>]*>", rels):
        tag = m.group()
        i, t = re.search(r'Id="([^"]+)"', tag), re.search(r'Target="([^"]+)"', tag)
        if i and t:
            rid[i.group(1)] = t.group(1)
    out = {}
    wb = z.read("xl/workbook.xml").decode()
    for name, r in re.findall(r'<sheet [^>]*name="([^"]+)"[^>]*r:id="([^"]+)"', wb):
        target = rid[r].lstrip("/")
        path_in = target if target.startswith("xl/") else "xl/" + target
        rows = []
        for row in ET.fromstring(z.read(path_in)).iter(NS + "row"):
            vals = {}
            for c in row.findall(NS + "c"):
                col = 0
                for ch in re.match(r"[A-Z]+", c.get("r")).group():
                    col = col * 26 + ord(ch) - 64
                v = c.find(NS + "v")
                if c.get("t") == "s" and v is not None:
                    val = ss[int(v.text)]
                elif c.get("t") == "inlineStr":
                    val = "".join(x.text or "" for x in c.iter(NS + "t"))
                else:
                    val = v.text if v is not None else ""
                vals[col - 1] = val
            if vals:
                rows.append([vals.get(i, "") for i in range(max(vals) + 1)])
        out[name] = rows
    return out


def num(s):
    s = (s or "").replace(",", "").strip()
    try:
        return float(s)
    except ValueError:
        return 0.0


def key(name):
    return re.sub(r"\s+", " ", (name or "").strip().upper())


def title(name):
    return " ".join(w.capitalize() for w in name.split())


def read_csv(path):
    with open(path, encoding="utf-8-sig", newline="") as f:
        return list(csv.DictReader(f))


def read_targets(path, month):
    """Return {REP KEY: {metric: monthly value}} for the Nyanza sheets."""
    sheets = xlsx_sheets(path)
    targets = {}
    for sheet in ("South Nyanza", "West Nyanza"):
        rows = sheets.get(sheet, [])
        if len(rows) < 2:
            continue
        col = rows[1].index(month)
        rep = None
        for r in rows[2:]:
            if len(r) > 1 and r[1].startswith("Reference"):
                rep = key(r[0])
                targets[rep] = {"subregion": sheet}
                continue
            if rep and r and r[0] and len(r) > col and r[col]:
                label = r[0].lower()
                metric = ("value" if label.startswith("value") else
                          "kimfay_volume" if label.startswith("kim-fay volume") else
                          "outlets" if label.startswith("outlets") else
                          "lppc" if label.startswith("lppc") else
                          "tp_serv" if label.startswith("tp + serviettes") else None)
                if metric:
                    targets[rep][metric] = num(r[col])
    return targets


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--sales", required=True)
    ap.add_argument("--orders", required=True)
    ap.add_argument("--targets", required=True)
    ap.add_argument("--status")
    ap.add_argument("--offroute")
    ap.add_argument("--routes")
    ap.add_argument("--out", default="data/live")
    ap.add_argument("--month", default=None, help="Target month column, e.g. Nov (default: month of the sales report)")
    ap.add_argument("--selling-days", type=int, default=25)
    ap.add_argument("--pulled-at", help="Snapshot time YYYY-MM-DDTHH:MM (default: from the sales file name)")
    a = ap.parse_args()
    os.makedirs(a.out, exist_ok=True)

    sales = [r for r in read_csv(a.sales) if key(r["REGION"]) in SUBREGIONS]
    if not sales:
        sys.exit("No West or South Nyanza reps in the sales report.")
    day = sales[0]["DATE"][:10]
    m = re.search(r"(\d{4}-\d{2}-\d{2})T(\d{2})(\d{2})", os.path.basename(a.sales))
    pulled = a.pulled_at or (f"{m.group(1)}T{m.group(2)}:{m.group(3)}" if m else datetime.datetime.now().strftime("%Y-%m-%dT%H:%M"))
    month = a.month or datetime.date.fromisoformat(day).strftime("%b")
    targets = read_targets(a.targets, month)

    orders = [r for r in read_csv(a.orders) if (r.get("ENTRY_TIME") or "")[:10] == day]
    by_rep = collections.defaultdict(list)
    for r in orders:
        by_rep[key(r["SALES_REP"])].append(r)

    weekday = datetime.date.fromisoformat(day).strftime("%a").upper()
    plan_route = {}
    if a.routes:
        cnt = collections.defaultdict(collections.Counter)
        for r in read_csv(a.routes):
            if r["VISIT_DAY"] == weekday:
                cnt[key(r["USER_NAME"])][r["ROUTE_NAME"]] += 1
        plan_route = {k: c.most_common(1)[0][0] for k, c in cnt.items()}

    reps_out, sku_sales_out, missing_targets = [], [], []
    sku_target_sum = collections.defaultdict(float)
    for r in sorted(sales, key=lambda r: (key(r["REGION"]), key(r["NAME"]))):
        k = key(r["NAME"])
        sub = SUBREGIONS[key(r["REGION"])]
        t = targets.get(TARGET_COVER.get(k, k))
        if not t:
            missing_targets.append(title(r["NAME"]))
            t = {}
        lines = by_rep.get(k, [])
        actual = int(num(r["ACTUAL VISITS"]))
        route = collections.Counter(x["ROUTE_NAME"] for x in lines).most_common(1)
        route = route[0][0] if route else plan_route.get(k, "")
        reps_out.append({
            "region": REGION, "rep": title(r["NAME"]), "subregion": sub, "route": route or "—",
            "status": "Active" if actual > 0 else "Not active",
            "planned_visits": int(num(r["TARGET VISIT"])), "actual_visits": actual,
            "productive_calls": int(num(r["UNIQUE SUCCESSFUL VISITS"])), "order_lines": len(lines),
            "daily_target": round(t.get("value", 0) / a.selling_days),
            "sales": round(num(r["SALES"]), 2),
            "lppc_target": round(t.get("lppc", 0), 2),
            "first_checkin": r["FIRST CHECKIN"] if r["FIRST CHECKIN"] != "----" else "",
        })
        sku_target_sum[("TP + Serviettes", sub)] += t.get("tp_serv", 0) / a.selling_days
        # The Kim-Fay Volume target is in converted volume (tracker basis), not cases, so it is
        # not compared with cases sold until the conversion is confirmed.
        sku_target_sum[("Kim-Fay brands", sub)] += (t.get("kimfay_volume", 0) / a.selling_days) if KIMFAY_TARGET_IN_CASES else 0
        if actual > 0:
            for sku in FOCUS:
                pick = [x for x in lines if (x["PRODUCT_CATEGORY"].upper() in TP_SERV if sku == "TP + Serviettes" else x["BRAND_NAME"].upper() in KIMFAY_BRANDS)]
                sku_sales_out.append({
                    "region": REGION, "rep": title(r["NAME"]), "subregion": sub, "sku": sku,
                    "units": round(sum(num(x["HIGHEST_UNIT_SOLD"]) for x in pick), 2),
                    "value_kes": round(sum(num(x["VALUE_SOLD"]) for x in pick), 2),
                    "buying_outlets": len({x["CUSTOMER_ID"] for x in pick}),
                })

    sku_targets_out = [{"region": REGION, "sku": s, "subregion": sub, "target_units": round(v, 1)}
                       for (s, sub), v in sku_target_sum.items()]

    lake = {key(r["NAME"]): r for r in sales}
    issues_out = []
    n = 0
    if a.status:
        for rows in xlsx_sheets(a.status).values():
            hdr = [h.upper() for h in rows[0]]
            for r in rows[1:]:
                d = dict(zip(hdr, r))
                k = key(d.get("REP NAME"))
                if k not in lake:
                    continue
                n += 1
                logged = (d.get("STATUS DATE") or day)[:16].replace(" ", "T")
                if len(logged) == 10:
                    logged += "T08:00"
                issues_out.append({
                    "region": REGION, "id": f"ATT-{n:02d}", "logged_at": logged, "subregion": SUBREGIONS[key(lake[k]["REGION"])],
                    "rep": title(d["REP NAME"]), "issue_type": "Low check-ins",
                    "detail": f'{d.get("CATEGORY", "")}: {d.get("NOTES", "")}'.strip(": "),
                    "intervention": "Confirm the rep's status and whether the route needs cover", "owner": "CCC / Supervisor",
                    "deadline": f"{day}T11:00", "status": "Resolved" if d.get("APPROVED BY") else "Open",
                    "verification": (f'Approved by {title(d["APPROVED BY"])}: {d.get("APPROVAL NOTES", "")}'.strip(": ") if d.get("APPROVED BY") else ""),
                })
    if a.offroute:
        for rows in xlsx_sheets(a.offroute).values():
            hdr = [h.upper() for h in rows[0]]
            for r in rows[1:]:
                d = dict(zip(hdr, r))
                k = key(d.get("REP NAME"))
                if k not in lake:
                    continue
                n += 1
                logged = (d.get("ENTRY TIME") or day)[:16].replace(" ", "T")
                issues_out.append({
                    "region": REGION, "id": f"OFR-{n:02d}", "logged_at": logged, "subregion": SUBREGIONS[key(lake[k]["REGION"])],
                    "rep": title(d["REP NAME"]), "issue_type": "Off-route request", "detail": d.get("REASON", ""),
                    "intervention": "Confirm the route allocation and correct it in the route plan", "owner": "CCC / Supervisor",
                    "deadline": f"{day}T14:00", "status": "In progress" if d.get("STATUS", "").lower() == "active" else "Resolved",
                    "verification": "",
                })

    # Checkpoint snapshots: keep today's earlier pulls, replace any pull at the same minute.
    cp_path = os.path.join(a.out, "checkpoints.csv")
    old = [r for r in read_csv(cp_path) if r["time"][:10] == day and r["time"] != pulled] if os.path.exists(cp_path) else []
    hh, mm = map(int, pulled[11:16].split(":"))
    label = f"{(hh % 12) or 12}:{mm:02d} {'AM' if hh < 12 else 'PM'}"
    mins = hh * 60 + mm
    slot = min(CHECKPOINT_SLOTS, key=lambda s: abs(int(s[:2]) * 60 + int(s[3:]) - mins))
    new = [{"time": pulled, "label": label, "slot": slot, "region": REGION, "subregion": r["subregion"], "rep": r["rep"],
            "check_ins": r["actual_visits"], "productive_calls": r["productive_calls"], "sales": r["sales"]} for r in reps_out]
    if not any(r["time"].endswith("T08:00") for r in old):
        new += [{"time": f"{day}T08:00", "label": "Day start", "slot": "", "region": REGION, "subregion": r["subregion"],
                 "rep": r["rep"], "check_ins": 0, "productive_calls": 0, "sales": 0} for r in reps_out]
    checkpoints = sorted(old + new, key=lambda r: (r["time"], r["rep"]))

    def write(name, rows, fields):
        with open(os.path.join(a.out, name), "w", newline="", encoding="utf-8") as f:
            w = csv.DictWriter(f, fieldnames=fields)
            w.writeheader()
            w.writerows(rows)

    write("reps.csv", reps_out, list(reps_out[0]))
    write("sku_targets.csv", sku_targets_out, ["region", "sku", "subregion", "target_units"])
    write("sku_sales.csv", sku_sales_out, ["region", "rep", "subregion", "sku", "units", "value_kes", "buying_outlets"])
    write("issues.csv", issues_out, ["region", "id", "logged_at", "subregion", "rep", "issue_type", "detail", "intervention", "owner", "deadline", "status", "verification"])
    write("checkpoints.csv", checkpoints, ["time", "label", "slot", "region", "subregion", "rep", "check_ins", "productive_calls", "sales"])

    print(f"Day {day}, snapshot {pulled} ({label}, {slot} checkpoint), targets {month} / {a.selling_days} days")
    print(f"{len(reps_out)} reps, {len(sku_sales_out)} focus rows, {len(issues_out)} issues, {len(checkpoints)} checkpoint rows")
    if missing_targets:
        print("No target for:", ", ".join(missing_targets))


if __name__ == "__main__":
    main()
