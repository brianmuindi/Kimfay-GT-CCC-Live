<?php

namespace App\Services;

use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Reps on a route rotation (e.g. three routes for a weekday, worked in turn: MON 1 → MON 2 → MON 3 → MON 1, moving on
 * each week the rep works). The SFA's week-of-month plan can't follow that, so for these reps the day's route is
 * worked out from what they do:
 *  - the route of theirs for that weekday holding most of the outlets they visited (or that ordered) that day;
 *  - before the day's first visits, the route that usually follows the last one they worked on that weekday.
 * Which reps: those in the subregions set in Settings (mygt.rotation_subregions).
 */
class RouteRotation
{
    public const DEFAULT_SUBREGIONS = ['Upper Mountain', 'Lower Mountain', 'Nairobi West'];

    /** A route counts as the day's route only when at least this many of its outlets were visited. */
    private const MIN_MATCH = 3;

    /** @var array<string, array<string, array<string, array{name: ?string, shops: array<string, true>}>>> */
    private static array $routes = [];

    public static function subregions(array $s): array
    {
        $v = $s['mygt']['rotation_subregions'] ?? self::DEFAULT_SUBREGIONS;

        return is_array($v) ? array_values($v) : self::DEFAULT_SUBREGIONS;
    }

    /** Rep keys (of those given) whose subregion is on a rotation. */
    public static function reps(array $s, array $keys): array
    {
        $subs = self::subregions($s);
        if (! $subs || ! $keys) {
            return [];
        }
        $raw = [];
        foreach (array_chunk($keys, 400) as $chunk) {
            foreach (DB::table('rep_snapshots')->whereIn('rep_key', $chunk)->orderBy('snapshot_id')->get(['rep_key', 'subregion']) as $x) {
                $raw[$x->rep_key] = $x->subregion;
            }
        }
        $out = [];
        foreach ($keys as $k) {
            if (isset($raw[$k]) && in_array(AppSettings::subregionOf($s, $k, $raw[$k]), $subs, true)) {
                $out[] = $k;
            }
        }

        return $out;
    }

    /** The rep's routes per weekday (any week or frequency), each with its outlets. */
    public static function routesOf(string $repKey): array
    {
        if (isset(self::$routes[$repKey])) {
            return self::$routes[$repKey];
        }
        $r = [];
        if (Schema::hasTable('route_outlets')) {
            foreach (DB::table('route_outlets')->where('rep_key', $repKey)->get(['route_id', 'route', 'shop_id', 'visit_day']) as $x) {
                $d = strtoupper((string) $x->visit_day);
                $r[$d][$x->route_id] ??= ['name' => $x->route, 'shops' => []];
                $r[$d][$x->route_id]['shops'][(string) $x->shop_id] = true;
            }
        }

        return self::$routes[$repKey] = $r;
    }

    /** Outlets the rep was at on the day: check-ins logged by the sync, plus outlets that ordered from them. */
    public static function visitedOn(string $repKey, string $day): array
    {
        $v = [];
        if (Schema::hasTable('visit_log')) {
            foreach (DB::table('visit_log')->where('rep_key', $repKey)->where('data_date', $day)->pluck('shop_id') as $id) {
                $v[(string) $id] = true;
            }
        }
        foreach (DB::table('order_lines')->where('rep_key', $repKey)->where('data_date', $day)->distinct()->pluck('customer_id') as $id) {
            $v[(string) $id] = true;
        }

        return $v;
    }

    /** Of the rep's routes for the day's weekday, the one holding most of these visited outlets (null below MIN_MATCH). */
    public static function worked(string $repKey, string $day, array $visited): ?string
    {
        $best = null;
        $n = 0;
        foreach (self::routesOf($repKey)[strtoupper(date('D', strtotime($day)))] ?? [] as $rid => $r) {
            $m = count(array_intersect_key($r['shops'], $visited));
            if ($m > $n) {
                [$best, $n] = [(string) $rid, $m];
            }
        }

        return $n >= self::MIN_MATCH ? $best : null;
    }

    /**
     * The route the rep should work on the day if they haven't started: the route that has most often followed the
     * last one they worked on this weekday (learned from the last ~10 weeks). Null when there's no history.
     */
    public static function predict(string $repKey, string $day): ?string
    {
        $wd = strtoupper(date('D', strtotime($day)));
        if (empty(self::routesOf($repKey)[$wd])) {
            return null;
        }
        $seq = [];
        for ($i = 1; $i <= 10; $i++) {
            $d = date('Y-m-d', strtotime("$day -".(7 * $i).' day'));
            $w = self::worked($repKey, $d, self::visitedOn($repKey, $d));
            if ($w !== null) {
                $seq[] = $w;              // most recent first
            }
        }
        if (! $seq) {
            return null;
        }
        $next = [];
        for ($i = count($seq) - 1; $i > 0; $i--) {
            $next[$seq[$i]][$seq[$i - 1]] = ($next[$seq[$i]][$seq[$i - 1]] ?? 0) + 1;
        }
        $last = $seq[0];
        if (! empty($next[$last])) {
            arsort($next[$last]);

            return (string) array_key_first($next[$last]);
        }
        // never seen what follows it: the route worked longest ago (the one most "due")
        return (string) end($seq);
    }

    /**
     * The day's route for a rotation rep: ['route_id', 'name', 'how' => worked | predicted, 'shops' => [...]], or null
     * (then the SFA plan stands). $visited defaults to what's logged for the day.
     */
    public static function dayRoute(string $repKey, string $day, ?array $visited = null): ?array
    {
        $visited ??= self::visitedOn($repKey, $day);
        $rid = self::worked($repKey, $day, $visited);
        $how = 'worked';
        if ($rid === null) {
            $rid = $day >= date('Y-m-d') ? self::predict($repKey, $day) : null;
            $how = 'predicted';
        }
        $r = $rid !== null ? (self::routesOf($repKey)[strtoupper(date('D', strtotime($day)))][$rid] ?? null) : null;

        return $r ? ['route_id' => $rid, 'name' => $r['name'], 'how' => $how, 'shops' => $r['shops']] : null;
    }
}
