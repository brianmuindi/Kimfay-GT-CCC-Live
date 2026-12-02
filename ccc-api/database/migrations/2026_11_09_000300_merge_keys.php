<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Keys that let a new export be merged with what is already stored:
 * each order line, rep status and off-route request is recognised again when it reappears,
 * and each uploaded file has a fingerprint so an identical re-upload is skipped.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('uploads', function (Blueprint $t) {
            $t->string('file_hash', 64)->nullable()->index();
            $t->json('summary')->nullable();
        });
        // Order lines are rebuilt from the next export upload with their keys (they were replaced per day until now).
        DB::table('order_lines')->delete();
        Schema::table('order_lines', function (Blueprint $t) {
            $t->string('line_key')->nullable();
            $t->string('uom')->nullable();
            $t->string('verification')->nullable();
            $t->unique('line_key');
        });
        Schema::table('rep_status', function (Blueprint $t) {
            $t->string('status_key')->nullable();
        });
        DB::table('rep_status')->delete();
        Schema::table('rep_status', fn (Blueprint $t) => $t->unique('status_key'));
        Schema::table('off_route', function (Blueprint $t) {
            $t->string('request_key')->nullable();
        });
        DB::table('off_route')->delete();
        Schema::table('off_route', fn (Blueprint $t) => $t->unique('request_key'));
    }

    public function down(): void
    {
        Schema::table('off_route', fn (Blueprint $t) => [$t->dropUnique(['request_key']), $t->dropColumn('request_key')]);
        Schema::table('rep_status', fn (Blueprint $t) => [$t->dropUnique(['status_key']), $t->dropColumn('status_key')]);
        Schema::table('order_lines', fn (Blueprint $t) => [$t->dropUnique(['line_key']), $t->dropColumn(['line_key', 'uom', 'verification'])]);
        Schema::table('uploads', fn (Blueprint $t) => $t->dropColumn(['file_hash', 'summary']));
    }
};
