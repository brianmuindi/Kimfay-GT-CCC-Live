<?php

namespace Database\Seeders;

use App\Models\User;
use Illuminate\Database\Seeder;

/**
 * Creates the first admin and one example account per role.
 * Passwords come from ADMIN_PASSWORD and DEMO_PASSWORD in .env. Change them, or delete the
 * example accounts, from the Users page once real people have accounts.
 */
class DatabaseSeeder extends Seeder
{
    public function run(): void
    {
        $admin = env('ADMIN_PASSWORD');
        $demo = env('DEMO_PASSWORD');
        if (! $admin || ! $demo) {
            $this->command->error('Set ADMIN_PASSWORD and DEMO_PASSWORD in .env first.');

            return;
        }
        $accounts = [
            ['name' => 'CCC Admin', 'email' => env('ADMIN_EMAIL', 'admin@ccc.local'), 'role' => 'admin', 'password' => $admin],
            ['name' => 'Example NSM', 'email' => 'nsm@ccc.local', 'role' => 'nsm', 'password' => $demo],
            ['name' => 'Example RSM, Lake Region', 'email' => 'rsm.lake@ccc.local', 'role' => 'rsm', 'regions' => ['Lake Region'], 'password' => $demo],
            ['name' => 'Example ASM, West Nyanza', 'email' => 'asm.westnyanza@ccc.local', 'role' => 'asm', 'subregions' => ['West Nyanza'], 'password' => $demo],
            ['name' => 'Example ASM, South Nyanza', 'email' => 'asm.southnyanza@ccc.local', 'role' => 'asm', 'subregions' => ['South Nyanza'], 'password' => $demo],
        ];
        foreach ($accounts as $a) {
            User::updateOrCreate(['email' => $a['email']], $a + ['regions' => [], 'subregions' => [], 'active' => true]);
        }
        $this->command->info(count($accounts).' accounts ready.');
    }
}
