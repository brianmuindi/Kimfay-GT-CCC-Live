<?php

namespace App\Services;

use Illuminate\Support\Facades\DB;

/** App settings with defaults, stored as JSON in the settings table under key 'app'. */
class AppSettings
{
    public const DEFAULTS = [
        'app_name' => 'GT Commercial Control Centre',
        'checkpoints' => [
            ['time' => '09:00', 'focus' => 'Rep activation and expected visits'],
            ['time' => '11:00', 'focus' => 'Check-ins, Productivity, LPPC and sales progress'],
            ['time' => '14:00', 'focus' => 'Regional ranking, focus line performance and issue resolution'],
            ['time' => '16:30', 'focus' => 'Final performance, unresolved issues and action closure'],
        ],
        'notify_lead_minutes' => 10,
        'day_start' => '08:00',
        // a rep's first check-in should be in by this time
        'first_checkin_by' => '09:00',
        'day_end' => '17:00',
        'working_weekdays' => [1, 2, 3, 4, 5, 6],
        'selling_days' => [],
        'active_window_minutes' => 45,
        'thresholds' => [
            'achievement' => ['label' => 'Target achievement (share of pace)', 'good' => 0.8, 'watch' => 0.5],
            'checkin_rate' => ['label' => 'Check-in completion (share of pace)', 'good' => 0.8, 'watch' => 0.6],
            'productivity' => ['label' => 'Productivity', 'good' => 0.9, 'watch' => 0.75],
            'lppc' => ['label' => 'LPPC', 'good' => 4.0, 'watch' => 3.0],
            'focus' => ['label' => 'Focus line achievement (share of pace)', 'good' => 0.8, 'watch' => 0.5],
        ],
        // Leaderboard overall score: each KPI scored against its own target (1.0 = on target, capped at 'cap'),
        // then weighted. Weights are percentages; a KPI with weight 0 is shown but not scored.
        'leaderboard' => [
            // 'hit': a KPI on target scores its full weight, otherwise 0. 'ratio': it scores value ÷ target (capped at 'cap').
            'mode' => 'hit',
            'cap' => 1.2,
            'kpis' => [
                'achievement' => ['label' => '% of target', 'weight' => 25, 'target' => 1.0],
                'productivity' => ['label' => 'Productivity', 'weight' => 25, 'target' => 0.9],
                'lppc' => ['label' => 'LPPC', 'weight' => 25, 'target' => 4.0],
                'coverage' => ['label' => 'Coverage', 'weight' => 25, 'target' => 1.0],
                'contribution' => ['label' => 'Sales contribution (vs the average rep)', 'weight' => 0, 'target' => 1.0],
            ],
        ],
        // MyGTApp targets and the Road to 30K goals. All editable by admins in Settings.
        'mygt' => [
            'adherence_target' => 0.9,          // route adherence: planned outlets visited ÷ planned
            'active_target' => null,            // active customers per rep per month, used when the targets file has none
            'active_per_day' => 25,             // every rep, every route day: at least this many outlets buying
            'coverage_per_day' => 25,           // expected coverage: every rep, every day worked, at least this many different outlets visited
            // reps here work their routes in turn (week 1, 2, 3, then 1 again): the day's route is detected from their visits
            'rotation_subregions' => ['Upper Mountain', 'Lower Mountain', 'Nairobi West'],
            'dormant_days' => 30,               // an outlet on today's plan "hasn't bought" after this many days
            'order_grace' => 3,                 // 80/20: days after an outlet's usual buying day before it counts as overdue
            'road' => [
                'title' => 'Road to 30K',
                'goal' => 30000,                // outlets served (bought) in a month, nationwide
                'goal_month' => '2027-12',      // 'Y-m' when the goal should be reached
                'regions' => [],                // region => monthly outlet goal at goal_month
                'mapped_outlets' => null,       // known outlets on no DSR route (from a census), shown as a lever
                'new_routes_outlets' => null,   // outlets expected from new routes and DSRs, shown as a lever (else worked out from the routes)
                'growth' => [],                 // region => its own growth factor (else the national goal ÷ all reps' outlets served)
                'route_stretch' => 0.2,         // a rep's goal is capped at the outlets on their routes, plus this much for outlets added to them
                'rep_min' => 250,               // no rep's goal is below this, whatever the region
                'rep_max' => 400,               // and none is above this; the rest goes to others in the region, then new routes
                'baseline_from' => '2026-10',   // the baseline: unique outlets that bought at least once in these months
                'baseline_to' => '2026-11',
            ],
        ],
        'regions' => [
            'Lake Region' => ['West Nyanza', 'South Nyanza'],
            'Coast' => ['North Coast', 'South Coast', 'West Coast', 'Mombasa Island', 'Coast (not yet assigned)'],
        ],
        // SFA region names shown differently in the CCC.
        'subregion_names' => ['Nairobi Cbd' => 'Nairobi CBD', 'Coast' => 'Coast (not yet assigned)'],
        // Rep (SFA name, upper case) -> CCC subregion. Takes priority over the SFA region on the sales report.
        'rep_assignments' => ['BETH MUTHONI' => 'West Coast'],
        'default_region' => 'Lake Region',
        'target_cover' => ['EVANS RUOTI' => 'EVERLYNE AWITI OTIENDE'],
        'focus_lines' => [
            ['name' => 'TP + Serviettes', 'categories' => ['TOILET PAPER', 'SERVIETTES'], 'brands' => [], 'target_metric' => 'tp_serv'],
            ['name' => 'Kim-Fay brands', 'categories' => [], 'brands' => ['TISHU POA', 'COSY POA', 'COSY', 'SIFA', 'FAY'], 'target_metric' => null],
        ],
        'playbook' => [
            'Low productivity' => ['Investigate unsuccessful visits and customer objections', 'CCC / Rep / Supervisor'],
            'Low LPPC' => ['Review product range and cross-selling opportunities', 'Rep / Supervisor'],
            'Low focus sales' => ['Confirm availability and identify missed selling opportunities', 'Rep / Distributor'],
            'Low check-ins' => ['Confirm route progress and reported challenges', 'CCC / Supervisor'],
            'Stock or delivery challenges' => ['Validate issue and arrange corrective action', 'Distributor / Logistics'],
            'Not active' => ["Confirm the rep's status and whether the route needs cover", 'CCC / Supervisor'],
            'Behind target' => ['Agree the outlets and orders needed to close the gap by the closing checkpoint', 'Rep / Supervisor'],
            'Off-route request' => ['Confirm the route allocation and correct it in the route plan', 'CCC / Supervisor'],
            'No recent activity' => ['Call the rep: confirm they are visiting outlets, and if they are, have them sync the SFA app', 'Supervisor'],
            'Late sync' => ['Ask the rep to sync the SFA app after every visit, and check their phone has data and charge', 'Supervisor'],
            'No new sales' => ['Find out why orders have stalled since the last upload and agree next outlets', 'Rep / Supervisor'],
        ],
    ];

    /** Keys whose value replaces the default whole instead of merging. */
    private const REPLACE = ['regions', 'selling_days', 'target_cover', 'playbook', 'checkpoints', 'focus_lines', 'working_weekdays', 'subregion_names', 'rep_assignments'];

    public static function load(): array
    {
        $row = DB::table('settings')->where('key', 'app')->value('value');
        $own = $row ? json_decode($row, true) : [];
        $out = self::DEFAULTS;
        foreach ($own as $k => $v) {
            if (is_array($v) && isset($out[$k]) && is_array($out[$k]) && ! in_array($k, self::REPLACE, true) && ! array_is_list($v)) {
                $out[$k] = array_replace_recursive($out[$k], $v);
            } else {
                $out[$k] = $v;
            }
        }

        return $out;
    }

    public static function save(array $values): array
    {
        $row = DB::table('settings')->where('key', 'app')->value('value');
        $own = $row ? json_decode($row, true) : [];
        $own = array_merge($own, $values);
        DB::table('settings')->updateOrInsert(['key' => 'app'], ['value' => json_encode($own)]);

        return self::load();
    }

    /** Selling days in a 'Y-m' month: an override, else working weekdays counted (ISO 1 = Monday). */
    public static function sellingDays(array $s, string $month): int
    {
        if (isset($s['selling_days'][$month])) {
            return max(1, (int) $s['selling_days'][$month]);
        }
        [$y, $m] = array_map('intval', explode('-', $month));
        $days = cal_days_in_month(CAL_GREGORIAN, $m, $y);
        $n = 0;
        for ($d = 1; $d <= $days; $d++) {
            if (in_array((int) date('N', mktime(0, 0, 0, $m, $d, $y)), $s['working_weekdays'], true)) {
                $n++;
            }
        }

        return max(1, $n);
    }

    /** The CCC subregion for a rep: their assignment if an admin set one, else the SFA region (renamed if needed). */
    public static function subregionOf(array $s, string $repKey, string $sfaSubregion): string
    {
        $assigned = $s['rep_assignments'][$repKey] ?? null;
        if ($assigned) {
            return $assigned;
        }

        return $s['subregion_names'][$sfaSubregion] ?? $sfaSubregion;
    }

    public static function regionOf(array $s, string $subregion): string
    {
        foreach ($s['regions'] as $region => $subs) {
            if (in_array($subregion, $subs, true)) {
                return $region;
            }
        }

        return $subregion;
    }
}
