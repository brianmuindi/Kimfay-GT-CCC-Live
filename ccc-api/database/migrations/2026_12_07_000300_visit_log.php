<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        // The outlets each rep checked in at each day (from the SFA sync). Used to tell which route a rep worked,
        // for reps on a rotation the SFA's week-of-month plan can't follow, and later for off-plan visits.
        Schema::create('visit_log', function (Blueprint $t) {
            $t->date('data_date');
            $t->string('rep_key');
            $t->string('shop_id');
            $t->primary(['data_date', 'rep_key', 'shop_id']);
            $t->index('rep_key');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('visit_log');
    }
};
