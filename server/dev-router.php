<?php

declare(strict_types=1);

// Router for PHP's built-in server (E2E tests), mirroring nginx/Apache in production:
//   php -S 127.0.0.1:4173 -t dist server/dev-router.php
// /api/* → public/index.php, / and /{iso2}/ → public/page.php, /uploads/* → the uploads directory, the rest → dist/.

use BlazingSun\Api\Config\Config;

$path = (string) parse_url((string) ($_SERVER['REQUEST_URI'] ?? '/'), PHP_URL_PATH);

if ($path === '/api' || str_starts_with($path, '/api/')) {
    require __DIR__ . '/public/index.php';
    return true;
}
if (preg_match('~^/([a-z]{2}(/|$))?((chat|video-chat|login|register|forgot-password|profile|products|games|games/bingo|games/dominoes(/[^/]+)?|games/lines|games/solitaire|games/mines|games/freecell|games/spider|games/hearts|games/chess(/[^/]+)?|games/jamb(/[^/]+)?|games/slot|games/roulette|games/roulette-2|games/roulette-3|games/roulette-4|games/roulette-4/american|games/roulette-4/french|games/roulette-4/triple-zero|games/roulette-4/mini|terms|privacy|space|snow)/?)?$~', $path) === 1) {
    require __DIR__ . '/public/page.php';
    return true;
}
if (str_starts_with($path, '/uploads/')) {
    require __DIR__ . '/src/autoload.php';
    $uploads = Config::fromFile((string) getenv('BLAZINGSUN_API_CONFIG'))->path('uploads', __DIR__ . '/storage/uploads');
    $file = realpath($uploads . '/' . substr($path, strlen('/uploads/')));
    if ($file === false || !str_starts_with($file, realpath($uploads) . '/') || !is_file($file)) {
        http_response_code(404);
        return true;
    }
    $types = ['webp' => 'image/webp', 'png' => 'image/png', 'gif' => 'image/gif', 'svg' => 'image/svg+xml'];
    header('Content-Type: ' . ($types[pathinfo($file, PATHINFO_EXTENSION)] ?? 'application/octet-stream'));
    header("Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; sandbox");
    header('X-Content-Type-Options: nosniff');
    readfile($file);
    return true;
}
// Blazing Sun Old (the 2019 project, built into dist/old): as old/.htaccess and nginx serve it.
if ($path === '/old') {
    header('Location: /old/', true, 301);
    return true;
}
if (str_starts_with($path, '/old/')) {
    $old = dirname(__DIR__) . '/dist/old';
    if (str_starts_with($path, '/old/core')) {
        http_response_code(404);
        return true;
    }
    if ($path === '/old/controller.php' || $path === '/old/ajax.php') {
        require $old . substr($path, strlen('/old'));
        return true;
    }
    if (is_file($old . substr($path, strlen('/old'))) && !str_contains($path, '..')) {
        return false;
    }
    readfile($old . '/index.html');
    return true;
}
// Slot Machine Old (2020, built into dist/slotm): static files and its own controller.php.
if ($path === '/slotm') {
    header('Location: /slotm/', true, 301);
    return true;
}
if ($path === '/slotm/controller.php') {
    require dirname(__DIR__) . '/dist/slotm/controller.php';
    return true;
}
if ($path === '/adminportal') {
    header('Location: /adminportal/', true, 301);
    return true;
}

return false;
