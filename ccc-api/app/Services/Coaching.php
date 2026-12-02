<?php

namespace App\Services;

use Illuminate\Support\Facades\DB;

/**
 * Follow-up on coaching answers:
 *  - promises(): what each rep answered on the previous selling day, and whether today's data shows they did it.
 *  - log(): a week of answers, tagged by reason, with each answer's next-day check.
 */
class Coaching
{
    /** Reason tags, matched on words in the answer. */
    public const TAGS = [
        'Stock' => ['stock', 'supply', 'supplies', 'distributor', 'delivery', 'deliver', 'out of', 'no tp', 'replenish', 'van'],
        'Price' => ['price', 'pricing', 'expensive', 'cheap', 'competitor', 'competition', 'discount', 'margin', 'offer', 'promo'],
        'Credit / cash' => ['credit', 'debt', 'owe', 'payment', 'pay ', 'paid', 'cash', 'invoice', 'cheque', 'mpesa', 'm-pesa'],
        'Outlet closed / owner away' => ['closed', 'clossed', 'closed down', 'away', 'not around', 'absent', 'owner', 'shut', 'travelled', 'funeral'],
        'Already stocked' => ['enough', 'overstock', 'already has', 'still has', 'has stock', 'slow moving', 'slow-moving', 'not moving'],
        'App / phone / sync' => ['app', 'sync', 'network', 'phone', 'battery', 'bundles', 'system', 'login', 'gps', 'tablet'],
        'Travel / late start' => ['late', 'traffic', 'transport', 'matatu', 'boda', 'motor bike', 'motorbike', 'fuel', 'flat', 'distance', 'jam', 'meeting'],
        'Weather' => ['rain', 'rains', 'flood', 'mud', 'weather', 'storm'],
        'Call sale' => ['call sale', 'called', 'phone order', 'by phone', 'over the phone', 'whatsapp'],
    ];

    private const GENERIC = ['SUPERMARKET', 'SUPERMARKETS', 'MINIMARKET', 'MINI', 'MARKET', 'SHOP', 'SHOPS', 'STORE', 'STORES', 'ENTERPRISES', 'ENTERPRISE',
        'WHOLESALE', 'WHOLESALERS', 'RETAIL', 'LTD', 'LIMITED', 'GENERAL', 'KIOSK', 'HARDWARE', 'AND', 'THE', 'CO', 'COMPANY', 'TRADERS', 'TRADING',
        'DISTRIBUTORS', 'AGENCIES', 'CHEMIST', 'PHARMACY', 'HOTEL', 'BUTCHERY', 'CENTRE', 'CENTER', 'MAMA', 'BABA', 'NEW'];

    public static function tags(string $text): array
    {
        $t = ' '.strtolower($text).' ';
        $out = [];
        foreach (self::TAGS as $tag => $words) {
            foreach ($words as $w) {
                $re = '/(?<![a-z])'.preg_quote(trim($w), '/').(str_ends_with($w, ' ') ? '(?![a-z])' : '').'/';
                if (preg_match($re, $t)) {
                    $out[] = $tag;
                    break;
                }
            }
        }

        // "they still have enough stock" is not a stock-out
        if (in_array('Already stocked', $out, true)) {
            $out = array_values(array_diff($out, ['Stock']));
        }

        return $out;
    }

    /** Distinctive words of an outlet name, for spotting it in an answer: "ATON (JAGMACHI)SUPERMARKET" → ATON, JAGMACHI. */
    private static function nameTokens(string $name): array
    {
        $words = preg_split('/[^A-Z0-9]+/', strtoupper($name), -1, PREG_SPLIT_NO_EMPTY);

        return array_values(array_filter($words, fn ($w) => strlen($w) >= 4 && ! ctype_digit($w) && ! in_array($w, self::GENERIC, true)));
    }

    /** Outlets of this rep (from their order history) that the answer names. */
    private static function namedOutlets(string $answer, array $known): array
    {
        $a = ' '.strtoupper(preg_replace('/[^A-Za-z0-9]+/', ' ', $answer)).' ';
        $out = [];
        foreach ($known as $id => $name) {
            foreach (self::nameTokens($name) as $tok) {
                if (str_contains($a, ' '.$tok.' ')) {
                    $out[$id] = $name;
                    break;
                }
            }
        }

        return $out;
    }

    private static function pct(?float $v): string
    {
        return $v === null ? '—' : round($v * 100).'%';
    }

    private static function kes(?float $v): string
    {
        $a = abs((float) $v);

        return 'KES '.($a >= 1e6 ? round($v / 1e6, 2).'M' : ($a >= 1e3 ? round($v / 1e3, 1).'K' : number_format((float) $v)));
    }

    /**
     * One check per question: did today's data show the rep did what the question asked?
     * status: kept | missed | open (too early to tell) | noted (nothing to measure).
     */
    private static function check(string $q, array $r, array $s, bool $closing, ?array $then): array
    {
        $th = $s['thresholds'];
        $active = $r['actual_visits'] > 0;
        $startBy = Ingest::toMin($s['first_checkin_by'] ?? '09:00');
        $not = fn (string $what) => $closing ? ['missed', "$what (closing figures)"] : ['open', "$what so far"];
        // questions come in several wordings; Summary::kindOf says which one this is and pulls out its figures
        [$kind, $v] = Summary::kindOf($q) ?? [null, []];

        if ($kind === 'late') {
            if ($r['first_checkin']) {
                $now = Ingest::toMin($r['first_checkin']);
                if ($now <= $startBy) {
                    return ['kept', 'First check-in today '.Metrics::clock($r['first_checkin']).', on time'];
                }
                $was = preg_match('/(\d{1,2}):(\d{2}) (AM|PM)/', $v['time'] ?? '', $m) ? ((int) $m[1] % 12 + ($m[3] === 'PM' ? 12 : 0)) * 60 + (int) $m[2] : null;

                return ['missed', 'First check-in today '.Metrics::clock($r['first_checkin']).($was !== null && $now < $was ? ', earlier than yesterday but still after '.Metrics::clock(sprintf('%02d:%02d', intdiv($startBy, 60), $startBy % 60)) : ', late again')];
            }

            return ['missed', 'No check-in yet today'];
        }
        if ($kind === 'cover') {
            $txt = "Visited {$r['actual_visits']} of {$r['planned_visits']} today";

            return match ($r['tone_checkin_rate']) {
                'good' => ['kept', "$txt, on pace"], 'act' => $closing || ! $active ? ['missed', "$txt, behind pace"] : ['open', "$txt, behind pace so far"],
                default => ['open', "$txt"],
            };
        }
        if ($kind === 'noorder') {
            if (! $active || $r['productivity'] === null) {
                return ['open', 'No visits yet today'];
            }
            $ok = $r['productivity'] >= $th['productivity']['good'];

            return $ok ? ['kept', 'Productivity '.self::pct($r['productivity']).' today, at or above '.self::pct($th['productivity']['good'])]
                : $not('Productivity '.self::pct($r['productivity']).' today, below '.self::pct($th['productivity']['good']));
        }
        if ($kind === 'lppc') {
            $was = isset($v['lppc']) && is_numeric(strtok($v['lppc'], ' ')) ? (float) strtok($v['lppc'], ' ') : null;
            if ($r['lppc'] === null) {
                return ['open', 'No orders yet today'];
            }
            $now = round($r['lppc'], 1);
            if ($r['lppc'] >= $th['lppc']['good']) {
                return ['kept', "LPPC $now today, at or above {$th['lppc']['good']}"];
            }
            if ($was !== null && $r['lppc'] > $was) {
                return ['open', "LPPC up from $was to $now, still below {$th['lppc']['good']}"];
            }

            return $not("LPPC $now today".($was !== null ? " (was $was)" : '').", below {$th['lppc']['good']}");
        }
        if ($kind === 'focus') {
            $lines = preg_split('/ or /', $v['lines']);
            $sold = array_values(array_filter($lines, fn ($l) => ($r['focus'][$l]['cases'] ?? 0) > 0));
            $missing = array_values(array_diff($lines, $sold));
            if (! $missing) {
                return ['kept', 'Sold '.implode(' and ', $sold).' today'];
            }

            return $not(($sold ? 'Sold '.implode(' and ', $sold).'; ' : '').'no '.implode(' or ', $missing).' yet');
        }
        if ($kind === 'pace') {
            $v = $r['achievement_vs_pace'];
            if ($v === null) {
                return ['noted', 'No target to measure against'];
            }
            $txt = self::pct($v).' of where sales should be by now';

            return $v >= 0.9 ? ['kept', "On pace today: $txt"] : ($v < 0.5 ? $not("Still behind: $txt") : ['open', "Closer: $txt"]);
        }
        if ($kind === 'quiet' || $kind === 'sync') {
            if (! $active) {
                return ['open', 'Not active yet today'];
            }

            return ($r['quiet'] || $r['late_sync']) ? ['missed', $r['late_sync'] ? 'Orders synced late again today' : 'Quiet in the SFA again today']
                : ['kept', 'Orders synced on time today'];
        }
        if ($kind === 'basket') {
            $to = $v['to'];
            $n = $r['basket']['categories'][strtoupper($to)] ?? 0;
            if (! $active) {
                return ['open', 'Not active yet today'];
            }

            return $n ? ['kept', 'Sold '.$to.' to '.$n.' '.($n === 1 ? 'outlet' : 'outlets').' today'] : $not("No $to sold");
        }
        if ($kind === 'gain') {
            $p = $r['achievement_vs_pace'];
            if ($p === null) {
                return ['noted', 'No target to measure against'];
            }

            return $p >= 0.9 ? ['kept', 'Kept it up: '.self::pct($p).' of where sales should be by now'] : $not('Fell back: '.self::pct($p).' of where sales should be');
        }
        if ($kind === 'offroute') {
            if (! $active) {
                return ['open', 'Not active yet today'];
            }

            return empty($r['off_route']) ? ['kept', 'No off-route request today'] : ['missed', 'Off-route again today: '.($r['off_route'][0]['reason'] ?: 'no reason given')];
        }
        if ($kind === 'focuspace') {
            $f = $r['focus'][$v['line']] ?? null;
            if (! $f || ! $f['target']) {
                return ['noted', 'No target to measure against'];
            }
            $txt = round($f['cases'], 1).' of '.round($f['target'], 1).' cases of '.$v['line'].' today';

            if (! $closing) {
                return ['open', "$txt so far"];
            }

            return ($f['achievement'] ?? 0) >= 0.8 ? ['kept', $txt] : ['missed', $txt];
        }
        if ($kind === 'lapsed') {
            $names = preg_split('/, | and (?=\D)/', preg_replace('/ and \d+ more$/', '', $v['names']));
            $bought = array_map('strtolower', array_column($r['orders_list'] ?? [], 'customer'));
            $back = array_values(array_filter($names, fn ($n) => in_array(strtolower($n), $bought, true)));

            return $back ? ['kept', 'Bought today: '.implode(', ', $back)] : $not('None of '.implode(', ', $names).' bought');
        }
        if ($kind === 'aov') {
            $mine = $r['avg_order_value'];
            $reg = $s['_region_aov'] ?? null;
            if (! $mine || ! $reg) {
                return ['open', 'No orders yet today'];
            }
            $txt = 'Average order '.self::kes($mine).' today against '.self::kes($reg);

            return $mine >= 0.6 * $reg ? ['kept', $txt] : $not($txt);
        }
        if ($kind === 'early') {
            if (empty($r['last_checkout'])) {
                return ['open', 'No check-out yet today'];
            }
            $was = preg_match('/(\d{1,2}):(\d{2}) (AM|PM)/', $v['time'] ?? '', $m) ? ((int) $m[1] % 12 + ($m[3] === 'PM' ? 12 : 0)) * 60 + (int) $m[2] : null;
            $now = Ingest::toMin($r['last_checkout']);
            $txt = 'Last check-out today '.Metrics::clock($r['last_checkout']);

            return $was !== null && $now > $was ? ['kept', "$txt, later than yesterday"] : $not($txt);
        }
        // checks for the signal questions (see Signals): today's figure against the same rule
        $g = $r['signals'] ?? null;
        if ($g && in_array($kind, ['slowstart', 'afterout', 'beforein', 'singleline', 'pieces', 'narrow', 'partner', 'offroute2'], true)) {
            if (! $active || ! $g['orders']) {
                return ['open', 'No orders yet today'];
            }
            [$ok, $txt] = match ($kind) {
                'slowstart' => [$g['first_order_wait'] !== null && $g['first_order_wait'] <= 60, 'First order today '.$g['first_order']],
                'afterout' => [! $g['after_out'], $g['after_out'] ? $g['after_out']['n'].' orders entered after check-out again' : 'No orders entered after check-out today'],
                'beforein' => [! $g['before_in'], $g['before_in'] ? $g['before_in']['n'].' orders before check-in again' : 'No orders before check-in today'],
                'singleline' => [$g['single'] / $g['orders'] < 0.4, "{$g['single']} of {$g['orders']} orders single-line today"],
                'pieces' => [$g['unit_share'] < 0.8, self::pct($g['unit_share']).' of lines in pieces today'],
                'narrow' => [count($g['cats_today']) >= 3, count($g['cats_today']).' categories sold today'],
                'partner' => [$g['partner_value'] > 0, $g['partner_value'] > 0 ? 'Partner brands sold today ('.self::kes($g['partner_value']).')' : 'No partner brands today'],
                'offroute2' => [empty($r['off_route']), empty($r['off_route']) ? 'No off-route request today' : 'Off-route again today'],
            };

            return $ok ? ['kept', $txt] : $not($txt);
        }
        if ($kind === 'challenge') {
            return ['noted', 'Answer on record'];
        }
        if ($kind === 'down' && $then) {
            return ['noted', 'Answered; compared with the day before'];
        }

        return ['noted', 'Answer on record'];
    }

    /**
     * What each rep answered on $prevDay, with today's check.
     * @param array $reps today's rep rows (Metrics), already limited to what the user may see
     */
    public static function promises(string $day, ?string $prevDay, array $reps, array $s, bool $closing): array
    {
        if (! $prevDay || ! $reps) {
            return [];
        }
        $keys = array_column($reps, 'key');
        $ord = array_sum(array_column($reps, 'orders'));
        $s['_region_aov'] = $ord ? array_sum(array_map(fn ($x) => $x['orders'] ? $x['sales'] : 0, $reps)) / $ord : null;
        $rows = DB::table('coaching_answers')->where('data_date', $prevDay)->whereIn('rep_key', $keys)->orderBy('id')->get();
        if ($rows->isEmpty()) {
            return [];
        }
        $byKey = array_column($reps, null, 'key');
        // outlets each rep has sold to in the last 60 days, to spot names in answers
        $known = [];
        foreach (DB::table('order_lines')->whereIn('rep_key', $rows->pluck('rep_key')->unique()->all())
            ->where('data_date', '>=', date('Y-m-d', strtotime($day.' -60 days')))->where('data_date', '<=', $day)
            ->distinct()->get(['rep_key', 'customer_id', 'customer_name']) as $x) {
            $known[$x->rep_key][$x->customer_id] = $x->customer_name;
        }
        $out = [];
        foreach ($rows->groupBy('rep_key') as $rk => $answers) {
            $r = $byKey[$rk];
            $items = [];
            $named = [];
            foreach ($answers as $a) {
                [$status, $evidence] = self::check($a->question, $r, $s, $closing, null);
                $items[] = ['question' => $a->question, 'answer' => $a->answer, 'answered_by' => $a->answered_by, 'tags' => self::tags($a->answer),
                    'status' => $status, 'evidence' => $evidence];
                $named += self::namedOutlets($a->answer, $known[$rk] ?? []);
            }
            $boughtAt = [];
            foreach ($r['orders_list'] as $o) {
                $boughtAt[$o['customer']] ??= $o['time'];
            }
            $outlets = [];
            foreach ($named as $name) {
                $t = $boughtAt[$name] ?? null;
                $outlets[] = ['name' => $name, 'bought' => (bool) $t, 'time' => $t ? Metrics::clock($t) : null];
            }
            $count = fn ($st) => count(array_filter($items, fn ($i) => $i['status'] === $st));
            $out[$rk] = ['prev_day' => $prevDay, 'prev_label' => Compare::label($prevDay), 'items' => $items, 'outlets' => $outlets,
                'kept' => $count('kept') + count(array_filter($outlets, fn ($o) => $o['bought'])),
                'missed' => $count('missed') + ($closing ? count(array_filter($outlets, fn ($o) => ! $o['bought'])) : 0),
                'open' => $count('open') + ($closing ? 0 : count(array_filter($outlets, fn ($o) => ! $o['bought'])))];
        }

        return $out;
    }

    /** A window of selling days ending on $day: every answer the user may see, tagged, with its next-day check. */
    public static function log(string $day, int $n, Scope $scope): array
    {
        $s = AppSettings::load();
        $all = Metrics::availableDays();
        $window = array_values(array_slice(array_filter($all, fn ($d) => $d <= $day), 0, $n));
        if (! $window) {
            return ['days' => [], 'reps' => [], 'reasons' => [], 'totals' => ['answers' => 0, 'reps' => 0, 'kept' => 0, 'missed' => 0, 'open' => 0]];
        }
        $rows = DB::table('coaching_answers')->whereIn('data_date', $window)->orderBy('data_date')->orderBy('id')->get();
        // each rep's subregion and name, from the latest snapshot of the day
        $info = [];
        foreach (DB::table('rep_snapshots as rs')->join('snapshots as sn', 'sn.id', '=', 'rs.snapshot_id')->whereIn('sn.data_date', $window)
            ->orderBy('sn.pulled_at')->get(['sn.data_date', 'rs.rep_key', 'rs.rep', 'rs.subregion']) as $x) {
            $info[$x->rep_key] = ['rep' => $x->rep, 'subregion' => AppSettings::subregionOf($s, $x->rep_key, $x->subregion)];
        }
        $rows = $rows->filter(fn ($a) => isset($info[$a->rep_key]) && $scope->allows($info[$a->rep_key]['subregion']))->values();

        // next-day checks: the promises block of the dashboard for the following selling day, per region
        $next = [];
        foreach ($all as $i => $d) {
            if ($i > 0) {
                $next[$d] = $all[$i - 1];
            }
        }
        $checks = [];
        $needed = [];
        foreach ($rows as $a) {
            if (isset($next[$a->data_date])) {
                $needed[$next[$a->data_date]][AppSettings::regionOf($s, $info[$a->rep_key]['subregion'])] = true;
            }
        }
        foreach ($needed as $d => $regions) {
            foreach (array_keys($regions) as $rg) {
                $dash = DashboardCache::remember('dash:'.md5(json_encode([$d, $rg, null, $scope->signature])), fn () => Metrics::compute($d, $rg, null, $scope));
                foreach ($dash['promises'] ?? [] as $rk => $p) {
                    foreach ($p['items'] as $it) {
                        $checks[$p['prev_day']][$rk][$it['question']] = $it + ['on' => $d, 'on_label' => Compare::label($d)];
                    }
                }
            }
        }

        $reps = [];
        $reasons = [];
        $tot = ['answers' => 0, 'kept' => 0, 'missed' => 0, 'open' => 0];
        foreach ($rows as $a) {
            $rk = $a->rep_key;
            $tags = self::tags($a->answer);
            $c = $checks[$a->data_date][$rk][$a->question] ?? null;
            $reps[$rk] ??= ['key' => $rk, 'rep' => $info[$rk]['rep'], 'subregion' => $info[$rk]['subregion'], 'region' => AppSettings::regionOf($s, $info[$rk]['subregion']),
                'answers' => 0, 'days' => [], 'kept' => 0, 'missed' => 0, 'open' => 0, 'tags' => [], 'entries' => []];
            $R = &$reps[$rk];
            $R['answers']++;
            $R['days'][$a->data_date] = true;
            foreach ($tags as $t) {
                $R['tags'][$t] = ($R['tags'][$t] ?? 0) + 1;
                $reasons[$t] ??= ['tag' => $t, 'count' => 0, 'reps' => [], 'examples' => []];
                $reasons[$t]['count']++;
                $reasons[$t]['reps'][$info[$rk]['rep']] = true;
                if (count($reasons[$t]['examples']) < 3) {
                    $reasons[$t]['examples'][] = ['rep' => $info[$rk]['rep'], 'day_label' => Compare::label($a->data_date), 'answer' => $a->answer];
                }
            }
            $st = $c['status'] ?? null;
            if (in_array($st, ['kept', 'missed', 'open'], true)) {
                $R[$st]++;
                $tot[$st]++;
            }
            $tot['answers']++;
            $R['entries'][] = ['day' => $a->data_date, 'day_label' => Compare::label($a->data_date), 'question' => $a->question, 'answer' => $a->answer,
                'answered_by' => $a->answered_by, 'tags' => $tags,
                'check' => $c ? ['status' => $c['status'], 'evidence' => $c['evidence'], 'on_label' => $c['on_label']] : null];
            unset($R);
        }
        foreach ($reps as &$R) {
            $R['days'] = count($R['days']);
            arsort($R['tags']);
            $R['entries'] = array_reverse($R['entries']);
        }
        unset($R);
        $reps = array_values($reps);
        usort($reps, fn ($a, $b) => [$b['missed'], $b['answers']] <=> [$a['missed'], $a['answers']]);
        $reasons = array_values(array_map(fn ($x) => ['reps' => array_keys($x['reps'])] + $x, $reasons));
        usort($reasons, fn ($a, $b) => $b['count'] <=> $a['count']);

        return ['days' => array_reverse($window), 'from_label' => Compare::label(end($window)), 'to_label' => Compare::label($window[0]),
            'reps' => $reps, 'reasons' => $reasons, 'totals' => $tot + ['reps' => count($reps)]];
    }
}
