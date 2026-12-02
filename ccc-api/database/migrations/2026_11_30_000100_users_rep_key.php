<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        // A DSR (sales rep) account is linked to the rep's name in the SFA exports, and sees only that rep in MyGTApp.
        Schema::table('users', function (Blueprint $t) {
            $t->string('rep_key')->nullable()->index();
        });
    }

    public function down(): void
    {
        Schema::table('users', function (Blueprint $t) {
            $t->dropColumn('rep_key');
        });
    }
};
