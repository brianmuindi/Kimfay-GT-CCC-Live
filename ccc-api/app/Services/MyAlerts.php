<?php

namespace App\Services;

/**
 * MyGTApp alerts for managers, region by region (admin and NSM: every region; RSM: their regions; ASM: their subregions).
 *  - Late check-ins: first check-in after the "first check-in by" time in Settings (9:00 AM).
 *  - Not checked in by noon: no check-in by 12:00, leaving out reps on leave (approved or pending).
 *  - End of day (from the last checkpoint, 4:30 PM): each region's performance, and a leaderboard by the overall score
 *    (one point for each KPI on target: % of target 100%, productivity 90%, LPPC 4, coverage 100%; scored as a share of the KPIs that apply).
 * Each block carries a ready WhatsApp message.
 */
class MyAlerts
{
    public const NOON = '12:00';

    public static function build(array $s, string $day, ?Scope $scope): array
    {
        $isToday = $day === date('Y-m-d');
        $nowMin = $isToday ? (int) date('G') * 60 + (int) date('i') : 24 * 60;
        $by = Ingest::toMin($s['first_checkin_by'] ?? '09:00');
        $noon = Ingest::toMin(self::NOON);
        $eod = Ingest::toMin(end($s['checkpoints'])['time'] ?? '16:30');
        $th = $s['thresholds'];
        $dayLabel = date('D j M', strtotime($day));

        $regions = [];
        foreach (array_keys(Metrics::regionsForDay($s, $day, $scope)) as $region) {
            $sig = $scope ? $scope->signature : 'all';
            $d = DashboardCache::remember('dash:'.md5(json_encode([$day, $region, null, $sig])), fn () => Metrics::compute($day, $region, null, $scope));
            if (! empty($d['empty'])) {
                continue;
            }
            $late = $missing = $rows = [];
            foreach ($d['reps'] as $r) {
                $first = $r['first_checkin'] ? Ingest::toMin($r['first_checkin']) : null;
                if ($first !== null && $first > $by) {
                    $late[] = ['rep' => $r['rep'], 'subregion' => $r['subregion'], 'time' => Metrics::clock($r['first_checkin']), 'late_by' => $first - $by];
                }
                // no check-in by noon: the first check-in came after 12:00, or hasn't happened; reps on leave are left out
                $onLeave = ! empty($r['leave']);
                if (! $onLeave && $nowMin >= $noon && ($first === null || $first > $noon)) {
                    $missing[] = ['rep' => $r['rep'], 'subregion' => $r['subregion'], 'since' => $first === null ? null : Metrics::clock($r['first_checkin']),
                        'note' => $r['status_note'] ? trim($r['status_note']['category'].($r['status_note']['notes'] ? ': '.$r['status_note']['notes'] : '')) : null,
                        'planned' => $r['planned_visits']];
                }
                if ($r['actual_visits'] > 0) {
                    $kpis = [];
                    if ($r['daily_target']) {
                        $kpis[] = ($r['achievement'] ?? 0) >= 1;
                    }
                    if ($r['actual_visits'] >= 5) {
                        $kpis[] = ($r['productivity'] ?? 0) >= $th['productivity']['good'] - 1e-9;
                    }
                    if ($r['orders'] >= 3) {
                        $kpis[] = ($r['lppc'] ?? 0) >= $th['lppc']['good'] - 1e-9;
                    }
                    if ($r['planned_visits'] > 0) {
                        $kpis[] = ($r['checkin_rate'] ?? 0) >= 1 - 1e-9;
                    }
                    $rows[] = ['rep' => $r['rep'], 'subregion' => $r['subregion'], 'score' => $kpis ? round(count(array_filter($kpis)) / count($kpis) * 100) : 0,
                        'sales' => $r['sales'], 'achievement' => $r['achievement'], 'lppc' => $r['lppc'], 'productivity' => $r['productivity']];
                }
            }
            usort($late, fn ($a, $b) => $b['late_by'] <=> $a['late_by']);
            usort($rows, fn ($a, $b) => [$b['score'], $b['sales']] <=> [$a['score'], $a['sales']]);
            $area = collect($d['areas'])->firstWhere('level', 'region') ?? ($d['areas'][0] ?? []);
            $regions[] = [
                'region' => $region, 'reps' => count($d['reps']), 'as_of' => $d['as_of_label'],
                'late' => $late, 'missing' => $missing,
                'performance' => ['sales' => $area['sales'] ?? 0, 'target' => $area['daily_target'] ?? null, 'achievement' => $area['achievement'] ?? null,
                    'lppc' => $area['lppc'] ?? null, 'productivity' => $area['productivity'] ?? null, 'coverage' => $area['checkin_rate'] ?? null,
                    'active' => $area['reps_active'] ?? null, 'total' => $area['reps_total'] ?? null],
                'top' => array_slice($rows, 0, 5), 'bottom' => count($rows) > 5 ? array_reverse(array_slice($rows, -5)) : [],
            ];
        }

        $pct = fn ($v) => $v === null ? '—' : round($v * 100).'%';
        $kes = fn ($v) => 'KES '.($v >= 1e6 ? round($v / 1e6, 2).'M' : round($v / 1e3, 1).'K');
        $msgLate = "*Late check-ins, $dayLabel* (after ".Metrics::clock($s['first_checkin_by'] ?? '09:00').")\n";
        $msgMissing = "*Not checked in by noon, $dayLabel* (not on leave)\n";
        $msgEod = "*End of day, $dayLabel*\n";
        foreach ($regions as $g) {
            if ($g['late']) {
                $msgLate .= "\n_{$g['region']}_\n".implode("\n", array_map(fn ($x) => "• {$x['rep']} ({$x['subregion']}): {$x['time']}", $g['late']))."\n";
            }
            if ($g['missing']) {
                $msgMissing .= "\n_{$g['region']}_\n".implode("\n", array_map(fn ($x) => "• {$x['rep']} ({$x['subregion']})".($x['since'] ? ": first check-in {$x['since']}" : ': no check-in yet').($x['note'] ? " · {$x['note']}" : ''), $g['missing']))."\n";
            }
            $p = $g['performance'];
            $msgEod .= "\n_{$g['region']}_: ".$kes($p['sales']).($p['target'] ? ' ('.$pct($p['achievement']).' of target)' : '').", LPPC ".($p['lppc'] !== null ? number_format($p['lppc'], 2) : '—')
                .', productivity '.$pct($p['productivity']).', coverage '.$pct($p['coverage'])."\n"
                .($g['top'] ? '🏆 '.implode(', ', array_map(fn ($x, $i) => ($i + 1).". {$x['rep']} ({$x['score']})", $g['top'], array_keys($g['top'])))."\n" : '')
                .($g['bottom'] ? '⚠️ Lowest: '.implode(', ', array_map(fn ($x) => "{$x['rep']} ({$x['score']})", $g['bottom']))."\n" : '');
        }

        return [
            'day' => $day, 'day_label' => $dayLabel, 'is_today' => $isToday, 'now' => $isToday ? date('H:i') : null,
            'first_checkin_by' => $s['first_checkin_by'] ?? '09:00', 'noon' => self::NOON, 'eod' => end($s['checkpoints'])['time'] ?? '16:30',
            'noon_ready' => $nowMin >= $noon, 'eod_ready' => $nowMin >= $eod,
            'counts' => ['late' => array_sum(array_map(fn ($g) => count($g['late']), $regions)), 'missing' => array_sum(array_map(fn ($g) => count($g['missing']), $regions))],
            'regions' => $regions,
            'messages' => ['late' => trim($msgLate), 'missing' => trim($msgMissing), 'eod' => trim($msgEod)],
        ];
    }
}
