<?php

namespace App\Services;

use App\Support\Xlsx;
use Illuminate\Support\Facades\DB;
use RuntimeException;
use Throwable;

/**
 * Turns SFA exports into stored records.
 *
 * Every loader takes a list of records keyed by the SFA's column names (upper case),
 * so a live-API source only has to produce the same records and call the same loader.
 */
class Ingest
{
    public const KINDS = [
        'sales_by_reps' => 'Sales by reps',
        'orders' => 'Order lines (export master)',
        'rep_status' => 'Rep status (off day, leave, unwell)',
        'off_route' => 'Off-route requests',
        'route_plan' => 'Route plan',
        'targets' => 'DSR monthly targets',
        'leave' => 'Leave requests',
        'sfa' => 'SFA database sync',
    ];

    private const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

    public static function key(?string $name): string
    {
        return strtoupper(trim(preg_replace('/\s+/', ' ', (string) $name)));
    }

    public static function title(?string $name): string
    {
        return implode(' ', array_map(fn ($w) => ucfirst(strtolower($w)), preg_split('/\s+/', trim((string) $name), -1, PREG_SPLIT_NO_EMPTY)));
    }

    public static function num($s): float
    {
        $s = str_replace(',', '', trim((string) $s));

        return is_numeric($s) ? (float) $s : 0.0;
    }

    public static function cleanTime($s): string
    {
        $s = Xlsx::asDateText((string) $s);

        return ($s === '' || str_starts_with($s, '--')) ? '' : substr($s, 0, 19);
    }

    public static function nowIso(): string
    {
        return date('Y-m-d\TH:i');
    }

    public static function toMin(string $hhmm): int
    {
        [$h, $m] = array_map('intval', explode(':', substr($hhmm, 0, 5)));

        return $h * 60 + $m;
    }

    // ---------- reading and detecting ----------

    /** @return array<int, array{0: string, 1: array}> [sheet name, rows] */
    public static function readTables(string $filename, string $path): array
    {
        if (preg_match('/\.xls[xm]$/i', $filename)) {
            $out = [];
            foreach (Xlsx::read($path) as $name => $rows) {
                $out[] = [$name, $rows];
            }

            return $out;
        }
        $text = file_get_contents($path);
        $text = preg_replace('/^\xEF\xBB\xBF/', '', $text);
        $rows = [];
        $fh = fopen('php://memory', 'r+');
        fwrite($fh, $text);
        rewind($fh);
        while (($r = fgetcsv($fh, 0, ',', '"', '')) !== false) {
            $rows[] = $r;
        }
        fclose($fh);

        return [['csv', $rows]];
    }

    /** Header row + rows -> records. Duplicate headers keep their first column. */
    public static function records(array $rows): array
    {
        if (! $rows) {
            return [];
        }
        $first = [];
        foreach ($rows[0] as $i => $h) {
            $h = strtoupper(trim((string) $h));
            $first[$h] ??= $i;
        }
        $out = [];
        foreach (array_slice($rows, 1) as $r) {
            if (! array_filter($r, fn ($c) => trim((string) $c) !== '')) {
                continue;
            }
            $rec = [];
            foreach ($first as $h => $i) {
                $rec[$h] = $r[$i] ?? '';
            }
            $out[] = $rec;
        }

        return $out;
    }

    public static function detect(array $tables): array
    {
        $names = array_column($tables, 0);
        if (in_array('Regional Targets', $names, true) || in_array('Assumptions', $names, true)) {
            return ['targets', null];
        }
        foreach ($tables as [$name, $rows]) {
            if (! $rows) {
                continue;
            }
            $hdr = array_map(fn ($h) => strtoupper(trim((string) $h)), $rows[0]);
            $has = fn (array $need) => ! array_diff($need, $hdr);
            if ($has(['UNIQUE SUCCESSFUL VISITS', 'SALES', 'NAME'])) {
                return ['sales_by_reps', $rows];
            }
            if ($has(['ENTRY_ID', 'SALES_REP', 'VALUE_SOLD'])) {
                return ['orders', $rows];
            }
            if ($has(['VISIT_DAY', 'ROUTE_NAME', 'USER_NAME'])) {
                return ['route_plan', $rows];
            }
            if ($has(['REP NAME', 'CATEGORY', 'STATUS DATE'])) {
                return ['rep_status', $rows];
            }
            if ($has(['USER', 'CATEGORY', 'REQUEST START', 'REQUESTED DAYS'])) {
                return ['leave', $rows];
            }
            if ($has(['REP NAME', 'REASON', 'REQUEST START'])) {
                return ['off_route', $rows];
            }
        }

        return [null, null];
    }

    public static function pulledFromFilename(string $filename): ?string
    {
        $f = basename($filename);
        if (preg_match('/(\d{4})-(\d{2})-(\d{2})T(\d{2})(\d{2})/', $f, $m)) {
            return "$m[1]-$m[2]-$m[3]T$m[4]:$m[5]";
        }
        if (preg_match('/(\d{4})_(\d{2})_(\d{2})_(\d{1,2})_(\d{2})_\d{2}(am|pm)/i', $f, $m)) {
            $h = ((int) $m[4]) % 12 + (strtolower($m[6]) === 'pm' ? 12 : 0);

            return sprintf('%s-%s-%sT%02d:%s', $m[1], $m[2], $m[3], $h, $m[5]);
        }
        if (preg_match('/(1[6-9]\d{11})/', $f, $m)) {
            return date('Y-m-d\TH:i', intdiv((int) $m[1], 1000));
        }

        return null;
    }

    public static function nearestSlot(array $s, string $hhmm): string
    {
        $t = self::toMin($hhmm);
        $best = null;
        foreach ($s['checkpoints'] as $c) {
            if ($best === null || abs(self::toMin($c['time']) - $t) < abs(self::toMin($best) - $t)) {
                $best = $c['time'];
            }
        }

        return $best ?? substr($hhmm, 0, 5);
    }

    // ---------- loaders ----------

    /**
     * Sales by reps is cumulative for each day: every pull holds the day's totals so far.
     * A file may cover several days. Each day becomes a snapshot:
     *  - today: a snapshot at the time the file was pulled;
     *  - an earlier day: that day's closing figures, stored at the end of the selling day.
     * A snapshot identical to the day's latest one adds nothing and is skipped.
     */
    public static function loadSalesByReps(array $recs, int $uploadId, ?string $pulled, array $s): array
    {
        if (! $recs) {
            throw new RuntimeException('The sales report has no rows.');
        }
        $pulled = $pulled ?: self::nowIso();
        $pulledDay = substr($pulled, 0, 10);
        $byDay = [];
        foreach ($recs as $r) {
            $d = substr(trim($r['DATE'] ?? ''), 0, 10);
            if ($d !== '') {
                $byDay[$d][] = $r;
            }
        }
        if (! $byDay) {
            throw new RuntimeException('The sales report has no dates.');
        }
        ksort($byDay);
        $parts = [];
        $sum = ['days' => [], 'new_snapshots' => 0, 'unchanged_days' => 0, 'reps_changed' => 0];
        foreach ($byDay as $day => $rs) {
            $closing = $day < $pulledDay;
            $at = $closing ? $day.'T'.$s['day_end'] : $day.'T'.substr($pulled, 11, 5);
            $rows = [];
            foreach ($rs as $r) {
                $rows[self::key($r['NAME'])] = [
                    'rep_key' => self::key($r['NAME']), 'rep' => self::title($r['NAME']), 'sfa_id' => $r['ID'] ?? '',
                    'subregion' => self::title($r['REGION'] ?? ''), 'planned_visits' => (int) self::num($r['TARGET VISIT'] ?? 0),
                    'actual_visits' => (int) self::num($r['ACTUAL VISITS'] ?? 0), 'unique_visits' => (int) self::num($r['UNIQUE VISITS'] ?? 0),
                    'successful_visits' => (int) self::num($r['SUCCESSFUL VISITS'] ?? 0), 'productive_calls' => (int) self::num($r['UNIQUE SUCCESSFUL VISITS'] ?? 0),
                    'sales' => round(self::num($r['SALES'] ?? 0), 2), 'first_checkin' => self::cleanTime($r['FIRST CHECKIN'] ?? ''),
                    'last_checkin' => self::cleanTime($r['LAST CHECKIN'] ?? ''), 'last_checkout' => self::cleanTime($r['LAST CHECKOUT'] ?? ''),
                    'working_time' => trim($r['WORKING TIME'] ?? ''), 'off_route_requests' => (int) self::num($r['OFF ROUTE REQUESTS'] ?? 0),
                ];
            }
            // Compare with the latest snapshot already stored for this day, up to this time.
            $prev = DB::table('snapshots')->where('data_date', $day)->where('pulled_at', '<=', $at)->orderByDesc('pulled_at')->first();
            $changed = count($rows);
            if ($prev) {
                $old = [];
                foreach (DB::table('rep_snapshots')->where('snapshot_id', $prev->id)->get() as $o) {
                    $old[$o->rep_key] = [$o->actual_visits, $o->productive_calls, round($o->sales, 2), $o->planned_visits];
                }
                $changed = 0;
                foreach ($rows as $k => $r) {
                    if (($old[$k] ?? null) !== [$r['actual_visits'], $r['productive_calls'], $r['sales'], $r['planned_visits']]) {
                        $changed++;
                    }
                }
                if ($changed === 0) {
                    $sum['unchanged_days']++;
                    $sum['days'][] = $day;
                    $parts[] = $prev->pulled_at === $at ? "$day: ".substr($at, 11, 5).' snapshot already loaded' : "$day: no change since ".substr($prev->pulled_at, 11, 5);

                    continue;
                }
            }
            DB::table('snapshots')->where(['data_date' => $day, 'pulled_at' => $at])->delete();
            $slot = $closing ? end($s['checkpoints'])['time'] : self::nearestSlot($s, substr($at, 11, 5));
            $sid = DB::table('snapshots')->insertGetId(['data_date' => $day, 'pulled_at' => $at, 'slot' => $slot, 'upload_id' => $uploadId]);
            foreach (array_chunk(array_values($rows), 200) as $chunk) {
                DB::table('rep_snapshots')->insert(array_map(fn ($r) => ['snapshot_id' => $sid] + $r, $chunk));
            }
            $sum['new_snapshots']++;
            $sum['reps_changed'] += $changed;
            $sum['days'][] = $day;
            $parts[] = $closing
                ? "$day: closing figures, ".($prev ? "$changed of ".count($rows).' reps changed' : count($rows).' reps')
                : "$day: ".substr($at, 11, 5)." snapshot for the $slot checkpoint, ".($prev ? "$changed of ".count($rows).' reps moved since '.substr($prev->pulled_at, 11, 5) : count($rows).' reps');
        }

        return [max(array_keys($byDay)), $pulledDay === max(array_keys($byDay)) ? $pulled : max(array_keys($byDay)).'T'.$s['day_end'], implode('; ', $parts), $sum];
    }

    /**
     * Order exports overlap: each one repeats lines already loaded and adds new ones.
     * Lines are matched on order + product + unit. New lines are added, changed lines updated,
     * and lines missing from this file are kept (an export may cover a shorter window).
     */
    /** Order GPS and the outlet's SFA location and category, for the duplicate-outlet check. */
    public static function geo(array $r): array
    {
        $lat = self::num($r['LATITUDE'] ?? null);
        $lon = self::num($r['LONGITUDE'] ?? null);
        $ok = $lat !== 0.0 && $lon !== 0.0 && abs($lat) <= 90 && abs($lon) <= 180;

        return ['latitude' => $ok ? $lat : null, 'longitude' => $ok ? $lon : null,
            'location' => trim((string) ($r['LOCATION_NAME'] ?? '')) ?: null, 'customer_category' => trim((string) ($r['CUSTOMER_CATEGORY'] ?? '')) ?: null];
    }

    public static function loadOrders(array $recs, int $uploadId, ?string $pulled, array $s): array
    {
        $incoming = [];
        $seen = [];
        foreach ($recs as $r) {
            $entry = self::cleanTime($r['ENTRY_TIME'] ?? '');
            $day = substr($entry, 0, 10);
            if ($day === '' || ($r['ENTRY_ID'] ?? '') === '') {
                continue;
            }
            $uom = strtoupper(trim($r['UNIT_UOM_NAME'] ?? ''));
            // The same product can appear twice in one order (a promo line, say): number repeats so each line keeps its own key.
            $base = $r['ENTRY_ID'].'|'.($r['PRODUCT_CODE'] ?? $r['PRODUCT_ID'] ?? '').'|'.$uom;
            $seen[$base] = ($seen[$base] ?? 0) + 1;
            $key = $base.'|'.$seen[$base];
            $incoming[$key] = [
                'data_date' => $day, 'entry_id' => $r['ENTRY_ID'], 'rep_key' => self::key($r['SALES_REP'] ?? ''), 'rep' => self::title($r['SALES_REP'] ?? ''),
                'sfa_rep_id' => $r['SALES_REP_ID'] ?? '', 'subregion' => self::title($r['REGION_NAME'] ?? ''), 'customer_id' => $r['CUSTOMER_ID'] ?? '',
                'customer_name' => $r['CUSTOMER_NAME'] ?? '', 'route' => $r['ROUTE_NAME'] ?? '', 'category' => strtoupper($r['PRODUCT_CATEGORY'] ?? ''),
                'brand' => strtoupper($r['BRAND_NAME'] ?? ''), 'product' => $r['PRODUCT_SKU'] ?? '', 'product_code' => $r['PRODUCT_CODE'] ?? '',
                'cases' => round(self::num($r['HIGHEST_UNIT_SOLD'] ?? 0), 4), 'value' => round(self::num($r['VALUE_SOLD'] ?? 0), 2),
                'entry_time' => $entry, 'upload_id' => $uploadId, 'line_key' => $key, 'uom' => $uom, 'verification' => $r['VERIFICATION'] ?? '',
            ] + self::geo($r);
        }
        if (! $incoming) {
            throw new RuntimeException('No order lines with an order number and entry time.');
        }
        $existing = [];
        $geoFill = [];
        foreach (array_chunk(array_keys($incoming), 500) as $keys) {
            foreach (DB::table('order_lines')->whereIn('line_key', $keys)->get(['line_key', 'cases', 'value', 'verification', 'latitude']) as $e) {
                $existing[$e->line_key] = [round((float) $e->cases, 4), round((float) $e->value, 2), (string) $e->verification];
                if ($e->latitude === null && $incoming[$e->line_key]['latitude'] !== null) {
                    $geoFill[$e->line_key] = true; // loaded before GPS was kept: add it now
                }
            }
        }
        foreach (array_keys($geoFill) as $key) {
            DB::table('order_lines')->where('line_key', $key)->update(array_intersect_key($incoming[$key], self::geo([])));
        }
        $new = $upd = $same = 0;
        $insert = [];
        $byDay = [];
        foreach ($incoming as $key => $row) {
            $byDay[$row['data_date']] = ($byDay[$row['data_date']] ?? 0) + 1;
            if (! isset($existing[$key])) {
                $insert[] = $row;
                $new++;
            } elseif ($existing[$key] !== [$row['cases'], $row['value'], (string) $row['verification']]) {
                DB::table('order_lines')->where('line_key', $key)->update(['cases' => $row['cases'], 'value' => $row['value'], 'verification' => $row['verification']]); // upload_id stays the upload that first brought the line
                $upd++;
            } else {
                $same++;
            }
        }
        foreach (array_chunk($insert, 200) as $chunk) {
            DB::table('order_lines')->insert($chunk);
        }
        self::rememberSupervisors($recs);
        ksort($byDay);
        $orders = count(array_unique(array_column($insert, 'entry_id')));
        $range = array_key_first($byDay) === array_key_last($byDay) ? array_key_first($byDay) : array_key_first($byDay).' to '.array_key_last($byDay);
        $msg = count($incoming)." lines for $range: $new new".($orders ? " ($orders new orders)" : '').", $upd updated, $same already loaded";

        return [array_key_last($byDay), $pulled, $msg, ['new' => $new, 'updated' => $upd, 'unchanged' => $same, 'days' => array_keys($byDay)]];
    }

    /** Keeps each rep's latest supervisor (SUPERVISOR column of the order export). */
    public static function rememberSupervisors(array $recs): void
    {
        $latest = [];
        foreach ($recs as $r) {
            $sup = trim($r['SUPERVISOR'] ?? '');
            $rep = self::key($r['SALES_REP'] ?? '');
            $when = $r['ENTRY_TIME'] ?? '';
            if ($sup !== '' && $rep !== '' && (! isset($latest[$rep]) || $when >= $latest[$rep][1])) {
                $latest[$rep] = [self::title($sup), $when];
            }
        }
        foreach ($latest as $rep => [$sup]) {
            DB::table('rep_supervisors')->updateOrInsert(['rep_key' => $rep], ['supervisor' => $sup, 'updated_at' => date('Y-m-d H:i:s')]);
        }
    }

    private static function upsertIssue(string $sourceKey, array $data): void
    {
        $stamp = self::nowIso();
        $old = DB::table('issues')->where('source_key', $sourceKey)->first();
        if ($old) {
            $upd = ['detail' => $data['detail'], 'updated_at' => $stamp];
            if ($data['verification'] !== '') {
                $upd['verification'] = $data['verification'];
            }
            if ($data['status'] === 'Resolved') {
                $upd['status'] = 'Resolved';
            }
            DB::table('issues')->where('id', $old->id)->update($upd);
        } else {
            DB::table('issues')->insert($data + ['source' => 'auto', 'source_key' => $sourceKey, 'created_at' => $stamp, 'updated_at' => $stamp]);
        }
    }

    private static function repSubregion(string $repKey, string $day): string
    {
        $r = DB::table('rep_snapshots as rs')->join('snapshots as s', 's.id', '=', 'rs.snapshot_id')
            ->where('rs.rep_key', $repKey)->orderByRaw('s.data_date = ? desc', [$day])->orderByDesc('s.pulled_at')->value('rs.subregion');

        return $r === null ? '' : AppSettings::subregionOf(AppSettings::load(), $repKey, $r);
    }

    /** Leave requests are matched on the request ID: new ones are added, changed ones (approved, declined) updated. */
    public static function loadLeave(array $recs, int $uploadId, ?string $pulled, array $s): array
    {
        $new = $upd = $same = 0;
        $cats = [];
        $d10 = fn ($v) => substr(self::cleanTime($v), 0, 10) ?: null;
        foreach ($recs as $r) {
            $id = trim((string) ($r['#ID'] ?? $r['ID'] ?? ''));
            if ($id === '' || trim((string) ($r['USER'] ?? '')) === '') {
                continue;
            }
            $row = ['request_id' => $id, 'rep_key' => self::key($r['USER']), 'rep' => self::title($r['USER']), 'category' => self::title($r['CATEGORY'] ?? ''),
                'request_start' => $d10($r['REQUEST START'] ?? ''), 'request_end' => $d10($r['REQUEST END'] ?? ''), 'requested_days' => ((int) ($r['REQUESTED DAYS'] ?? 0)) ?: null,
                'request_notes' => trim((string) ($r['REQUEST NOTES'] ?? '')), 'entry_time' => self::cleanTime($r['ENTRY TIME'] ?? '') ?: null,
                'approved_start' => $d10($r['APPROVED START'] ?? ''), 'approved_end' => $d10($r['APPROVED END'] ?? ''), 'approved_notes' => trim((string) ($r['APPROVED NOTES'] ?? '')),
                'status' => self::title($r['STATUS'] ?? ''), 'approved_by' => self::title($r['APPROVED BY'] ?? ''), 'status_date' => self::cleanTime($r['DATE'] ?? '') ?: null];
            $st = $row['status'] ?: 'Unknown';
            $cats[$st] = ($cats[$st] ?? 0) + 1;
            $old = DB::table('leave_requests')->where('request_id', $id)->first();
            if (! $old) {
                DB::table('leave_requests')->insert($row + ['upload_id' => $uploadId]);
                $new++;
            } elseif (array_diff_assoc(array_map('strval', $row), array_map('strval', array_intersect_key((array) $old, $row)))) {
                DB::table('leave_requests')->where('request_id', $id)->update($row);
                $upd++;
            } else {
                $same++;
            }
        }
        $n = $new + $upd + $same;
        ksort($cats);
        $parts = array_map(fn ($k, $v) => "$v ".strtolower($k), array_keys($cats), $cats);
        $msg = "$n leave ".($n === 1 ? 'request' : 'requests').' ('.implode(', ', $parts)."): $new new, $upd updated, $same already loaded";

        return [substr($pulled ?: self::nowIso(), 0, 10), $pulled, $msg, ['new' => $new, 'updated' => $upd, 'unchanged' => $same]];
    }

    /** Status categories that are about availability, not a problem in the field. */
    public const AVAILABILITY = ['OFF DAY', 'ON LEAVE', 'LEAVE', 'ANNUAL LEAVE', 'SICK LEAVE', 'MATERNITY LEAVE', 'UNWELL', 'SICK'];

    /** A status update that describes a problem in the field (rain, traffic, outlets closed…), not just "off" or "on leave". */
    public static function isChallenge(?string $category, ?string $notes): bool
    {
        $n = trim((string) $notes);

        return $n !== '' && ! in_array(strtoupper(trim((string) $category)), self::AVAILABILITY, true) && strcasecmp($n, trim((string) $category)) !== 0;
    }

    /** Log a challenge as its own case, so it stays open after the rep checks in (the "Not active" case closes then). */
    public static function logChallenge(array $row, array $s): void
    {
        $notes = trim((string) $row['notes']);
        $time = substr((string) $row['status_date'], 11, 5);
        $tags = Coaching::tags($notes);
        self::upsertIssue('challenge:'.$row['data_date'].':'.$row['rep_key'].':'.substr(md5(strtolower($notes)), 0, 8), [
            'data_date' => $row['data_date'], 'subregion' => $row['subregion'], 'rep' => $row['rep'], 'issue_type' => 'Challenge reported',
            'detail' => ($tags ? implode(', ', $tags).': ' : '').$notes.($time && $time !== '00:00' ? ' (reported '.Metrics::clock($time).')' : ''),
            'intervention' => 'Call the rep: confirm how many outlets and orders it affects, and agree the fix or the support they need',
            'owner' => 'Supervisor / CCC', 'deadline' => $row['data_date'].'T'.(end($s['checkpoints'])['time'] ?? '16:30'),
            'status' => 'Open', 'verification' => '',
        ]);
    }

    /** Cases for challenges in status updates already loaded (safe to run again). */
    public static function backfillChallenges(): int
    {
        $s = AppSettings::load();
        $n = 0;
        foreach (DB::table('rep_status')->get() as $r) {
            if (self::isChallenge($r->category, $r->notes)) {
                self::logChallenge((array) $r, $s);
                $n++;
            }
        }

        return $n;
    }

    /** Rep status records are matched on rep + day + category; new ones are added and changed ones updated. */
    public static function loadRepStatus(array $recs, int $uploadId, ?string $pulled, array $s): array
    {
        $new = $upd = $same = 0;
        $days = [];
        foreach ($recs as $r) {
            $when = self::cleanTime($r['STATUS DATE'] ?? '') ?: ($pulled ?: self::nowIso());
            $day = substr($when, 0, 10);
            $days[$day] = true;
            $k = self::key($r['REP NAME'] ?? '');
            $sub = AppSettings::subregionOf($s, $k, self::title($r['REGION NAME'] ?? '') ?: self::repSubregion($k, $day));
            $approved = trim($r['APPROVED BY'] ?? '');
            $row = [
                'data_date' => $day, 'rep_key' => $k, 'rep' => self::title($r['REP NAME'] ?? ''), 'subregion' => $sub,
                'category' => $r['CATEGORY'] ?? '', 'notes' => $r['NOTES'] ?? '', 'status_date' => $when, 'approved_by' => self::title($approved),
                'approval_notes' => $r['APPROVAL NOTES'] ?? '', 'approval_date' => self::cleanTime($r['APPROVAL DATE'] ?? ''),
                'status_key' => "$k|$day|".strtoupper($r['CATEGORY'] ?? ''),
            ];
            $old = DB::table('rep_status')->where('status_key', $row['status_key'])->first();
            if (! $old) {
                DB::table('rep_status')->insert($row);
                $new++;
            } elseif ([$old->notes, $old->approved_by, $old->approval_notes] !== [$row['notes'], $row['approved_by'], $row['approval_notes']]) {
                DB::table('rep_status')->where('status_key', $row['status_key'])->update($row);
                $upd++;
            } else {
                $same++;
            }
            [$what, $owner] = $s['playbook']['Not active'];
            self::upsertIssue("status:$day:$k", [
                'data_date' => $day, 'subregion' => $sub, 'rep' => self::title($r['REP NAME'] ?? ''), 'issue_type' => 'Not active',
                'detail' => implode(': ', array_filter([$r['CATEGORY'] ?? '', $r['NOTES'] ?? ''])), 'intervention' => $what, 'owner' => $owner,
                'deadline' => $day.'T'.($s['checkpoints'][1]['time'] ?? '11:00'), 'status' => $approved ? 'Resolved' : 'Open',
                'verification' => $approved ? trim('Approved by '.self::title($approved).': '.($r['APPROVAL NOTES'] ?? ''), ': ') : '',
            ]);
            if (self::isChallenge($row['category'], $row['notes'])) {
                self::logChallenge($row, $s);
            }
        }

        return [$days ? max(array_keys($days)) : null, $pulled, count($recs)." rep status records: $new new, $upd updated, $same already loaded", ['new' => $new, 'updated' => $upd, 'unchanged' => $same]];
    }

    /**
     * A "Not active" case (often from a system-generated off day in the rep status file) is closed once the
     * rep is seen working that day: check-ins on the latest sales report, or orders. Runs after every upload.
     */
    public static function closeWorkedNotActive(): int
    {
        $open = DB::table('issues')->where('issue_type', 'Not active')->whereNotIn('status', ['Resolved'])->get();
        $closed = 0;
        foreach ($open as $i) {
            $k = self::key($i->rep);
            $snap = DB::table('snapshots')->where('data_date', $i->data_date)->orderByDesc('pulled_at')->first();
            $row = $snap ? DB::table('rep_snapshots')->where('snapshot_id', $snap->id)->where('rep_key', $k)->first() : null;
            $orders = DB::table('order_lines')->where('data_date', $i->data_date)->where('rep_key', $k)->distinct()->count('entry_id');
            if (! ($row && (int) $row->actual_visits > 0) && ! $orders) {
                continue;
            }
            $how = $row && (int) $row->actual_visits > 0
                ? 'first check-in '.Metrics::clock(substr((string) $row->first_checkin, 11, 5)).", {$row->actual_visits} visits by ".Metrics::clock(substr($snap->pulled_at, 11, 5))
                : "$orders orders entered";
            DB::table('issues')->where('id', $i->id)->update([
                'status' => 'Resolved', 'updated_at' => date('Y-m-d\TH:i'),
                'verification' => trim(($i->verification ? $i->verification.' · ' : '')."Closed automatically: the rep worked ($how)."),
            ]);
            $closed++;
        }

        return $closed;
    }

    /** Off-route requests are matched on their SFA ID (or rep + time); new ones are added and changed ones updated. */
    public static function loadOffRoute(array $recs, int $uploadId, ?string $pulled, array $s): array
    {
        $new = $upd = $same = 0;
        $days = [];
        foreach ($recs as $r) {
            $when = self::cleanTime($r['ENTRY TIME'] ?? '') ?: (self::cleanTime($r['REQUEST START'] ?? '') ?: ($pulled ?: self::nowIso()));
            $day = substr($when, 0, 10);
            $days[$day] = true;
            $k = self::key($r['REP NAME'] ?? '');
            $rkey = ($r['ID'] ?? '') !== '' ? 'id:'.$r['ID'] : "$k|$when";
            $row = [
                'data_date' => $day, 'rep_key' => $k, 'rep' => self::title($r['REP NAME'] ?? ''), 'request_start' => self::cleanTime($r['REQUEST START'] ?? ''),
                'request_end' => self::cleanTime($r['REQUEST END'] ?? ''), 'reason' => $r['REASON'] ?? '', 'status' => $r['STATUS'] ?? '', 'entry_time' => $when,
                'request_key' => $rkey,
            ];
            $old = DB::table('off_route')->where('request_key', $rkey)->first();
            if (! $old) {
                DB::table('off_route')->insert($row);
                $new++;
            } elseif ([$old->status, $old->request_end, $old->reason] !== [$row['status'], $row['request_end'], $row['reason']]) {
                DB::table('off_route')->where('request_key', $rkey)->update($row);
                $upd++;
            } else {
                $same++;
            }
            [$what, $owner] = $s['playbook']['Off-route request'];
            self::upsertIssue('offroute:'.$rkey, [
                'data_date' => $day, 'subregion' => self::repSubregion($k, $day), 'rep' => self::title($r['REP NAME'] ?? ''), 'issue_type' => 'Off-route request',
                'detail' => $r['REASON'] ?? '', 'intervention' => $what, 'owner' => $owner, 'deadline' => $day.'T'.($s['checkpoints'][2]['time'] ?? '14:00'),
                'status' => strtolower($r['STATUS'] ?? '') === 'active' ? 'In progress' : 'Resolved', 'verification' => '',
            ]);
        }

        return [$days ? max(array_keys($days)) : null, $pulled, count($recs)." off-route requests: $new new, $upd updated, $same already loaded", ['new' => $new, 'updated' => $upd, 'unchanged' => $same]];
    }

    public static function loadRoutePlan(array $recs, int $uploadId, ?string $pulled, array $s): array
    {
        $agg = [];
        foreach ($recs as $r) {
            if (strtolower($r['CUSTOMER_STATUS'] ?? 'active') !== 'active') {
                continue;
            }
            $k = self::key($r['USER_NAME'] ?? '')."\t".($r['VISIT_DAY'] ?? '')."\t".($r['ROUTE_NAME'] ?? '');
            $agg[$k] = ($agg[$k] ?? 0) + 1;
        }
        DB::table('route_plan')->delete();
        $rows = [];
        $routes = [];
        foreach ($agg as $k => $n) {
            [$rep, $dayName, $route] = explode("\t", $k);
            $rows[] = ['rep_key' => $rep, 'visit_day' => $dayName, 'route' => $route, 'outlets' => $n];
            $routes[$route] = true;
        }
        foreach (array_chunk($rows, 300) as $chunk) {
            DB::table('route_plan')->insert($chunk);
        }

        return [null, $pulled, count($recs).' outlets on '.count($routes).' routes (the route plan is replaced, since each export is the full plan)', []];
    }

    public static function loadTargets(array $tables, int $uploadId, ?string $pulled, array $s): array
    {
        $count = 0;
        $months = [];
        foreach ($tables as [$sheet, $rows]) {
            if (in_array($sheet, ['Assumptions', 'Regional Targets'], true) || count($rows) < 3) {
                continue;
            }
            $cols = [];
            foreach ($rows[1] as $i => $h) {
                if (in_array($h, self::MONTHS, true)) {
                    $cols[$i] = $h;
                }
            }
            if (! $cols) {
                continue;
            }
            $year = preg_match('/(20\d\d)/', $rows[0][0] ?? '', $ym) ? (int) $ym[1] : (int) date('Y');
            $rep = null;
            foreach (array_slice($rows, 2) as $r) {
                if (isset($r[1]) && str_starts_with((string) $r[1], 'Reference')) {
                    $rep = $r[0];

                    continue;
                }
                if (! $rep || ! ($r[0] ?? '')) {
                    continue;
                }
                $label = strtolower($r[0]);
                $metric = match (true) {
                    str_starts_with($label, 'value') => 'value',
                    str_starts_with($label, 'kim-fay volume') => 'kimfay_volume',
                    str_starts_with($label, 'outlets') => 'outlets',
                    str_starts_with($label, 'avg basket') => 'abv',
                    str_starts_with($label, 'lppc') => 'lppc',
                    str_starts_with($label, 'tp + serviettes') => 'tp_serv',
                    default => null,
                };
                if (! $metric) {
                    continue;
                }
                foreach ($cols as $i => $mon) {
                    if (($r[$i] ?? '') === '') {
                        continue;
                    }
                    $month = sprintf('%d-%02d', $year, array_search($mon, self::MONTHS, true) + 1);
                    $months[$month] = true;
                    DB::table('targets')->updateOrInsert(
                        ['month' => $month, 'rep_key' => self::key($rep), 'metric' => $metric],
                        ['subregion' => $sheet, 'rep' => self::title($rep), 'value' => self::num($r[$i])]
                    );
                    $count++;
                }
            }
        }
        if (! $count) {
            throw new RuntimeException('No DSR target blocks found in the workbook.');
        }
        ksort($months);

        return [null, $pulled, "$count target values for ".count($months).' months ('.implode(', ', array_keys($months)).'), merged with what was loaded', []];
    }

    /**
     * Store one uploaded export and merge it with what is already loaded.
     * An identical file (same fingerprint) that was loaded before is recognised and skipped.
     */
    public static function ingestFile(string $filename, string $tmpPath, ?string $pulledAt = null): array
    {
        $s = AppSettings::load();
        $hash = hash_file('sha256', $tmpPath);
        $pulled = $pulledAt ?: self::pulledFromFilename($filename);
        $result = ['filename' => $filename, 'kind' => null, 'label' => null, 'status' => 'error', 'message' => '', 'data_date' => null, 'pulled_at' => $pulled, 'summary' => null];
        $seen = DB::table('uploads')->where('file_hash', $hash)->where('status', 'ok')->orderByDesc('id')->first();
        if ($seen) {
            DB::table('uploads')->insert([
                'kind' => $seen->kind, 'filename' => $filename, 'uploaded_at' => date('Y-m-d\TH:i:s'), 'data_date' => $seen->data_date,
                'pulled_at' => $seen->pulled_at, 'status' => 'skipped', 'file_hash' => $hash,
                'message' => 'Same file as one loaded on '.str_replace('T', ' ', substr($seen->uploaded_at, 0, 16)).'. Nothing new to add.',
            ]);

            return array_merge($result, ['kind' => $seen->kind, 'label' => self::KINDS[$seen->kind] ?? null, 'status' => 'skipped', 'data_date' => $seen->data_date,
                'pulled_at' => $seen->pulled_at, 'message' => 'Already loaded on '.str_replace('T', ' ', substr($seen->uploaded_at, 0, 16)).'. Nothing new to add.']);
        }
        $dir = storage_path('app/uploads');
        if (! is_dir($dir)) {
            mkdir($dir, 0775, true);
        }
        $safe = substr(preg_replace('/[^A-Za-z0-9._ -]/', '_', basename($filename)), -120);
        $stored = $dir.DIRECTORY_SEPARATOR.date('Ymd-His').'-'.$safe;
        copy($tmpPath, $stored);
        try {
            $tables = self::readTables($filename, $stored);
            [$kind, $rows] = self::detect($tables);
            $result['kind'] = $kind;
            $result['label'] = self::KINDS[$kind] ?? null;
            if (! $kind) {
                throw new RuntimeException('Not a recognised SFA export. Expected sales by reps, export master, rep status, off-route, route plan, leave management or targets.');
            }
            DB::transaction(function () use ($kind, $rows, $tables, $filename, $stored, $hash, &$pulled, $s, &$result) {
                $uid = DB::table('uploads')->insertGetId([
                    'kind' => $kind, 'filename' => $filename, 'stored_path' => $stored, 'uploaded_at' => date('Y-m-d\TH:i:s'),
                    'pulled_at' => $pulled, 'status' => 'processing', 'file_hash' => $hash,
                ]);
                if ($kind === 'targets') {
                    [$day, $pulled, $msg, $sum] = self::loadTargets($tables, $uid, $pulled, $s);
                    $n = 0;
                } else {
                    $recs = self::records($rows);
                    $n = count($recs);
                    $fn = ['sales_by_reps' => 'loadSalesByReps', 'orders' => 'loadOrders', 'rep_status' => 'loadRepStatus',
                        'off_route' => 'loadOffRoute', 'route_plan' => 'loadRoutePlan', 'leave' => 'loadLeave'][$kind];
                    [$day, $pulled, $msg, $sum] = self::$fn($recs, $uid, $pulled, $s);
                }
                DB::table('uploads')->where('id', $uid)->update(['data_date' => $day, 'pulled_at' => $pulled, 'rows' => $n, 'status' => 'ok', 'message' => $msg, 'summary' => json_encode($sum)]);
                $result = array_merge($result, ['status' => 'ok', 'message' => $msg, 'data_date' => $day, 'pulled_at' => $pulled, 'id' => $uid, 'summary' => $sum]);
            });
            if ($closed = self::closeWorkedNotActive()) {
                $result['message'] .= " · $closed 'Not active' ".($closed === 1 ? 'case' : 'cases').' closed: the rep checked in';
            }
            DashboardCache::bump();
        } catch (Throwable $e) {
            $result['message'] = $e->getMessage();
            DB::table('uploads')->insert([
                'kind' => $result['kind'], 'filename' => $filename, 'stored_path' => $stored, 'uploaded_at' => date('Y-m-d\TH:i:s'),
                'pulled_at' => $pulled, 'status' => 'error', 'message' => $e->getMessage(), 'file_hash' => $hash,
            ]);
        }

        return $result;
    }
}
