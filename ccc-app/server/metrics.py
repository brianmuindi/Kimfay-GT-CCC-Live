"""Everything the dashboard shows for one day and one region, computed in one place."""
import datetime
from collections import defaultdict
from . import db, settings as S
from .ingest import to_min


def ratio(a, b):
    return a / b if b else None


def tone(th, v):
    if v is None:
        return "none"
    return "good" if v >= th["good"] else "watch" if v >= th["watch"] else "act"


def clock(hhmm):
    h, m = map(int, hhmm[:5].split(":"))
    return f"{(h % 12) or 12}:{m:02d} {'AM' if h < 12 else 'PM'}"


def minutes_between(a, b):
    """Minutes from timestamp a to b ('YYYY-MM-DD HH:MM[:SS]' or ISO)."""
    fa = datetime.datetime.fromisoformat(a.replace(" ", "T")[:16])
    fb = datetime.datetime.fromisoformat(b.replace(" ", "T")[:16])
    return (fb - fa).total_seconds() / 60


def available_days(conn):
    return [r["data_date"] for r in conn.execute("SELECT DISTINCT data_date FROM snapshots ORDER BY data_date DESC")]


def regions_for_day(conn, s, day):
    subs = sorted({r["subregion"] for r in conn.execute(
        "SELECT DISTINCT rs.subregion FROM rep_snapshots rs JOIN snapshots sn ON sn.id = rs.snapshot_id WHERE sn.data_date = ?", (day,))})
    out = defaultdict(list)
    for sub in subs:
        out[S.region_of(s, sub)].append(sub)
    return dict(sorted(out.items(), key=lambda kv: (kv[0] != s["default_region"], kv[0])))


def compute(day=None, region=None, subregion=None):
    s = S.load()
    conn = db.connect()
    try:
        days = available_days(conn)
        if not day:
            day = days[0] if days else datetime.date.today().isoformat()
        regions = regions_for_day(conn, s, day)
        if region not in regions:
            region = s["default_region"] if s["default_region"] in regions else (next(iter(regions), None))
        subs = regions.get(region, [])
        if subregion not in subs:
            subregion = None
        snaps = db.rows(conn, "SELECT * FROM snapshots WHERE data_date = ? ORDER BY pulled_at", (day,))
        base = {"day": day, "days": days, "regions": regions, "region": region, "subregion": subregion,
                "subregions": subs, "settings": public_settings(s), "uploads": uploads_for(conn, day),
                "schedule": schedule(s, day, snaps)}
        if not snaps or not region:
            base.update(empty=True)
            return base
        return {**base, **build(conn, s, day, region, subs, subregion, snaps)}
    finally:
        conn.close()


def public_settings(s):
    keep = ["app_name", "checkpoints", "notify_lead_minutes", "day_start", "day_end", "thresholds", "regions",
            "default_region", "target_cover", "focus_lines", "playbook", "active_window_minutes", "working_weekdays", "selling_days"]
    return {k: s[k] for k in keep}


def uploads_for(conn, day):
    return db.rows(conn, "SELECT id, kind, filename, uploaded_at, data_date, pulled_at, rows, status, message FROM uploads "
                         "WHERE data_date = ? OR data_date IS NULL OR substr(uploaded_at, 1, 10) = ? ORDER BY uploaded_at DESC LIMIT 60", (day, day))


def schedule(s, day, snaps):
    lead = s["notify_lead_minutes"]
    out = []
    for c in s["checkpoints"]:
        t = to_min(c["time"])
        n = t - lead
        got = [x["pulled_at"][11:16] for x in snaps if x["slot"] == c["time"]]
        out.append({"time": c["time"], "label": clock(c["time"]), "focus": c["focus"],
                    "notify_at": f"{n // 60:02d}:{n % 60:02d}", "uploaded": bool(got), "pulled": got[-1] if got else None})
    return out


def build(conn, s, day, region, subs, subregion, snaps):
    th = s["thresholds"]
    latest = snaps[-1]
    as_of = latest["pulled_at"]
    start, end = to_min(s["day_start"]), to_min(s["day_end"])
    elapsed = max(0.0, min(1.0, (to_min(as_of[11:16]) - start) / max(1, end - start)))
    paced = lambda v: None if v is None else v / max(elapsed, 0.05)
    month = day[:7]
    sdays = S.selling_days(s, month)
    scope_subs = [subregion] if subregion else subs

    # --- per-rep history across snapshots
    snap_rows = defaultdict(dict)
    for sn in snaps:
        for r in db.rows(conn, "SELECT * FROM rep_snapshots WHERE snapshot_id = ?", (sn["id"],)):
            snap_rows[sn["id"]][r["rep_key"]] = r
    cur = {k: v for k, v in snap_rows[latest["id"]].items() if v["subregion"] in subs}

    # --- targets (with cover mapping)
    tg = defaultdict(dict)
    for r in db.rows(conn, "SELECT rep_key, metric, value FROM targets WHERE month = ?", (month,)):
        tg[r["rep_key"]][r["metric"]] = r["value"]
    cover = {k.upper(): v.upper() for k, v in s["target_cover"].items()}
    targets_loaded = bool(tg)

    # --- orders
    lines = db.rows(conn, "SELECT * FROM order_lines WHERE data_date = ? ORDER BY entry_time", (day,))
    by_rep = defaultdict(list)
    for ln in lines:
        by_rep[ln["rep_key"]].append(ln)

    def in_line(ln, fl):
        return (fl["categories"] and ln["category"] in [c.upper() for c in fl["categories"]]) or \
               (fl["brands"] and ln["brand"] in [b.upper() for b in fl["brands"]])

    status_rows = {r["rep_key"]: r for r in db.rows(conn, "SELECT * FROM rep_status WHERE data_date = ?", (day,))}
    plan = defaultdict(list)
    weekday = datetime.date.fromisoformat(day).strftime("%a").upper()
    for r in db.rows(conn, "SELECT * FROM route_plan WHERE visit_day = ?", (weekday,)):
        plan[r["rep_key"]].append(r)

    reps = []
    for k, r in cur.items():
        t = tg.get(cover.get(k, k), {})
        my = by_rep.get(k, [])
        orders = defaultdict(list)
        for ln in my:
            orders[ln["entry_id"]].append(ln)
        order_list = [{"id": oid, "time": ls[0]["entry_time"][11:16], "customer": ls[0]["customer_name"],
                       "lines": len(ls), "cases": round(sum(x["cases"] for x in ls), 2), "value": round(sum(x["value"] for x in ls), 2)}
                      for oid, ls in orders.items()]
        order_list.sort(key=lambda o: o["time"])
        daily_target = (t.get("value") or 0) / sdays
        planned, actual, prod = r["planned_visits"], r["actual_visits"], r["productive_calls"]
        productivity, lppc = ratio(prod, actual), ratio(len(my), prod)
        achievement, checkin_rate = ratio(r["sales"], daily_target), ratio(actual, planned)
        st = status_rows.get(k)
        last_act = max([x for x in [r["last_checkin"], r["last_checkout"], my[-1]["entry_time"] if my else ""] if x] or [""])
        if st and actual == 0:
            state, state_tone = f"Off: {st['category']}", "act"
        elif actual == 0:
            state, state_tone = "Not started", "act"
        else:
            idle = minutes_between(last_act, as_of) if last_act else None
            if idle is not None and idle > s["active_window_minutes"]:
                state, state_tone = f"Idle {int(idle // 60)}h {int(idle % 60):02d}m" if idle >= 60 else f"Idle {int(idle)}m", "watch"
            else:
                state, state_tone = "Active", "good"
        history = [{"time": f"{day}T{s['day_start']}", "label": "Day start", "slot": "", "check_ins": 0, "productive": 0, "sales": 0}]
        for sn in snaps:
            x = snap_rows[sn["id"]].get(k)
            if x:
                history.append({"time": sn["pulled_at"], "label": clock(sn["pulled_at"][11:16]), "slot": sn["slot"],
                                "check_ins": x["actual_visits"], "productive": x["productive_calls"], "sales": x["sales"]})
        prev = history[-2] if len(history) > 2 else None
        focus = {}
        for fl in s["focus_lines"]:
            ls = [x for x in my if in_line(x, fl)]
            tgt = (t.get(fl["target_metric"]) or 0) / sdays if fl.get("target_metric") else None
            cases = round(sum(x["cases"] for x in ls), 2)
            focus[fl["name"]] = {"cases": cases, "value": round(sum(x["value"] for x in ls), 2),
                                 "outlets": len({x["customer_id"] for x in ls}), "target": tgt,
                                 "achievement": ratio(cases, tgt) if tgt else None}
        flags = []
        if actual == 0:
            flags.append("Not active")
        else:
            if tone(th["checkin_rate"], paced(checkin_rate)) == "act": flags.append("Low check-ins")
            if tone(th["productivity"], productivity) == "act": flags.append("Low productivity")
            if tone(th["lppc"], lppc) == "act": flags.append("Low LPPC")
            if daily_target and tone(th["achievement"], paced(achievement)) == "act": flags.append("Behind target")
            if any(v["cases"] == 0 for v in focus.values()): flags.append("Low focus sales")
        route = (my[0]["route"] if my else "") or (max(plan.get(k, []), key=lambda p: p["outlets"])["route"] if plan.get(k) else "")
        reps.append({
            "key": k, "rep": r["rep"], "sfa_id": r["sfa_id"], "subregion": r["subregion"], "route": route,
            "planned_visits": planned, "actual_visits": actual, "unique_visits": r["unique_visits"], "productive_calls": prod,
            "order_lines": len(my), "orders": len(order_list), "outlets_bought": len({x["customer_id"] for x in my}),
            "sales": r["sales"], "daily_target": daily_target or None, "achievement": achievement if daily_target else None,
            "achievement_vs_pace": paced(achievement) if daily_target else None, "expected_by_now": daily_target * elapsed if daily_target else None,
            "pace_gap": (r["sales"] - daily_target * elapsed) if daily_target else None,
            "checkin_rate": checkin_rate, "productivity": productivity, "lppc": lppc, "lppc_target": t.get("lppc"),
            "tone_achievement": tone(th["achievement"], paced(achievement)) if daily_target else "none",
            "tone_checkin_rate": tone(th["checkin_rate"], paced(checkin_rate)), "tone_productivity": tone(th["productivity"], productivity),
            "tone_lppc": tone(th["lppc"], lppc), "first_checkin": r["first_checkin"][11:16], "last_activity": last_act[11:16],
            "working_time": r["working_time"], "state": state, "tone_state": state_tone, "status_note": dict(st) if st else None,
            "flags": flags, "history": history, "orders_list": order_list, "focus": focus,
            "delta": {"check_ins": actual - prev["check_ins"], "productive": prod - prev["productive"], "sales": r["sales"] - prev["sales"],
                      "since": prev["label"]} if prev else None,
            "target_month": cover.get(k, k) if t else None,
        })

    in_scope = [r for r in reps if r["subregion"] in scope_subs]
    for key_, field in (("sales_rank", "sales"), ("achievement_rank", "achievement")):
        act = sorted([r for r in reps if r["actual_visits"] > 0 and r[field] is not None], key=lambda r: -r[field])
        for i, r in enumerate(act):
            r[key_] = i + 1
    for r in reps:
        r["active_in_region"] = sum(1 for x in reps if x["actual_visits"] > 0)

    def aggregate(name, level, members):
        planned = sum(r["planned_visits"] for r in members)
        actual = sum(r["actual_visits"] for r in members)
        prod = sum(r["productive_calls"] for r in members)
        lines_ = sum(r["order_lines"] for r in members)
        sales = sum(r["sales"] for r in members)
        target = sum(r["daily_target"] or 0 for r in members)
        out = {"area": name, "level": level, "reps_total": len(members), "reps_active": sum(1 for r in members if r["actual_visits"] > 0),
               "planned_visits": planned, "actual_visits": actual, "checkin_rate": ratio(actual, planned),
               "productive_calls": prod, "productivity": ratio(prod, actual), "order_lines": lines_, "lppc": ratio(lines_, prod),
               "sales": sales, "daily_target": target or None, "achievement": ratio(sales, target),
               "pace_gap": sales - target * elapsed if target else None, "orders": sum(r["orders"] for r in members)}
        out["achievement_vs_pace"] = paced(out["achievement"])
        out["tone_achievement"] = tone(th["achievement"], out["achievement_vs_pace"]) if target else "none"
        out["tone_checkin_rate"] = tone(th["checkin_rate"], paced(out["checkin_rate"]))
        out["tone_productivity"] = tone(th["productivity"], out["productivity"])
        out["tone_lppc"] = tone(th["lppc"], out["lppc"])
        fl_out = {}
        for fl in s["focus_lines"]:
            cases = sum(r["focus"][fl["name"]]["cases"] for r in members)
            tgt = sum(r["focus"][fl["name"]]["target"] or 0 for r in members) if fl.get("target_metric") else None
            ach = ratio(cases, tgt) if tgt else None
            fl_out[fl["name"]] = {"cases": round(cases, 2), "target": tgt or None, "achievement": ach,
                                  "tone": tone(th["focus"], paced(ach)) if ach is not None else "none",
                                  "value": round(sum(r["focus"][fl["name"]]["value"] for r in members), 2),
                                  "outlets": sum(r["focus"][fl["name"]]["outlets"] for r in members),
                                  "not_sold_by": [r["rep"] for r in members if r["actual_visits"] > 0 and r["focus"][fl["name"]]["cases"] == 0]}
        out["focus"] = fl_out
        return out

    areas = [aggregate(region, "region", reps)] + [aggregate(sub, "subregion", [r for r in reps if r["subregion"] == sub]) for sub in subs]

    # all regions (for expansion view)
    all_regions = []
    for rg, rg_subs in regions_for_day(conn, s, day).items():
        members = [v for v in snap_rows[latest["id"]].values() if v["subregion"] in rg_subs]
        planned = sum(m["planned_visits"] for m in members)
        actual = sum(m["actual_visits"] for m in members)
        prod = sum(m["productive_calls"] for m in members)
        tgt = sum((tg.get(cover.get(m["rep_key"], m["rep_key"]), {}).get("value") or 0) / sdays for m in members)
        sales = sum(m["sales"] for m in members)
        all_regions.append({"area": rg, "subregions": len(rg_subs), "reps_total": len(members),
                            "reps_active": sum(1 for m in members if m["actual_visits"] > 0), "checkin_rate": ratio(actual, planned),
                            "productivity": ratio(prod, actual), "sales": sales, "daily_target": tgt or None, "achievement": ratio(sales, tgt),
                            "tone_achievement": tone(th["achievement"], paced(ratio(sales, tgt))) if tgt else "none",
                            "tone_productivity": tone(th["productivity"], ratio(prod, actual))})

    # issues: today's plus open ones from earlier days, for this region
    issues = db.rows(conn, "SELECT * FROM issues WHERE data_date = ? OR (data_date < ? AND status != 'Resolved') ORDER BY created_at", (day, day))
    issues = [i for i in issues if (i["subregion"] in subs) or (not i["subregion"] and i["rep"] and S.region_of(s, i["subregion"]) == region)]
    for i in issues:
        i["overdue"] = i["status"] != "Resolved" and (i["deadline"] or "9") < as_of
        i["state"] = "Overdue" if i["overdue"] else i["status"]
        i["logged"] = clock(i["created_at"][11:16]) if i["created_at"] else ""
        d = i["deadline"] or ""
        i["deadline_label"] = ("Next day " if d[:10] > day else "Earlier " if d and d[:10] < day else "") + (clock(d[11:16]) if len(d) >= 16 else "")
    for a in areas:
        mine = [i for i in issues if a["level"] == "region" or i["subregion"] == a["area"]]
        a["issues_reported"] = len(mine)
        a["issues_open"] = sum(1 for i in mine if i["status"] != "Resolved")
        a["issues_resolved"] = sum(1 for i in mine if i["status"] == "Resolved")
        a["issues_overdue"] = sum(1 for i in mine if i["overdue"])

    # checkpoint matrix: per snapshot per subregion totals
    timeline = []
    for sn in snaps:
        row = {"time": sn["pulled_at"], "label": clock(sn["pulled_at"][11:16]), "slot": sn["slot"]}
        for name, members in [(region, subs)] + [(x, [x]) for x in subs]:
            ms = [v for v in snap_rows[sn["id"]].values() if v["subregion"] in members]
            tgt = sum((tg.get(cover.get(m["rep_key"], m["rep_key"]), {}).get("value") or 0) / sdays for m in ms)
            row[name] = {"sales": sum(m["sales"] for m in ms), "check_ins": sum(m["actual_visits"] for m in ms),
                         "productive": sum(m["productive_calls"] for m in ms), "target": tgt or None,
                         "active": sum(1 for m in ms if m["actual_visits"] > 0)}
        timeline.append(row)

    next_cp = next((c for c in s["checkpoints"] if c["time"] > as_of[11:16]), None)
    return {
        "empty": False, "as_of": as_of, "as_of_label": clock(as_of[11:16]), "elapsed": elapsed, "selling_days": sdays,
        "month": month, "targets_loaded": targets_loaded,
        "next_checkpoint": {"time": next_cp["time"], "label": clock(next_cp["time"]), "focus": next_cp["focus"]} if next_cp else None,
        "snapshots": [{"time": x["pulled_at"], "label": clock(x["pulled_at"][11:16]), "slot": x["slot"]} for x in snaps],
        "areas": areas, "all_regions": all_regions, "reps": sorted(in_scope, key=lambda r: -(r["sales"] or 0)),
        "issues": [i for i in issues if not subregion or i["subregion"] == subregion], "timeline": timeline,
        "focus_lines": [fl["name"] for fl in s["focus_lines"]],
    }
