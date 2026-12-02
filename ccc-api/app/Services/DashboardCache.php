<?php

namespace App\Services;

use Illuminate\Contracts\Cache\Repository;
use Illuminate\Support\Facades\Cache;
use Throwable;

/**
 * Computed dashboards are cached per (data version, day, region, subregion).
 * Any write (upload, issue, settings) bumps the version, so readers never see stale figures
 * and never wait for a recompute they have already paid for.
 * Uses Redis when it answers, and the file cache otherwise.
 */
class DashboardCache
{
    private static ?Repository $store = null;

    public static function store(): Repository
    {
        if (self::$store) {
            return self::$store;
        }
        $preferred = config('cache.default');
        try {
            $s = Cache::store($preferred);
            $s->put('ccc:ping', 1, 5);
            self::$store = $s;
        } catch (Throwable) {
            self::$store = Cache::store('file');
        }

        return self::$store;
    }

    public static function driver(): string
    {
        $store = self::store()->getStore();

        return str_contains(strtolower(get_class($store)), 'redis') ? 'redis' : 'file';
    }

    public static function version(): int
    {
        return (int) self::store()->get('ccc:version', 1);
    }

    public static function bump(): void
    {
        $s = self::store();
        $s->forever('ccc:version', self::version() + 1);
    }

    public static function remember(string $key, callable $fn, int $seconds = 900)
    {
        return self::store()->remember('ccc:v'.self::version().':'.$key, $seconds, $fn);
    }
}
