<?php

namespace App\Services;

use Illuminate\Support\Facades\DB;

/**
 * MyGTApp: the four numbers a rep (DSR) and their ASM watch, per rep, for today, this week or this month.
 *  - Active customers: outlets that bought in the period, and in the last 30 days, against the outlets on the rep's routes.
 *  - LPPC: order lines per outlet that bought.
 *  - Route adherence: planned outlets visited each day (capped at the plan), plus the share of orders taken on
 *    the day's planned route and off-route requests.
 *  - Productivity: outlets that bought ÷ visits.
 * Plus a 7-day trend of each. Figures are the closing sales report of each day (today: the latest).
 */
class MyGt
{
    public const ADHERENCE_TARGET = 0.9;

    /**
     * The area a rep sits in, for their own view: totals for their subregion and region, and the rep's rank in each measure
     * among reps in the region who worked in the period (#1 = best). No other rep's name or figures are included.
     */
    public static function area(array $reps, string $own, string $subName, string $regionName): array
    {
        $agg = function (array $rs) {
            $sum = fn ($f) => array_sum(array_map($f, $rs));
            $worked = array_values(array_filter($rs, fn ($r) => $r['days_worked'] > 0));

            return [
                'reps' => count($worked),
                'active' => count($worked) ? $sum(fn ($r) => $r['active']['period']) / count($worked) : null,
                'lppc' => $sum(fn ($r) => $r['orders']) ? $sum(fn ($r) => $r['lines']) / $sum(fn ($r) => $r['orders']) : null,
                'adherence' => $sum(fn ($r) => $r['planned']) ? $sum(fn ($r) => $r['on_plan']) / $sum(fn ($r) => $r['planned']) : null,
                'productivity' => $sum(fn ($r) => $r['visits']) ? $sum(fn ($r) => $r['buying']) / $sum(fn ($r) => $r['visits']) : null,
            ];
        };
        $worked = array_values(array_filter($reps, fn ($r) => $r['days_worked'] > 0));
        $rank = [];
        foreach (['sales' => fn ($r) => $r['target'] ? $r['sales'] / $r['target'] : null, 'abv' => fn ($r) => $r['orders'] >= 3 ? $r['abv'] : null,
            'active' => fn ($r) => $r['active']['period'], 'lppc' => fn ($r) => $r['orders'] >= 3 ? $r['lppc'] : null,
            'adherence' => fn ($r) => $r['adherence'], 'productivity' => fn ($r) => $r['visits'] >= 5 ? $r['productivity'] : null] as $k => $f) {
            $vals = array_values(array_filter(array_map(fn ($r) => ['key' => $r['key'], 'v' => $f($r)], $worked), fn ($x) => $x['v'] !== null));
            usort($vals, fn ($a, $b) => $b['v'] <=> $a['v']);
            $pos = array_search($own, array_column($vals, 'key'), true);
            $rank[$k] = $pos === false ? null : ['rank' => $pos + 1, 'of' => count($vals)];
        }

        return [
            'subregion' => ['name' => $subName] + $agg(array_filter($reps, fn ($r) => $r['subregion'] === $subName)),
            'region' => ['name' => $regionName] + $agg($reps),
            'rank' => $rank,
        ];
    }

    public static function build(array $s, string $period, string $day, array $keys): array
    {
        $all = Metrics::availableDays();
        $from = match ($period) {
            'week' => date('Y-m-d', strtotime('monday this week', strtotime($day))),
            'month' => date('Y-m-01', strtotime($day)),
            default => $day,
        };
        $days = array_values(array_filter($all, fn ($d) => $d >= $from && $d <= $day));
        $trendDays = array_reverse(array_slice(array_values(array_filter($all, fn ($d) => $d <= $day)), 0, 7));
        $span = array_values(array_unique(array_merge($days, $trendDays)));
        $from30 = date('Y-m-d', strtotime("$day -29 day"));
        // reps marked as having left (Leave and exits) on or before this day are not part of any team any more
        $left = DB::table('rep_exits')->where('left_on', '<=', $day)->pluck('rep_key')->all();
        $keys = array_values(array_diff($keys, $left));
        if (! $keys) {
            return ['reps' => []];
        }

        // targets for the month (monthly sales value, ABV and active outlets per rep); sales is pro-rated to the selling days in the period
        $month = substr($day, 0, 7);
        $sdays = AppSettings::sellingDays($s, $month);
        $cover = [];
        foreach ($s['target_cover'] ?? [] as $a => $b) {
            $cover[strtoupper($a)] = strtoupper($b);
        }
        $tg = [];
        foreach (DB::table('targets')->where('month', $month)->whereIn('metric', ['value', 'abv', 'outlets'])->get() as $t) {
            $tg[$t->rep_key][$t->metric] = (float) $t->value;
        }
        $monthDays = array_values(array_filter($all, fn ($d) => $d >= $month.'-01' && $d <= $day));
        $monthOutlets = $monthDays ? DB::table('order_lines')->whereIn('rep_key', $keys)->whereIn('data_date', $monthDays)
            ->groupBy('rep_key')->selectRaw('rep_key, count(distinct customer_id) n')->pluck('n', 'rep_key')->all() : [];

        // closing sales report per day
        $last = DB::table('snapshots')->whereIn('data_date', $span)->groupBy('data_date')->selectRaw('max(id) id, data_date')->pluck('data_date', 'id')->all();
        $snap = [];
        $names = [];
        foreach (DB::table('rep_snapshots')->whereIn('snapshot_id', array_keys($last))->whereIn('rep_key', $keys)->get() as $x) {
            $snap[$x->rep_key][$last[$x->snapshot_id]] = $x;
            $names[$x->rep_key] = ['rep' => $x->rep, 'sub' => AppSettings::subregionOf($s, $x->rep_key, $x->subregion)];
        }
        // planned routes per weekday, and the outlets on all the rep's routes
        $routes = [];
        $universe = [];
        $seenRoute = [];
        foreach (DB::table('route_plan')->whereIn('rep_key', $keys)->get() as $p) {
            $routes[$p->rep_key][$p->visit_day][trim($p->route)] = true;
            if (! isset($seenRoute[$p->rep_key.'|'.trim($p->route)])) {
                $seenRoute[$p->rep_key.'|'.trim($p->route)] = true;
                $universe[$p->rep_key] = ($universe[$p->rep_key] ?? 0) + (int) $p->outlets;
            }
        }
        // orders: per rep per day, outlets and lines, and lines on the day's planned route
        $ord = [];
        foreach (DB::table('order_lines')->whereIn('rep_key', $keys)->whereIn('data_date', $span)->get(['rep_key', 'data_date', 'customer_id', 'route']) as $l) {
            $o = &$ord[$l->rep_key][$l->data_date];
            $o ??= ['lines' => 0, 'outlets' => [], 'on_route' => 0];
            $o['lines']++;
            $o['outlets'][$l->customer_id] = true;
            $wd = strtoupper(date('D', strtotime($l->data_date)));
            $o['on_route'] += isset($routes[$l->rep_key][$wd][trim((string) $l->route)]) ? 1 : 0;
            unset($o);
        }
        $active30 = DB::table('order_lines')->whereIn('rep_key', $keys)->where('data_date', '>=', $from30)->where('data_date', '<=', $day)
            ->groupBy('rep_key')->selectRaw('rep_key, count(distinct customer_id) n')->pluck('n', 'rep_key')->all();
        $periodOutlets = $days ? DB::table('order_lines')->whereIn('rep_key', $keys)->whereIn('data_date', $days)
            ->groupBy('rep_key')->selectRaw('rep_key, count(distinct customer_id) n')->pluck('n', 'rep_key')->all() : [];
        $offRoute = $days ? DB::table('off_route')->whereIn('rep_key', $keys)->whereIn('data_date', $days)
            ->groupBy('rep_key')->selectRaw('rep_key, count(*) n')->pluck('n', 'rep_key')->all() : [];

        // adherence on ACTIVE outlets only (bought in the last two full months or this month, or confirmed trading):
        // per rep and synced day, active outlets planned and visited. Days without it use the sales report's planned visits.
        $act = ActiveRoute::days($keys, $span, $day);

        // figures for one rep over a set of days
        $sum = function (string $k, array $ds) use ($snap, $ord, $act) {
            $t = ['planned' => 0, 'visits' => 0, 'on_plan' => 0, 'buying' => 0, 'lines' => 0, 'orders' => 0, 'on_route' => 0, 'sales' => 0.0, 'worked' => 0, 'lapsed' => 0, 'active_days' => 0, 'unique' => 0];
            foreach ($ds as $d) {
                $x = $snap[$k][$d] ?? null;
                $o = $ord[$k][$d] ?? ['lines' => 0, 'outlets' => [], 'on_route' => 0];
                $planned = $x ? (int) $x->planned_visits : 0;
                $actual = $x ? (int) $x->actual_visits : 0;
                $outlets = count($o['outlets']);
                $a = $x ? ($act[$k][$d] ?? null) : null;
                if ($a) {
                    // active outlets on the day's plan, and how many of them the rep checked in at
                    $t['planned'] += $a['planned'];
                    $t['on_plan'] += min($a['visited'], $a['planned']);
                    $t['lapsed'] += $a['lapsed'];
                    $t['active_days']++;
                } else {
                    $t['planned'] += $planned;
                    $t['on_plan'] += min($actual, $planned);
                }
                $t['visits'] += $actual;
                // coverage: different outlets the rep checked in at that day
                $t['unique'] += $x ? (int) $x->unique_visits : 0;
                $t['buying'] += min(max((int) ($x->productive_calls ?? 0), $outlets), max($actual, $outlets));
                $t['lines'] += $o['lines'];
                $t['orders'] += $outlets;
                $t['on_route'] += $o['on_route'];
                $t['sales'] += $x ? (float) $x->sales : 0;
                $t['worked'] += $actual > 0 ? 1 : 0;
            }

            return $t + [
                'lppc' => $t['orders'] ? $t['lines'] / $t['orders'] : null,
                'productivity' => $t['visits'] ? min($t['buying'], $t['visits']) / $t['visits'] : null,
                'adherence' => $t['planned'] ? $t['on_plan'] / $t['planned'] : null,
                'on_route_share' => $t['lines'] ? $t['on_route'] / $t['lines'] : null,
            ];
        };

        $reps = [];
        foreach ($keys as $k) {
            if (! isset($names[$k])) {
                continue;
            }
            $p = $sum($k, $days);
            $t = $tg[$cover[$k] ?? $k] ?? [];
            $trend = array_map(function ($d) use ($sum, $k) {
                $x = $sum($k, [$d]);

                return ['day' => $d, 'label' => date('D', strtotime($d)), 'sales' => round($x['sales'], 2), 'abv' => $x['orders'] ? $x['sales'] / $x['orders'] : null, 'lppc' => $x['lppc'], 'productivity' => $x['productivity'], 'adherence' => $x['adherence'],
                    'active' => $x['orders'], 'worked' => $x['worked'] > 0];
            }, $trendDays);
            $reps[] = [
                'key' => $k, 'rep' => $names[$k]['rep'], 'subregion' => $names[$k]['sub'], 'region' => AppSettings::regionOf($s, $names[$k]['sub']),
                'active' => ['period' => (int) ($periodOutlets[$k] ?? 0), 'last30' => (int) ($active30[$k] ?? 0), 'universe' => $universe[$k] ?? null,
                    'month' => (int) ($monthOutlets[$k] ?? 0), 'target' => $t['outlets'] ?? (isset($s['mygt']['active_target']) && $s['mygt']['active_target'] ? (float) $s['mygt']['active_target'] : null)],
                // the latest day: first check-in time and today's PJP route(s)
                'first_checkin' => ($x = $snap[$k][$day] ?? null) && $x->first_checkin ? substr($x->first_checkin, 11, 5) : null,
                'routes_today' => ! empty($act[$k][$day]['route']) ? [$act[$k][$day]['route']]
                    : MyRoute::thisWeek(array_keys($routes[$k][strtoupper(date('D', strtotime($day)))] ?? []), $day),
                'route_detected' => $act[$k][$day]['route_how'] ?? null,
                'target' => isset($t['value']) ? round($t['value'] / $sdays * count($days), 2) : null, 'daily_target' => isset($t['value']) ? round($t['value'] / $sdays, 2) : null,
                'abv' => $p['orders'] ? round($p['sales'] / $p['orders'], 2) : null, 'abv_target' => $t['abv'] ?? null,
                'lppc' => $p['lppc'], 'lines' => $p['lines'], 'orders' => $p['orders'],
                'productivity' => $p['productivity'], 'visits' => $p['visits'], 'buying' => min($p['buying'], $p['visits']),
                'adherence' => $p['adherence'], 'planned' => $p['planned'], 'on_plan' => $p['on_plan'], 'on_route_share' => $p['on_route_share'],
                // planned outlets left out of adherence because they haven't bought lately (the rep is asked to confirm them)
                'lapsed_planned' => $p['lapsed'], 'adherence_active' => $p['active_days'] > 0,
                'unique_visits' => $p['unique'],
                'off_route' => (int) ($offRoute[$k] ?? 0), 'sales' => round($p['sales'], 2), 'days_worked' => $p['worked'], 'days' => count($days),
                'trend' => $trend,
            ];
        }
        usort($reps, fn ($a, $b) => strcmp($a['rep'], $b['rep']));

        return [
            'period' => $period, 'from' => $from, 'to' => $day, 'days' => count($days), 'month_pace' => min(1, count($monthDays) / max(1, $sdays)),
            'label' => match ($period) { 'week' => 'This week', 'month' => date('F', strtotime($day)), default => date('D j M', strtotime($day)) },
            'targets' => ['lppc' => (float) ($s['thresholds']['lppc']['good'] ?? 4), 'productivity' => (float) ($s['thresholds']['productivity']['good'] ?? 0.9),
                'adherence' => (float) ($s['mygt']['adherence_target'] ?? self::ADHERENCE_TARGET),
                'active_day' => (int) ($s['mygt']['active_per_day'] ?? 25),
                'coverage_day' => (int) ($s['mygt']['coverage_per_day'] ?? 25)],
            'first_checkin_by' => $s['first_checkin_by'] ?? '09:00',
            'selling_days' => $sdays,
            'reps' => $reps,
        ];
    }
}
