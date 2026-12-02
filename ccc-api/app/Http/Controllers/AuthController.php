<?php

namespace App\Http\Controllers;

use App\Models\User;
use App\Services\Metrics;
use App\Services\AppSettings;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Validation\Rule;

class AuthController extends Controller
{
    public function login(Request $r): JsonResponse
    {
        $data = $r->validate(['email' => 'required|email', 'password' => 'required|string']);
        $key = 'login:'.strtolower($data['email']).'|'.$r->ip();
        if (RateLimiter::tooManyAttempts($key, 5)) {
            return response()->json(['message' => 'Too many attempts. Try again in a minute.'], 429);
        }
        $user = User::where('email', strtolower($data['email']))->first();
        if (! $user || ! $user->active || ! Hash::check($data['password'], $user->password)) {
            RateLimiter::hit($key, 60);

            return response()->json(['message' => 'That email and password do not match an active account.'], 422);
        }
        RateLimiter::clear($key);
        $token = $user->createToken('control-room', [], now()->addDays(14))->plainTextToken;

        return response()->json(['token' => $token, 'user' => $user->toPublic()]);
    }

    public function me(Request $r): JsonResponse
    {
        return response()->json($r->user()->toPublic());
    }

    public function logout(Request $r): JsonResponse
    {
        $r->user()->currentAccessToken()?->delete();

        return response()->json(['ok' => true]);
    }

    public function changePassword(Request $r): JsonResponse
    {
        $data = $r->validate(['current' => 'required|string', 'password' => 'required|string|min:8']);
        if (! Hash::check($data['current'], $r->user()->password)) {
            return response()->json(['message' => 'The current password is not right.'], 422);
        }
        if (Hash::check($data['password'], $r->user()->password)) {
            return response()->json(['message' => 'Choose a password different from the current one.'], 422);
        }
        $r->user()->update(['password' => $data['password'], 'must_change_password' => false]);

        return response()->json(['ok' => true]);
    }

    /**
     * "Forgot password?" on the sign-in page. There is no email server, so the request is queued for the admins,
     * who reset it on the Users page and pass the temporary password on. The answer is the same whether or not the
     * email has an account, so the form can't be used to find out who has one.
     */
    public function requestPasswordReset(Request $r): JsonResponse
    {
        $data = $r->validate(['email' => 'required|email|max:190']);
        $user = User::where('email', strtolower(trim($data['email'])))->where('active', true)->first();
        if ($user) {
            $open = DB::table('password_reset_requests')->where('user_id', $user->id)->where('status', 'pending')->first();
            if ($open) {
                DB::table('password_reset_requests')->where('id', $open->id)->update(['requested_at' => now(), 'ip' => $r->ip()]);
            } else {
                DB::table('password_reset_requests')->insert(['user_id' => $user->id, 'status' => 'pending', 'ip' => $r->ip(), 'requested_at' => now()]);
            }
        }

        return response()->json(['ok' => true]);
    }

    /** A temporary password that is easy to read out or type: no 0/O, 1/l/I. */
    public static function tempPassword(int $len = 10): string
    {
        $chars = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
        do {
            $p = '';
            for ($i = 0; $i < $len; $i++) {
                $p .= $chars[random_int(0, strlen($chars) - 1)];
            }
        } while (! preg_match('/\d/', $p) || ! preg_match('/[a-z]/', $p) || ! preg_match('/[A-Z]/', $p));

        return $p;
    }

    /** Admin: pending "forgot password" requests. */
    public function resetRequests(): JsonResponse
    {
        $rows = DB::table('password_reset_requests as p')->join('users as u', 'u.id', '=', 'p.user_id')
            ->where('p.status', 'pending')->orderByDesc('p.requested_at')
            ->get(['p.id', 'p.user_id', 'p.requested_at', 'u.name', 'u.email', 'u.role']);

        return response()->json(['requests' => $rows->map(fn ($x) => [
            'id' => $x->id, 'user_id' => $x->user_id, 'name' => $x->name, 'email' => $x->email,
            'role_label' => User::ROLES[$x->role] ?? $x->role, 'requested_at' => (string) $x->requested_at,
        ])]);
    }

    /** Admin: give a user a new temporary password (they choose their own at next sign-in). Closes their open requests. */
    public function resetPassword(Request $r, User $user): JsonResponse
    {
        $temp = self::tempPassword();
        $user->update(['password' => $temp, 'must_change_password' => $user->id !== $r->user()->id]);
        $user->tokens()->delete();
        DB::table('password_reset_requests')->where('user_id', $user->id)->where('status', 'pending')
            ->update(['status' => 'done', 'handled_at' => now(), 'handled_by' => $r->user()->id]);

        return response()->json(['user' => $user->toPublic(), 'temp_password' => $temp]);
    }

    public function dismissResetRequest(Request $r, int $id): JsonResponse
    {
        DB::table('password_reset_requests')->where('id', $id)->where('status', 'pending')
            ->update(['status' => 'dismissed', 'handled_at' => now(), 'handled_by' => $r->user()->id]);

        return response()->json(['ok' => true]);
    }

    // ---------- admin: users ----------

    public function users(): JsonResponse
    {
        return response()->json([
            'users' => User::orderBy('role')->orderBy('name')->get()->map->toPublic(),
            'roles' => User::ROLES,
            'regions' => $this->knownAreas(),
        ]);
    }

    /** Regions and subregions seen in the data and the settings, for the pickers. */
    private function knownAreas(): array
    {
        $s = AppSettings::load();
        $days = Metrics::availableDays();
        $map = $days ? Metrics::regionsForDay($s, $days[0]) : [];
        foreach ($s['regions'] as $region => $subs) {
            $map[$region] = array_values(array_unique(array_merge($map[$region] ?? [], $subs)));
        }
        ksort($map);

        return $map;
    }

    private function rules(?User $u = null): array
    {
        return [
            'name' => 'required|string|max:120',
            'email' => ['required', 'email', Rule::unique('users', 'email')->ignore($u?->id)],
            'role' => ['required', Rule::in(array_keys(User::ROLES))],
            'regions' => 'array', 'regions.*' => 'string',
            'subregions' => 'array', 'subregions.*' => 'string',
            'active' => 'boolean',
            'rep_key' => 'nullable|string|max:120',
            'password' => ['nullable', 'string', 'min:8'], // a new account with no password gets a generated one
        ];
    }

    private function clean(array $data): array
    {
        $data['email'] = strtolower($data['email']);
        if ($data['role'] === 'rsm' && empty($data['regions'])) {
            abort(response()->json(['message' => 'Choose at least one region for a Regional Sales Manager.'], 422));
        }
        if ($data['role'] === 'asm' && empty($data['subregions'])) {
            abort(response()->json(['message' => 'Choose at least one subregion for an Area Sales Manager.'], 422));
        }
        if ($data['role'] === 'dsr') {
            $data['rep_key'] = strtoupper(trim((string) ($data['rep_key'] ?? '')));
            if ($data['rep_key'] === '' || ! DB::table('rep_snapshots')->where('rep_key', $data['rep_key'])->exists()) {
                abort(response()->json(['message' => 'Choose the rep this Sales Rep (DSR) account belongs to.'], 422));
            }
        } else {
            $data['rep_key'] = null;
        }
        $data['regions'] = $data['role'] === 'rsm' ? array_values($data['regions'] ?? []) : [];
        $data['subregions'] = $data['role'] === 'asm' ? array_values($data['subregions'] ?? []) : [];
        if (empty($data['password'])) {
            unset($data['password']);
        }

        return $data;
    }

    public function createUser(Request $r): JsonResponse
    {
        $data = $this->clean($r->validate($this->rules()));
        $temp = $data['password'] ?? null ? null : self::tempPassword();
        $data['password'] ??= $temp;
        $data['must_change_password'] = true; // the admin knows this password, so the person picks their own
        $u = User::create($data);

        return response()->json($u->toPublic() + ['temp_password' => $temp], 201);
    }

    public function updateUser(Request $r, User $user): JsonResponse
    {
        $data = $this->clean($r->validate($this->rules($user)));
        if ($user->id === $r->user()->id && ($data['role'] !== 'admin' || ($data['active'] ?? true) === false)) {
            return response()->json(['message' => 'You cannot remove your own admin access.'], 422);
        }
        if (isset($data['password']) && $user->id !== $r->user()->id) {
            $data['must_change_password'] = true;
        }
        $user->update($data);
        if (($data['active'] ?? true) === false || isset($data['password'])) {
            $user->tokens()->delete();
        }

        return response()->json($user->toPublic());
    }

    public function deleteUser(Request $r, User $user): JsonResponse
    {
        if ($user->id === $r->user()->id) {
            return response()->json(['message' => 'You cannot delete your own account.'], 422);
        }
        $user->tokens()->delete();
        $user->delete();

        return response()->json(['ok' => true]);
    }

    // ---------- admin: import many users from a CSV or Excel sheet ----------

    /**
     * rows: [{name, email, role, regions, subregions, rep, password, active}], as read from the sheet.
     * dry_run = true only checks them; otherwise every row that passes is created (rows with problems are skipped)
     * and the answer carries each new account's password, generated where the sheet left it blank.
     */
    public function importUsers(Request $r): JsonResponse
    {
        $in = $r->validate(['rows' => 'required|array|min:1|max:1000', 'rows.*' => 'array', 'dry_run' => 'boolean']);
        $dry = (bool) ($in['dry_run'] ?? false);

        // lookups, all case-insensitive
        $roleOf = [];
        foreach (User::ROLES as $code => $label) {
            $roleOf[$code] = $code;
            $roleOf[strtolower($label)] = $code;
        }
        $roleOf += ['sales rep' => 'dsr', 'rep' => 'dsr', 'dsr' => 'dsr', 'vsr' => 'dsr', 'regional manager' => 'rsm', 'area manager' => 'asm',
            'national manager' => 'nsm', 'view only' => 'viewer', 'manager' => 'viewer', 'administrator' => 'admin'];
        $areas = $this->knownAreas();
        $regionOf = [];
        $subOf = [];
        foreach ($areas as $region => $subs) {
            $regionOf[strtolower($region)] = $region;
            foreach ($subs as $s) {
                $subOf[strtolower($s)] = $s;
            }
        }
        $repOf = [];
        foreach (DB::table('rep_snapshots')->select('rep_key', 'rep')->distinct()->get() as $x) {
            $repOf[strtolower($x->rep_key)] = $x->rep_key;
            $repOf[strtolower(trim($x->rep))] ??= $x->rep_key;
        }
        $taken = array_flip(User::pluck('email')->map(fn ($e) => strtolower($e))->all());
        $split = fn ($v) => array_values(array_filter(array_map('trim', preg_split('/[;,|\n]+/', (string) $v)), 'strlen'));

        $out = [];
        $seen = [];
        foreach ($in['rows'] as $i => $raw) {
            $g = fn ($k) => trim((string) ($raw[$k] ?? ''));
            $errors = [];
            $name = $g('name');
            $email = strtolower($g('email'));
            if ($name === '') {
                $errors[] = 'Name is missing.';
            }
            if (! filter_var($email, FILTER_VALIDATE_EMAIL)) {
                $errors[] = $email === '' ? 'Email is missing.' : 'Email is not valid.';
            } elseif (isset($taken[$email])) {
                $errors[] = 'This email already has an account.';
            } elseif (isset($seen[$email])) {
                $errors[] = "Same email as row {$seen[$email]}.";
            }
            $roleText = strtolower($g('role'));
            $role = $roleOf[$roleText] ?? null;
            if (! $role) {
                $errors[] = $roleText === '' ? 'Role is missing.' : "Role \"{$g('role')}\" is not one of: ".implode(', ', array_keys(User::ROLES)).'.';
            }
            $regions = [];
            $subregions = [];
            $repKey = null;
            if ($role === 'rsm') {
                foreach ($split($g('regions')) as $x) {
                    if (isset($regionOf[strtolower($x)])) {
                        $regions[] = $regionOf[strtolower($x)];
                    } else {
                        $errors[] = "Region \"$x\" is not known.";
                    }
                }
                if (! $regions && ! array_filter($errors, fn ($e) => str_starts_with($e, 'Region'))) {
                    $errors[] = 'An RSM needs at least one region.';
                }
            }
            if ($role === 'asm') {
                foreach ($split($g('subregions')) as $x) {
                    if (isset($subOf[strtolower($x)])) {
                        $subregions[] = $subOf[strtolower($x)];
                    } else {
                        $errors[] = "Subregion \"$x\" is not known.";
                    }
                }
                if (! $subregions && ! array_filter($errors, fn ($e) => str_starts_with($e, 'Subregion'))) {
                    $errors[] = 'An ASM needs at least one subregion.';
                }
            }
            if ($role === 'dsr') {
                $rep = $g('rep') !== '' ? $g('rep') : $name;
                $repKey = $repOf[strtolower($rep)] ?? null;
                if (! $repKey) {
                    $errors[] = "Rep \"$rep\" is not in the SFA data. Use the rep's name as it appears in the SFA.";
                }
            }
            $password = $g('password');
            if ($password !== '' && strlen($password) < 8) {
                $errors[] = 'Password is shorter than 8 characters (leave it blank to generate one).';
            }
            $activeText = strtolower($g('active'));
            $active = ! in_array($activeText, ['no', 'n', 'false', '0', 'inactive', 'disabled'], true);
            if ($email !== '') {
                $seen[$email] ??= $i + 1;
            }
            $out[] = [
                'row' => $i + 1, 'name' => $name, 'email' => $email, 'role' => $role, 'role_label' => $role ? User::ROLES[$role] : $g('role'),
                'regions' => array_values(array_unique($regions)), 'subregions' => array_values(array_unique($subregions)), 'rep_key' => $repKey,
                'active' => $active, 'errors' => $errors, '_password' => $password,
            ];
        }

        $created = 0;
        if (! $dry) {
            DB::transaction(function () use (&$out, &$created) {
                foreach ($out as &$row) {
                    if ($row['errors']) {
                        continue;
                    }
                    $pw = $row['_password'] !== '' ? $row['_password'] : self::tempPassword();
                    User::create([
                        'name' => $row['name'], 'email' => $row['email'], 'role' => $row['role'], 'regions' => $row['regions'],
                        'subregions' => $row['subregions'], 'rep_key' => $row['rep_key'], 'active' => $row['active'],
                        'password' => $pw, 'must_change_password' => true,
                    ]);
                    $row['password'] = $pw;
                    $row['created'] = true;
                    $created++;
                }
            });
        }
        foreach ($out as &$row) {
            unset($row['_password']);
        }

        return response()->json([
            'rows' => $out, 'dry_run' => $dry, 'created' => $created,
            'ok' => count(array_filter($out, fn ($x) => ! $x['errors'])), 'problems' => count(array_filter($out, fn ($x) => (bool) $x['errors'])),
        ]);
    }
}
