<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        // Outlets on a rep's route plan for a day that the rep didn't check in at (from the SFA sync; today's rows are "not yet visited").
        Schema::create('unvisited_outlets', function (Blueprint $t) {
            $t->date('data_date');
            $t->string('rep_key');
            $t->string('rep');
            $t->string('sfa_region')->nullable();
            $t->string('shop_id');
            $t->string('shop_name')->nullable();
            $t->string('route')->nullable();
            $t->primary(['data_date', 'rep_key', 'shop_id']);
            $t->index('rep_key');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('unvisited_outlets');
    }
};
