<?php

namespace App\Services;

use DateTimeImmutable;
use Illuminate\Support\Facades\DB;

/** Everything the dashboard shows for one day and one region, computed in one place. */
class Metrics
{
    private static function ratio($a, $b): ?float
    {
        return $b ? $a / $b : null;
    }

    private static function tone(array $th, ?float $v): string
    {
        if ($v === null) {
            return 'none';
        }

        return $v >= $th['good'] ? 'good' : ($v >= $th['watch'] ? 'watch' : 'act');
    }

    public static function clock(string $hhmm): string
    {
        [$h, $m] = array_map('intval', explode(':', substr($hhmm, 0, 5)));

        return (($h % 12) ?: 12).':'.str_pad((string) $m, 2, '0', STR_PAD_LEFT).($h < 12 ? ' AM' : ' PM');
    }

    private static function minutesBetween(string $a, string $b): float
    {
        $fa = new DateTimeImmutable(substr(str_replace(' ', 'T', $a), 0, 16));
        $fb = new DateTimeImmutable(substr(str_replace(' ', 'T', $b), 0, 16));

        return ($fb->getTimestamp() - $fa->getTimestamp()) / 60;
    }

    private static function rows($q): array
    {
        return array_map(fn ($r) => (array) $r, $q->get()->all());
    }

    public static function availableDays(): array
    {
        return DB::table('snapshots')->distinct()->orderByDesc('data_date')->pluck('data_date')->all();
    }

    public static function regionsForDay(array $s, string $day, ?Scope $scope = null): array
    {
        $pairs = DB::table('rep_snapshots as rs')->join('snapshots as sn', 'sn.id', '=', 'rs.snapshot_id')
            ->where('sn.data_date', $day)->distinct()->get(['rs.rep_key', 'rs.subregion']);
        $subs = [];
        foreach ($pairs as $p) {
            $subs[AppSettings::subregionOf($s, $p->rep_key, $p->subregion)] = true;
        }
        $subs = array_keys($subs);
        sort($subs);
        // Keep each region's subregions in the order the settings list them.
        $order = [];
        foreach ($s['regions'] as $list) {
            foreach ($list as $i => $name) {
                $order[$name] = $i;
            }
        }
        usort($subs, fn ($a, $b) => [($order[$a] ?? 99), $a] <=> [($order[$b] ?? 99), $b]);
        if ($scope) {
            $subs = $scope->filter($subs);
        }
        $out = [];
        foreach ($subs as $sub) {
            $out[AppSettings::regionOf($s, $sub)][] = $sub;
        }
        uksort($out, fn ($a, $b) => [($a !== $s['default_region']), $a] <=> [($b !== $s['default_region']), $b]);

        return $out;
    }

    public static function schedule(array $s, array $snaps): array
    {
        $lead = (int) $s['notify_lead_minutes'];
        $out = [];
        foreach ($s['checkpoints'] as $c) {
            $n = Ingest::toMin($c['time']) - $lead;
            $got = array_values(array_map(fn ($x) => substr($x['pulled_at'], 11, 5), array_filter($snaps, fn ($x) => $x['slot'] === $c['time'])));
            $out[] = ['time' => $c['time'], 'label' => self::clock($c['time']), 'focus' => $c['focus'],
                'notify_at' => sprintf('%02d:%02d', intdiv($n, 60), $n % 60), 'uploaded' => (bool) $got, 'pulled' => $got ? end($got) : null];
        }

        return $out;
    }

    public static function publicSettings(array $s): array
    {
        return array_intersect_key($s, array_flip(['app_name', 'checkpoints', 'notify_lead_minutes', 'day_start', 'first_checkin_by', 'day_end', 'thresholds', 'regions',
            'default_region', 'target_cover', 'focus_lines', 'playbook', 'active_window_minutes', 'working_weekdays', 'selling_days']));
    }

    /** @var array<string, array> outlet history per day, shared by every region computed in one request */
    private static array $historyMemo = [];

    /**
     * Outlet history for coaching questions: regulars (bought on this weekday in the last 4 weeks)
     * and outlets seen in the last 60 days, to spot lapsed regulars and new outlets.
     * Covers every rep, so it is worked out once per request and reused for each region.
     */
    private static function outletHistory(string $day): array
    {
        // the same for every region and request until the data changes: cached with the dashboards
        return self::$historyMemo[$day] ??= DashboardCache::remember('outlethist:'.$day, fn () => (function () use ($day) {
            $sameDays = array_map(fn ($w) => date('Y-m-d', strtotime("$day -$w week")), [1, 2, 3, 4]);
            $regulars = $seen = $histDays = [];
            foreach (DB::table('order_lines')->whereIn('data_date', $sameDays)->groupBy('rep_key', 'customer_id')
                ->selectRaw('rep_key, customer_id, max(customer_name) as name')->get() as $x) {
                $regulars[$x->rep_key][$x->customer_id] = $x->name;
            }
            $from60 = date('Y-m-d', strtotime("$day -60 day"));
            foreach (DB::table('order_lines')->where('data_date', '>=', $from60)->where('data_date', '<', $day)->groupBy('rep_key', 'customer_id')
                ->selectRaw('rep_key, customer_id')->get() as $x) {
                $seen[$x->rep_key][$x->customer_id] = true;
            }
            foreach (DB::table('order_lines')->where('data_date', '>=', $from60)->where('data_date', '<', $day)->groupBy('rep_key')
                ->selectRaw('rep_key, count(distinct data_date) as n')->get() as $x) {
                $histDays[$x->rep_key] = (int) $x->n;
            }

            return [$regulars, $seen, $histDays];
        })());
    }

    public static function compute(?string $day, ?string $region, ?string $subregion, ?Scope $scope = null): array
    {
        $s = AppSettings::load();
        $days = self::availableDays();
        $day = $day ?: ($days[0] ?? date('Y-m-d'));
        $regions = self::regionsForDay($s, $day, $scope);
        if (! isset($regions[$region])) {
            $region = isset($regions[$s['default_region']]) ? $s['default_region'] : (array_key_first($regions));
        }
        $subs = $regions[$region] ?? [];
        if (! in_array($subregion, $subs, true)) {
            $subregion = null;
        }
        // Someone who can see only one subregion of this region is looking at that subregion, not the region.
        if ($scope && $scope->subregions !== null && count($subs) === 1) {
            $subregion = $subs[0];
        }
        $snaps = self::rows(DB::table('snapshots')->where('data_date', $day)->orderBy('pulled_at'));
        $base = ['day' => $day, 'days' => $days, 'regions' => (object) $regions, 'region' => $region, 'subregion' => $subregion,
            'subregions' => $subs, 'settings' => self::publicSettings($s), 'schedule' => self::schedule($s, $snaps),
            'cache' => DashboardCache::driver(), 'computed_at' => date('c')];
        if (! $snaps || ! $region) {
            return $base + ['empty' => true];
        }

        $out = $base + self::build($s, $day, $region, $subs, $subregion, $snaps, $scope);
        $focusLines = array_column($s['focus_lines'], 'name');

        // The previous selling day in the data, for the same region and the same access.
        $prevDay = null;
        foreach ($days as $x) {
            if ($x < $day) {
                $prevDay = $x;
                break;
            }
        }
        $cmp = null;
        if ($prevDay) {
            $prevSubs = self::regionsForDay($s, $prevDay, $scope)[$region] ?? [];
            $prevSnaps = self::rows(DB::table('snapshots')->where('data_date', $prevDay)->orderBy('pulled_at'));
            if ($prevSubs && $prevSnaps) {
                $prevSub = in_array($subregion, $prevSubs, true) ? $subregion : null;
                $hhmm = substr($out['as_of'], 11, 5);
                $same = array_values(array_filter($prevSnaps, fn ($x) => $x['pulled_at'] <= $prevDay.'T'.$hhmm));
                $close = self::build($s, $prevDay, $region, $prevSubs, $prevSub, $prevSnaps, $scope, null, true);
                $sameB = $same ? self::build($s, $prevDay, $region, $prevSubs, $prevSub, $same, $scope, $hhmm, true) : null;
                $cmp = [
                    'prev_day' => $prevDay, 'prev_label' => Compare::label($prevDay),
                    'same_time' => Compare::pick($sameB, $focusLines), 'close' => Compare::pick($close, $focusLines),
                ];
            }
        }
        $out['compare'] = $cmp;

        $lastCp = end($s['checkpoints'])['time'] ?? $s['day_end'];
        $out['summary'] = Summary::build([
            'reps' => $out['_region_reps'], 'areas' => $out['areas'], 'settings' => $s, 'day' => $day, 'elapsed' => $out['elapsed'], 'focus_lines' => $focusLines,
            'closing' => substr($out['as_of'], 11, 5) >= $lastCp || $day < date('Y-m-d'), 'next_label' => $out['next_checkpoint']['label'] ?? 'close of day',
            'compare' => $cmp ? ($cmp['same_time'] ?? $cmp['close']) : null, 'compare_label' => $cmp ? ($cmp['same_time'] ? $cmp['prev_label'].' at the same time' : $cmp['prev_label']."'s close") : null, 'compare_day' => $cmp['prev_label'] ?? null,
        ]);
        // what each rep answered on the previous day, checked against today's data
        $out['promises'] = (object) Coaching::promises($day, $prevDay, $out['_region_reps'], $s, substr($out['as_of'], 11, 5) >= $lastCp || $day < date('Y-m-d'));
        unset($out['_region_reps']);

        return $out;
    }

    /** @param ?string $cutoff 'HH:MM': count only orders entered by then (for a same-time comparison); $lite skips actions. */
    private static function build(array $s, string $day, string $region, array $subs, ?string $subregion, array $snaps, ?Scope $scope, ?string $cutoff = null, bool $lite = false): array
    {
        $th = $s['thresholds'];
        $latest = end($snaps);
        // Visits and check-ins are as of the sales report. When a newer order export is loaded for the day,
        // sales run to that export instead: the report's sales plus orders entered since (see $extraOf).
        $visitsAsOf = $latest['pulled_at'];
        $asOf = $visitsAsOf;
        if (! $cutoff) {
            $lastOrders = DB::table('uploads')->where('kind', 'orders')->where('status', 'ok')->where('pulled_at', 'like', $day.'%')->max('pulled_at');
            if ($lastOrders && $lastOrders > $asOf) {
                $asOf = $lastOrders;
            }
        }
        $start = Ingest::toMin($s['day_start']);
        $end = Ingest::toMin($s['day_end']);
        $nowMin = Ingest::toMin(substr($asOf, 11, 5));
        $elapsed = max(0.0, min(1.0, ($nowMin - $start) / max(1, $end - $start)));
        $paced = fn ($v) => $v === null ? null : $v / max($elapsed, 0.05);
        $elapsedV = max(0.0, min(1.0, (Ingest::toMin(substr($visitsAsOf, 11, 5)) - $start) / max(1, $end - $start)));
        $pacedV = fn ($v) => $v === null ? null : $v / max($elapsedV, 0.05);
        $month = substr($day, 0, 7);
        $sdays = AppSettings::sellingDays($s, $month);
        $scopeSubs = $subregion ? [$subregion] : $subs;

        // rep rows at every snapshot
        $snapRows = [];
        $allRep = self::rows(DB::table('rep_snapshots')->whereIn('snapshot_id', array_column($snaps, 'id')));
        foreach ($allRep as $r) {
            $r['subregion'] = AppSettings::subregionOf($s, $r['rep_key'], $r['subregion']);
            $snapRows[$r['snapshot_id']][$r['rep_key']] = $r;
        }
        $cur = array_filter($snapRows[$latest['id']] ?? [], fn ($r) => in_array($r['subregion'], $subs, true));
        // reps marked as left (Leave and exits page) drop out from the day they left
        $exits = DB::table('rep_exits')->pluck('left_on', 'rep_key')->all();
        $cur = array_filter($cur, fn ($r) => ! isset($exits[$r['rep_key']]) || $exits[$r['rep_key']] > $day);

        // targets
        $tg = [];
        foreach (DB::table('targets')->where('month', $month)->get() as $r) {
            $tg[$r->rep_key][$r->metric] = (float) $r->value;
        }
        $cover = [];
        foreach ($s['target_cover'] as $k => $v) {
            $cover[strtoupper($k)] = strtoupper($v);
        }
        $tgOf = fn ($k) => $tg[$cover[$k] ?? $k] ?? [];

        // orders
        $byRep = [];
        $lineQuery = DB::table('order_lines')->where('data_date', $day)->orderBy('entry_time');
        if ($cutoff) {
            $lineQuery->where('entry_time', '<=', $day.' '.$cutoff.':59');
        }
        foreach (self::rows($lineQuery) as $ln) {
            $byRep[$ln['rep_key']][] = $ln;
        }
        // Outlet history for coaching questions: regulars (bought on this weekday in the last 4 weeks)
        // and outlets seen in the last 60 days, to spot lapsed regulars and new outlets.
        [$regulars, $seen, $histDays] = self::outletHistory($day);
        $offRoute = [];
        foreach (self::rows(DB::table('off_route')->where('data_date', $day)) as $x) {
            $offRoute[$x['rep_key']][] = ['time' => substr($x['request_start'] ?: $x['entry_time'], 11, 5), 'reason' => trim((string) $x['reason']), 'status' => $x['status']];
        }

        // Late syncs: an order taken before an earlier export was pulled, but first seen in a later export,
        // reached the SFA late (the rep's phone hadn't synced). Keyed by rep.
        $orderPulls = DB::table('uploads')->where('kind', 'orders')->where('status', 'ok')->whereNotNull('pulled_at')
            ->where('pulled_at', 'like', $day.'%')->distinct()->orderBy('pulled_at')->pluck('pulled_at')->all();
        $uploadIds = [];
        foreach ($byRep as $lines) {
            foreach ($lines as $ln) {
                $uploadIds[$ln['upload_id']] = true;
            }
        }
        $firstSeen = $uploadIds ? DB::table('uploads')->whereIn('id', array_keys($uploadIds))->pluck('pulled_at', 'id')->all() : [];
        $sync = [];
        foreach ($byRep as $rk => $lines) {
            $seen = [];
            foreach ($lines as $ln) {
                if (isset($seen[$ln['entry_id']]) || empty($firstSeen[$ln['upload_id']])) {
                    continue;
                }
                $seen[$ln['entry_id']] = true;
                $first = $firstSeen[$ln['upload_id']];
                $earlier = array_values(array_filter($orderPulls, fn ($p) => $p < $first));
                $entry = str_replace(' ', 'T', substr($ln['entry_time'], 0, 16));
                if ($earlier && $entry !== '' && $entry < end($earlier)) {
                    $late = (int) round(self::minutesBetween($entry, $first));
                    $sync[$rk]['orders'] = ($sync[$rk]['orders'] ?? 0) + 1;
                    $sync[$rk]['max_minutes'] = max($sync[$rk]['max_minutes'] ?? 0, $late);
                }
            }
        }
        // leave covering this day: approved dates once approved, requested dates while pending; declined or cancelled ignored
        $leaveRows = $soon = [];
        $day3 = date('Y-m-d', strtotime("$day +3 day"));
        foreach (self::rows(DB::table('leave_requests')->whereNotIn('status', ['Rejected', 'Declined', 'Cancelled', 'Canceled'])) as $lv) {
            $ok = $lv['status'] === 'Approved';
            $from = ($ok ? $lv['approved_start'] : null) ?: $lv['request_start'];
            $to = (($ok ? $lv['approved_end'] : null) ?: $lv['request_end']) ?: $from;
            // away in the next few days: not someone to send a colleague to shadow
            if ($from && $to > $day && $from <= $day3) {
                $soon[$lv['rep_key']] = 'On leave '.date('j M', strtotime(max($from, date('Y-m-d', strtotime("$day +1 day"))))).($to > $from ? '–'.date('j M', strtotime($to)) : '');
            }
            if ($from && $from <= $day && $day <= $to && (! isset($leaveRows[$lv['rep_key']]) || $ok)) {
                $dates = date('j M', strtotime($from)).($to !== $from ? '–'.date('j M', strtotime($to)) : '');
                $leaveRows[$lv['rep_key']] = ['category' => $lv['category'] ?: 'Leave', 'status' => $lv['status'] ?: 'Pending', 'approved' => $ok,
                    'from' => $from, 'to' => $to, 'dates' => $dates, 'days' => $lv['requested_days'], 'notes' => $lv['request_notes'] ?: $lv['approved_notes'],
                    'approved_by' => $lv['approved_by'], 'id' => $lv['request_id'], 'source' => str_starts_with($lv['request_id'], 'ccc-') ? 'CCC' : 'SFA', 'label' => ($lv['category'] ?: 'Leave').' '.$dates.($ok ? '' : ' (pending approval)')];
            }
        }
        // leave still waiting for a decision in the SFA (today or the next 3 days), unless approved leave already covers it:
        // the ASM / RSM is asked to approve or decline it
        $leaveAll = self::rows(DB::table('leave_requests')->whereNotIn('status', ['Rejected', 'Declined', 'Cancelled', 'Canceled']));
        $approvedSpans = [];
        foreach ($leaveAll as $lv) {
            if ($lv['status'] === 'Approved') {
                $approvedSpans[$lv['rep_key']][] = [$lv['approved_start'] ?: $lv['request_start'], $lv['approved_end'] ?: $lv['request_end']];
            }
        }
        $supOf = DB::table('rep_supervisors')->pluck('supervisor', 'rep_key')->all();
        $pendingLeave = [];
        foreach ($leaveAll as $lv) {
            $from = $lv['request_start'];
            $to = $lv['request_end'] ?: $from;
            if ($lv['status'] === 'Approved' || ! $from || $to < $day || $from > $day3 || isset($pendingLeave[$lv['rep_key']])) {
                continue;
            }
            $covered = false;
            foreach ($approvedSpans[$lv['rep_key']] ?? [] as [$a, $b]) {
                $covered = $covered || ($a <= $from && $to <= $b);
            }
            if (! $covered) {
                $pendingLeave[$lv['rep_key']] = ['category' => $lv['category'] ?: 'Leave',
                    'dates' => date('j M', strtotime($from)).($to !== $from ? '–'.date('j M', strtotime($to)) : ''),
                    'requested' => $lv['entry_time'] ? date('j M, g:i A', strtotime($lv['entry_time'])) : null,
                    'starts_today_or_before' => $from <= $day, 'supervisor' => $supOf[$lv['rep_key']] ?? null];
            }
        }
        // a rep on approved leave who hasn't worked has no target that day, so area targets leave it out
        // pending requests count too (a declined one drops out on the next leave upload)
        $onLeave = fn (string $rk, $actual) => isset($leaveRows[$rk]) && (int) $actual === 0;
        $statusRows = $challenges = [];
        foreach (self::rows(DB::table('rep_status')->where('data_date', $day)->orderBy('status_date')) as $r) {
            $statusRows[$r['rep_key']] = $r;
            // problems reported in the field (rain, traffic, outlets closed…), kept even after the rep checks in
            if (Ingest::isChallenge($r['category'], $r['notes'])) {
                $t = substr((string) $r['status_date'], 11, 5);
                $challenges[$r['rep_key']][] = ['time' => $t && $t !== '00:00' ? self::clock($t) : null, 'notes' => trim($r['notes']), 'tags' => Coaching::tags($r['notes'])];
            }
        }
        $weekday = strtoupper(date('D', strtotime($day)));
        $plan = [];
        foreach (self::rows(DB::table('route_plan')->where('visit_day', $weekday)) as $r) {
            if (! isset($plan[$r['rep_key']]) || $r['outlets'] > $plan[$r['rep_key']]['outlets']) {
                $plan[$r['rep_key']] = $r;
            }
        }
        $inLine = function (array $ln, array $fl) {
            return (in_array($ln['category'], array_map('strtoupper', $fl['categories']), true))
                || (in_array($ln['brand'], array_map('strtoupper', $fl['brands']), true));
        };
        $hours = range((int) floor($start / 60), (int) ceil($end / 60) - 1);

        // Productive calls: an outlet that bought counts as productive even when the SFA didn't link the order
        // to a check-in (taken after check-out, by phone, ...). So it's the larger of the SFA count and the
        // outlets with orders entered by $until ('YYYY-MM-DDTHH:MM'; default: the sales report's pull time, so an
        // order export newer than the sales report doesn't outrun the visits it is compared with).
        $prodOf = function (string $rk, $sfa, ?string $until = null) use ($byRep, $visitsAsOf): int {
            $until ??= $visitsAsOf;
            $outlets = [];
            foreach ($byRep[$rk] ?? [] as $ln) {
                if (str_replace(' ', 'T', substr($ln['entry_time'], 0, 16)) <= $until) {
                    $outlets[$ln['customer_id']] = true;
                }
            }

            return max((int) $sfa, count($outlets));
        };
        // Value of a rep's orders entered after the sales report, up to the newest order export.
        $extraOf = function (string $rk) use ($byRep, $visitsAsOf, $asOf): float {
            if ($asOf === $visitsAsOf) {
                return 0.0;
            }
            $v = 0.0;
            foreach ($byRep[$rk] ?? [] as $ln) {
                if (str_replace(' ', 'T', substr($ln['entry_time'], 0, 16)) > $visitsAsOf) {
                    $v += (float) $ln['value'];
                }
            }

            return $v;
        };

        $sig = $lite ? null : Signals::load($s, $day, $subs);
        $reps = [];
        foreach ($cur as $k => $r) {
            $t = $tgOf($k);
            $my = $byRep[$k] ?? [];
            $orders = [];
            foreach ($my as $ln) {
                $orders[$ln['entry_id']][] = $ln;
            }
            $orderList = [];
            foreach ($orders as $oid => $ls) {
                $orderList[] = ['id' => (string) $oid, 'time' => substr($ls[0]['entry_time'], 11, 5), 'customer' => $ls[0]['customer_name'],
                    'lines' => count($ls), 'cases' => round(array_sum(array_column($ls, 'cases')), 2), 'value' => round(array_sum(array_column($ls, 'value')), 2)];
            }
            usort($orderList, fn ($a, $b) => strcmp($a['time'], $b['time']));
            $hourly = array_fill_keys($hours, 0.0);
            foreach ($orderList as $o) {
                $h = (int) substr($o['time'], 0, 2);
                if (isset($hourly[$h])) {
                    $hourly[$h] += $o['value'];
                }
            }
            $dailyTarget = ($t['value'] ?? 0) / $sdays;
            $planned = (int) $r['planned_visits'];
            $actual = (int) $r['actual_visits'];
            $sfaProd = (int) $r['productive_calls'];
            $prod = $prodOf($k, $sfaProd);
            $salesAtReport = (float) $r['sales'];
            $sales = $salesAtReport + $extraOf($k);
            $productivity = self::ratio(min($prod, $actual), $actual);
            // lines entered by the sales report's time, to match the productive calls
            $lppcLines = count(array_filter($my, fn ($ln) => str_replace(' ', 'T', substr($ln['entry_time'], 0, 16)) <= $visitsAsOf));
            $lppc = self::ratio($lppcLines, $prod);
            $achievement = $dailyTarget ? $sales / $dailyTarget : null;
            $checkinRate = self::ratio($actual, $planned);
            $st = $statusRows[$k] ?? null;
            $lastAct = max(array_filter([$r['last_checkin'], $r['last_checkout'], $my ? end($my)['entry_time'] : '']) ?: ['']);
            $leave = $leaveRows[$k] ?? null;
            if ($leave && $actual === 0) {
                [$state, $stateTone] = ['On leave: '.$leave['category'].($leave['approved'] ? '' : ' (pending)'), 'none'];
            } elseif ($st && $actual === 0) {
                [$state, $stateTone] = ['Off: '.$st['category'], 'act'];
            } elseif ($actual === 0) {
                [$state, $stateTone] = ['Not started', 'act'];
            } else {
                // idle time counts only to the end of the selling day, not to whenever the closing report was pulled
                $idleTo = min($visitsAsOf, $day.'T'.$s['day_end']);
                $idle = $lastAct ? self::minutesBetween($lastAct, $idleTo) : null;
                $finished = $planned > 0 && $actual >= 0.9 * $planned;
                if ($idle !== null && $idle > $s['active_window_minutes'] && $finished) {
                    // done for the day: 90%+ of planned outlets visited, so a quiet afternoon is not a problem
                    [$state, $stateTone] = ['Finished route at '.self::clock(substr($lastAct, 11, 5)), 'good'];
                } elseif ($idle !== null && $idle > $s['active_window_minutes']) {
                    // Quiet in the data: the rep may be idle, or their app may not have synced.
                    $state = 'No activity '.($idle >= 60 ? sprintf('%dh %02dm', intdiv((int) $idle, 60), ((int) $idle) % 60) : ((int) $idle).'m');
                    $stateTone = 'watch';
                } else {
                    [$state, $stateTone] = ['Active', 'good'];
                }
            }
            // selling rate since first check-in and a straight-line projection to the end of the day
            $firstMin = $r['first_checkin'] ? Ingest::toMin(substr($r['first_checkin'], 11, 5)) : null;
            $hoursIn = $firstMin !== null ? max(0.25, ($nowMin - $firstMin) / 60) : null;
            $rate = ($hoursIn && $sales > 0) ? $sales / $hoursIn : 0.0;
            $projected = $sales + $rate * max(0, ($end - $nowMin) / 60);
            $history = [['time' => $day.'T'.$s['day_start'], 'label' => 'Day start', 'slot' => '', 'check_ins' => 0, 'productive' => 0, 'sales' => 0]];
            foreach ($snaps as $sn) {
                $x = $snapRows[$sn['id']][$k] ?? null;
                if ($x) {
                    $history[] = ['time' => $sn['pulled_at'], 'label' => self::clock(substr($sn['pulled_at'], 11, 5)), 'slot' => $sn['slot'],
                        'check_ins' => (int) $x['actual_visits'], 'productive' => $prodOf($k, $x['productive_calls'], $sn['pulled_at']), 'sales' => (float) $x['sales']];
                }
            }
            if ($asOf !== $visitsAsOf) {
                $last = end($history);
                $history[] = ['time' => $asOf, 'label' => self::clock(substr($asOf, 11, 5)), 'slot' => 'orders',
                    'check_ins' => $last['check_ins'], 'productive' => $last['productive'], 'sales' => $sales];
            }
            $prev = count($history) > 2 ? $history[count($history) - 2] : null;
            $focus = [];
            foreach ($s['focus_lines'] as $fl) {
                $ls = array_values(array_filter($my, fn ($x) => $inLine($x, $fl)));
                $tgt = $fl['target_metric'] ? (($t[$fl['target_metric']] ?? 0) / $sdays) : null;
                $cases = round(array_sum(array_column($ls, 'cases')), 2);
                $focus[$fl['name']] = ['cases' => $cases, 'value' => round(array_sum(array_column($ls, 'value')), 2),
                    'outlets' => count(array_unique(array_column($ls, 'customer_id'))), 'target' => $tgt ?: null,
                    'achievement' => $tgt ? $cases / $tgt : null];
            }
            // outlets: who bought today, regulars who didn't, first-time outlets, and the biggest single outlet
            $todayCust = [];
            foreach ($my as $ln) {
                $todayCust[$ln['customer_id']] ??= ['name' => $ln['customer_name'], 'value' => 0.0];
                $todayCust[$ln['customer_id']]['value'] += (float) $ln['value'];
            }
            $lapsed = array_diff_key($regulars[$k] ?? [], $todayCust);
            $fresh = ($histDays[$k] ?? 0) >= 10 ? array_diff_key($todayCust, $seen[$k] ?? []) : [];
            $topCust = $todayCust ? array_reduce($todayCust, fn ($a, $c) => ! $a || $c['value'] > $a['value'] ? $c : $a) : null;
            $custTotal = array_sum(array_column($todayCust, 'value'));
            $outlets = ['regulars' => count($regulars[$k] ?? []), 'lapsed' => count($lapsed), 'lapsed_names' => array_values(array_slice($lapsed, 0, 3)),
                'new' => count($fresh), 'new_names' => array_values(array_slice(array_column($fresh, 'name'), 0, 3)),
                'top' => $topCust ? ['name' => $topCust['name'], 'value' => round($topCust['value'], 2), 'share' => $custTotal ? $topCust['value'] / $custTotal : null] : null];
            $flags = [];
            // basket: best sellers today, and outlets that bought one category but not the one that usually goes with it
            $byProd = $byCat = [];
            foreach ($my as $ln) {
                $p = $ln['product'] ?: $ln['category'];
                $byProd[$p] ??= ['product' => $p, 'category' => $ln['category'], 'value' => 0, 'outlets' => []];
                $byProd[$p]['value'] += $ln['value'];
                $byProd[$p]['outlets'][$ln['customer_id']] = true;
                $byCat[$ln['category']][$ln['customer_id']] = true;
            }
            usort($byProd, fn ($a, $b) => $b['value'] <=> $a['value']);
            $gaps = [];
            foreach (Summary::CROSS as $from => $tos) {
                foreach ($tos as $rank => $to) {
                    $n = count(array_diff_key($byCat[$from] ?? [], $byCat[$to] ?? []));
                    if ($n >= 2) {
                        $gaps[] = ['from' => $from, 'to' => $to, 'outlets' => $n, 'had' => count($byCat[$from]), 'rank' => $rank];
                    }
                }
            }
            // the first partner listed for a category comes first (toilet paper -> serviettes), then the bigger gap
            usort($gaps, fn ($a, $b) => [$a['rank'], $b['outlets']] <=> [$b['rank'], $a['outlets']]);
            $basket = ['top' => array_map(fn ($x) => ['product' => $x['product'], 'category' => $x['category'], 'value' => round($x['value'], 2), 'outlets' => count($x['outlets'])], array_slice($byProd, 0, 3)),
                'categories' => array_map('count', $byCat), 'gaps' => array_slice($gaps, 0, 3)];
            if ($actual === 0 && $leave) {
                // on approved leave: nothing to chase
            } elseif ($actual === 0) {
                $flags[] = 'Not active';
            } else {
                if (self::tone($th['checkin_rate'], $pacedV($checkinRate)) === 'act') {
                    $flags[] = 'Low check-ins';
                }
                if (self::tone($th['productivity'], $productivity) === 'act') {
                    $flags[] = 'Low productivity';
                }
                if (self::tone($th['lppc'], $lppc) === 'act') {
                    $flags[] = 'Low LPPC';
                }
                if ($dailyTarget && self::tone($th['achievement'], $paced($achievement)) === 'act') {
                    $flags[] = 'Behind target';
                }
                foreach ($focus as $f) {
                    if ($f['cases'] == 0) {
                        $flags[] = 'Low focus sales';
                        break;
                    }
                }
            }
            $route = $my ? $my[0]['route'] : ($plan[$k]['route'] ?? '');
            $reps[] = [
                'key' => $k, 'rep' => $r['rep'], 'sfa_id' => $r['sfa_id'], 'subregion' => $r['subregion'], 'route' => $route,
                'planned_visits' => $planned, 'actual_visits' => $actual, 'unique_visits' => (int) $r['unique_visits'], 'productive_calls' => $prod, 'outside_visit_orders' => $prod - $sfaProd,
                'order_lines' => count($my), 'lppc_lines' => $lppcLines, 'orders' => count($orderList), 'outlets_bought' => count(array_unique(array_column($my, 'customer_id'))),
                'sales' => $sales, 'daily_target' => $dailyTarget ?: null, 'achievement' => $achievement, 'achievement_vs_pace' => $paced($achievement),
                'expected_by_now' => $dailyTarget ? $dailyTarget * $elapsed : null, 'pace_gap' => $dailyTarget ? $sales - $dailyTarget * $elapsed : null,
                'avg_order_value' => $orderList ? $sales / count($orderList) : null, 'sales_per_hour' => $rate ?: null,
                'projected_sales' => $actual ? $projected : null, 'projected_achievement' => ($actual && $dailyTarget) ? $projected / $dailyTarget : null,
                'last_order' => $orderList ? end($orderList) : null, 'hourly_sales' => array_map(fn ($h, $v) => ['hour' => $h, 'sales' => round($v, 2)], array_keys($hourly), array_values($hourly)),
                'checkin_rate' => $checkinRate, 'productivity' => $productivity, 'lppc' => $lppc, 'lppc_target' => $t['lppc'] ?? null,
                'tone_achievement' => $dailyTarget ? self::tone($th['achievement'], $paced($achievement)) : 'none',
                'tone_projection' => ($actual && $dailyTarget) ? self::tone($th['achievement'], $projected / $dailyTarget) : 'none',
                'tone_checkin_rate' => self::tone($th['checkin_rate'], $pacedV($checkinRate)), 'tone_productivity' => self::tone($th['productivity'], $productivity),
                'tone_lppc' => self::tone($th['lppc'], $lppc), 'first_checkin' => substr($r['first_checkin'], 11, 5), 'last_activity' => substr($lastAct, 11, 5),
                'working_time' => $r['working_time'], 'state' => $state, 'tone_state' => $stateTone, 'status_note' => $st, 'challenges' => $challenges[$k] ?? [], 'leave' => $leave, 'leave_pending' => $pendingLeave[$k] ?? null, 'away_soon' => $soon[$k] ?? (isset($exits[$k]) && $exits[$k] <= $day3 ? 'Leaving '.date('j M', strtotime($exits[$k])) : null), 'on_leave' => $actual === 0 && (bool) $leave,
                'quiet' => str_starts_with($state, 'No activity'), 'late_sync' => $sync[$k] ?? null,
                'quiet_reason' => str_starts_with($state, 'No activity')
                    ? (isset($sync[$k]) ? 'Likely a sync delay: '.$sync[$k]['orders'].' earlier '.($sync[$k]['orders'] === 1 ? 'order' : 'orders').' reached the SFA late today' : "Idle, or the app hasn't synced")
                    : null,
                'flags' => $flags, 'history' => $history, 'orders_list' => $orderList, 'focus' => $focus, 'basket' => $basket, 'outlets' => $outlets, 'off_route' => $offRoute[$k] ?? [], 'last_checkout' => $r['last_checkout'] ? substr($r['last_checkout'], 11, 5) : null,
                'signals' => $sig ? Signals::forRep($k, $day, $r, $my, $orderList, $history, $sig, $sales) : null,
                'delta' => $prev ? ['check_ins' => $actual - $prev['check_ins'], 'productive' => $prod - $prev['productive'],
                    'sales' => $sales - $prev['sales'], 'since' => $prev['label']] : null,
            ];
        }

        $active = array_values(array_filter($reps, fn ($r) => $r['actual_visits'] > 0));
        foreach (['sales_rank' => 'sales', 'achievement_rank' => 'achievement'] as $rk => $field) {
            $list = array_values(array_filter($active, fn ($r) => $r[$field] !== null));
            usort($list, fn ($a, $b) => $b[$field] <=> $a[$field]);
            $pos = array_flip(array_column($list, 'key'));
            foreach ($reps as &$r) {
                $r[$rk] = isset($pos[$r['key']]) ? $pos[$r['key']] + 1 : null;
                $r['active_in_region'] = count($active);
            }
            unset($r);
        }

        $aggregate = function (string $name, string $level, array $members) use ($s, $th, $elapsed, $paced, $pacedV, $hours) {
            $sum = fn ($f) => array_sum(array_column($members, $f));
            // reps on leave: their planned outlets don't count against the area's coverage
            $planned = array_sum(array_map(fn ($r) => $r['on_leave'] ? 0 : $r['planned_visits'], $members));
            $actual = $sum('actual_visits');
            $prod = $sum('productive_calls');
            $lines = $sum('lppc_lines');
            $sales = $sum('sales');
            $target = array_sum(array_map(fn ($r) => $r['on_leave'] ? 0 : ($r['daily_target'] ?? 0), $members));
            $projected = array_sum(array_map(fn ($r) => $r['projected_sales'] ?? $r['sales'], $members));
            $hourly = array_fill_keys($hours, 0.0);
            foreach ($members as $r) {
                foreach ($r['hourly_sales'] as $h) {
                    $hourly[$h['hour']] += $h['sales'];
                }
            }
            $out = ['area' => $name, 'level' => $level, 'reps_total' => count($members),
                'reps_on_leave' => array_values(array_map(fn ($r) => $r['rep'], array_filter($members, fn ($r) => $r['on_leave']))), 'reps_active' => count(array_filter($members, fn ($r) => $r['actual_visits'] > 0)),
                'planned_visits' => $planned, 'actual_visits' => $actual, 'checkin_rate' => self::ratio($actual, $planned), 'productive_calls' => $prod,
                'productivity' => self::ratio(min($prod, $actual), $actual), 'order_lines' => $lines, 'lppc' => self::ratio($lines, $prod), 'sales' => $sales,
                'daily_target' => $target ?: null, 'achievement' => self::ratio($sales, $target), 'pace_gap' => $target ? $sales - $target * $elapsed : null,
                'orders' => $sum('orders'), 'projected_sales' => $projected, 'projected_achievement' => self::ratio($projected, $target),
                'avg_order_value' => self::ratio($sales, $sum('orders')),
                'hourly_sales' => array_map(fn ($h, $v) => ['hour' => $h, 'sales' => round($v, 2)], array_keys($hourly), array_values($hourly))];
            $out['achievement_vs_pace'] = $paced($out['achievement']);
            $out['tone_achievement'] = $target ? self::tone($th['achievement'], $out['achievement_vs_pace']) : 'none';
            $out['tone_projection'] = $target ? self::tone($th['achievement'], $out['projected_achievement']) : 'none';
            $out['tone_checkin_rate'] = self::tone($th['checkin_rate'], $pacedV($out['checkin_rate']));
            $out['tone_productivity'] = self::tone($th['productivity'], $out['productivity']);
            $out['tone_lppc'] = self::tone($th['lppc'], $out['lppc']);
            $fo = [];
            foreach ($s['focus_lines'] as $fl) {
                $n = $fl['name'];
                $cases = array_sum(array_map(fn ($r) => $r['focus'][$n]['cases'], $members));
                $tgt = $fl['target_metric'] ? array_sum(array_map(fn ($r) => $r['on_leave'] ? 0 : ($r['focus'][$n]['target'] ?? 0), $members)) : null;
                $ach = $tgt ? $cases / $tgt : null;
                $fo[$n] = ['cases' => round($cases, 2), 'target' => $tgt ?: null, 'achievement' => $ach,
                    'tone' => $ach !== null ? self::tone($th['focus'], $paced($ach)) : 'none',
                    'value' => round(array_sum(array_map(fn ($r) => $r['focus'][$n]['value'], $members)), 2),
                    'outlets' => array_sum(array_map(fn ($r) => $r['focus'][$n]['outlets'], $members)),
                    'not_sold_by' => array_values(array_map(fn ($r) => $r['rep'], array_filter($members, fn ($r) => $r['actual_visits'] > 0 && $r['focus'][$n]['cases'] == 0)))];
            }
            $out['focus'] = $fo;

            return $out;
        };

        $areas = [$aggregate($region, 'region', $reps)];
        foreach ($subs as $sub) {
            $areas[] = $aggregate($sub, 'subregion', array_values(array_filter($reps, fn ($r) => $r['subregion'] === $sub)));
        }

        // every region in the export (expansion view)
        $allRegions = [];
        foreach (self::regionsForDay($s, $day, $scope) as $rg => $rgSubs) {
            $m = array_filter($snapRows[$latest['id']], fn ($x) => in_array($x['subregion'], $rgSubs, true));
            $planned = array_sum(array_map(fn ($x) => $onLeave($x['rep_key'], $x['actual_visits']) ? 0 : $x['planned_visits'], $m));
            $actual = array_sum(array_column($m, 'actual_visits'));
            $prod = array_sum(array_map(fn ($x) => $prodOf($x['rep_key'], $x['productive_calls']), $m));
            $sales = array_sum(array_map(fn ($x) => (float) $x['sales'] + $extraOf($x['rep_key']), $m));
            $tgt = array_sum(array_map(fn ($x) => $onLeave($x['rep_key'], $x['actual_visits']) ? 0 : ($tgOf($x['rep_key'])['value'] ?? 0) / $sdays, $m));
            $allRegions[] = ['area' => $rg, 'subregions' => count($rgSubs), 'reps_total' => count($m),
                'reps_active' => count(array_filter($m, fn ($x) => $x['actual_visits'] > 0)), 'reps_on_leave' => count(array_filter($m, fn ($x) => $onLeave($x['rep_key'], $x['actual_visits']))), 'checkin_rate' => self::ratio($actual, $planned),
                'productivity' => self::ratio(min($prod, $actual), $actual), 'sales' => $sales, 'daily_target' => $tgt ?: null, 'achievement' => self::ratio($sales, $tgt),
                'tone_achievement' => $tgt ? self::tone($th['achievement'], $paced(self::ratio($sales, $tgt))) : 'none',
                'tone_productivity' => self::tone($th['productivity'], self::ratio(min($prod, $actual), $actual))];
        }

        // issues: today's plus open ones carried from earlier days
        $issues = self::rows(DB::table('issues')->where(fn ($q) => $q->where('data_date', $day)
            ->orWhere(fn ($q2) => $q2->where('data_date', '<', $day)->where('status', '!=', 'Resolved')))->orderBy('created_at'));
        $issues = array_values(array_filter($issues, fn ($i) => in_array($i['subregion'], $subs, true)));
        foreach ($issues as &$i) {
            $i['overdue'] = $i['status'] !== 'Resolved' && ($i['deadline'] ?: '9') < $asOf;
            $i['state'] = $i['overdue'] ? 'Overdue' : $i['status'];
            $i['logged'] = $i['created_at'] ? self::clock(substr($i['created_at'], 11, 5)) : '';
            $d = (string) $i['deadline'];
            $prefix = $d && substr($d, 0, 10) > $day ? 'Next day ' : ($d && substr($d, 0, 10) < $day ? 'Earlier ' : '');
            $i['deadline_label'] = $prefix.(strlen($d) >= 16 ? self::clock(substr($d, 11, 5)) : '');
        }
        unset($i);
        foreach ($areas as &$a) {
            $mine = array_filter($issues, fn ($i) => $a['level'] === 'region' || $i['subregion'] === $a['area']);
            $a['issues_reported'] = count($mine);
            $a['issues_open'] = count(array_filter($mine, fn ($i) => $i['status'] !== 'Resolved'));
            $a['issues_resolved'] = count(array_filter($mine, fn ($i) => $i['status'] === 'Resolved'));
            $a['issues_overdue'] = count(array_filter($mine, fn ($i) => $i['overdue']));
        }
        unset($a);

        // per-upload totals for the pace chart
        $timeline = [];
        foreach ($snaps as $sn) {
            $row = ['time' => $sn['pulled_at'], 'label' => self::clock(substr($sn['pulled_at'], 11, 5)), 'slot' => $sn['slot'], 'areas' => []];
            foreach (array_merge([$region => $subs], array_combine($subs, array_map(fn ($x) => [$x], $subs))) as $name => $members) {
                $ms = array_filter($snapRows[$sn['id']] ?? [], fn ($m) => in_array($m['subregion'], $members, true));
                $tgt = array_sum(array_map(fn ($m) => $onLeave($m['rep_key'], $m['actual_visits']) ? 0 : ($tgOf($m['rep_key'])['value'] ?? 0) / $sdays, $ms));
                $row['areas'][$name] = ['sales' => array_sum(array_column($ms, 'sales')), 'check_ins' => array_sum(array_column($ms, 'actual_visits')),
                    'productive' => array_sum(array_map(fn ($m) => $prodOf($m['rep_key'], $m['productive_calls'], $sn['pulled_at']), $ms)), 'target' => $tgt ?: null,
                    'active' => count(array_filter($ms, fn ($m) => $m['actual_visits'] > 0))];
            }
            $timeline[] = $row;
        }
        if ($asOf !== $visitsAsOf && $timeline) {
            // a point at the newest order export: sales move on, visits stay at the sales report
            $row = end($timeline);
            $row['time'] = $asOf;
            $row['label'] = self::clock(substr($asOf, 11, 5));
            $row['slot'] = 'orders';
            foreach ($row['areas'] as $name => &$v) {
                $members = $name === $region ? $subs : [$name];
                $v['sales'] += array_sum(array_map(fn ($rk) => $extraOf($rk), array_keys(array_filter($snapRows[$latest['id']] ?? [], fn ($m) => in_array($m['subregion'], $members, true)))));
            }
            unset($v);
            $timeline[] = $row;
        }

        $next = null;
        foreach ($s['checkpoints'] as $c) {
            if ($c['time'] > substr($asOf, 11, 5)) {
                $next = ['time' => $c['time'], 'label' => self::clock($c['time']), 'focus' => $c['focus']];
                break;
            }
        }
        $actions = $lite ? [] : Actions::build([
            'reps' => $reps, 'issues' => $issues, 'settings' => $s, 'as_of' => $asOf, 'elapsed' => $elapsed, 'day' => $day,
            'next_checkpoint' => $next,
            'areas' => [$region => $subs] + array_combine($subs, array_map(fn ($x) => [$x], $subs)),
        ]);
        $inScope = array_values(array_filter($reps, fn ($r) => in_array($r['subregion'], $scopeSubs, true)));
        usort($inScope, fn ($a, $b) => $b['sales'] <=> $a['sales']);

        return [
            'empty' => false, 'as_of' => $asOf, 'as_of_label' => self::clock(substr($asOf, 11, 5)), 'elapsed' => $elapsed,
            'visits_as_of' => $visitsAsOf, 'visits_as_of_label' => self::clock(substr($visitsAsOf, 11, 5)),
            'selling_days' => $sdays, 'month' => $month, 'targets_loaded' => (bool) $tg, 'next_checkpoint' => $next,
            'snapshots' => array_map(fn ($x) => ['time' => $x['pulled_at'], 'label' => self::clock(substr($x['pulled_at'], 11, 5)), 'slot' => $x['slot']], $snaps),
            'areas' => $areas, 'all_regions' => $allRegions, 'reps' => $inScope,
            'issues' => array_values(array_filter($issues, fn ($i) => ! $subregion || $i['subregion'] === $subregion)),
            'timeline' => $timeline, 'focus_lines' => array_column($s['focus_lines'], 'name'), 'hours' => $hours, 'actions' => $actions, '_region_reps' => $reps,
        ];
    }
}
