"""Turn SFA exports into stored records.

Every loader takes a list of dict records keyed by the SFA's column names (upper case),
so a future live-API source only has to produce the same records and call the same loader.
"""
import csv, datetime, io, os, re
from . import db, settings as S, xlsx


def key(name):
    return re.sub(r"\s+", " ", (name or "").strip().upper())


def title(name):
    return " ".join(w.capitalize() for w in (name or "").split())


def num(s):
    s = str(s or "").replace(",", "").strip()
    try:
        return float(s)
    except ValueError:
        return 0.0


def clean_time(s):
    s = xlsx.as_datetime_text(s)
    return "" if not s or s.startswith("--") else s[:19]


def now_iso():
    return datetime.datetime.now().strftime("%Y-%m-%dT%H:%M")


def to_min(hhmm):
    h, m = map(int, hhmm[:5].split(":"))
    return h * 60 + m


# ---------- reading and detecting files ----------

def read_tables(filename, data):
    """Return [(sheet name, [[cells]])]."""
    if filename.lower().endswith((".xlsx", ".xlsm")):
        return list(xlsx.read(data).items())
    text = data.decode("utf-8-sig", errors="replace")
    return [("csv", list(csv.reader(io.StringIO(text))))]


def records(rows):
    """Header row + rows -> list of dicts. Duplicate headers keep their first column."""
    if not rows:
        return []
    hdr = [h.strip().upper() for h in rows[0]]
    first = {}
    for i, h in enumerate(hdr):
        first.setdefault(h, i)
    return [{h: (r[i] if i < len(r) else "") for h, i in first.items()} for r in rows[1:] if any(c.strip() for c in r)]


KINDS = {
    "sales_by_reps": "Sales by reps",
    "orders": "Order lines (export master)",
    "rep_status": "Rep status (off day, leave, unwell)",
    "off_route": "Off-route requests",
    "route_plan": "Route plan",
    "targets": "DSR monthly targets",
}


def detect(tables):
    names = {n for n, _ in tables}
    if "Regional Targets" in names or "Assumptions" in names:
        return "targets", None
    for _, rows in tables:
        if not rows:
            continue
        hdr = {h.strip().upper() for h in rows[0]}
        if {"UNIQUE SUCCESSFUL VISITS", "SALES", "NAME"} <= hdr:
            return "sales_by_reps", rows
        if {"ENTRY_ID", "SALES_REP", "VALUE_SOLD"} <= hdr:
            return "orders", rows
        if {"VISIT_DAY", "ROUTE_NAME", "USER_NAME"} <= hdr:
            return "route_plan", rows
        if {"REP NAME", "CATEGORY", "STATUS DATE"} <= hdr:
            return "rep_status", rows
        if {"REP NAME", "REASON", "REQUEST START"} <= hdr:
            return "off_route", rows
    return None, None


def pulled_from_filename(filename):
    f = os.path.basename(filename)
    m = re.search(r"(\d{4})-(\d{2})-(\d{2})T(\d{2})(\d{2})", f)
    if m:
        return f"{m[1]}-{m[2]}-{m[3]}T{m[4]}:{m[5]}"
    m = re.search(r"(\d{4})_(\d{2})_(\d{2})_(\d{1,2})_(\d{2})_\d{2}(am|pm)", f, re.I)
    if m:
        h = int(m[4]) % 12 + (12 if m[6].lower() == "pm" else 0)
        return f"{m[1]}-{m[2]}-{m[3]}T{h:02d}:{m[5]}"
    m = re.search(r"(1[6-9]\d{11})", f)
    if m:
        return datetime.datetime.fromtimestamp(int(m[1]) / 1000).strftime("%Y-%m-%dT%H:%M")
    return None


def nearest_slot(s, hhmm):
    t = to_min(hhmm)
    return min((c["time"] for c in s["checkpoints"]), key=lambda c: abs(to_min(c) - t))


# ---------- loaders ----------

def load_sales_by_reps(conn, recs, upload_id, pulled_at, s):
    if not recs:
        raise ValueError("The sales report has no rows.")
    data_date = recs[0]["DATE"][:10]
    pulled_at = pulled_at or now_iso()
    if pulled_at[:10] != data_date:
        pulled_at = f"{data_date}T{pulled_at[11:16] or '17:00'}"
    slot = nearest_slot(s, pulled_at[11:16])
    conn.execute("DELETE FROM snapshots WHERE data_date = ? AND pulled_at = ?", (data_date, pulled_at))
    cur = conn.execute("INSERT INTO snapshots (data_date, pulled_at, slot, upload_id) VALUES (?, ?, ?, ?)",
                       (data_date, pulled_at, slot, upload_id))
    sid = cur.lastrowid
    for r in recs:
        conn.execute("""INSERT INTO rep_snapshots VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""", (
            sid, key(r["NAME"]), title(r["NAME"]), r.get("ID", ""), title(r.get("REGION", "")),
            int(num(r.get("TARGET VISIT"))), int(num(r.get("ACTUAL VISITS"))), int(num(r.get("UNIQUE VISITS"))),
            int(num(r.get("SUCCESSFUL VISITS"))), int(num(r.get("UNIQUE SUCCESSFUL VISITS"))), num(r.get("SALES")),
            clean_time(r.get("FIRST CHECKIN")), clean_time(r.get("LAST CHECKIN")), clean_time(r.get("LAST CHECKOUT")),
            (r.get("WORKING TIME") or "").strip(), int(num(r.get("OFF ROUTE REQUESTS")))))
    return data_date, pulled_at, f"{len(recs)} reps, snapshot at {pulled_at[11:16]} for the {slot} checkpoint"


def load_orders(conn, recs, upload_id, pulled_at, s):
    by_day = {}
    for r in recs:
        by_day.setdefault((r.get("ENTRY_TIME") or "")[:10], []).append(r)
    by_day.pop("", None)
    if not by_day:
        raise ValueError("No order lines with an entry time.")
    for day, rs in by_day.items():
        conn.execute("DELETE FROM order_lines WHERE data_date = ?", (day,))
        for r in rs:
            conn.execute("INSERT INTO order_lines VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)", (
                day, r.get("ENTRY_ID", ""), key(r.get("SALES_REP")), title(r.get("SALES_REP")), r.get("SALES_REP_ID", ""),
                title(r.get("REGION_NAME", "")), r.get("CUSTOMER_ID", ""), r.get("CUSTOMER_NAME", ""), r.get("ROUTE_NAME", ""),
                (r.get("PRODUCT_CATEGORY") or "").upper(), (r.get("BRAND_NAME") or "").upper(), r.get("PRODUCT_SKU", ""),
                r.get("PRODUCT_CODE", ""), num(r.get("HIGHEST_UNIT_SOLD")), num(r.get("VALUE_SOLD")),
                clean_time(r.get("ENTRY_TIME")), upload_id))
    latest = max(by_day)
    return latest, pulled_at, f"{sum(len(v) for v in by_day.values())} order lines, {len({r.get('ENTRY_ID') for r in recs})} orders"


def upsert_issue(conn, source_key, data):
    stamp = now_iso()
    old = conn.execute("SELECT id, source FROM issues WHERE source_key = ?", (source_key,)).fetchone()
    if old:
        conn.execute("UPDATE issues SET detail = ?, verification = CASE WHEN ? != '' THEN ? ELSE verification END, "
                     "status = CASE WHEN ? = 'Resolved' THEN 'Resolved' ELSE status END, updated_at = ? WHERE id = ?",
                     (data["detail"], data["verification"], data["verification"], data["status"], stamp, old["id"]))
    else:
        conn.execute("INSERT INTO issues (data_date, subregion, rep, issue_type, detail, intervention, owner, deadline, status, "
                     "verification, source, source_key, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
                     (data["data_date"], data["subregion"], data["rep"], data["issue_type"], data["detail"], data["intervention"],
                      data["owner"], data["deadline"], data["status"], data["verification"], "auto", source_key, stamp, stamp))


def rep_subregion(conn, rep_key, day):
    r = conn.execute("SELECT rs.subregion FROM rep_snapshots rs JOIN snapshots s ON s.id = rs.snapshot_id "
                     "WHERE rs.rep_key = ? ORDER BY s.data_date = ? DESC, s.pulled_at DESC LIMIT 1", (rep_key, day)).fetchone()
    return r["subregion"] if r else ""


def load_rep_status(conn, recs, upload_id, pulled_at, s):
    days = set()
    for r in recs:
        when = clean_time(r.get("STATUS DATE")) or (pulled_at or now_iso())
        day = when[:10]
        if day not in days:
            conn.execute("DELETE FROM rep_status WHERE data_date = ?", (day,))
            days.add(day)
        k = key(r.get("REP NAME"))
        sub = title(r.get("REGION NAME", "")) or rep_subregion(conn, k, day)
        conn.execute("INSERT INTO rep_status VALUES (?,?,?,?,?,?,?,?,?,?)", (
            day, k, title(r.get("REP NAME")), sub, r.get("CATEGORY", ""), r.get("NOTES", ""), when,
            title(r.get("APPROVED BY", "")), r.get("APPROVAL NOTES", ""), clean_time(r.get("APPROVAL DATE"))))
        what, owner = s["playbook"]["Not active"]
        upsert_issue(conn, f"status:{day}:{k}", {
            "data_date": day, "subregion": sub, "rep": title(r.get("REP NAME")), "issue_type": "Not active",
            "detail": ": ".join(x for x in [r.get("CATEGORY", ""), r.get("NOTES", "")] if x),
            "intervention": what, "owner": owner, "deadline": f"{day}T{s['checkpoints'][1]['time']}",
            "status": "Resolved" if r.get("APPROVED BY") else "Open",
            "verification": f"Approved by {title(r['APPROVED BY'])}: {r.get('APPROVAL NOTES', '')}".strip(": ") if r.get("APPROVED BY") else ""})
    return (max(days) if days else None), pulled_at, f"{len(recs)} rep status records"


def load_off_route(conn, recs, upload_id, pulled_at, s):
    days = set()
    for r in recs:
        when = clean_time(r.get("ENTRY TIME")) or clean_time(r.get("REQUEST START")) or (pulled_at or now_iso())
        day = when[:10]
        if day not in days:
            conn.execute("DELETE FROM off_route WHERE data_date = ?", (day,))
            days.add(day)
        k = key(r.get("REP NAME"))
        conn.execute("INSERT INTO off_route VALUES (?,?,?,?,?,?,?,?)", (
            day, k, title(r.get("REP NAME")), clean_time(r.get("REQUEST START")), clean_time(r.get("REQUEST END")),
            r.get("REASON", ""), r.get("STATUS", ""), when))
        what, owner = s["playbook"]["Off-route request"]
        upsert_issue(conn, f"offroute:{r.get('ID') or day + k + when}", {
            "data_date": day, "subregion": rep_subregion(conn, k, day), "rep": title(r.get("REP NAME")),
            "issue_type": "Off-route request", "detail": r.get("REASON", ""), "intervention": what, "owner": owner,
            "deadline": f"{day}T{s['checkpoints'][2]['time']}",
            "status": "In progress" if (r.get("STATUS") or "").lower() == "active" else "Resolved", "verification": ""})
    return (max(days) if days else None), pulled_at, f"{len(recs)} off-route requests"


def load_route_plan(conn, recs, upload_id, pulled_at, s):
    agg = {}
    for r in recs:
        if (r.get("CUSTOMER_STATUS") or "Active").lower() != "active":
            continue
        k = (key(r.get("USER_NAME")), r.get("VISIT_DAY", ""), r.get("ROUTE_NAME", ""))
        agg[k] = agg.get(k, 0) + 1
    conn.execute("DELETE FROM route_plan")
    conn.executemany("INSERT INTO route_plan VALUES (?,?,?,?)", [(*k, v) for k, v in agg.items()])
    return None, pulled_at, f"{len(recs)} outlets on {len({k[2] for k in agg})} routes"


MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]


def load_targets(conn, tables, upload_id, pulled_at, s):
    count, months = 0, set()
    for sheet, rows in tables:
        if sheet in ("Assumptions", "Regional Targets") or len(rows) < 3:
            continue
        hdr = rows[1]
        cols = {i: h for i, h in enumerate(hdr) if h in MONTHS}
        if not cols:
            continue
        ym = re.search(r"(20\d\d)", rows[0][0] if rows[0] else "")
        year = int(ym.group(1)) if ym else datetime.date.today().year
        rep = None
        for r in rows[2:]:
            if len(r) > 1 and str(r[1]).startswith("Reference"):
                rep = r[0]
                continue
            if not rep or not r or not r[0]:
                continue
            label = r[0].lower()
            metric = ("value" if label.startswith("value") else "kimfay_volume" if label.startswith("kim-fay volume") else
                      "outlets" if label.startswith("outlets") else "abv" if label.startswith("avg basket") else
                      "lppc" if label.startswith("lppc") else "tp_serv" if label.startswith("tp + serviettes") else None)
            if not metric:
                continue
            for i, mon in cols.items():
                if i < len(r) and r[i] not in ("", None):
                    month = f"{year}-{MONTHS.index(mon) + 1:02d}"
                    months.add(month)
                    conn.execute("INSERT INTO targets VALUES (?,?,?,?,?,?) ON CONFLICT(month, rep_key, metric) DO UPDATE SET "
                                 "value = excluded.value, subregion = excluded.subregion, rep = excluded.rep",
                                 (month, sheet, key(rep), title(rep), metric, num(r[i])))
                    count += 1
    if not count:
        raise ValueError("No DSR target blocks found in the workbook.")
    return None, pulled_at, f"{count} target values for {len(months)} months ({', '.join(sorted(months))})"


LOADERS = {
    "sales_by_reps": load_sales_by_reps, "orders": load_orders, "rep_status": load_rep_status,
    "off_route": load_off_route, "route_plan": load_route_plan,
}


def ingest_file(filename, data, pulled_at=None):
    """Store one uploaded export. Returns a dict describing what happened."""
    s = S.load()
    stamp = datetime.datetime.now()
    safe = re.sub(r"[^A-Za-z0-9._ -]", "_", os.path.basename(filename))[-120:]
    stored = os.path.join(db.UPLOAD_DIR, f"{stamp:%Y%m%d-%H%M%S}-{safe}")
    os.makedirs(db.UPLOAD_DIR, exist_ok=True)
    with open(stored, "wb") as f:
        f.write(data)
    pulled = pulled_at or pulled_from_filename(filename)
    result = {"filename": filename, "kind": None, "label": None, "status": "error", "message": "", "data_date": None, "pulled_at": pulled}
    conn = db.connect()
    try:
        tables = read_tables(filename, data)
        kind, rows = detect(tables)
        result["kind"], result["label"] = kind, KINDS.get(kind)
        if not kind:
            raise ValueError("Not a recognised SFA export. Expected sales by reps, export master, rep status, off-route, route plan or targets.")
        cur = conn.execute("INSERT INTO uploads (kind, filename, stored_path, uploaded_at, pulled_at, status) VALUES (?,?,?,?,?,?)",
                           (kind, filename, stored, stamp.strftime("%Y-%m-%dT%H:%M:%S"), pulled, "processing"))
        uid = cur.lastrowid
        if kind == "targets":
            day, pulled, msg = load_targets(conn, tables, uid, pulled, s)
            n = 0
        else:
            recs = records(rows)
            n = len(recs)
            day, pulled, msg = LOADERS[kind](conn, recs, uid, pulled, s)
        conn.execute("UPDATE uploads SET data_date = ?, pulled_at = ?, rows = ?, status = 'ok', message = ? WHERE id = ?",
                     (day, pulled, n, msg, uid))
        conn.commit()
        result.update(status="ok", message=msg, data_date=day, pulled_at=pulled, id=uid)
    except Exception as e:  # report the problem to the uploader, keep the stored file
        conn.rollback()
        result["message"] = str(e)
        conn.execute("INSERT INTO uploads (kind, filename, stored_path, uploaded_at, pulled_at, status, message) VALUES (?,?,?,?,?,?,?)",
                     (result["kind"], filename, stored, stamp.strftime("%Y-%m-%dT%H:%M:%S"), pulled, "error", str(e)))
        conn.commit()
    finally:
        conn.close()
    return result
