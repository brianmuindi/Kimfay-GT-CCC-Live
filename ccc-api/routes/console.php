<?php

use App\Services\DashboardCache;
use App\Services\Ingest;
use Illuminate\Foundation\Inspiring;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\DB;

Artisan::command('inspire', function () {
    $this->comment(Inspiring::quote());
})->purpose('Display an inspiring quote');

// Order lines loaded before GPS was kept: copy latitude, longitude, location and customer category from an
// export master onto the lines already in the database. Adds no orders and changes no sales figures.
Artisan::command('ccc:backfill-geo {file}', function (string $file) {
    $f = fopen($file, 'r');
    if (! $f) {
        $this->error("Cannot open $file");

        return 1;
    }
    $head = fgetcsv($f, 0, ',', '"', '');
    $head[0] = preg_replace('/^\xEF\xBB\xBF/', '', $head[0]);
    $ix = [];
    foreach ($head as $k => $n) {
        $ix[$n] ??= $k;
    }
    $seen = [];
    $updates = [];
    while (($row = fgetcsv($f, 0, ',', '"', '')) !== false) {
        if (count($row) < count($head)) {
            continue;
        }
        $r = [];
        foreach ($ix as $n => $k) {
            $r[$n] = $row[$k];
        }
        if (($r['ENTRY_ID'] ?? '') === '') {
            continue;
        }
        $uom = strtoupper(trim($r['UNIT_UOM_NAME'] ?? ''));
        $base = $r['ENTRY_ID'].'|'.($r['PRODUCT_CODE'] ?? $r['PRODUCT_ID'] ?? '').'|'.$uom; // same key as Ingest::loadOrders
        $seen[$base] = ($seen[$base] ?? 0) + 1;
        $geo = Ingest::geo($r);
        if ($geo['latitude'] !== null) {
            $updates[$base.'|'.$seen[$base]] = $geo;
        }
    }
    fclose($f);
    $done = 0;
    DB::transaction(function () use ($updates, &$done) {
        foreach (array_chunk(array_keys($updates), 500) as $keys) {
            $missing = DB::table('order_lines')->whereIn('line_key', $keys)->whereNull('latitude')->pluck('line_key');
            foreach ($missing as $key) {
                DB::table('order_lines')->where('line_key', $key)->update($updates[$key]);
                $done++;
            }
        }
    });
    DashboardCache::bump();
    $left = DB::table('order_lines')->whereNull('latitude')->count();
    $this->info(count($updates)." lines with GPS in the file; $done order lines updated; $left lines still without GPS.");
})->purpose('Add GPS to order lines loaded before it was kept');

// Secondary sales outlets (80/20) per region as JSON, for tools/export_secondary_outlets.py to turn into Excel.
// Writes <dir>/<Region>.json, one file per region, for the latest day with a sales report (or --day).
Artisan::command('ccc:export-secondary {dir} {--day=}', function (string $dir) {
    $s = App\Services\AppSettings::load();
    $day = $this->option('day') ?: (App\Services\Metrics::availableDays()[0] ?? null);
    if (! $day) {
        $this->error('No sales reports loaded.');

        return 1;
    }
    if (! is_dir($dir)) {
        mkdir($dir, 0775, true);
    }
    foreach (App\Services\Metrics::regionsForDay($s, $day) as $region => $subs) {
        $d = App\Services\KeyOutlets::build($s, $day, $subs);
        if (! empty($d['empty'])) {
            continue;
        }
        $d['region'] = $region;
        $d['subregions'] = $subs;
        file_put_contents($dir.DIRECTORY_SEPARATOR.preg_replace('/[^A-Za-z0-9]+/', '_', $region).'.json', json_encode($d));
        $this->line("$region: {$d['key_count']} outlets across {$d['reps_count']} reps, {$d['lost_count']} lost");
    }
})->purpose('Write secondary sales outlets (80/20) per region as JSON');

// Pull from the SFA database (bi_* views) into the CCC. Once: `php artisan sfa:sync` (today) or `--day=2026-11-26`.
// On a loop: `php artisan sfa:sync --loop` runs every 20 minutes from 8:00 AM to 9:00 PM, and loads yesterday's
// closing figures with the first run of each day. The copy's start-control-room.bat starts the loop.
Artisan::command('sfa:sync {--day=} {--loop}', function () {
    $once = function (?string $day) {
        $r = App\Services\SfaSync::run($day);
        $this->line(date('H:i').' '.($r['ok'] ? 'OK ' : 'ERROR ').$r['day'].': '.$r['message']);
    };
    if (! $this->option('loop')) {
        $once($this->option('day'));

        return 0;
    }
    $this->info('SFA sync running every '.App\Services\SfaSync::EVERY_MINUTES.' min, '.App\Services\SfaSync::FROM.'–'.App\Services\SfaSync::TO.'. Close this window to stop.');
    $from = Ingest::toMin(App\Services\SfaSync::FROM);
    $every = App\Services\SfaSync::EVERY_MINUTES;
    $lastRun = null;
    while (true) {
        $now = (int) date('G') * 60 + (int) date('i');
        $slot = $now >= $from ? $from + intdiv($now - $from, $every) * $every : null;
        if (App\Services\SfaSync::inWindow($now) && $slot !== null && $lastRun !== date('Y-m-d').'@'.$slot && App\Services\SfaSync::isSellingDay(App\Services\AppSettings::load(), date('Y-m-d'))) {
            // the previous selling day's closing figures, once a day (Saturday's on a Monday; Sundays are skipped)
            $yesterday = App\Services\SfaSync::previousSellingDay(App\Services\AppSettings::load(), date('Y-m-d'));
            if (! DB::table('uploads')->where('kind', 'sfa')->where('data_date', $yesterday)->where('status', 'ok')->where('pulled_at', 'like', $yesterday.'T%')->where('uploaded_at', '>=', date('Y-m-d'))->exists()) {
                $once($yesterday);
            }
            $once(null);
            $lastRun = date('Y-m-d').'@'.$slot;
        }
        sleep(30);
    }
})->purpose('Pull the day from the SFA database');
