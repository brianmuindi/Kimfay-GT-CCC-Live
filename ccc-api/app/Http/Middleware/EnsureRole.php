<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/** route middleware: role:admin  or  role:admin,nsm */
class EnsureRole
{
    public function handle(Request $request, Closure $next, string ...$roles): Response
    {
        $user = $request->user();
        if (! $user || ! $user->active) {
            return response()->json(['message' => 'Sign in to continue.'], 401);
        }
        // signed in with a password an admin set: only their account and the password change until they choose their own
        if ($user->must_change_password && ! $request->is('api/me', 'api/me/password', 'api/logout')) {
            return response()->json(['message' => 'Choose your own password first.', 'must_change_password' => true], 403);
        }
        if ($roles && ! in_array($user->role, $roles, true)) {
            return response()->json(['message' => 'Your role does not have access to this.'], 403);
        }

        return $next($request);
    }
}
