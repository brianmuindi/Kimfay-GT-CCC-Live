<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        // Reps who have left the company, set in the CCC: from left_on they drop out of reps, targets and questions.
        Schema::create('rep_exits', function (Blueprint $t) {
            $t->string('rep_key')->primary();
            $t->string('rep');
            $t->string('left_on', 10);
            $t->text('note')->nullable();
            $t->string('set_by')->nullable();
            $t->timestamp('updated_at')->nullable();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('rep_exits');
    }
};
