<?php

// Router for PHP's built-in server, used instead of `php artisan serve` so OPcache can be switched on
// (see .claude/launch.json). Laravel's router script expects to run from the public folder.
chdir(__DIR__.'/public');

return require __DIR__.'/vendor/laravel/framework/src/Illuminate/Foundation/resources/server.php';
