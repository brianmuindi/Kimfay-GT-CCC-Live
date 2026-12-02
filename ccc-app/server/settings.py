"""App settings with defaults. Stored in the settings table under key 'app'."""
import copy, calendar, datetime
from . import db

DEFAULTS = {
    "app_name": "GT Commercial Control Centre",
    "checkpoints": [
        {"time": "09:00", "focus": "Rep activation and expected visits"},
        {"time": "11:00", "focus": "Check-ins, Productivity, LPPC and sales progress"},
        {"time": "14:00", "focus": "Regional ranking, focus line performance and issue resolution"},
        {"time": "16:30", "focus": "Final performance, unresolved issues and action closure"},
    ],
    "notify_lead_minutes": 10,
    "day_start": "08:00",
    "day_end": "17:00",
    "working_weekdays": [0, 1, 2, 3, 4, 5],
    "selling_days": {},
    "active_window_minutes": 45,
    "thresholds": {
        "achievement": {"label": "Target achievement (share of pace)", "good": 0.8, "watch": 0.5},
        "checkin_rate": {"label": "Check-in completion (share of pace)", "good": 0.8, "watch": 0.6},
        "productivity": {"label": "Productivity", "good": 0.6, "watch": 0.45},
        "lppc": {"label": "LPPC", "good": 2.5, "watch": 2.0},
        "focus": {"label": "Focus line achievement (share of pace)", "good": 0.8, "watch": 0.5},
    },
    "regions": {"Lake Region": ["West Nyanza", "South Nyanza"]},
    "default_region": "Lake Region",
    "target_cover": {"EVANS RUOTI": "EVERLYNE AWITI OTIENDE"},
    "focus_lines": [
        {"name": "TP + Serviettes", "categories": ["TOILET PAPER", "SERVIETTES"], "brands": [], "target_metric": "tp_serv"},
        {"name": "Kim-Fay brands", "categories": [], "brands": ["TISHU POA", "COSY POA", "COSY", "SIFA", "FAY"], "target_metric": None},
    ],
    "playbook": {
        "Low productivity": ["Investigate unsuccessful visits and customer objections", "CCC / Rep / Supervisor"],
        "Low LPPC": ["Review product range and cross-selling opportunities", "Rep / Supervisor"],
        "Low focus sales": ["Confirm availability and identify missed selling opportunities", "Rep / Distributor"],
        "Low check-ins": ["Confirm route progress and reported challenges", "CCC / Supervisor"],
        "Stock or delivery challenges": ["Validate issue and arrange corrective action", "Distributor / Logistics"],
        "Not active": ["Confirm the rep's status and whether the route needs cover", "CCC / Supervisor"],
        "Behind target": ["Agree the outlets and orders needed to close the gap by the closing checkpoint", "Rep / Supervisor"],
        "Off-route request": ["Confirm the route allocation and correct it in the route plan", "CCC / Supervisor"],
    },
}


def merge(base, over):
    out = copy.deepcopy(base)
    for k, v in (over or {}).items():
        if isinstance(v, dict) and isinstance(out.get(k), dict) and k not in ("regions", "selling_days", "target_cover", "playbook"):
            out[k] = merge(out[k], v)
        else:
            out[k] = v
    return out


def load(conn=None):
    own = conn is None
    conn = conn or db.connect()
    try:
        return merge(DEFAULTS, db.get_json(conn, "app", {}))
    finally:
        if own:
            conn.close()


def save(values):
    with db.connect() as conn:
        current = db.get_json(conn, "app", {})
        current.update(values)
        db.put_json(conn, "app", current)
    return load()


def selling_days(s, month):
    """Selling days in a 'YYYY-MM' month: an override, else working weekdays counted."""
    if month in s.get("selling_days", {}):
        return int(s["selling_days"][month])
    y, m = map(int, month.split("-"))
    days = calendar.monthrange(y, m)[1]
    return sum(1 for d in range(1, days + 1) if datetime.date(y, m, d).weekday() in s["working_weekdays"]) or 1


def region_of(s, subregion):
    for region, subs in s["regions"].items():
        if subregion in subs:
            return region
    return subregion
