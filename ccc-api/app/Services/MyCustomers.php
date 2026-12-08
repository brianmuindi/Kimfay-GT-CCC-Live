<?php

namespace App\Services;

use Illuminate\Support\Facades\DB;

/**
 * MyGTApp "Customers": customer performance for the user's area (or a DSR's own book).
 *  - key:      80/20 month on month: each rep's top outlets of last month (80% of the rep's sales) and whether they've bought this month.
 *  - channels: sales by customer channel (customer category) for the period, against the period before.
 *  - products: categories and products (SKUs) for the period against the period before: biggest, risers, fallers, and the widest reach.
 * Unvisited outlets come from their own endpoint (Unvisited).
 */
class MyCustomers
{
    /** The period before, like for like: the same weekday last week (a Monday against a Monday, not a half-day Saturday), the same days last week, or last month to the same date. */
    public static function previous(string $period, string $from, string $day): array
    {
        if ($period === 'day') {
            $d = date('Y-m-d', strtotime("$day -7 day"));

            return [$d, $d];
        }
        if ($period === 'week') {
            return [date('Y-m-d', strtotime("$from -7 day")), date('Y-m-d', strtotime("$day -7 day"))];
        }
        $pf = date('Y-m-01', strtotime("$from -1 month"));
        $pt = date('Y-m-d', min(strtotime(date('Y-m-t', strtotime($pf))), strtotime($pf.' +'.((int) date('j', strtotime($day)) - 1).' day')));

        return [$pf, $pt];
    }

    /**
     * The outlets in one channel (customer category) for the period, biggest first: name, town, rep(s), sales, orders,
     * lines and last order. Same area rules as the channel totals in build().
     */
    public static function channelOutlets(array $s, string $period, string $day, ?Scope $scope, ?string $onlyRep, ?string $region, string $channel): array
    {
        $from = match ($period) {
            'week' => date('Y-m-d', strtotime('monday this week', strtotime($day))),
            'month' => date('Y-m-01', strtotime($day)),
            default => $day,
        };
        $out = [];
        $q = DB::table('order_lines')->whereBetween('data_date', [$from, $day])
            ->when($onlyRep !== null, fn ($x) => $x->where('rep_key', $onlyRep))
            ->groupBy('customer_id', 'rep_key', 'subregion', 'customer_category')
            ->selectRaw("customer_id, rep_key, subregion, coalesce(nullif(trim(customer_category), ''), 'Unknown') c, max(customer_name) n, max(location) loc, max(rep) rep, sum(value) v, count(*) l, count(distinct data_date) d, max(data_date) last");
        foreach ($q->get() as $x) {
            if (self::title($x->c) !== $channel) {
                continue;
            }
            if ($onlyRep === null) {
                $sub = AppSettings::subregionOf($s, (string) $x->rep_key, (string) $x->subregion);
                if (($scope && ! $scope->allows($sub)) || ($region !== null && AppSettings::regionOf($s, $sub) !== $region)) {
                    continue;
                }
            }
            $o = &$out[(string) $x->customer_id];
            $o ??= ['id' => (string) $x->customer_id, 'name' => MyRoute::tidy($x->n) ?? 'Outlet '.$x->customer_id, 'location' => self::title($x->loc), 'reps' => [],
                'sales' => 0.0, 'lines' => 0, 'orders' => 0, 'last' => null];
            $o['sales'] += (float) $x->v;
            $o['lines'] += (int) $x->l;
            $o['orders'] += (int) $x->d;
            $o['reps'][MyRoute::tidy($x->rep) ?? (string) $x->rep_key] = true;
            $o['last'] = max((string) $o['last'], (string) $x->last);
            unset($o);
        }
        $rows = array_values(array_map(fn ($o) => ['reps' => array_keys($o['reps']), 'sales' => round($o['sales'], 2),
            'last_label' => $o['last'] ? date('D j M', strtotime($o['last'])) : null] + $o, $out));
        usort($rows, fn ($a, $b) => $b['sales'] <=> $a['sales']);

        return ['channel' => $channel, 'period' => $period, 'from' => $from, 'to' => $day, 'outlets' => $rows,
            'sales' => round(array_sum(array_column($rows, 'sales')), 2)];
    }

    public static function build(array $s, string $period, string $day, ?Scope $scope, ?string $onlyRep, ?string $region): array
    {
        $from = match ($period) {
            'week' => date('Y-m-d', strtotime('monday this week', strtotime($day))),
            'month' => date('Y-m-01', strtotime($day)),
            default => $day,
        };
        [$pf, $pt] = self::previous($period, $from, $day);
        $label = match ($period) { 'week' => 'This week', 'month' => date('F', strtotime($day)), default => date('D j M', strtotime($day)) };
        $prevLabel = match ($period) { 'week' => 'the same days last week', 'month' => 'the same days of '.date('F', strtotime($pf)), default => date('D j M', strtotime($pf)).' (same day last week)' };

        // which order lines count: the user's area (and region filter), or the DSR's own
        $keep = function (string $repKey, string $rawSub) use ($s, $scope, $onlyRep, $region) {
            if ($onlyRep !== null) {
                return $repKey === $onlyRep;
            }
            $sub = AppSettings::subregionOf($s, $repKey, $rawSub);
            if ($scope && ! $scope->allows($sub)) {
                return false;
            }

            return $region === null || AppSettings::regionOf($s, $sub) === $region;
        };
        $q = fn (string $a, string $b) => DB::table('order_lines')->where('data_date', '>=', $a)->where('data_date', '<=', $b)
            ->when($onlyRep !== null, fn ($x) => $x->where('rep_key', $onlyRep));

        // ---- channels
        $ch = [];
        foreach ([[$from, $day, 'cur'], [$pf, $pt, 'prev']] as [$a, $b, $w]) {
            foreach ($q($a, $b)->groupBy('rep_key', 'subregion', 'customer_category')
                ->selectRaw("rep_key, subregion, coalesce(nullif(trim(customer_category), ''), 'Unknown') c, sum(value) v, count(*) l, count(distinct customer_id) o, count(distinct customer_id || '|' || data_date) n")
                ->get() as $x) {
                if (! $keep($x->rep_key, (string) $x->subregion)) {
                    continue;
                }
                $name = self::title($x->c);
                $r = &$ch[$name];
                $r ??= ['name' => $name, 'sales' => 0.0, 'lines' => 0, 'outlets' => 0, 'orders' => 0, 'prev_sales' => 0.0, 'prev_outlets' => 0];
                if ($w === 'cur') {
                    $r['sales'] += (float) $x->v;
                    $r['lines'] += (int) $x->l;
                    $r['outlets'] += (int) $x->o;
                    $r['orders'] += (int) $x->n;
                } else {
                    $r['prev_sales'] += (float) $x->v;
                    $r['prev_outlets'] += (int) $x->o;
                }
                unset($r);
            }
        }
        $chTotal = array_sum(array_column($ch, 'sales'));
        $chPrev = array_sum(array_column($ch, 'prev_sales'));
        $channels = array_values(array_map(fn ($r) => $r + [
            'share' => $chTotal ? $r['sales'] / $chTotal : null, 'abv' => $r['orders'] ? $r['sales'] / $r['orders'] : null,
            'lppc' => $r['orders'] ? $r['lines'] / $r['orders'] : null, 'change' => $r['prev_sales'] > 0 ? $r['sales'] / $r['prev_sales'] - 1 : null,
        ], $ch));
        usort($channels, fn ($a, $b) => $b['sales'] <=> $a['sales']);
        foreach ($channels as &$c) {
            foreach (['sales', 'prev_sales'] as $f) {
                $c[$f] = round($c[$f], 2);
            }
        }
        unset($c);

        // ---- products: Kim-Fay's own brands (the "Kim-Fay brands" focus line in Settings) and partner brands (everything else)
        $own = [];
        foreach ($s['focus_lines'] ?? [] as $f) {
            if (stripos((string) ($f['name'] ?? ''), 'kim-fay') !== false) {
                $own = array_map(fn ($b) => strtoupper(trim($b)), $f['brands'] ?? []);
            }
        }
        $own = $own ?: ['TISHU POA', 'COSY POA', 'COSY', 'SIFA', 'FAY'];
        // longest first, so "COSY POA ..." is Cosy Poa, not Cosy
        usort($own, fn ($a, $b) => strlen($b) <=> strlen($a));
        $ownerOf = function (string $brand) use ($own): string {
            $b = strtoupper(trim($brand));
            foreach ($own as $o) {
                if ($b === $o || str_starts_with($b, $o.' ')) {
                    return 'kimfay';
                }
            }

            return 'partner';
        };
        // the SFA sometimes puts a product name in the brand field ("TISHU POA TP EMB. WRAP ..."): fold it into its brand
        $brandOf = function (string $brand) use ($own): string {
            $b = strtoupper(trim($brand));
            foreach ($own as $o) {
                if (str_starts_with($b, $o.' ')) {
                    return $o;
                }
            }

            return $brand;
        };
        $pr = [];
        $cats = [];
        foreach ([[$from, $day, 'cur'], [$pf, $pt, 'prev']] as [$a, $b, $w]) {
            foreach ($q($a, $b)->groupBy('rep_key', 'subregion', 'category', 'brand', 'product')
                ->selectRaw("rep_key, subregion, coalesce(nullif(trim(category), ''), 'Other') cat, coalesce(nullif(trim(brand), ''), 'Unknown') b, coalesce(nullif(trim(product), ''), brand) p, sum(value) v, count(distinct customer_id) o, sum(cases) cs")
                ->get() as $x) {
                if (! $keep($x->rep_key, (string) $x->subregion)) {
                    continue;
                }
                $name = trim((string) $x->p);
                $p = &$pr[$name];
                $owner = $ownerOf((string) $x->b);
                $p ??= ['name' => $name, 'brand' => self::title($brandOf((string) $x->b)), 'owner' => $owner, 'category' => self::title($x->cat), 'sales' => 0.0, 'outlets' => 0, 'cases' => 0.0, 'prev_sales' => 0.0];
                $cat = &$cats[$owner.'|'.self::title($x->cat)];
                $cat ??= ['name' => self::title($x->cat), 'owner' => $owner, 'sales' => 0.0, 'prev_sales' => 0.0, 'outlets' => 0];
                if ($w === 'cur') {
                    $p['sales'] += (float) $x->v;
                    $p['outlets'] += (int) $x->o;
                    $p['cases'] += (float) $x->cs;
                    $cat['sales'] += (float) $x->v;
                    $cat['outlets'] += (int) $x->o;
                } else {
                    $p['prev_sales'] += (float) $x->v;
                    $cat['prev_sales'] += (float) $x->v;
                }
                unset($p, $cat);
            }
        }
        $pTotal = array_sum(array_column($pr, 'sales'));
        $fmt = fn ($p) => ['name' => $p['name'], 'brand' => $p['brand'], 'owner' => $p['owner'], 'category' => $p['category'], 'sales' => round($p['sales'], 2), 'prev_sales' => round($p['prev_sales'], 2),
            'outlets' => $p['outlets'], 'cases' => round($p['cases'], 1), 'share' => $pTotal ? $p['sales'] / $pTotal : null,
            'change' => $p['prev_sales'] > 0 ? $p['sales'] / $p['prev_sales'] - 1 : null, 'diff' => round($p['sales'] - $p['prev_sales'], 2)];
        $all = array_map($fmt, array_values($pr));
        $top = $all;
        usort($top, fn ($a, $b) => $b['sales'] <=> $a['sales']);
        $moves = array_values(array_filter($all, fn ($p) => max($p['sales'], $p['prev_sales']) >= 0.002 * max(1, $pTotal)));
        $risers = $moves;
        usort($risers, fn ($a, $b) => $b['diff'] <=> $a['diff']);
        $fallers = $moves;
        usort($fallers, fn ($a, $b) => $a['diff'] <=> $b['diff']);
        $reach = $all;
        usort($reach, fn ($a, $b) => $b['outlets'] <=> $a['outlets']);
        $categories = array_values(array_map(fn ($c) => ['name' => $c['name'], 'owner' => $c['owner'], 'sales' => round($c['sales'], 2), 'prev_sales' => round($c['prev_sales'], 2),
            'share' => $pTotal ? $c['sales'] / $pTotal : null, 'change' => $c['prev_sales'] > 0 ? $c['sales'] / $c['prev_sales'] - 1 : null], $cats));
        usort($categories, fn ($a, $b) => $b['sales'] <=> $a['sales']);
        $owners = [];
        foreach (['kimfay' => 'Kim-Fay brands', 'partner' => 'Partner brands'] as $k => $l) {
            $cs = array_values(array_filter($categories, fn ($c) => $c['owner'] === $k && ($c['sales'] > 0 || $c['prev_sales'] > 0)));
            $ps = array_values(array_filter($all, fn ($p) => $p['owner'] === $k));
            $sales = array_sum(array_column($cs, 'sales'));
            $prev = array_sum(array_column($cs, 'prev_sales'));
            $brands = [];
            foreach ($ps as $p) {
                $brands[$p['brand']] = ($brands[$p['brand']] ?? 0) + $p['sales'];
            }
            arsort($brands);
            $owners[] = ['key' => $k, 'label' => $l, 'sales' => round($sales, 2), 'prev_sales' => round($prev, 2), 'share' => $pTotal ? $sales / $pTotal : null,
                'change' => $prev > 0 ? $sales / $prev - 1 : null, 'products' => count(array_filter($ps, fn ($p) => $p['sales'] > 0)),
                'brands' => array_map(fn ($b, $v) => ['name' => $b, 'sales' => round($v, 2)], array_keys($brands), array_values($brands)), 'categories' => $cs];
        }

        return [
            'period' => $period, 'label' => $label, 'prev_label' => $prevLabel, 'from' => $from, 'to' => $day, 'prev_from' => $pf, 'prev_to' => $pt,
            'channels' => ['rows' => $channels, 'sales' => round($chTotal, 2), 'prev_sales' => round($chPrev, 2)],
            'products' => [
                'sales' => round($pTotal, 2), 'count' => count(array_filter($all, fn ($p) => $p['sales'] > 0)), 'categories' => $categories, 'owners' => $owners,
                'top' => array_slice($top, 0, 10),
                'risers' => array_slice(array_values(array_filter($risers, fn ($p) => $p['diff'] > 0)), 0, 5),
                'fallers' => array_slice(array_values(array_filter($fallers, fn ($p) => $p['diff'] < 0)), 0, 5),
                'reach' => array_slice($reach, 0, 5),
            ],
        ];
    }

    /**
     * 80/20 month on month for the area, region by region and rep by rep, from KeyOutlets: each rep's top outlets of last month,
     * how many have bought this month, and the ones still to buy (overdue first).
     */
    public static function keyOutlets(array $s, string $day, array $subs, ?string $onlyRep): array
    {
        sort($subs);
        $k = DashboardCache::remember('keyout:'.md5(json_encode([$day, $subs])), fn () => KeyOutlets::build($s, $day, $subs));
        $m = $k['month'] ?? null;
        if (! $m || empty($m['reps'])) {
            return ['empty' => true];
        }
        $rows = [];
        foreach ($m['outlets'] as $o) {
            if ($o['status'] !== 'Bought') {
                $rows[$o['rep_key']][] = ['id' => $o['id'], 'outlet' => $o['outlet'], 'segment' => $o['segment'], 'location' => $o['location'], 'status' => $o['status'],
                    'tier' => $o['tier'], 'base_sales' => $o['base_sales'], 'due_by' => $o['due_by'], 'due_to' => $o['due_to'], 'cycle' => $o['cycle'], 'last_any' => $o['last_any'], 'days_since' => $o['days_since']];
            }
        }
        $g = [];
        foreach ($m['reps'] as $r) {
            if ($onlyRep !== null && $r['rep_key'] !== $onlyRep) {
                continue;
            }
            $region = AppSettings::regionOf($s, $r['subregion']);
            $g[$region][] = ['key' => $r['rep_key'], 'rep' => $r['rep'], 'subregion' => $r['subregion'], 'inactive' => $r['inactive'],
                'base_outlets' => $r['base_outlets'], 'bought' => $r['bought'], 'rate' => $r['rate'], 'expected' => $r['expected'], 'on_pace' => $r['on_pace'],
                'overdue' => $r['overdue'], 'due_later' => $r['due_later'], 'base_sales' => $r['base_sales'], 'current_sales' => $r['current_sales'],
                'not_bought_sales' => $r['not_bought_sales'], 'outlets' => $rows[$r['rep_key']] ?? []];
        }
        $regions = [];
        foreach ($g as $name => $reps) {
            usort($reps, fn ($a, $b) => [$b['overdue'], $b['not_bought_sales']] <=> [$a['overdue'], $a['not_bought_sales']]);
            $sum = fn ($f) => array_sum(array_column($reps, $f));
            $regions[] = ['region' => $name, 'base_outlets' => $sum('base_outlets'), 'bought' => $sum('bought'), 'rate' => $sum('base_outlets') ? $sum('bought') / $sum('base_outlets') : null,
                'expected' => round($sum('expected'), 1), 'overdue' => $sum('overdue'), 'due_later' => $sum('due_later'), 'not_bought_sales' => round($sum('not_bought_sales'), 2), 'reps' => $reps];
        }
        usort($regions, fn ($a, $b) => ($a['rate'] ?? 1) <=> ($b['rate'] ?? 1));
        $sum = fn ($f) => array_sum(array_column($regions, $f));

        return [
            'base_label' => $m['base_label'], 'current_label' => $m['current_label'], 'days_into_month' => $m['days_into_month'], 'days_in_month' => $m['days_in_month'],
            'base_complete' => $m['base_complete'], 'grace' => $m['grace'] ?? 3, 'base_outlets' => $sum('base_outlets'), 'bought' => $sum('bought'),
            'rate' => $sum('base_outlets') ? $sum('bought') / $sum('base_outlets') : null, 'expected' => round($sum('expected'), 1),
            'overdue' => $sum('overdue'), 'due_later' => $sum('due_later'), 'not_bought_sales' => round($sum('not_bought_sales'), 2), 'regions' => $regions,
        ];
    }

    private static function title(?string $v): string
    {
        $v = trim((string) $v);

        if ($v === '') {
            return 'Unknown';
        }
        // short codes stay as they are (LMT, MT, HO.RE.CA); long all-caps names become Title Case
        if (mb_strlen(preg_replace('/[^A-Za-z]/', '', $v)) <= 4) {
            return mb_strtoupper($v);
        }

        return mb_strtoupper($v) === $v ? mb_convert_case(mb_strtolower($v), MB_CASE_TITLE) : $v;
    }
}
