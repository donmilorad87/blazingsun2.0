<?php

declare(strict_types=1);

namespace BlazingSun\Api\Tests\Unit;

use BlazingSun\Api\Chess\ChessRooms;
use BlazingSun\Api\Http\HttpException;
use PHPUnit\Framework\TestCase;

final class ChessRoomsTest extends TestCase
{
    private const int ANA = 1;
    private const int BOB = 2;
    private const int EVE = 3;

    private string $dir;

    private int $now = 1_000_000;

    /** The seat the random draw gives white. */
    private int $whiteSeat = 0;

    protected function setUp(): void
    {
        $this->dir = sys_get_temp_dir() . '/blazing-chess-test-' . bin2hex(random_bytes(6));
    }

    protected function tearDown(): void
    {
        array_map(unlink(...), glob($this->dir . '/*') ?: []);
        if (is_dir($this->dir)) {
            rmdir($this->dir);
        }
    }

    private function rooms(): ChessRooms
    {
        return new ChessRooms($this->dir, fn (): int => $this->now, fn (int $min, int $max): int => $this->whiteSeat, fn (): int => $this->now * 1000);
    }

    private function assertFails(int $status, callable $action): void
    {
        try {
            $action();
            self::fail("Expected an HttpException with status $status");
        } catch (HttpException $error) {
            self::assertSame($status, $error->getCode());
        }
    }

    /** @return array<string, mixed> Bob's view of a started game (Ana plays white) */
    private function start(): array
    {
        $this->rooms()->enter('Table', 'secret', true, self::ANA, 'Ana');

        return $this->rooms()->enter('Table', 'secret', false, self::BOB, 'Bob');
    }

    public function testTheGameStartsWhenTheSecondAccountJoinsWithThePassword(): void
    {
        $waiting = $this->rooms()->enter('Table', 'secret', true, self::ANA, 'Ana');
        self::assertNull($waiting['game']);
        self::assertSame([['name' => 'Ana', 'online' => true, 'colour' => null]], $waiting['players']);

        $this->assertFails(409, fn () => $this->rooms()->enter('Table', 'other', true, self::BOB, 'Bob'));
        $this->assertFails(404, fn () => $this->rooms()->enter('Nowhere', 'secret', false, self::BOB, 'Bob'));
        $this->assertFails(403, fn () => $this->rooms()->enter('Table', 'wrong', false, self::BOB, 'Bob'));
        $this->assertFails(403, fn () => $this->rooms()->state('Table', self::BOB));

        $bob = $this->rooms()->enter('Table', 'secret', false, self::BOB, 'Bob');
        self::assertSame(1, $bob['you']);
        self::assertSame('b', $bob['colour']);
        self::assertSame(['w', 'b'], array_column($bob['players'], 'colour'));
        self::assertSame('w', $bob['game']['turn']);
        self::assertSame([], $bob['game']['moves'], 'white moves first');
        self::assertCount(20, $this->rooms()->state('Table', self::ANA)['game']['moves']);
    }

    public function testColoursAreDrawnAtRandom(): void
    {
        $this->whiteSeat = 1;
        self::assertSame('w', $this->start()['colour']);
    }

    public function testOnlyTheTwoAccountsOfTheGameGetIn(): void
    {
        $this->start();
        $this->assertFails(403, fn () => $this->rooms()->enter('Table', 'secret', false, self::EVE, 'Eve'));
        $this->assertFails(403, fn () => $this->rooms()->state('Table', self::EVE));
        $this->assertFails(403, fn () => $this->rooms()->act('Table', self::EVE, 'resign'));
    }

    public function testPlayersMoveInTurnAndOnlyLegally(): void
    {
        $this->start();
        $joined = $this->rooms()->version('Table');
        $this->assertFails(409, fn () => $this->rooms()->act('Table', self::BOB, 'move', 'e7e5'));
        $this->assertFails(422, fn () => $this->rooms()->act('Table', self::ANA, 'move', 'e2e5'));
        $this->assertFails(422, fn () => $this->rooms()->act('Table', self::ANA, 'cheat'));
        self::assertSame($joined, $this->rooms()->version('Table'), 'a refused action is not a change');

        $ana = $this->rooms()->act('Table', self::ANA, 'move', 'e2e4');
        self::assertNotSame($joined, $this->rooms()->version('Table'));
        self::assertSame(['e4'], $ana['game']['san']);
        self::assertSame(['e2', 'e4'], $ana['game']['last']);
        self::assertSame([], $ana['game']['moves']);
        self::assertCount(20, $this->rooms()->state('Table', self::BOB)['game']['moves']);
    }

    public function testTheGameWaitsWhileAPlayerIsAwayAndGoesOnWhenTheyComeBack(): void
    {
        $this->start();
        $this->rooms()->act('Table', self::ANA, 'move', 'e2e4');
        $this->now += 11; // Bob stopped asking
        $ana = $this->rooms()->state('Table', self::ANA);
        self::assertTrue($ana['paused']);
        self::assertFalse($ana['players'][1]['online']);
        $this->assertFails(409, fn () => $this->rooms()->act('Table', self::ANA, 'resign'));

        $bob = $this->rooms()->enter('Table', 'secret', false, self::BOB, 'Bob');
        self::assertFalse($bob['paused']);
        self::assertSame(['e4'], $bob['game']['san'], 'the same game, not a new one');
        self::assertCount(20, $bob['game']['moves']);
    }

    public function testTooManyWrongPasswordsCloseTheDoorForAWhileButNotForThePlayers(): void
    {
        $this->start();
        for ($try = 0; $try < 10; $try++) {
            $this->assertFails(403, fn () => $this->rooms()->enter('Table', "guess $try", false, self::EVE, 'Eve'));
        }
        $this->assertFails(429, fn () => $this->rooms()->enter('Table', 'secret', false, self::EVE, 'Eve'));
        self::assertSame(1, $this->rooms()->enter('Table', 'secret', false, self::BOB, 'Bob')['you']);
    }

    public function testADrawIsOfferedAndAccepted(): void
    {
        $this->start();
        self::assertSame('w', $this->rooms()->act('Table', self::ANA, 'offer')['game']['offer']);
        $this->assertFails(409, fn () => $this->rooms()->act('Table', self::ANA, 'accept'));
        $this->rooms()->act('Table', self::BOB, 'decline');
        $this->rooms()->act('Table', self::ANA, 'offer');
        $drawn = $this->rooms()->act('Table', self::BOB, 'accept')['game'];
        self::assertSame(['agreement', null], [$drawn['status'], $drawn['winner']]);
    }

    public function testARematchSwapsTheColours(): void
    {
        $this->start();
        $this->assertFails(409, fn () => $this->rooms()->act('Table', self::BOB, 'rematch'));
        $over = $this->rooms()->act('Table', self::BOB, 'resign')['game'];
        self::assertSame(['resign', 'w'], [$over['status'], $over['winner']]);
        $this->assertFails(409, fn () => $this->rooms()->act('Table', self::ANA, 'move', 'e2e4'));

        $again = $this->rooms()->act('Table', self::ANA, 'rematch');
        self::assertSame('b', $again['colour']);
        self::assertSame([], $again['game']['san']);
        self::assertSame('w', $this->rooms()->state('Table', self::BOB)['colour']);
        self::assertSame(['b', 'w'], array_column($again['players'], 'colour'));
    }

    public function testARoomFileOfAnOlderFormatIsARoomThatIsOver(): void
    {
        $this->start();
        $path = $this->dir . '/' . hash('sha256', 'Table') . '.json';
        file_put_contents($path, json_encode([...json_decode((string) file_get_contents($path), true), 'format' => 0]));
        $this->assertFails(404, fn () => $this->rooms()->enter('Table', 'secret', false, self::BOB, 'Bob'));
        self::assertNull($this->rooms()->enter('Table', 'new', true, self::EVE, 'Eve')['game'], 'the name is free again');
    }

    public function testADeadRoomGivesItsNameBack(): void
    {
        $this->start();
        $this->now += 86_401;
        self::assertNull($this->rooms()->enter('Table', 'new', true, self::EVE, 'Eve')['game']);
    }

    /** @return array<string, mixed> Bob's view of a started game on a clock (Ana plays white) */
    private function startOnTheClock(int $minutes, int $increment, string $room = 'Table'): array
    {
        $this->rooms()->enter($room, 'secret', true, self::ANA, 'Ana', $minutes, $increment);

        return $this->rooms()->enter($room, 'secret', false, self::BOB, 'Bob');
    }

    public function testWithoutATimeControlThereIsNoClock(): void
    {
        self::assertNull($this->start()['clock']);
        $this->assertFails(422, fn () => $this->rooms()->act('Table', self::ANA, 'press'));
        $this->assertFails(422, fn () => $this->rooms()->enter('Other', 'secret', true, self::ANA, 'Ana', 7, 0));
        $this->assertFails(422, fn () => $this->rooms()->enter('Other', 'secret', true, self::ANA, 'Ana', 5, 31));
    }

    public function testAfterAMoveThePlayerPressesTheClockOnlyTheirOwnAndOnlyAfterTheirMove(): void
    {
        $this->rooms()->enter('Table', 'secret', true, self::ANA, 'Ana', 1, 2);
        self::assertSame(['base' => 60_000, 'inc' => 2000, 'left' => ['w' => 60_000, 'b' => 60_000], 'running' => null, 'press' => false], $this->rooms()->state('Table', self::ANA)['clock']);
        $bob = $this->rooms()->enter('Table', 'secret', false, self::BOB, 'Bob');
        self::assertSame('w', $bob['clock']['running']);
        $this->now += 10;
        self::assertSame(['w' => 50_000, 'b' => 60_000], $this->rooms()->state('Table', self::BOB)['clock']['left'], 'the server\'s time');

        $this->assertFails(409, fn () => $this->rooms()->act('Table', self::ANA, 'press'));
        $ana = $this->rooms()->act('Table', self::ANA, 'move', 'e2e4');
        self::assertTrue($ana['clock']['press']);
        self::assertSame('w', $ana['clock']['running'], 'her time runs until she presses');
        $this->assertFails(409, fn () => $this->rooms()->act('Table', self::BOB, 'move', 'e7e5'));
        $this->assertFails(409, fn () => $this->rooms()->act('Table', self::BOB, 'press'));
        $this->now += 5;
        $ana = $this->rooms()->act('Table', self::ANA, 'press');
        self::assertSame(['w' => 47_000, 'b' => 60_000], $ana['clock']['left'], 'with the increment');
        self::assertSame('b', $ana['clock']['running']);
        self::assertFalse($ana['clock']['press']);
        $this->assertFails(409, fn () => $this->rooms()->act('Table', self::ANA, 'press'));
        $this->assertFails(409, fn () => $this->rooms()->act('Table', self::BOB, 'press'));
        $this->rooms()->act('Table', self::BOB, 'move', 'e7e5');
        self::assertSame('w', $this->rooms()->act('Table', self::BOB, 'press')['clock']['running']);
    }

    public function testAFallenFlagLosesAndStopsTheClock(): void
    {
        $this->startOnTheClock(1, 0);
        $this->now += 61;
        $ana = $this->rooms()->state('Table', self::ANA);
        self::assertSame(['time', 'b'], [$ana['game']['status'], $ana['game']['winner']]);
        self::assertSame([['w' => 0, 'b' => 60_000], null], [$ana['clock']['left'], $ana['clock']['running']]);
        $this->assertFails(409, fn () => $this->rooms()->act('Table', self::ANA, 'move', 'e2e4'));

        $again = $this->rooms()->act('Table', self::BOB, 'rematch');
        self::assertSame(['w' => 60_000, 'b' => 60_000], $again['clock']['left'], 'a rematch has the full time again');
        self::assertSame('w', $again['clock']['running']);
    }

    public function testAGameOnTheClockDoesNotWaitForAnAbsentPlayerTheirTimeRunsOut(): void
    {
        $this->startOnTheClock(3, 0);
        $this->rooms()->act('Table', self::ANA, 'move', 'e2e4');
        $this->rooms()->act('Table', self::ANA, 'press');
        $this->now += 30; // Bob left
        self::assertFalse($this->rooms()->state('Table', self::ANA)['paused']);
        $this->now += 151;
        $game = $this->rooms()->state('Table', self::ANA)['game'];
        self::assertSame(['time', 'w'], [$game['status'], $game['winner']]);
    }

    public function testAResignationStopsTheClock(): void
    {
        $this->startOnTheClock(5, 0);
        $this->now += 3;
        $over = $this->rooms()->act('Table', self::ANA, 'resign');
        self::assertNull($over['clock']['running']);
        $this->now += 400;
        $ana = $this->rooms()->state('Table', self::ANA);
        self::assertSame(['w' => 297_000, 'b' => 300_000], $ana['clock']['left']);
        self::assertSame('resign', $ana['game']['status']);
    }

    public function testTheHallsChessTablesAreFixedRoomsEverybodySeesThePositionAndTheClocks(): void
    {
        self::assertSame('hall:5', ChessRooms::hallRoom(5));
        $this->assertFails(422, fn () => ChessRooms::hallRoom(ChessRooms::HALL_TABLES));
        // In a variable: PHPStan would otherwise take every later tables() call to be this all-null list.
        $empty = $this->rooms()->tables();
        self::assertSame(array_fill(0, ChessRooms::HALL_TABLES, null), $empty);

        $table = ChessRooms::hallRoom(2);
        $this->startOnTheClock(5, 3, $table);
        $this->rooms()->act($table, self::ANA, 'move', 'e2e4');
        $this->now += 2;
        $seen = $this->rooms()->tables()[2];
        self::assertNotNull($seen);
        self::assertSame([['name' => 'Ana', 'colour' => 'w'], ['name' => 'Bob', 'colour' => 'b']], $seen['players']);
        self::assertSame('P', $seen['board'][28], 'the pawn on e4');
        self::assertSame('.', $seen['board'][12], 'and none on e2');
        self::assertSame(['e2', 'e4'], $seen['last']);
        self::assertSame(['w' => 298_000, 'b' => 300_000], $seen['clock']['left']);
        self::assertSame('w', $seen['clock']['running']);
        self::assertStringNotContainsString('password', json_encode($seen, JSON_THROW_ON_ERROR));
        $this->assertFails(409, fn () => $this->rooms()->enter($table, 'mine', true, self::EVE, 'Eve'));
        $this->assertFails(403, fn () => $this->rooms()->enter($table, 'secret', false, self::EVE, 'Eve'));

        $this->now += 61; // both away for over a minute: the table is free for a new game
        self::assertNull($this->rooms()->tables()[2]);
        self::assertNull($this->rooms()->enter($table, 'new', true, self::EVE, 'Eve')['game']);
        // A room with a free name is not taken over that way.
        $this->rooms()->enter('Table', 'secret', true, self::ANA, 'Ana');
        $this->now += 3600;
        $this->assertFails(409, fn () => $this->rooms()->enter('Table', 'new', true, self::EVE, 'Eve'));
    }

    public function testOneAccountHoldsOneHallTableAtATimeSoNobodyTakesThemAll(): void
    {
        $this->rooms()->enter(ChessRooms::hallRoom(0), 'secret', true, self::EVE, 'Eve');
        $this->assertFails(409, fn () => $this->rooms()->enter(ChessRooms::hallRoom(1), 'secret', true, self::EVE, 'Eve'));
        self::assertNull($this->rooms()->tables()[1]);
        $this->rooms()->enter(ChessRooms::hallRoom(1), 'secret', true, self::ANA, 'Ana');

        $this->now += 61; // Eve left her table: she may sit down at another
        $this->rooms()->enter(ChessRooms::hallRoom(2), 'secret', true, self::EVE, 'Eve');
        self::assertNotNull($this->rooms()->tables()[2]);
    }
}
