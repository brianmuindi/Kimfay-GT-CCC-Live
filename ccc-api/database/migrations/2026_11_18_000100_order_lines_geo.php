<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        // Where the order was taken (the rep's phone GPS) and the outlet's SFA location: used to spot duplicate outlet IDs.
        Schema::table('order_lines', function (Blueprint $t) {
            $t->double('latitude')->nullable();
            $t->double('longitude')->nullable();
            $t->string('location')->nullable();
            $t->string('customer_category')->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('order_lines', function (Blueprint $t) {
            $t->dropColumn(['latitude', 'longitude', 'location', 'customer_category']);
        });
    }
};
