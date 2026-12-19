<?php

declare(strict_types=1);

// The Roulette Room's safety net (docs/roulette-room.md): draws and settles the rounds whose ball was thrown while
// nobody asked for the result, so a bet is always paid within about a minute. Run every minute by the hub keepalive
// cron (scripts/hub-keepalive.sh). Settling is idempotent: running it twice, or beside a request, pays nothing twice.
// The same run forgets the rounds settled more than 30 days ago, and their bets, a few small batches at a time (what
// they paid stays). Uses the config file from BLAZINGSUN_API_CONFIG (or config/config.php).
// Prints {"settled": n, "forgotten": m}.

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
    // The pages in the hall hear of each result at once (a hub that is down is logged by Hub).
    $hub = new Hub($config->path('hub', $root . '/storage/hub.sock'), static function (string $message): void {
        error_log($message);
    });
    $room = new RoomRoulette(new RoomRouletteStore($connection), new Users($connection), static fn (): int => (int) (microtime(true) * 1000), random_int(...), RouletteRoomController::teller($hub));
    $settled = 0;
    for ($batch = 0; $batch < MAX_BATCHES; $batch++) {
        $now = $room->settleDue();
        $settled += $now;
        if ($now === 0) {
            break;
        }
    }
    echo json_encode(['settled' => $settled, 'forgotten' => $room->forgetOld()], JSON_THROW_ON_ERROR) . "\n";
} catch (Throwable $error) {
    // The class and place only: an SQL error's message can quote the data it was working on.
    error_log(sprintf('[roulette-room] settling the due rounds or forgetting the old ones failed: %s in %s:%d', $error::class, $error->getFile(), $error->getLine()));
    fwrite(STDERR, "Settling the Roulette Room's rounds failed; see the error log.\n");
    exit(1);
}
