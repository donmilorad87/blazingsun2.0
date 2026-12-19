<?php

declare(strict_types=1);

// One request of RoomRaceTest in a process, and so a database connection, of its own: the Roulette Room's code as
// routes/api.php wires it, with the clock and the wheel's draw given by the test.
// Usage: php room-race-worker.php '{"action": "result", "user": 1, "now_ms": 1700001450000, "pick": 0, …}'
// Prints {"status": 200, "payload": {…}}; anything but an answer or a refusal ends it with the error on stderr.

use BlazingSun\Api\Auth\ArraySession;
use BlazingSun\Api\Config\Config;
use BlazingSun\Api\Database\Connection;
use BlazingSun\Api\Http\HttpException;
use BlazingSun\Api\Models\RoomRouletteStore;
use BlazingSun\Api\Models\Users;
use BlazingSun\Api\Space\RoomHall;
use BlazingSun\Api\Space\RoomRoulette;

require dirname(__DIR__, 2) . '/vendor/autoload.php';

$job = json_decode($argv[1] ?? '', true, 8, JSON_THROW_ON_ERROR);
if (!is_array($job) || !is_string($job['action'] ?? null) || !is_int($job['user'] ?? null) || !is_int($job['now_ms'] ?? null)) {
    throw new InvalidArgumentException('A job needs an action, a user and now_ms.');
}
$connection = new Connection(Config::fromArray([
    'db' => [
        'host' => (string) getenv('TEST_DB_HOST'),
        'port' => getenv('TEST_DB_PORT') ?: '3306',
        'name' => (string) getenv('TEST_DB_NAME'),
        'user' => (string) getenv('TEST_DB_USER'),
        'password' => (string) getenv('TEST_DB_PASSWORD'),
    ],
    'migration_token' => '',
]));
$users = new Users($connection);
$store = new RoomRouletteStore($connection);
$nowMs = static fn (): int => $job['now_ms'];
$room = new RoomRoulette($store, $users, $nowMs, static fn (int $min, int $max): int => (int) ($job['pick'] ?? 0));
$table = (string) ($job['table'] ?? '');

try {
    $user = $users->byId($job['user']) ?? throw new RuntimeException("No account {$job['user']}");
    $answer = ['status' => 200, 'payload' => match ($job['action']) {
        'result' => $room->result($user, $table, (int) ($job['round'] ?? -1)),
        'settle' => ['settled' => $room->settleDue()],
        'bets' => $room->placeBets($user, $table, $job['bets'] ?? null),
        'sit' => (new RoomHall($store, new ArraySession(), $nowMs))->sit($user, $table, $job['seat'] ?? null, 'male'),
        default => throw new InvalidArgumentException("Unknown action {$job['action']}"),
    }];
} catch (HttpException $refused) {
    $answer = ['status' => $refused->getCode(), 'payload' => ['error' => $refused->getMessage()]];
}

echo json_encode($answer, JSON_THROW_ON_ERROR), "\n";
