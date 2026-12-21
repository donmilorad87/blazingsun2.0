<?php

declare(strict_types=1);

namespace BlazingSun\Api\Tests\Integration;

use BlazingSun\Api\Account\AccountMails;
use BlazingSun\Api\Account\Accounts;
use BlazingSun\Api\Application;
use BlazingSun\Api\Auth\ArraySession;
use BlazingSun\Api\Controllers\RouletteRoomController;
use BlazingSun\Api\Http\JsonResponse;
use BlazingSun\Api\Http\Request;
use BlazingSun\Api\Http\Router;
use BlazingSun\Api\Live\Hub;
use BlazingSun\Api\Mail\NoMailer;
use BlazingSun\Api\Models\LoginFailures;
use BlazingSun\Api\Models\RoomRouletteStore;
use BlazingSun\Api\Models\Users;
use BlazingSun\Api\Space\RoomClock;
use BlazingSun\Api\Space\RoomEvents;
use BlazingSun\Api\Space\RoomHall;
use BlazingSun\Api\Space\RoomRoulette;
use BlazingSun\Api\View\Templates;

/**
 * The Roulette Room's seats, positions and live events on the test database, wired as routes/api.php wires it:
 * the clock and the session are replaced, and what would go to the live hub is collected in $told.
 */
final class RoomHallTest extends DatabaseTestCase
{
    private int $nowMs;

    /** @var list<array<string, mixed>> the events told to the hall, in order */
    private array $told = [];

    private Users $users;
    private ArraySession $session;
    private Application $app;

    protected function setUp(): void
    {
        parent::setUp();
        $this->users = new Users($this->connection);
        foreach (['one' => 'a', 'two' => 'b'] as $name => $letter) {
            $this->users->create("player_$name", "$name@example.test", 'hash', str_repeat($letter, 64));
            $this->users->activate(str_repeat($letter, 64), 1000);
        }
        // 10 s into round 10 of the American table: bets are open.
        $this->nowMs = (RoomClock::EPOCH + 10 * RoomClock::CYCLE_SEC + 10) * 1000;
        $this->session = new ArraySession();
        $accounts = new Accounts($this->users, $this->session, new LoginFailures($this->connection), new AccountMails(new NoMailer(), new Templates(dirname(__DIR__, 2) . '/templates'), 'https://example.test'), fn (): int => intdiv($this->nowMs, 1000));
        $store = new RoomRouletteStore($this->connection);
        $tell = function (array $event): void {
            $this->told[] = $event;
        };
        $room = new RoomRoulette($store, $this->users, fn (): int => $this->nowMs, static fn (int $min, int $max): int => 0, $tell);
        $hall = new RoomHall($store, $this->session, fn (): int => $this->nowMs);
        $hub = new Hub('/nonexistent/hub.sock', static function (string $message): void {
        });
        $controller = new RouletteRoomController($accounts, $room, $hall, new LoginFailures($this->connection), $hub, $tell);
        $router = new Router();
        foreach (RouletteRoomController::ROUTES as [$method, $path, $action]) {
            $router->add($method, $path, [$controller, $action]);
        }
        $this->app = new Application($router, static function (string $message): void {
            self::fail($message);
        });
        $this->login(1);
    }

    /** Logs an account in with a session of its own (the hall remembers its moves in it). */
    private function login(int $userId): void
    {
        $this->session->data = ['user' => $userId, 'seen' => intdiv($this->nowMs, 1000)];
    }

    /**
     * @param array<string, mixed>|null $body
     * @param array<string, string> $headers
     */
    private function call(string $method, string $path, ?array $body = null, array $headers = []): JsonResponse
    {
        return $this->app->handle(new Request($method, "/api/roulette-room/$path", $headers, $body === null ? '' : json_encode($body, JSON_THROW_ON_ERROR)));
    }

    /** @return array<string, mixed> the event that was told at this place */
    private function told(int $index): array
    {
        return $this->told[$index] ?? self::fail("No event $index was told");
    }

    /** How many rows this connection has inserted, changed or deleted so far. */
    private function writes(): int
    {
        return (int) array_sum(array_column($this->connection->select("SHOW SESSION STATUS WHERE Variable_name IN ('Com_insert', 'Com_update', 'Com_delete', 'Com_replace')"), 'Value'));
    }

    /** @return array<string, mixed> */
    private function sit(string $table, int $seat, string $figure = 'male'): array
    {
        $response = $this->call('POST', 'sit', ['table' => $table, 'seat' => $seat, 'figure' => $figure]);
        self::assertSame(200, $response->status(), $response->body());

        return $response->payload();
    }

    /** @return list<array{table: string, seat: int, id: int}> the taken seats the state shows */
    private function seats(): array
    {
        $seats = [];
        foreach ($this->call('GET', 'state')->payload()['tables'] as $table) {
            foreach ($table['seats'] as $seat) {
                $seats[] = ['table' => $table['key'], 'seat' => $seat['seat'], 'id' => $seat['id']];
            }
        }

        return $seats;
    }

    public function testSittingTakesTheSeatAndTellsTheHall(): void
    {
        self::assertSame(['table' => 'french', 'seat' => 7, 'figure' => 'female', 'expires_in' => RoomHall::SEAT_TTL_SEC], $this->sit('french', 7, 'female'));
        self::assertSame([['e' => 'sit', 'table' => 'french', 'seat' => 7, 'id' => 1, 'nick' => 'player_one', 'figure' => 'female']], $this->told);

        $state = $this->call('GET', 'state')->payload();
        self::assertSame([['seat' => 7, 'id' => 1, 'username' => 'player_one', 'figure' => 'female']], $state['tables'][1]['seats']);
        self::assertSame(['table' => 'french', 'seat' => 7], $state['me']['seat']);
        self::assertSame(1, $state['me']['id']);
        self::assertSame(RoomHall::LIMITS, $state['hall']);

        // Sitting down again where one sits is no change: nothing is told twice.
        $this->sit('french', 7, 'female');
        self::assertCount(1, $this->told);
    }

    public function testASeatHasExactlyOneWinnerAndAnAccountOneSeat(): void
    {
        $this->sit('american', 0);
        // Another seat while sitting: stand up first.
        self::assertSame(409, $this->call('POST', 'sit', ['table' => 'french', 'seat' => 1, 'figure' => 'male'])->status());
        self::assertSame(409, $this->call('POST', 'sit', ['table' => 'american', 'seat' => 1, 'figure' => 'male'])->status());

        $this->login(2);
        $taken = $this->call('POST', 'sit', ['table' => 'american', 'seat' => 0, 'figure' => 'male']);
        self::assertSame(409, $taken->status());
        self::assertSame('This seat is taken.', $taken->payload()['error']);
        $this->sit('american', 1);

        self::assertSame([['table' => 'american', 'seat' => 0, 'id' => 1], ['table' => 'american', 'seat' => 1, 'id' => 2]], $this->seats());
        self::assertSame(['sit', 'sit'], array_column($this->told, 'e'), 'a refused seat tells nothing');
    }

    public function testTheSeatRaceIsDecidedByTheDatabase(): void
    {
        // What two requests at the same moment come down to: both passed every check, both insert.
        $store = new RoomRouletteStore($this->connection);
        $now = intdiv($this->nowMs, 1000);
        self::assertTrue($store->takeSeat('mini', 3, 1, 'male', $now, $now + 30));
        self::assertFalse($store->takeSeat('mini', 3, 2, 'male', $now, $now + 30));
        self::assertFalse($store->takeSeat('mini', 4, 1, 'male', $now, $now + 30), 'an account sits once');
        self::assertSame(1, (int) $this->connection->scalar('SELECT COUNT(*) FROM room_roulette_seats'));
    }

    public function testBadSeatsAreRefused(): void
    {
        $good = ['table' => 'american', 'seat' => 0, 'figure' => 'male'];
        self::assertSame(404, $this->call('POST', 'sit', ['table' => 'vegas'] + $good)->status());
        self::assertSame(404, $this->call('POST', 'sit', ['table' => ['american']] + $good)->status());
        foreach ([-1, 8, '0', 1.5, null] as $seat) {
            self::assertSame(422, $this->call('POST', 'sit', ['seat' => $seat] + $good)->status());
        }
        foreach (['astronaut', '', '<b>', null, 1] as $figure) {
            self::assertSame(422, $this->call('POST', 'sit', ['figure' => $figure] + $good)->status());
        }
        self::assertSame(403, $this->call('POST', 'sit', $good, ['Sec-Fetch-Site' => 'cross-site'])->status());
        self::assertSame(403, $this->call('POST', 'stand', [], ['Sec-Fetch-Site' => 'same-site'])->status());
        self::assertSame(403, $this->call('POST', 'move', ['x' => 0, 'z' => 0, 'dir' => 0], ['Sec-Fetch-Site' => 'cross-site'])->status());
        $this->session->data = [];
        self::assertSame(401, $this->call('POST', 'sit', $good)->status());
        self::assertSame(401, $this->call('POST', 'stand')->status());
        self::assertSame(401, $this->call('POST', 'move', ['x' => 0, 'z' => 0, 'dir' => 0])->status());
        self::assertSame(401, $this->call('GET', 'events')->status());
        self::assertSame([], $this->told);
        self::assertSame(0, (int) $this->connection->scalar('SELECT COUNT(*) FROM room_roulette_seats'));
    }

    public function testStandingUpFreesTheSeatAndTheBetsStayOnTheRound(): void
    {
        $this->sit('american', 2);
        $bet = ['type' => 'straight', 'key' => 'straight-0', 'tokens' => 1, 'multiplier' => 10, 'targets' => ['0']];
        self::assertSame(200, $this->call('POST', 'bets', ['table' => 'american', 'bets' => [$bet]])->status());
        $this->told = [];

        self::assertSame(['ok' => true], $this->call('POST', 'stand')->payload());
        self::assertSame([['e' => 'stand', 'table' => 'american', 'seat' => 2, 'id' => 1]], $this->told);
        self::assertSame([], $this->seats());
        self::assertSame(['ok' => true], $this->call('POST', 'stand')->payload(), 'standing twice is fine');
        self::assertCount(1, $this->told);

        // Without a seat no bet is taken (or taken back); the one that was placed is settled with its round.
        self::assertSame(403, $this->call('POST', 'bets', ['table' => 'american', 'bets' => [$bet]])->status());
        self::assertSame(403, $this->call('POST', 'bets/clear', ['table' => 'american'])->status());
        $this->nowMs += 120_000;
        $result = $this->call('GET', 'result?table=american&round=10')->payload();
        self::assertSame(['0', 360, 1000 - 10 + 360], [$result['number'], $result['won'], $result['credits']]);

        // The freed seat can be taken by somebody else.
        $this->login(2);
        $this->sit('american', 2);
    }

    public function testASeatWithAnotherAccountsChipsStaysTheirsUntilTheRoundIsSettled(): void
    {
        $this->sit('american', 2);
        $bet = ['type' => 'straight', 'key' => 'straight-0', 'tokens' => 1, 'multiplier' => 10, 'targets' => ['0']];
        self::assertSame(200, $this->call('POST', 'bets', ['table' => 'american', 'bets' => [$bet]])->status());
        $this->call('POST', 'stand');

        $this->login(2);
        $held = $this->call('POST', 'sit', ['table' => 'american', 'seat' => 2, 'figure' => 'male']);
        self::assertSame(409, $held->status());
        self::assertSame("This seat holds another player's chips until their round is settled.", $held->payload()['error']);
        self::assertSame([], $this->seats(), 'the refused seat was not kept');
        self::assertSame([], array_filter($this->told, static fn (array $event): bool => $event['e'] === 'sit' && $event['id'] === 2));
        // The seats beside it and the same seat of another table are free; the chips' owner may sit there again.
        $this->sit('american', 3);
        $this->call('POST', 'stand');
        $this->sit('french', 2);
        $this->call('POST', 'stand');
        $this->login(1);
        $this->sit('american', 2);
        $this->call('POST', 'stand');

        // Once the ball was thrown, sitting down settles the round first: the seat is free again.
        $this->nowMs += 120_000;
        $this->login(2);
        $this->sit('american', 2);
        self::assertSame(1, (int) $this->connection->scalar('SELECT COUNT(*) FROM room_roulette_rounds WHERE settled_at IS NOT NULL'));
    }

    public function testASeatExpiresThirtySecondsAfterItsLastHeartbeat(): void
    {
        $this->sit('american', 0);
        $this->nowMs += (RoomHall::SEAT_TTL_SEC - 1) * 1000;
        self::assertCount(1, $this->seats());
        $this->nowMs += 1000;
        self::assertSame([], $this->seats(), 'nobody renewed it');
        self::assertNull($this->call('GET', 'state')->payload()['me']['seat']);
        self::assertSame(403, $this->call('POST', 'bets/clear', ['table' => 'american'])->status());

        // Somebody else takes it; its last owner can sit down elsewhere.
        $this->login(2);
        $this->sit('american', 0);
        $this->login(1);
        $this->sit('american', 1);
        self::assertSame([['table' => 'american', 'seat' => 0, 'id' => 2], ['table' => 'american', 'seat' => 1, 'id' => 1]], $this->seats());
    }

    public function testMovingKeepsTheSeatWithOneWriteEveryTenSeconds(): void
    {
        $this->sit('american', 0);
        $expires = fn (): int => (int) $this->connection->scalar('SELECT expires_at FROM room_roulette_seats WHERE user_id = 1');
        $first = $expires();
        $move = ['x' => 1, 'z' => 2, 'dir' => 0];

        $this->nowMs += (RoomHall::RENEW_SEC - 1) * 1000;
        self::assertSame(['ok' => true, 'seated' => true], $this->call('POST', 'move', $move)->payload());
        self::assertSame($first, $expires(), 'not written at every move');

        // A heartbeat every 5 s keeps the seat for as long as it comes.
        for ($beat = 0; $beat < 20; $beat++) {
            $this->nowMs += RoomHall::HEARTBEAT_SEC * 1000;
            self::assertSame(['ok' => true, 'seated' => true], $this->call('POST', 'move', $move)->payload());
        }
        self::assertGreaterThan($first + 90, $expires());
        self::assertCount(1, $this->seats());

        // Silence for longer than the seat lives: it is gone, and the next move says so.
        $this->nowMs += (RoomHall::SEAT_TTL_SEC + 1) * 1000;
        self::assertSame(['ok' => true, 'seated' => false], $this->call('POST', 'move', $move)->payload());
        self::assertSame([], $this->seats());
    }

    public function testASeatTakenInAnEarlierSessionIsKeptByTheNextOne(): void
    {
        $this->sit('american', 0);
        $this->nowMs += 20_000;
        $this->login(1); // a new session: it remembers nothing of the seat
        self::assertSame(['ok' => true, 'seated' => true], $this->call('POST', 'move', ['x' => 0, 'z' => 0, 'dir' => 0])->payload());
        $this->nowMs += 20_000;
        self::assertCount(1, $this->seats());
    }

    public function testAMoveIsCheckedAndPassedOnWithoutBeingStored(): void
    {
        $this->users->rename(2, "evil\n\ndata: {\"e\":\"result\"}\r\n");
        $this->login(2);
        // The first move of a session looks once whether its account sits somewhere; no move after it writes anything.
        self::assertSame(200, $this->call('POST', 'move', ['x' => 0, 'z' => 13, 'dir' => 0])->status());
        $this->told = [];
        $writes = $this->writes();

        $this->nowMs += 1000; // time enough to have run there
        self::assertSame(['ok' => true, 'seated' => false], $this->call('POST', 'move', ['x' => -5.987, 'z' => 15.5, 'dir' => 3.14159, 'figure' => 'female', 'pose' => 'crouch'])->payload());
        self::assertSame([['e' => 'pos', 'id' => 2, 'nick' => "evil\n\ndata: {\"e\":\"result\"}\r\n", 'figure' => 'female', 'pose' => 'crouch', 'x' => -5.99, 'z' => 15.5, 'dir' => 3.14]], $this->told);
        self::assertSame($writes, $this->writes(), 'a move writes nothing to the database');
        $this->sit('mini', 0);
        self::assertGreaterThan($writes, $this->writes(), 'sitting down does');

        // What goes to the hub, and from there into every page's stream, is one line whatever the name is.
        $line = RoomEvents::line($this->told[0]);
        self::assertStringNotContainsString("\n", $line);
        self::assertStringNotContainsString("\r", $line);
        self::assertSame($this->told[0], json_decode($line, true));
        self::assertSame("data: $line\n\n", RoomEvents::relay("data: $line\n"));
    }

    public function testBadCoordinatesAreRefused(): void
    {
        $good = ['x' => 0, 'z' => 0, 'dir' => 0];
        $bad = [
            ['x' => RoomHall::MAX_X + 0.01], ['x' => RoomHall::MIN_X - 0.01], ['z' => RoomHall::MAX_Z + 0.01], ['z' => RoomHall::MIN_Z - 0.01],
            ['x' => '1'], ['x' => null], ['x' => [1]], ['x' => true], ['z' => 'NaN'], ['x' => 1e308], ['dir' => 4], ['dir' => -4], ['dir' => 'north'],
            ['figure' => 'astronaut'], ['figure' => 1], ['pose' => 'fly'], ['pose' => 3], ['pose' => ''],['pose' => ['jump']],
        ];
        foreach ($bad as $change) {
            $this->nowMs += 1000;
            self::assertSame(422, $this->call('POST', 'move', $change + $good)->status(), json_encode($change, JSON_THROW_ON_ERROR));
        }
        self::assertSame(422, $this->call('POST', 'move', ['x' => 0, 'z' => 0])->status(), 'dir is missing');
        self::assertSame([], $this->told);

        $this->nowMs += 1000;
        self::assertSame(200, $this->call('POST', 'move', ['x' => RoomHall::MAX_X, 'z' => RoomHall::MIN_Z, 'dir' => -3.1416])->status(), 'the walls themselves are inside');
        self::assertSame('male', $this->told(0)['figure'], 'the figure when none is sent');
        self::assertSame('stand', $this->told(0)['pose'], 'the pose when none is sent');
        foreach (RoomHall::POSES as $index => $pose) {
            $this->nowMs += 1000;
            self::assertSame(200, $this->call('POST', 'move', ['x' => RoomHall::MAX_X, 'z' => RoomHall::MIN_Z, 'dir' => 0, 'pose' => $pose])->status());
            self::assertSame($pose, $this->told($index + 1)['pose']);
        }
        // 'sit': on a chair of the game room's tables (the stools' seats are the server's own).
        self::assertSame(['stand', 'run', 'crouch', 'jump', 'crawl', 'sit'], RoomHall::POSES, 'as src/room/roomWalk.js (POSES) has them');
    }

    public function testAPositionIsOnTheFloorOfOneOfTheRooms(): void
    {
        // In every room (the lobby and the game room too), and on the line of a door between two: walked to through the doors.
        foreach ([[0, 0], [0, -16], [0, -40], [22, -42], [30, -40], [45.9, -55.9], [34, 2], [22, -4], [34, 16], [22, 31], [40, 30], [0, 40], [-21.9, 45.9]] as [$x, $z]) {
            $this->walkTo((float) $x, (float) $z);
            self::assertSame([(float) $x, (float) $z], $this->at(), "$x, $z");
        }
        $this->told = array_slice($this->told, -13);
        // Off every room's floor: west of them, north of the tombola room, south of the card room.
        foreach ([[-23, 0], [0, -57], [0, 47], [47, 0]] as [$x, $z]) {
            $this->nowMs += 1000;
            self::assertSame(422, $this->call('POST', 'move', ['x' => $x, 'z' => $z, 'dir' => 0])->status(), "$x, $z");
        }
        self::assertCount(13, $this->told, 'nothing off the floor is told');
        self::assertSame(RoomHall::ROOMS, RoomHall::LIMITS['rooms']);
    }

    public function testTheDuctIsFloorOnlyForAFigureThatCrawls(): void
    {
        // Upright (in any pose but crawling) the duct is no floor, whatever the move says.
        foreach (['stand', 'run', 'crouch', 'jump'] as $pose) {
            $this->nowMs += 1000;
            self::assertSame(422, $this->call('POST', 'move', ['x' => -30, 'z' => 31, 'dir' => 0, 'pose' => $pose])->status(), $pose);
        }
        self::assertCount(0, $this->told, 'nothing is told of a move into the duct upright');
        // Crawling, it is (through the grille); and so is the secret room behind it, in any pose. Beside the duct is still no floor.
        $this->walkTo(-30, 31, 'crawl');
        $this->walkTo(-50, 31, 'stand');
        foreach ([[-30, 33], [-30, 29], [-55, 31]] as [$x, $z]) {
            $this->nowMs += 1000;
            self::assertSame(422, $this->call('POST', 'move', ['x' => $x, 'z' => $z, 'dir' => 0, 'pose' => 'crawl'])->status(), "$x, $z");
        }
        // A leap cut short that would end in the duct upright stays where it was.
        $this->walkTo(-21, 31, 'crawl');
        $this->nowMs += 1000;
        self::assertSame(200, $this->call('POST', 'move', ['x' => -50, 'z' => 31, 'dir' => 0])->status());
        self::assertSame([-21.0, 31.0], $this->at(), 'cut short in the duct, upright: not moved');
    }

    public function testAMoveGoesNoFurtherThanARunCarriesInTheTimeSinceTheLast(): void
    {
        self::assertSame(200, $this->call('POST', 'move', ['x' => 0, 'z' => 13, 'dir' => 0])->status());
        self::assertSame([0.0, 13.0], $this->at(), 'the first move of a session, at the entrance, is taken where it is');

        // A run of a fifth of a second is taken whole.
        $this->nowMs += 200;
        $this->call('POST', 'move', ['x' => 1.3, 'z' => 13, 'dir' => 0, 'pose' => 'run']);
        self::assertSame([1.3, 13.0], $this->at());

        // A leap across the hall in a fifth of a second is cut to what a run (with some slack) carries, towards it.
        $this->nowMs += 200;
        $this->call('POST', 'move', ['x' => 1.3, 'z' => -10, 'dir' => 0, 'pose' => 'run']);
        [$x, $z] = $this->at();
        self::assertSame(1.3, $x);
        self::assertEqualsWithDelta(13 - RoomHall::MAX_PACE * 0.2 - RoomHall::PACE_SLACK, $z, 0.011);

        // It gets there as fast as a run does, and no faster.
        for ($step = 0; $step < 20; $step++) {
            $this->nowMs += 250;
            $this->call('POST', 'move', ['x' => 1.3, 'z' => -10, 'dir' => 0]);
        }
        self::assertSame([1.3, -10.0], $this->at());

        // A refused move is not where one is: the next is measured from the last one taken, and a pause of more than a
        // second carries no further than a second's run.
        $this->nowMs += 1000;
        self::assertSame(422, $this->call('POST', 'move', ['x' => 999, 'z' => -10, 'dir' => 0])->status());
        $this->nowMs += 100;
        $this->call('POST', 'move', ['x' => -20, 'z' => -10, 'dir' => 0]);
        self::assertEqualsWithDelta(1.3 - RoomHall::MAX_PACE - RoomHall::PACE_SLACK, $this->at()[0], 0.011);
        self::assertGreaterThan(6.4, RoomHall::MAX_PACE, 'a run (2 × 3.2 m/s) is never cut');
    }

    public function testStandingStillSavesNoWayForALeap(): void
    {
        $this->call('POST', 'move', ['x' => 0, 'z' => 13, 'dir' => 0]);
        $this->nowMs += 3000;
        $this->call('POST', 'move', ['x' => 0, 'z' => -10, 'dir' => 0]);
        self::assertEqualsWithDelta([0.0, 13 - RoomHall::MAX_PACE - RoomHall::PACE_SLACK], $this->at(), 0.011);
    }

    public function testAMoveCrossesAWallOnlyThroughADoor(): void
    {
        $this->walkTo(-10, 13);
        // Straight through the wall into the card room: no; it goes the way round, through the door.
        $this->nowMs += 1000;
        $this->call('POST', 'move', ['x' => -10, 'z' => 17, 'dir' => 0]);
        self::assertEqualsWithDelta([-1.86, 15.44], $this->at(), 0.011, "a second's run towards the door (0, 16)");
        // The way round is 10.44 m to the door and 10.05 m on: two more seconds' runs.
        self::assertSame(2, $this->walkTo(-10, 17));
        // Onto the wall's own line is not into the wall either.
        $this->walkTo(-10, 15);
        $this->nowMs += 1000;
        $this->call('POST', 'move', ['x' => -10, 'z' => 16, 'dir' => 0]);
        self::assertSame([-10.0, 15.0], $this->at());
    }

    public function testTheSecretRoomIsReachedOnlyByCrawlingThroughTheDuct(): void
    {
        $this->call('POST', 'move', ['x' => 0, 'z' => 19, 'dir' => 0]); // the card room's view button
        for ($second = 0; $second < 30; $second++) {
            $this->nowMs += 1000;
            $this->call('POST', 'move', ['x' => -50, 'z' => 31, 'dir' => 0]);
            self::assertGreaterThan(-22, $this->at()[0], 'upright, never in the duct or behind it');
        }
        $this->walkTo(-50, 31, 'crawl');
    }

    public function testAFirstMoveIsAtTheEntranceOrAViewButtonsSpotAndTheButtonsLeap(): void
    {
        // Elsewhere, a session's first move is walked from the entrance (0, 13), however long it was silent.
        $this->call('POST', 'move', ['x' => -50, 'z' => 31, 'dir' => 0, 'pose' => 'crawl']);
        [$x, $z] = $this->at();
        self::assertLessThanOrEqual(RoomHall::MAX_PACE + RoomHall::PACE_SLACK + 0.01, hypot($x, $z - 13));
        // The entrance (anywhere along it), the rooms' entries and the tables' fronts (src/room/roomData.js ENTRIES,
        // RoomPlayer.js ENTRANCE and FRONT): taken where they are, first or by a leap from anywhere.
        $spots = [[-2.75, 13], [0, -19], [25, 31], [0, 19], [34, -19], [25, -4], [-8, -3.05], [8, -3.05], [-8, 8.95], [8, 8.95]];
        foreach ($spots as [$x, $z]) {
            $this->login(1);
            $this->nowMs += 1000;
            $this->call('POST', 'move', ['x' => $x, 'z' => $z, 'dir' => 0]);
            self::assertSame([(float) $x, (float) $z], $this->at(), "first at $x, $z");
        }
        foreach ([...$spots, ...$spots] as [$x, $z]) {
            $this->nowMs += 200;
            $this->call('POST', 'move', ['x' => $x, 'z' => $z, 'dir' => 0]);
            self::assertSame([(float) $x, (float) $z], $this->at(), "leapt to $x, $z");
        }
        // Beside a spot is not one: walked to, a fifth of a second's run from the last.
        $this->nowMs += 200;
        $this->call('POST', 'move', ['x' => 34, 'z' => -20, 'dir' => 0]);
        [$x, $z] = $this->at();
        self::assertEqualsWithDelta(RoomHall::MAX_PACE * 0.2 + RoomHall::PACE_SLACK, hypot($x - 8, $z - 8.95), 0.011);
    }

    /** @return array{0: float, 1: float} where the last event told put the figure */
    private function at(): array
    {
        $event = $this->told[count($this->told) - 1] ?? self::fail('Nothing was told');

        return [$event['x'], $event['z']];
    }

    /**
     * Moves towards x, z once a second until the hall has the figure there (a page that walks, as the server lets it).
     *
     * @return int the moves it took
     */
    private function walkTo(float $x, float $z, string $pose = 'stand'): int
    {
        for ($second = 1; $second <= 40; $second++) {
            $this->nowMs += 1000;
            $response = $this->call('POST', 'move', ['x' => $x, 'z' => $z, 'dir' => 0, 'pose' => $pose]);
            self::assertSame(200, $response->status(), $response->body());
            if ($this->at() === [$x, $z]) {
                return $second;
            }
        }
        self::fail("Never got to $x, $z: stuck at " . json_encode($this->at()));
    }

    public function testMovesAreLimitedPerSecondWithoutTheDatabase(): void
    {
        $move = ['x' => 0, 'z' => 0, 'dir' => 0];
        $failures = (int) $this->connection->scalar('SELECT COUNT(*) FROM login_failures');
        for ($sent = 0; $sent < RoomHall::MOVES_PER_SEC; $sent++) {
            $this->nowMs += 10;
            self::assertSame(200, $this->call('POST', 'move', $move)->status());
        }
        $limited = $this->call('POST', 'move', $move);
        self::assertSame(429, $limited->status());
        self::assertCount(RoomHall::MOVES_PER_SEC, $this->told, 'a refused move is not passed on');
        self::assertSame($failures, (int) $this->connection->scalar('SELECT COUNT(*) FROM login_failures'), 'counted in the session, not in the database');

        // A refused or a bad move counts too; the next second starts anew.
        $this->nowMs += 1000;
        for ($sent = 0; $sent < RoomHall::MOVES_PER_SEC; $sent++) {
            self::assertSame(422, $this->call('POST', 'move', ['x' => 999] + $move)->status());
        }
        self::assertSame(429, $this->call('POST', 'move', $move)->status());
        $this->nowMs += 1000;
        self::assertSame(200, $this->call('POST', 'move', $move)->status());
    }

    public function testSittingAndStandingAreLimitedWithTheBets(): void
    {
        for ($request = 0; $request < RouletteRoomController::MAX_WRITES; $request++) {
            self::assertSame(200, $this->call('POST', $request % 2 === 0 ? 'sit' : 'stand', ['table' => 'mini', 'seat' => 0, 'figure' => 'male'])->status());
        }
        self::assertSame(429, $this->call('POST', 'sit', ['table' => 'mini', 'seat' => 0, 'figure' => 'male'])->status());
        self::assertSame(429, $this->call('POST', 'stand')->status());
    }

    public function testBetsAndResultsAreToldWithoutAnyBalance(): void
    {
        $this->sit('american', 5);
        $this->told = [];
        $bets = [
            ['type' => 'straight', 'key' => 'straight-0', 'tokens' => 2, 'multiplier' => 10, 'targets' => ['0']],
            ['type' => 'color', 'key' => 'color-red', 'tokens' => 1, 'multiplier' => 5, 'value' => 'red'],
        ];
        self::assertSame(200, $this->call('POST', 'bets', ['table' => 'american', 'bets' => $bets])->status());
        self::assertCount(1, $this->told);
        $event = $this->told(0);
        self::assertSame(['e' => 'bets', 'table' => 'american', 'seat' => 5, 'id' => 1, 'round_no' => 10], array_slice($event, 0, 5, true));
        self::assertSame(['type' => 'straight', 'value' => null, 'targets' => ['0'], 'tokens' => 2, 'chip' => 10], $event['bets'][0]);
        self::assertSame(['color', 'red', 1, 5], [$event['bets'][1]['type'], $event['bets'][1]['value'], $event['bets'][1]['tokens'], $event['bets'][1]['chip']]);
        self::assertSame(['e', 'table', 'seat', 'id', 'round_no', 'bets'], array_keys($event), 'no credits, no stake');

        // A refused bet tells nothing.
        self::assertSame(400, $this->call('POST', 'bets', ['table' => 'american', 'bets' => [['type' => 'straight', 'key' => 'x', 'tokens' => 1, 'multiplier' => 10, 'targets' => ['99']]]])->status());
        self::assertCount(1, $this->told);

        self::assertSame(200, $this->call('POST', 'bets/clear', ['table' => 'american'])->status());
        self::assertSame(['e' => 'clear', 'table' => 'american', 'seat' => 5, 'id' => 1, 'round_no' => 10], $this->told(1));
        self::assertSame(200, $this->call('POST', 'bets/clear', ['table' => 'american'])->status());
        self::assertCount(2, $this->told, 'nothing to clear, nothing to tell');

        // The result is told once, by whoever draws it.
        $this->nowMs += 120_000;
        $this->told = [];
        self::assertSame(200, $this->call('GET', 'result?table=american&round=10')->status());
        self::assertSame('0', $this->call('GET', 'result?round=10&table=american')->payload()['number']);
        self::assertSame([['e' => 'result', 'table' => 'american', 'round_no' => 10, 'number' => '0', 'color' => 'green']], $this->told);
    }

    public function testManyBetsAreToldInMessagesTheHubTakes(): void
    {
        /** @var list<array{type: string, value: string|null, targets: list<string>, tokens: int, chip: int}> $bets */
        $bets = [];
        for ($number = 1; $number <= 36; $number++) {
            $bets[] = ['type' => 'straight', 'value' => null, 'targets' => [(string) $number], 'tokens' => 1, 'chip' => 1];
            $bets[] = ['type' => 'line', 'value' => null, 'targets' => ['31', '32', '33', '34', '35', '36'], 'tokens' => 16, 'chip' => 500];
        }
        $events = RoomEvents::bets('triple-zero', 7, 1_000_000_000, 999_999, $bets);
        self::assertGreaterThan(1, count($events));
        self::assertSame($bets, array_merge(...array_column($events, 'bets')), 'every bet, once, in order');
        foreach ($events as $event) {
            self::assertLessThanOrEqual(Hub::MAX_MESSAGE_BYTES, strlen(RoomEvents::line($event)));
        }
        self::assertSame([], RoomEvents::bets('mini', 0, 1, 1, []));
    }

    public function testOnlyEventsOfTheHallReachAPage(): void
    {
        self::assertSame("data: {\"e\":\"stand\"}\n\n", RoomEvents::relay("data: {\"e\":\"stand\"}\n"));
        self::assertSame('', RoomEvents::relay("\n"), 'the empty line that ends an event');
        self::assertSame(": ping\n\n", RoomEvents::relay(": ping\n"));
        self::assertSame(": ping\n\n", RoomEvents::relay("data: changed\n"), 'not an event of the hall');
        self::assertSame(": ping\n\n", RoomEvents::relay("event: closed\n"));
    }

    public function testALogoutEndsTheAccountsStreamsAndReachesNoPage(): void
    {
        $line = 'data: ' . RoomEvents::line(RoomEvents::logout(7)) . "\n";
        self::assertTrue(RoomEvents::endsStreamOf($line, 7));
        self::assertFalse(RoomEvents::endsStreamOf($line, 8), 'another account goes on listening');
        self::assertFalse(RoomEvents::endsStreamOf('data: ' . RoomEvents::line(['e' => 'stand', 'table' => 'mini', 'seat' => 0, 'id' => 7]) . "\n", 7));
        self::assertFalse(RoomEvents::endsStreamOf(": ping\n", 7));
        self::assertSame(": ping\n\n", RoomEvents::relay($line), 'nobody else hears who logged out');
    }

    public function testWithoutTheLiveHubTheStreamIsRefused(): void
    {
        $refused = $this->call('GET', 'events');
        self::assertSame(503, $refused->status());
        self::assertSame('The live hub is not running.', $refused->payload()['error']);
    }
}
