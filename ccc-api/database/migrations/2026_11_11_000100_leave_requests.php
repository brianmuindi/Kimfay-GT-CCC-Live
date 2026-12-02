<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        // Leave requests from the SFA leave management export, matched on the request ID.
        Schema::create('leave_requests', function (Blueprint $t) {
            $t->string('request_id')->primary();
            $t->string('rep_key')->index();
            $t->string('rep');
            $t->string('category')->nullable();
            $t->string('request_start', 10)->nullable();
            $t->string('request_end', 10)->nullable();
            $t->integer('requested_days')->nullable();
            $t->text('request_notes')->nullable();
            $t->string('entry_time', 19)->nullable();
            $t->string('approved_start', 10)->nullable();
            $t->string('approved_end', 10)->nullable();
            $t->text('approved_notes')->nullable();
            $t->string('status')->nullable();
            $t->string('approved_by')->nullable();
            $t->string('status_date', 19)->nullable();
            $t->unsignedBigInteger('upload_id')->nullable();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('leave_requests');
    }
};
