<?php

namespace App\Services;

use Illuminate\Support\Facades\DB;

/**
 * Duplicate outlets: two or more SFA customer IDs that are really one shop.
 * Same area, same spot (median order GPS within RADIUS metres) and the same name:
 *  - Confirmed: identical once case, spaces and punctuation are ignored.
 *  - Possible: differs only by spacing, filler words (SHOP, GEN, WA...) or a one-letter typo.
 * Same rules as tools/build_top_customers.py, so the app and the Excel pack agree.
 */
class DuplicateOutlets
{
    public const RADIUS = 50.0;

    private const FILLER = ['SHOP', 'SHOPS', 'GEN', 'GENERAL', 'STORE', 'STORES', 'SUPERMARKET', 'SUPERMKT', 'MINIMART', 'MINI', 'MART',
        'WHOLESALE', 'WHOLESALERS', 'WHOLESALER', 'ENTERPRISE', 'ENTERPRISES', 'TRADERS', 'TRADER', 'TRADING', 'LTD', 'LIMITED', 'CO',
        'AND', 'THE', 'WA', 'BA', 'KWA', 'DUKA', 'KIOSK', 'CEREALS', 'HARDWARE'];

    private static function title(?string $s): string
    {
        return ucwords(strtolower(trim((string) $s)));
    }

    public static function cleanName(string $s): string
    {
        return trim(preg_replace('/[^A-Z0-9]+/', ' ', strtoupper($s)));
    }

    public static function metres(array $a, array $b): float
    {
        $p = M_PI / 180;
        $h = sin(($b[0] - $a[0]) * $p / 2) ** 2 + cos($a[0] * $p) * cos($b[0] * $p) * sin(($b[1] - $a[1]) * $p / 2) ** 2;

        return 2 * 6371000 * asin(min(1, sqrt($h)));
    }

    /** Near-identical names only: spacing, filler words or a one-letter typo. Never "A" vs "B" or "No.1" vs "No.24". */
    public static function sameName(string $a, string $b): bool
    {
        $ta = $a === '' ? [] : explode(' ', $a);
        $tb = $b === '' ? [] : explode(' ', $b);
        $digits = fn ($t) => array_values(array_unique(array_filter($t, fn ($w) => preg_match('/\d/', $w))));
        $letters = fn ($t) => array_values(array_unique(array_filter($t, fn ($w) => strlen($w) === 1)));
        $da = $digits($ta); $db = $digits($tb); sort($da); sort($db);
        $la = $letters($ta); $lb = $letters($tb); sort($la); sort($lb);
        if ($da !== $db || $la !== $lb) {
            return false;
        }
        if (str_replace(' ', '', $a) === str_replace(' ', '', $b)) {
            return true;
        }
        $ca = array_values(array_diff($ta, self::FILLER));
        $cb = array_values(array_diff($tb, self::FILLER));
        if ($ca && $ca === $cb) {
            return true;
        }
        $ja = implode('', $ca);
        $jb = implode('', $cb);

        // one-letter typo (DOCAT/DOCATT); same first letter so IMANI/AMANI and WENDO/PENDO stay apart
        return min(strlen($ja), strlen($jb)) >= 6 && $ja[0] === $jb[0] && levenshtein($ja, $jb) <= 1;
    }

    public static function build(array $s, string $day, array $subs): array
    {
        if (! $subs) {
            return ['empty' => true];
        }
        $repSub = [];
        foreach (DB::table('rep_snapshots as r')->join('snapshots as s', 's.id', '=', 'r.snapshot_id')->where('s.data_date', '<=', $day)
            ->orderBy('s.pulled_at')->get(['r.rep_key', 'r.rep', 'r.subregion']) as $x) {
            $repSub[$x->rep_key] = ['sub' => AppSettings::subregionOf($s, $x->rep_key, $x->subregion), 'rep' => $x->rep];
        }

        // one record per customer ID, from every loaded order line that carries GPS
        $out = [];
        $range = DB::table('order_lines')->where('data_date', '<=', $day)->selectRaw('min(data_date) a, max(data_date) b, count(*) n, sum(latitude is not null) g')->first();
        foreach (DB::table('order_lines')->where('data_date', '<=', $day)->whereNotNull('latitude')
            ->get(['customer_id', 'customer_name', 'customer_category', 'location', 'rep_key', 'rep', 'subregion', 'route', 'entry_id', 'value', 'entry_time', 'latitude', 'longitude']) as $l) {
            $o = &$out[$l->customer_id];
            $o ??= ['id' => (string) $l->customer_id, 'name' => '', 'category' => '', 'location' => '', 'last' => '', 'first' => $l->entry_time,
                'orders' => [], 'pts' => [], 'reps' => [], 'routes' => [], 'subs' => [], 'sales' => 0.0];
            $o['sales'] += (float) $l->value;
            if (! isset($o['orders'][$l->entry_id])) {
                $o['orders'][$l->entry_id] = true;
                $o['pts'][] = [(float) $l->latitude, (float) $l->longitude];
            }
            if ($l->entry_time >= $o['last']) {
                [$o['last'], $o['name'], $o['category'], $o['location']] = [$l->entry_time, (string) $l->customer_name, (string) $l->customer_category, (string) $l->location];
            }
            $o['first'] = min($o['first'], $l->entry_time);
            $o['reps'][$l->rep_key] = ($o['reps'][$l->rep_key] ?? 0) + (float) $l->value;
            $o['routes'][trim((string) $l->route)] = true;
            $sub = $repSub[$l->rep_key]['sub'] ?? self::title($l->subregion);
            $o['subs'][$sub] = ($o['subs'][$sub] ?? 0) + (float) $l->value;
            unset($o);
        }
        $outlets = [];
        foreach ($out as $o) {
            arsort($o['subs']);
            $sub = (string) array_key_first($o['subs']);
            if (! in_array($sub, $subs, true)) {
                continue;
            }
            $lat = array_column($o['pts'], 0);
            $lon = array_column($o['pts'], 1);
            arsort($o['reps']);
            $outlets[] = ['id' => $o['id'], 'name' => self::title($o['name']), 'key' => self::cleanName($o['name']), 'category' => self::title($o['category']),
                'location' => self::title($o['location']), 'sub' => $sub, 'pt' => [self::median($lat), self::median($lon)],
                'rep_keys' => array_keys($o['reps']), 'reps' => array_map(fn ($k) => $repSub[$k]['rep'] ?? self::title($k), array_keys($o['reps'])),
                'routes' => array_values(array_filter(array_keys($o['routes']))), 'orders' => count($o['orders']), 'sales' => round($o['sales'], 2),
                'first' => substr($o['first'], 0, 10), 'last' => substr($o['last'], 0, 10)];
        }

        // pairs at the same spot with matching names, joined into groups
        $parent = [];
        foreach ($outlets as $i => $o) {
            $parent[$i] = $i;
        }
        $find = function ($x) use (&$parent) {
            while ($parent[$x] !== $x) {
                $parent[$x] = $parent[$parent[$x]];
                $x = $parent[$x];
            }

            return $x;
        };
        $cell = self::RADIUS / 111000;
        $grid = [];
        foreach ($outlets as $i => $o) {
            $grid[$o['sub']][(int) floor($o['pt'][0] / $cell).':'.(int) floor($o['pt'][1] / $cell)][] = $i;
        }
        foreach ($grid as $cells) {
            foreach ($cells as $k => $members) {
                [$gx, $gy] = array_map('intval', explode(':', $k));
                $near = [];
                for ($dx = -1; $dx <= 1; $dx++) {
                    for ($dy = -1; $dy <= 1; $dy++) {
                        array_push($near, ...($cells[($gx + $dx).':'.($gy + $dy)] ?? []));
                    }
                }
                foreach ($members as $a) {
                    foreach ($near as $b) {
                        if ($a >= $b || self::metres($outlets[$a]['pt'], $outlets[$b]['pt']) > self::RADIUS) {
                            continue;
                        }
                        if ($outlets[$a]['key'] === $outlets[$b]['key'] || self::sameName($outlets[$a]['key'], $outlets[$b]['key'])) {
                            $ra = $find($a);
                            $rb = $find($b);
                            if ($ra !== $rb) {
                                $parent[$rb] = $ra;
                            }
                        }
                    }
                }
            }
        }
        $comp = [];
        foreach ($outlets as $i => $o) {
            $comp[$find($i)][] = $o;
        }

        $groups = [];
        foreach ($comp as $members) {
            if (count($members) < 2) {
                continue;
            }
            // keep the busiest ID: most orders, then most recent
            usort($members, fn ($a, $b) => [$b['orders'], $b['last'], $a['id']] <=> [$a['orders'], $a['last'], $b['id']]);
            $spread = 0.0;
            foreach ($members as $a) {
                foreach ($members as $b) {
                    $spread = max($spread, self::metres($a['pt'], $b['pt']));
                }
            }
            $shared = array_intersect(...array_map(fn ($m) => $m['rep_keys'], $members));
            $groups[] = [
                'level' => count(array_unique(array_column($members, 'key'))) === 1 ? 'Confirmed' : 'Possible',
                'subregion' => $members[0]['sub'], 'spread' => (int) round($spread), 'sales' => round(array_sum(array_column($members, 'sales')), 2),
                'same_rep' => (bool) $shared, 'rep' => $members[0]['reps'][0] ?? '', 'rep_key' => $members[0]['rep_keys'][0] ?? '', 'keep' => $members[0]['id'],
                'members' => array_map(fn ($m) => array_diff_key($m, ['key' => 1, 'rep_keys' => 1, 'sub' => 1]) + ['lat' => round($m['pt'][0], 6), 'lon' => round($m['pt'][1], 6)], $members),
            ];
        }
        usort($groups, fn ($a, $b) => [$a['level'] !== 'Confirmed', -count($a['members']), -$a['sales']] <=> [$b['level'] !== 'Confirmed', -count($b['members']), -$b['sales']]);
        foreach ($groups as $n => &$g) {
            $g['group'] = $n + 1;
        }
        unset($g);

        // per rep: the IDs to merge, as a message to send
        $reps = [];
        foreach ($groups as $g) {
            $r = &$reps[$g['rep_key']];
            $r ??= ['rep_key' => $g['rep_key'], 'rep' => $g['rep'], 'subregion' => $g['subregion'], 'groups' => 0, 'confirmed' => 0, 'extra_ids' => 0, 'items' => []];
            $r['groups']++;
            $r['confirmed'] += $g['level'] === 'Confirmed' ? 1 : 0;
            $r['extra_ids'] += count($g['members']) - 1;
            $r['items'][] = $g['group'];
            unset($r);
        }
        $byGroup = array_column($groups, null, 'group');
        foreach ($reps as &$r) {
            $r['message'] = self::message($r, $byGroup);
        }
        unset($r);
        $reps = array_values($reps);
        usort($reps, fn ($a, $b) => [$b['extra_ids'], $b['confirmed']] <=> [$a['extra_ids'], $a['confirmed']]);

        $bySub = [];
        foreach ($groups as $g) {
            $x = &$bySub[$g['subregion']];
            $x ??= ['subregion' => $g['subregion'], 'groups' => 0, 'confirmed' => 0, 'possible' => 0, 'ids' => 0, 'extra_ids' => 0, 'same_rep' => 0, 'sales' => 0.0];
            $x['groups']++;
            $x[$g['level'] === 'Confirmed' ? 'confirmed' : 'possible']++;
            $x['ids'] += count($g['members']);
            $x['extra_ids'] += count($g['members']) - 1;
            $x['same_rep'] += $g['same_rep'] ? 1 : 0;
            $x['sales'] += $g['sales'];
            unset($x);
        }
        ksort($bySub);

        return [
            'day' => $day, 'radius' => self::RADIUS, 'data_from' => $range->a, 'data_to' => $range->b,
            'lines' => (int) $range->n, 'lines_with_gps' => (int) $range->g, 'outlets_checked' => count($outlets),
            'groups_count' => count($groups), 'confirmed' => count(array_filter($groups, fn ($g) => $g['level'] === 'Confirmed')),
            'ids' => array_sum(array_map(fn ($g) => count($g['members']), $groups)), 'extra_ids' => array_sum(array_map(fn ($g) => count($g['members']) - 1, $groups)),
            'same_rep' => count(array_filter($groups, fn ($g) => $g['same_rep'])),
            'groups' => $groups, 'reps' => $reps, 'by_subregion' => array_values($bySub),
        ];
    }

    private static function median(array $v): float
    {
        sort($v);
        $n = count($v);

        return $n % 2 ? $v[intdiv($n, 2)] : ($v[$n / 2 - 1] + $v[$n / 2]) / 2;
    }

    /** WhatsApp message for a rep: the outlets that sit under more than one ID, and which ID to keep. */
    private static function message(array $r, array $byGroup): string
    {
        $first = explode(' ', $r['rep'])[0];
        $lines = array_map(function ($n) use ($byGroup) {
            $g = $byGroup[$n];
            $keep = $g['members'][0];
            $others = array_map(fn ($m) => $m['id'], array_slice($g['members'], 1));

            return "• {$keep['name']}: keep ID {$keep['id']}, stop using ".implode(', ', $others).($g['level'] === 'Possible' ? ' (please confirm it is the same shop)' : '');
        }, array_slice($r['items'], 0, 10));
        $more = count($r['items']) - 10;

        return "Hi {$first}, these outlets appear in the SFA under more than one customer ID at the same spot:\n".implode("\n", $lines)
            .($more > 0 ? "\n…and $more more." : '')."\n\nPlease book every order on the ID to keep, and don't create new IDs for outlets you already serve. We will ask for the extra IDs to be closed.";
    }
}
