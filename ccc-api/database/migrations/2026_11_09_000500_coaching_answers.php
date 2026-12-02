<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        // A rep's answer to a coaching question, recorded by their manager.
        Schema::create('coaching_answers', function (Blueprint $t) {
            $t->id();
            $t->string('data_date', 10)->index();
            $t->string('rep_key');
            $t->string('question_key', 40);
            $t->text('question');
            $t->text('answer');
            $t->unsignedBigInteger('user_id')->nullable();
            $t->string('answered_by')->nullable();
            $t->string('updated_at', 19);
            $t->unique(['data_date', 'rep_key', 'question_key']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('coaching_answers');
    }
};
