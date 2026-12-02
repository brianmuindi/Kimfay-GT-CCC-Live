<?php

namespace App\Services;

use Illuminate\Support\Facades\DB;

/**
 * Road to 30K: outlets served (bought at least once) per month, nationwide and by region, against the goal admins set
 * in Settings (mygt.road). Milestones run in a straight line from the last full month to the goal month.
 */
class Road
{
    public static function build(array $s, string $day): array
    {
        $cfg = ($s['mygt']['road'] ?? []) + ['title' => 'Road to 30K', 'goal' => 30000, 'goal_month' => '2027-12', 'regions' => [], 'mapped_outlets' => null, 'new_routes_outlets' => null];
        $goal = max(1, (int) $cfg['goal']);
        $goalMonth = preg_match('/^\d{4}-\d{2}$/', (string) $cfg['goal_month']) ? $cfg['goal_month'] : date('Y-12', strtotime('+1 year', strtotime($day)));
        $month = substr($day, 0, 7);

        // distinct outlets that bought, per month
        $months = DB::table('order_lines')->selectRaw('substr(data_date, 1, 7) m, count(distinct customer_id) n')->groupBy('m')->orderBy('m')->pluck('n', 'm')->all();
        $months = array_map('intval', $months);
        $current = $months[$month] ?? 0;
        $full = array_filter($months, fn ($m) => $m < $month, ARRAY_FILTER_USE_KEY);
        $lastFullMonth = $full ? array_key_last($full) : null;
        $lastFull = $lastFullMonth ? $full[$lastFullMonth] : $current;

        // by region, this month and last full month: an outlet counts in the region of the rep who sold to it
        // same mapping as the per-rep goals: the rep's latest sales-report subregion, else the order line's
        $snapSub = DB::table('rep_snapshots')->whereIn('snapshot_id', DB::table('snapshots')->orderByDesc('id')->limit(40)->pluck('id'))
            ->orderBy('snapshot_id')->pluck('subregion', 'rep_key')->all();
        $regionOf = function (string $repKey, string $sub) use ($s, $snapSub) {
            return AppSettings::regionOf($s, AppSettings::subregionOf($s, $repKey, (string) ($snapSub[$repKey] ?? $sub)));
        };
        $byRegion = [];
        foreach ([$month => 'current', $lastFullMonth => 'last'] as $m => $slot) {
            if (! $m) {
                continue;
            }
            $seen = [];
            foreach (DB::table('order_lines')->whereBetween('data_date', [$m.'-01', $m.'-31'])
                ->select('customer_id', 'rep_key', 'subregion')->distinct()->get() as $l) {
                $r = $regionOf((string) $l->rep_key, (string) $l->subregion);
                if (! isset($seen[$r][$l->customer_id])) {
                    $seen[$r][$l->customer_id] = true;
                    $byRegion[$r][$slot] = ($byRegion[$r][$slot] ?? 0) + 1;
                }
            }
        }
        $regions = [];
        foreach (array_unique(array_merge(array_keys($byRegion), array_keys($cfg['regions'] ?? []))) as $r) {
            $g = isset($cfg['regions'][$r]) && $cfg['regions'][$r] ? (int) $cfg['regions'][$r] : null;
            $regions[] = ['region' => $r, 'current' => (int) ($byRegion[$r]['current'] ?? 0), 'last' => (int) ($byRegion[$r]['last'] ?? 0), 'goal' => $g];
        }
        usort($regions, fn ($a, $b) => $b['last'] <=> $a['last'] ?: $b['current'] <=> $a['current']);

        // straight line from the last full month to the goal: four milestones, quarterly where the span allows
        $from = $lastFullMonth ?? $month;
        $span = max(1, self::monthsBetween($from, $goalMonth));
        $perMonth = (int) ceil(max(0, $goal - $lastFull) / $span);
        $milestones = [];
        $steps = min(4, $span);
        for ($i = 1; $i <= $steps; $i++) {
            $k = (int) round($span * $i / $steps);
            $m = date('Y-m', strtotime("$from-01 +$k month"));
            $milestones[] = ['month' => $m, 'label' => date('M y', strtotime("$m-01")), 'goal' => (int) round($lastFull + ($goal - $lastFull) * $k / $span)];
        }
        $actuals = [];
        foreach (array_slice($months, -3, 3, true) as $m => $n) {
            $actuals[] = ['month' => $m, 'label' => date('M', strtotime("$m-01")), 'value' => $n, 'partial' => $m === $month];
        }

        // levers: last month's buyers not back yet this month (a fact), plus admin estimates
        $winBack = 0;
        if ($lastFullMonth) {
            $ids = fn (string $a, string $b) => array_flip(DB::table('order_lines')->whereBetween('data_date', [$a, $b])->distinct()->pluck('customer_id')->map(fn ($v) => (string) $v)->all());
            $winBack = count(array_diff_key($ids($lastFullMonth.'-01', $lastFullMonth.'-31'), $ids($month.'-01', $day)));
        }

        return [
            'title' => (string) $cfg['title'], 'goal' => $goal, 'goal_month' => $goalMonth, 'goal_label' => date('M Y', strtotime("$goalMonth-01")),
            'month' => $month, 'month_label' => date('F Y', strtotime("$month-01")), 'current' => $current,
            'last_full_month' => $lastFullMonth, 'last_full_label' => $lastFullMonth ? date('F Y', strtotime("$lastFullMonth-01")) : null, 'last_full' => $lastFull,
            'share' => $lastFull / $goal, 'per_month' => $perMonth, 'months_left' => $span, 'gap' => max(0, $goal - $lastFull),
            'actuals' => $actuals, 'milestones' => $milestones,
            'levers' => [
                ['key' => 'win_back', 'label' => "Win back last month's buyers", 'sub' => $lastFullMonth ? 'Bought in '.date('F', strtotime("$lastFullMonth-01")).', not yet this month' : 'Needs a full month of orders', 'value' => $winBack],
                ['key' => 'mapped', 'label' => 'Add mapped outlets to routes', 'sub' => 'Known outlets on no DSR route', 'value' => $cfg['mapped_outlets'] !== null && $cfg['mapped_outlets'] !== '' ? (int) $cfg['mapped_outlets'] : null],
                ['key' => 'new_routes', 'label' => 'New routes & DSRs', 'sub' => 'Uncovered areas and towns', 'value' => $cfg['new_routes_outlets'] !== null && $cfg['new_routes_outlets'] !== '' ? (int) $cfg['new_routes_outlets'] : null],
            ],
            'regions' => $regions,
            'history_from' => array_key_first($months),
        ];
    }

    /**
     * Outlets served per rep, last full month and this month so far, with each rep's subregion and region.
     * Cached by the caller. An outlet that bought from two reps counts for each of them.
     */
    public static function perRep(array $s, string $day, ?string $lastFullMonth): array
    {
        $month = substr($day, 0, 7);
        $count = fn (string $a, string $b) => DB::table('order_lines')->whereBetween('data_date', [$a, $b])
            ->groupBy('rep_key')->selectRaw('rep_key, count(distinct customer_id) n, max(subregion) sub, max(rep) rep')->get()->keyBy('rep_key');
        $last = $lastFullMonth ? $count($lastFullMonth.'-01', $lastFullMonth.'-31') : collect();
        $cur = $count($month.'-01', $day);
        // the rep's latest sales-report subregion is the most reliable; order lines are the fallback
        $snapSub = DB::table('rep_snapshots')->whereIn('snapshot_id', DB::table('snapshots')->orderByDesc('id')->limit(40)->pluck('id'))
            ->orderBy('snapshot_id')->get(['rep_key', 'rep', 'subregion'])->keyBy('rep_key');
        $out = [];
        foreach (array_unique(array_merge($last->keys()->all(), $cur->keys()->all())) as $k) {
            $raw = $snapSub[$k]->subregion ?? ($last[$k]->sub ?? $cur[$k]->sub ?? '');
            $sub = AppSettings::subregionOf($s, (string) $k, (string) $raw);
            $out[$k] = [
                'key' => (string) $k, 'rep' => $snapSub[$k]->rep ?? ($last[$k]->rep ?? $cur[$k]->rep ?? $k),
                'subregion' => $sub, 'region' => AppSettings::regionOf($s, $sub),
                'last' => (int) ($last[$k]->n ?? 0), 'current' => (int) ($cur[$k]->n ?? 0),
            ];
        }

        return $out;
    }

    /**
     * The Road to 30K for one person's part of the business. Admins set each region's monthly goal (Settings);
     * inside a region the goal is shared out to subregions and reps by their share of the region's outlets served
     * last full month, so the reps' goals add up to the region's. A region with no goal gives no goals below it.
     *  - DSR: their own goal; ASM / RSM: their area and each rep; NSM, viewer and admin: the regions.
     */
    public static function scoped(array $s, array $national, array $reps, \App\Models\User $u): array
    {
        $goals = $s['mygt']['road']['regions'] ?? [];
        $months = max(1, (int) $national['months_left']);
        // reps' share of their region, last full month
        $regionSum = [];
        foreach ($reps as $r) {
            $regionSum[$r['region']] = ($regionSum[$r['region']] ?? 0) + $r['last'];
        }
        foreach ($reps as &$r) {
            $g = isset($goals[$r['region']]) && $goals[$r['region']] ? (float) $goals[$r['region']] : null;
            $r['goal'] = $g !== null && ($regionSum[$r['region']] ?? 0) > 0 ? (int) round($g * $r['last'] / $regionSum[$r['region']]) : null;
        }
        unset($r);
        $pack = function (string $title, string $level, array $rs, ?int $goalOverride = null) use ($months) {
            $last = array_sum(array_column($rs, 'last'));
            $cur = array_sum(array_column($rs, 'current'));
            $withGoal = array_filter($rs, fn ($r) => $r['goal'] !== null);
            $goal = $goalOverride ?? ($withGoal ? array_sum(array_column($withGoal, 'goal')) : null);

            return [
                'level' => $level, 'title' => $title, 'last' => $last, 'current' => $cur, 'goal' => $goal,
                'share' => $goal ? $last / $goal : null,
                'per_month' => $goal ? (int) ceil(max(0, $goal - $last) / $months) : null,
                'reps_without_history' => count(array_filter($rs, fn ($r) => $r['last'] === 0)),
            ];
        };
        $rowsOf = fn (array $rs) => array_values(array_map(fn ($r) => $r + [
            'share' => $r['goal'] ? $r['last'] / $r['goal'] : null,
            'per_month' => $r['goal'] ? (int) ceil(max(0, $r['goal'] - $r['last']) / $months) : null,
        ], $rs));

        if ($u->role === 'dsr') {
            $me = $reps[$u->rep_key] ?? null;
            if (! $me) {
                return ['level' => 'rep', 'title' => 'You', 'missing' => true];
            }
            $regionReps = array_filter($reps, fn ($r) => $r['region'] === $me['region']);

            return $pack('Your outlets', 'rep', [$me]) + [
                'rep' => $rowsOf([$me])[0],
                'context' => $pack($me['region'], 'region', $regionReps, isset($goals[$me['region']]) && $goals[$me['region']] ? (int) $goals[$me['region']] : null),
            ];
        }
        $scope = Scope::for($u, $s);
        if ($scope->subregions === null) {
            return ['level' => 'national'];
        }
        $mine = array_filter($reps, fn ($r) => $scope->allows($r['subregion']));
        $subs = [];
        foreach ($mine as $r) {
            $subs[$r['subregion']][] = $r;
        }
        ksort($subs);
        $title = $u->role === 'rsm' ? implode(' · ', $u->regions ?? []) : implode(' · ', array_keys($subs));
        $repRows = $rowsOf($mine);
        usort($repRows, fn ($a, $b) => ($a['share'] ?? 9) <=> ($b['share'] ?? 9) ?: strcmp($a['rep'], $b['rep']));

        return $pack($title ?: 'Your area', $u->role === 'rsm' ? 'region' : 'area', $mine) + [
            'subregions' => array_values(array_map(fn ($name, $rs) => ['name' => $name] + $pack($name, 'area', $rs), array_keys($subs), $subs)),
            'reps' => $repRows,
        ];
    }

    private static function monthsBetween(string $a, string $b): int
    {
        [$ya, $ma] = array_map('intval', explode('-', $a));
        [$yb, $mb] = array_map('intval', explode('-', $b));

        return ($yb - $ya) * 12 + ($mb - $ma);
    }
}
