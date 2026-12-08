<?php

namespace App\Services;

use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Route plan adherence on ACTIVE outlets only. An outlet on a rep's route counts as active when it bought (from any rep)
 * in the last two full months or this month so far, or the rep confirmed it is still trading. Outlets on the plan that
 * haven't bought since are "lapsed": left out of adherence and listed for the rep to confirm (still trading / closed).
 *
 * Needs route_outlets (the SFA sync fills it) and unvisited_outlets for the day; without them callers fall back to the
 * sales report's planned visits.
 */
class ActiveRoute
{
    /** A confirmed "still trading" counts as active for this many days. */
    public const CONFIRM_DAYS = 60;

    /** The first day of the active window: the 1st of the month two months before $day (Dec 7 → Oct 1). */
    public static function since(string $day): string
    {
        return date('Y-m-01', strtotime(substr($day, 0, 7).'-01 -2 month'));
    }

    public static function available(): bool
    {
        return Schema::hasTable('route_outlets') && DB::table('route_outlets')->exists();
    }

    /** Is a route on the plan for the day: its weekday, and weekly / fortnightly / monthly week (the SFA's own rule). */
    private static function on(object $r, string $day): bool
    {
        if (strtoupper((string) $r->visit_day) !== strtoupper(date('D', strtotime($day)))) {
            return false;
        }
        $w = (int) ceil((int) date('j', strtotime($day)) / 7);
        $freq = strtolower((string) $r->visit_frequency);
        $vw = (int) $r->visit_week;

        return $freq === 'weekly' || ($freq === 'fortnight' && $vw % 2 === $w % 2) || ($freq === 'monthly' && $vw === $w) || ! in_array($freq, ['weekly', 'fortnight', 'monthly'], true);
    }

    /**
     * The active set among these shops as of $day: bought since the window start, or confirmed still trading lately.
     * Shops an admin or rep marked closed are never active.
     *
     * @return array<string, true>
     */
    public static function activeShops(array $shops, string $day): array
    {
        $since = self::since($day);
        $active = [];
        foreach (array_chunk(array_values(array_unique($shops)), 800) as $chunk) {
            foreach (DB::table('order_lines')->whereIn('customer_id', $chunk)->whereBetween('data_date', [$since, $day])->distinct()->pluck('customer_id') as $c) {
                $active[(string) $c] = true;
            }
        }
        if (Schema::hasTable('outlet_checks')) {
            $fresh = date('Y-m-d H:i:s', strtotime($day.' -'.self::CONFIRM_DAYS.' day'));
            foreach (array_chunk(array_values(array_unique($shops)), 800) as $chunk) {
                foreach (DB::table('outlet_checks')->whereIn('shop_id', $chunk)->get(['shop_id', 'status', 'checked_at']) as $c) {
                    if ($c->status === 'closed') {
                        unset($active[$c->shop_id]);
                    } elseif ($c->status === 'active' && $c->checked_at >= $fresh) {
                        $active[$c->shop_id] = true;
                    }
                }
            }
        }

        return $active;
    }

    /**
     * Per rep and synced day: active outlets planned, how many of them were visited, and lapsed outlets planned.
     *
     * @return array<string, array<string, array{planned: int, visited: int, lapsed: int}>>
     */
    public static function days(array $keys, array $days, string $asOf): array
    {
        if (! $keys || ! $days || ! self::available()) {
            return [];
        }
        $synced = DB::table('unvisited_outlets')->whereIn('data_date', $days)->distinct()->pluck('data_date')->all();
        if (! $synced) {
            return [];
        }
        $plan = [];
        $shops = [];
        foreach (array_chunk($keys, 400) as $chunk) {
            foreach (DB::table('route_outlets')->whereIn('rep_key', $chunk)->get(['rep_key', 'shop_id', 'visit_day', 'visit_week', 'visit_frequency']) as $r) {
                $plan[$r->rep_key][] = $r;
                $shops[] = $r->shop_id;
            }
        }
        $active = self::activeShops($shops, $asOf);
        $missed = [];
        foreach (DB::table('unvisited_outlets')->whereIn('data_date', $synced)->whereIn('rep_key', array_keys($plan))->get(['data_date', 'rep_key', 'shop_id']) as $u) {
            $missed[$u->rep_key][$u->data_date][$u->shop_id] = true;
        }
        // reps on a route rotation: the day's route is the one they worked (or are due), not the SFA's week-of-month pick
        $rotation = array_flip(RouteRotation::reps(AppSettings::load(), array_keys($plan)));
        $out = [];
        foreach ($plan as $k => $rows) {
            foreach ($synced as $d) {
                $dr = isset($rotation[$k]) ? RouteRotation::dayRoute($k, $d) : null;
                if ($dr) {
                    $planned = $dr['shops'];
                    $act = array_intersect_key($planned, $active);
                    $visited = count(array_intersect_key($act, RouteRotation::visitedOn($k, $d)));
                    $out[$k][$d] = ['planned' => count($act), 'visited' => $visited, 'lapsed' => count($planned) - count($act),
                        'route' => $dr['name'], 'route_how' => $dr['how']];
                    continue;
                }
                $planned = [];
                foreach ($rows as $r) {
                    if (self::on($r, $d)) {
                        $planned[$r->shop_id] = true;
                    }
                }
                if (! $planned) {
                    continue;
                }
                $act = array_intersect_key($planned, $active);
                $visited = count(array_diff_key($act, $missed[$k][$d] ?? []));
                $out[$k][$d] = ['planned' => count($act), 'visited' => $visited, 'lapsed' => count($planned) - count($act)];
            }
        }

        return $out;
    }

    /**
     * One rep's lapsed outlets: on their route plan, no order since the window start, not confirmed lately.
     * Each with its route(s), the last order ever (any rep) and the rep's answer if they gave one.
     */
    public static function lapsed(string $repKey, string $day): array
    {
        if (! self::available()) {
            return ['available' => false, 'since' => self::since($day), 'outlets' => []];
        }
        $rows = DB::table('route_outlets')->where('rep_key', $repKey)->get(['shop_id', 'shop_name', 'route', 'visit_day']);
        $byShop = [];
        foreach ($rows as $r) {
            $b = &$byShop[$r->shop_id];
            $b ??= ['name' => $r->shop_name, 'routes' => [], 'days' => []];
            if ($r->route) {
                $b['routes'][$r->route] = true;
            }
            if ($r->visit_day) {
                $b['days'][$r->visit_day] = true;
            }
            unset($b);
        }
        $active = self::activeShops(array_keys($byShop), $day);
        $lapsedIds = array_values(array_diff(array_map('strval', array_keys($byShop)), array_keys($active)));
        $lastOrder = [];
        foreach (array_chunk($lapsedIds, 800) as $chunk) {
            foreach (DB::table('order_lines')->whereIn('customer_id', $chunk)->where('data_date', '<=', $day)->groupBy('customer_id')->selectRaw('customer_id, max(data_date) d, max(customer_name) n')->get() as $o) {
                $lastOrder[(string) $o->customer_id] = ['day' => $o->d, 'name' => $o->n];
            }
        }
        $checks = Schema::hasTable('outlet_checks') ? DB::table('outlet_checks')->whereIn('shop_id', $lapsedIds ?: ['-'])->get()->keyBy('shop_id') : collect();
        $out = [];
        foreach ($lapsedIds as $id) {
            $b = $byShop[$id];
            $c = $checks[$id] ?? null;
            $out[] = [
                'shop_id' => $id, 'shop' => MyRoute::tidy($b['name'] ?: ($lastOrder[$id]['name'] ?? null)) ?: 'Outlet '.$id,
                'routes' => array_keys($b['routes']), 'days' => array_keys($b['days']),
                'last_order' => $lastOrder[$id]['day'] ?? null,
                'check' => $c ? ['status' => $c->status, 'note' => $c->note, 'by' => $c->checked_by_name, 'at' => substr((string) $c->checked_at, 0, 10)] : null,
            ];
        }
        // not yet answered first, then those that bought most recently (likeliest still trading)
        usort($out, fn ($a, $b) => ($a['check'] ? 1 : 0) <=> ($b['check'] ? 1 : 0) ?: strcmp((string) ($b['last_order'] ?? ''), (string) ($a['last_order'] ?? '')) ?: strcmp($a['shop'], $b['shop']));

        return [
            'available' => true, 'since' => self::since($day), 'since_label' => date('j M', strtotime(self::since($day))),
            'on_route' => count($byShop), 'active' => count($byShop) - count($lapsedIds), 'lapsed' => count($lapsedIds),
            'to_confirm' => count(array_filter($out, fn ($o) => ! $o['check'])), 'closed' => count(array_filter($out, fn ($o) => ($o['check']['status'] ?? '') === 'closed')),
            'outlets' => $out,
        ];
    }
}
