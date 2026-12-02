<?php

namespace App\Services;

use Illuminate\Support\Facades\DB;

/**
 * LPPC repair plan per rep, SKU- and outlet-specific:
 *  - Performance: LPPC, orders (productive calls), lines and the gap to target, over the last 5 selling days.
 *  - Diagnosis: top SKUs and how concentrated the orders are, categories the area sells that the rep doesn't,
 *    and the focus line's share of the rep's orders against the area's.
 *  - Repair action: two priority SKUs (the area's best seller in the rep's biggest category gaps) and the outlets
 *    to offer them at (recent one- and two-line orders).
 *  - Accountability: the rep's commitment, objections and support (saved in lppc_plans) and the next-day outcome.
 */
class LppcRepair
{
    private const WINDOW = 5;

    public static function sku(string $p): string
    {
        return preg_replace_callback('/\b(Tp|Kg|Ml|Cm)\b/', fn ($m) => strtoupper($m[0]), ucwords(strtolower(trim($p))));
    }

    /** @param array $reps area reps (key, rep, subregion, lppc_target) */
    public static function plans(array $reps, string $day, ?string $prev, array $s): array
    {
        $keys = array_column($reps, 'key');
        $days = array_slice(array_values(array_filter(Metrics::availableDays(), fn ($d) => $d <= $day)), 0, self::WINDOW);
        if (! $keys || ! $days) {
            return [];
        }
        $bench = (float) ($s['thresholds']['lppc']['good'] ?? 4);
        $focus = $s['focus_lines'][0] ?? ['name' => 'Focus line', 'categories' => [], 'brands' => []];
        $fCats = array_map('strtoupper', $focus['categories'] ?? []);
        $fBrands = array_map('strtoupper', $focus['brands'] ?? []);
        $isFocus = fn ($l) => in_array($l->category, $fCats, true) || in_array($l->brand, $fBrands, true);

        // orders = rep + day + outlet
        $orders = [];
        foreach (DB::table('order_lines')->whereIn('rep_key', $keys)->whereIn('data_date', $days)
            ->get(['rep_key', 'data_date', 'customer_id', 'customer_name', 'category', 'product', 'brand']) as $l) {
            $o = &$orders[$l->rep_key][$l->data_date.'|'.$l->customer_id];
            $o ??= ['day' => $l->data_date, 'name' => $l->customer_name, 'lines' => 0, 'focus' => 0, 'cats' => [], 'skus' => []];
            $o['lines']++;
            $o['focus'] += $isFocus($l) ? 1 : 0;
            $o['cats'][$l->category] = true;
            $o['skus'][$l->product] = ($o['skus'][$l->product] ?? 0) + 1;
            unset($o);
        }
        // the whole company over the same days: how often each category is in an order, and its best-selling SKU (most outlets).
        // Comparing with everyone, not only the area, shows what a rep's outlets could be buying.
        $orderKey = "rep_key || '|' || data_date || '|' || customer_id";
        $areaOrders = (int) DB::table('order_lines')->whereIn('data_date', $days)->selectRaw("count(distinct $orderKey) n")->value('n');
        $areaCat = DB::table('order_lines')->whereIn('data_date', $days)->groupBy('category')
            ->selectRaw("category, count(distinct $orderKey) n")->pluck('n', 'category')->map(fn ($v) => (int) $v)->all();
        $focusQ = DB::table('order_lines')->whereIn('data_date', $days)->where(fn ($q) => $q->whereIn('category', $fCats ?: ['-'])->orWhereIn('brand', $fBrands ?: ['-']));
        $areaFocus = (int) $focusQ->selectRaw("count(distinct $orderKey) n")->value('n');
        $bestSku = [];
        foreach (DB::table('order_lines')->whereIn('data_date', $days)->groupBy('category', 'product')
            ->selectRaw("category, product, count(distinct rep_key || '|' || customer_id) n")->orderByDesc('n')->get() as $x) {
            $bestSku[$x->category] ??= self::sku((string) $x->product);
        }
        $pen = fn (int $n, int $of) => $of ? $n / $of : 0.0;
        // step targets: each rep's usual LPPC (up to 5 selling days before this week) + 0.5, capped at the file's target.
        // In the first week of data the usual LPPC is this week's days before today.
        $all = Metrics::availableDays();
        $mon = date('Y-m-d', strtotime('monday this week', strtotime($day)));
        $before = array_slice(array_values(array_filter($all, fn ($d) => $d < $mon)), 0, 5);
        $week = array_values(array_filter($all, fn ($d) => $d >= $mon && $d <= $day));
        $agg = fn (array $ds) => $ds ? DB::table('order_lines')->whereIn('rep_key', $keys)->whereIn('data_date', $ds)->groupBy('rep_key')
            ->selectRaw("rep_key, count(*) lines, count(distinct data_date || '|' || customer_id) orders")->get()->keyBy('rep_key')->map(fn ($x) => $x->orders ? $x->lines / $x->orders : null)->all() : [];
        $baseAll = $agg($before ?: array_values(array_filter($week, fn ($d) => $d < $day)));
        $weekAll = $agg($week);
        $saved = DB::table('lppc_plans')->whereIn('data_date', array_filter([$day, $prev]))->whereIn('rep_key', $keys)->get()
            ->groupBy('data_date')->map(fn ($g) => $g->keyBy('rep_key'));

        $out = [];
        foreach ($reps as $r) {
            $k = $r['key'];
            $list = $orders[$k] ?? [];
            $n = count($list);
            if (! $n) {
                continue;
            }
            $lines = array_sum(array_column($list, 'lines'));
            $lppc = $lines / $n;
            $target = $r['lppc_target'] ? (float) $r['lppc_target'] : null;

            // diagnosis
            $skuLines = [];
            $repCat = [];
            $repFocus = 0;
            foreach ($list as $o) {
                foreach ($o['skus'] as $p => $c) {
                    $skuLines[$p] = ($skuLines[$p] ?? 0) + $c;
                }
                foreach ($o['cats'] as $c => $_) {
                    $repCat[$c] = ($repCat[$c] ?? 0) + 1;
                }
                $repFocus += $o['focus'] > 0 ? 1 : 0;
            }
            arsort($skuLines);
            $top = array_slice($skuLines, 0, 3, true);
            $gaps = [];
            foreach ($areaCat as $c => $cnt) {
                $a = $pen($cnt, $areaOrders);
                $m = $pen($repCat[$c] ?? 0, $n);
                if ($a >= 0.08 && $m < 0.5 && $a - $m >= 0.08) {
                    $gaps[] = ['category' => strtolower($c), 'cat' => $c, 'area' => $a, 'rep' => $m, 'gap' => $a - $m];
                }
            }
            usort($gaps, fn ($x, $y) => $y['gap'] <=> $x['gap']);
            $missing = array_values(array_map(fn ($g) => $g['category'], array_filter($gaps, fn ($g) => $g['rep'] == 0)));
            $priority = array_map(fn ($g) => ['sku' => $bestSku[$g['cat']] ?? self::sku($g['cat']), 'category' => $g['category'],
                'why' => 'in '.round($g['area'] * 100).'% of orders company-wide, '.round($g['rep'] * 100).'% of yours'], array_slice($gaps, 0, 2));

            // outlets to repair: the most recent one- and two-line orders, with the SKU to offer
            $recent = array_filter($list, fn ($o) => $o['lines'] <= 2 && ($o['day'] === $day || $o['day'] === $prev));
            uasort($recent, fn ($a, $b) => [$a['lines'], $b['day']] <=> [$b['lines'], $a['day']]);
            $opps = [];
            foreach (array_slice($recent, 0, 6) as $o) {
                $offer = null;
                foreach ($priority as $p) {
                    if (! isset($o['cats'][strtoupper($p['category'])])) {
                        $offer = $p['sku'];
                        break;
                    }
                }
                $first = array_key_first($o['cats']);
                $offer ??= $bestSku[Lppc::nextLine($first)] ?? strtolower(Lppc::nextLine($first));
                $opps[] = ['outlet' => ucwords(strtolower(trim((string) $o['name']))), 'lines' => $o['lines'],
                    'bought' => strtolower(implode(', ', array_keys($o['cats']))), 'offer' => $offer, 'day' => date('D', strtotime($o['day']))];
            }

            // next-day outcome: the previous day against this day
            $dayStats = function (?string $d) use ($list) {
                $l = array_filter($list, fn ($o) => $o['day'] === $d);
                $c = count($l);
                $ln = array_sum(array_column($l, 'lines'));

                return ['orders' => $c, 'lines' => $ln, 'lppc' => $c ? round($ln / $c, 2) : null, 'focus_lines' => array_sum(array_column($l, 'focus'))];
            };

            $base = $baseAll[$k] ?? $lppc;
            $current = $weekAll[$k] ?? $lppc;
            $step = round($target ? min($target, $base + 0.5) : max($base + 0.5, min($bench, $base + 0.5)), 1);
            $flagged = $current < $step;
            $first = explode(' ', $r['rep'])[0];
            $topNames = array_map(fn ($p) => self::sku($p), array_keys(array_slice($top, 0, 2, true)));
            $script = "Hi {$first}, this week your LPPC is ".number_format($current, 1)." (usually ".number_format($base, 1)."). Your target this week is ".number_format($step, 1)
                .': about half a line more per shop'.($target && $target > $step ? ', on the way to your full target of '.number_format($target, 1) : '').'.'
                .($topNames ? ' Most of your lines are '.implode(' and ', $topNames).'.' : '')
                .($priority ? "\n\nToday, at shops that buy only one or two lines, add ".implode(' and ', array_map(fn ($p) => $p['sku'], $priority)).'.' : '')
                .($opps ? ' Start with: '.implode('; ', array_map(fn ($o) => "{$o['outlet']} (offer {$o['offer']})", array_slice($opps, 0, 4))).'.' : '')
                ."\n\nTell me which products shops refuse and why (price, stock, demand or competition) so we can fix it.";

            $plan = fn ($row) => $row ? ['commitment' => $row->commitment, 'support' => $row->support, 'objections' => json_decode($row->objections ?: '[]', true),
                'by' => $row->created_by, 'at' => $row->updated_at] : null;
            $out[$k] = [
                'flagged' => $flagged,
                'performance' => ['lppc' => round($lppc, 2), 'orders' => $n, 'lines' => $lines, 'days' => count($days),
                    'baseline' => round($base, 2), 'current' => round($current, 2), 'step' => $step, 'file_target' => $target ? round($target, 1) : null,
                    'gap' => round($step - $current, 2), 'achieved' => $step ? $current / $step : null],
                'diagnosis' => [
                    'top_skus' => array_map(fn ($p, $c) => ['sku' => self::sku($p), 'share' => $c / $lines], array_keys($top), $top),
                    'concentration' => $lines ? array_sum(array_slice($skuLines, 0, 2)) / $lines : null,
                    'missing' => array_slice($missing, 0, 3),
                    'focus' => ['name' => $focus['name'], 'rep' => $pen($repFocus, $n), 'area' => $pen($areaFocus, $areaOrders)],
                ],
                'priority_skus' => $priority, 'outlets' => $opps,
                'support_person' => DB::table('rep_supervisors')->where('rep_key', $k)->value('supervisor'),
                'outcome' => ['prev' => $dayStats($prev), 'day' => $dayStats($day)],
                'plan' => $plan($saved[$day][$k] ?? null), 'plan_prev' => $plan($prev ? ($saved[$prev][$k] ?? null) : null),
                'script' => $script,
            ];
        }

        return $out;
    }
}
