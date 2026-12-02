<?php

namespace App\Http\Controllers;

use App\Services\AppSettings;
use App\Services\Coaching;
use App\Services\DashboardCache;
use App\Services\DuplicateOutlets;
use App\Services\Ingest;
use App\Services\KeyOutlets;
use App\Services\Leaderboard;
use App\Services\Lppc;
use App\Services\Metrics;
use App\Services\Scope;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

class CccController extends Controller
{
    private const ISSUE_FIELDS = ['data_date', 'subregion', 'rep', 'issue_type', 'detail', 'intervention', 'owner', 'deadline', 'status', 'verification'];

    public function dashboard(Request $r): JsonResponse
    {
        $day = $r->query('day');
        $region = $r->query('region');
        $sub = $r->query('subregion');
        $started = microtime(true);
        $hit = true;
        $scope = Scope::for($r->user(), AppSettings::load());
        $data = DashboardCache::remember('dash:'.md5(json_encode([$day, $region, $sub, $scope->signature])), function () use ($day, $region, $sub, $scope, &$hit) {
            $hit = false;

            return Metrics::compute($day, $region, $sub, $scope);
        });
        $data['user'] = $r->user()->toPublic();

        return response()->json($data)->withHeaders([
            'X-Cache' => $hit ? 'HIT' : 'MISS',
            'X-Cache-Store' => DashboardCache::driver(),
            'Server-Timing' => 'app;dur='.round((microtime(true) - $started) * 1000, 1),
        ]);
    }

    /** LPPC coaching for the chosen day and area: per-rep figures, one-line orders and morning messages (cached with the dashboards). */
    public function lppc(Request $r): JsonResponse
    {
        $s = AppSettings::load();
        $scope = Scope::for($r->user(), $s);
        [$day, $region, $sub] = [$r->query('day'), $r->query('region'), $r->query('subregion')];
        $key = md5(json_encode([$day, $region, $sub, $scope->signature]));
        $data = DashboardCache::remember('lppc:'.$key, function () use ($key, $day, $region, $sub, $scope, $s) {
            $d = DashboardCache::remember('dash:'.$key, fn () => Metrics::compute($day, $region, $sub, $scope));

            return ! empty($d['empty']) ? ['empty' => true, 'day' => $d['day']] : Lppc::build($d, $s);
        });

        return response()->json($data);
    }

    /**
     * Rep leaderboard: ?period=day|week|month|quarter|year, ?day=, and ?area=region (the chosen region or subregion) or all (every region the user can see).
     */
    public function leaderboard(Request $r): JsonResponse
    {
        $s = AppSettings::load();
        $scope = Scope::for($r->user(), $s);
        $days = Metrics::availableDays();
        $day = $r->query('day') ?: ($days[0] ?? date('Y-m-d'));
        $period = in_array($r->query('period'), Leaderboard::PERIODS, true) ? $r->query('period') : 'week';
        $regions = Metrics::regionsForDay($s, $day, $scope);
        $region = isset($regions[$r->query('region')]) ? $r->query('region') : (isset($regions[$s['default_region']]) ? $s['default_region'] : array_key_first($regions));
        $sub = in_array($r->query('subregion'), $regions[$region] ?? [], true) ? $r->query('subregion') : null;
        $all = $r->query('area') === 'all';
        $subs = $all ? array_merge(...array_values($regions ?: [[]])) : ($sub ? [$sub] : ($regions[$region] ?? []));
        $data = DashboardCache::remember('board:'.md5(json_encode([$period, $day, $subs])), fn () => Leaderboard::build($s, $period, $day, $subs));

        return response()->json($data + ['area' => $all ? 'All regions' : ($sub ?: $region), 'day' => $day]);
    }

    /** Key outlets (80/20) for the chosen region or subregion (?area=all: every region the user can see), with tasks per rep. */
    public function keyOutlets(Request $r): JsonResponse
    {
        $s = AppSettings::load();
        $scope = Scope::for($r->user(), $s);
        $days = Metrics::availableDays();
        $day = $r->query('day') ?: ($days[0] ?? date('Y-m-d'));
        $regions = Metrics::regionsForDay($s, $day, $scope);
        $region = isset($regions[$r->query('region')]) ? $r->query('region') : (isset($regions[$s['default_region']]) ? $s['default_region'] : array_key_first($regions));
        $sub = in_array($r->query('subregion'), $regions[$region] ?? [], true) ? $r->query('subregion') : null;
        $all = $r->query('area') === 'all';
        $subs = $all ? array_merge(...array_values($regions ?: [[]])) : ($sub ? [$sub] : ($regions[$region] ?? []));
        $data = DashboardCache::remember('keyout:'.md5(json_encode([$day, $subs])), fn () => KeyOutlets::build($s, $day, $subs));

        return response()->json($data + ['area' => $all ? 'All regions' : ($sub ?: $region)]);
    }

    /** Secondary sales outlets (80/20) summed per region the user can see, with each rep's row: for the all-regions summary download. */
    public function keyOutletsSummary(Request $r): JsonResponse
    {
        $s = AppSettings::load();
        $scope = Scope::for($r->user(), $s);
        $days = Metrics::availableDays();
        $day = $r->query('day') ?: ($days[0] ?? date('Y-m-d'));
        $out = [];
        foreach (Metrics::regionsForDay($s, $day, $scope) as $region => $subs) {
            // same cache entry as the page's region view, so a region already opened costs nothing here
            $d = DashboardCache::remember('keyout:'.md5(json_encode([$day, $subs])), fn () => KeyOutlets::build($s, $day, $subs));
            if (! empty($d['empty'])) {
                continue;
            }
            $out[] = ['region' => $region, 'subregions' => $subs]
                + array_diff_key($d, array_flip(['outlets', 'lost', 'concentration', 'weekly', 'segments', 'tasks', 'month']))
                + ['tasks' => array_map(fn ($t) => array_diff_key($t, ['items' => 1, 'message' => 1]), $d['tasks']),
                    'month' => array_diff_key($d['month'] ?? [], ['outlets' => 1])];
        }

        return response()->json(['day' => $day, 'regions' => $out]);
    }

    /** Duplicate outlets: customer IDs at the same spot with the same name, in the user's area. */
    public function duplicateOutlets(Request $r): JsonResponse
    {
        $s = AppSettings::load();
        $scope = Scope::for($r->user(), $s);
        $days = Metrics::availableDays();
        $day = $r->query('day') ?: ($days[0] ?? date('Y-m-d'));
        $regions = Metrics::regionsForDay($s, $day, $scope);
        $region = isset($regions[$r->query('region')]) ? $r->query('region') : (isset($regions[$s['default_region']]) ? $s['default_region'] : array_key_first($regions));
        $sub = in_array($r->query('subregion'), $regions[$region] ?? [], true) ? $r->query('subregion') : null;
        $all = $r->query('area') === 'all';
        $subs = $all ? array_merge(...array_values($regions ?: [[]])) : ($sub ? [$sub] : ($regions[$region] ?? []));
        $data = DashboardCache::remember('dupout:'.md5(json_encode([$day, $subs])), fn () => DuplicateOutlets::build($s, $day, $subs));

        return response()->json($data + ['area' => $all ? 'All regions' : ($sub ?: $region)]);
    }

    /** LPPC repair: save the rep's commitment, the products shops refused and why, and the support agreed. */
    public function saveLppcPlan(Request $r): JsonResponse
    {
        $d = $r->validate(['day' => 'required|date_format:Y-m-d', 'rep_key' => 'required|string|max:120', 'rep' => 'required|string|max:120',
            'commitment' => 'nullable|string|max:1000', 'support' => 'nullable|string|max:1000', 'objections' => 'nullable|array|max:20',
            'objections.*.product' => 'nullable|string|max:120', 'objections.*.reason' => 'nullable|string|in:Price,Stock,Demand,Competition,Other', 'objections.*.note' => 'nullable|string|max:300']);
        $s = AppSettings::load();
        $snap = DB::table('snapshots')->where('data_date', $d['day'])->orderByDesc('pulled_at')->first();
        $row = $snap ? DB::table('rep_snapshots')->where('snapshot_id', $snap->id)->where('rep_key', $d['rep_key'])->first() : null;
        if (! $row || ! Scope::for($r->user(), $s)->allows(AppSettings::subregionOf($s, $row->rep_key, $row->subregion))) {
            return response()->json(['message' => 'No such rep in your area.'], 404);
        }
        DB::table('lppc_plans')->updateOrInsert(['data_date' => $d['day'], 'rep_key' => $d['rep_key']], ['rep' => $d['rep'],
            'commitment' => $d['commitment'] ?? '', 'support' => $d['support'] ?? '',
            'objections' => json_encode(array_values(array_filter($d['objections'] ?? [], fn ($o) => ! empty($o['product']) || ! empty($o['note'])))),
            'created_by' => $r->user()->name, 'updated_at' => date('Y-m-d H:i')]);
        DashboardCache::bump();

        return response()->json(['ok' => true]);
    }

    /** Actions for every region the user can see, each split by subregion (cached with the dashboards). */
    public function actions(Request $r): JsonResponse
    {
        $s = AppSettings::load();
        $scope = Scope::for($r->user(), $s);
        $day = $r->query('day');
        $days = Metrics::availableDays();
        $day = $day ?: ($days[0] ?? date('Y-m-d'));
        $out = [];
        foreach (array_keys(Metrics::regionsForDay($s, $day, $scope)) as $region) {
            $d = DashboardCache::remember('dash:'.md5(json_encode([$day, $region, null, $scope->signature])), fn () => Metrics::compute($day, $region, null, $scope));
            if (! empty($d['empty'])) {
                continue;
            }
            $out[] = ['region' => $region, 'subregions' => $d['subregions'], 'as_of_label' => $d['as_of_label'], 'actions' => $d['actions']];
        }
        usort($out, fn ($a, $b) => ($b['actions'][$b['region']]['summary']['at_stake'] ?? 0) <=> ($a['actions'][$a['region']]['summary']['at_stake'] ?? 0));

        return response()->json(['day' => $day, 'regions' => $out]);
    }

    /** "Already handled": hides a rep's action until the next sales upload. */
    public function dismissAction(Request $r): JsonResponse
    {
        $data = $r->validate(['rep_key' => 'required|string', 'day' => 'required|date_format:Y-m-d', 'note' => 'nullable|string|max:200']);
        $s = AppSettings::load();
        $latest = DB::table('snapshots')->where('data_date', $data['day'])->orderByDesc('pulled_at')->first();
        $row = $latest ? DB::table('rep_snapshots')->where('snapshot_id', $latest->id)->where('rep_key', $data['rep_key'])->first() : null;
        if (! $row || ! Scope::for($r->user(), $s)->allows(AppSettings::subregionOf($s, $row->rep_key, $row->subregion))) {
            return response()->json(['message' => 'No such rep in your area.'], 404);
        }
        DB::table('action_dismissals')->insert([
            'data_date' => $data['day'], 'rep_key' => $data['rep_key'], 'until_after' => $latest->pulled_at,
            'user_id' => $r->user()->id, 'note' => $data['note'] ?? null, 'created_at' => date('Y-m-d H:i:s'),
        ]);
        DashboardCache::bump();

        return response()->json(['ok' => true, 'until_after' => $latest->pulled_at]);
    }

    /** Recorded answers to coaching questions for the reps this user can see. */
    public function coaching(Request $r): JsonResponse
    {
        $day = $r->query('day') ?: date('Y-m-d');
        $s = AppSettings::load();
        $scope = Scope::for($r->user(), $s);
        $latest = DB::table('snapshots')->where('data_date', $day)->orderByDesc('pulled_at')->first();
        $subOf = [];
        if ($latest) {
            foreach (DB::table('rep_snapshots')->where('snapshot_id', $latest->id)->get(['rep_key', 'subregion']) as $x) {
                $subOf[$x->rep_key] = AppSettings::subregionOf($s, $x->rep_key, $x->subregion);
            }
        }
        $rows = DB::table('coaching_answers')->where('data_date', $day)->get()
            ->filter(fn ($a) => $scope->allows($subOf[$a->rep_key] ?? null))->values();

        return response()->json($rows);
    }

    /** Every coaching question the day summary can ask, with when it is asked and its wordings. */
    public function questionBank(): JsonResponse
    {
        return response()->json(\App\Services\Summary::catalog());
    }

    /** A week (or ?days=N selling days) of coaching answers with reasons and next-day checks. */
    public function coachingLog(Request $r): JsonResponse
    {
        $day = $r->query('day') ?: (Metrics::availableDays()[0] ?? date('Y-m-d'));
        $n = max(1, min(30, (int) ($r->query('days') ?: 6)));
        $scope = Scope::for($r->user(), AppSettings::load());

        return response()->json(DashboardCache::remember('coachlog:'.md5(json_encode([$day, $n, $scope->signature])), fn () => Coaching::log($day, $n, $scope)));
    }

    public function saveCoaching(Request $r): JsonResponse
    {
        $d = $r->validate(['day' => 'required|date_format:Y-m-d', 'rep_key' => 'required|string', 'question' => 'required|string|max:600', 'answer' => 'nullable|string|max:2000']);
        $s = AppSettings::load();
        $latest = DB::table('snapshots')->where('data_date', $d['day'])->orderByDesc('pulled_at')->first();
        $row = $latest ? DB::table('rep_snapshots')->where('snapshot_id', $latest->id)->where('rep_key', $d['rep_key'])->first() : null;
        if (! $row || ! Scope::for($r->user(), $s)->allows(AppSettings::subregionOf($s, $row->rep_key, $row->subregion))) {
            return response()->json(['message' => 'No such rep in your area.'], 404);
        }
        $qkey = substr(sha1($d['question']), 0, 40);
        $where = ['data_date' => $d['day'], 'rep_key' => $d['rep_key'], 'question_key' => $qkey];
        if (trim((string) ($d['answer'] ?? '')) === '') {
            DB::table('coaching_answers')->where($where)->delete();
            DashboardCache::bump();

            return response()->json(['ok' => true, 'cleared' => true]);
        }
        DB::table('coaching_answers')->updateOrInsert($where, [
            'question' => $d['question'], 'answer' => trim($d['answer']), 'user_id' => $r->user()->id,
            'answered_by' => $r->user()->name, 'updated_at' => date('Y-m-d H:i:s'),
        ]);
        DashboardCache::bump(); // the next day's promises and the coaching log read these answers

        return response()->json(['ok' => true, 'question_key' => $qkey]);
    }

    public function upload(Request $r): JsonResponse
    {
        $files = $r->file('files');
        if (! $files) {
            return response()->json(['message' => 'Choose at least one file.'], 422);
        }
        $pulled = $r->input('pulled_at') ?: null;
        $rank = fn ($f) => match (true) {
            (bool) preg_match('/target/i', $f->getClientOriginalName()) => 0,
            (bool) preg_match('/sales_by_rep/i', $f->getClientOriginalName()) => 1,
            (bool) preg_match('/export_master/i', $f->getClientOriginalName()) => 2,
            default => 3,
        };
        $files = (array) $files;
        usort($files, fn ($a, $b) => $rank($a) <=> $rank($b));
        $out = [];
        foreach ($files as $f) {
            $out[] = Ingest::ingestFile($f->getClientOriginalName(), $f->getRealPath(), $pulled);
        }

        return response()->json(['results' => $out]);
    }

    /** SFA database sync: the window, the last runs and the next run. */
    public function sfaStatus(): JsonResponse
    {
        return response()->json(\App\Services\SfaSync::status());
    }

    /** Pull from the SFA database now (takes about 10 seconds). */
    public function sfaSyncNow(): JsonResponse
    {
        $r = \App\Services\SfaSync::run();

        return response()->json($r, $r['ok'] ? 200 : 502);
    }

    public function uploads(Request $r): JsonResponse
    {
        $limit = min(200, (int) $r->query('limit', 100));

        return response()->json(DB::table('uploads')->select('id', 'kind', 'filename', 'uploaded_at', 'data_date', 'pulled_at', 'rows', 'status', 'message', 'summary')
            ->orderByDesc('id')->limit($limit)->get());
    }

    public function deleteSnapshot(Request $r): JsonResponse
    {
        $n = DB::table('snapshots')->where(['data_date' => $r->query('day'), 'pulled_at' => $r->query('pulled_at')])->delete();
        if (! $n) {
            return response()->json(['message' => 'No snapshot at that time.'], 404);
        }
        DashboardCache::bump();

        return response()->json(['deleted' => $n]);
    }

    public function createIssue(Request $r): JsonResponse
    {
        $data = [];
        foreach (self::ISSUE_FIELDS as $k) {
            $data[$k] = (string) ($r->input($k) ?? '');
        }
        if ($data['issue_type'] === '' || $data['owner'] === '') {
            return response()->json(['message' => 'An issue needs a type and an owner.'], 422);
        }
        if (! Scope::for($r->user(), AppSettings::load())->allows($data['subregion'])) {
            return response()->json(['message' => 'You can only log issues for your own area.'], 403);
        }
        $data['data_date'] = $data['data_date'] ?: date('Y-m-d');
        $data['status'] = $data['status'] ?: 'Open';
        $stamp = Ingest::nowIso();
        $id = DB::table('issues')->insertGetId($data + ['source' => 'manual', 'created_at' => $stamp, 'updated_at' => $stamp]);
        DashboardCache::bump();

        return response()->json(['id' => $id]);
    }

    public function updateIssue(Request $r, int $id): JsonResponse
    {
        $upd = array_intersect_key($r->all(), array_flip(self::ISSUE_FIELDS));
        if (! $upd) {
            return response()->json(['message' => 'Nothing to change.'], 422);
        }
        $issue = DB::table('issues')->where('id', $id)->first();
        $scope = Scope::for($r->user(), AppSettings::load());
        if (! $issue || ! $scope->allows($issue->subregion) || (isset($upd['subregion']) && ! $scope->allows($upd['subregion']))) {
            return response()->json(['message' => 'No such issue in your area.'], 404);
        }
        $n = DB::table('issues')->where('id', $id)->update($upd + ['updated_at' => Ingest::nowIso()]);
        DashboardCache::bump();

        return $n ? response()->json(['ok' => true]) : response()->json(['message' => 'No such issue.'], 404);
    }

    public function schedule(Request $r): JsonResponse
    {
        $day = $r->query('day') ?: date('Y-m-d');
        $s = AppSettings::load();
        $snaps = array_map(fn ($x) => (array) $x, DB::table('snapshots')->where('data_date', $day)->orderBy('pulled_at')->get()->all());

        return response()->json(['day' => $day, 'lead' => (int) $s['notify_lead_minutes'], 'checkpoints' => Metrics::schedule($s, $snaps)]);
    }

    public function settings(): JsonResponse
    {
        return response()->json(AppSettings::load());
    }

    public function saveSettings(Request $r): JsonResponse
    {
        $bad = array_diff(array_keys($r->all()), array_keys(AppSettings::DEFAULTS));
        if ($bad) {
            return response()->json(['message' => 'Unknown settings: '.implode(', ', $bad)], 422);
        }
        $s = AppSettings::save($r->all());
        DashboardCache::bump();

        return response()->json($s);
    }

    public function targets(): JsonResponse
    {
        return response()->json(DB::table('targets')->selectRaw("month, subregion, COUNT(DISTINCT rep_key) AS reps, SUM(CASE WHEN metric = 'value' THEN value ELSE 0 END) AS value")
            ->groupBy('month', 'subregion')->orderBy('month')->orderBy('subregion')->get());
    }

    /** Every rep in the latest sales report, with the SFA's region and the CCC subregion they count under. */
    public function reps(): JsonResponse
    {
        $s = AppSettings::load();
        $snap = DB::table('snapshots')->orderByDesc('data_date')->orderByDesc('pulled_at')->first();
        $rows = $snap ? DB::table('rep_snapshots')->where('snapshot_id', $snap->id)->orderBy('subregion')->orderBy('rep')->get() : collect();
        $subs = [];
        foreach ($s['regions'] as $region => $list) {
            foreach ($list as $sub) {
                $subs[$sub] = $region;
            }
        }
        foreach ($rows as $r) {
            $sub = AppSettings::subregionOf($s, $r->rep_key, $r->subregion);
            $subs[$sub] ??= AppSettings::regionOf($s, $sub);
        }
        ksort($subs);
        // status per rep: the last day they checked in, whether they've been marked as left, and leave covering today
        $lastActive = DB::table('rep_snapshots as r')->join('snapshots as s', 's.id', '=', 'r.snapshot_id')->where('r.actual_visits', '>', 0)
            ->groupBy('r.rep_key')->selectRaw('r.rep_key, max(s.data_date) d')->pluck('d', 'rep_key')->all();
        $exits = DB::table('rep_exits')->get()->keyBy('rep_key');
        $today = $snap->data_date ?? date('Y-m-d');
        $leaveToday = [];
        foreach (DB::table('leave_requests')->whereNotIn('status', ['Rejected', 'Declined', 'Cancelled', 'Canceled'])->get() as $l) {
            $a = $l->status === 'Approved' ? ($l->approved_start ?: $l->request_start) : $l->request_start;
            $b = $l->status === 'Approved' ? ($l->approved_end ?: $l->request_end) : $l->request_end;
            if ($a && $a <= $today && $today <= ($b ?: $a)) {
                $leaveToday[$l->rep_key] = $l->category.($l->status === 'Approved' ? '' : ' (pending)');
            }
        }
        // reps marked as left stay listed (so they can be brought back) even once they drop out of the reports
        foreach ($exits as $k => $x) {
            if (! $rows->contains('rep_key', $k)) {
                $last = DB::table('rep_snapshots')->where('rep_key', $k)->orderByDesc('snapshot_id')->first();
                if ($last) {
                    $rows->push($last);
                }
            }
        }

        return response()->json([
            'day' => $snap->data_date ?? null,
            'reps' => $rows->map(fn ($r) => [
                'key' => $r->rep_key, 'rep' => $r->rep, 'sfa_region' => $r->subregion,
                'assigned' => $s['rep_assignments'][$r->rep_key] ?? null,
                'subregion' => $sub = AppSettings::subregionOf($s, $r->rep_key, $r->subregion),
                'region' => AppSettings::regionOf($s, $sub),
                'last_active' => $lastActive[$r->rep_key] ?? null,
                'left_on' => $exits[$r->rep_key]->left_on ?? null, 'left_note' => $exits[$r->rep_key]->note ?? null,
                'on_leave' => $leaveToday[$r->rep_key] ?? null,
            ])->values(),
            'subregions' => collect($subs)->map(fn ($region, $sub) => ['subregion' => $sub, 'region' => $region])->values(),
            'assignments' => (object) $s['rep_assignments'],
        ]);
    }

    public function sources(): JsonResponse
    {
        return response()->json(collect(Ingest::KINDS)->map(fn ($label, $kind) => ['kind' => $kind, 'label' => $label, 'mode' => 'upload'])->values());
    }

    public function health(): JsonResponse
    {
        return response()->json(['ok' => true, 'cache' => DashboardCache::driver(), 'version' => DashboardCache::version()]);
    }
}
