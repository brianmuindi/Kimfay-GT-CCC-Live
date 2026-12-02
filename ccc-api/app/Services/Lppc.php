<?php

namespace App\Services;

use Illuminate\Support\Facades\DB;

/**
 * LPPC coaching: per rep, lines per order (outlet that bought), the share of one-line orders,
 * categories per order and the week's trend; the outlets that took a single line, with the line to add;
 * and a morning WhatsApp message per rep built from a day's one-line orders.
 */
class Lppc
{
    private const MAX_IN_MESSAGE = 8;

    /** The line to offer an outlet that bought only $category. */
    public static function nextLine(string $category): string
    {
        return Summary::CROSS[$category][0] ?? ($category === 'TOILET PAPER' ? 'SERVIETTES' : 'TOILET PAPER');
    }

    private static function label(string $cat): string
    {
        return strtolower($cat);
    }

    /** @param array $dash a computed dashboard (Metrics::compute) for the day and area */
    public static function build(array $dash, array $s): array
    {
        $day = $dash['day'];
        $reps = array_values(array_filter($dash['reps'] ?? [], fn ($r) => empty($r['on_leave']) || $r['actual_visits'] > 0));
        $keys = array_column($reps, 'key');
        $prev = null;
        foreach (Metrics::availableDays() as $d) {
            if ($d < $day) {
                $prev = $d;
                break;
            }
        }
        $mon = date('Y-m-d', strtotime('monday this week', strtotime($day)));
        $from = $prev && $prev < $mon ? $prev : $mon;

        // every order (rep + day + outlet) from the start of the week, or the previous selling day if earlier
        $calls = [];
        if ($keys) {
            foreach (DB::table('order_lines')->whereIn('rep_key', $keys)->where('data_date', '>=', $from)->where('data_date', '<=', $day)
                ->orderBy('entry_time')->get(['rep_key', 'data_date', 'customer_id', 'customer_name', 'category', 'product', 'value', 'entry_time']) as $l) {
                $c = &$calls[$l->rep_key][$l->data_date][$l->customer_id];
                $c ??= ['name' => $l->customer_name, 'lines' => 0, 'cats' => [], 'value' => 0.0, 'product' => $l->product, 'time' => substr((string) $l->entry_time, 11, 5) ?: null];
                $c['lines']++;
                $c['cats'][$l->category] = true;
                $c['value'] += (float) $l->value;
                unset($c);
            }
        }

        $stats = function (array $list): array {
            $n = count($list);
            $lines = array_sum(array_column($list, 'lines'));

            return ['orders' => $n, 'lines' => $lines, 'lppc' => $n ? $lines / $n : null,
                'single' => count(array_filter($list, fn ($c) => $c['lines'] === 1)),
                'single_share' => $n ? count(array_filter($list, fn ($c) => $c['lines'] === 1)) / $n : null,
                'four_plus_share' => $n ? count(array_filter($list, fn ($c) => $c['lines'] >= 4)) / $n : null,
                'cats_per_order' => $n ? array_sum(array_map(fn ($c) => count($c['cats']), $list)) / $n : null];
        };
        $oneLiners = function (array $list): array {
            $out = [];
            foreach ($list as $c) {
                if ($c['lines'] === 1) {
                    $cat = array_key_first($c['cats']);
                    $out[] = ['outlet' => ucwords(strtolower(trim((string) $c['name']))), 'bought' => self::label($cat), 'product' => $c['product'], 'value' => round($c['value'], 2), 'offer' => self::label(self::nextLine($cat)), 'time' => $c['time']];
                }
            }

            return $out;
        };

        $weekDays = array_values(array_filter(Metrics::availableDays(), fn ($d) => $d >= $mon && $d <= $day));
        sort($weekDays);
        $rows = [];
        $all = ['day' => [], 'prev' => []];
        foreach ($reps as $r) {
            $k = $r['key'];
            $today = $calls[$k][$day] ?? [];
            $before = $prev ? ($calls[$k][$prev] ?? []) : [];
            $all['day'] = array_merge($all['day'], array_values($today));
            $all['prev'] = array_merge($all['prev'], array_values($before));
            $week = [];
            foreach ($weekDays as $d) {
                $st = $stats($calls[$k][$d] ?? []);
                $week[] = ['day' => $d, 'label' => date('D', strtotime($d)), 'lppc' => $st['lppc'] !== null ? round($st['lppc'], 2) : null, 'orders' => $st['orders']];
            }
            $rows[] = ['key' => $k, 'rep' => $r['rep'], 'subregion' => $r['subregion'], 'target' => $r['lppc_target'] ? round($r['lppc_target'], 1) : null,
                'today' => $stats($today), 'prev' => $stats($before), 'week' => $week,
                'one_liners' => $oneLiners($today), 'one_liners_prev' => $oneLiners($before)];
        }
        // the reps who most need help first: most one-line orders, then lowest LPPC
        usort($rows, fn ($a, $b) => [$b['today']['single'], $a['today']['lppc'] ?? 99] <=> [$a['today']['single'], $b['today']['lppc'] ?? 99]);

        return [
            'day' => $day, 'day_label' => date('D j M', strtotime($day)), 'prev_day' => $prev, 'prev_label' => $prev ? date('D j M', strtotime($prev)) : null,
            'benchmark' => $s['thresholds']['lppc']['good'] ?? 4,
            'team' => ['today' => $stats($all['day']), 'prev' => $stats($all['prev'])],
            'reps' => $rows,
            'repair' => (object) LppcRepair::plans($reps, $day, $prev, $s),
            'fix_today' => self::fixToday($rows),
            'messages' => ['day' => self::messages($rows, 'today', 'one_liners', date('l j M', strtotime($day)), $s),
                'prev' => $prev ? self::messages($rows, 'prev', 'one_liners_prev', date('l j M', strtotime($prev)), $s) : []],
        ];
    }

    /**
     * Today's one-line orders, per rep, with the time each went in: while the rep is still on the route,
     * a call can still get the next line added (phone the shop, or top up before delivery).
     */
    private static function fixToday(array $rows): array
    {
        $out = [];
        foreach ($rows as $r) {
            $list = $r['one_liners'];
            if (! $list) {
                continue;
            }
            usort($list, fn ($a, $b) => strcmp($b['time'] ?? '', $a['time'] ?? ''));
            $first = explode(' ', $r['rep'])[0];
            $lines = array_map(fn ($o) => "• {$o['outlet']}".($o['time'] ? ' ('.Metrics::clock($o['time']).')' : '').": {$o['bought']} only → add {$o['offer']}", array_slice($list, 0, 6));
            $text = "Hi {$first}, ".count($list).' of your orders today '.(count($list) === 1 ? 'has' : 'have')." only one line:\n".implode("\n", $lines).(count($list) > 6 ? "\n…and ".(count($list) - 6).' more.' : '')
                ."\n\nIf you're still nearby or can call them, add the line before the order is delivered. From now on, offer the second line before you close every order.";
            $out[] = ['key' => $r['key'], 'rep' => $r['rep'], 'count' => count($list), 'latest' => $list[0]['time'] ?? null, 'items' => array_slice($list, 0, 6), 'text' => $text];
        }
        usort($out, fn ($a, $b) => [$b['count'], $b['latest']] <=> [$a['count'], $a['latest']]);

        return $out;
    }

    /** One WhatsApp message per rep who sold that day, built from their one-line orders. */
    private static function messages(array $rows, string $when, string $listKey, string $dayLabel, array $s): array
    {
        $bench = $s['thresholds']['lppc']['good'] ?? 4;
        $out = [];
        foreach ($rows as $r) {
            $st = $r[$when];
            if (! $st['orders']) {
                continue;
            }
            $first = explode(' ', $r['rep'])[0];
            $lppc = number_format((float) $st['lppc'], 1);
            $list = $r[$listKey];
            if ($list) {
                $lines = array_map(fn ($o) => "• {$o['outlet']}: took {$o['bought']} only → offer {$o['offer']}", array_slice($list, 0, self::MAX_IN_MESSAGE));
                $more = count($list) - self::MAX_IN_MESSAGE;
                $text = "Good morning {$first}! On {$dayLabel}, ".count($list).' of your '.$st['orders'].' orders had only one line:'."\n"
                    .implode("\n", $lines).($more > 0 ? "\n…and $more more." : '')."\n\n"
                    ."When you see them next, add the line after the arrow before you leave. Today's aim: no one-line orders and {$bench}+ lines per order (your LPPC was {$lppc}). Go well!";
            } else {
                $text = "Good morning {$first}! On {$dayLabel} every one of your {$st['orders']} orders had two or more lines (LPPC {$lppc}). "
                    .($st['lppc'] >= $bench ? 'Well done, keep it up today.' : "Today, push for {$bench}+ lines per order: offer serviettes, foil and cling film with every toilet paper order.");
            }
            $out[] = ['key' => $r['key'], 'rep' => $r['rep'], 'one_liners' => count($list), 'text' => $text];
        }

        return $out;
    }
}
