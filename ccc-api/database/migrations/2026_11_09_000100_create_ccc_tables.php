<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('uploads', function (Blueprint $t) {
            $t->id();
            $t->string('kind')->nullable();
            $t->string('filename');
            $t->string('stored_path')->nullable();
            $t->string('uploaded_at', 19);
            $t->string('data_date', 10)->nullable()->index();
            $t->string('pulled_at', 16)->nullable();
            $t->integer('rows')->nullable();
            $t->string('status', 20);
            $t->text('message')->nullable();
            $t->string('source', 20)->default('upload');
        });
        Schema::create('snapshots', function (Blueprint $t) {
            $t->id();
            $t->string('data_date', 10)->index();
            $t->string('pulled_at', 16);
            $t->string('slot', 5);
            $t->unsignedBigInteger('upload_id')->nullable();
            $t->unique(['data_date', 'pulled_at']);
        });
        Schema::create('rep_snapshots', function (Blueprint $t) {
            $t->foreignId('snapshot_id')->constrained('snapshots')->cascadeOnDelete();
            $t->string('rep_key')->index();
            $t->string('rep');
            $t->string('sfa_id')->nullable();
            $t->string('subregion')->index();
            $t->integer('planned_visits')->default(0);
            $t->integer('actual_visits')->default(0);
            $t->integer('unique_visits')->default(0);
            $t->integer('successful_visits')->default(0);
            $t->integer('productive_calls')->default(0);
            $t->double('sales')->default(0);
            $t->string('first_checkin', 19)->default('');
            $t->string('last_checkin', 19)->default('');
            $t->string('last_checkout', 19)->default('');
            $t->string('working_time')->default('');
            $t->integer('off_route_requests')->default(0);
        });
        Schema::create('order_lines', function (Blueprint $t) {
            $t->string('data_date', 10);
            $t->string('entry_id');
            $t->string('rep_key');
            $t->string('rep');
            $t->string('sfa_rep_id')->nullable();
            $t->string('subregion')->nullable();
            $t->string('customer_id')->nullable();
            $t->string('customer_name')->nullable();
            $t->string('route')->nullable();
            $t->string('category')->nullable();
            $t->string('brand')->nullable();
            $t->string('product')->nullable();
            $t->string('product_code')->nullable();
            $t->double('cases')->default(0);
            $t->double('value')->default(0);
            $t->string('entry_time', 19)->default('');
            $t->unsignedBigInteger('upload_id')->nullable();
            $t->index(['data_date', 'rep_key']);
        });
        Schema::create('rep_status', function (Blueprint $t) {
            $t->string('data_date', 10)->index();
            $t->string('rep_key');
            $t->string('rep');
            $t->string('subregion')->nullable();
            $t->string('category')->nullable();
            $t->text('notes')->nullable();
            $t->string('status_date', 19)->nullable();
            $t->string('approved_by')->nullable();
            $t->text('approval_notes')->nullable();
            $t->string('approval_date', 19)->nullable();
        });
        Schema::create('off_route', function (Blueprint $t) {
            $t->string('data_date', 10)->index();
            $t->string('rep_key');
            $t->string('rep');
            $t->string('request_start', 19)->nullable();
            $t->string('request_end', 19)->nullable();
            $t->text('reason')->nullable();
            $t->string('status')->nullable();
            $t->string('entry_time', 19)->nullable();
        });
        Schema::create('route_plan', function (Blueprint $t) {
            $t->string('rep_key')->index();
            $t->string('visit_day', 10);
            $t->string('route');
            $t->integer('outlets');
        });
        Schema::create('targets', function (Blueprint $t) {
            $t->string('month', 7);
            $t->string('subregion');
            $t->string('rep_key');
            $t->string('rep');
            $t->string('metric', 20);
            $t->double('value');
            $t->primary(['month', 'rep_key', 'metric']);
        });
        Schema::create('issues', function (Blueprint $t) {
            $t->id();
            $t->string('data_date', 10)->index();
            $t->string('subregion')->nullable();
            $t->string('rep')->nullable();
            $t->string('issue_type');
            $t->text('detail')->nullable();
            $t->text('intervention')->nullable();
            $t->string('owner');
            $t->string('deadline', 16)->nullable();
            $t->string('status', 20);
            $t->text('verification')->nullable();
            $t->string('source', 10);
            $t->string('source_key')->nullable()->unique();
            $t->string('created_at', 16)->nullable();
            $t->string('updated_at', 16)->nullable();
        });
        Schema::create('settings', function (Blueprint $t) {
            $t->string('key')->primary();
            $t->text('value');
        });
    }

    public function down(): void
    {
        foreach (['settings', 'issues', 'targets', 'route_plan', 'off_route', 'rep_status', 'order_lines', 'rep_snapshots', 'snapshots', 'uploads'] as $t) {
            Schema::dropIfExists($t);
        }
    }
};
