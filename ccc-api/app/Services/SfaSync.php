<?php

namespace App\Services;

use Illuminate\Support\Facades\DB;
use RuntimeException;
use Throwable;

/**
 * Pulls the day's data straight from the SFA (Solutech) reporting database, the bi_* views, and loads it
 * through the same loaders as the file uploads, so every page works unchanged:
 *  - order lines      <- bi_salesmaster (cases from bi_uom_quantities, brand = PRODUCT_NAME)
 *  - sales by reps    <- bi_customer_visits + bi_salesmaster + bi_start_end_day (planned visits) and the route plan
 *  - leave requests   <- bi_leave_management
 * Read only: nothing is ever written to the SFA database.
 * Each run is recorded as an upload of kind "sfa" (Data uploads shows it).
 */
class SfaSync
{
    /** Sync window and interval (the user's choice: every 20 minutes, 8 AM to 9 PM). */
    public const FROM = '08:00';

    public const TO = '21:00';

    public const EVERY_MINUTES = 20;

    /** SFA user categories that count as GT sales reps (the same 50 reps the sales-by-reps file listed). */
    public const REP_CATEGORIES = ['DISTRIBUTOR SALES REPS', 'CONSUMER SALES REP'];

    private static function sfa()
    {
        return DB::connection('sfa');
    }

    private static function weekOfMonth(string $day): int
    {
        return (int) ceil((int) date('j', strtotime($day)) / 7);
    }

    /** Planned outlets for a rep on a day from their routes: weekly every week, fortnightly on alternate weeks, monthly on their week. */
    /** @var array<string, string[]> column names of SFA views, read once per run */
    private static array $cols = [];

    /** The first of the likely column names that the SFA view has (the views' exact names vary). */
    private static function col(string $table, array $candidates): ?string
    {
        self::$cols[$table] ??= array_keys((array) (self::sfa()->table($table)->first() ?? []));
        foreach ($candidates as $c) {
            foreach (self::$cols[$table] as $have) {
                if (strcasecmp($have, $c) === 0) {
                    return $have;
                }
            }
        }

        return null;
    }

    /** Is this route on the plan for the day (weekday, and weekly / fortnightly / monthly week)? */
    private static function routeOn(object $r, string $day): bool
    {
        if (strtoupper((string) $r->visit_day) !== strtoupper(date('D', strtotime($day))) || strtolower((string) $r->status) !== 'active') {
            return false;
        }
        $w = self::weekOfMonth($day);
        $freq = strtolower((string) $r->visit_frequency);
        $vw = (int) $r->visit_week;

        return $freq === 'weekly' || ($freq === 'fortnight' && $vw % 2 === $w % 2) || ($freq === 'monthly' && $vw === $w) || ! in_array($freq, ['weekly', 'fortnight', 'monthly'], true);
    }

    /**
     * Outlets on each rep's route plan for the day that the rep didn't check in at, replacing the day's rows.
     * During the day these are the outlets not visited yet.
     */
    private static function storeUnvisited(array $reps, string $day): int
    {
        $routes = [];
        $allRoutes = [];
        $routeNames = [];
        $urName = self::col('bi_user_routes', ['route_name', 'routename', 'ROUTE_NAME']);
        foreach (array_chunk(array_keys($reps), 500) as $chunk) {
            foreach (self::sfa()->table('bi_user_routes')->whereIn('userid', $chunk)->get() as $r) {
                if ($urName && ! empty($r->{$urName})) {
                    $routeNames[$r->route_id] = (string) $r->{$urName};
                }
                // every active route the rep has (for route_outlets), and the ones on today's plan (for unvisited)
                if (strtolower((string) $r->status) === 'active') {
                    $allRoutes[$r->userid][] = $r;
                }
                if (self::routeOn($r, $day)) {
                    $routes[$r->userid][] = $r->route_id;
                }
            }
        }
        $routeIds = array_values(array_unique(array_merge(
            array_merge([], ...array_values($routes)),
            array_map(fn ($r) => $r->route_id, array_merge([], ...array_values($allRoutes)))
        )));
        // route names live in bi_routes (bi_user_routes and bi_shop_routes have only the id)
        foreach (array_chunk($routeIds, 500) as $chunk) {
            foreach (self::sfa()->table('bi_routes')->whereIn('route_id', $chunk)->get(['route_id', 'route_name']) as $rn) {
                if (! empty($rn->route_name)) {
                    $routeNames[$rn->route_id] ??= trim((string) $rn->route_name);
                }
            }
        }
        $shopCol = self::col('bi_shop_routes', ['shop_id', 'shopid', 'customer_id', 'customerid', 'outlet_id']);
        if (! $shopCol) {
            throw new \RuntimeException('bi_shop_routes has no shop id column ('.implode(', ', self::$cols['bi_shop_routes'] ?? []).')');
        }
        $nameCol = self::col('bi_shop_routes', ['shop_name', 'shopname', 'customer_name', 'outlet_name']);
        $srName = self::col('bi_shop_routes', ['route_name', 'routename']);
        $byRoute = [];
        $names = [];
        foreach (array_chunk($routeIds, 500) as $chunk) {
            foreach (self::sfa()->table('bi_shop_routes')->whereIn('route_id', $chunk)->where('shop_route_status', 1)->get() as $x) {
                $x = (array) $x;
                $sid = (string) $x[$shopCol];
                $byRoute[$x['route_id']][] = $sid;
                if ($nameCol && ! empty($x[$nameCol])) {
                    $names[$sid] = (string) $x[$nameCol];
                }
                if ($srName && ! empty($x[$srName])) {
                    $routeNames[$x['route_id']] ??= (string) $x[$srName];
                }
            }
        }
        // outlet names from the customer master where the route view has none
        $missing = array_values(array_diff(array_unique(array_merge([], ...array_values($byRoute))), array_keys($names)));
        $cmName = $missing ? self::col('bi_customer_master', ['CUSTOMERNAME', 'CUSTOMER_NAME', 'SHOPNAME', 'SHOP_NAME', 'NAME', 'OUTLET_NAME']) : null;
        if ($cmName) {
            foreach (array_chunk($missing, 500) as $chunk) {
                foreach (self::sfa()->table('bi_customer_master')->whereIn('SHOPID', $chunk)->get(['SHOPID', $cmName]) as $g) {
                    $names[(string) $g->SHOPID] = (string) $g->{$cmName};
                }
            }
        }

        // the day's check-ins, kept: they tell which route a rep on a rotation is working
        $visits = [];
        foreach ($reps as $userId => $r) {
            foreach (array_keys($r['shops']) as $sid) {
                $visits[] = ['data_date' => $day, 'rep_key' => Ingest::key($r['name']), 'shop_id' => (string) $sid];
            }
        }
        if (\Illuminate\Support\Facades\Schema::hasTable('visit_log')) {
            DB::transaction(function () use ($visits, $day, $reps) {
                foreach (array_chunk(array_map(fn ($r) => Ingest::key($r['name']), array_values($reps)), 400) as $chunk) {
                    DB::table('visit_log')->where('data_date', $day)->whereIn('rep_key', $chunk)->delete();
                }
                foreach (array_chunk($visits, 400) as $chunk) {
                    DB::table('visit_log')->insertOrIgnore($chunk);
                }
            });
        }
        // reps on a route rotation (Settings): the day's route is the one they're actually working (or due next),
        // not the SFA's week-of-month pick
        $s = AppSettings::load();
        $byKey = [];
        foreach ($reps as $userId => $r) {
            $byKey[Ingest::key($r['name'])] = $userId;
        }
        foreach (RouteRotation::reps($s, array_keys($byKey)) as $key) {
            $userId = $byKey[$key];
            $seen = array_fill_keys(array_map('strval', array_keys($reps[$userId]['shops'])), true);
            $dr = RouteRotation::dayRoute($key, $day, $seen + RouteRotation::visitedOn($key, $day));
            if ($dr) {
                $routes[$userId] = [$dr['route_id']];
                $routeNames[$dr['route_id']] ??= $dr['name'];
                foreach (array_keys($dr['shops']) as $sid) {
                    if (! in_array($sid, $byRoute[$dr['route_id']] ?? [], true)) {
                        $byRoute[$dr['route_id']][] = $sid;
                    }
                }
            }
        }

        $rows = [];
        foreach ($routes as $userId => $rids) {
            $r = $reps[$userId];
            $key = Ingest::key($r['name']);
            $seen = [];
            foreach ($rids as $rid) {
                foreach ($byRoute[$rid] ?? [] as $sid) {
                    if (isset($r['shops'][$sid]) || isset($seen[$sid])) {
                        continue;
                    }
                    $seen[$sid] = true;
                    $rows[] = ['data_date' => $day, 'rep_key' => $key, 'rep' => Ingest::title($r['name']), 'sfa_region' => $r['region'], 'shop_id' => $sid,
                        'shop_name' => $names[$sid] ?? null, 'route' => $routeNames[$rid] ?? null];
                }
            }
        }
        // the whole route plan of each rep synced, so adherence can count only the active outlets on it
        $plan = [];
        $now = date('Y-m-d H:i:s');
        foreach ($allRoutes as $userId => $rs) {
            $r = $reps[$userId];
            $key = Ingest::key($r['name']);
            foreach ($rs as $ur) {
                foreach (array_unique($byRoute[$ur->route_id] ?? []) as $sid) {
                    // one row per schedule: the same route can be planned on several days / weeks
                    $plan[$key.'|'.$ur->route_id.'|'.$sid.'|'.strtoupper((string) $ur->visit_day).'|'.($ur->visit_week ?? '').'|'.strtolower((string) ($ur->visit_frequency ?? ''))] = ['rep_key' => $key, 'rep' => Ingest::title($r['name']), 'route_id' => (string) $ur->route_id,
                        'route' => $routeNames[$ur->route_id] ?? null, 'shop_id' => $sid, 'shop_name' => $names[$sid] ?? null,
                        'visit_day' => strtoupper(substr((string) $ur->visit_day, 0, 3)) ?: null, 'visit_week' => is_numeric($ur->visit_week ?? null) ? (int) $ur->visit_week : null,
                        'visit_frequency' => strtolower((string) ($ur->visit_frequency ?? '')) ?: null, 'synced_at' => $now];
                }
            }
        }
        $planKeys = array_values(array_unique(array_column($plan, 'rep_key')));
        DB::transaction(function () use ($rows, $day, $plan, $planKeys) {
            DB::table('unvisited_outlets')->where('data_date', $day)->delete();
            foreach (array_chunk($rows, 400) as $chunk) {
                DB::table('unvisited_outlets')->insert($chunk);
            }
            if ($planKeys && \Illuminate\Support\Facades\Schema::hasTable('route_outlets')) {
                foreach (array_chunk($planKeys, 400) as $chunk) {
                    DB::table('route_outlets')->whereIn('rep_key', $chunk)->delete();
                }
                foreach (array_chunk(array_values($plan), 300) as $chunk) {
                    DB::table('route_outlets')->insert($chunk);
                }
            }
        });

        return count($rows);
    }

    private static function plannedFromRoutes(array $routes, array $shopsPerRoute, string $day): int
    {
        $wd = strtoupper(date('D', strtotime($day)));
        $w = self::weekOfMonth($day);
        $n = 0;
        foreach ($routes as $r) {
            if (strtoupper((string) $r->visit_day) !== $wd || strtolower((string) $r->status) !== 'active') {
                continue;
            }
            $freq = strtolower((string) $r->visit_frequency);
            $vw = (int) $r->visit_week;
            $on = $freq === 'weekly' || ($freq === 'fortnight' && $vw % 2 === $w % 2) || ($freq === 'monthly' && $vw === $w) || ! in_array($freq, ['weekly', 'fortnight', 'monthly'], true);
            if ($on) {
                $n += $shopsPerRoute[$r->route_id] ?? 0;
            }
        }

        return $n;
    }

    private static function workingTime(?string $from, ?string $to): string
    {
        if (! $from || ! $to || $to <= $from) {
            return '';
        }
        $m = (int) round((strtotime($to) - strtotime($from)) / 60);

        return intdiv($m, 60).' hours '.($m % 60).' mins';
    }

    /** A selling day: one of the working weekdays in Settings (Monday to Saturday; no selling on Sundays). */
    public static function isSellingDay(array $s, string $day): bool
    {
        return in_array((int) date('N', strtotime($day)), array_map('intval', $s['working_weekdays'] ?? [1, 2, 3, 4, 5, 6]), true);
    }

    /** The selling day before $day (Saturday, on a Monday). */
    public static function previousSellingDay(array $s, string $day): string
    {
        $d = $day;
        for ($i = 0; $i < 7; $i++) {
            $d = date('Y-m-d', strtotime("$d -1 day"));
            if (self::isSellingDay($s, $d)) {
                return $d;
            }
        }

        return date('Y-m-d', strtotime("$day -1 day"));
    }

    /** One run for one day. $day defaults to today; an earlier day is loaded as its closing figures. Non-selling days (Sundays) are skipped. */
    public static function run(?string $day = null): array
    {
        $s = AppSettings::load();
        $today = date('Y-m-d');
        $day ??= $today;
        if (! self::isSellingDay($s, $day)) {
            return ['ok' => true, 'day' => $day, 'skipped' => true, 'message' => date('l', strtotime($day)).' is not a selling day: nothing loaded'];
        }
        $pulled = $day === $today ? date('Y-m-d\TH:i') : $day.'T'.$s['day_end'];
        $t0 = microtime(true);
        $uid = DB::table('uploads')->insertGetId([
            'kind' => 'sfa', 'filename' => 'SFA database sync', 'stored_path' => '', 'uploaded_at' => date('Y-m-d\TH:i:s'),
            'data_date' => $day, 'pulled_at' => $pulled, 'status' => 'processing', 'source' => 'sfa', 'file_hash' => 'sfa:'.$day.':'.date('Y-m-d\TH:i:s'),
        ]);
        try {
            $from = $day.' 00:00:00';
            $to = date('Y-m-d', strtotime("$day +1 day")).' 00:00:00';
            $cats = self::REP_CATEGORIES;
            $in = implode(',', array_fill(0, count($cats), '?'));

            // ---- order lines
            $lines = self::sfa()->select("select ENTRY_ID, SALES_REP, USERID, REGION_NAME, SHOPID, CUSTOMER_NAME, ROUTE_NAME, PRODUCT_ID, PRODUCT_CODE, PRODUCT_NAME, PRODUCT_SKU,
                PRODUCT_CATEGORY, PACKAGING_ID, PACKAGING, QUANTITY, VALUE_SOLD, ENTRY_TIME, LOCATION_NAME, CUSTOMER_CATEGORY
                from bi_salesmaster where ENTRY_TIME >= ? and ENTRY_TIME < ? and REP_CATEGORY in ($in) order by ENTRY_ID", array_merge([$from, $to], $cats));
            $units = [];
            foreach (self::sfa()->select("select product_id, packaging_id, quantity from bi_uom_quantities where status = 'Active'") as $u) {
                $units[$u->product_id][$u->packaging_id] = (float) $u->quantity;
            }
            $shopIds = array_values(array_unique(array_map(fn ($l) => (int) $l->SHOPID, $lines)));
            $geo = [];
            foreach (array_chunk($shopIds, 500) as $chunk) {
                foreach (self::sfa()->table('bi_customer_master')->whereIn('SHOPID', $chunk)->get(['SHOPID', 'LATITUDE', 'LONGITUDE']) as $g) {
                    $geo[$g->SHOPID] = $g;
                }
            }
            $recs = [];
            foreach ($lines as $l) {
                $pack = $units[$l->PRODUCT_ID] ?? [];
                $caseSize = $pack ? max($pack) : 0;
                $per = $pack[$l->PACKAGING_ID] ?? null;
                $cases = ($caseSize && $per) ? (float) $l->QUANTITY * $per / $caseSize : (strtoupper((string) $l->PACKAGING) === 'CASE' ? (float) $l->QUANTITY : 0.0);
                $recs[] = [
                    'ENTRY_ID' => (string) $l->ENTRY_ID, 'SALES_REP' => $l->SALES_REP, 'SALES_REP_ID' => (string) $l->USERID, 'REGION_NAME' => $l->REGION_NAME,
                    'CUSTOMER_ID' => (string) $l->SHOPID, 'CUSTOMER_NAME' => $l->CUSTOMER_NAME, 'ROUTE_NAME' => $l->ROUTE_NAME, 'PRODUCT_CATEGORY' => $l->PRODUCT_CATEGORY,
                    'BRAND_NAME' => $l->PRODUCT_NAME, 'PRODUCT_SKU' => $l->PRODUCT_SKU, 'PRODUCT_CODE' => $l->PRODUCT_CODE, 'HIGHEST_UNIT_SOLD' => (string) round($cases, 4),
                    'VALUE_SOLD' => (string) $l->VALUE_SOLD, 'ENTRY_TIME' => (string) $l->ENTRY_TIME, 'UNIT_UOM_NAME' => $l->PACKAGING, 'VERIFICATION' => '',
                    'LOCATION_NAME' => $l->LOCATION_NAME, 'CUSTOMER_CATEGORY' => $l->CUSTOMER_CATEGORY, 'SUPERVISOR' => '',
                    'LATITUDE' => (string) ($geo[$l->SHOPID]->LATITUDE ?? ''), 'LONGITUDE' => (string) ($geo[$l->SHOPID]->LONGITUDE ?? ''),
                ];
            }

            // ---- sales by reps: visits, orders and the plan, per rep
            $visits = self::sfa()->select("select USERID, USERNAME, REGIONNAME, SHOPID, CHECKINTIME, CHECKOUTTIME from bi_customer_visits
                where CHECKINTIME >= ? and CHECKINTIME < ? and USERCATEGORY in ($in)", array_merge([$from, $to], $cats));
            $days = self::sfa()->select("select USERID, USERNAME, REGIONNAME, CALLAGETARGET, STARTDAYTIME from bi_start_end_day
                where STARTDAYTIME >= ? and STARTDAYTIME < ? and USERCATEGORY in ($in)", array_merge([$from, $to], $cats));
            // reps seen in the last 30 days, so a rep who hasn't started today still appears with their plan
            $roster = self::sfa()->select("select USERID, max(USERNAME) USERNAME, max(REGIONNAME) REGIONNAME from bi_start_end_day
                where STARTDAYTIME >= ? and STARTDAYTIME < ? and USERCATEGORY in ($in) group by USERID", array_merge([date('Y-m-d', strtotime("$day -30 day")), $to], $cats));
            $reps = [];
            foreach ($roster as $x) {
                $reps[$x->USERID] = ['name' => $x->USERNAME, 'region' => $x->REGIONNAME, 'planned' => null, 'visits' => 0, 'shops' => [], 'first' => null, 'lastIn' => null, 'lastOut' => null, 'sales' => 0.0, 'bought' => []];
            }
            foreach ($days as $x) {
                $reps[$x->USERID] ??= ['name' => $x->USERNAME, 'region' => $x->REGIONNAME, 'planned' => null, 'visits' => 0, 'shops' => [], 'first' => null, 'lastIn' => null, 'lastOut' => null, 'sales' => 0.0, 'bought' => []];
                $reps[$x->USERID]['planned'] = $x->CALLAGETARGET !== null ? (int) $x->CALLAGETARGET : null;
                $reps[$x->USERID]['region'] = $x->REGIONNAME ?: $reps[$x->USERID]['region'];
            }
            foreach ($visits as $v) {
                $r = &$reps[$v->USERID];
                $r ??= ['name' => $v->USERNAME, 'region' => $v->REGIONNAME, 'planned' => null, 'visits' => 0, 'shops' => [], 'first' => null, 'lastIn' => null, 'lastOut' => null, 'sales' => 0.0, 'bought' => []];
                $r['visits']++;
                $r['shops'][$v->SHOPID] = true;
                $r['first'] = $r['first'] === null || $v->CHECKINTIME < $r['first'] ? $v->CHECKINTIME : $r['first'];
                $r['lastIn'] = $r['lastIn'] === null || $v->CHECKINTIME > $r['lastIn'] ? $v->CHECKINTIME : $r['lastIn'];
                if ($v->CHECKOUTTIME && ($r['lastOut'] === null || $v->CHECKOUTTIME > $r['lastOut'])) {
                    $r['lastOut'] = $v->CHECKOUTTIME;
                }
                $r['region'] = $v->REGIONNAME ?: $r['region'];
                unset($r);
            }
            foreach ($lines as $l) {
                if (isset($reps[$l->USERID])) {
                    $reps[$l->USERID]['sales'] += (float) $l->VALUE_SOLD;
                    $reps[$l->USERID]['bought'][$l->SHOPID] = true;
                }
            }
            // planned outlets from the route plan for reps with no start-of-day target
            $needPlan = array_keys(array_filter($reps, fn ($r) => $r['planned'] === null));
            if ($needPlan) {
                $routes = [];
                foreach (array_chunk($needPlan, 500) as $chunk) {
                    foreach (self::sfa()->table('bi_user_routes')->whereIn('userid', $chunk)->get(['userid', 'route_id', 'visit_frequency', 'visit_week', 'visit_day', 'status']) as $r) {
                        $routes[$r->userid][] = $r;
                    }
                }
                $routeIds = array_values(array_unique(array_merge(...array_map(fn ($l) => array_column($l, 'route_id'), $routes ?: [[]]))));
                $shops = [];
                foreach (array_chunk($routeIds, 500) as $chunk) {
                    foreach (self::sfa()->table('bi_shop_routes')->whereIn('route_id', $chunk)->where('shop_route_status', 1)->groupBy('route_id')->selectRaw('route_id, count(*) n')->get() as $x) {
                        $shops[$x->route_id] = (int) $x->n;
                    }
                }
                foreach ($needPlan as $uidRep) {
                    $reps[$uidRep]['planned'] = self::plannedFromRoutes($routes[$uidRep] ?? [], $shops, $day);
                }
            }
            $salesRecs = [];
            foreach ($reps as $userId => $r) {
                $productive = count(array_intersect_key($r['shops'], $r['bought']));
                $salesRecs[] = [
                    'DATE' => $day, 'ID' => (string) $userId, 'NAME' => $r['name'], 'REGION' => $r['region'], 'TARGET VISIT' => (string) ($r['planned'] ?? 0),
                    'ACTUAL VISITS' => (string) $r['visits'], 'UNIQUE VISITS' => (string) count($r['shops']), 'SUCCESSFUL VISITS' => (string) $productive,
                    'UNIQUE SUCCESSFUL VISITS' => (string) $productive, 'SALES' => (string) round($r['sales'], 2), 'FIRST CHECKIN' => (string) $r['first'],
                    'LAST CHECKIN' => (string) $r['lastIn'], 'LAST CHECKOUT' => (string) $r['lastOut'], 'WORKING TIME' => self::workingTime($r['first'], $r['lastOut']),
                    'OFF ROUTE REQUESTS' => '0',
                ];
            }

            // ---- leave requests changed in the last 60 days
            $leave = [];
            foreach (self::sfa()->select('select id, user_name, leave_cat_name, request_start, request_end, request_notes, date_created, approved_start, approved_end,
                approval_notes, status, approver_name, UPDATED_AT from bi_leave_management where request_end >= ? or UPDATED_AT >= ?', [date('Y-m-d', strtotime("$day -60 day")), date('Y-m-d', strtotime("$day -60 day"))]) as $x) {
                $leave[] = [
                    '#ID' => (string) $x->id, 'USER' => $x->user_name, 'CATEGORY' => $x->leave_cat_name, 'REQUEST START' => (string) $x->request_start, 'REQUEST END' => (string) $x->request_end,
                    'REQUESTED DAYS' => $x->request_start && $x->request_end ? (string) ((int) round((strtotime($x->request_end) - strtotime($x->request_start)) / 86400) + 1) : '',
                    'REQUEST NOTES' => (string) $x->request_notes, 'ENTRY TIME' => (string) $x->date_created, 'APPROVED START' => (string) $x->approved_start,
                    'APPROVED END' => (string) $x->approved_end, 'APPROVED NOTES' => (string) $x->approval_notes, 'STATUS' => (string) $x->status,
                    'APPROVED BY' => (string) $x->approver_name, 'DATE' => (string) $x->UPDATED_AT,
                ];
            }

            // ---- load, through the upload loaders
            $msg = [];
            $sum = [];
            DB::transaction(function () use ($recs, $salesRecs, $leave, $uid, $pulled, $s, &$msg, &$sum) {
                if ($recs) {
                    [, , $m, $sum['orders']] = Ingest::loadOrders($recs, $uid, $pulled, $s);
                    $msg[] = 'Orders: '.$m;
                } else {
                    $msg[] = 'Orders: none yet';
                }
                if ($salesRecs) {
                    [, , $m, $sum['sales_by_reps']] = Ingest::loadSalesByReps($salesRecs, $uid, $pulled, $s);
                    $msg[] = 'Visits and sales: '.$m;
                }
                if ($leave) {
                    [, , $m, $sum['leave']] = Ingest::loadLeave($leave, $uid, $pulled, $s);
                    $msg[] = 'Leave: '.$m;
                }
            });
            // outlets on the day's route plan with no check-in; its own step, so a problem here never stops the sync
            try {
                $n = self::storeUnvisited($reps, $day);
                $msg[] = "Unvisited outlets: $n";
            } catch (Throwable $e) {
                $msg[] = 'Unvisited outlets: skipped ('.mb_substr(preg_replace('/password\S*/i', 'password ***', $e->getMessage()), 0, 160).')';
            }
            $closed = Ingest::closeWorkedNotActive();
            if ($closed) {
                $msg[] = "$closed 'Not active' ".($closed === 1 ? 'case' : 'cases').' closed: the rep checked in';
            }
            DashboardCache::bump();
            $secs = round(microtime(true) - $t0, 1);
            $text = implode(' · ', $msg)." · {$secs}s";
            DB::table('uploads')->where('id', $uid)->update(['status' => 'ok', 'rows' => count($recs) + count($salesRecs) + count($leave), 'message' => $text, 'summary' => json_encode($sum)]);

            return ['ok' => true, 'day' => $day, 'message' => $text, 'lines' => count($recs), 'reps' => count($salesRecs), 'leave' => count($leave), 'seconds' => $secs];
        } catch (Throwable $e) {
            $err = preg_replace('/password\S*/i', 'password ***', $e->getMessage());
            DB::table('uploads')->where('id', $uid)->update(['status' => 'error', 'message' => 'SFA sync failed: '.$err]);

            return ['ok' => false, 'day' => $day, 'message' => $err];
        }
    }

    /** Is now inside the sync window? */
    public static function inWindow(?int $minuteOfDay = null): bool
    {
        $m = $minuteOfDay ?? ((int) date('G') * 60 + (int) date('i'));

        return $m >= Ingest::toMin(self::FROM) && $m <= Ingest::toMin(self::TO);
    }

    /** The latest runs, for the status panel. */
    public static function status(): array
    {
        $runs = DB::table('uploads')->where('kind', 'sfa')->orderByDesc('id')->limit(10)->get(['uploaded_at', 'data_date', 'status', 'message', 'rows']);
        $last = $runs->first();
        $nowMin = (int) date('G') * 60 + (int) date('i');
        $next = null;
        for ($m = Ingest::toMin(self::FROM); $m <= Ingest::toMin(self::TO); $m += self::EVERY_MINUTES) {
            if ($m > $nowMin) {
                $next = sprintf('%02d:%02d', intdiv($m, 60), $m % 60);
                break;
            }
        }

        return ['window' => self::FROM.'–'.self::TO, 'every' => self::EVERY_MINUTES, 'last' => $last, 'next' => $next, 'runs' => $runs];
    }
}
