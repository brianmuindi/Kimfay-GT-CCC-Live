import json, os, sqlite3

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
DATA_DIR = os.environ.get("CCC_DATA_DIR", os.path.join(ROOT, "data"))
DB_PATH = os.path.join(DATA_DIR, "ccc.db")
UPLOAD_DIR = os.path.join(DATA_DIR, "uploads")

SCHEMA = """
CREATE TABLE IF NOT EXISTS uploads (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT, filename TEXT, stored_path TEXT, uploaded_at TEXT,
  data_date TEXT, pulled_at TEXT, rows INTEGER, status TEXT, message TEXT, source TEXT DEFAULT 'upload'
);
CREATE TABLE IF NOT EXISTS snapshots (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  data_date TEXT, pulled_at TEXT, slot TEXT, upload_id INTEGER,
  UNIQUE (data_date, pulled_at)
);
CREATE TABLE IF NOT EXISTS rep_snapshots (
  snapshot_id INTEGER REFERENCES snapshots(id) ON DELETE CASCADE,
  rep_key TEXT, rep TEXT, sfa_id TEXT, subregion TEXT,
  planned_visits INTEGER, actual_visits INTEGER, unique_visits INTEGER, successful_visits INTEGER,
  productive_calls INTEGER, sales REAL, first_checkin TEXT, last_checkin TEXT, last_checkout TEXT,
  working_time TEXT, off_route_requests INTEGER
);
CREATE INDEX IF NOT EXISTS rep_snapshots_snap ON rep_snapshots (snapshot_id);
CREATE TABLE IF NOT EXISTS order_lines (
  data_date TEXT, entry_id TEXT, rep_key TEXT, rep TEXT, sfa_rep_id TEXT, subregion TEXT,
  customer_id TEXT, customer_name TEXT, route TEXT, category TEXT, brand TEXT, product TEXT,
  product_code TEXT, cases REAL, value REAL, entry_time TEXT, upload_id INTEGER
);
CREATE INDEX IF NOT EXISTS order_lines_day ON order_lines (data_date, rep_key);
CREATE TABLE IF NOT EXISTS rep_status (
  data_date TEXT, rep_key TEXT, rep TEXT, subregion TEXT, category TEXT, notes TEXT,
  status_date TEXT, approved_by TEXT, approval_notes TEXT, approval_date TEXT
);
CREATE TABLE IF NOT EXISTS off_route (
  data_date TEXT, rep_key TEXT, rep TEXT, request_start TEXT, request_end TEXT,
  reason TEXT, status TEXT, entry_time TEXT
);
CREATE TABLE IF NOT EXISTS route_plan (
  rep_key TEXT, visit_day TEXT, route TEXT, outlets INTEGER
);
CREATE TABLE IF NOT EXISTS targets (
  month TEXT, subregion TEXT, rep_key TEXT, rep TEXT, metric TEXT, value REAL,
  PRIMARY KEY (month, rep_key, metric)
);
CREATE TABLE IF NOT EXISTS issues (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  data_date TEXT, subregion TEXT, rep TEXT, issue_type TEXT, detail TEXT, intervention TEXT,
  owner TEXT, deadline TEXT, status TEXT, verification TEXT, source TEXT, source_key TEXT UNIQUE,
  created_at TEXT, updated_at TEXT
);
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT);
"""


def connect():
    os.makedirs(DATA_DIR, exist_ok=True)
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    return conn


def init():
    os.makedirs(UPLOAD_DIR, exist_ok=True)
    with connect() as c:
        c.executescript(SCHEMA)


def rows(conn, sql, args=()):
    return [dict(r) for r in conn.execute(sql, args).fetchall()]


def get_json(conn, key, default=None):
    r = conn.execute("SELECT value FROM settings WHERE key = ?", (key,)).fetchone()
    return json.loads(r["value"]) if r else default


def put_json(conn, key, value):
    conn.execute("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                 (key, json.dumps(value)))
