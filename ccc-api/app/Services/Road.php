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
        // the baseline: unique outlets that bought at least once in the baseline months (admins set them; Oct–Nov 2026 to start)
        [$bFrom, $bTo] = self::baselineMonths($cfg, $lastFullMonth ?? $month);
        $baseline = (int) DB::table('order_lines')->whereBetween('data_date', [$bFrom.'-01', $bTo.'-31'])->distinct()->count('customer_id');
        $baseLabel = self::rangeLabel($bFrom, $bTo);

        // by region, this month and last full month: an outlet counts in the region of the rep who sold to it
        // same mapping as the per-rep goals: the rep's latest sales-report subregion, else the order line's
        $snapSub = DB::table('rep_snapshots')->whereIn('snapshot_id', DB::table('snapshots')->orderByDesc('id')->limit(40)->pluck('id'))
            ->orderBy('snapshot_id')->pluck('subregion', 'rep_key')->all();
        $regionOf = function (string $repKey, string $sub) use ($s, $snapSub) {
            return AppSettings::regionOf($s, AppSettings::subregionOf($s, $repKey, (string) ($snapSub[$repKey] ?? $sub)));
        };
        $byRegion = [];
        foreach (['current' => [$month.'-01', $month.'-31'], 'last' => [$bFrom.'-01', $bTo.'-31']] as $slot => [$a, $b]) {
            $seen = [];
            foreach (DB::table('order_lines')->whereBetween('data_date', [$a, $b])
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

        // straight line from the baseline to the goal: four milestones, quarterly where the span allows
        $from = $bTo;
        $span = max(1, self::monthsBetween($from, $goalMonth));
        $perMonth = (int) ceil(max(0, $goal - $baseline) / $span);
        $milestones = [];
        $steps = min(4, $span);
        for ($i = 1; $i <= $steps; $i++) {
            $k = (int) round($span * $i / $steps);
            $m = date('Y-m', strtotime("$from-01 +$k month"));
            $milestones[] = ['month' => $m, 'label' => date('M y', strtotime("$m-01")), 'goal' => (int) round($baseline + ($goal - $baseline) * $k / $span)];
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
            'baseline' => $baseline, 'baseline_label' => $baseLabel, 'baseline_from' => $bFrom, 'baseline_to' => $bTo,
            'share' => $baseline / $goal, 'per_month' => $perMonth, 'months_left' => $span, 'gap' => max(0, $goal - $baseline),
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
        // 'last' = the rep's baseline: unique outlets they sold to in the baseline months
        [$bFrom, $bTo] = self::baselineMonths($s['mygt']['road'] ?? [], $lastFullMonth ?? $month);
        $last = $count($bFrom.'-01', $bTo.'-31');
        $recent = $lastFullMonth ? $count($lastFullMonth.'-01', $lastFullMonth.'-31') : collect();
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
                'last' => (int) ($last[$k]->n ?? 0), 'current' => (int) ($cur[$k]->n ?? 0), 'recent' => (int) ($recent[$k]->n ?? 0),
            ];
        }

        return $out;
    }

    /**
     * Rep-first goals. Every rep starts from the outlets they served last full month, times a growth factor:
     * the national goal ÷ all reps' outlets served, so the reps' goals add up to the national goal. Admins can set a
     * region's own growth factor in Settings (mygt.road.growth) to push it harder or easier. A region's goal is the sum
     * of its reps' goals. A rep with no outlets last month (new) has no goal yet.
     *
     * @return array{factor: float|null, reps: array, regions: array<string, array{factor: float|null, goal: int, last: int, reps: int}>, total: int}
     */
    public static function goals(array $s, array $reps): array
    {
        $cfg = $s['mygt']['road'] ?? [];
        $goal = max(1, (int) ($cfg['goal'] ?? 30000));
        $growth = array_filter((array) ($cfg['growth'] ?? []), fn ($v) => is_numeric($v) && (float) $v > 0);
        $legacy = array_filter((array) ($cfg['regions'] ?? []), fn ($v) => is_numeric($v) && (float) $v > 0);
        // reps who have left get no goal; their outlets' share goes to everyone else through the factor
        $left = array_flip(DB::table('rep_exits')->where('left_on', '<=', date('Y-m-d'))->pluck('rep_key')->all());
        // and so do reps who sold in the baseline but nothing last full month or this month (left, moved or replaced)
        $reps = array_filter($reps, fn ($r) => ! isset($left[$r['key']]) && (($r['recent'] ?? 1) > 0 || $r['current'] > 0));
        $tot = array_sum(array_column($reps, 'last'));
        $base = $tot > 0 ? $goal / $tot : null;
        $last = [];
        foreach ($reps as $r) {
            $last[$r['region']] = ($last[$r['region']] ?? 0) + $r['last'];
        }
        $factorOf = function (string $region) use ($growth, $legacy, $last, $base) {
            if (isset($growth[$region])) {
                return (float) $growth[$region];
            }
            // an older region goal from Settings still counts, as that region's factor
            if (isset($legacy[$region]) && ($last[$region] ?? 0) > 0) {
                return (float) $legacy[$region] / $last[$region];
            }

            return $base;
        };
        // what a rep can realistically serve: the outlets on their own routes (each route counted once), plus the
        // stretch admins allow for outlets added to existing routes. A rep already beyond their plan keeps what they serve.
        $stretch = max(0, (float) ($cfg['route_stretch'] ?? 0.2));
        // no rep, in any region, gets a goal below this: a rep whose routes hold fewer has to add outlets to them
        $floor = max(0, (int) ($cfg['rep_min'] ?? 250));
        // and none above this: what a rep can't take goes to others in the region, then to new routes and DSRs
        $ceiling = max($floor, (int) ($cfg['rep_max'] ?? 400));
        $universe = [];
        foreach (DB::table('route_plan')->groupBy('rep_key', 'route')->selectRaw('rep_key, max(outlets) n')->get() as $x) {
            $universe[$x->rep_key] = ($universe[$x->rep_key] ?? 0) + (int) $x->n;
        }
        foreach ($reps as &$r) {
            $f = $factorOf($r['region']);
            $r['factor'] = $f;
            $r['route'] = $universe[$r['key']] ?? null;
            $routeCap = $r['route'] !== null ? max($r['last'], (int) round($r['route'] * (1 + $stretch))) : $r['last'];
            $r['raw'] = $f !== null && $r['last'] > 0 ? $r['last'] * $f : 0.0;
            $fair = (int) min($routeCap, round($r['raw']));
            $r['cap'] = min($ceiling, max($floor, $routeCap));
            $r['goal'] = $f !== null ? min($r['cap'], max($floor, $fair)) : null;
            $r['at_max'] = $r['goal'] !== null && $r['goal'] === $ceiling;
            // raised to the minimum: their routes (or their share) come to less, so they need outlets added
            $r['floored'] = $r['goal'] !== null && $fair < $floor;
        }
        unset($r);
        // balance inside each region: what a capped rep can't hold goes to reps there with room on their routes,
        // up to their own cap; whatever still doesn't fit is the region's share for new routes and DSRs
        $byRegion = [];
        foreach ($reps as $k => $r) {
            $byRegion[$r['region']][] = $k;
        }
        $regions = [];
        foreach ($byRegion as $name => $ks) {
            $want = (int) round(array_sum(array_map(fn ($k) => $reps[$k]['raw'], $ks)));
            for ($pass = 0; $pass < 6; $pass++) {
                $left = $want - array_sum(array_map(fn ($k) => $reps[$k]['goal'] ?? 0, $ks));
                $room = array_filter($ks, fn ($k) => $reps[$k]['goal'] !== null && $reps[$k]['goal'] < $reps[$k]['cap']);
                $space = array_sum(array_map(fn ($k) => $reps[$k]['cap'] - $reps[$k]['goal'], $room));
                if ($left <= 0 || $space <= 0) {
                    break;
                }
                foreach ($room as $k) {
                    $add = (int) floor(min($left, $space) * ($reps[$k]['cap'] - $reps[$k]['goal']) / $space);
                    $reps[$k]['goal'] = min($reps[$k]['cap'], $reps[$k]['goal'] + $add);
                }
                if ($left < count($room)) {
                    break;
                }
            }
            $repsGoal = array_sum(array_map(fn ($k) => $reps[$k]['goal'] ?? 0, $ks));
            $regions[$name] = ['factor' => $factorOf($name), 'goal' => max($want, $repsGoal), 'reps_goal' => $repsGoal, 'new_routes' => max(0, $want - $repsGoal),
                'last' => array_sum(array_map(fn ($k) => $reps[$k]['last'], $ks)), 'route' => array_sum(array_map(fn ($k) => $reps[$k]['route'] ?? 0, $ks)),
                'reps' => count($ks), 'custom' => isset($growth[$name])];
        }
        foreach ($reps as &$r) {
            unset($r['raw']);
        }
        unset($r);
        $caps = array_values(array_filter(array_column($reps, 'cap')));
        sort($caps);
        $typical = $caps ? $caps[intdiv(count($caps), 2)] : null;
        $newRoutes = array_sum(array_column($regions, 'new_routes'));

        return ['factor' => $base, 'reps' => $reps, 'regions' => $regions, 'total' => array_sum(array_column($regions, 'goal')),
            'reps_total' => array_sum(array_column($regions, 'reps_goal')), 'new_routes' => $newRoutes, 'stretch' => $stretch, 'floor' => $floor, 'ceiling' => $ceiling,
            'typical_cap' => $typical, 'new_reps' => $typical ? (int) ceil($newRoutes / $typical) : null];
    }

    /**
     * The Road to 30K for one person's part of the business. Goals start from each rep (see goals());
     * inside a region the goal is shared out to subregions and reps by their share of the region's outlets served
     * last full month, so the reps' goals add up to the region's. A region with no goal gives no goals below it.
     *  - DSR: their own goal; ASM / RSM: their area and each rep; NSM, viewer and admin: the regions.
     */
    public static function scoped(array $s, array $national, array $reps, \App\Models\User $u): array
    {
        $months = max(1, (int) $national['months_left']);
        $plan = self::goals($s, $reps);
        $reps = $plan['reps'];
        $regionGoal = fn (string $region) => ($plan['regions'][$region]['goal'] ?? 0) ?: null;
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
                'context' => $pack($me['region'], 'region', $regionReps, $regionGoal($me['region'])),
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

    /** The baseline months ['Y-m', 'Y-m'] from Settings, else the last full month alone. */
    public static function baselineMonths(array $cfg, string $fallback): array
    {
        $ok = fn ($m) => is_string($m) && preg_match('/^\d{4}-\d{2}$/', $m);
        $a = $ok($cfg['baseline_from'] ?? null) ? $cfg['baseline_from'] : $fallback;
        $b = $ok($cfg['baseline_to'] ?? null) ? $cfg['baseline_to'] : $a;

        return $a <= $b ? [$a, $b] : [$b, $a];
    }

    private static function rangeLabel(string $a, string $b): string
    {
        if ($a === $b) {
            return date('F Y', strtotime("$a-01"));
        }

        return substr($a, 0, 4) === substr($b, 0, 4)
            ? date('M', strtotime("$a-01")).'–'.date('M Y', strtotime("$b-01"))
            : date('M Y', strtotime("$a-01")).'–'.date('M Y', strtotime("$b-01"));
    }

    private static function monthsBetween(string $a, string $b): int
    {
        [$ya, $ma] = array_map('intval', explode('-', $a));
        [$yb, $mb] = array_map('intval', explode('-', $b));

        return ($yb - $ya) * 12 + ($mb - $ma);
    }
}
