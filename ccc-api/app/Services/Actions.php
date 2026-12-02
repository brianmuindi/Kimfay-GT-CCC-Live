<?php

namespace App\Services;

use Illuminate\Support\Facades\DB;

/**
 * "Act on before the next checkpoint": one ranked list per region and per subregion.
 *
 * Order: overdue cases first, then reps by shillings at stake (gap to pace, or the whole target
 * for a rep who hasn't started), then reps whose problems carry no shilling gap.
 * Each item carries its evidence, every problem the rep has, the person to call (their supervisor),
 * a short action with a real deadline, and how many orders would close the gap.
 * Reps already logged as an open issue, or dismissed since the last upload, leave the list.
 */
class Actions
{
    /** Severity order: the first flag a rep has is the headline. */
    private const ORDER = ['Not active', 'Leave not approved', 'Behind target', 'No recent activity', 'No new sales', 'Late sync', 'Low check-ins', 'Low productivity', 'Low LPPC', 'Low focus sales'];

    public const SHORT = [
        'Not active' => 'Confirm their status and cover the route',
        'Leave not approved' => 'Ask the ASM / RSM to approve or decline the leave in the SFA today',
        'Behind target' => 'Agree the outlets and orders that close the gap',
        'No recent activity' => 'Call: are they visiting outlets, or does the app need to sync?',
        'Late sync' => 'Ask them to sync the app after every visit',
        'No new sales' => 'Find out why orders have stalled',
        'Low check-ins' => 'Confirm route progress and challenges',
        'Low productivity' => 'Review unsuccessful visits and objections',
        'Low LPPC' => 'Push range and cross-selling on each order',
        'Low focus sales' => 'Check stock and push the focus lines',
    ];

    /** Who acts, when the saved playbook has no line for a flag. */
    private const OWNER = ['Leave not approved' => 'ASM / RSM'];

    private const TONE = ['Not active' => 'act', 'Leave not approved' => 'watch', 'Behind target' => 'act', 'No recent activity' => 'watch', 'No new sales' => 'watch', 'Late sync' => 'watch'];

    /**
     * @param  array  $ctx  reps, issues, areas (name => [subregions]), settings, as_of, elapsed, day, prev_label, next_checkpoint
     * @return array area name => ['items' => [...], 'summary' => [...]]
     */
    public static function build(array $ctx): array
    {
        $s = $ctx['settings'];
        $th = $s['thresholds'];
        $asOf = $ctx['as_of'];
        $elapsed = $ctx['elapsed'];
        $next = $ctx['next_checkpoint'];
        $deadline = $next ? 'by '.$next['label'] : 'by close of day';
        $start = Ingest::toMin($s['day_start']);
        $end = Ingest::toMin($s['day_end']);
        $elapsedNext = $next ? max(0, min(1, (Ingest::toMin($next['time']) - $start) / max(1, $end - $start))) : 1.0;
        $sup = DB::table('rep_supervisors')->pluck('supervisor', 'rep_key')->all();
        $dismissed = DB::table('action_dismissals')->where('data_date', $ctx['day'])->where('until_after', '>=', $asOf)->pluck('rep_key')->flip()->all();
        $openIssues = [];
        foreach ($ctx['issues'] as $i) {
            if ($i['status'] !== 'Resolved' && $i['rep']) {
                $openIssues[$i['rep']] = true;
            }
        }
        $pb = $s['playbook'];
        $pct = fn ($v) => $v === null ? '—' : round($v * 100).'%';
        $kes = fn ($v) => 'KES '.($v >= 1e6 ? round($v / 1e6, 1).'M' : ($v >= 1e3 ? round($v / 1e3, 1).'K' : number_format($v)));

        $repItems = [];
        $hidden = [];
        foreach ($ctx['reps'] as $r) {
            $flags = $r['flags'];
            if ($r['quiet']) {
                $flags[] = 'No recent activity';
            }
            if ($r['late_sync']) {
                $flags[] = 'Late sync';
            }
            if (! empty($r['leave_pending'])) {
                $flags[] = 'Leave not approved';
            }
            if ($r['delta'] && $r['actual_visits'] > 0 && $r['delta']['sales'] <= 0) {
                $flags[] = 'No new sales';
            }
            if (! $flags) {
                continue;
            }
            $flags = array_values(array_intersect(self::ORDER, array_unique($flags)));
            $primary = $flags[0];
            if (isset($dismissed[$r['key']])) {
                $hidden[$r['subregion']]['dismissed'][] = $r['rep'];

                continue;
            }
            if (isset($openIssues[$r['rep']])) {
                $hidden[$r['subregion']]['logged'][] = $r['rep'];

                continue;
            }
            $target = $r['daily_target'] ?? 0;
            // a rep off on (pending) leave has nothing at stake: their target is already out of the area's
            $atStake = $r['on_leave'] ?? false ? 0 : ($r['actual_visits'] === 0 ? $target : max(0, -($r['pace_gap'] ?? 0)));
            $evidence = [];
            foreach ($flags as $f) {
                $evidence[] = match ($f) {
                    'Not active' => ($r['leave'] ? 'Leave request pending: '.$r['leave']['label'].' · ' : '').($r['status_note'] ? ucfirst(strtolower($r['status_note']['category'])).($r['status_note']['notes'] ? ': '.$r['status_note']['notes'] : '').' · ' : 'No check-in yet · ')
                        ."{$r['planned_visits']} outlets planned".($target ? ' · '.$kes($target).' target uncovered' : ''),
                    'Behind target' => $kes(-$r['pace_gap']).' behind pace · '.$pct($r['achievement']).' of target with '.$pct($elapsed).' of the day gone',
                    'No recent activity' => 'Nothing in the SFA since '.Metrics::clock($r['last_activity'] ?: '00:00').' ('.substr($r['state'], 12).'): '
                        .($r['late_sync'] ? 'likely a sync delay, given the late orders below' : "idle, or the app hasn't synced"),
                    'Late sync' => $r['late_sync']['orders'].' '.($r['late_sync']['orders'] === 1 ? 'order' : 'orders').' reached the SFA late today (up to '
                        .($r['late_sync']['max_minutes'] >= 60 ? intdiv($r['late_sync']['max_minutes'], 60).'h '.($r['late_sync']['max_minutes'] % 60).'m' : $r['late_sync']['max_minutes'].'m').' after the visit)',
                    'No new sales' => 'No new sales in the SFA since '.$r['delta']['since'].($r['late_sync'] ? ', possibly not synced yet' : ''),
                    'Low check-ins' => "{$r['actual_visits']} of {$r['planned_visits']} visits (".$pct($r['checkin_rate']).') with '.$pct($elapsed).' of the day gone',
                    'Low productivity' => "{$r['productive_calls']} of {$r['actual_visits']} visits bought (".$pct($r['productivity']).')',
                    'Low LPPC' => 'LPPC '.number_format((float) $r['lppc'], 1).($r['lppc_target'] ? ' (target '.number_format($r['lppc_target'], 1).')' : ''),
                    'Leave not approved' => $r['leave_pending']['category'].' '.$r['leave_pending']['dates'].($r['leave_pending']['requested'] ? ', requested '.$r['leave_pending']['requested'] : '')
                        .', still waiting for approval in the SFA'.($r['leave_pending']['starts_today_or_before'] ? ' · already off, so '.$r['planned_visits'].' outlets need cover' : ''),
                    'Low focus sales' => 'Not sold yet: '.implode(', ', array_keys(array_filter($r['focus'], fn ($x) => ! $x['cases']))),
                };
            }
            // Orders needed to be back on pace at the next checkpoint, at the rep's own average order (or the area's).
            $needed = $target && ! ($r['on_leave'] ?? false) ? $target * $elapsedNext - $r['sales'] : 0;
            $lp = $r['leave_pending'] ?? null;
            $message = $lp ? 'Hi'.($lp['supervisor'] ? ' '.explode(' ', $lp['supervisor'])[0] : '').", {$r['rep']}'s ".strtolower($lp['category'])." ({$lp['dates']})".($lp['requested'] ? ', requested '.$lp['requested'].',' : '')." is still pending in the SFA. "
                .'Please approve or decline it today, so the targets are right and we can plan cover for the '.$r['planned_visits'].' outlets. Thank you. – CCC' : null;
            $aov = $r['avg_order_value'] ?: null;
            $repItems[] = [
                'id' => 'rep:'.$r['key'], 'type' => 'rep', 'rep_key' => $r['key'], 'rep' => $r['rep'], 'subregion' => $r['subregion'],
                'supervisor' => $sup[$r['key']] ?? null, 'primary' => $primary, 'tone' => self::TONE[$primary] ?? 'watch',
                'flags' => array_map(fn ($f) => ['label' => $f, 'tone' => self::TONE[$f] ?? 'watch'], $flags),
                'evidence' => $evidence, 'at_stake' => round($atStake), 'needed_by_next' => $needed > 0 ? round($needed) : null,
                'avg_order_value' => $aov, 'action' => self::SHORT[$primary], 'action_full' => ($pb[$primary][0] ?? self::SHORT[$primary]),
                'owner' => $pb[$primary][1] ?? (self::OWNER[$primary] ?? 'Rep / Supervisor'), 'message' => $message, 'deadline' => $deadline, 'deadline_time' => $next['time'] ?? $s['day_end'], 'state' => $r['state'], 'sales' => $r['sales'],
                'issue_type' => $primary,
                'issue_detail' => implode('. ', $evidence).'.',
            ];
        }

        $issueItems = [];
        $seenCase = [];
        foreach ($ctx['issues'] as $i) {
            $sig = strtolower($i['rep'].'|'.$i['issue_type'].'|'.$i['detail'].'|'.$i['data_date']);
            if (! $i['overdue'] || isset($seenCase[$sig])) {
                continue;
            }
            $seenCase[$sig] = true;
            $issueItems[] = [
                'id' => 'issue:'.$i['id'], 'type' => 'issue', 'issue_id' => $i['id'], 'rep_key' => null, 'rep' => $i['rep'] ?: 'Whole area',
                'subregion' => $i['subregion'], 'supervisor' => $i['rep'] ? ($sup[Ingest::key($i['rep'])] ?? null) : null, 'primary' => 'Overdue case', 'tone' => 'act',
                'flags' => [['label' => 'Overdue case', 'tone' => 'act'], ['label' => $i['issue_type'], 'tone' => 'watch']],
                'evidence' => array_values(array_filter([$i['issue_type'].($i['detail'] ? ': '.$i['detail'] : ''), 'Was due '.$i['deadline_label'].' · '.$i['state']])),
                'at_stake' => null, 'needed_by_next' => null, 'avg_order_value' => null, 'action' => 'Chase the owner and close or re-date the case',
                'action_full' => $i['intervention'], 'owner' => $i['owner'], 'deadline' => 'now', 'state' => $i['status'], 'sales' => null,
            ];
        }

        $out = [];
        foreach ($ctx['areas'] as $name => $subs) {
            $items = array_values(array_filter($repItems, fn ($x) => in_array($x['subregion'], $subs, true)));
            $areaAov = array_filter(array_column(array_filter($ctx['reps'], fn ($r) => in_array($r['subregion'], $subs, true)), 'avg_order_value'));
            $areaAov = $areaAov ? array_sum($areaAov) / count($areaAov) : null;
            foreach ($items as &$x) {
                $aov = $x['avg_order_value'] ?: $areaAov;
                $x['orders_needed'] = ($x['needed_by_next'] && $aov) ? (int) ceil($x['needed_by_next'] / $aov) : null;
                $x['aov_used'] = $aov ? round($aov) : null;
            }
            unset($x);
            usort($items, fn ($a, $b) => [-$a['at_stake'], -count($a['flags']), $a['rep']] <=> [-$b['at_stake'], -count($b['flags']), $b['rep']]);
            $iss = array_values(array_filter($issueItems, fn ($x) => in_array($x['subregion'], $subs, true)));
            $logged = $dismissedNames = [];
            foreach ($subs as $sb) {
                $logged = array_merge($logged, $hidden[$sb]['logged'] ?? []);
                $dismissedNames = array_merge($dismissedNames, $hidden[$sb]['dismissed'] ?? []);
            }
            $all = array_merge($iss, $items);
            $out[$name] = [
                'items' => $all,
                'summary' => [
                    'count' => count($all), 'overdue' => count($iss), 'at_stake' => array_sum(array_map(fn ($x) => $x['at_stake'] ?? 0, $items)),
                    'not_active' => count(array_filter($items, fn ($x) => $x['primary'] === 'Not active')),
                    'logged' => $logged, 'dismissed' => $dismissedNames, 'deadline' => $deadline,
                ],
            ];
        }

        return $out;
    }
}
