<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        // Every outlet on every rep's SFA route plan, with the route's day, week and frequency (refreshed by the SFA sync).
        // With unvisited_outlets it gives, for any synced day, which planned outlets were visited.
        Schema::create('route_outlets', function (Blueprint $t) {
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
            $t->primary(['rep_key', 'route_id', 'shop_id']);
            $t->index('shop_id');
        });

        // A rep's answer for an outlet on their route that hasn't bought lately: still trading, or closed / moved.
        Schema::create('outlet_checks', function (Blueprint $t) {
            $t->string('shop_id')->primary();
            $t->string('rep_key');
            $t->string('status', 16);          // active | closed
            $t->string('note')->nullable();
            $t->unsignedBigInteger('checked_by')->nullable();
            $t->string('checked_by_name')->nullable();
            $t->timestamp('checked_at');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('outlet_checks');
        Schema::dropIfExists('route_outlets');
    }
};
