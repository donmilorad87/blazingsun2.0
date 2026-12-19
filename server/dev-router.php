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
if (preg_match('~^/([a-z]{2}(/|$))?((chat|video-chat|login|register|forgot-password|profile|settings|settings/wallet|settings/cv|settings/privacy|privacy-request|cv/[A-Za-z0-9_-]+|products|games|games/bingo|games/dominoes(/[^/]+)?|games/lines|games/solitaire|games/mines|games/freecell|games/spider|games/hearts|games/chess(/[^/]+)?|games/jamb(/[^/]+)?|games/slot|games/roulette(/(american|french|triple-zero|mini|admin))?|games/roulette-room|terms|privacy|space|snow|weather|remote-control|ticket-buddy)/?)?$~', $path) === 1) {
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
// The old projects' first addresses here (/old/, /slotm/): links and activation e-mails that still use them.
foreach (['/old' => '/legacy/blazing-sun', '/slotm' => '/legacy/slot-machine', '/legacy/blazing-sun' => '/legacy/blazing-sun', '/legacy/slot-machine' => '/legacy/slot-machine'] as $from => $to) {
    $moved = $from !== $to && str_starts_with($path, $from . '/');
    if ($path === $from || $moved) {
        $query = (string) parse_url($_SERVER['REQUEST_URI'] ?? '', PHP_URL_QUERY);
        header('Location: ' . $to . '/' . ($moved ? substr($path, strlen($from) + 1) : '') . ($query !== '' ? '?' . $query : ''), true, 301);
        return true;
    }
}
// Blazing Sun Old (the 2019 project, built into dist/legacy/blazing-sun): as old/.htaccess and nginx serve it.
if (str_starts_with($path, '/legacy/blazing-sun/')) {
    $old = dirname(__DIR__) . '/dist/legacy/blazing-sun';
    $inside = substr($path, strlen('/legacy/blazing-sun'));
    if (str_starts_with($inside, '/core')) {
        http_response_code(404);
        return true;
    }
    if ($inside === '/controller.php' || $inside === '/ajax.php') {
        require $old . $inside;
        return true;
    }
    if (is_file($old . $inside) && !str_contains($path, '..')) {
        return false;
    }
    readfile($old . '/index.html');
    return true;
}
// Slot Machine Old (2020, built into dist/legacy/slot-machine): static files and its own controller.php.
if ($path === '/legacy/slot-machine/controller.php') {
    require dirname(__DIR__) . '/dist/legacy/slot-machine/controller.php';
    return true;
}
if ($path === '/adminportal') {
    header('Location: /adminportal/', true, 301);
    return true;
}
// A screen of the admin portal (/adminportal/contact/) is the portal's one page; its script reads the address.
if (preg_match('~^/adminportal/[a-z]+/?$~', $path) === 1) {
    readfile(dirname(__DIR__) . '/dist/adminportal/index.html');
    return true;
}

return false;
