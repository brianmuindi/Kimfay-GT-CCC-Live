# Refreshing the GT CCC dashboard from SFA exports

The scheduled reminder tasks follow these steps before every checkpoint. You can also ask Claude to follow them at any time.

Dashboard: https://claude.ai/artifact/UPBuGEbh2qgTsi1RUu6MJY
Project folder: C:\Users\bmaina\Desktop\2026 Projects\GT - CCC

## 1. Find today's exports in C:\Users\bmaina\Downloads
Take the newest file of each kind. Filenames carry the pull time.
- Sales by reps: `sales_by_reps*.csv` (required, must be dated today)
- Order lines: `export_master*.csv` (required, dated today)
- Rep status: `KIMFAY*SAT*.xlsx` (optional, today)
- Off-route requests: `off_route_requests*.xlsx` (optional, today)
- Route plan: `route_plan_report*.csv` (optional, any date)
- Targets: `H2 2026 GT DSR Monthly Revised Targets*.xlsx` (required, any date)

Skip the refresh, and say so, if:
- the sales report or order lines for today are missing, or
- the sales report is not newer than the latest `time` in `data/live/checkpoints.csv`.

## 2. Convert
From the project folder:

```
python -I tools/build_dashboard_data.py --sales <sales> --orders <orders> --targets <targets> [--status <status>] [--offroute <offroute>] [--routes <routes>] --out data/live
```

This rewrites reps.csv, sku_targets.csv, sku_sales.csv and issues.csv in `data/live`, and appends the new snapshot to checkpoints.csv. Selling days default to 25; pass `--selling-days` if the month differs.

## 3. Upload and point the dashboard at the new files
For each of reps, sku_targets, sku_sales, issues and checkpoints:
1. Upload `data/live/<name>.csv`: Artifact tool, url as above, `asset: true`, `file_path`. Upload each file in its own call.
2. Read `datasets/<name>` with ArtifactData action "get" to get its `version`.
3. Update the dataset with ArtifactData action "update", pinned with `if_version`. Change only:
   - `source.url`, set to the uploaded url
   - `source.name`
   - `updated` = {at: now in UTC ISO, by: "Scheduled refresh from SFA exports pulled <time>"}
   - `edit` = {via: "claude", at: now}

   Keep `source.kind` "file" and `source.format` "csv". Change no other document, and never change files/index.html.

## Top customers pack and duplicate-outlet alerts

From the full base-month export master (e.g. October) and the current month-to-date export master:

```
python tools/build_top_customers.py --prev OCT_EXPORT_MASTER.csv --curr NOV_EXPORT_MASTER.csv --out reports/top_customers/<date>
```

Writes one workbook per region (Summary, Top Customers, Not Yet Bought - Follow Up, Duplicate Outlets),
`Duplicate_Outlets_All_Regions.xlsx` and a zip of everything. Supervisor names per region and excluded reps
(Fred Juma) are set at the top of the script. `--radius` (default 50 m) sets how close two IDs must be to count
as the same spot.

## Top outlets (80/20) productivity Excel pack

After the day's exports are uploaded to the app:

```
python tools/export_secondary_outlets.py
```

This writes the same files as the app's **Download for the teams** buttons on the Secondary sales outlets page, to
`reports/secondary_sales_outlets/<day>/`: one `<Region>_Top_Outlets_Productivity_<date>.xlsx` per region, an
all-regions workbook, and a zip of everything.

The region files lead with productivity. Each rep's top outlets of last month (80% of the rep's sales) are checked
for an order this month, and the sheets are Summary, Not Yet Bought, Top Outlets and Rep Messages. The order-cycle
breakdown follows on the sheets marked "Cycle".

The tool asks the API for the figures (`php artisan ccc:export-secondary`), then runs the app's own workbook builder
(`ccc-web/src/lib/export-8020.ts`) through Node (`tools/export_secondary_runner.mjs`), so the files match the app.
It needs Node 22.6 or newer and `npm --prefix ccc-web install`. Use `--day YYYY-MM-DD` for an earlier day and
`--out <folder>` to write somewhere else.
