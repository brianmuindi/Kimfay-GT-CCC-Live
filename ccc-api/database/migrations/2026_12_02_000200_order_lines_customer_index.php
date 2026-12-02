<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    // MyGTApp route screen and Road to 30K look outlets up by customer: last order date and month-by-month buyers.
    public function up(): void
    {
        Schema::table('order_lines', function (Blueprint $t) {
            $t->index(['customer_id', 'data_date'], 'order_lines_customer_day');
        });
    }

    public function down(): void
    {
        Schema::table('order_lines', function (Blueprint $t) {
            $t->dropIndex('order_lines_customer_day');
        });
    }
};
