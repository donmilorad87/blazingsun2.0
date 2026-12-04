<?php

declare(strict_types=1);

// The Composer libraries (Twig). build-api.sh installs them without the development tools for production.
require dirname(__DIR__) . '/vendor/autoload.php';

// The application's own classes: BlazingSun\Api\ → src/ (also without Composer's class map being up to date).
spl_autoload_register(static function (string $class): void {
    $prefix = 'BlazingSun\\Api\\';
    if (!str_starts_with($class, $prefix)) {
        return;
    }
    $file = __DIR__ . '/' . str_replace('\\', '/', substr($class, strlen($prefix))) . '.php';
    if (is_file($file)) {
        require $file;
    }
});
