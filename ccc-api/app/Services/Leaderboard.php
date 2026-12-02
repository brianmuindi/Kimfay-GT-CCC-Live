<?php

namespace App\Services;

use Illuminate\Support\Facades\DB;

/**
 * Rep leaderboard for a day, week, month, quarter or year to date, against the same stretch of the previous period.
 * Each selling day counts at its closing figures (the day's latest sales report). The target is the daily target
 * (monthly value ÷ selling days) for each loaded day, leaving out days the rep was on leave and didn't work.
 * Ranking is done on the page, by whichever measure is chosen.
 */
class Leaderboard
{
    public const PERIODS = ['day', 'week', 'month', 'quarter', 'year'];

    /** [from, to, label] for the period ending on $day, and the same stretch of the previous period. */
    public static function ranges(string $period, string $day): array
    {
        $t = strtotime($day);
        $prevDay = null;
        foreach (Metrics::availableDays() as $d) {
            if ($d < $day) {
                $prevDay = $d;
                break;
            }
        }
        [$from, $label] = match ($period) {
            'day' => [$day, date('D j M', $t)],
            'week' => [date('Y-m-d', strtotime('monday this week', $t)), 'Week of '.date('j M', strtotime('monday this week', $t))],
            'month' => [date('Y-m-01', $t), date('F Y', $t)],
            'quarter' => [date('Y', $t).'-'.str_pad((string) (intdiv((int) date('n', $t) - 1, 3) * 3 + 1), 2, '0', STR_PAD_LEFT).'-01', 'Q'.(intdiv((int) date('n', $t) - 1, 3) + 1).' '.date('Y', $t)],
            'year' => [date('Y-01-01', $t), date('Y', $t)],
        };
        $shift = ['week' => '-1 week', 'month' => '-1 month', 'quarter' => '-3 months', 'year' => '-1 year'];
        $prev = $period === 'day'
            ? ($prevDay ? [$prevDay, $prevDay, date('D j M', strtotime($prevDay))] : null)
            : [date('Y-m-d', strtotime("$from {$shift[$period]}")), date('Y-m-d', strtotime("$day {$shift[$period]}")), 'same stretch of the previous '.$period];

        return [[$from, $day, $label], $prev];
    }

    /** Per-rep totals for loaded days in [from, to], limited to $subs. */
    public static function totals(array $s, string $from, string $to, array $subs): array
    {
        $days = array_values(array_filter(Metrics::availableDays(), fn ($d) => $d >= $from && $d <= $to));
        if (! $days) {
            return ['days' => 0, 'rows' => []];
        }
        // the closing sales report of each day
        $last = DB::table('snapshots')->whereIn('data_date', $days)->groupBy('data_date')->selectRaw('max(id) id, data_date')->pluck('data_date', 'id')->all();
        $snap = DB::table('rep_snapshots')->whereIn('snapshot_id', array_keys($last))->get();
        // orders: lines and outlets that bought, per rep per day
        $ord = [];
        foreach (DB::table('order_lines')->whereIn('data_date', $days)->groupBy('rep_key', 'data_date')
            ->selectRaw('rep_key, data_date, count(*) lines, count(distinct customer_id) outlets')->get() as $x) {
            $ord[$x->rep_key][$x->data_date] = [(int) $x->lines, (int) $x->outlets];
        }
        // targets per month, with covers (a rep working another's target)
        $cover = [];
        foreach ($s['target_cover'] as $k => $v) {
            $cover[strtoupper($k)] = strtoupper($v);
        }
        $tg = [];
        foreach (DB::table('targets')->where('metric', 'value')->whereIn('month', array_unique(array_map(fn ($d) => substr($d, 0, 7), $days)))->get() as $x) {
            $tg[$x->month][$x->rep_key] = (float) $x->value;
        }
        $sdays = [];
        // leave (approved or pending) and exits, so days off don't count against the target
        $leave = [];
        foreach (DB::table('leave_requests')->whereNotIn('status', ['Rejected', 'Declined', 'Cancelled', 'Canceled'])->get() as $l) {
            $a = $l->status === 'Approved' ? ($l->approved_start ?: $l->request_start) : $l->request_start;
            $b = $l->status === 'Approved' ? ($l->approved_end ?: $l->request_end) : $l->request_end;
            if ($a) {
                $leave[$l->rep_key][] = [$a, $b ?: $a];
            }
        }
        $exits = DB::table('rep_exits')->pluck('left_on', 'rep_key')->all();
        $onLeave = function (string $k, string $d) use ($leave) {
            foreach ($leave[$k] ?? [] as [$a, $b]) {
                if ($a <= $d && $d <= $b) {
                    return true;
                }
            }

            return false;
        };

        $rows = [];
        foreach ($snap as $x) {
            $d = $last[$x->snapshot_id];
            $k = $x->rep_key;
            $sub = AppSettings::subregionOf($s, $k, $x->subregion);
            if (! in_array($sub, $subs, true) || (isset($exits[$k]) && $exits[$k] <= $d)) {
                continue;
            }
            $actual = (int) $x->actual_visits;
            [$lines, $outlets] = $ord[$k][$d] ?? [0, 0];
            $prod = max((int) $x->productive_calls, $outlets);
            $m = substr($d, 0, 7);
            $sdays[$m] ??= AppSettings::sellingDays($s, $m);
            $dayTarget = (($tg[$m][$cover[$k] ?? $k] ?? 0) / $sdays[$m]);
            if ($actual === 0 && $onLeave($k, $d)) {
                $dayTarget = 0.0;
            }
            $r = &$rows[$k];
            $r ??= ['key' => $k, 'rep' => $x->rep, 'subregion' => $sub, 'region' => AppSettings::regionOf($s, $sub), 'sales' => 0.0, 'target' => 0.0,
                'planned' => 0, 'visits' => 0, 'productive' => 0, 'lines' => 0, 'orders' => 0, 'days_worked' => 0, 'days' => 0];
            $r['subregion'] = $sub;
            $r['region'] = AppSettings::regionOf($s, $sub);
            $r['sales'] += (float) $x->sales;
            $r['target'] += $dayTarget;
            $r['planned'] += (int) $x->planned_visits;
            $r['visits'] += $actual;
            $r['productive'] += min($prod, $actual ?: $prod);
            $r['lines'] += $lines;
            $r['orders'] += $outlets;
            $r['days_worked'] += $actual > 0 ? 1 : 0;
            $r['days']++;
            unset($r);
        }
        foreach ($rows as &$r) {
            $r['sales'] = round($r['sales'], 2);
            $r['target'] = round($r['target'], 2);
            $r['achievement'] = $r['target'] > 0 ? $r['sales'] / $r['target'] : null;
            $r['lppc'] = $r['orders'] ? $r['lines'] / $r['orders'] : null;
            $r['productivity'] = $r['visits'] ? min($r['productive'], $r['visits']) / $r['visits'] : null;
            $r['coverage'] = $r['planned'] ? $r['visits'] / $r['planned'] : null;
            // out of every selling day loaded in the period, not just the days the rep was in the reports;
            // rates (productivity, LPPC, coverage, % of target) are ranked only for reps who worked at least half of them
            $r['days'] = count($days);
            $r['eligible'] = $r['days_worked'] >= max(1, (int) ceil(count($days) / 2));
        }
        unset($r);

        return ['days' => count($days), 'rows' => array_values(array_filter($rows, fn ($r) => $r['days_worked'] > 0))];
    }

    public static function build(array $s, string $period, string $day, array $subs): array
    {
        [[$from, $to, $label], $prev] = self::ranges($period, $day);
        $now = self::totals($s, $from, $to, $subs);
        $before = $prev ? self::totals($s, $prev[0], $prev[1], $subs) : ['days' => 0, 'rows' => []];
        $first = min(Metrics::availableDays() ?: [$day]);

        return [
            'period' => $period, 'label' => $label, 'from' => $from, 'to' => $to, 'days_loaded' => $now['days'],
            'data_from' => $first, 'partial' => $from < $first,
            'prev' => $prev ? ['from' => $prev[0], 'to' => $prev[1], 'label' => $prev[2], 'days_loaded' => $before['days']] : null,
            'rows' => $now['rows'],
            'prev_rows' => array_map(fn ($r) => array_intersect_key($r, array_flip(['key', 'sales', 'achievement', 'lppc', 'productivity', 'coverage', 'visits', 'orders', 'eligible'])), $before['rows']),
        ];
    }
}
