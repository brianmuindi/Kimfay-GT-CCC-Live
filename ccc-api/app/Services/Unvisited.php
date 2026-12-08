<?php

namespace App\Services;

use Illuminate\Support\Facades\DB;

/**
 * MyGTApp "Unvisited": outlets on a rep's route plan (PJP) for a day that the rep didn't check in at, from the SFA sync.
 * Grouped by region, then rep, then outlet with the dates it was missed. Days a rep was on leave (approved or pending)
 * or after they left are left out. Today's misses are outlets not visited yet.
 */
class Unvisited
{
    public static function build(array $s, string $period, string $day, ?Scope $scope, ?string $onlyRep = null): array
    {
        $from = match ($period) {
            'week' => date('Y-m-d', strtotime('monday this week', strtotime($day))),
            'month' => date('Y-m-01', strtotime($day)),
            default => $day,
        };
        $available = DB::table('unvisited_outlets')->exists();
        $q = DB::table('unvisited_outlets')->where('data_date', '>=', $from)->where('data_date', '<=', $day);
        if ($onlyRep !== null) {
            $q->where('rep_key', $onlyRep);
        }
        $rows = $q->orderBy('data_date')->get();

        // the rep's subregion as on their latest sales report
        $rawSub = [];
        foreach (DB::table('rep_snapshots')->whereIn('rep_key', $rows->pluck('rep_key')->unique()->values()->all())->orderBy('snapshot_id')->get(['rep_key', 'subregion']) as $x) {
            $rawSub[$x->rep_key] = $x->subregion;
        }
        $leave = [];
        foreach (DB::table('leave_requests')->whereNotIn('status', ['Rejected', 'Declined', 'Cancelled', 'Canceled'])->get() as $l) {
            $a = $l->status === 'Approved' ? ($l->approved_start ?: $l->request_start) : $l->request_start;
            $b = $l->status === 'Approved' ? ($l->approved_end ?: $l->request_end) : $l->request_end;
            if ($a) {
                $leave[$l->rep_key][] = [substr($a, 0, 10), substr($b ?: $a, 0, 10)];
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

        $g = [];
        $skipped = [];
        foreach ($rows as $r) {
            $d = $r->data_date;
            if ((isset($exits[$r->rep_key]) && $exits[$r->rep_key] <= $d) || $onLeave($r->rep_key, $d)) {
                $skipped[$r->rep_key.'|'.$d] = true;
                continue;
            }
            $sub = AppSettings::subregionOf($s, $r->rep_key, $rawSub[$r->rep_key] ?? (string) $r->sfa_region);
            if ($scope && ! $scope->allows($sub)) {
                continue;
            }
            $region = AppSettings::regionOf($s, $sub);
            $rep = &$g[$region][$r->rep_key];
            $rep ??= ['key' => $r->rep_key, 'rep' => $r->rep, 'subregion' => $sub, 'count' => 0, 'outlets' => []];
            $rep['count']++;
            $o = &$rep['outlets'][$r->shop_id];
            $o ??= ['shop_id' => $r->shop_id, 'shop' => MyRoute::tidy($r->shop_name) ?: 'Outlet '.$r->shop_id, 'route' => $r->route, 'dates' => []];
            $o['dates'][] = ['day' => $d, 'label' => date('D j M', strtotime($d))];
            unset($rep, $o);
        }

        // lapsed outlets (no order since the 1st of two months back, not confirmed trading) aren't "unvisited":
        // they're counted apart, with how many days since their last order (or since order history starts)
        $ids = [];
        foreach ($g as $reps) {
            foreach ($reps as $rep) {
                foreach (array_keys($rep['outlets']) as $id) {
                    $ids[(string) $id] = true;
                }
            }
        }
        $tagLapsed = ActiveRoute::available() && $ids;
        $active = $tagLapsed ? ActiveRoute::activeShops(array_keys($ids), $day) : [];
        $lastOrder = [];
        if ($tagLapsed) {
            foreach (array_chunk(array_keys(array_diff_key($ids, $active)), 800) as $chunk) {
                foreach (DB::table('order_lines')->whereIn('customer_id', $chunk)->where('data_date', '<=', $day)->groupBy('customer_id')->selectRaw('customer_id, max(data_date) d')->get() as $o) {
                    $lastOrder[(string) $o->customer_id] = $o->d;
                }
            }
        }
        $historyFrom = $tagLapsed ? (string) DB::table('order_lines')->min('data_date') : null;
        $daysTo = fn (string $d) => (int) round((strtotime($day) - strtotime($d)) / 86400);

        $regions = [];
        foreach ($g as $region => $reps) {
            $list = [];
            foreach ($reps as $rep) {
                $open = [];
                $lapsed = [];
                foreach ($rep['outlets'] as $id => $o) {
                    if ($tagLapsed && ! isset($active[(string) $id])) {
                        $last = $lastOrder[(string) $id] ?? null;
                        $lapsed[] = $o + ['lapsed' => true, 'last_order' => $last,
                            'lapsed_days' => $last ? $daysTo($last) : ($historyFrom ? $daysTo($historyFrom) : null), 'lapsed_plus' => $last === null];
                    } else {
                        $open[] = $o + ['lapsed' => false];
                    }
                }
                usort($open, fn ($a, $b) => [count($b['dates']), $a['shop']] <=> [count($a['dates']), $b['shop']]);
                usort($lapsed, fn ($a, $b) => [$a['lapsed_days'] ?? 9999, $a['shop']] <=> [$b['lapsed_days'] ?? 9999, $b['shop']]);
                $count = array_sum(array_map(fn ($o) => count($o['dates']), $open));
                $list[] = ['outlets' => $open, 'distinct' => count($open), 'count' => $count, 'lapsed' => $lapsed, 'lapsed_count' => count($lapsed)] + $rep;
            }
            usort($list, fn ($a, $b) => [$b['distinct'], $b['count']] <=> [$a['distinct'], $a['count']]);
            $regions[] = ['region' => $region, 'count' => array_sum(array_column($list, 'count')), 'distinct' => array_sum(array_column($list, 'distinct')),
                'lapsed' => array_sum(array_column($list, 'lapsed_count')), 'reps' => $list];
        }
        usort($regions, fn ($a, $b) => [$b['distinct'], $b['count']] <=> [$a['distinct'], $a['count']]);

        return [
            'available' => $available, 'period' => $period, 'from' => $from, 'to' => $day, 'is_today' => $day === date('Y-m-d'),
            'label' => match ($period) { 'week' => 'This week', 'month' => date('F', strtotime($day)), default => date('D j M', strtotime($day)) },
            'total' => array_sum(array_column($regions, 'count')), 'distinct' => array_sum(array_column($regions, 'distinct')),
            'lapsed' => array_sum(array_column($regions, 'lapsed')), 'active_since' => $tagLapsed ? ActiveRoute::since($day) : null,
            'leave_days_left_out' => count($skipped), 'regions' => $regions,
        ];
    }
}
