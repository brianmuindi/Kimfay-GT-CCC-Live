# GT CCC Control Room

A web app for the GT Commercial Control Centre. You upload SFA exports through the day, and the app tracks each rep, each subregion and each region against target and pace. It reminds you 10 minutes before each report is due.

## Start it

Double-click `run.bat`, or from this folder run:

```
python -m uvicorn server.main:app --host 127.0.0.1 --port 8765
```

Then open http://localhost:8765. You need Python 3.11+ with `fastapi`, `uvicorn` and `python-multipart` installed (`pip install fastapi uvicorn python-multipart`).

## Daily routine
1. Turn on **Reminders** in the top bar and allow notifications. Reminders go off 10 minutes before each checkpoint (8:50, 10:50, 1:50 and 4:20 by default). If a checkpoint passes with no upload, a warning follows. Reminders only fire while the app is open in a browser tab.
2. At each checkpoint, export **sales by reps** and **export master** from the SFA. Drop both on **Data uploads**. Each upload adds one point to the day's timeline. The pull time is read from the file name; set **Pulled at** if the name doesn't carry it.
3. Upload **rep status (KIMFAY SAT)** and **off-route requests** when they change; they create cases automatically. Upload the **route plan** when routes change, and the **DSR monthly targets** workbook once a month.

## What's in it
- **Overview**: a written summary of the day, an action list for the next checkpoint, headline figures with the subregion split, sales pace through the day, the subregion comparison, rankings, and every region in the export.
- **Rep tracker**: each rep's day so far (first check-in, orders as dots, the latest upload), with status Active, Idle, Not started or Off. Also shows visits against plan and pace, Productivity, LPPC, sales against pace, and change since the last upload. **By checkpoint** shows each upload as a column. Click a rep for their story, sales curve, orders and next steps.
- **Focus lines**: TP + Serviettes against target and Kim-Fay brands, by subregion and rep, with reps who haven't sold each line.
- **Issues**: cases from the SFA plus anything logged by hand, with owner, deadline, status and verification. Open cases carry over to the next day.
- **Settings**: checkpoints and their focus, reminder lead time, selling day and selling days per month, alert thresholds, which SFA regions make up each CCC region, and target cover between reps.

## How figures are worked out
- **Productivity** = unique successful visits ÷ actual visits.
- **LPPC** = order lines ÷ unique successful visits.
- **Daily target** = the rep's monthly value target ÷ selling days (Monday to Saturday unless overridden).
- **Pace**: the share of the selling day gone (8:00 AM to 5:00 PM by default) at the latest upload. Check-ins, achievement and focus lines are coloured against pace, so 30% of target with 31% of the day gone counts as on track.
- **Kim-Fay brands** has no case target: the targets file gives Kim-Fay volume in converted volume, not cases.

## Moving to live APIs
Every loader in `server/ingest.py` takes plain records keyed by the SFA's column names. A live source only has to fetch the same fields from the SFA API and call the same loader on a timer. Nothing in the metrics or the screens changes. `/api/sources` lists each feed and its mode.

## Where things are
- `server/`: FastAPI app (`main.py`), file recognition and loading (`ingest.py`), calculations (`metrics.py`), settings and defaults (`settings.py`), SQLite storage (`db.py`)
- `web/`: the browser app (`index.html`, `app.css`, `app.js`)
- `data/`: the database (`ccc.db`) and a copy of every uploaded file (`uploads/`)

Not yet built: sign-in, hosting for the team, and live API feeds.
