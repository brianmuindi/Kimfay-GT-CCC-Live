<?php

namespace App\Services;

use Illuminate\Support\Facades\DB;

/**
 * Key outlets (80/20), per rep: each rep's outlets ranked by what the rep sold there over the last 28 days,
 * until they make 80% of that rep's sales. An area (subregion, region, all) is every rep's key outlets together.
 *
 * For each key outlet:
 *  - tier (A = the outlets that make the first 50% of the rep's sales, B = the rest of the rep's 80%)
 *  - trend against the 28 days before, and eight weeks of sales
 *  - its own buying rhythm (median days between orders) and whether the next order is due, missed or on track
 *  - what it buys, the core lines it doesn't, and what those lines are worth at similar outlets (range upside)
 *  - the rep it is attached to, and any duplicate customer IDs for the same shop
 * Around that: how concentrated sales are (Pareto curve), segments, key outlets lost since the last period,
 * and a task list per rep.
 */
class KeyOutlets
{
    private const WINDOW_DAYS = 28;

    private const HISTORY_DAYS = 91;

    private const WEEKS = 8;

    private const SHARE = 0.8;

    private const TIER_A = 0.5;

    /** Categories every key outlet should carry: the gaps are what to offer. */
    private const CORE = ['TOILET PAPER', 'SERVIETTES', 'ALUMINIUM FOIL', 'CLING FILM'];

    private const DAYS = ['MON' => 'Mon', 'TUE' => 'Tue', 'WED' => 'Wed', 'THU' => 'Thu', 'FRI' => 'Fri', 'SAT' => 'Sat', 'SUN' => 'Sun'];

    private static function title(?string $s): string
    {
        return ucwords(strtolower(trim((string) $s)));
    }

    /** Days between expected purchases from the route name: "WK1-3" runs every other week, "WK2" once a month, otherwise weekly. */
    private static function cycle(string $route): array
    {
        if (preg_match('/WK\s*([1-4](?:\s*[-,]\s*[1-4])*)/i', $route, $m)) {
            $weeks = array_unique(preg_split('/\s*[-,]\s*/', $m[1]));
            $n = count($weeks);

            return [$n >= 4 ? 7 : ($n >= 2 ? 14 : 28), $n >= 4 ? 'every week' : 'weeks '.implode(' & ', $weeks).' of the month'];
        }

        return [7, 'every week'];
    }

    private static function median(array $v): float
    {
        sort($v);
        $n = count($v);

        return $n ? ($n % 2 ? $v[intdiv($n, 2)] : ($v[$n / 2 - 1] + $v[$n / 2]) / 2) : 0.0;
    }

    private static function daysBetween(string $a, string $b): int
    {
        return (int) round((strtotime($b) - strtotime($a)) / 86400);
    }

    /**
     * Each rep's own 80/20 from per-rep sales ($field = 'reps' for the last 28 days, 'prev_reps' for the 28 before):
     * the rep's outlets ranked by what the rep sold there, until they make SHARE of the rep's sales.
     * Returns [outlet id => [rep key => rank, sales, share, cum, tier]].
     */
    private static function perRep(array $out, string $field): array
    {
        $books = [];
        foreach ($out as $id => $o) {
            foreach ($o[$field] ?? [] as $rk => $v) {
                if ($v > 0) {
                    $books[$rk][$id] = $v;
                }
            }
        }
        $key = [];
        foreach ($books as $rk => $book) {
            arsort($book);
            $tot = array_sum($book);
            $cum = 0.0;
            $rank = 0;
            foreach ($book as $id => $v) {
                if ($cum / $tot >= self::SHARE) {
                    break;
                }
                $before = $cum;
                $cum += $v;
                $rank++;
                $key[$id][$rk] = ['rank' => $rank, 'sales' => $v, 'share' => $v / $tot, 'cum' => $cum / $tot, 'tier' => $before / $tot < self::TIER_A ? 'A' : 'B'];
            }
        }

        return $key;
    }

    public static function build(array $s, string $day, array $subs): array
    {
        $from = date('Y-m-d', strtotime("$day -".(self::WINDOW_DAYS - 1).' day'));
        $prevFrom = date('Y-m-d', strtotime("$from -".self::WINDOW_DAYS.' day'));
        $histFrom = date('Y-m-d', strtotime("$day -".(self::HISTORY_DAYS - 1).' day'));
        $loaded = array_values(array_filter(Metrics::availableDays(), fn ($d) => $d >= $from && $d <= $day));
        if (! $loaded || ! $subs) {
            return ['empty' => true];
        }
        $ordersFrom = (string) DB::table('order_lines')->min('data_date');
        // Compare with the 28 days before. When less history is loaded, use what there is (at least 14 days)
        // and scale it to 28 days, so the trend is a like-for-like daily rate.
        if ($ordersFrom !== '' && $ordersFrom > $prevFrom) {
            $prevFrom = $ordersFrom;
        }
        $prevDays = $prevFrom < $from ? self::daysBetween($prevFrom, $from) : 0;
        $trendReady = $prevDays >= 14;
        $prevScale = $trendReady ? self::WINDOW_DAYS / $prevDays : 0;

        // each rep's area: latest sales report they appear in
        $repSub = [];
        foreach (DB::table('rep_snapshots as r')->join('snapshots as s', 's.id', '=', 'r.snapshot_id')->where('s.data_date', '<=', $day)
            ->orderBy('s.pulled_at')->get(['r.rep_key', 'r.rep', 'r.subregion']) as $x) {
            $repSub[$x->rep_key] = ['sub' => AppSettings::subregionOf($s, $x->rep_key, $x->subregion), 'rep' => $x->rep];
        }
        $keys = array_keys(array_filter($repSub, fn ($x) => in_array($x['sub'], $subs, true)));
        if (! $keys) {
            return ['empty' => true];
        }
        $routeDay = [];
        foreach (DB::table('route_plan')->whereIn('rep_key', $keys)->get(['rep_key', 'route', 'visit_day']) as $p) {
            $routeDay[$p->rep_key.'|'.trim($p->route)] = $p->visit_day;
        }

        // one pass over ~13 weeks of orders, already summed per outlet, day, rep, route and category
        $out = [];
        $repTotal = [];
        $repPrev = [];
        $weekKey = fn (string $d) => intdiv(self::daysBetween($d, $day), 7); // 0 = the last 7 days
        $weekTotals = array_fill(0, self::WEEKS, 0.0);
        foreach (DB::table('order_lines')->whereIn('rep_key', $keys)->where('data_date', '>=', $histFrom)->where('data_date', '<=', $day)
            ->groupBy('customer_id', 'data_date', 'rep_key', 'route', 'category')
            ->selectRaw('customer_id, data_date, rep_key, route, category, max(customer_name) name, max(customer_category) ccat, max(location) loc, sum(value) v, count(*) n, count(distinct entry_id) o')
            ->get() as $l) {
            $o = &$out[$l->customer_id];
            $o ??= ['id' => (string) $l->customer_id, 'name' => '', 'ccat' => '', 'loc' => '', 'seen' => '', 'sales' => 0.0, 'prev' => 0.0,
                'days' => [], 'hist_days' => [], 'lines' => 0, 'orders' => 0, 'cats' => [], 'reps' => [], 'routes' => [], 'weeks' => array_fill(0, self::WEEKS, 0.0)];
            $v = (float) $l->v;
            if ($l->data_date >= $o['seen']) {
                [$o['seen'], $o['name']] = [$l->data_date, (string) $l->name];
                $o['ccat'] = $l->ccat ?: $o['ccat'];
                $o['loc'] = $l->loc ?: $o['loc'];
            }
            $o['hist_days'][$l->data_date] = true;
            $w = $weekKey($l->data_date);
            if ($w < self::WEEKS) {
                $o['weeks'][$w] += $v;
                $weekTotals[$w] += $v;
            }
            if ($l->data_date >= $from) {
                $o['sales'] += $v;
                $o['days'][$l->data_date] = true;
                $o['lines'] += (int) $l->n;
                $o['orders'] += (int) $l->o;
                $o['cats'][$l->category] = ($o['cats'][$l->category] ?? 0) + $v;
                $o['reps'][$l->rep_key] = ($o['reps'][$l->rep_key] ?? 0) + $v;
                $o['routes'][$l->rep_key.'|'.trim((string) $l->route)] = true;
                $repTotal[$l->rep_key] = ($repTotal[$l->rep_key] ?? 0) + $v;
            } elseif ($l->data_date >= $prevFrom) {
                $o['prev'] += $v * $prevScale;
                $repPrev[$l->rep_key] = ($repPrev[$l->rep_key] ?? 0) + $v * $prevScale;
                $o['prev_reps'][$l->rep_key] = ($o['prev_reps'][$l->rep_key] ?? 0) + $v * $prevScale;
            }
            unset($o);
        }

        $sales = array_map(fn ($o) => $o['sales'], $out);
        $total = array_sum($sales);
        $buying = count(array_filter($sales, fn ($v) => $v > 0));
        // each rep's own 80/20: their outlets ranked by what that rep sold there, until 80% of the rep's sales.
        // The area list is every rep's key outlets together, biggest first.
        $keyFor = self::perRep($out, 'reps');
        $prevKeyFor = $trendReady ? self::perRep($out, 'prev_reps') : [];
        $keyIds = array_intersect_key($sales, $keyFor);
        arsort($keyIds);
        $prevTotal = array_sum(array_map(fn ($o) => $o['prev'], $out));

        // what each core line is worth at a key outlet of the same kind that does buy it (range upside benchmark)
        $bench = [];
        foreach (array_keys($keyIds) as $id) {
            foreach (self::CORE as $c) {
                if (($out[$id]['cats'][$c] ?? 0) > 0) {
                    $bench[$out[$id]['ccat'] ?: '-'][$c][] = $out[$id]['cats'][$c];
                    $bench['*'][$c][] = $out[$id]['cats'][$c];
                }
            }
        }
        $benchMemo = [];
        $benchOf = function (string $ccat, string $c) use ($bench, &$benchMemo) {
            return $benchMemo[$ccat.'|'.$c] ??= (function () use ($bench, $ccat, $c) {
                $list = count($bench[$ccat ?: '-'][$c] ?? []) >= 5 ? $bench[$ccat ?: '-'][$c] : ($bench['*'][$c] ?? []);

                return $list ? self::median($list) : 0.0;
            })();
        };

        // duplicate customer IDs for the same shop, so a 'missed' outlet that orders under its other ID is visible
        $dupOf = [];
        $dups = DashboardCache::remember('dupout:'.md5(json_encode([$day, $subs])), fn () => DuplicateOutlets::build($s, $day, $subs));
        foreach ($dups['groups'] ?? [] as $g) {
            $ids = array_column($g['members'], 'id');
            foreach ($ids as $id) {
                $dupOf[$id] = ['ids' => array_values(array_diff($ids, [$id])), 'level' => $g['level'], 'keep' => $g['keep']];
            }
        }

        $dayTs = strtotime($day);
        $key = [];
        $rank = 0;
        foreach (array_keys($keyIds) as $id) {
            $o = $out[$id];
            $rank++;
            arsort($o['reps']);
            arsort($o['cats']);
            // the rep it is listed under: the one, among reps it is key for, who sells most there
            $kf = $keyFor[$id];
            uasort($kf, fn ($a, $b) => $b['sales'] <=> $a['sales']);
            $repKey = array_key_first($kf);
            $mine = $kf[$repKey];
            $routeKey = null;
            foreach (array_keys($o['routes']) as $rk) {
                if (str_starts_with($rk, $repKey.'|')) {
                    $routeKey = $rk;
                }
            }
            $route = $routeKey ? substr($routeKey, strlen($repKey) + 1) : '';
            [$routeGap, $cycleLabel] = self::cycle($route);
            $vd = $routeDay[$routeKey] ?? null;

            // the outlet's own rhythm: median days between orders over ~13 weeks, when it has ordered at least 3 times
            $hist = array_keys($o['hist_days']);
            sort($hist);
            $gaps = [];
            for ($i = 1; $i < count($hist); $i++) {
                $gaps[] = self::daysBetween($hist[$i - 1], $hist[$i]);
            }
            $own = count($hist) >= 3 ? (int) max(3, min(35, round(self::median($gaps)))) : null;
            $gap = $own ?? $routeGap;
            // regularity: 1 = orders like clockwork, 0 = no pattern (1 minus the spread of the gaps relative to their mean)
            $regularity = null;
            if (count($gaps) >= 3) {
                $mean = array_sum($gaps) / count($gaps);
                $sd = sqrt(array_sum(array_map(fn ($g) => ($g - $mean) ** 2, $gaps)) / count($gaps));
                $regularity = $mean > 0 ? max(0.0, 1 - $sd / $mean) : null;
            }

            $days = array_keys($o['days']);
            sort($days);
            $last = end($days);
            $since = (int) round(($dayTs - strtotime($last)) / 86400);
            $next = date('Y-m-d', strtotime($last." +$gap day"));
            // two full cycles with no order = lapsing, beyond 'missed'
            $status = $last === $day ? 'Bought today' : ($next < $day ? ($since >= 2 * $gap ? 'Lapsing' : 'Missed') : ($next === $day ? 'Due today' : ($next <= date('Y-m-d', strtotime("$day +3 day")) ? 'Due this week' : 'On track')));

            $change = $trendReady && $o['prev'] > 0 ? ($o['sales'] - $o['prev']) / $o['prev'] : null;
            $trend = ! $trendReady ? null : ($o['prev'] <= 0 ? 'New' : ($change >= 0.2 ? 'Growing' : ($change <= -0.5 ? 'Dropping' : ($change <= -0.2 ? 'Declining' : 'Steady'))));

            $missing = array_values(array_diff(self::CORE, array_keys(array_filter($o['cats'], fn ($v) => $v > 0))));
            $gapValue = [];
            foreach ($missing as $c) {
                $gapValue[strtolower($c)] = round($benchOf($o['ccat'], $c), 2);
            }
            $orders = count($days);

            $key[] = [
                'rank' => $rank, 'id' => $o['id'], 'outlet' => self::title($o['name']), 'segment' => self::title($o['ccat']) ?: 'Unknown', 'location' => self::title($o['loc']),
                'tier' => $mine['tier'], 'sales' => round($o['sales'], 2), 'share' => $o['sales'] / $total,
                'rep_rank' => $mine['rank'], 'rep_sales' => round($mine['sales'], 2), 'rep_share' => $mine['share'], 'cum_share' => $mine['cum'], 'key_for' => count($kf),
                'prev_sales' => $trendReady ? round($o['prev'], 2) : null, 'change' => $change, 'trend' => $trend,
                'weeks' => array_map(fn ($v) => round($v, 2), array_reverse($o['weeks'])), // oldest first
                'orders' => $orders, 'lines_per_order' => round($o['lines'] / max(1, $o['orders']), 1), 'avg_order' => round($o['sales'] / max(1, $orders), 2),
                'first' => $days[0], 'last' => $last, 'since' => $since,
                'avg_gap' => $own, 'regularity' => $regularity !== null ? round($regularity, 2) : null,
                'next' => $next, 'cycle' => $gap, 'cycle_source' => $own ? 'history' : 'route',
                'cycle_label' => $own ? "buys every ~{$own} days" : ($vd ? (self::DAYS[$vd] ?? $vd).', ' : '').$cycleLabel, 'status' => $status,
                'rep_key' => $repKey, 'rep' => $repSub[$repKey]['rep'] ?? self::title($repKey), 'subregion' => $repSub[$repKey]['sub'] ?? '',
                'other_reps' => array_values(array_map(fn ($k) => $repSub[$k]['rep'] ?? self::title($k), array_values(array_diff(array_keys($o['reps']), [$repKey])))),
                'route' => $route, 'buys' => array_map(fn ($c, $v) => ['category' => strtolower($c), 'value' => round($v, 2)], array_keys(array_slice($o['cats'], 0, 4, true)), array_slice($o['cats'], 0, 4, true)),
                'categories' => count(array_filter($o['cats'], fn ($v) => $v > 0)),
                'not_buying' => array_map('strtolower', $missing), 'upside' => round(array_sum($gapValue), 2), 'upside_by_line' => $gapValue,
                'duplicate' => $dupOf[$o['id']] ?? null,
            ];
        }

        // per rep: outlets that were in the rep's 80% over the previous 28 days and aren't now (stopped buying from them, or buying less)
        $lost = [];
        foreach ($prevKeyFor as $id => $reps) {
            $o = $out[$id];
            $hist = array_keys($o['hist_days']);
            sort($hist);
            foreach ($reps as $rk => $info) {
                if (isset($keyFor[$id][$rk])) {
                    continue;
                }
                $now = $o['reps'][$rk] ?? 0.0;
                $lost[] = ['id' => $o['id'], 'outlet' => self::title($o['name']), 'segment' => self::title($o['ccat']) ?: 'Unknown', 'location' => self::title($o['loc']),
                    'prev_sales' => round($info['sales'], 2), 'sales' => round($now, 2), 'status' => $now > 0 ? 'Buying less' : 'Stopped buying',
                    'last' => end($hist) ?: null, 'rep_key' => $rk, 'rep' => $repSub[$rk]['rep'] ?? self::title($rk), 'subregion' => $repSub[$rk]['sub'] ?? '',
                    'other_reps' => array_values(array_map(fn ($k) => $repSub[$k]['rep'] ?? self::title($k), array_keys(array_diff_key(array_filter($o['reps']), [$rk => 1])))),
                    'duplicate' => $dupOf[$o['id']] ?? null];
            }
        }
        usort($lost, fn ($a, $b) => ($b['prev_sales'] - $b['sales']) <=> ($a['prev_sales'] - $a['sales']));

        // Pareto curve over every buying outlet, thinned to ~120 points
        $sorted = array_values(array_filter($sales, fn ($v) => $v > 0));
        rsort($sorted);
        $curve = [['x' => 0, 'y' => 0]];
        $cum = 0.0;
        $marks = [];
        $step = max(1, intdiv(count($sorted), 120));
        foreach ($sorted as $i => $v) {
            $cum += $v;
            foreach ([0.5, 0.8, 0.95] as $t) {
                if (! isset($marks[(string) $t]) && $cum / $total >= $t) {
                    $marks[(string) $t] = ['share' => $t, 'outlets' => $i + 1, 'outlet_share' => ($i + 1) / count($sorted)];
                }
            }
            if ($i % $step === 0 || $i === count($sorted) - 1) {
                $curve[] = ['x' => round(($i + 1) / count($sorted), 4), 'y' => round($cum / $total, 4)];
            }
        }

        // segments (customer category)
        $segments = [];
        foreach ($out as $o) {
            if ($o['sales'] <= 0 && $o['prev'] <= 0) {
                continue;
            }
            $seg = self::title($o['ccat']) ?: 'Unknown';
            $g = &$segments[$seg];
            $g ??= ['segment' => $seg, 'outlets' => 0, 'key' => 0, 'sales' => 0.0, 'key_sales' => 0.0, 'prev_sales' => 0.0];
            $g['outlets'] += $o['sales'] > 0 ? 1 : 0;
            $g['sales'] += $o['sales'];
            $g['prev_sales'] += $o['prev'];
            if (isset($keyIds[$o['id']])) {
                $g['key']++;
                $g['key_sales'] += $o['sales'];
            }
            unset($g);
        }
        foreach ($segments as &$g) {
            $g['share'] = $total ? $g['sales'] / $total : 0;
            $g['key_rate'] = $g['outlets'] ? $g['key'] / $g['outlets'] : null;
            $g['avg_key_sales'] = $g['key'] ? $g['key_sales'] / $g['key'] : null;
            $g['change'] = $trendReady && $g['prev_sales'] > 0 ? ($g['sales'] - $g['prev_sales']) / $g['prev_sales'] : null;
        }
        unset($g);
        $segments = array_values(array_filter($segments, fn ($g) => $g['sales'] > 0));
        usort($segments, fn ($a, $b) => $b['sales'] <=> $a['sales']);

        // weekly: key outlets (today's key set) vs the rest, eight weeks, oldest first
        $weekly = [];
        for ($w = self::WEEKS - 1; $w >= 0; $w--) {
            $k = 0.0;
            foreach (array_keys($keyIds) as $id) {
                $k += $out[$id]['weeks'][$w];
            }
            $end = date('Y-m-d', strtotime("$day -".($w * 7).' day'));
            $weekly[] = ['week_end' => $end, 'week_start' => date('Y-m-d', strtotime("$end -6 day")), 'key' => round($k, 2), 'other' => round($weekTotals[$w] - $k, 2),
                'loaded' => $ordersFrom !== '' && $ordersFrom <= date('Y-m-d', strtotime("$end -6 day"))];
        }

        // tasks per rep: their key outlets, most urgent first
        $order = ['Lapsing' => 0, 'Missed' => 1, 'Due today' => 2, 'Due this week' => 3, 'Bought today' => 4, 'On track' => 5];
        $byRepAll = [];
        foreach ($out as $o) {
            foreach ($o['reps'] as $rk => $v) {
                $byRepAll[$rk][] = $v;
            }
        }
        $tasks = [];
        foreach ($key as $k) {
            $t = &$tasks[$k['rep_key']];
            $t ??= ['rep_key' => $k['rep_key'], 'rep' => $k['rep'], 'subregion' => $k['subregion'], 'outlets' => 0, 'tier_a' => 0, 'sales' => 0.0, 'prev_sales' => 0.0,
                'lapsing' => 0, 'missed' => 0, 'due_today' => 0, 'due_soon' => 0, 'bought_today' => 0, 'declining' => 0, 'slipping' => 0.0, 'upside' => 0.0, 'items' => []];
            $t['sales'] += $k['rep_sales'];
            $t['prev_sales'] += (float) $k['prev_sales'];
            $t['lapsing'] += $k['status'] === 'Lapsing' ? 1 : 0;
            $t['missed'] += $k['status'] === 'Missed' ? 1 : 0;
            $t['due_today'] += $k['status'] === 'Due today' ? 1 : 0;
            $t['due_soon'] += $k['status'] === 'Due this week' ? 1 : 0;
            $t['bought_today'] += $k['status'] === 'Bought today' ? 1 : 0;
            $t['declining'] += in_array($k['trend'], ['Declining', 'Dropping'], true) ? 1 : 0;
            $t['slipping'] += in_array($k['trend'], ['Declining', 'Dropping'], true) ? max(0, $k['prev_sales'] - $k['sales']) : 0;
            $t['upside'] += $k['upside'];
            $t['items'][] = $k;
            unset($t);
        }
        foreach ($lost as $l) {
            if (isset($tasks[$l['rep_key']])) {
                $tasks[$l['rep_key']]['lost'][] = $l['id'];
            }
        }
        // each rep's 80/20 in numbers (counted from the rep's own list, including outlets listed under another rep)
        foreach ($keyFor as $id => $reps) {
            foreach ($reps as $rk => $info) {
                $tasks[$rk] ??= ['rep_key' => $rk, 'rep' => $repSub[$rk]['rep'] ?? self::title($rk), 'subregion' => $repSub[$rk]['sub'] ?? '', 'outlets' => 0, 'tier_a' => 0,
                    'sales' => 0.0, 'prev_sales' => 0.0, 'lapsing' => 0, 'missed' => 0, 'due_today' => 0, 'due_soon' => 0, 'bought_today' => 0, 'declining' => 0,
                    'slipping' => 0.0, 'upside' => 0.0, 'items' => []];
                $tasks[$rk]['outlets']++;
                $tasks[$rk]['tier_a'] += $info['tier'] === 'A' ? 1 : 0;
                $tasks[$rk]['tier_a_sales'] = ($tasks[$rk]['tier_a_sales'] ?? 0) + ($info['tier'] === 'A' ? $info['sales'] : 0);
                $tasks[$rk]['key_sales'] = ($tasks[$rk]['key_sales'] ?? 0) + $info['sales'];
            }
        }
        foreach ($tasks as $rk => &$t) {
            usort($t['items'], fn ($a, $b) => [$order[$a['status']], -$a['sales']] <=> [$order[$b['status']], -$b['sales']]);
            $t['share'] = $total ? $t['sales'] / $total : 0;
            $all = $byRepAll[$rk] ?? [];
            rsort($all);
            $t['rep_sales'] = round($repTotal[$rk] ?? 0, 2);
            $t['top5_share'] = ($repTotal[$rk] ?? 0) > 0 ? array_sum(array_slice($all, 0, 5)) / $repTotal[$rk] : null;
            $t['key_share_of_rep'] = ($repTotal[$rk] ?? 0) > 0 ? $t['key_sales'] / $repTotal[$rk] : null;
            $t['buying'] = count(array_filter($all, fn ($v) => $v > 0));
            $t['key_rate'] = $t['buying'] ? $t['outlets'] / $t['buying'] : null;
            // the rep's whole book (every outlet), so the change isn't flattered by picking today's best outlets
            $t['change'] = $trendReady && ($repPrev[$rk] ?? 0) > 0 ? (($repTotal[$rk] ?? 0) - $repPrev[$rk]) / $repPrev[$rk] : null;
            $t['lost'] ??= [];
            $t['message'] = self::message($t, $day);
            // the page looks the outlets up by id, so each one is sent once
            $t['items'] = array_column($t['items'], 'id');
        }
        unset($t);
        $tasks = array_values($tasks);
        usort($tasks, fn ($a, $b) => [$b['lapsing'] + $b['missed'], $b['declining'], $b['sales']] <=> [$a['lapsing'] + $a['missed'], $a['declining'], $a['sales']]);

        $count = fn ($f, $v) => count(array_filter($key, fn ($k) => $k[$f] === $v));
        $keySales = array_sum(array_column($key, 'sales'));
        $keyPrev = array_sum(array_map(fn ($k) => (float) $k['prev_sales'], $key));
        $declining = array_filter($key, fn ($k) => in_array($k['trend'], ['Declining', 'Dropping'], true));
        $overdue = array_filter($key, fn ($k) => in_array($k['status'], ['Missed', 'Lapsing'], true));

        return [
            'day' => $day, 'from' => $from, 'prev_from' => $prevFrom, 'days_loaded' => count($loaded), 'window_days' => self::WINDOW_DAYS,
            'data_from' => min(Metrics::availableDays()), 'orders_from' => $ordersFrom, 'trend_ready' => $trendReady,
            'prev_to' => date('Y-m-d', strtotime("$from -1 day")), 'prev_days' => $prevDays, 'prev_scaled' => $trendReady && $prevDays !== self::WINDOW_DAYS,
            'basis' => 'rep', 'reps_count' => count($tasks), 'rep_key_sales' => round(array_sum(array_column($tasks, 'key_sales')), 2),
            'outlets_buying' => $buying, 'key_count' => count($key), 'key_sales' => round($keySales, 2), 'total_sales' => round($total, 2),
            'prev_total_sales' => $trendReady ? round($prevTotal, 2) : null, 'prev_key_sales' => $trendReady ? round($keyPrev, 2) : null,
            'key_share_of_outlets' => $buying ? count($key) / $buying : null,
            'tiers' => ['A' => $count('tier', 'A'), 'B' => $count('tier', 'B'), 'A_sales' => round(array_sum(array_column(array_filter($key, fn ($k) => $k['tier'] === 'A'), 'sales')), 2)],
            'status' => ['Lapsing' => $count('status', 'Lapsing'), 'Missed' => $count('status', 'Missed'), 'Due today' => $count('status', 'Due today'), 'Due this week' => $count('status', 'Due this week'), 'Bought today' => $count('status', 'Bought today'), 'On track' => $count('status', 'On track')],
            'trends' => ['Growing' => $count('trend', 'Growing'), 'Steady' => $count('trend', 'Steady'), 'Declining' => $count('trend', 'Declining'), 'Dropping' => $count('trend', 'Dropping'), 'New' => $count('trend', 'New')],
            'risk' => [
                'slipping' => round(array_sum(array_map(fn ($k) => max(0, $k['prev_sales'] - $k['sales']), $declining)), 2),
                'lost_sales' => round(array_sum(array_map(fn ($l) => $l['prev_sales'] - $l['sales'], $lost)), 2),
                'overdue_orders' => round(array_sum(array_column($overdue, 'avg_order')), 2),
                'upside' => round(array_sum(array_column($key, 'upside')), 2),
                'duplicates' => count(array_filter($key, fn ($k) => $k['duplicate'])),
            ],
            'concentration' => ['curve' => $curve, 'marks' => array_values($marks)],
            'segments' => $segments, 'weekly' => $weekly, 'lost' => array_slice($lost, 0, 400), 'lost_count' => count($lost),
            'outlets' => $key, 'tasks' => $tasks,
            'month' => self::month($day, $keys, $repSub, $dupOf, $subs),
        ];
    }

    /**
     * Month on month, whatever the buying cycle: each rep's top outlets of LAST month (ranked by the rep's sales there
     * until 80% of the rep's month), and whether each has bought THIS month so far, from any rep.
     * Productivity = share of last month's top outlets that have bought this month.
     */
    private static function month(string $day, array $keys, array $repSub, array $dupOf, array $subs): array
    {
        $curFrom = substr($day, 0, 8).'01';
        $baseFrom = date('Y-m-01', strtotime("$curFrom -1 month"));
        $baseTo = date('Y-m-t', strtotime($baseFrom));
        $loadedFrom = (string) DB::table('order_lines')->min('data_date');
        $out = ['base_from' => $baseFrom, 'base_to' => $baseTo, 'base_label' => date('M Y', strtotime($baseFrom)),
            'current_from' => $curFrom, 'current_to' => $day, 'current_label' => date('M Y', strtotime($curFrom)),
            'days_into_month' => (int) date('j', strtotime($day)), 'days_in_month' => (int) date('t', strtotime($day)),
            'base_complete' => $loadedFrom !== '' && $loadedFrom <= $baseFrom];

        // reps who sold in this area last month but aren't in the current sales report (left, moved, on leave):
        // their outlets still need someone to win them back, so they stay in the list, flagged
        $inactive = [];
        foreach (DB::table('order_lines')->whereBetween('data_date', [$baseFrom, $baseTo])->whereIn('subregion', $subs)->whereNotIn('rep_key', $keys)
            ->groupBy('rep_key')->selectRaw('rep_key, max(rep) rep, max(subregion) sub')->get() as $x) {
            $inactive[$x->rep_key] = true;
            $repSub[$x->rep_key] ??= ['sub' => AppSettings::subregionOf(AppSettings::load(), (string) $x->rep_key, (string) $x->sub), 'rep' => trim(preg_replace('/\s*-\s*\d+$/', '', $x->rep))];
        }
        $keys = array_merge($keys, array_keys($inactive));
        // last month, per rep and outlet, for the reps in this area
        $base = [];
        $info = [];
        foreach (DB::table('order_lines')->whereIn('rep_key', $keys)->whereBetween('data_date', [$baseFrom, $baseTo])
            ->groupBy('rep_key', 'customer_id')
            ->selectRaw('rep_key, customer_id, sum(value) v, count(distinct entry_id) o, max(customer_name) name, max(customer_category) ccat, max(location) loc')
            ->get() as $r) {
            $base[$r->rep_key][$r->customer_id] = ['v' => (float) $r->v, 'o' => (int) $r->o];
            $info[$r->customer_id] ??= ['name' => $r->name, 'ccat' => $r->ccat, 'loc' => $r->loc];
        }
        // this month so far, per outlet and rep, ANY rep (an outlet that bought through someone else still bought)
        $cur = [];
        $ids = [];
        foreach ($base as $book) {
            foreach (array_keys($book) as $id) {
                $ids[$id] = true;
            }
        }
        foreach (array_chunk(array_keys($ids), 800) as $chunk) {
            foreach (DB::table('order_lines')->whereIn('customer_id', $chunk)->whereBetween('data_date', [$curFrom, $day])
                ->groupBy('customer_id', 'rep_key')
                ->selectRaw('customer_id, rep_key, max(rep) rep, sum(value) v, count(distinct entry_id) o, max(data_date) last')->get() as $r) {
                $c = &$cur[$r->customer_id];
                $c ??= ['v' => 0.0, 'o' => 0, 'last' => '', 'reps' => []];
                $c['v'] += (float) $r->v;
                $c['o'] += (int) $r->o;
                $c['last'] = max($c['last'], $r->last);
                $c['reps'][$r->rep_key] = $repSub[$r->rep_key]['rep'] ?? self::title($r->rep);
                unset($c);
            }
        }
        // each outlet's buying rhythm from last month: days it ordered (any rep). 4 order days in a 31-day month = about every 8 days.
        $baseDays = (int) date('t', strtotime($baseFrom));
        $orderDays = [];
        foreach (array_chunk(array_keys($ids), 800) as $chunk) {
            foreach (DB::table('order_lines')->whereIn('customer_id', $chunk)->whereBetween('data_date', [$baseFrom, $baseTo])
                ->groupBy('customer_id')->selectRaw('customer_id, count(distinct data_date) n')->get() as $r) {
                $orderDays[$r->customer_id] = (int) $r->n;
            }
        }
        $into = $out['days_into_month'];
        $monthDays = $out['days_in_month'];
        // an order cycle is a window, not a date: an outlet counts as overdue only this many days after its usual day
        $grace = max(0, (int) (AppSettings::load()['mygt']['order_grace'] ?? 3));
        $out['grace'] = $grace;
        $lastAny = [];
        foreach (array_chunk(array_keys($ids), 800) as $chunk) {
            foreach (DB::table('order_lines')->whereIn('customer_id', $chunk)->where('data_date', '<=', $day)
                ->groupBy('customer_id')->selectRaw('customer_id, max(data_date) d')->get() as $r) {
                $lastAny[$r->customer_id] = $r->d;
            }
        }

        $reps = [];
        $rows = [];
        foreach ($base as $rk => $book) {
            $tot = array_sum(array_column($book, 'v'));
            if ($tot <= 0) {
                continue;
            }
            uasort($book, fn ($a, $b) => $b['v'] <=> $a['v']);
            $cum = 0.0;
            $rank = 0;
            $r = ['rep_key' => $rk, 'rep' => $repSub[$rk]['rep'] ?? self::title($rk), 'subregion' => $repSub[$rk]['sub'] ?? '', 'base_rep_sales' => round($tot, 2),
                'inactive' => isset($inactive[$rk]),
                'base_outlets' => 0, 'bought' => 0, 'via_other' => 0, 'tier_a' => 0, 'tier_a_bought' => 0, 'base_sales' => 0.0, 'current_sales' => 0.0, 'not_bought_sales' => 0.0,
                'expected' => 0.0, 'overdue' => 0, 'due_later' => 0, 'overdue_sales' => 0.0];
            foreach ($book as $id => $b) {
                if ($cum / $tot >= self::SHARE) {
                    break;
                }
                $tier = $cum / $tot < self::TIER_A ? 'A' : 'B';
                $cum += $b['v'];
                $rank++;
                $c = $cur[$id] ?? null;
                $bought = $c !== null;
                $via = $c ? array_values($c['reps']) : [];
                $r['base_outlets']++;
                $r['bought'] += $bought ? 1 : 0;
                $r['via_other'] += $bought && ! isset($c['reps'][$rk]) ? 1 : 0;
                $r['tier_a'] += $tier === 'A' ? 1 : 0;
                $r['tier_a_bought'] += $tier === 'A' && $bought ? 1 : 0;
                $r['base_sales'] += $b['v'];
                $r['current_sales'] += $c['v'] ?? 0;
                $r['not_bought_sales'] += $bought ? 0 : $b['v'];
                $last = $lastAny[$id] ?? null;
                // pace by rhythm: an outlet that buys every N days should have bought by day N of the month.
                // Expected share bought by today = days gone ÷ N (capped at 1); the target is every outlet by month end.
                $cycle = (int) max(1, min($monthDays, round($baseDays / max(1, $orderDays[$id] ?? 1))));
                $dueBy = date('Y-m-d', strtotime($curFrom.' +'.($cycle - 1).' day'));
                $dueTo = date('Y-m-d', strtotime($curFrom.' +'.(min($monthDays, $cycle + $grace) - 1).' day'));
                $status = $bought ? 'Bought' : ($into > min($monthDays, $cycle + $grace) ? 'Overdue' : 'Due later');
                // on track = at least as many bought as the outlets whose usual buying day has come by today (time gone vs rhythm).
                // Overdue gets the grace window on top; pace doesn't.
                $r['expected'] += $into >= $cycle ? 1 : 0;
                $r['overdue'] += $status === 'Overdue' ? 1 : 0;
                $r['due_later'] += $status === 'Due later' ? 1 : 0;
                $r['overdue_sales'] += $status === 'Overdue' ? $b['v'] : 0;
                $rows[] = ['rep_key' => $rk, 'cycle' => $cycle, 'due_by' => $dueBy, 'due_to' => $dueTo, 'status' => $status, 'base_order_days' => $orderDays[$id] ?? 0, 'rep' => $r['rep'], 'subregion' => $r['subregion'], 'rank' => $rank, 'tier' => $tier, 'id' => (string) $id,
                    'outlet' => self::title($info[$id]['name'] ?? ''), 'segment' => self::title($info[$id]['ccat'] ?? '') ?: 'Unknown', 'location' => self::title($info[$id]['loc'] ?? ''),
                    'base_sales' => round($b['v'], 2), 'base_orders' => $b['o'], 'base_share' => $b['v'] / $tot, 'cum_share' => $cum / $tot,
                    'bought' => $bought, 'orders' => $c['o'] ?? 0, 'sales' => round($c['v'] ?? 0, 2), 'last_order' => $c['last'] ?? null, 'via' => $via,
                    'via_other' => $bought && ! isset($c['reps'][$rk]), 'last_any' => $last,
                    'days_since' => $last ? (int) round((strtotime($day) - strtotime($last)) / 86400) : null, 'duplicate' => $dupOf[(string) $id] ?? null];
            }
            $r['not_bought'] = $r['base_outlets'] - $r['bought'];
            $r['rate'] = $r['base_outlets'] ? $r['bought'] / $r['base_outlets'] : null;
            $r['tier_a_rate'] = $r['tier_a'] ? $r['tier_a_bought'] / $r['tier_a'] : null;
            $r['expected'] = round($r['expected'], 1);
            $r['expected_rate'] = $r['base_outlets'] ? $r['expected'] / $r['base_outlets'] : null;
            // behind = fewer bought than the rhythm says should have by now (rounded to whole outlets)
            $r['gap'] = (int) round($r['bought'] - $r['expected']);
            $r['on_pace'] = $r['gap'] >= 0;
            foreach (['base_sales', 'current_sales', 'not_bought_sales', 'overdue_sales'] as $f) {
                $r[$f] = round($r[$f], 2);
            }
            $reps[] = $r;
        }
        usort($reps, fn ($a, $b) => $b['base_rep_sales'] <=> $a['base_rep_sales']);
        $repOrder = array_flip(array_column($reps, 'rep_key'));
        // overdue first, then due later, then bought; biggest last-month buyer first within each
        $statusOrder = ['Overdue' => 0, 'Due later' => 1, 'Bought' => 2];
        usort($rows, fn ($a, $b) => [$repOrder[$a['rep_key']], $statusOrder[$a['status']], -$a['base_sales']] <=> [$repOrder[$b['rep_key']], $statusOrder[$b['status']], -$b['base_sales']]);

        $sum = fn ($f) => array_sum(array_column($reps, $f));
        $out['reps'] = $reps;
        $out['outlets'] = $rows;
        $out['totals'] = ['base_outlets' => $sum('base_outlets'), 'bought' => $sum('bought'), 'not_bought' => $sum('not_bought'), 'via_other' => $sum('via_other'),
            'tier_a' => $sum('tier_a'), 'tier_a_bought' => $sum('tier_a_bought'), 'base_sales' => round($sum('base_sales'), 2), 'current_sales' => round($sum('current_sales'), 2),
            'not_bought_sales' => round($sum('not_bought_sales'), 2), 'unique_outlets' => count(array_unique(array_column($rows, 'id')))];
        $out['totals']['rate'] = $out['totals']['base_outlets'] ? $out['totals']['bought'] / $out['totals']['base_outlets'] : null;
        $out['totals']['tier_a_rate'] = $out['totals']['tier_a'] ? $out['totals']['tier_a_bought'] / $out['totals']['tier_a'] : null;
        $out['totals']['expected'] = round($sum('expected'), 1);
        $out['totals']['expected_rate'] = $out['totals']['base_outlets'] ? $out['totals']['expected'] / $out['totals']['base_outlets'] : null;
        $out['totals']['gap'] = (int) round($out['totals']['bought'] - $out['totals']['expected']);
        $out['totals']['on_pace'] = $out['totals']['gap'] >= 0;
        $out['totals']['overdue'] = $sum('overdue');
        $out['totals']['due_later'] = $sum('due_later');
        $out['totals']['overdue_sales'] = round($sum('overdue_sales'), 2);

        return $out;
    }

    /** WhatsApp message for a rep: overdue, due and dropping key outlets, with what to offer. */
    private static function message(array $t, string $day): string
    {
        $first = explode(' ', $t['rep'])[0];
        $urgent = array_values(array_filter($t['items'], fn ($k) => in_array($k['status'], ['Lapsing', 'Missed', 'Due today', 'Due this week'], true)
            || in_array($k['trend'], ['Declining', 'Dropping'], true)));
        if (! $urgent) {
            return "Hi {$first}, all your {$t['outlets']} secondary sales outlets (your top 80%) are on track and holding their sales. Keep their next orders full: offer the lines they don't take yet.";
        }
        $lines = array_map(function ($k) {
            $offer = $k['not_buying'] ? ' Offer: '.implode(', ', array_slice($k['not_buying'], 0, 2)).'.' : '';
            $when = match ($k['status']) {
                'Lapsing' => 'NOT ORDERED for '.$k['since'].' days (usually every ~'.$k['cycle'].')',
                'Missed' => 'MISSED (expected '.date('D j M', strtotime($k['next'])).')',
                'Due today' => 'due TODAY',
                'Due this week' => 'due '.date('D', strtotime($k['next'])),
                default => 'last bought '.date('D j M', strtotime($k['last'])),
            };
            $drop = in_array($k['trend'], ['Declining', 'Dropping'], true) && $k['change'] !== null ? ', down '.round(-$k['change'] * 100).'% on the previous 4 weeks' : '';

            return "• {$k['outlet']}: {$when}{$drop}. Usually buys ".implode(', ', array_map(fn ($b) => $b['category'], array_slice($k['buys'], 0, 2))).'.'.$offer;
        }, array_slice($urgent, 0, 8));
        $more = count($urgent) - 8;

        return "Hi {$first}, these secondary sales outlets (part of your top 80% of sales) need you:\n".implode("\n", $lines).($more > 0 ? "\n…and $more more." : '')
            ."\n\nPlease visit or call each one this week and get their order in. Tell me if any has a problem (stock, price, credit, competitor).";
    }
}
