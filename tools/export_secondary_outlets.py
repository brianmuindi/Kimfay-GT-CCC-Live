"""Top outlets (80/20) productivity workbooks per region, to share with the teams.

Usage (from the project folder, with the API's database up to date):
  python tools/export_secondary_outlets.py [--out reports/secondary_sales_outlets/<date>] [--day 2026-11-18]

Makes exactly the same files as the app's "Download for the teams" buttons on the Secondary sales outlets page:
  <Region>_Top_Outlets_Productivity_<date>.xlsx   one per region. Productivity first:
      Summary          each rep's top outlets of last month (80% of sales), bought this month or not, on pace or behind
      Not Yet Bought   the action list: top outlets with no order this month, tier A first
      Top Outlets      every top outlet with its status this month
      Rep Messages     the WhatsApp message for each rep
    then the order-cycle breakdown: Cycle – Reps, Cycle – Outlets, Cycle – Follow Up, Cycle – Lost from 80%
  All_Regions_Top_Outlets_Productivity_<date>.xlsx  regions and reps side by side, with highlights
  and a zip of everything.

How: the API writes each region's figures (php artisan ccc:export-secondary), then Node runs the app's own
workbook builder (ccc-web/src/lib/export-8020.ts) on them, so the two can never drift apart.
Needs PHP, and Node 22.6 or newer, with ccc-web's packages installed (npm --prefix ccc-web install).
"""
import argparse, glob, json, os, re, shutil, subprocess, sys, tempfile, zipfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
WEB = os.path.join(ROOT, "ccc-web")
LIB = os.path.join(WEB, "src", "lib")
BUILDER = ["export-8020.ts", "productivity.ts", "format.ts"]


def run(cmd, cwd):
    r = subprocess.run(cmd, cwd=cwd, capture_output=True, text=True, encoding="utf-8", errors="replace")
    if r.returncode:
        sys.exit(f"{' '.join(cmd[:3])} failed:\n{r.stderr or r.stdout}")
    return r.stdout


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", help="folder for the workbooks (default reports/secondary_sales_outlets/<day>)")
    ap.add_argument("--day", help="sales day (default: latest loaded)")
    ap.add_argument("--json", help="read region JSON from this folder instead of asking the API")
    a = ap.parse_args()

    node = shutil.which("node")
    if not node:
        sys.exit("Node.js is needed (22.6 or newer).")
    major = int(re.match(r"v(\d+)", run([node, "--version"], ROOT)).group(1))
    if major < 22:
        sys.exit("Node.js 22.6 or newer is needed to run the workbook builder.")
    if not os.path.isdir(os.path.join(WEB, "node_modules", "exceljs")):
        sys.exit("exceljs is missing: run  npm --prefix ccc-web install")

    src = a.json
    tmp_json = None
    if not src:
        src = tmp_json = tempfile.mkdtemp(prefix="sso_json_")
        sys.stdout.write(run(["php", "-d", "memory_limit=2G", "artisan", "ccc:export-secondary", src] + (["--day", a.day] if a.day else []),
                             os.path.join(ROOT, "ccc-api")))
    files = sorted(glob.glob(os.path.join(src, "*.json")))
    if not files:
        sys.exit("No region data.")
    day = json.load(open(files[0], encoding="utf-8"))["day"]
    out = os.path.abspath(a.out or os.path.join(ROOT, "reports", "secondary_sales_outlets", day))
    os.makedirs(out, exist_ok=True)

    # The builder lives in the web app; copy it next to its packages, with the app's "@/lib/..." imports made relative.
    work = tempfile.mkdtemp(prefix=".export-", dir=WEB)
    try:
        for f in BUILDER:
            text = open(os.path.join(LIB, f), encoding="utf-8").read()
            text = re.sub(r'"@/lib/(productivity|format)"', r'"./\1.ts"', text)
            open(os.path.join(work, f), "w", encoding="utf-8").write(text)
        shutil.copy(os.path.join(ROOT, "tools", "export_secondary_runner.mjs"), os.path.join(work, "run.mjs"))
        # "type": "module" so Node reads the copied .ts files as ES modules without warnings
        open(os.path.join(work, "package.json"), "w").write('{"type": "module"}')
        names = json.loads(run([node, "--no-warnings", os.path.join(work, "run.mjs"), src, out], work).strip().splitlines()[-1])
    finally:
        shutil.rmtree(work, ignore_errors=True)
        if tmp_json:
            shutil.rmtree(tmp_json, ignore_errors=True)

    tag = re.search(r"_(\d{1,2}[A-Za-z]{3}\d{4})\.xlsx$", names[-1]).group(1)
    zpath = os.path.join(out, f"Top_Outlets_Productivity_{tag}.zip")
    with zipfile.ZipFile(zpath, "w", zipfile.ZIP_DEFLATED) as z:
        for n in names:
            z.write(os.path.join(out, n), n)
    print(f"Wrote {len(names)} workbooks to {out}")
    print(f"Zip: {zpath}")


if __name__ == "__main__":
    main()
