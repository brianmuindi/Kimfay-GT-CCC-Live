<?php

namespace App\Services;

/**
 * Today against the previous selling day, for the region, each subregion and each rep.
 *  - same_time: the previous day at the same clock time (its latest upload at or before now, with
 *    orders cut off at that time), which is the fair comparison while the day is running;
 *  - close: the previous day's final figures.
 */
class Compare
{
    private const AREA = ['sales', 'daily_target', 'achievement', 'achievement_vs_pace', 'productivity', 'lppc', 'actual_visits',
        'planned_visits', 'checkin_rate', 'orders', 'avg_order_value', 'reps_active', 'reps_total', 'productive_calls', 'order_lines'];

    private const REP = ['sales', 'daily_target', 'achievement', 'achievement_vs_pace', 'productivity', 'lppc', 'actual_visits',
        'planned_visits', 'checkin_rate', 'orders', 'avg_order_value', 'productive_calls', 'outlets_bought', 'first_checkin'];

    public static function pick(?array $b, array $focusLines): ?array
    {
        if (! $b || ! empty($b['empty'])) {
            return null;
        }
        $areas = [];
        foreach ($b['areas'] as $a) {
            $x = array_intersect_key($a, array_flip(self::AREA));
            foreach ($focusLines as $fl) {
                $x['focus'][$fl] = $a['focus'][$fl]['cases'] ?? null;
            }
            $areas[$a['area']] = $x;
        }
        $reps = [];
        foreach ($b['_region_reps'] as $r) {
            $x = array_intersect_key($r, array_flip(self::REP));
            $x['active'] = $r['actual_visits'] > 0;
            foreach ($focusLines as $fl) {
                $x['focus'][$fl] = $r['focus'][$fl]['cases'] ?? null;
            }
            $reps[$r['key']] = $x;
        }

        return ['as_of' => $b['as_of'], 'as_of_label' => $b['as_of_label'], 'areas' => $areas, 'reps' => $reps];
    }

    public static function label(string $day): string
    {
        return date('D j M', strtotime($day));
    }
}
