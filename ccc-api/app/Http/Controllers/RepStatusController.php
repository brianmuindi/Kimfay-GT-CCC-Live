<?php

namespace App\Http\Controllers;

use App\Services\AppSettings;
use App\Services\DashboardCache;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

/**
 * Leave and exits set in the CCC, next to the SFA leave export.
 * CCC leave is stored with the SFA's in leave_requests (ID "ccc-…", status Approved), so every page treats it the same,
 * and the next SFA upload never overwrites it. Exits stop a rep counting from the day they left.
 */
class RepStatusController extends Controller
{
    public function index(): JsonResponse
    {
        $s = AppSettings::load();
        $snap = DB::table('snapshots')->orderByDesc('data_date')->orderByDesc('pulled_at')->first();
        $reps = $snap ? DB::table('rep_snapshots')->where('snapshot_id', $snap->id)->orderBy('rep')->get()
            ->map(fn ($r) => ['key' => $r->rep_key, 'rep' => $r->rep, 'subregion' => AppSettings::subregionOf($s, $r->rep_key, $r->subregion)])->values() : collect();
        $leave = DB::table('leave_requests')->orderByDesc('request_start')->get()->map(fn ($l) => [
            'id' => $l->request_id, 'source' => str_starts_with($l->request_id, 'ccc-') ? 'CCC' : 'SFA',
            'rep_key' => $l->rep_key, 'rep' => $l->rep, 'category' => $l->category, 'status' => $l->status ?: 'Pending',
            'from' => $l->approved_start ?: $l->request_start, 'to' => $l->approved_end ?: $l->request_end,
            'note' => $l->request_notes ?: $l->approved_notes, 'by' => $l->approved_by,
        ])->values();

        return response()->json(['day' => $snap->data_date ?? date('Y-m-d'), 'reps' => $reps, 'leave' => $leave,
            'exits' => DB::table('rep_exits')->orderByDesc('left_on')->get()]);
    }

    /** Mark a rep on leave (also used to confirm a pending SFA request: pass its dates). */
    public function saveLeave(Request $r): JsonResponse
    {
        $d = $r->validate([
            'rep_key' => 'required|string|max:120', 'rep' => 'required|string|max:120', 'category' => 'required|string|max:60',
            'from' => 'required|date_format:Y-m-d', 'to' => 'required|date_format:Y-m-d|after_or_equal:from', 'note' => 'nullable|string|max:500',
        ]);
        $by = ($r->user()->name ?? 'CCC').' (CCC)';
        $now = date('Y-m-d H:i:s');
        $days = (int) round((strtotime($d['to']) - strtotime($d['from'])) / 86400) + 1;
        DB::table('leave_requests')->insert([
            'request_id' => 'ccc-'.bin2hex(random_bytes(6)), 'rep_key' => strtoupper(trim($d['rep_key'])), 'rep' => $d['rep'], 'category' => $d['category'],
            'request_start' => $d['from'], 'request_end' => $d['to'], 'requested_days' => $days, 'request_notes' => $d['note'] ?? '',
            'entry_time' => $now, 'approved_start' => $d['from'], 'approved_end' => $d['to'], 'approved_notes' => '',
            'status' => 'Approved', 'approved_by' => $by, 'status_date' => $now, 'upload_id' => null,
        ]);
        DashboardCache::bump();

        return response()->json(['ok' => true]);
    }

    /** Remove leave set in the CCC. SFA leave can only change through the SFA export. */
    public function deleteLeave(string $id): JsonResponse
    {
        if (! str_starts_with($id, 'ccc-')) {
            return response()->json(['message' => 'This leave came from the SFA. Change it in the SFA and upload the leave export again.'], 422);
        }
        DB::table('leave_requests')->where('request_id', $id)->delete();
        DashboardCache::bump();

        return response()->json(['ok' => true]);
    }

    public function saveExit(Request $r): JsonResponse
    {
        $d = $r->validate([
            'rep_key' => 'required|string|max:120', 'rep' => 'required|string|max:120',
            'left_on' => 'required|date_format:Y-m-d', 'note' => 'nullable|string|max:500',
        ]);
        DB::table('rep_exits')->updateOrInsert(['rep_key' => strtoupper(trim($d['rep_key']))], [
            'rep' => $d['rep'], 'left_on' => $d['left_on'], 'note' => $d['note'] ?? '', 'set_by' => $r->user()->name ?? 'CCC', 'updated_at' => now(),
        ]);
        DashboardCache::bump();

        return response()->json(['ok' => true]);
    }

    public function deleteExit(string $repKey): JsonResponse
    {
        DB::table('rep_exits')->where('rep_key', strtoupper($repKey))->delete();
        DashboardCache::bump();

        return response()->json(['ok' => true]);
    }
}
