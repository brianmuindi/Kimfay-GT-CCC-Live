<?php

namespace App\Services;

use Illuminate\Support\Facades\DB;

/**
 * Facts about a rep's day (and their week and month so far) that coaching questions are built on:
 * order timing, entry habits, basket shape, outlet spread, month pace and past answers.
 * load() runs the shared queries once per dashboard; forRep() works out one rep's facts.
 */
class Signals
{
    /** Brands Kim-Fay distributes for partners: shown as "partner brands" in coaching. */
    public const PARTNER_BRANDS = ['DOVE', 'COW & GATE', 'KOTEX', 'KLEENEX', 'APTAMIL', 'HUGGIES'];

    private const UNIT_UOMS = ['PIECE', 'ROLL', 'STRIP'];

    /** Shared history for the day: one set of queries for every rep. */
    /** @var array<string, mixed> order-history queries cover every rep, so each runs once per request and is reused per region */
    private static array $memo = [];

    private static function memo(string $key, callable $fn): mixed
    {
        return self::$memo[$key] ??= $fn();
    }

    public static function load(array $s, string $day, array $subs): array
    {
        $mon = date('Y-m-d', strtotime('monday this week', strtotime($day)));
        $from7 = date('Y-m-d', strtotime("$day -6 day"));
        $month = substr($day, 0, 7);
        $h = ['week_start' => $mon, 'off_days' => [], 'week' => [], 'month_sales' => [], 'month_tp' => [], 'ranks' => [],
            'cats' => [], 'routes' => [], 'issues' => [], 'answers' => [], 'top_before' => [], 'bought_week' => []];

        foreach (DB::table('off_route')->where('data_date', '>=', $from7)->where('data_date', '<=', $day)
            ->groupBy('rep_key')->selectRaw('rep_key, count(distinct data_date) n')->get() as $x) {
            $h['off_days'][$x->rep_key] = (int) $x->n;
        }
        // this week before today: outlets and sales per rep, for the week view
        foreach (self::memo("week|$mon|$day", fn () => DB::table('order_lines')->where('data_date', '>=', $mon)->where('data_date', '<', $day)
            ->groupBy('rep_key', 'customer_id', 'data_date')
            ->selectRaw('rep_key, customer_id, data_date, max(customer_name) name, sum(value) v, count(*) lines')->get()) as $x) {
            $h['week'][$x->rep_key][] = ['customer' => $x->customer_id, 'name' => $x->name, 'day' => $x->data_date, 'value' => (float) $x->v, 'lines' => (int) $x->lines];
        }
        // closing sales on earlier days this month (latest sales report each day)
        $lastSnap = DB::table('snapshots')->where('data_date', 'like', $month.'%')->where('data_date', '<', $day)
            ->groupBy('data_date')->selectRaw('max(id) id, data_date')->pluck('data_date', 'id')->all();
        foreach (DB::table('rep_snapshots')->whereIn('snapshot_id', array_keys($lastSnap))->get() as $x) {
            $d = $lastSnap[$x->snapshot_id];
            $sub = AppSettings::subregionOf($s, $x->rep_key, $x->subregion);
            $h['month_sales'][$x->rep_key][$d] = (float) $x->sales;
            if (in_array($sub, $subs, true) && (int) $x->actual_visits > 0) {
                $h['ranks'][$d][$x->rep_key] = (float) $x->sales;
            }
        }
        foreach ($h['ranks'] as $d => $list) {
            arsort($list);
            $h['ranks'][$d] = array_flip(array_keys($list));
        }
        foreach (self::memo("tp|$month|$day", fn () => DB::table('order_lines')->where('data_date', 'like', $month.'%')->where('data_date', '<', $day)
            ->whereIn('category', ['TOILET PAPER', 'SERVIETTES'])->groupBy('rep_key', 'data_date')
            ->selectRaw('rep_key, data_date, sum(cases) c')->get()) as $x) {
            $h['month_tp'][$x->rep_key][$x->data_date] = (float) $x->c;
        }
        // categories sold in the last 7 days before today
        foreach (self::memo("cats|$from7|$day", fn () => DB::table('order_lines')->where('data_date', '>=', $from7)->where('data_date', '<', $day)
            ->groupBy('rep_key', 'category')->selectRaw('rep_key, category, sum(value) v')->get()) as $x) {
            $h['cats'][$x->rep_key][$x->category] = (float) $x->v;
        }
        // top outlets in the 4 weeks before this week, and who bought this week
        $from28 = date('Y-m-d', strtotime("$mon -28 day"));
        foreach (self::memo("top|$from28|$mon", fn () => DB::table('order_lines')->where('data_date', '>=', $from28)->where('data_date', '<', $mon)
            ->groupBy('rep_key', 'customer_id')->selectRaw('rep_key, customer_id, max(customer_name) name, sum(value) v')->get()) as $x) {
            $h['top_before'][$x->rep_key][$x->customer_id] = ['name' => $x->name, 'value' => (float) $x->v];
        }
        foreach ($h['top_before'] as $k => $list) {
            uasort($list, fn ($a, $b) => $b['value'] <=> $a['value']);
            $h['top_before'][$k] = array_slice($list, 0, 10, true);
        }
        $weekday = strtoupper(date('D', strtotime($day)));
        foreach (DB::table('route_plan')->where('visit_day', $weekday)->get() as $x) {
            $h['routes'][$x->rep_key][] = $x->route;
        }
        foreach (DB::table('issues')->whereNotIn('status', ['Resolved'])->where('data_date', '<', $day)
            ->whereNotIn('issue_type', ['Not active', 'Off-route request'])->orderBy('data_date')->get() as $x) {
            $h['issues'][Ingest::key($x->rep)] ??= ['day' => $x->data_date, 'type' => $x->issue_type, 'detail' => $x->detail];
        }
        // coaching answers from the last 5 selling days, for "you said this before" questions
        $prior = array_slice(array_values(array_filter(Metrics::availableDays(), fn ($d) => $d < $day)), 0, 5);
        foreach (DB::table('coaching_answers')->whereIn('data_date', $prior)->orderBy('data_date')->get() as $x) {
            $h['answers'][$x->rep_key][] = ['day' => $x->data_date, 'question' => $x->question, 'answer' => $x->answer];
        }
        $h['prior_days'] = $prior;

        return $h;
    }

    private static function hm(?string $t): ?int
    {
        if (! $t) {
            return null;
        }
        $t = strlen($t) > 8 ? substr($t, 11, 5) : substr($t, 0, 5);

        return Ingest::toMin($t);
    }

    private static function clockMin(int $m): string
    {
        return Metrics::clock(sprintf('%02d:%02d', intdiv($m, 60), $m % 60));
    }

    /** "7 hours 55 mins 12 secs" -> 475 */
    private static function workMins(?string $w): ?int
    {
        if (! $w) {
            return null;
        }
        $h = preg_match('/(\d+)\s*hour/', $w, $m1) ? (int) $m1[1] : 0;
        $m = preg_match('/(\d+)\s*min/', $w, $m2) ? (int) $m2[1] : 0;

        return ($h || $m) ? $h * 60 + $m : null;
    }

    /**
     * @param array $r   the rep's row on the latest sales report (raw)
     * @param array $my  today's order lines, oldest first
     * @param array $orders the rep's orders today (time, customer, lines, value)
     * @param array $history check-ins and productive calls at each report today
     */
    public static function forRep(string $k, string $day, array $r, array $my, array $orders, array $history, array $h, float $salesToday): array
    {
        $out = [];
        $firstIn = self::hm($r['first_checkin'] ?? null);
        $lastOut = self::hm($r['last_checkout'] ?? null);
        $times = array_map(fn ($o) => Ingest::toMin($o['time']), $orders);

        // timing
        $out['first_order'] = $times ? Metrics::clock($orders[0]['time']) : null;
        $out['first_order_wait'] = $times && $firstIn !== null ? $times[0] - $firstIn : null;
        $gap = null;
        for ($i = 1; $i < count($times); $i++) {
            $g = $times[$i] - $times[$i - 1];
            if ($times[$i - 1] >= 600 && $times[$i - 1] <= 900 && $g >= 120 && (! $gap || $g > $gap['mins'])) {
                $gap = ['from' => self::clockMin($times[$i - 1]), 'to' => self::clockMin($times[$i]), 'mins' => $g];
            }
        }
        $out['mid_gap'] = $gap;
        $out['work_mins'] = self::workMins($r['working_time'] ?? null);
        $total = array_sum(array_column($orders, 'value'));
        $late = array_sum(array_map(fn ($o) => Ingest::toMin($o['time']) >= 900 ? $o['value'] : 0, $orders));
        $out['late_share'] = $total > 0 ? $late / $total : null;

        // route
        $routes = array_count_values(array_filter(array_column($my, 'route')));
        arsort($routes);
        $out['route_today'] = array_key_first($routes);
        $out['plan_routes'] = array_values(array_unique($h['routes'][$k] ?? []));
        $out['off_days'] = $h['off_days'][$k] ?? 0;
        $out['successful_visits'] = (int) ($r['successful_visits'] ?? 0);
        $out['sfa_productive'] = (int) ($r['productive_calls'] ?? 0);

        // entry habits
        $after = $lastOut !== null ? array_values(array_filter($times, fn ($t) => $t > $lastOut + 30)) : [];
        $out['after_out'] = count($after) ? ['n' => count($after), 'from' => self::clockMin($after[0]), 'to' => self::clockMin(end($after)), 'checkout' => self::clockMin($lastOut)] : null;
        $before = $firstIn !== null ? array_values(array_filter($times, fn ($t) => $t < $firstIn - 10)) : [];
        $out['before_in'] = count($before) ? ['n' => count($before), 'from' => self::clockMin($before[0]), 'checkin' => self::clockMin($firstIn)] : null;
        $batch = null;
        for ($i = 0, $j = 0; $i < count($times); $i++) {
            while ($times[$i] - $times[$j] > 15) {
                $j++;
            }
            if (! $batch || $i - $j + 1 > $batch['n']) {
                $batch = ['n' => $i - $j + 1, 'from' => self::clockMin($times[$j]), 'mins' => max(1, $times[$i] - $times[$j])];
            }
        }
        $out['batch'] = $batch && $batch['n'] >= 8 ? $batch : null;
        $byCust = [];
        foreach ($orders as $o) {
            $byCust[$o['customer']] = ($byCust[$o['customer']] ?? 0) + 1;
        }
        $dupes = array_filter($byCust, fn ($n) => $n >= 2);
        $out['dupes'] = $dupes ? ['n' => count($dupes), 'name' => array_key_first($dupes), 'orders' => reset($dupes)] : null;
        $out['valid_share'] = $my ? count(array_filter($my, fn ($l) => ($l['verification'] ?? '') === 'Valid')) / count($my) : null;

        // basket
        $out['orders'] = count($orders);
        $out['single'] = count(array_filter($orders, fn ($o) => $o['lines'] === 1));
        $out['unit_share'] = $my ? count(array_filter($my, fn ($l) => in_array(strtoupper((string) $l['uom']), self::UNIT_UOMS, true))) / count($my) : null;
        $out['lines'] = count($my);
        $cats = [];
        foreach ($my as $l) {
            $cats[$l['category']] = ($cats[$l['category']] ?? 0) + (float) $l['value'];
        }
        arsort($cats);
        $out['cats_today'] = array_keys($cats);
        $out['partner_value'] = array_sum(array_map(fn ($l) => in_array($l['brand'], self::PARTNER_BRANDS, true) ? (float) $l['value'] : 0, $my));
        $recent = $h['cats'][$k] ?? [];
        foreach ($cats as $c => $v) {
            $recent[$c] = ($recent[$c] ?? 0) + $v;
        }
        $out['recent_cats'] = $recent;

        // the first report of the day: did early visits buy?
        $firstRep = $history[1] ?? null;
        $out['early'] = $firstRep && $firstRep['check_ins'] >= 4 ? ['check_ins' => $firstRep['check_ins'], 'productive' => $firstRep['productive'], 'at' => $firstRep['label']] : null;

        // outlets over the week
        $week = $h['week'][$k] ?? [];
        foreach ($orders as $o) {
            $week[] = ['customer' => $o['customer'], 'name' => $o['customer'], 'day' => $day, 'value' => $o['value'], 'lines' => $o['lines']];
        }
        $wkDays = count(array_unique(array_column($week, 'day')));
        $wkCust = [];
        foreach ($week as $w) {
            $wkCust[$w['name']] = ($wkCust[$w['name']] ?? 0) + $w['value'];
        }
        arsort($wkCust);
        $wkTotal = array_sum($wkCust);
        $out['week_top'] = $wkDays >= 2 && $wkTotal > 0 ? ['name' => array_key_first($wkCust), 'share' => reset($wkCust) / $wkTotal, 'value' => reset($wkCust), 'days' => $wkDays] : null;
        $wkLines = array_sum(array_column($week, 'lines'));
        $wkCalls = count(array_unique(array_map(fn ($w) => $w['day'].'|'.$w['customer'], $week)));
        $out['week_lppc'] = $wkDays >= 2 && $wkCalls ? ['lppc' => $wkLines / $wkCalls, 'days' => $wkDays] : null;
        $top = $h['top_before'][$k] ?? [];
        if (count($top) >= 5) {
            $boughtIds = array_flip(array_merge(array_column($h['week'][$k] ?? [], 'customer'), array_map(fn ($l) => $l['customer_id'], $my)));
            $missing = array_values(array_map(fn ($x) => $x['name'], array_diff_key($top, $boughtIds)));
            $out['top10'] = ['of' => count($top), 'bought' => count($top) - count($missing), 'missing' => array_slice($missing, 0, 3)];
        } else {
            $out['top10'] = null;
        }

        // month so far (days loaded this month, today included)
        $ms = $h['month_sales'][$k] ?? [];
        $ms[$day] = $salesToday;
        $tp = $h['month_tp'][$k] ?? [];
        $tp[$day] = array_sum(array_map(fn ($l) => in_array($l['category'], ['TOILET PAPER', 'SERVIETTES'], true) ? (float) $l['cases'] : 0, $my));
        $out['month'] = ['days' => count($ms), 'avg_sales' => array_sum($ms) / count($ms), 'avg_tp' => array_sum($tp) / max(1, count($ms))];

        // rank at the start of the week
        $firstDay = null;
        foreach (array_keys($h['ranks']) as $d) {
            if ($d >= $h['week_start'] && isset($h['ranks'][$d][$k]) && (! $firstDay || $d < $firstDay)) {
                $firstDay = $d;
            }
        }
        $out['rank_then'] = $firstDay ? ['rank' => $h['ranks'][$firstDay][$k] + 1, 'day' => $firstDay] : null;

        $out['issue'] = $h['issues'][$k] ?? null;
        $out['answers'] = $h['answers'][$k] ?? [];
        $out['prior_days'] = $h['prior_days'] ?? [];

        return $out;
    }
}
