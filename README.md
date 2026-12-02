# GT CCC Control Room: POWER BI copy

> **This is the Power BI copy** of the CCC, made on 30 Nov 2026 from `GT - CCC`.
> The original keeps loading SFA files by upload. This copy will get its data **from a Power BI dataset** instead.
> Both run side by side: this copy is on **http://localhost:3001** (API on **8001**). It has its own database (`ccc-api/database/database.sqlite`, copied with all data up to 26 Nov) and its own Redis cache (database 2, prefix `cccpbi_`). Start it with this folder's `start-control-room.bat`.

## SFA database sync (live)
This copy reads straight from the SFA (Solutech) reporting database (MySQL `sat_kimfay`, the `bi_*` views), read only. The connection is `sfa` in `config/database.php`; the settings are `SFA_DB_*` in `ccc-api/.env`, with the password filled in by hand and never put in code or chat.
- **When:** every 20 minutes from 8:00 AM to 9:00 PM. The first run each day also loads yesterday's closing figures. `start-control-room.bat` opens the **CCC PBI Sync** window, which runs `php artisan sfa:sync --loop`. To run it once: `php artisan sfa:sync` (today) or `php artisan sfa:sync --day=2026-11-26`.
- **What it loads**, through the same loaders as the file uploads, so every page works unchanged:
  - **Order lines** from `bi_salesmaster`. Brand = `PRODUCT_NAME`. Cases = quantity × units in the pack ÷ units in a case, from `bi_uom_quantities`. Value = `VALUE_SOLD`.
  - **Sales by reps** (a snapshot every run) from `bi_customer_visits` (visits, outlets, first and last check-in and check-out), orders (sales, productive calls) and `bi_start_end_day` (`CALLAGETARGET` = planned visits). Reps who haven't started get their plan from the route plan (`bi_user_routes` + `bi_shop_routes`).
  - **Leave** from `bi_leave_management`.
- **Reps** are the SFA categories `DISTRIBUTOR SALES REPS` and `CONSUMER SALES REP`, the same reps the sales-by-reps file listed. Change `SfaSync::REP_CATEGORIES` to widen it.
- **Checked on 26 Nov:** all 3,124 order lines matched the files (no duplicates), and Joyce Pamba's 78 lines, 14 orders, KES 209,096 and 145.5 cases were identical. A run takes about 8–10 seconds.
- **Not in the views:** off-route requests, rep status (off day, unwell), order verification and the monthly targets. Keep uploading targets once a month. **Data uploads** shows the sync status and has a **Sync now** button.

## Connecting Power BI (not needed for now)
**How it will work:** a scheduled job in this copy runs **DAX queries** against the Power BI dataset through the Power BI REST API (`executeQueries`), for example at each checkpoint (11:00, 2:00, 4:30). It writes the results into the same tables the uploads fill today: daily sales by rep, order lines, rep status, leave, route plan and targets. Every page then works unchanged.

**What's needed from the Power BI / IT side:**
1. **An app registration in Microsoft Entra ID (Azure AD):** tenant ID, client (application) ID and a client secret.
2. **Power BI tenant settings** turned on by the Power BI admin: "Allow service principals to use Power BI APIs" and "Dataset Execute Queries REST API".
3. **That app added to the workspace** that holds the dataset, as a Member or Contributor, or as Viewer with Build permission on the dataset.
4. **Workspace and dataset (semantic model) IDs.**
5. **The dataset's tables and columns** behind each SFA export, and how often the dataset refreshes. Data in the CCC can only be as fresh as the dataset.

The secret goes in this copy's `ccc-api/.env` (never in chat or code).

| Part | What it is | Where |
|---|---|---|
| **ccc-api** | Laravel 12 API. Reads SFA exports, stores them (SQLite), computes every figure, and caches each computed dashboard in **Redis**. | http://127.0.0.1:8001/api |
| **ccc-web** | Next.js 15 front end (React, Tailwind, Recharts). **TanStack Query** keeps a copy of each screen on the device, so pages open instantly and refresh in the background. | http://localhost:3001 |
| Redis | Cache server, bundled with Laragon, shared with the original (own cache database) | port 6379 |

Older versions are kept for reference: `ccc-app/` (Python prototype) and the Claude artifact dashboard.

## Start it
Double-click **`start-control-room.bat`**. It starts Redis, the API and the web app, then opens the browser.

To start the parts by hand:
```
C:\laragon\bin\redis\redis-x64-5.0.14.1\redis-server.exe --port 6379
php -d zend_extension=opcache -d opcache.enable=1 -d opcache.enable_cli=1 -S 127.0.0.1:8000 -t ccc-api\public ccc-api\serve.php
npm --prefix ccc-web run build   (once, and after any code change)
npm --prefix ccc-web run start
```
- The API runs on PHP's built-in server with **OPcache** on (`ccc-api/serve.php` is the router), not `php artisan serve`, which can't switch OPcache on. This makes each request about 5× faster.
- Laravel's config, route and event caches are on. After changing `ccc-api/.env`, run `php artisan config:cache` again.
- The web app runs its **production build**. After changing code in `ccc-web`, run `npm --prefix ccc-web run build` and restart it. For development, use `npm --prefix ccc-web run dev` instead: it rebuilds on every change but opens pages much more slowly.
If Redis isn't running, the API falls back to its file cache. `GET /api/health` shows which cache is in use.

## Sign-in and roles
Everyone signs in with an email and password. What each role sees is filtered by the API before any data leaves the server, so the browser never holds figures outside a person's area.

| Role | Sees | Can do |
|---|---|---|
| **Admin** | Every region | Everything: uploads, settings, users, issues, reminders |
| **NSM** (National Sales Manager) | Every region (the overall picture) | View everything, log and update issues |
| **RSM** (Regional Sales Manager) | Only their assigned regions, with all subregions and reps | View, and log and update issues in those regions |
| **ASM** (Area Sales Manager) | Only their assigned subregions and reps | View, and log and update issues in those subregions |

- Admins manage accounts on the **Users** page: add a person, choose their role and their regions or subregions, reset a password, or disable an account. Disabling an account or changing its password signs that person out.
- Sign-in tokens last 14 days. Five wrong passwords lock that email out for a minute.
- **First accounts:** `php artisan db:seed` creates `admin@ccc.local` and one example account per role: `nsm@ccc.local`, `rsm.lake@ccc.local`, `asm.westnyanza@ccc.local` and `asm.southnyanza@ccc.local`. The passwords are `ADMIN_PASSWORD` and `DEMO_PASSWORD` in `ccc-api/.env`. After signing in, change the admin password and remove the example accounts once real people have accounts.
- Upload reminders show for admins only, since admins are the ones who upload the data.

## Actions before the next checkpoint
Built on the server for every region and every subregion, and shown on Overview (with subregion tabs) and on the **Actions** page (all regions you can see).

**Ranking:**
1. Overdue cases.
2. Reps by shillings at stake: their gap to pace, or the full daily target if they haven't started.
3. Reps whose problems have no shilling gap.

**Each item shows:**
- the rep and their subregion
- **every** problem the rep has: not active, behind target, idle, no new sales since the last upload, low check-ins, productivity, LPPC, focus lines
- the numbers behind each problem
- a short action with the real deadline (the next checkpoint)
- how many orders, at the rep's average order, would put them back on pace
- **the supervisor's name**, taken from the SUPERVISOR column of the order export

**Quiet reps and sync delays:**
- **No recent activity**: nothing in the SFA for over 45 minutes. The rep may be idle, or their app may not have synced.
- **Late sync**: an order was taken before an earlier export was pulled but first appeared in a later export, so it reached the SFA late. It's detected by remembering which upload first brought each order.
- When a quiet rep also syncs late, the app says a sync delay is the likely cause.

**Buttons:**
- **Log as issue** opens a case with all of that filled in, and the rep leaves the list.
- **Handled, hide** hides the rep until the next sales upload.

## MyGTApp (for reps and ASMs)
A phone app at **/my**, with its own icon and full-screen layout and no CCC sidebar. For today, this week or this month it shows four numbers, each with a 7-day trend:
- **Active customers:** outlets that bought in the period, and in the last 30 days, against the outlets on the rep's routes (route plan).
- **LPPC:** lines per order, against the benchmark (4).
- **Route adherence:** planned outlets visited ÷ planned, capped at the plan each day, against 90%. It also shows the share of orders taken on the day's planned route and any off-route requests.
- **Productivity:** visits that ended with an order ÷ visits, against 90%.

**Who sees what**
- **Sales Rep (DSR):** a new role. Create these accounts on **Users**: choose the role and pick the rep from the SFA list. A DSR sees only their own figures and can't open any CCC page. Alongside them, a **Your area** card and a line under each number show their subregion and region totals and their rank among the region's reps who worked. Other reps' names and figures are never sent to a DSR.
- **ASM, RSM, NSM and admin:** see a team summary and every rep in their area. Tap a rep for the same view the rep sees. MyGTApp is also in the CCC sidebar.

**Installing it**
- While it runs on the laptop, phones on the same Wi-Fi open `http://<laptop address>:3000/my` (today `http://192.168.10.70:3000/my`) and use **Add to Home screen**.
- Full-screen **Install app** needs HTTPS, so it arrives when the app moves to a server. The manifest (`public/mygt.webmanifest`), service worker (`public/mygt-sw.js`) and icons are already in place.

Logic: `ccc-api/app/Services/MyGt.php`, `GET /api/my?period=day|week|month`.

## Key outlets (80/20)
The outlets that make up the top 80% of the area's sales over the last 28 days (or all days loaded, while there are fewer). In Lake Region that's 247 of 776 buying outlets (32%).
- **For each key outlet:** sales and share; how many times it bought and lines per order; when it last bought; its route and visit cycle; the next expected order date; a status; what it buys; which core lines it isn't buying (toilet paper, serviettes, foil, cling film); and the rep it's attached to (most sales), plus any other reps who sold to it.
- **Visit cycle and status:** the cycle comes from the route name. "WK1-3" or "WK2-4" means every 2 weeks, a single week means monthly, otherwise weekly. The next expected order is the last order plus that cycle. Status is **Missed** (that date passed with no order), **Due today**, **Due this week** (next 3 days), **Bought today** or **On track**.
- **Tasks per rep:** each rep's key outlets with missed ones first, and a WhatsApp message to copy listing each outlet, when it last bought, what it usually buys and what to offer.
- Logic: `ccc-api/app/Services/KeyOutlets.php`, `GET /api/key-outlets?area=region|all`.

## Leaderboard
Reps ranked for **today, this week, this month, this quarter or this year** (to date), for the chosen region or subregion or for **all regions** you can see:
- **Rank by:** **Overall** (the default: the average of each rep's rank in sales contribution, productivity and LPPC, ties to the bigger contribution), sales contribution (share of total sales in the area shown), productivity, LPPC, % of target or coverage. Every row shows the rep's rank (#n) in each of the three. The leader in each of the three has a card, and the top 3 of the chosen ranking are on a podium.
- Productivity needs 5+ visits and LPPC 3+ orders in the period to be ranked, so one lucky visit can't top the board.
- **Arrows** show each rep's move against the same stretch of the previous period (yesterday, last week to the same weekday, and so on), once that period is loaded.
- **Figures:** each day counts at its closing sales report (today: the latest one). Target is the rep's daily target (monthly value ÷ selling days) for each loaded day, leaving out days on leave without check-ins. Reps marked as left drop out from the day they left, and reps who didn't work in the period aren't ranked.
- Data starts on 9 Nov 2026, so for now the month, quarter and year boards cover only the days loaded; the page says how many.
- Logic: `ccc-api/app/Services/Leaderboard.php`, `GET /api/leaderboard?period=&area=region|all`.

## LPPC page
Lines per order (each outlet that bought), to help the team raise LPPC. For the chosen day and area it shows:
- **Team figures:** lines per order, the share of one-line orders, orders with 4+ lines and categories per order, each against the previous selling day.
- **Every rep:** the same figures, their LPPC target, the previous day and a bar for each day this week, with the reps who had the most one-line orders first. Click a rep to see the outlets that took a single line and the line to offer next time: the first cross-sell partner, e.g. serviettes with toilet paper or cling film with foil (`CROSS` in `Summary.php`).
- **Morning messages:** one WhatsApp message per rep listing their one-line orders and the line to add, ready to copy (or **Copy all**). Before 1 PM on today's date it uses the previous selling day's orders; you can switch.

- **Step targets:** each rep's target this week is their usual LPPC (up to 5 selling days before this week, or this week's earlier days in the first week of data) + 0.5, capped at the target in the targets file. **Needs repair** means below this week's step target. The file's target is shown as the full target to work towards.
- **Call these reps first:** the 5 reps below their step target with the most one-line orders today and yesterday and the biggest gap, each with the categories to push, the first outlet, **Copy call script** and **Open plan**.
- **Fix today:** today's one-line orders per rep, newest first, with the time each went in and a **Copy nudge** WhatsApp message, so a call can still add the second line while the rep is on the route.
- **LPPC repair plan** (click a rep; reps below the benchmark, or under 70% of their target, are marked *Needs repair*). It covers the last 5 selling days and has four parts:
  - **Performance:** LPPC against target, productive calls, lines and the gap.
  - **Diagnosis:** most-sold SKUs and how concentrated the orders are, categories never sold though common elsewhere, and the focus line's share of orders against company-wide.
  - **Repair action:** two priority SKUs, each the company's best seller (most outlets) in a category the rep sells in under half their orders and well below company-wide. Plus the outlets to start at: recent one- and two-line orders, with the SKU to offer.
  - **Accountability:** support person (supervisor), and the previous day against this day (LPPC, calls, lines, focus lines).

  It also has a ready **call script**, and a form for the rep's **commitment**, the **products shops refused and why** (price, stock, demand, competition) and the **support** agreed (saved in `lppc_plans`). The **repair tracker** shows the next day whether each plan moved the numbers. Logic: `ccc-api/app/Services/LppcRepair.php`.

This page counts lines per outlet that bought. The LPPC elsewhere divides by the SFA's productive calls, so the two can differ slightly.

## Day summary
The **Day summary** page covers the region, each subregion and every rep, using the same figures as the dashboard. Before the closing checkpoint it says "so far"; after it, it gives the closing figures.

**Each summary has:**
- **A verdict:** Strong day, Mixed day, Needs support, or Not started.
- **A one-line headline.**
- **What went well:** on pace, early start, productive visits, broad orders, every focus line sold, top-three rank, orders synced on time.
- **What to improve:** shillings behind pace, late start, missed outlets, visits without orders, thin orders, focus lines not sold, no activity, late syncs.
- **Coaching questions:**
  - For each rep, built from their weak spots. They make the rep explain the hard parts, for example: "Your first check-in was 8:55 AM. What held you up, and what will you change…?"
  - Strong reps are asked what worked, so it can be shared.
  - The region gets questions for the team huddle.

**Recording answers:** managers call each rep and type their answers in. Answers are saved per rep and per day with who recorded them, and a counter shows how many have been answered. ASMs and RSMs can only see and answer for their own reps.

**Sharing:** "Copy for WhatsApp" copies any summary, including recorded answers, as a ready-to-paste message.

**Coaching questions:**
- There are 58 kinds of question in 9 groups (time on the route, visits and route, order entry, sales and pace, conversion, basket and range, outlets, the month, follow-through), each with 2–4 wordings. The **Question bank** page lists them all, filterable by group, with when each is asked and what the next day checks.
- Many are built from the day's signals (`ccc-api/app/Services/Signals.php`): when orders were entered against check-in and check-out, gaps between orders, single-line orders, pieces against cases, categories sold, partner brands, outlets over the week, average sales over the days loaded this month, rank at the start of the week, and the rep's past answers.
- "This month" figures use only the days loaded in the CCC, not the whole month.
- Wordings rotate by rep and by day, so reps next to each other hear different ones. A rep's wording stays the same all day, so saved answers stay attached.
- The five most important questions that apply to a rep go on their card, and the rest sit under "more questions you could ask".
- A first check-in after **First check-in by** (Settings, default 9:00 AM) counts as a late start.
- Cross-sell pairs (toilet paper → serviettes, foil → cling film, and so on) are in `CROSS` in `ccc-api/app/Services/Summary.php`.

**Following up on answers:**
- Each rep's Day summary shows **their answers from the previous selling day, checked against today's data**:
  - "Late start" answers are checked against today's first check-in.
  - Coverage answers are checked against visits against pace.
  - Productivity answers are checked against the 90% benchmark, and LPPC answers against 4.
  - Focus-line answers are checked against whether those lines were sold.
  - "Behind pace" answers are checked against sales pace, and quiet or late-sync answers against today's sync.
  - Each answer is marked Kept, Not kept, Not yet (too early to tell) or On record (nothing to measure).
  - Outlets the rep named in an answer are matched against their customers, and the box shows whether each one bought today and at what time.
  - The copied WhatsApp message includes this follow-up.
- The **Coaching log** page shows the answers for the last 6, 12 or 25 selling days, for your region or all your regions:
  - totals: answers recorded, promises kept and not kept, and the kept rate
  - **Reasons reps gave**, picked out from the words in the answers: stock, price, credit or cash, outlet closed or owner away, already stocked, app or phone, travel or late start, call sale
  - each rep's answers with the next day's check
- A reason several reps give is usually a supply, price or credit problem, so log it once as an issue.

## Today vs the previous day
The **Vs yesterday** page compares the day with the previous selling day in the data, for the region, each subregion and each rep.
- **Same time** (the default) compares today with the previous day's latest upload at or before the same clock time, counting only orders entered by then. Because the exports are cumulative, this is the fair comparison while the day is running.
- **Full day** compares today with the previous day's closing figures.
- **What it covers:** sales, target achieved, reps active, visits, check-in completion, productivity, LPPC, orders, average order and focus-line cases, with arrows and colours (green is better). It also lists the biggest gains and drops, and has a sortable rep table.
- **Where else it shows:**
  - The Overview sales figure and each rep's sales on the Rep tracker show their change on the previous day.
  - The Day summary adds a line such as "Sales up KES 35K (+58%) on Mon 9 Nov at the same time".
  - Reps well down on the previous day get a question about what was different.

## How uploads merge
SFA exports are cumulative and overlap, so every upload is compared with what's already stored. Nothing is replaced wholesale.

| Export | How a new file is merged |
|---|---|
| Sales by reps | Each day in the file becomes a snapshot. Today's is stored at the pull time. An earlier day's figures are stored as its closing figures, at the end of the selling day. A snapshot identical to the latest one is skipped. |
| Export master (order lines) | Lines are matched on order + product + unit, with repeated products in one order numbered. New lines are added and changed lines updated. Lines missing from a shorter export are kept. |
| Rep status, off-route | Matched on rep + day + category, or on the request ID. New records are added and changed ones updated. |
| Targets | Merged per rep, month and measure. |
| Leave management | Matched on the request ID. New requests are added, and status changes (approved, declined) are updated. |

**Leave:**
- **Approved leave:** a rep with approved leave covering the day who hasn't checked in shows as **On leave**. They're left out of Actions, and their Day summary says who approved it and that their outlets need cover.
- **Pending leave:** a pending request shows as **Leave pending**. The rep stays in Actions with the request in the evidence, so a manager can approve or decline it and cover the route.
- **Ignored:** declined and cancelled requests.
- **Targets:** a rep on approved leave who hasn't checked in is left out of their area's daily target and focus-line targets. This applies to subregion, region, all-regions and the pace chart. The Overview names who was left out. **Pending** requests in the leave file count as leave too, shown as "On leave: … (pending)". If the SFA declines or cancels a request, the next leave upload brings the rep back.
- **Challenges in status updates:** a status update that isn't about availability (anything but off day, leave or unwell) is a field challenge, e.g. "experiencing heavy rains in my markets today". Each one:
  - becomes its own **Challenge reported** case under Issues, tagged by reason (Weather, Travel / late start, Outlet closed…), owned by the supervisor and due at the last checkpoint. It stays open until someone resolves it, even after the rep checks in (the "Not active" case for the same update closes on its own once the rep works).
  - shows on the rep's Day summary card ("Reported in the SFA at 10:35 AM: …") with a coaching question about its impact. It is not listed in the region summary.
- **Leave and exits page (admin):** mark a rep on leave (type and dates) or as having left the company (from a date), and confirm pending SFA requests. A Leave pending rep's Day summary card also has a **Confirm leave** button.
  - Leave set in the CCC is stored alongside the SFA's as approved leave, so it works everywhere approved SFA leave does. The next SFA upload never overwrites it, and only CCC entries can be removed here.
  - A rep marked as left drops out of every page, target and question from the day they left. Earlier days are unchanged, and Undo brings them back.
  - Reps on leave or leaving in the next 3 days are never suggested as someone to shadow, and their card notes that their route needs cover.
| Route plan | Replaced, since each export is the full plan. |

A file identical to one already loaded is recognised by its fingerprint and skipped. The upload results and history show how many records were new, updated, or already loaded.

## Regions and rep assignments
- **Lake Region** is West Nyanza and South Nyanza.
- **Coast** is North Coast, South Coast, West Coast and Mombasa Island.
- Nairobi East, Nairobi West and Nairobi CBD are separate regions; there is no plain "Nairobi".
- Other SFA regions stand alone. The groupings are in Settings → Regions.
- The sales report labels every Coast rep just "Coast", so admins set each rep's subregion on **Rep assignments**. Until then those reps count under the Coast region as "Coast (not yet assigned)". An assignment takes priority over the SFA region for every day, past and future, and for ASM and RSM access.

## How fast loading works
Measured on 12 Nov: pages open in about 0.01 s (down from 0.2–3.7 s in development mode), and API calls take about 0.03 s (down from 0.25 s each, and 0.9 s when four arrived at once). Computing a region's dashboard takes about 0.3 s and happens once per data change.
1. **Server:** each dashboard (day × region × subregion) is computed once and kept in Redis. Every upload, issue change or settings change bumps a version number, so the next request recomputes and nobody sees stale figures. Responses carry `X-Cache: HIT/MISS` and `Server-Timing` headers.
2. **Browser:** TanStack Query keeps the data in memory and in local storage for 24 hours. Pages open from that copy straight away, then refresh every 60 seconds and when you return to the tab. Region rows in **All regions** load in advance when you hover over them.

## Screens
- **Overview**: a written summary, actions before the next checkpoint, sales against target and pace, **projected close** at today's rate, the pace-through-the-day chart, sales by hour, subregion comparison, and all regions.
- **Rep tracker**:
  - **Live**: each rep's status (active, finished route, idle, not started). "No activity" means nothing in the SFA for longer than the active window (45 min), counted only up to the end of the selling day. Reps who visited 90%+ of their planned outlets show "Finished route at …" instead. Also a timeline of their day with orders as dots, visits, Productivity and LPPC. Sales are shown against target with a pace tick, along with sales per hour, projected close, last order, and change since the last upload.
  - **Sales**: a leaderboard (sold, projected, target), a heatmap of sales by rep and hour, and a sales detail table.
  - **By checkpoint**: sales and visits at each upload.
  - Click any rep for their panel: a sales curve against the pace line with a projection, sales by hour, orders, focus lines, next steps, and a button to log an issue.
- **Focus lines**: TP + Serviettes against target and Kim-Fay brands, by subregion and rep.
- **Issues**: cases from the SFA plus anything logged by hand, with owner, deadline, status and verification.
- **Data uploads**: drop the SFA exports in. Each file is recognised from its columns. Also shows the checkpoint checklist, upload history, targets loaded and data sources.
- **Settings**: checkpoints, reminder lead time, selling day, thresholds, region mapping, target cover.

**Reminders:** turn on the bell in the header. A reminder fires 10 minutes before each checkpoint as a system notification, a banner and a sound, with a second warning if the checkpoint passes without an upload. They fire while the app is open in a browser tab.

## How figures are worked out
- **Productivity** = productive calls ÷ actual visits. A productive call is the larger of the SFA's successful visits and the outlets that placed an order, so an order the SFA didn't link to a check-in (taken after check-out, by phone) still counts. Only orders entered by the sales report's pull time are counted, so a newer order export doesn't outrun the visits. These are usually call sales, so they aren't listed as something to improve; the Day summary just asks the rep to confirm each was a call sale.
- **LPPC** = order lines ÷ productive calls, using the lines entered by the sales report's pull time.
- **Sales between sales reports:**
  - When the order export is newer than the latest sales by reps report, sales run to the order export: the report's sales plus the value of orders entered since. Pace, the projection and the next checkpoint move to the order export's time.
  - Visits, check-ins, productivity and LPPC stay at the sales report's time. The header shows both times.
  - Uploading a new sales report replaces the estimate with the SFA's own figures.
- **Daily target** = monthly value target ÷ selling days (Monday to Saturday unless overridden).
- **Pace**: the share of the selling day gone (8:00 AM to 5:00 PM). Check-ins, achievement and focus lines are coloured against pace.
- **Sales per hour**: sales ÷ hours since the rep's first check-in.
- **Projected close**: sales + sales per hour × hours left in the selling day.
- **Kim-Fay brands** has no case target yet: its target is in converted volume, not cases.

## Moving to live APIs
`app/Services/Ingest.php` has one loader per feed, and each takes records keyed by the SFA's column names. A live feed fetches the same fields from the SFA API on a schedule (a Laravel scheduled command) and calls the same loader. The metrics, cache and screens stay the same. `GET /api/sources` lists each feed's mode.

## Not built yet
- Sign-in and roles
- Hosting for the team (MySQL from Laragon and a production build, `npm run build && npm start`)
- Live SFA API feeds
