<?php

declare(strict_types=1);

namespace BlazingSun\Api\Tests\Integration;

use BlazingSun\Api\Account\AccountMails;
use BlazingSun\Api\Account\Accounts;
use BlazingSun\Api\Application;
use BlazingSun\Api\Auth\ArraySession;
use BlazingSun\Api\Controllers\RouletteRoomController;
use BlazingSun\Api\Http\HttpException;
use BlazingSun\Api\Http\JsonResponse;
use BlazingSun\Api\Http\Request;
use BlazingSun\Api\Http\Router;
use BlazingSun\Api\Live\Hub;
use BlazingSun\Api\Mail\NoMailer;
use BlazingSun\Api\Models\GdprSubjects;
use BlazingSun\Api\Models\LoginFailures;
use BlazingSun\Api\Models\RoomRouletteStore;
use BlazingSun\Api\Models\Users;
use BlazingSun\Api\Space\RoomClock;
use BlazingSun\Api\Space\RoomHall;
use BlazingSun\Api\Space\RoomRoulette;
use BlazingSun\Api\Space\RouletteGame;
use BlazingSun\Api\View\Templates;

/**
 * The Roulette Room's rounds and money on the test database, wired as routes/api.php wires it, with the clock, the
 * session and the wheel's draw replaced: requests go through Application like real ones.
 */
final class RouletteRoomTest extends DatabaseTestCase
{
    private const int ROUND = 10;
    private const int CREDITS = 1000;

    private int $nowMs;

    /** The pocket (its place on the wheel) the next draw lands in, and how many draws were made. */
    private int $pick = 0;
    private int $draws = 0;

    private Users $users;
    private RoomRoulette $room;
    private ArraySession $session;
    private Application $app;

    protected function setUp(): void
    {
        parent::setUp();
        $this->users = new Users($this->connection);
        foreach (['one' => 'a', 'two' => 'b'] as $name => $letter) {
            $this->users->create("player_$name", "$name@example.test", 'hash', str_repeat($letter, 64));
            $this->users->activate(str_repeat($letter, 64), self::CREDITS);
        }
        $this->nowMs = self::at('american', 0);
        $this->session = new ArraySession();
        $accounts = new Accounts($this->users, $this->session, new LoginFailures($this->connection), new AccountMails(new NoMailer(), new Templates(dirname(__DIR__, 2) . '/templates'), 'https://example.test'), fn (): int => intdiv($this->nowMs, 1000));
        $this->room = new RoomRoulette(new RoomRouletteStore($this->connection), $this->users, fn (): int => $this->nowMs, function (int $min, int $max): int {
            $this->draws++;

            return $this->pick;
        });
        $hub = new Hub('/nonexistent/hub.sock', static function (string $message): void {
        });
        $hall = new RoomHall(new RoomRouletteStore($this->connection), $this->session, fn (): int => $this->nowMs);
        $controller = new RouletteRoomController($accounts, $this->room, $hall, new LoginFailures($this->connection), $hub, RouletteRoomController::teller($hub));
        $router = new Router();
        foreach (RouletteRoomController::ROUTES as [$method, $path, $action]) {
            $router->add($method, $path, [$controller, $action]);
        }
        $this->app = new Application($router, static function (string $message): void {
            self::fail($message);
        });
        $this->login(1);
        $this->seat(1, 'american', 0);
    }

    /** Server time (ms) at $seconds into round ROUND of a table. */
    private static function at(string $table, float $seconds, int $round = self::ROUND): int
    {
        $index = array_search($table, array_keys(RouletteGame::TABLES), true);
        self::assertIsInt($index);

        return (RoomClock::EPOCH + $index * RoomClock::SHIFT_SEC + $round * RoomClock::CYCLE_SEC) * 1000 + (int) round($seconds * 1000);
    }

    private function login(int $userId): void
    {
        $this->session->data = ['user' => $userId, 'seen' => intdiv($this->nowMs, 1000)];
    }

    private function seat(int $userId, string $table, int $seat, int $forSeconds = 3600): void
    {
        $this->connection->execute('REPLACE INTO room_roulette_seats (table_key, seat, user_id, figure, expires_at) VALUES (?, ?, ?, ?, ?)', [$table, $seat, $userId, 'astronaut', intdiv($this->nowMs, 1000) + $forSeconds]);
    }

    /**
     * @param array<string, mixed>|null $body
     * @param array<string, string> $headers
     */
    private function call(string $method, string $path, ?array $body = null, array $headers = [], string $ip = ''): JsonResponse
    {
        return $this->app->handle(new Request($method, "/api/roulette-room/$path", $headers, $body === null ? '' : json_encode($body, JSON_THROW_ON_ERROR), $ip));
    }

    /**
     * @param list<array<string, mixed>> $bets
     * @return array<string, mixed> the answer of a bet that must be accepted
     */
    private function bet(string $table, array $bets): array
    {
        $response = $this->call('POST', 'bets', ['table' => $table, 'bets' => $bets]);
        self::assertSame(200, $response->status(), $response->body());

        return $response->payload();
    }

    /**
     * @param list<string> $targets
     * @return array<string, mixed> one bet as the page sends it
     */
    private static function chip(string $type, array $targets = [], ?string $value = null, int $tokens = 1, int $multiplier = 10): array
    {
        return ['type' => $type, 'key' => $type . '-' . ($value ?? implode('-', $targets)), 'tokens' => $tokens, 'multiplier' => $multiplier, 'targets' => $targets, 'value' => $value];
    }

    private function credits(int $userId): int
    {
        return $this->users->byId($userId)['credits'] ?? -1;
    }

    private function rows(string $table): int
    {
        return (int) $this->connection->scalar("SELECT COUNT(*) FROM $table");
    }

    public function testStateCarriesTheServerClockTheTablesAndTheCaller(): void
    {
        $this->nowMs = self::at('american', 100);
        $this->bet('american', [self::chip('straight', ['17'])]);
        $state = $this->call('GET', 'state');

        self::assertSame(200, $state->status(), $state->body());
        $payload = $state->payload();
        self::assertSame($this->nowMs, $payload['now_ms']);
        self::assertSame(['bet' => 120, 'warning' => 114, 'lock' => 119, 'spin' => 20, 'rest' => 5, 'cycle' => 145, 'shift' => 30], $payload['clock']);
        self::assertSame(['chips' => RouletteGame::CHIPS, 'max_tokens' => 16, 'max_round_stake' => RoomRoulette::MAX_ROUND_STAKE], $payload['limits']);
        self::assertSame(['american', 'french', 'triple-zero', 'mini'], array_column($payload['tables'], 'key'));
        self::assertSame(['american', 'french', 'triple', 'mini'], array_column($payload['tables'], 'wheel'));
        $american = $payload['tables'][0];
        self::assertSame([self::ROUND, 'betting', self::at('american', 0), self::at('american', 120), self::at('american', 145)], [$american['round_no'], $american['phase'], $american['starts_ms'], $american['throw_ms'], $american['ends_ms']]);
        self::assertSame([['seat' => 0, 'id' => 1, 'username' => 'player_one', 'figure' => 'astronaut']], $american['seats']);
        self::assertSame(1, $payload['me']['id']);
        self::assertSame([], $american['results']);
        // The French table started 30 s later.
        self::assertSame([self::ROUND, 'betting', self::at('american', 150)], [$payload['tables'][1]['round_no'], $payload['tables'][1]['phase'], $payload['tables'][1]['throw_ms']]);
        self::assertSame(self::CREDITS - 10, $payload['me']['credits']);
        self::assertSame(['table' => 'american', 'seat' => 0], $payload['me']['seat']);
        self::assertSame([['table' => 'american', 'seat' => 0, 'type' => 'straight', 'value' => null, 'targets' => ['17'], 'tokens' => 1, 'chip' => 10, 'stake' => 10]], $payload['me']['bets']);
    }

    /** How many statements $work sends to the database. */
    private function statements(callable $work): int
    {
        $sent = fn (): int => (int) $this->connection->select("SHOW SESSION STATUS LIKE 'Questions'")[0]['Value'];
        $before = $sent();
        $work();

        return $sent() - $before;
    }

    public function testStateListsEverySeatsChipsOfTheRunningRoundWithoutBalances(): void
    {
        // A chip of the round before: settled by the first request of the next round, and no longer on the table.
        $this->nowMs = self::at('american', 100, self::ROUND - 1);
        $this->bet('american', [self::chip('straight', ['5'])]);
        $this->nowMs = self::at('american', 100);
        self::assertSame(array_fill(0, 4, []), array_column($this->call('GET', 'state')->payload()['tables'], 'bets'));
        $emptyHall = $this->statements(fn () => $this->call('GET', 'state'));

        $this->bet('american', [self::chip('straight', ['17'])]);
        $this->bet('american', [self::chip('color', [], 'red', 2, 5)]);
        $this->login(2);
        $this->seat(2, 'american', 4);
        $this->bet('american', [self::chip('split', ['0', '00'], null, 3, 2)]);
        // Moved to the French table: the chips stay at the American seat they were placed from.
        $this->seat(2, 'french', 3);
        $this->bet('french', [self::chip('sector', [], 'voisins')]);
        $this->connection->execute('DELETE FROM room_roulette_seats WHERE user_id = ?', [2]);

        $state = $this->call('GET', 'state')->payload();
        self::assertSame([
            ['e' => 'bets', 'table' => 'american', 'seat' => 0, 'id' => 1, 'round_no' => self::ROUND, 'bets' => [
                ['type' => 'straight', 'value' => null, 'targets' => ['17'], 'tokens' => 1, 'chip' => 10],
                ['type' => 'color', 'value' => 'red', 'targets' => RouletteGame::bets([self::chip('color', [], 'red')], RouletteGame::wheel('american'))[0]['targets'], 'tokens' => 2, 'chip' => 5],
            ]],
            ['e' => 'bets', 'table' => 'american', 'seat' => 4, 'id' => 2, 'round_no' => self::ROUND, 'bets' => [
                ['type' => 'split', 'value' => null, 'targets' => ['0', '00'], 'tokens' => 3, 'chip' => 2],
            ]],
        ], $state['tables'][0]['bets']);
        $french = $state['tables'][1]['bets'];
        self::assertSame([['bets', 'french', 3, 2, self::ROUND, 'zone', 'voisins']], array_map(static fn (array $seat): array => [$seat['e'], $seat['table'], $seat['seat'], $seat['id'], $seat['round_no'], $seat['bets'][0]['type'], $seat['bets'][0]['value']], $french));
        self::assertSame([[], []], [$state['tables'][2]['bets'], $state['tables'][3]['bets']]);
        // Nobody's money: the keys of the hub's event, and no balance anywhere but the caller's own.
        self::assertSame(['type', 'value', 'targets', 'tokens', 'chip'], array_keys($french[0]['bets'][0]));
        self::assertSame(1, substr_count(json_encode($state, JSON_THROW_ON_ERROR), '"credits"'));
        self::assertSame(0, substr_count(json_encode($state['tables'], JSON_THROW_ON_ERROR), '"stake"'));
        // The caller left their seat: their own bets of every table are listed all the same, each with its seat.
        self::assertSame([['american', 4, 'split', 3], ['french', 3, 'zone', 1]], array_map(static fn (array $bet): array => [$bet['table'], $bet['seat'], $bet['type'], $bet['tokens']], $state['me']['bets']));
        $this->login(1);
        self::assertCount(2, $this->call('GET', 'state')->payload()['me']['bets']);

        // One query for the whole hall, however many seats placed chips.
        self::assertSame($emptyHall, $this->statements(fn () => $this->call('GET', 'state')));
    }

    public function testGuestsAndWritesFromAnotherSiteAreRefused(): void
    {
        $bets = ['table' => 'american', 'bets' => [self::chip('straight', ['17'])]];
        foreach (['same-site', 'cross-site'] as $site) {
            self::assertSame(403, $this->call('POST', 'bets', $bets, ['Sec-Fetch-Site' => $site])->status());
            self::assertSame(403, $this->call('POST', 'bets/clear', ['table' => 'american'], ['Sec-Fetch-Site' => $site])->status());
        }
        self::assertSame(200, $this->call('POST', 'bets', $bets, ['Sec-Fetch-Site' => 'same-origin'])->status());

        $this->session->data = [];
        self::assertSame(401, $this->call('GET', 'state')->status());
        self::assertSame(401, $this->call('POST', 'bets', $bets)->status());
        self::assertSame(401, $this->call('POST', 'bets/clear', ['table' => 'american'])->status());
        self::assertSame(401, $this->call('GET', 'result?table=american&round=' . self::ROUND)->status());
        self::assertSame(1, $this->rows('room_roulette_bets'));
    }

    public function testABetIsDebitedAtOnceAndRecordedWithItsRoundAndSeat(): void
    {
        $answer = $this->bet('american', [self::chip('straight', ['17'], null, 2, 5), self::chip('color', [], 'red')]);

        self::assertSame(self::ROUND, $answer['round_no']);
        self::assertSame(self::CREDITS - 20, $answer['credits']);
        self::assertSame(20, $answer['stake']);
        self::assertCount(2, $answer['bets']);
        self::assertSame(self::CREDITS - 20, $this->credits(1));
        self::assertSame(['kind' => 'roulette-room', 'amount' => -20, 'balance' => self::CREDITS - 20], array_intersect_key($this->users->transactions(1, 1)[0], ['kind' => 0, 'amount' => 0, 'balance' => 0]));
        $rows = $this->connection->select('SELECT b.user_id, b.seat, b.bet_type, b.bet_value, b.targets_json, b.tokens, b.chip, b.stake, r.table_key, r.round_no, r.result_number FROM room_roulette_bets b JOIN room_roulette_rounds r ON r.id = b.round_id ORDER BY b.id');
        self::assertSame(['user_id' => 1, 'seat' => 0, 'bet_type' => 'straight', 'bet_value' => null, 'targets_json' => '["17"]', 'tokens' => 2, 'chip' => 5, 'stake' => 10, 'table_key' => 'american', 'round_no' => self::ROUND, 'result_number' => null], $rows[0]);
        self::assertSame(['color', 'red', 10], [$rows[1]['bet_type'], $rows[1]['bet_value'], $rows[1]['stake']]);
        self::assertCount(18, json_decode((string) $rows[1]['targets_json'], true));
    }

    public function testBetsAreTakenUntilOneSecondBeforeTheThrowAndNotAfter(): void
    {
        $bets = ['table' => 'american', 'bets' => [self::chip('straight', ['17'])]];
        $this->nowMs = self::at('american', 118.9);
        self::assertSame(200, $this->call('POST', 'bets', $bets)->status(), 'the warning phase still takes bets');

        foreach ([119.0, 119.9, 120.0, 139.9, 140.0, 144.9] as $seconds) {
            $this->nowMs = self::at('american', $seconds);
            $refused = $this->call('POST', 'bets', $bets);
            self::assertSame(409, $refused->status(), "at $seconds s");
            self::assertSame('Bets are closed for this round.', $refused->payload()['error']);
        }
        self::assertSame(1, $this->rows('room_roulette_bets'));
        self::assertSame(self::CREDITS - 10, $this->credits(1));

        $this->nowMs = self::at('american', 145);
        self::assertSame(self::ROUND + 1, $this->bet('american', $bets['bets'])['round_no']);
    }

    public function testABetThatWaitedPastTheLockForTheRoundIsRefused(): void
    {
        // The request arrived in time, but the clock passed the lock while it waited for the round's row.
        $moments = [self::at('american', 118.9), self::at('american', 119.1)];
        $room = new RoomRoulette(new RoomRouletteStore($this->connection), $this->users, static function () use (&$moments): int {
            return count($moments) > 1 ? (int) array_shift($moments) : $moments[0];
        }, random_int(...));
        $user = $this->users->byId(1);
        self::assertNotNull($user);

        try {
            $room->placeBets($user, 'american', [self::chip('straight', ['17'])]);
            self::fail('accepted after the lock');
        } catch (HttpException $error) {
            self::assertSame(409, $error->getCode());
        }
        self::assertSame(0, $this->rows('room_roulette_bets'));
        self::assertSame(self::CREDITS, $this->credits(1));
    }

    public function testABetThatCostsMoreThanTheBalancePlacesNothing(): void
    {
        $refused = $this->call('POST', 'bets', ['table' => 'american', 'bets' => [self::chip('straight', ['17'], null, 1, 500), self::chip('straight', ['18'], null, 2, 500)]]);

        self::assertSame(400, $refused->status());
        self::assertSame('Not enough credits for this bet.', $refused->payload()['error']);
        self::assertSame(0, $this->rows('room_roulette_bets'));
        self::assertSame(self::CREDITS, $this->credits(1));
        self::assertCount(1, $this->users->transactions(1, 10), 'only the welcome credits');
    }

    public function testBetsComeOnlyFromTheCallersOwnSeatAtThatTable(): void
    {
        $this->login(2);
        // Naming player one's seat does not make it one's own.
        $stranger = $this->call('POST', 'bets', ['table' => 'american', 'seat' => 0, 'user_id' => 1, 'bets' => [self::chip('straight', ['17'])]]);
        self::assertSame(403, $stranger->status());
        self::assertSame('Take a seat at this table first.', $stranger->payload()['error']);

        $this->seat(2, 'french', 3);
        self::assertSame(403, $this->call('POST', 'bets', ['table' => 'american', 'bets' => [self::chip('straight', ['17'])]])->status(), 'seated at another table');
        self::assertSame(403, $this->call('POST', 'bets/clear', ['table' => 'american'])->status());

        $this->seat(2, 'american', 5, -1);
        self::assertSame(403, $this->call('POST', 'bets', ['table' => 'american', 'bets' => [self::chip('straight', ['17'])]])->status(), 'a seat that expired');

        $this->seat(2, 'american', 5);
        $this->bet('american', [self::chip('straight', ['17'])]);
        self::assertSame([2, 5], array_values($this->connection->select('SELECT user_id, seat FROM room_roulette_bets')[0]));
        self::assertSame(self::CREDITS, $this->credits(1));
        self::assertSame(self::CREDITS - 10, $this->credits(2));
    }

    public function testTheRulesOfTheTableAndTheLimitsOfARoundHold(): void
    {
        self::assertSame(404, $this->call('POST', 'bets', ['table' => 'vip', 'bets' => [self::chip('straight', ['17'])]])->status());
        self::assertSame(400, $this->call('POST', 'bets', ['table' => 'american', 'bets' => []])->status());
        self::assertSame(400, $this->call('POST', 'bets', ['table' => 'american', 'bets' => 'all in'])->status());
        self::assertSame(400, $this->call('POST', 'bets', ['table' => 'american', 'bets' => [self::chip('straight', ['37'])]])->status(), 'not a pocket');
        self::assertSame(400, $this->call('POST', 'bets', ['table' => 'american', 'bets' => [self::chip('straight', ['17'], null, 1, 7)]])->status(), 'not a chip');
        self::assertSame(400, $this->call('POST', 'bets', ['table' => 'american', 'bets' => [self::chip('straight', ['17'], null, -1)]])->status());
        $this->seat(1, 'french', 0);
        self::assertSame(400, $this->call('POST', 'bets', ['table' => 'french', 'bets' => [self::chip('straight', ['00'])]])->status(), 'the French wheel has no 00');
        $this->seat(1, 'american', 0);
        $many = array_map(static fn (int $bet): array => ['key' => "chip-$bet"] + self::chip('straight', ['17'], null, 1, 1), range(0, RoomRoulette::MAX_REQUEST_BETS));
        self::assertSame('Too many bets in one request.', $this->call('POST', 'bets', ['table' => 'american', 'bets' => $many])->payload()['error']);
        self::assertSame(0, $this->rows('room_roulette_bets'));

        // 16 chips on one field, over several requests and whatever key the page gives the field.
        $this->bet('american', [self::chip('straight', ['17'], null, 10, 1)]);
        $this->bet('american', [['key' => 'another-name'] + self::chip('straight', ['17'], null, 6, 1)]);
        $this->bet('american', [self::chip('split', ['17', '20'], null, 16, 1)]);
        self::assertSame(400, $this->call('POST', 'bets', ['table' => 'american', 'bets' => [['key' => 'turned'] + self::chip('split', ['20', '17'], null, 1, 1)]])->status(), 'the same field, its numbers the other way round');
        $full = $this->call('POST', 'bets', ['table' => 'american', 'bets' => [['key' => 'third-name'] + self::chip('straight', ['17'], null, 1, 1)]]);
        self::assertSame(400, $full->status());
        self::assertSame('Maximum chips reached for one field.', $full->payload()['error']);
        self::assertSame(self::CREDITS - 32, $this->credits(1));
    }

    public function testAValueThatMeansNothingToABetMakesNoNewFieldAndIsNotKept(): void
    {
        $this->bet('american', [self::chip('straight', ['17'], 'a', 16, 1)]);
        $full = $this->call('POST', 'bets', ['table' => 'american', 'bets' => [self::chip('straight', ['17'], 'b', 1, 1)]]);
        self::assertSame(400, $full->status(), 'the same field under another value');
        self::assertSame('Maximum chips reached for one field.', $full->payload()['error']);

        $placed = $this->bet('american', [self::chip('straight', ['5'], str_repeat('x', 3000), 1, 1), self::chip('color', [], 'red', 1, 1)]);
        self::assertSame([null, null, 'red'], array_column($placed['bets'], 'value'), 'only a bet that is read by its value keeps one');
        self::assertSame(1, (int) $this->connection->scalar('SELECT COUNT(*) FROM room_roulette_bets WHERE bet_value IS NOT NULL'));
        self::assertSame(self::CREDITS - 18, $this->credits(1));
    }

    public function testARoundTakesAtMostItsMaximumStakeFromOnePlayer(): void
    {
        $this->users->changeCredits(1, 'add', 0, 1_000_000, 'test', PHP_INT_MAX);
        $field = static fn (int $number): array => self::chip('straight', [(string) $number], null, 16, 500);
        self::assertSame(104_000, 13 * 16 * 500);
        self::assertSame(400, $this->call('POST', 'bets', ['table' => 'american', 'bets' => array_map($field, range(1, 13))])->status());

        $this->bet('american', array_map($field, range(1, 12)));
        $over = $this->call('POST', 'bets', ['table' => 'american', 'bets' => [$field(13)]]);
        self::assertSame(400, $over->status());
        self::assertSame('The most one seat can stake in a round is 100,000 credits.', $over->payload()['error']);
        self::assertSame(12, $this->rows('room_roulette_bets'));
        self::assertSame(self::CREDITS + 1_000_000 - 96_000, $this->credits(1));

        // The maximum is a seat's: from another seat the same player stakes again.
        $this->seat(1, 'american', 1);
        $this->bet('american', array_map($field, range(1, 12)));
        self::assertSame(self::CREDITS + 1_000_000 - 192_000, $this->credits(1));
    }

    public function testClearingOwnBetsBeforeTheLockRefundsThem(): void
    {
        $this->login(2);
        $this->seat(2, 'american', 1);
        $this->bet('american', [self::chip('straight', ['5'])]);
        $this->login(1);
        $this->bet('american', [self::chip('straight', ['17'], null, 2), self::chip('color', [], 'red')]);

        $this->nowMs = self::at('american', 118.9);
        $cleared = $this->call('POST', 'bets/clear', ['table' => 'american']);
        self::assertSame(200, $cleared->status(), $cleared->body());
        self::assertSame(['round_no' => self::ROUND, 'credits' => self::CREDITS, 'refunded' => 30], $cleared->payload());
        self::assertSame(self::CREDITS, $this->credits(1));
        self::assertSame(['kind' => 'roulette-room', 'amount' => 30], array_intersect_key($this->users->transactions(1, 1)[0], ['kind' => 0, 'amount' => 0]));
        self::assertSame([2], array_column($this->connection->select('SELECT user_id FROM room_roulette_bets'), 'user_id'), "the other player's bet stays");
        self::assertSame(['round_no' => self::ROUND, 'credits' => self::CREDITS, 'refunded' => 0], $this->call('POST', 'bets/clear', ['table' => 'american'])->payload(), 'nothing is refunded twice');
        self::assertCount(3, $this->users->transactions(1, 10));

        $this->bet('american', [self::chip('straight', ['17'])]);
        $this->nowMs = self::at('american', 119);
        self::assertSame(409, $this->call('POST', 'bets/clear', ['table' => 'american'])->status());
        self::assertSame(self::CREDITS - 10, $this->credits(1));
    }

    public function testTheResultIsNotDrawnBeforeTheThrow(): void
    {
        $this->bet('american', [self::chip('straight', ['0'])]);
        foreach ([[self::ROUND, 119.999], [self::ROUND + 1, 130.0]] as [$round, $seconds]) {
            $this->nowMs = self::at('american', $seconds);
            $early = $this->call('GET', "result?table=american&round=$round");
            self::assertSame(409, $early->status());
            self::assertSame('The ball has not been thrown yet.', $early->payload()['error']);
        }
        $this->nowMs = self::at('american', 119.999);
        self::assertSame(0, $this->room->settleDue());
        self::assertSame(0, $this->draws);
        self::assertNull($this->connection->scalar('SELECT result_number FROM room_roulette_rounds'));

        self::assertSame(404, $this->call('GET', 'result?table=vip&round=1')->status());
        self::assertSame(422, $this->call('GET', 'result?table=american&round=-1')->status());
        self::assertSame(422, $this->call('GET', 'result?table=american&round=abc')->status());
        self::assertSame(404, $this->call('GET', 'result?table=american&round=3')->status(), 'a round nobody played');
    }

    public function testTheResultIsDrawnOnceAndSettlementPaysOnce(): void
    {
        $this->login(2);
        $this->seat(2, 'american', 1);
        $this->bet('american', [self::chip('color', [], 'red', 1, 50)]);
        $this->login(1);
        // The 0 is the first pocket of the wheel: a straight pays 35 to 1, a split 17 to 1, both with their stake.
        $this->bet('american', [self::chip('straight', ['0']), self::chip('split', ['0', '00'], null, 1, 2), self::chip('color', [], 'black', 1, 5)]);
        self::assertSame(self::CREDITS - 17, $this->credits(1));

        $this->nowMs = self::at('american', 120);
        $first = $this->call('GET', 'result?table=american&round=' . self::ROUND);
        self::assertSame(200, $first->status(), $first->body());
        self::assertSame(['table' => 'american', 'round_no' => self::ROUND, 'number' => '0', 'color' => 'green', 'won' => 396, 'seats' => [['seat' => 0, 'won' => 396]], 'credits' => self::CREDITS - 17 + 396], $first->payload());

        // A second request, with a wheel that would now land elsewhere, gets the same number and pays nothing more.
        $this->pick = 5;
        $second = $this->call('GET', 'result?table=american&round=' . self::ROUND);
        self::assertSame($first->payload(), $second->payload());
        self::assertSame(0, $this->room->settleDue());
        self::assertSame(1, $this->draws);
        self::assertSame(self::CREDITS - 17 + 396, $this->credits(1));
        self::assertSame(self::CREDITS - 50, $this->credits(2));

        $round = $this->connection->select('SELECT id, result_number, thrown_at IS NOT NULL AS thrown, settled_at IS NOT NULL AS settled FROM room_roulette_rounds');
        self::assertSame([['id' => 1, 'result_number' => '0', 'thrown' => 1, 'settled' => 1]], $round);
        // One winnings row per winning bet, one credit transaction per winner.
        self::assertSame([['round_id' => 1, 'bet_id' => 2, 'user_id' => 1, 'amount' => 360], ['round_id' => 1, 'bet_id' => 3, 'user_id' => 1, 'amount' => 36]], $this->connection->select('SELECT round_id, bet_id, user_id, amount FROM room_roulette_winnings ORDER BY id'));
        $history = $this->users->transactions(1, 10);
        self::assertCount(3, $history, 'welcome credits, the bet, the winnings');
        self::assertSame(['kind' => 'roulette-room', 'amount' => 396, 'balance' => self::CREDITS - 17 + 396, 'note' => 'Roulette Room: won 396 at american, round 10'], array_diff_key($history[0], ['at' => 0]));
        self::assertCount(2, $this->users->transactions(2, 10), 'the loser gets no transaction');

        // The other player sees the same number and their own (missing) winnings.
        $this->login(2);
        self::assertSame(['number' => '0', 'won' => 0, 'credits' => self::CREDITS - 50], array_intersect_key($this->call('GET', 'result?table=american&round=' . self::ROUND)->payload(), ['number' => 0, 'won' => 0, 'credits' => 0]));
        // The round's result is the table's newest one.
        self::assertSame([['round_no' => self::ROUND, 'number' => '0', 'color' => 'green']], $this->call('GET', 'state')->payload()['tables'][0]['results']);
    }

    public function testTheMiniWheelGivesHalfOfAnEvenMoneyBetBackOnZero(): void
    {
        $this->seat(1, 'mini', 2);
        $this->nowMs = self::at('mini', 10);
        $this->bet('mini', [self::chip('color', [], 'red', 3, 5), self::chip('straight', ['7'])]);

        $this->nowMs = self::at('mini', 121);
        $result = $this->call('GET', 'result?table=mini&round=' . self::ROUND)->payload();
        self::assertSame(['number' => '0', 'won' => 7], array_intersect_key($result, ['number' => 0, 'won' => 0]), 'half of 15, rounded down');
        self::assertSame([['bet_id' => 1, 'amount' => 7]], $this->connection->select('SELECT bet_id, amount FROM room_roulette_winnings'));
        self::assertSame(self::CREDITS - 25 + 7, $this->credits(1));
        self::assertSame(7, $this->users->transactions(1, 1)[0]['amount']);
    }

    public function testLaPartageIsHalfOfWhatLiesOnTheFieldHoweverItWasPlaced(): void
    {
        $this->seat(1, 'mini', 2);
        $this->nowMs = self::at('mini', 10);
        // Two single chips of 5 in two requests: one row of 10, and half of it is 5 (two rows of 5 paid 2 + 2).
        $this->bet('mini', [self::chip('color', [], 'red', 1, 5)]);
        $this->bet('mini', [self::chip('color', [], 'red', 1, 5)]);

        $this->nowMs = self::at('mini', 121);
        self::assertSame(5, $this->call('GET', 'result?table=mini&round=' . self::ROUND)->payload()['won']);
        self::assertSame(self::CREDITS - 10 + 5, $this->credits(1));
    }

    public function testEveryBetOfEveryTableSettlesAsTheRouletteGamePaysIt(): void
    {
        $this->users->changeCredits(1, 'add', 0, 10_000_000, 'test', PHP_INT_MAX);
        $inside = [self::chip('straight', ['7']), self::chip('split', ['8', '11']), self::chip('street', ['1', '2', '3']), self::chip('corner', ['1', '2', '4', '5']), self::chip('line', ['1', '2', '3', '4', '5', '6'])];
        $even = [self::chip('column', [], 'col1'), self::chip('color', [], 'red'), self::chip('color', [], 'black'), self::chip('parity', [], 'odd'), self::chip('range', [], 'high')];
        $dozens = [self::chip('dozen', [], '1st12'), self::chip('dozen', [], '3rd12')];
        $basket = [self::chip('basket', ['0', '00', '1', '2', '3'])];
        $zones = array_map(static fn (string $zone): array => self::chip('sector', [], $zone, 2), ['voisins', 'tiers', 'orphelins', 'zero']);
        $tables = [
            'american' => [...$inside, ...$even, ...$dozens, ...$basket, self::chip('sector', ['5', '22', '34'], null, 2)],
            'french' => [...$inside, ...$even, ...$dozens, ...$zones],
            'triple-zero' => [...$inside, ...$even, ...$dozens, ...$basket, self::chip('sector', ['000', '00', '32'])],
            'mini' => [...$inside, ...$even, self::chip('sector', ['5', '12'])],
        ];
        $user = $this->users->byId(1);
        self::assertNotNull($user);
        foreach ($tables as $table => $raw) {
            $wheel = RouletteGame::wheel(RouletteGame::TABLES[$table]);
            $bets = RouletteGame::bets($raw, $wheel);
            // Chips of 2: on the mini wheel half of them is a whole number however they were placed.
            $small = array_map(static fn (array $bet): array => ['multiplier' => 2] + $bet, $raw);
            $smallBets = RouletteGame::bets($small, $wheel);
            $this->seat(1, $table, 0, 100_000);
            foreach ($wheel as $pocket => $number) {
                $this->nowMs = self::at($table, 0, self::ROUND + $pocket);
                // Every field twice, in two requests, and once more with a chip of another worth: the chips of one
                // worth are one row, and the round pays what it paid when each request's bets were rows of their own.
                $this->room->placeBets($user, $table, $raw);
                $this->room->placeBets($user, $table, $raw);
                $this->room->placeBets($user, $table, $small);
                $this->pick = $pocket;
                $this->nowMs = self::at($table, 120, self::ROUND + $pocket);
                $result = $this->room->result($user, $table, self::ROUND + $pocket);

                self::assertSame($number, $result['number']);
                self::assertSame(2 * RouletteGame::winnings($bets, $number) + RouletteGame::winnings($smallBets, $number), $result['won'], "$table, $number");
            }
            self::assertSame(2 * count($raw) * count($wheel), (int) $this->connection->scalar('SELECT COUNT(*) FROM room_roulette_bets b JOIN room_roulette_rounds r ON r.id = b.round_id WHERE r.table_key = ?', [$table]), "$table: a row per field and chip worth");
        }
        self::assertSame(38 + 37 + 39 + 13, $this->rows('room_roulette_rounds'));
        self::assertSame((int) $this->connection->scalar('SELECT SUM(amount) FROM room_roulette_winnings') - (int) $this->connection->scalar('SELECT SUM(stake) FROM room_roulette_bets'), $this->credits(1) - self::CREDITS - 10_000_000, 'the balance moved by exactly the winnings minus the stakes');
    }

    public function testRoundsNobodyWatchedAreSettledByTheNextRequestOrTheCron(): void
    {
        $this->seat(1, 'french', 0);
        $this->nowMs = self::at('french', 5);
        $this->bet('french', [self::chip('straight', ['0'])]);
        $this->seat(1, 'american', 0);
        $this->nowMs = self::at('american', 50, self::ROUND + 1);
        $this->bet('american', [self::chip('straight', ['28'])]);

        // The French round was thrown long ago; the American one is still taking bets.
        self::assertSame(1, $this->room->settleDue());
        self::assertSame(0, $this->room->settleDue());
        self::assertSame(['french' => '0', 'american' => null], array_column($this->connection->select('SELECT table_key, result_number FROM room_roulette_rounds'), 'result_number', 'table_key'));
        self::assertSame(self::CREDITS - 20 + 360, $this->credits(1));

        // The next request settles what is due by then (here: asking for the state, two rounds later).
        $this->pick = 1;
        $this->nowMs = self::at('american', 0, self::ROUND + 3);
        $state = $this->call('GET', 'state')->payload();
        self::assertSame([['round_no' => self::ROUND + 1, 'number' => '28', 'color' => 'black']], $state['tables'][0]['results']);
        self::assertSame(self::CREDITS - 20 + 360 + 360, $state['me']['credits']);
        self::assertSame([], $state['me']['bets']);
        self::assertSame(2, $this->draws);
    }

    public function testARoundThatCannotBeSettledIsLoggedAndDoesNotHoldUpTheRoundsBehindIt(): void
    {
        // The French round's bet row no longer costs what was taken for it (a damaged row): it cannot be paid.
        $this->seat(1, 'french', 0);
        $this->nowMs = self::at('french', 5);
        $this->bet('french', [self::chip('straight', ['0'])]);
        $this->connection->execute('UPDATE room_roulette_bets SET stake = 7');
        $this->seat(1, 'american', 0);
        $this->nowMs = self::at('american', 50, self::ROUND + 1);
        $this->bet('american', [self::chip('straight', ['0'])]);
        $this->nowMs = self::at('american', 0, self::ROUND + 3);

        // The round behind it is settled and paid, once; the stuck one stays open, unpaid, and is in the log.
        $log = $this->logged(function (): void {
            self::assertSame(1, $this->room->settleDue());
            self::assertSame(0, $this->room->settleDue());
        });
        self::assertSame(2, substr_count($log, 'round ' . self::ROUND . ' of french could not be settled'), $log);
        self::assertStringNotContainsString('american', $log);
        self::assertSame(['french' => null, 'american' => '0'], array_column($this->connection->select('SELECT table_key, result_number FROM room_roulette_rounds'), 'result_number', 'table_key'));
        self::assertSame(self::CREDITS - 20 + 360, $this->credits(1));
        self::assertSame([1, 4], [$this->rows('room_roulette_winnings'), count($this->users->transactions(1, 10))], 'the welcome credits, the two bets and one winning: no credits moved for the stuck round');

        // The hall stays open to everybody: the state answers, with the results that there are.
        $this->logged(function (): void {
            $state = $this->call('GET', 'state');
            self::assertSame(200, $state->status(), $state->body());
            self::assertSame([[['round_no' => self::ROUND + 1, 'number' => '0', 'color' => 'green']], []], array_slice(array_column($state->payload()['tables'], 'results'), 0, 2));
            self::assertSame(self::CREDITS - 20 + 360, $state->payload()['me']['credits']);
        });
    }

    public function testMoreStuckRoundsThanOneBatchDoNotKeepTheCronFromTheRoundsBehindThem(): void
    {
        // A whole batch of old rounds that cannot be settled (each with a damaged bet row), and a good one after them.
        $rounds = implode(', ', array_map(static fn (int $round): string => "('mini', $round)", range(1, RoomRoulette::SETTLE_BATCH)));
        $this->connection->execute("INSERT INTO room_roulette_rounds (table_key, round_no) VALUES $rounds");
        $this->connection->execute("INSERT INTO room_roulette_bets (round_id, user_id, seat, bet_type, targets_json, tokens, chip, stake, field_key) SELECT id, 2, 0, 'straight', '[\"1\"]', 1, 10, 7, 'straight||1' FROM room_roulette_rounds");
        $this->nowMs = self::at('american', 10, 100);
        $this->login(1);
        $this->seat(1, 'american', 0);
        $this->bet('american', [self::chip('straight', ['0'])]);
        $this->nowMs = self::at('american', 0, 101);

        $log = $this->logged(function (): void {
            // A request settles one batch for the others, the cron goes on past it.
            self::assertSame(0, $this->room->settleDue());
            self::assertSame(1, $this->room->settleDue(2));
            self::assertSame(0, $this->room->settleDue(2));
        });
        self::assertSame(3 * RoomRoulette::SETTLE_BATCH, substr_count($log, 'could not be settled'));
        self::assertSame(self::CREDITS - 10 + 360, $this->credits(1));
        self::assertSame([self::CREDITS, 1, RoomRoulette::SETTLE_BATCH], [$this->credits(2), $this->rows('room_roulette_winnings'), (int) $this->connection->scalar('SELECT COUNT(*) FROM room_roulette_rounds WHERE settled_at IS NULL')]);
    }

    public function testReadingTheHallIsLimitedPerAccount(): void
    {
        $result = 'result?table=american&round=' . self::ROUND;
        for ($request = 0; $request < RouletteRoomController::MAX_READS; $request++) {
            self::assertNotSame(429, $this->call('GET', $request % 2 === 0 ? 'state' : $result)->status());
        }
        self::assertSame(429, $this->call('GET', 'state')->status());
        self::assertSame(429, $this->call('GET', $result)->status());
        // Another account is not held back by it.
        $this->login(2);
        self::assertSame(200, $this->call('GET', 'state')->status());
    }

    public function testBettingIsLimitedToSixtyRequestsAMinute(): void
    {
        $bets = ['table' => 'american', 'bets' => [self::chip('straight', ['17'], null, 1, 1)]];
        for ($request = 0; $request < RouletteRoomController::MAX_WRITES; $request++) {
            // Mostly refused by the table (the field is full after 16 chips): refused requests count too.
            self::assertContains($this->call('POST', $request % 2 === 0 ? 'bets' : 'bets/clear', $bets)->status(), [200, 400]);
        }
        $limited = $this->call('POST', 'bets', $bets);
        self::assertSame(429, $limited->status());
        self::assertSame(429, $this->call('POST', 'bets/clear', $bets)->status());
        // Another account is not held back by it.
        $this->login(2);
        $this->seat(2, 'american', 1);
        self::assertSame(200, $this->call('POST', 'bets', $bets)->status());
    }

    public function testAPlayersChipsOnOneFieldOfARoundAreOneRow(): void
    {
        $this->bet('american', [self::chip('straight', ['17'])]);
        $this->bet('american', [self::chip('straight', ['17'], null, 2), self::chip('split', ['0', '00'])]);
        $this->bet('american', [['key' => 'turned'] + self::chip('split', ['00', '0'], null, 2)]);
        $answer = $this->bet('american', [self::chip('straight', ['17'], null, 1, 5)]);

        $rows = static fn (array $bets): array => array_map(static fn (array $bet): array => [$bet['type'], $bet['targets'], $bet['tokens'], $bet['chip'], $bet['stake']], $bets);
        $expected = [['straight', ['17'], 3, 10, 30], ['split', ['0', '00'], 3, 10, 30], ['straight', ['17'], 1, 5, 5]];
        self::assertSame($expected, $rows($answer['bets']), 'chips of one worth on one field are one bet; a chip of another worth lies beside them');
        self::assertSame([65, self::CREDITS - 65], [$answer['stake'], $answer['credits']]);
        self::assertSame(3, $this->rows('room_roulette_bets'));
        self::assertSame($expected, $rows($this->call('GET', 'state')->payload()['me']['bets']));
        self::assertSame([['tokens' => 3, 'chip' => 10], ['tokens' => 3, 'chip' => 10], ['tokens' => 1, 'chip' => 5]], array_map(static fn (array $bet): array => ['tokens' => $bet['tokens'], 'chip' => $bet['chip']], $this->call('GET', 'state')->payload()['tables'][0]['bets'][0]['bets']));
        self::assertCount(5, $this->users->transactions(1, 10), 'the activation and one debit per request');

        // The 16 chips of a field count over its rows: 4 lie on 17, 12 more fit, the next one does not.
        $this->bet('american', [self::chip('straight', ['17'], null, 12, 1)]);
        $full = $this->call('POST', 'bets', ['table' => 'american', 'bets' => [self::chip('straight', ['17'])]]);
        self::assertSame([400, 'Maximum chips reached for one field.'], [$full->status(), $full->payload()['error']]);
        self::assertSame([4, self::CREDITS - 77], [$this->rows('room_roulette_bets'), $this->credits(1)], 'a refused bet adds nothing to a row');

        // From another seat of the table the chips are that seat's.
        $this->seat(1, 'american', 5);
        $this->bet('american', [self::chip('split', ['0', '00'])]);
        self::assertSame([0, 5], array_column($this->connection->select("SELECT seat FROM room_roulette_bets WHERE bet_type = 'split' ORDER BY id"), 'seat'));

        // Taking them back gives back exactly what they cost: the chips of the seat one sits at, then of the other.
        $cleared = $this->call('POST', 'bets/clear', ['table' => 'american'])->payload();
        self::assertSame(['round_no' => self::ROUND, 'credits' => self::CREDITS - 77, 'refunded' => 10], $cleared);
        self::assertSame([4, self::CREDITS - 77], [$this->rows('room_roulette_bets'), $this->credits(1)]);
        $this->seat(1, 'american', 0);
        self::assertSame(77, $this->call('POST', 'bets/clear', ['table' => 'american'])->payload()['refunded']);
        self::assertSame([0, self::CREDITS], [$this->rows('room_roulette_bets'), $this->credits(1)]);
    }

    public function testAnEarlierBetNamedInTheOrderItsNumbersWereSentInCountsToItsFieldAndIsPaidOnce(): void
    {
        // Migration 012 named the inside bets placed before it by their numbers as they were sent ("00,0"), the
        // room names them sorted ("0,00"): new chips on that field make a row beside the old one. The money holds.
        $roundId = (new RoomRouletteStore($this->connection))->round('american', self::ROUND);
        $this->connection->execute("INSERT INTO room_roulette_bets (round_id, user_id, seat, bet_type, targets_json, tokens, chip, stake, field_key) VALUES (?, 1, 0, 'split', '[\"00\",\"0\"]', 2, 10, 20, 'split||00,0')", [$roundId]);

        $this->bet('american', [self::chip('split', ['0', '00'])]);
        self::assertSame(2, $this->rows('room_roulette_bets'));
        // The field's 16 chips count over both rows: 3 lie there, 13 more fit, the next one does not.
        $this->bet('american', [self::chip('split', ['0', '00'], null, 13, 1)]);
        self::assertSame(400, $this->call('POST', 'bets', ['table' => 'american', 'bets' => [self::chip('split', ['00', '0'], null, 1, 1)]])->status());
        self::assertSame(self::CREDITS - 23, $this->credits(1));

        // Every row is paid once, 17 to 1 with its stake: (20 + 10 + 13) * 18.
        $this->nowMs = self::at('american', 120);
        self::assertSame(774, $this->call('GET', 'result?table=american&round=' . self::ROUND)->payload()['won']);
        self::assertSame(0, $this->room->settleDue(), 'settled, and not again');
        self::assertSame([3, self::CREDITS - 23 + 774], [$this->rows('room_roulette_winnings'), $this->credits(1)]);
    }

    public function testTheStateListsABoundedNumberOfChipsAndAlwaysAllOfTheCallers(): void
    {
        // More rows than the state lists, of a player who sat at seat 4; the caller's own chips come after them.
        $roundId = (new RoomRouletteStore($this->connection))->round('american', self::ROUND);
        $values = implode(', ', array_map(static fn (int $row): string => "($roundId, 2, 4, 'straight', '[\"17\"]', 1, 1, 1, 'filler-$row')", range(1, RoomRoulette::HALL_BETS + 5)));
        $this->connection->execute("INSERT INTO room_roulette_bets (round_id, user_id, seat, bet_type, targets_json, tokens, chip, stake, field_key) VALUES $values");
        $this->bet('american', [self::chip('straight', ['17']), self::chip('color', [], 'red')]);

        $state = $this->call('GET', 'state')->payload();
        self::assertSame(RoomRoulette::HALL_BETS, array_sum(array_map(static fn (array $seat): int => count($seat['bets']), $state['tables'][0]['bets'])));
        self::assertSame(['straight', 'color'], array_column($state['me']['bets'], 'type'));

        // The caller's own, listed by themselves, are those of every table and seat.
        $this->seat(1, 'french', 6);
        $this->bet('french', [self::chip('straight', ['3'])]);
        $state = $this->call('GET', 'state')->payload();
        self::assertSame([['american', 0, 'straight'], ['american', 0, 'color'], ['french', 6, 'straight']], array_map(static fn (array $bet): array => [$bet['table'], $bet['seat'], $bet['type']], $state['me']['bets']));
    }

    public function testChipsStayOnTheSeatTheyWerePlacedFromAndOneAccountPlaysSeveralSeats(): void
    {
        $this->bet('american', [self::chip('straight', ['0'])]);
        // Moved to seat 3: the 16 chips a field takes count per seat, and the answer is that seat's.
        $this->seat(1, 'american', 3);
        $answer = $this->bet('american', [self::chip('straight', ['0'], null, 16, 1)]);
        self::assertSame([16, self::CREDITS - 26], [$answer['stake'], $answer['credits']]);
        self::assertSame([16], array_column($answer['bets'], 'tokens'));
        self::assertSame([[0, 1], [3, 16]], array_map(static fn (array $row): array => [(int) $row['seat'], (int) $row['tokens']], $this->connection->select('SELECT seat, tokens FROM room_roulette_bets ORDER BY id')));

        $state = $this->call('GET', 'state')->payload();
        self::assertSame([[0, 1, 1], [3, 1, 16]], array_map(static fn (array $seat): array => [$seat['seat'], $seat['id'], $seat['bets'][0]['tokens']], $state['tables'][0]['bets']));
        self::assertSame([['american', 0, 1, 10], ['american', 3, 16, 16]], array_map(static fn (array $bet): array => [$bet['table'], $bet['seat'], $bet['tokens'], $bet['stake']], $state['me']['bets']));

        // Each seat's chips are paid where they lie, and the answer says what each seat won.
        $this->nowMs = self::at('american', 120);
        $result = $this->call('GET', 'result?table=american&round=' . self::ROUND)->payload();
        self::assertSame(['0', 936, [['seat' => 0, 'won' => 360], ['seat' => 3, 'won' => 576]]], [$result['number'], $result['won'], $result['seats']]);
        self::assertSame(self::CREDITS - 26 + 936, $this->credits(1));
    }

    public function testTheCreditsOfAllSeatsAreOneAccountsAndClearTakesBackOnlyTheSeatOneSitsAt(): void
    {
        $this->bet('american', [self::chip('straight', ['1'], null, 12, 50)]);
        $this->seat(1, 'american', 3);
        $short = $this->call('POST', 'bets', ['table' => 'american', 'bets' => [self::chip('straight', ['2'], null, 10, 50)]]);
        self::assertSame([400, 'Not enough credits for this bet.'], [$short->status(), $short->payload()['error']]);
        $this->bet('american', [self::chip('straight', ['2'], null, 8, 50)]);
        self::assertSame(0, $this->credits(1));

        // Another account at the seat beside names my seat: its clear is its own seat's, nothing of mine.
        $this->login(2);
        $this->seat(2, 'american', 4);
        self::assertSame(0, $this->call('POST', 'bets/clear', ['table' => 'american', 'seat' => 0, 'user_id' => 1])->payload()['refunded']);

        $this->login(1);
        $cleared = $this->call('POST', 'bets/clear', ['table' => 'american', 'seat' => 0])->payload();
        self::assertSame(['round_no' => self::ROUND, 'credits' => 400, 'refunded' => 400], $cleared, 'the seat one sits at, whatever seat is named');
        self::assertSame([[0, 600]], array_map(static fn (array $row): array => [(int) $row['seat'], (int) $row['stake']], $this->connection->select('SELECT seat, stake FROM room_roulette_bets')));
    }

    public function testOneAccountHoldsChipsOnABoundedNumberOfSeatsSoItCannotKeepTheHallsSeatsFromEverybody(): void
    {
        // A seat with chips of an unsettled round is kept for their owner: without a bound, one account would sit,
        // bet a chip and stand at every seat of the hall, round after round.
        $tables = array_keys(RouletteGame::TABLES);
        for ($seat = 0; $seat < RoomRoulette::MAX_HELD_SEATS; $seat++) {
            $this->seat(1, $tables[$seat % 4], intdiv($seat, 4));
            $this->bet($tables[$seat % 4], [self::chip('straight', ['1'])]);
        }
        $this->seat(1, 'american', 7);
        $refused = $this->call('POST', 'bets', ['table' => 'american', 'bets' => [self::chip('straight', ['1'])]]);
        self::assertSame([400, sprintf('You can have chips on at most %d seats at once.', RoomRoulette::MAX_HELD_SEATS)], [$refused->status(), $refused->payload()['error']]);
        self::assertSame([RoomRoulette::MAX_HELD_SEATS, self::CREDITS - 10 * RoomRoulette::MAX_HELD_SEATS], [$this->rows('room_roulette_bets'), $this->credits(1)]);

        // More chips on a seat that already holds some are fine, and so is a seat again once its round is settled.
        $this->seat(1, 'american', 0);
        $this->bet('american', [self::chip('straight', ['2'])]);
        $this->nowMs = self::at('american', 120);
        $this->call('GET', 'result?table=american&round=' . self::ROUND);
        $this->nowMs = self::at('american', 0, self::ROUND + 1);
        $this->seat(1, 'american', 7);
        $this->bet('american', [self::chip('straight', ['1'])]);
    }

    public function testABetFromASeatLeftWhileItWaitedForTheRoundIsRefused(): void
    {
        // The seat was checked, then its owner stood up before the bet's transaction locked it.
        $calls = 0;
        $room = new RoomRoulette(new RoomRouletteStore($this->connection), $this->users, function () use (&$calls): int {
            if (++$calls === 2) {
                $this->connection->execute('DELETE FROM room_roulette_seats WHERE user_id = 1');
            }

            return $this->nowMs;
        }, random_int(...));
        $user = $this->users->byId(1);
        self::assertNotNull($user);

        try {
            $room->placeBets($user, 'american', [self::chip('straight', ['17'])]);
            self::fail('accepted from a seat that was left');
        } catch (HttpException $error) {
            self::assertSame(403, $error->getCode());
        }
        self::assertSame([0, self::CREDITS], [$this->rows('room_roulette_bets'), $this->credits(1)]);
    }

    public function testSettledRoundsOlderThanThirtyDaysAreForgottenInBatchesAndTheirWinningsStay(): void
    {
        // An old round with a winning and a losing bet, a younger one, and the running one.
        $this->login(2);
        $this->seat(2, 'american', 1);
        $this->bet('american', [self::chip('straight', ['5'])]);
        $this->login(1);
        $this->bet('american', [self::chip('straight', ['17'])]);
        $this->pick = (int) array_search('17', RouletteGame::WHEEL, true);
        foreach ([1, 2] as $later) {
            $this->nowMs = self::at('american', 10, self::ROUND + $later);
            $this->bet('american', [self::chip('straight', ['17'])]);
        }
        self::assertSame(2, $this->room->settleDue());
        $this->connection->execute('UPDATE room_roulette_rounds SET settled_at = NOW() - INTERVAL 31 DAY WHERE round_no = ?', [self::ROUND]);
        $this->connection->execute('UPDATE room_roulette_rounds SET settled_at = NOW() - INTERVAL 29 DAY WHERE round_no = ?', [self::ROUND + 1]);
        $credits = $this->credits(1);

        self::assertSame(1, $this->room->forgetOld());
        self::assertSame(0, $this->room->forgetOld());
        self::assertSame([self::ROUND + 1, self::ROUND + 2], array_column($this->connection->select('SELECT round_no FROM room_roulette_rounds ORDER BY round_no'), 'round_no'));
        self::assertSame([self::ROUND + 1, self::ROUND + 2], array_column($this->connection->select('SELECT r.round_no FROM room_roulette_bets b JOIN room_roulette_rounds r ON r.id = b.round_id ORDER BY b.id'), 'round_no'), "the old round's bets went with it");
        self::assertSame([
            ['round_id' => null, 'bet_id' => null, 'user_id' => 1, 'table_key' => 'american', 'round_no' => self::ROUND, 'result_number' => '17', 'amount' => 360],
            ['round_id' => (int) $this->connection->scalar('SELECT id FROM room_roulette_rounds WHERE round_no = ?', [self::ROUND + 1]), 'bet_id' => 3, 'user_id' => 1, 'table_key' => 'american', 'round_no' => self::ROUND + 1, 'result_number' => '17', 'amount' => 360],
        ], $this->connection->select('SELECT round_id, bet_id, user_id, table_key, round_no, result_number, amount FROM room_roulette_winnings ORDER BY id'));
        self::assertSame($credits, $this->credits(1));
        self::assertCount(6, $this->users->transactions(1, 10), 'the credits and their history are not touched');
        // The export (GDPR) still tells both winnings, and the bets that are left.
        $export = (new GdprSubjects($this->connection))->rows(1);
        self::assertSame([[(string) (self::ROUND + 1), '17', '360'], [(string) self::ROUND, '17', '360']], array_map(static fn (array $row): array => [$row['round_no'], $row['result_number'], $row['amount']], $export['roulette_room_winnings']['rows']));
        self::assertSame(['american', 'american'], array_column($export['roulette_room_winnings']['rows'], 'table_key'));
        self::assertCount(2, $export['roulette_room']['rows']);
        self::assertSame(360, $this->call('GET', 'result?table=american&round=' . (self::ROUND + 1))->payload()['won']);
        self::assertSame(404, $this->call('GET', 'result?table=american&round=' . self::ROUND)->status(), 'a forgotten round is a round nobody played');

        // One run takes a bounded number of rounds; the next run takes the rest.
        $most = RoomRoulette::FORGET_BATCH * RoomRoulette::FORGET_BATCHES;
        $values = implode(', ', array_map(static fn (int $round): string => "('mini', $round, '0', NOW() - INTERVAL 40 DAY, NOW() - INTERVAL 40 DAY)", range(1, $most + 1)));
        $this->connection->execute("INSERT INTO room_roulette_rounds (table_key, round_no, result_number, thrown_at, settled_at) VALUES $values");
        self::assertSame($most, $this->room->forgetOld());
        self::assertSame(1, $this->room->forgetOld());
        self::assertSame(2, $this->rows('room_roulette_rounds'));
    }

    public function testVisitorsReadTheClocksAndTheLastResultsAndNothingElse(): void
    {
        $this->bet('american', [self::chip('straight', ['17'])]);
        $this->nowMs = self::at('american', 121);
        $this->call('GET', 'result?table=american&round=' . self::ROUND);
        // A round that is due and not settled: a visitor's request draws nothing.
        $this->seat(1, 'french', 0);
        $this->nowMs = self::at('french', 5);
        $this->bet('french', [self::chip('straight', ['0'])]);
        $this->nowMs = self::at('american', 30, self::ROUND + 2);
        $this->session->data = [];

        $feed = $this->call('GET', 'public', null, [], '203.0.113.7');
        self::assertSame(200, $feed->status(), $feed->body());
        self::assertSame('public, max-age=2', $feed->headers()['Cache-Control']);
        $payload = $feed->payload();
        self::assertSame(['now_ms', 'clock', 'tables'], array_keys($payload));
        self::assertSame($this->nowMs, $payload['now_ms']);
        self::assertSame(['bet' => 120, 'warning' => 114, 'lock' => 119, 'spin' => 20, 'rest' => 5, 'cycle' => 145, 'shift' => 30], $payload['clock']);
        self::assertSame(['american', 'french', 'triple-zero', 'mini'], array_column($payload['tables'], 'key'));
        self::assertSame(['key', 'wheel', 'round_no', 'phase', 'starts_ms', 'throw_ms', 'ends_ms', 'results'], array_keys($payload['tables'][0]));
        self::assertSame([self::ROUND + 2, 'betting', self::at('american', 120, self::ROUND + 2)], [$payload['tables'][0]['round_no'], $payload['tables'][0]['phase'], $payload['tables'][0]['throw_ms']]);
        self::assertSame([['round_no' => self::ROUND, 'number' => '0', 'color' => 'green']], $payload['tables'][0]['results']);
        self::assertSame([], $payload['tables'][1]['results']);
        self::assertSame([1, []], [$this->draws, $this->session->data], 'nothing is drawn, and no session is started');
        self::assertDoesNotMatchRegularExpression('/player_|credits|seat|bets|"id"/', $feed->body());

        // Per address: a page asks a few times a minute.
        for ($request = 1; $request < RouletteRoomController::MAX_PUBLIC_READS; $request++) {
            self::assertSame(200, $this->call('GET', 'public', null, [], '203.0.113.7')->status());
        }
        self::assertSame(429, $this->call('GET', 'public', null, [], '203.0.113.7')->status());
        self::assertSame(200, $this->call('GET', 'public', null, [], '203.0.113.8')->status());
    }

    public function testTheLastResultsOfAllTablesCostAVisitorsRequestOneStatement(): void
    {
        $rounds = implode(', ', array_map(static fn (int $round): string => "('american', $round, '$round', NOW(), NOW()), ('mini', " . ($round + 20) . ", '" . ($round % 13) . "', NOW(), NOW())", range(1, 12)));
        $this->connection->execute("INSERT INTO room_roulette_rounds (table_key, round_no, result_number, thrown_at, settled_at) VALUES $rounds, ('french', 7, NULL, NULL, NULL)");

        self::assertSame(1, $this->statements(fn (): array => $this->room->feed()) - $this->statements(static fn () => null));
        $feed = $this->room->feed();
        // Each table's own last ten, newest first; a round without a number is no result.
        self::assertSame([range(12, 3), [], [], range(32, 23)], array_map(static fn (array $table): array => array_column($table['results'], 'round_no'), $feed['tables']));
        self::assertSame([['round_no' => 12, 'number' => '12', 'color' => 'red'], ['round_no' => 32, 'number' => '12', 'color' => RouletteGame::color('12', RouletteGame::wheel('mini'))]], [$feed['tables'][0]['results'][0], $feed['tables'][3]['results'][0]]);
    }

    public function testATransactionInsideAnotherIsUndoneWithIt(): void
    {
        try {
            $this->connection->transaction(function (): void {
                $this->users->changeCredits(1, 'roulette-room', 100, 0, 'a bet', PHP_INT_MAX);
                throw new \RuntimeException('the bets could not be stored');
            });
        } catch (\RuntimeException $error) {
            self::assertSame('the bets could not be stored', $error->getMessage());
        }

        self::assertSame(self::CREDITS, $this->credits(1));
        self::assertCount(1, $this->users->transactions(1, 10));
        self::assertFalse($this->connection->pdo->inTransaction());
    }
}
