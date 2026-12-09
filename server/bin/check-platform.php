<?php

declare(strict_types=1);

// Checks that this PHP has the extensions and GD image formats the site needs (exit 1 and a list when not).
//   php bin/check-platform.php        run before every deploy on the server (deploy.sh) and before the E2E tests.

use BlazingSun\Api\Platform;

require dirname(__DIR__) . '/src/Platform.php';

$missing = Platform::missing();
if ($missing !== []) {
    fwrite(STDERR, 'PHP ' . PHP_VERSION . " is missing what the site needs:\n  - " . implode("\n  - ", $missing) . "\n");
    exit(1);
}
echo 'PHP ' . PHP_VERSION . ': all ' . count(Platform::EXTENSIONS) . " extensions and GD formats are there\n";
