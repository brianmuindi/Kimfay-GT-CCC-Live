<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        // A password an admin set (new account, import, reset) must be replaced by the person at their next sign-in.
        Schema::table('users', function (Blueprint $t) {
            $t->boolean('must_change_password')->default(false);
        });
        // "Forgot password?" on the sign-in page: there is no email server, so the request goes to the admins' Users page.
        Schema::create('password_reset_requests', function (Blueprint $t) {
            $t->id();
            $t->foreignId('user_id')->constrained('users')->cascadeOnDelete();
            $t->string('status', 12)->default('pending')->index(); // pending | done | dismissed
            $t->string('ip', 64)->nullable();
            $t->timestamp('requested_at');
            $t->timestamp('handled_at')->nullable();
            $t->foreignId('handled_by')->nullable()->constrained('users')->nullOnDelete();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('password_reset_requests');
        Schema::table('users', function (Blueprint $t) {
            $t->dropColumn('must_change_password');
        });
    }
};
