<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        // LPPC repair: what the rep committed to, what shops refused and why, and the support agreed, per rep per day.
        Schema::create('lppc_plans', function (Blueprint $t) {
            $t->id();
            $t->string('data_date', 10);
            $t->string('rep_key');
            $t->string('rep');
            $t->text('commitment')->nullable();
            $t->text('objections')->nullable(); // JSON: [{product, reason, note}]
            $t->text('support')->nullable();
            $t->string('created_by')->nullable();
            $t->string('updated_at', 16)->nullable();
            $t->unique(['data_date', 'rep_key']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('lppc_plans');
    }
};
