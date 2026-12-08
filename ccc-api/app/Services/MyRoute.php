<?php

namespace App\Services;

use Illuminate\Support\Facades\DB;

/**
 * MyGTApp route screen: one rep's outlets on the latest day.
 *  - counts from the latest sales report: planned, visited, ordered (productive calls), off-route requests
 *  - Ordered: outlets with an order that day (lines, value, time); "Off-plan" when the order's route isn't on the day's PJP
 *  - To visit: planned outlets not checked in at yet (from the SFA sync's unvisited list, Power BI copy)
 * Each outlet carries the days since its last order from anyone, so dormant outlets can be pushed first.
 * View only: check-ins and skips are recorded in the SFA.
 */
class MyRoute
{
    public static function build(array $s, string $day, string $repKey): array
    {
        $snapId = DB::table('snapshots')->where('data_date', $day)->orderByDesc('pulled_at')->value('id');
        $x = $snapId ? DB::table('rep_snapshots')->where('snapshot_id', $snapId)->where('rep_key', $repKey)->first() : null;
        $wd = strtoupper(date('D', strtotime($day)));
        $routes = DB::table('route_plan')->where('rep_key', $repKey)->where('visit_day', $wd)->get(['route', 'outlets']);
        $allNames = $routes->map(fn ($r) => trim($r->route))->unique()->values()->all();
        $routeNames = self::thisWeek($allNames, $day);
        // an order on any of the weekday's routes is on plan (week markers aren't always kept to)
        $onPlan = array_flip($allNames);
        $routes = $routes->filter(fn ($r) => in_array(trim($r->route), $routeNames, true));
        $dormantDays = (int) ($s['mygt']['dormant_days'] ?? 30);

        // orders that day, one row per outlet
        $ordered = [];
        foreach (DB::table('order_lines')->where('rep_key', $repKey)->where('data_date', $day)
            ->get(['customer_id', 'customer_name', 'route', 'value', 'entry_time']) as $l) {
            $o = &$ordered[$l->customer_id];
            $o ??= ['id' => (string) $l->customer_id, 'name' => self::tidy($l->customer_name), 'lines' => 0, 'value' => 0.0, 'time' => null, 'off_plan' => false];
            $o['lines']++;
            $o['value'] += (float) $l->value;
            $t = $l->entry_time ? substr($l->entry_time, 11, 5) : null;
            if ($t && (! $o['time'] || $t < $o['time'])) {
                $o['time'] = $t;
            }
            if ($routeNames && ! isset($onPlan[trim((string) $l->route)])) {
                $o['off_plan'] = true;
            }
            unset($o);
        }

        // planned outlets not checked in at yet (only filled by the SFA sync)
        $todo = DB::table('unvisited_outlets')->where('data_date', $day)->where('rep_key', $repKey)->get(['shop_id', 'shop_name', 'route']);
        $synced = DB::table('unvisited_outlets')->where('data_date', $day)->exists();

        // names and last order (anyone) for every outlet on screen
        $ids = array_values(array_unique(array_merge(array_keys($ordered), $todo->pluck('shop_id')->map(fn ($v) => (string) $v)->all())));
        $last = [];
        $names = [];
        foreach (array_chunk($ids, 400) as $chunk) {
            foreach (DB::table('order_lines')->whereIn('customer_id', $chunk)->where('data_date', '<', $day)
                ->groupBy('customer_id')->selectRaw('customer_id, max(data_date) d, max(customer_name) n')->get() as $r) {
                $last[(string) $r->customer_id] = $r->d;
                $names[(string) $r->customer_id] = self::tidy($r->n);
            }
        }
        $since = fn (string $id) => isset($last[$id]) ? (int) round((strtotime($day) - strtotime($last[$id])) / 86400) : null;

        $rows = [];
        foreach ($ordered as $o) {
            $rows[] = $o + ['status' => $o['off_plan'] ? 'off_plan' : 'ordered', 'days_since' => $since($o['id'])];
        }
        foreach ($todo as $t) {
            $id = (string) $t->shop_id;
            if (isset($ordered[$id])) {
                continue;
            }
            $rows[] = ['id' => $id, 'name' => self::tidy($t->shop_name) ?: ($names[$id] ?? null), 'lines' => 0, 'value' => 0.0, 'time' => null, 'off_plan' => false,
                'status' => 'to_visit', 'days_since' => $since($id), 'route' => $t->route];
        }
        // to visit first: buyers gone quiet (longest first), then outlets with no order on record, then recent buyers;
        // then the orders by time
        usort($rows, function ($a, $b) use ($dormantDays) {
            $ra = $a['status'] === 'to_visit' ? 0 : 1;
            $rb = $b['status'] === 'to_visit' ? 0 : 1;
            if ($ra !== $rb) {
                return $ra <=> $rb;
            }
            if ($ra === 0) {
                $band = fn ($r) => $r['days_since'] === null ? 1 : ($r['days_since'] >= $dormantDays ? 0 : 2);
                return $band($a) <=> $band($b) ?: ($b['days_since'] ?? 0) <=> ($a['days_since'] ?? 0) ?: strcmp((string) $a['name'], (string) $b['name']);
            }

            return strcmp((string) $a['time'], (string) $b['time']);
        });

        $planned = $x ? (int) $x->planned_visits : 0;
        $visited = $x ? (int) $x->actual_visits : 0;
        $offRoute = (int) DB::table('off_route')->where('rep_key', $repKey)->where('data_date', $day)->count();
        $toVisit = array_values(array_filter($rows, fn ($r) => $r['status'] === 'to_visit'));
        // the SFA's not-visited list can cover every route for the weekday, not just this week's: the plan caps the count
        $left = max(0, $planned - min($visited, $planned));
        // adherence on active outlets only (bought since the 1st of two months back, or confirmed trading)
        $act = ActiveRoute::days([$repKey], [$day], $day)[$repKey][$day] ?? null;
        // a rep on a route rotation: the route they're working (or due), worked out from their visits
        if (! empty($act['route'])) {
            $routeNames = [$act['route']];
        }

        return [
            'day' => $day, 'day_label' => date('D j M', strtotime($day)), 'rep_key' => $repKey, 'rep' => $x->rep ?? $repKey,
            'routes' => $routeNames, 'route_outlets' => (int) $routes->sum('outlets'),
            'first_checkin' => $x && $x->first_checkin ? substr($x->first_checkin, 11, 5) : null,
            'counts' => [
                'planned' => $planned, 'visited' => $visited, 'on_plan' => min($visited, $planned),
                'ordered' => count($ordered), 'productive' => $x ? (int) $x->productive_calls : 0,
                'off_plan' => count(array_filter($ordered, fn ($o) => $o['off_plan'])), 'off_route_requests' => $offRoute,
                'to_visit' => $synced ? min(count($toVisit), $left) : $left, 'to_visit_listed' => count($toVisit), 'no_order_visits' => max(0, $visited - count($ordered)),
            ],
            'adherence' => $act ? ($act['planned'] ? min($act['visited'], $act['planned']) / $act['planned'] : null) : ($planned ? min($visited, $planned) / $planned : null),
            'active' => $act ? $act + ['since' => ActiveRoute::since($day), 'since_label' => date('j M', strtotime(ActiveRoute::since($day)))] : null,
            'dormant_days' => $dormantDays,
            'dormant_on_plan' => count(array_filter($toVisit, fn ($r) => $r['days_since'] === null || $r['days_since'] >= $dormantDays)),
            'has_todo_list' => $synced,
            'outlets' => $rows,
        ];
    }

    /**
     * Route names often say which weeks of the month they run: "…WK4", "…WK1-3", "…WK 2-3-4". A route with a
     * week marker applies only in those weeks (week = ceil(day of month ÷ 7)); one without applies every week.
     * If the filter would leave nothing, every route for the weekday is kept.
     */
    public static function thisWeek(array $routes, string $day): array
    {
        $week = (int) ceil((int) date('j', strtotime($day)) / 7);
        $keep = array_values(array_filter($routes, function ($name) use ($week) {
            if (! preg_match('/W(?:EE)?K\s*([1-5](?:\s*[-,&]\s*[1-5])*)/i', $name, $m)) {
                return true;
            }
            $nums = array_map('intval', preg_split('/\s*[-,&]\s*/', $m[1]));
            // "1-3" is a range; "2-3-4" or "2,4" is a list
            $weeks = count($nums) === 2 && str_contains($m[1], '-') ? range(min($nums), max($nums)) : $nums;

            return in_array($week, $weeks, true);
        }));

        return $keep ?: array_values($routes);
    }

    /** Shop names in the export can carry stray punctuation and capitals. */
    public static function tidy(?string $n): ?string
    {
        if ($n === null) {
            return null;
        }
        $n = trim(preg_replace('/\s+/', ' ', trim($n, " ,.-\t")));

        return $n === '' ? null : mb_convert_case(mb_strtolower($n), MB_CASE_TITLE);
    }
}
