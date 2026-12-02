import datetime, os
from typing import List, Optional
from fastapi import Body, FastAPI, File, Form, HTTPException, UploadFile
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from . import db, ingest, metrics, settings as S

app = FastAPI(title="GT CCC")
db.init()


@app.middleware("http")
async def no_stale_assets(request, call_next):
    """Browsers revalidate the page and its scripts, so a new version shows on the next reload."""
    response = await call_next(request)
    response.headers["Cache-Control"] = "no-cache"
    return response
WEB = os.path.join(db.ROOT, "web")


@app.get("/api/dashboard")
def dashboard(day: Optional[str] = None, region: Optional[str] = None, subregion: Optional[str] = None):
    return metrics.compute(day, region, subregion)


@app.post("/api/uploads")
async def upload(files: List[UploadFile] = File(...), pulled_at: Optional[str] = Form(None)):
    out = []
    for f in files:
        out.append(ingest.ingest_file(f.filename, await f.read(), pulled_at or None))
    return {"results": out}


@app.get("/api/uploads")
def list_uploads(limit: int = 100):
    with db.connect() as c:
        return db.rows(c, "SELECT id, kind, filename, uploaded_at, data_date, pulled_at, rows, status, message FROM uploads "
                          "ORDER BY id DESC LIMIT ?", (limit,))


@app.delete("/api/snapshots")
def delete_snapshot(day: str, pulled_at: str):
    with db.connect() as c:
        n = c.execute("DELETE FROM snapshots WHERE data_date = ? AND pulled_at = ?", (day, pulled_at)).rowcount
    if not n:
        raise HTTPException(404, "No snapshot at that time.")
    return {"deleted": n}


ISSUE_FIELDS = ["data_date", "subregion", "rep", "issue_type", "detail", "intervention", "owner", "deadline", "status", "verification"]


@app.post("/api/issues")
def create_issue(issue: dict = Body(...)):
    data = {k: (issue.get(k) or "") for k in ISSUE_FIELDS}
    if not data["issue_type"] or not data["owner"]:
        raise HTTPException(400, "An issue needs a type and an owner.")
    data["data_date"] = data["data_date"] or datetime.date.today().isoformat()
    data["status"] = data["status"] or "Open"
    stamp = ingest.now_iso()
    with db.connect() as c:
        cur = c.execute(f"INSERT INTO issues ({', '.join(ISSUE_FIELDS)}, source, created_at, updated_at) VALUES "
                        f"({', '.join('?' * len(ISSUE_FIELDS))}, 'manual', ?, ?)", [data[k] for k in ISSUE_FIELDS] + [stamp, stamp])
        return {"id": cur.lastrowid}


@app.put("/api/issues/{issue_id}")
def update_issue(issue_id: int, issue: dict = Body(...)):
    fields = [k for k in ISSUE_FIELDS if k in issue]
    if not fields:
        raise HTTPException(400, "Nothing to change.")
    with db.connect() as c:
        n = c.execute(f"UPDATE issues SET {', '.join(k + ' = ?' for k in fields)}, updated_at = ? WHERE id = ?",
                      [issue[k] for k in fields] + [ingest.now_iso(), issue_id]).rowcount
    if not n:
        raise HTTPException(404, "No such issue.")
    return {"ok": True}


@app.get("/api/schedule")
def get_schedule(day: Optional[str] = None):
    """Today's checkpoints, when to notify, and whether each one's data has been uploaded."""
    day = day or datetime.date.today().isoformat()
    s = S.load()
    with db.connect() as c:
        snaps = db.rows(c, "SELECT * FROM snapshots WHERE data_date = ? ORDER BY pulled_at", (day,))
    return {"day": day, "lead": s["notify_lead_minutes"], "checkpoints": metrics.schedule(s, day, snaps)}


@app.get("/api/settings")
def get_settings():
    return S.load()


@app.put("/api/settings")
def put_settings(values: dict = Body(...)):
    allowed = set(S.DEFAULTS)
    bad = set(values) - allowed
    if bad:
        raise HTTPException(400, f"Unknown settings: {', '.join(sorted(bad))}")
    return S.save(values)


@app.get("/api/targets")
def targets_summary():
    with db.connect() as c:
        return db.rows(c, "SELECT month, subregion, COUNT(DISTINCT rep_key) AS reps, "
                          "SUM(CASE WHEN metric = 'value' THEN value ELSE 0 END) AS value FROM targets GROUP BY month, subregion ORDER BY month, subregion")


@app.get("/api/sources")
def sources():
    """Where each kind of data comes from. 'upload' today; a live API adapter can replace any of them later."""
    return [{"kind": k, "label": v, "mode": "upload"} for k, v in ingest.KINDS.items()]


@app.get("/")
def index():
    return FileResponse(os.path.join(WEB, "index.html"))


app.mount("/", StaticFiles(directory=WEB), name="web")
