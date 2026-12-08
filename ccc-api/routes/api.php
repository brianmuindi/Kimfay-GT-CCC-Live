<?php

use App\Http\Controllers\AuthController;
use App\Http\Controllers\CccController;
use App\Http\Controllers\MyGtController;
use App\Http\Controllers\RepStatusController;
use Illuminate\Support\Facades\Route;

Route::get('/health', [CccController::class, 'health']);
Route::post('/login', [AuthController::class, 'login'])->middleware('throttle:20,1');
Route::post('/password-reset-requests', [AuthController::class, 'requestPasswordReset'])->middleware('throttle:5,1');

// Everyone signed in, sales reps (DSR) included: their account, and MyGTApp (a DSR sees only their own figures).
Route::middleware(['auth:sanctum', 'role'])->group(function () {
    Route::get('/me', [AuthController::class, 'me']);
    Route::post('/logout', [AuthController::class, 'logout']);
    Route::put('/me/password', [AuthController::class, 'changePassword']);
    Route::get('/my', [MyGtController::class, 'show']);
    Route::get('/my/alerts', [MyGtController::class, 'alerts']);
    Route::get('/my/unvisited', [MyGtController::class, 'unvisited']);
    Route::get('/my/customers', [MyGtController::class, 'customers']);
    Route::get('/my/customers/channel', [MyGtController::class, 'channelOutlets']);
    Route::get('/my/route', [MyGtController::class, 'route']);
    Route::get('/my/road', [MyGtController::class, 'road']);
    Route::get('/my/lapsed', [MyGtController::class, 'lapsed']);
    Route::post('/my/lapsed/{shop}', [MyGtController::class, 'checkOutlet']);
});

// Managers (not DSRs): the CCC dashboard. What they see is limited to their own area inside each action.
Route::middleware(['auth:sanctum', 'role:admin,nsm,rsm,asm'])->group(function () {
    Route::get('/dashboard', [CccController::class, 'dashboard']);
    Route::get('/schedule', [CccController::class, 'schedule']);
    Route::get('/actions', [CccController::class, 'actions']);
    Route::post('/actions/dismiss', [CccController::class, 'dismissAction']);
    Route::get('/coaching', [CccController::class, 'coaching']);
    Route::get('/coaching/log', [CccController::class, 'coachingLog']);
    Route::get('/lppc', [CccController::class, 'lppc']);
    Route::get('/leaderboard', [CccController::class, 'leaderboard']);
    Route::get('/key-outlets', [CccController::class, 'keyOutlets']);
    Route::get('/key-outlets/summary', [CccController::class, 'keyOutletsSummary']);
    Route::get('/duplicate-outlets', [CccController::class, 'duplicateOutlets']);
    Route::put('/lppc/plan', [CccController::class, 'saveLppcPlan']);
    Route::get('/coaching/questions', [CccController::class, 'questionBank']);
    Route::put('/coaching', [CccController::class, 'saveCoaching']);
    Route::post('/issues', [CccController::class, 'createIssue']);
    Route::put('/issues/{id}', [CccController::class, 'updateIssue'])->whereNumber('id');
});

// Admin only: data, settings and users.
Route::middleware(['auth:sanctum', 'role:admin'])->group(function () {
    Route::post('/uploads', [CccController::class, 'upload']);
    Route::get('/uploads', [CccController::class, 'uploads']);
    Route::get('/sfa/status', [CccController::class, 'sfaStatus']);
    Route::post('/sfa/sync', [CccController::class, 'sfaSyncNow']);
    Route::delete('/snapshots', [CccController::class, 'deleteSnapshot']);
    Route::get('/settings', [CccController::class, 'settings']);
    Route::put('/settings', [CccController::class, 'saveSettings']);
    Route::get('/targets', [CccController::class, 'targets']);
    Route::get('/sources', [CccController::class, 'sources']);
    Route::get('/reps', [CccController::class, 'reps']);
    Route::get('/rep-status', [RepStatusController::class, 'index']);
    Route::post('/rep-status/leave', [RepStatusController::class, 'saveLeave']);
    Route::delete('/rep-status/leave/{id}', [RepStatusController::class, 'deleteLeave']);
    Route::post('/rep-status/exit', [RepStatusController::class, 'saveExit']);
    Route::delete('/rep-status/exit/{repKey}', [RepStatusController::class, 'deleteExit']);
    Route::get('/users', [AuthController::class, 'users']);
    Route::post('/users', [AuthController::class, 'createUser']);
    Route::post('/users/import', [AuthController::class, 'importUsers']);
    Route::post('/users/{user}/reset-password', [AuthController::class, 'resetPassword']);
    Route::get('/password-reset-requests', [AuthController::class, 'resetRequests']);
    Route::post('/password-reset-requests/{id}/dismiss', [AuthController::class, 'dismissResetRequest'])->whereNumber('id');
    Route::put('/users/{user}', [AuthController::class, 'updateUser']);
    Route::delete('/users/{user}', [AuthController::class, 'deleteUser']);
});
