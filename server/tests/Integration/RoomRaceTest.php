<?php

declare(strict_types=1);

namespace BlazingSun\Api\Tests\Integration;

use BlazingSun\Api\Config\Config;
use BlazingSun\Api\Database\Connection;
use BlazingSun\Api\Models\RoomRouletteStore;
use BlazingSun\Api\Models\Users;
use BlazingSun\Api\Space\RoomClock;
use BlazingSun\Api\Space\RoomRoulette;
use BlazingSun\Api\Space\RouletteGame;

/**
 * The Roulette Room when two requests really come at once: each request runs in a process and a database
 * connection of its own (room-race-worker.php). The test holds a row both need, waits until the database shows
 * both waiting for it, and lets go: from there they race, as two visitors' requests do.
 */
final class RoomRaceTest extends DatabaseTestCase
{
    private const int ROUND = 10;
    private const int CREDITS = 1000;

    /** Looks at the waiting requests at most this often, this far apart: 5 s in all. */
    private const int POLLS = 200;
    private const int POLL_USEC = 25_000;
    /** Looks in a row that must show every request waiting: a request that only passes by is not counted. */
    private const int STEADY_POLLS = 3;

    private Users $users;
    private RoomRouletteStore $store;
    private int $nowMs;

    protected function setUp(): void
    {
        parent::setUp();
        $this->users = new Users($this->connection);
        $this->store = new RoomRouletteStore($this->connection);
        foreach (['one' => 'a', 'two' => 'b', 'three' => 'c'] as $name => $letter) {
            $this->users->create("player_$name", "$name@example.test", 'hash', str_repeat($letter, 64));
            $this->users->activate(str_repeat($letter, 64), self::CREDITS);
        }
        $this->nowMs = self::at(100);
        $this->seat(1, 0);
    }

    /** Server time (ms) at $seconds into round ROUND of the American table (the hall's first: no shift). */
    private static function at(float $seconds): int
    {
        return (RoomClock::EPOCH + self::ROUND * RoomClock::CYCLE_SEC) * 1000 + (int) round($seconds * 1000);
    }

    private function seat(int $userId, int $seat): void
    {
        $this->connection->execute('INSERT INTO room_roulette_seats (table_key, seat, user_id, figure, expires_at) VALUES (?, ?, ?, ?, ?)', ['american', $seat, $userId, 'male', intdiv($this->nowMs, 1000) + 3600]);
    }

    private function credits(int $userId): int
    {
        return $this->users->byId($userId)['credits'] ?? -1;
    }

    /** @param list<string|int|null> $params */
    private function number(string $sql, array $params = []): int
    {
        return (int) $this->connection->scalar($sql, $params);
    }

    /** @return array<string, mixed> a straight bet as the page sends it */
    private static function straight(string $number, int $tokens, int $chip): array
    {
        return ['type' => 'straight', 'key' => "straight-$number", 'tokens' => $tokens, 'multiplier' => $chip, 'targets' => [$number]];
    }

    /**
     * Runs the jobs at once, each in a process of its own: holds what $hold locks (in a transaction on a third
     * connection) until every job waits for it, then lets go.
     *
     * @param callable(Connection): mixed $hold
     * @param array<string, mixed> ...$jobs
     * @return list<array{status: int, payload: array<string, mixed>}> the jobs' answers, in their order
     */
    private function race(callable $hold, array ...$jobs): array
    {
        $holder = new Connection(Config::fromArray(['db' => [
            'host' => (string) getenv('TEST_DB_HOST'),
            'port' => getenv('TEST_DB_PORT') ?: '3306',
            'name' => (string) getenv('TEST_DB_NAME'),
            'user' => (string) getenv('TEST_DB_USER'),
            'password' => (string) getenv('TEST_DB_PASSWORD'),
        ], 'migration_token' => '']));
        $holder->pdo->beginTransaction();
        $hold($holder);

        $running = [];
        foreach (array_values($jobs) as $job) {
            $pipes = [];
            $process = proc_open([PHP_BINARY, __DIR__ . '/room-race-worker.php', json_encode($job + ['now_ms' => $this->nowMs], JSON_THROW_ON_ERROR)], [1 => ['pipe', 'w'], 2 => ['pipe', 'w']], $pipes);
            self::assertIsResource($process);
            $running[] = [$process, $pipes];
        }
        $allWaited = $this->waiting(count($running), (int) $holder->scalar('SELECT CONNECTION_ID()'));
        $holder->pdo->commit();

        $answers = [];
        foreach ($running as [$process, $pipes]) {
            $output = (string) stream_get_contents($pipes[1]);
            $errors = (string) stream_get_contents($pipes[2]);
            self::assertSame(0, proc_close($process), "A request failed: $errors $output");
            $answer = json_decode($output, true, 16, JSON_THROW_ON_ERROR);
            self::assertIsArray($answer);
            self::assertIsInt($answer['status']);
            self::assertIsArray($answer['payload']);
            $answers[] = ['status' => $answer['status'], 'payload' => $answer['payload']];
        }
        self::assertTrue($allWaited, 'the requests never waited for the held row together: nothing raced');

        return $answers;
    }

    /** True once the database shows $requests other connections in the middle of a statement, steadily. */
    private function waiting(int $requests, int $holderId): bool
    {
        $own = [(int) $this->connection->scalar('SELECT CONNECTION_ID()'), $holderId];
        $steady = 0;
        for ($poll = 0; $poll < self::POLLS && $steady < self::STEADY_POLLS; $poll++) {
            usleep(self::POLL_USEC);
            $busy = array_filter(
                $this->connection->select('SHOW PROCESSLIST'),
                static fn (array $thread): bool => $thread['db'] === getenv('TEST_DB_NAME') && $thread['Command'] !== 'Sleep' && !in_array((int) $thread['Id'], $own, true),
            );
            $steady = count($busy) === $requests ? $steady + 1 : 0;
        }

        return $steady === self::STEADY_POLLS;
    }

    /** Holds the running round of the American table, as a bet or a settlement in progress does. */
    private function holdRound(): callable
    {
        $roundId = $this->store->round('american', self::ROUND);

        return static fn (Connection $holder): mixed => $holder->select('SELECT id FROM room_roulette_rounds WHERE id = ? FOR UPDATE', [$roundId]);
    }

    /**
     * Player one bets on two pockets, the ball is thrown, and two requests want the round's number at once. Each
     * would draw another pocket; both bets pay the same, so whoever draws, the round pays 360 exactly once.
     *
     * @param array<string, mixed> $second the request that races with player one's GET result
     * @return array{list<array{status: int, payload: array<string, mixed>}>, list<string>} the answers, the two pockets
     */
    private function raceForTheResult(array $second): array
    {
        $wheel = RouletteGame::wheel('american');
        $room = new RoomRoulette($this->store, $this->users, fn (): int => $this->nowMs, static fn (): int => self::fail('the test draws nothing itself'));
        $player = $this->users->byId(1);
        self::assertNotNull($player);
        $room->placeBets($player, 'american', [self::straight($wheel[0], 1, 10), self::straight($wheel[5], 1, 10)]);
        $hold = $this->holdRound();
        $this->nowMs = self::at(RoomClock::BET_SEC);

        $answers = $this->race($hold, ['action' => 'result', 'user' => 1, 'table' => 'american', 'round' => self::ROUND, 'pick' => 0], $second + ['pick' => 5]);

        self::assertSame([200, 200], array_column($answers, 'status'), (string) json_encode($answers));
        $number = (string) $this->connection->scalar('SELECT result_number FROM room_roulette_rounds WHERE table_key = ? AND round_no = ? AND settled_at IS NOT NULL', ['american', self::ROUND]);
        self::assertContains($number, [$wheel[0], $wheel[5]]);
        self::assertSame($number, $answers[0]['payload']['number']);
        self::assertSame(360, $answers[0]['payload']['won']);
        self::assertSame(1, $this->number('SELECT COUNT(*) FROM room_roulette_winnings'), 'one winning bet, paid once');
        self::assertSame(1, $this->number('SELECT COUNT(*) FROM credit_transactions WHERE user_id = ? AND amount > 0 AND kind = ?', [1, RoomRoulette::CREDIT_KIND]), 'one payout');
        self::assertSame(self::CREDITS - 20 + 360, $this->credits(1));

        return [$answers, [$wheel[0], $wheel[5]]];
    }

    public function testTwoRequestsForARoundsResultGetOneNumberAndOnePayout(): void
    {
        [$answers] = $this->raceForTheResult(['action' => 'result', 'user' => 2, 'table' => 'american', 'round' => self::ROUND]);

        self::assertSame($answers[0]['payload']['number'], $answers[1]['payload']['number']);
        self::assertSame([0, self::CREDITS], [$answers[1]['payload']['won'], $answers[1]['payload']['credits']], 'the other player bet nothing');
        self::assertCount(1, array_filter(array_column(array_column($answers, 'payload'), 'drawn')), 'exactly one request drew the number');
    }

    public function testARequestAndTheSettleCronSettleARoundOnce(): void
    {
        [$answers] = $this->raceForTheResult(['action' => 'settle', 'user' => 2]);

        self::assertSame(1, (int) $answers[0]['payload']['drawn'] + $answers[1]['payload']['settled'], 'exactly one of the two drew the number');
    }

    public function testTwoBetsThatTogetherCostMoreThanTheBalanceAreNotBothTaken(): void
    {
        $bets = static fn (string $number): array => ['action' => 'bets', 'user' => 1, 'table' => 'american', 'bets' => [self::straight($number, 6, 100)]];

        $answers = $this->race($this->holdRound(), $bets('17'), $bets('18'));

        $statuses = array_column($answers, 'status');
        sort($statuses);
        self::assertSame([200, 400], $statuses, (string) json_encode($answers));
        self::assertContains(['error' => 'Not enough credits for this bet.'], array_column($answers, 'payload'));
        self::assertSame(self::CREDITS - 600, $this->credits(1));
        self::assertSame(600, $this->number('SELECT SUM(stake) FROM room_roulette_bets WHERE user_id = ?', [1]));
        self::assertSame(1, $this->number('SELECT COUNT(*) FROM credit_transactions WHERE user_id = ? AND amount < 0', [1]), 'one debit');
        self::assertSame(0, $this->number('SELECT COUNT(*) FROM users WHERE credits < 0'));
    }

    public function testTwoBetsThatTogetherOverfillAFieldAreNotBothTaken(): void
    {
        $bet = ['action' => 'bets', 'user' => 1, 'table' => 'american', 'bets' => [self::straight('17', 10, 1)]];

        $answers = $this->race($this->holdRound(), $bet, $bet);

        $statuses = array_column($answers, 'status');
        sort($statuses);
        self::assertSame([200, 400], $statuses, (string) json_encode($answers));
        self::assertContains(['error' => 'Maximum chips reached for one field.'], array_column($answers, 'payload'));
        self::assertSame(10, $this->number('SELECT SUM(tokens) FROM room_roulette_bets WHERE user_id = ?', [1]));
        self::assertSame(self::CREDITS - 10, $this->credits(1));
    }

    public function testTwoAccountsTakingASeatThatIsBeingFreedGetOneWinner(): void
    {
        // Player three stands up from seat 5 (the row's delete is not committed yet) while two others reach for it.
        $this->seat(3, 5);
        $this->connection->execute('DELETE FROM room_roulette_seats WHERE user_id = ?', [1]);
        $sit = static fn (int $userId): array => ['action' => 'sit', 'user' => $userId, 'table' => 'american', 'seat' => 5];

        $answers = $this->race(static fn (Connection $holder): int => $holder->execute('DELETE FROM room_roulette_seats WHERE user_id = ?', [3]), $sit(1), $sit(2));

        $statuses = array_column($answers, 'status');
        sort($statuses);
        self::assertSame([200, 409], $statuses, (string) json_encode($answers));
        self::assertContains(['error' => 'This seat is taken.'], array_column($answers, 'payload'));
        $seats = $this->connection->select('SELECT table_key, seat, user_id FROM room_roulette_seats');
        self::assertCount(1, $seats);
        self::assertSame(['american', 5], [$seats[0]['table_key'], $seats[0]['seat']]);
        $winner = $answers[0]['status'] === 200 ? 1 : 2;
        self::assertSame($winner, $seats[0]['user_id']);
    }
}
