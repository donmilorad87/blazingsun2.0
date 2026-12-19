<?php

declare(strict_types=1);

// The Roulette Room's safety net (docs/roulette-room.md): draws and settles the rounds whose ball was thrown while
// nobody asked for the result, so a bet is always paid within about a minute. Run every minute by the hub keepalive
// cron (scripts/hub-keepalive.sh). Settling is idempotent: running it twice, or beside a request, pays nothing twice.
// Uses the config file from BLAZINGSUN_API_CONFIG (or config/config.php). Prints {"settled": n}.

use BlazingSun\Api\Config\Config;
use BlazingSun\Api\Controllers\RouletteRoomController;
use BlazingSun\Api\Database\Connection;
use BlazingSun\Api\Live\Hub;
use BlazingSun\Api\Models\RoomRouletteStore;
use BlazingSun\Api\Models\Users;
use BlazingSun\Api\Space\RoomRoulette;

/** Batches of one run: with RoomRoulette's batch of 20 rounds, far more than a minute of the four tables makes. */
const MAX_BATCHES = 10;

// Deployed: bin/ sits next to src/ in public_html/api. In the repo: server/bin.
$root = dirname(__DIR__);
require $root . '/src/autoload.php';

try {
    $config = Config::fromFile(getenv('BLAZINGSUN_API_CONFIG') ?: $root . '/config/config.php');
    $connection = new Connection($config);
    $room = new RoomRoulette(new RoomRouletteStore($connection), new Users($connection), static fn (): int => (int) (microtime(true) * 1000), random_int(...));
    $settled = 0;
    for ($batch = 0; $batch < MAX_BATCHES; $batch++) {
        $now = $room->settleDue();
        $settled += $now;
        if ($now === 0) {
            break;
        }
    }
    if ($settled > 0) {
        // The pages in the hall hear of the results at once (a hub that is down is logged by Hub).
        (new Hub($config->path('hub', $root . '/storage/hub.sock'), static function (string $message): void {
            error_log($message);
        }))->publish(RouletteRoomController::topic());
    }
    echo json_encode(['settled' => $settled], JSON_THROW_ON_ERROR) . "\n";
} catch (Throwable $error) {
    // The class and place only: an SQL error's message can quote the data it was working on.
    error_log(sprintf('[roulette-room] settling the due rounds failed: %s in %s:%d', $error::class, $error->getFile(), $error->getLine()));
    fwrite(STDERR, "Settling the Roulette Room's rounds failed; see the error log.\n");
    exit(1);
}
