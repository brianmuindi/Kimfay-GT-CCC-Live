<?php

namespace App\Http\Controllers;

use App\Services\AppSettings;
use App\Services\DashboardCache;
use App\Services\Metrics;
use App\Services\MyGt;
use App\Services\Scope;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

/** MyGTApp: a DSR sees only their own rep; managers see every rep in their area. ?period=day|week|month */
class MyGtController extends Controller
{
    /** Alerts for managers: late check-ins, no check-in by noon (not on leave), and the end of day. Region by region, within the user's area. */
    public function alerts(Request $r): JsonResponse
    {
        $u = $r->user();
        if ($u->role === 'dsr') {
            return response()->json(['message' => 'Alerts are for managers.'], 403);
        }
        $s = AppSettings::load();
        $day = Metrics::availableDays()[0] ?? date('Y-m-d');
        $scope = Scope::for($u, $s);
        // cached per 5 minutes too, since "by noon" and "end of day" depend on the clock
        $data = DashboardCache::remember('alerts:'.md5(json_encode([$day, $scope->signature, intdiv((int) date('G') * 60 + (int) date('i'), 5)])), fn () => \App\Services\MyAlerts::build($s, $day, $scope->subregions === null ? null : $scope));

        return response()->json($data);
    }

    /** Customers: 80/20 month on month, channels and products, for the user's area (?region= narrows it) or a DSR's own book. ?period=day|week|month */
    public function customers(Request $r): JsonResponse
    {
        $u = $r->user();
        $s = AppSettings::load();
        $day = Metrics::availableDays()[0] ?? date('Y-m-d');
        $period = in_array($r->query('period'), ['day', 'week', 'month'], true) ? $r->query('period') : 'day';
        $dsr = $u->role === 'dsr';
        $scope = $dsr ? null : Scope::for($u, $s);
        $byRegion = Metrics::regionsForDay($s, $day, $scope && $scope->subregions !== null ? $scope : null);
        $region = ! $dsr && is_string($r->query('region')) && isset($byRegion[$r->query('region')]) ? $r->query('region') : null;
        if ($dsr) {
            $own = (string) $u->rep_key;
            $raw = DB::table('rep_snapshots')->where('rep_key', $own)->orderByDesc('snapshot_id')->value('subregion');
            $subs = $raw !== null ? [AppSettings::subregionOf($s, $own, $raw)] : [];
        } else {
            $own = null;
            $subs = $region ? $byRegion[$region] : array_merge([], ...array_values($byRegion));
        }
        $sig = $dsr ? 'rep:'.$own : $scope->signature.'|'.$region;
        $analysis = DashboardCache::remember('mycust:'.md5(json_encode([$period, $day, $sig])),
            fn () => \App\Services\MyCustomers::build($s, $period, $day, $scope && $scope->subregions !== null ? $scope : null, $own, $region));
        $key = $subs ? DashboardCache::remember('mykey:'.md5(json_encode([$day, $sig, $subs])), fn () => \App\Services\MyCustomers::keyOutlets($s, $day, $subs, $own)) : ['empty' => true];

        return response()->json($analysis + ['key' => $key, 'regions' => $dsr ? [] : array_keys($byRegion), 'region' => $region]);
    }

    /** The outlets in one channel: ?name=<channel>&period=day|week|month&region=. A DSR gets their own outlets only. */
    public function channelOutlets(Request $r): JsonResponse
    {
        $u = $r->user();
        $s = AppSettings::load();
        $day = Metrics::availableDays()[0] ?? date('Y-m-d');
        $period = in_array($r->query('period'), ['day', 'week', 'month'], true) ? $r->query('period') : 'day';
        $name = trim((string) $r->query('name'));
        if ($name === '') {
            return response()->json(['message' => 'Which channel?'], 422);
        }
        $dsr = $u->role === 'dsr';
        $scope = $dsr ? null : Scope::for($u, $s);
        $byRegion = Metrics::regionsForDay($s, $day, $scope && $scope->subregions !== null ? $scope : null);
        $region = ! $dsr && is_string($r->query('region')) && isset($byRegion[$r->query('region')]) ? $r->query('region') : null;
        $own = $dsr ? (string) $u->rep_key : null;
        $sig = $dsr ? 'rep:'.$own : $scope->signature.'|'.$region;

        return response()->json(DashboardCache::remember('mychan:'.md5(json_encode([$period, $day, $sig, $name])),
            fn () => \App\Services\MyCustomers::channelOutlets($s, $period, $day, $scope && $scope->subregions !== null ? $scope : null, $own, $region, $name)));
    }

    /** Unvisited outlets: a DSR sees their own; managers see their area, region by region. ?period=day|week|month */
    public function unvisited(Request $r): JsonResponse
    {
        $u = $r->user();
        $s = AppSettings::load();
        $day = Metrics::availableDays()[0] ?? date('Y-m-d');
        $period = in_array($r->query('period'), ['day', 'week', 'month'], true) ? $r->query('period') : 'day';
        if ($u->role === 'dsr') {
            return response()->json(\App\Services\Unvisited::build($s, $period, $day, null, (string) $u->rep_key));
        }
        $scope = Scope::for($u, $s);
        $data = DashboardCache::remember('unvisited:'.md5(json_encode([$period, $day, $scope->signature])), fn () => \App\Services\Unvisited::build($s, $period, $day, $scope->subregions === null ? null : $scope));

        return response()->json($data);
    }

    /** One rep's outlets on the latest day. A DSR always gets their own; a manager passes ?rep= within their area. */
    public function route(Request $r): JsonResponse
    {
        $u = $r->user();
        $s = AppSettings::load();
        $day = Metrics::availableDays()[0] ?? date('Y-m-d');
        if ($u->role === 'dsr') {
            $key = (string) $u->rep_key;
        } else {
            $key = strtoupper(trim((string) $r->query('rep')));
            $sub = DB::table('rep_snapshots')->where('rep_key', $key)->orderByDesc('snapshot_id')->value('subregion');
            if ($key === '' || $sub === null || ! Scope::for($u, $s)->allows(AppSettings::subregionOf($s, $key, $sub))) {
                return response()->json(['message' => 'That rep is not in your area.'], 403);
            }
        }
        if ($key === '') {
            return response()->json(['message' => 'Your account is not linked to a rep.'], 422);
        }

        return response()->json(DashboardCache::remember('myroute:'.md5($day.'|'.$key), fn () => \App\Services\MyRoute::build($s, $day, $key)));
    }

    /** The rep a request is about: a DSR always themselves; a manager passes ?rep= (or rep in the body) within their area. */
    private function repFor(Request $r, array $s): array
    {
        $u = $r->user();
        if ($u->role === 'dsr') {
            $key = (string) $u->rep_key;

            return $key === '' ? [null, response()->json(['message' => 'Your account is not linked to a rep.'], 422)] : [$key, null];
        }
        $key = strtoupper(trim((string) ($r->input('rep') ?? $r->query('rep'))));
        $sub = $key === '' ? null : DB::table('rep_snapshots')->where('rep_key', $key)->orderByDesc('snapshot_id')->value('subregion');
        if ($sub === null || ! Scope::for($u, $s)->allows(AppSettings::subregionOf($s, $key, $sub))) {
            return [null, response()->json(['message' => 'That rep is not in your area.'], 403)];
        }

        return [$key, null];
    }

    /** Outlets on a rep's route plan that haven't bought in the last two full months or this month: for the rep to confirm. */
    public function lapsed(Request $r): JsonResponse
    {
        $s = AppSettings::load();
        [$key, $err] = $this->repFor($r, $s);
        if ($err) {
            return $err;
        }
        $day = Metrics::availableDays()[0] ?? date('Y-m-d');

        return response()->json(\App\Services\ActiveRoute::lapsed($key, $day));
    }

    /** A rep (or their manager) answers for a lapsed outlet: still trading, or closed / moved. Viewers can't. */
    public function checkOutlet(Request $r, string $shop): JsonResponse
    {
        $u = $r->user();
        if ($u->role === 'viewer') {
            return response()->json(['message' => "View-only accounts can't change this."], 403);
        }
        $s = AppSettings::load();
        [$key, $err] = $this->repFor($r, $s);
        if ($err) {
            return $err;
        }
        $v = $r->validate(['status' => 'required|in:active,closed,clear', 'note' => 'nullable|string|max:200']);
        // only outlets on this rep's own route plan
        if (! DB::table('route_outlets')->where('rep_key', $key)->where('shop_id', $shop)->exists()) {
            return response()->json(['message' => "That outlet is not on this rep's routes."], 404);
        }
        if ($v['status'] === 'clear') {
            DB::table('outlet_checks')->where('shop_id', $shop)->delete();
        } else {
            DB::table('outlet_checks')->updateOrInsert(['shop_id' => $shop], [
                'rep_key' => $key, 'status' => $v['status'], 'note' => $v['note'] ?? null,
                'checked_by' => $u->id, 'checked_by_name' => $u->name, 'checked_at' => now(),
            ]);
        }
        DashboardCache::bump();

        return response()->json(['ok' => true]);
    }

    /** Road to 30K: outlets served per month against the goals set in Settings. Everyone sees the national picture. */
    public function road(Request $r): JsonResponse
    {
        $s = AppSettings::load();
        $day = Metrics::availableDays()[0] ?? date('Y-m-d');
        $sig = md5($day.json_encode($s['mygt']['road'] ?? []));
        $national = DashboardCache::remember('road:'.$sig, fn () => \App\Services\Road::build($s, $day));
        // the person's own part: their goal from the region goals admins set, shared out by outlets served
        $reps = DashboardCache::remember('roadreps:'.md5($day.($national['baseline_from'] ?? '').($national['baseline_to'] ?? '')), fn () => \App\Services\Road::perRep($s, $day, $national['last_full_month'] ?? null));

        // rep-first goals: each region's goal is the sum of its reps' goals; national viewers can open a region to see its reps
        $plan = \App\Services\Road::goals($s, $reps);
        $months = max(1, (int) $national['months_left']);
        $known = array_column($national['regions'], 'region');
        foreach ($plan['regions'] as $name => $g) {
            if (! in_array($name, $known, true)) {
                $national['regions'][] = ['region' => $name, 'current' => 0, 'last' => 0, 'goal' => null];
            }
        }
        foreach ($national['regions'] as &$g) {
            $p = $plan['regions'][$g['region']] ?? null;
            $g['goal'] = $p && $p['goal'] ? $p['goal'] : null;
            $g['reps_goal'] = $p['reps_goal'] ?? null;
            $g['new_routes'] = $p['new_routes'] ?? 0;
            $g['route'] = $p['route'] ?? 0;
            $g['factor'] = $p['factor'] ?? null;
            $g['custom'] = $p['custom'] ?? false;
            $g['reps_last'] = $p['last'] ?? 0;
            $rs = array_values(array_filter($plan['reps'], fn ($x) => $x['region'] === $g['region']));
            usort($rs, fn ($a, $b) => ($b['goal'] ?? -1) <=> ($a['goal'] ?? -1) ?: strcmp($a['rep'], $b['rep']));
            $g['reps'] = array_map(fn ($x) => ['key' => $x['key'], 'rep' => $x['rep'], 'subregion' => $x['subregion'], 'last' => $x['last'], 'current' => $x['current'], 'goal' => $x['goal'],
                'route' => $x['route'], 'cap' => $x['cap'], 'floored' => $x['floored'] ?? false, 'at_max' => $x['at_max'] ?? false,
                'per_month' => $x['goal'] ? (int) ceil(max(0, $x['goal'] - $x['last']) / $months) : null], $rs);
        }
        unset($g);
        usort($national['regions'], fn ($a, $b) => ($b['goal'] ?? 0) <=> ($a['goal'] ?? 0) ?: $b['last'] <=> $a['last']);

        // the New routes & DSRs lever: what current reps can't hold on their routes, unless an admin typed their own estimate
        foreach ($national['levers'] as &$l) {
            if ($l['key'] === 'new_routes' && $l['value'] === null && $plan['new_routes'] > 0) {
                $l['value'] = $plan['new_routes'];
                $l['sub'] = $plan['new_reps'] ? "About {$plan['new_reps']} more DSRs at ~{$plan['typical_cap']} outlets each" : 'Beyond what current routes hold';
            }
        }
        unset($l);

        return response()->json($national + ['growth' => $plan['factor'], 'reps_goal' => $plan['reps_total'], 'new_routes' => $plan['new_routes'], 'new_reps' => $plan['new_reps'],
            'typical_cap' => $plan['typical_cap'], 'route_stretch' => $plan['stretch'], 'rep_min' => $plan['floor'], 'rep_max' => $plan['ceiling'], 'scope' => \App\Services\Road::scoped($s, $national, $reps, $r->user())]);
    }

    public function show(Request $r): JsonResponse
    {
        $u = $r->user();
        $s = AppSettings::load();
        $days = Metrics::availableDays();
        $day = $days[0] ?? date('Y-m-d');
        $period = in_array($r->query('period'), ['day', 'week', 'month'], true) ? $r->query('period') : 'day';

        $snapId = DB::table('snapshots')->where('data_date', $day)->orderByDesc('pulled_at')->value('id');
        if ($u->role === 'dsr') {
            // a rep sees only themselves, plus totals for their subregion and region and their rank there
            $own = $u->rep_key;
            $mine = $own && $snapId ? DB::table('rep_snapshots')->where('snapshot_id', $snapId)->where('rep_key', $own)->first() : null;
            if (! $mine) {
                $mine = $own ? DB::table('rep_snapshots')->where('rep_key', $own)->orderByDesc('snapshot_id')->first() : null;
            }
            $sub = $mine ? AppSettings::subregionOf($s, $own, $mine->subregion) : null;
            $region = $sub ? AppSettings::regionOf($s, $sub) : null;
            $regionSubs = $region ? (Metrics::regionsForDay($s, $day)[$region] ?? [$sub]) : [];
            $peers = [];
            foreach ($snapId ? DB::table('rep_snapshots')->where('snapshot_id', $snapId)->get(['rep_key', 'subregion']) : [] as $x) {
                if (in_array(AppSettings::subregionOf($s, $x->rep_key, $x->subregion), $regionSubs, true)) {
                    $peers[] = $x->rep_key;
                }
            }
            $peers = array_values(array_unique(array_merge($peers, $own ? [$own] : [])));
            sort($peers);
            $all = DashboardCache::remember('mygt:'.md5(json_encode([$period, $day, $peers])), fn () => MyGt::build($s, $period, $day, $peers));
            $data = ['reps' => array_values(array_filter($all['reps'] ?? [], fn ($r) => $r['key'] === $own))] + $all;
            $data['area'] = $own && $sub ? MyGt::area($all['reps'] ?? [], $own, $sub, $region) : null;
            $latest = DB::table('snapshots')->where('data_date', $day)->max('pulled_at');

            return response()->json($data + ['day' => $day, 'as_of' => $latest ? Metrics::clock(substr($latest, 11, 5)) : null,
                'me' => ['name' => $u->name, 'role' => $u->role, 'role_label' => $u->toPublic()['role_label'], 'rep_key' => $u->rep_key]]);
        } else {
            // every rep on the latest sales report whose subregion this manager can see
            $scope = Scope::for($u, $s);
            $snap = DB::table('snapshots')->where('data_date', $day)->orderByDesc('pulled_at')->value('id');
            $keys = [];
            foreach ($snap ? DB::table('rep_snapshots')->where('snapshot_id', $snap)->get(['rep_key', 'subregion']) : [] as $x) {
                if ($scope->allows(AppSettings::subregionOf($s, $x->rep_key, $x->subregion))) {
                    $keys[] = $x->rep_key;
                }
            }
        }
        sort($keys);
        $data = DashboardCache::remember('mygt:'.md5(json_encode([$period, $day, $keys])), fn () => MyGt::build($s, $period, $day, $keys));
        $latest = DB::table('snapshots')->where('data_date', $day)->max('pulled_at');

        return response()->json($data + ['day' => $day, 'as_of' => $latest ? Metrics::clock(substr($latest, 11, 5)) : null,
            'me' => ['name' => $u->name, 'role' => $u->role, 'role_label' => $u->toPublic()['role_label'], 'rep_key' => $u->rep_key]]);
    }
}
