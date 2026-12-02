<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        // Who supervises each rep, taken from the SUPERVISOR column of the order exports.
        Schema::create('rep_supervisors', function (Blueprint $t) {
            $t->string('rep_key')->primary();
            $t->string('supervisor');
            $t->string('updated_at', 19);
        });
        // "Already handled": hides a rep's action until the next sales upload after it was dismissed.
        Schema::create('action_dismissals', function (Blueprint $t) {
            $t->id();
            $t->string('data_date', 10)->index();
            $t->string('rep_key');
            $t->string('until_after', 16);
            $t->unsignedBigInteger('user_id')->nullable();
            $t->string('note')->nullable();
            $t->string('created_at', 19);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('action_dismissals');
        Schema::dropIfExists('rep_supervisors');
    }
};
