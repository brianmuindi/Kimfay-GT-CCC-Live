<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        // A route can be on the SFA plan on several days / weeks (one bi_user_routes row each): keep every schedule,
        // not one per route. The table is a copy the SFA sync refills, so it is rebuilt empty.
        Schema::dropIfExists('route_outlets');
        Schema::create('route_outlets', function (Blueprint $t) {
            $t->id();
            $t->string('rep_key');
            $t->string('rep');
            $t->string('route_id');
            $t->string('route')->nullable();
            $t->string('shop_id');
            $t->string('shop_name')->nullable();
            $t->string('visit_day', 3)->nullable();
            $t->unsignedTinyInteger('visit_week')->nullable();
            $t->string('visit_frequency')->nullable();
            $t->timestamp('synced_at')->nullable();
            $t->unique(['rep_key', 'route_id', 'shop_id', 'visit_day', 'visit_week', 'visit_frequency'], 'route_outlets_schedule');
            $t->index('shop_id');
            $t->index('rep_key');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('route_outlets');
    }
};
