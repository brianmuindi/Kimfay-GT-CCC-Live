<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        // Covers the outlet-history scans (who bought what over the last 60 days) now that months of orders are loaded.
        Schema::table('order_lines', function (Blueprint $t) {
            $t->index(['data_date', 'rep_key', 'customer_id'], 'order_lines_day_rep_customer_index');
        });
    }

    public function down(): void
    {
        Schema::table('order_lines', function (Blueprint $t) {
            $t->dropIndex('order_lines_day_rep_customer_index');
        });
    }
};
