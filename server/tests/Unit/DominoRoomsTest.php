<?php

declare(strict_types=1);

namespace BlazingSun\Api\Tests\Unit;

use BlazingSun\Api\Dominoes\DominoRooms;
use BlazingSun\Api\Http\HttpException;
use PHPUnit\Framework\TestCase;

final class DominoRoomsTest extends TestCase
{
    private const int ANA = 1;
    private const int BOB = 2;
    private const int EVE = 3;

    private string $dir;

    private int $now = 1_000_000;

    protected function setUp(): void
    {
        $this->dir = sys_get_temp_dir() . '/blazing-dominoes-test-' . bin2hex(random_bytes(6));
    }

    protected function tearDown(): void
    {
        array_map(unlink(...), glob($this->dir . '/*') ?: []);
        if (is_dir($this->dir)) {
            rmdir($this->dir);
        }
    }

    private function rooms(): DominoRooms
    {
        return new DominoRooms($this->dir, fn (): int => $this->now, random_int(...));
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

    /** @return array<string, mixed> Bob's view of a started game */
    private function start(): array
    {
        $this->rooms()->enter('Table', 'secret', 6, self::ANA, 'Ana');

        return $this->rooms()->enter('Table', 'secret', null, self::BOB, 'Bob');
    }

    public function testTheGameStartsWhenTheSecondAccountJoinsWithThePassword(): void
    {
        $waiting = $this->rooms()->enter('Table', 'secret', 6, self::ANA, 'Ana');
        self::assertNull($waiting['round']);
        self::assertSame([['name' => 'Ana', 'online' => true]], $waiting['players']);

        $this->assertFails(409, fn () => $this->rooms()->enter('Table', 'other', 6, self::BOB, 'Bob'));
        $this->assertFails(404, fn () => $this->rooms()->enter('Nowhere', 'secret', null, self::BOB, 'Bob'));
        $this->assertFails(403, fn () => $this->rooms()->enter('Table', 'wrong', null, self::BOB, 'Bob'));
        $this->assertFails(403, fn () => $this->rooms()->state('Table', self::BOB));
        $this->assertFails(422, fn () => $this->rooms()->enter('Big', 'secret', 17, self::ANA, 'Ana'));

        $bob = $this->rooms()->enter('Table', 'secret', null, self::BOB, 'Bob');
        self::assertSame(1, $bob['you']);
        self::assertCount(10, $bob['round']['hand']);
        self::assertSame(10, $bob['round']['opponent']);
        self::assertNull($bob['round']['opponentHand']);
        self::assertSame(8, $bob['round']['pile']);
    }

    public function testTheVersionChangesWhenAPlayerDoesSomethingNotWhenTheyLook(): void
    {
        self::assertSame('', $this->rooms()->version('Table'));
        $this->rooms()->enter('Table', 'secret', 6, self::ANA, 'Ana');
        $created = $this->rooms()->version('Table');
        self::assertNotSame('', $created);
        $bob = $this->rooms()->enter('Table', 'secret', null, self::BOB, 'Bob');
        $joined = $this->rooms()->version('Table');
        self::assertNotSame($created, $joined);

        $this->rooms()->state('Table', self::ANA);
        $this->rooms()->state('Table', self::BOB);
        self::assertSame($joined, $this->rooms()->version('Table'), 'looking is not a change');
        $this->assertFails(403, fn () => $this->rooms()->act('Table', self::EVE, 'draw'));
        self::assertSame($joined, $this->rooms()->version('Table'), 'a refused action is not a change');

        $opener = $bob['round']['turn'] === $bob['you'] ? self::BOB : self::ANA;
        $move = $this->rooms()->state('Table', $opener)['round']['moves'][0];
        $this->rooms()->act('Table', $opener, 'play', $move['tile'], [10, 5, 0]);
        self::assertNotSame($joined, $this->rooms()->version('Table'));
    }

    public function testOnlyTheTwoAccountsOfTheGameGetIn(): void
    {
        $this->start();
        $this->assertFails(403, fn () => $this->rooms()->enter('Table', 'secret', null, self::EVE, 'Eve'));
        $this->assertFails(403, fn () => $this->rooms()->state('Table', self::EVE));
        $this->assertFails(403, fn () => $this->rooms()->act('Table', self::EVE, 'draw'));
    }

    public function testTheGameWaitsWhileAPlayerIsAwayAndGoesOnWhenTheyComeBack(): void
    {
        $this->start();
        $this->now += 11; // Bob stopped asking
        $ana = $this->rooms()->state('Table', self::ANA);
        self::assertTrue($ana['paused']);
        self::assertFalse($ana['players'][1]['online']);
        self::assertSame([], $ana['round']['moves']);
        $this->assertFails(409, fn () => $this->rooms()->act('Table', self::ANA, 'draw'));

        $this->assertFails(403, fn () => $this->rooms()->enter('Table', 'wrong', null, self::BOB, 'Bob'));
        $bob = $this->rooms()->enter('Table', 'secret', null, self::BOB, 'Bob');
        self::assertFalse($bob['paused']);
        self::assertCount(10, $bob['round']['hand'], 'the same game, not a new deal');
        self::assertFalse($this->rooms()->state('Table', self::ANA)['paused']);
    }

    public function testPlayersTakeTurnsAndSeeOnlyTheirOwnTiles(): void
    {
        $views = [self::ANA => null, self::BOB => $this->start()];
        $views[self::ANA] = $this->rooms()->state('Table', self::ANA);
        $opener = $views[self::ANA]['round']['turn'] === 0 ? self::ANA : self::BOB;
        $other = $opener === self::ANA ? self::BOB : self::ANA;
        $move = $views[$opener]['round']['moves'][0];
        self::assertSame([], $views[$other]['round']['moves']);

        $after = $this->rooms()->act('Table', $opener, 'play', $move['tile'], [10, 5, 0]);
        self::assertSame([['tile' => $move['tile'], 'x' => 10, 'y' => 5, 'dir' => 0]], $after['round']['table']);
        self::assertSame([36, 18], [$after['round']['cols'], $after['round']['rows']]);
        self::assertCount(9, $after['round']['hand']);
        self::assertSame(9, $this->rooms()->state('Table', $other)['round']['opponent']);
        $this->assertFails(409, fn () => $this->rooms()->act('Table', $opener, 'next'));
        $this->assertFails(422, fn () => $this->rooms()->act('Table', $other, 'cheat'));
    }

    public function testTooManyWrongPasswordsCloseTheDoorForAWhileButNotForThePlayers(): void
    {
        $this->start();
        for ($try = 0; $try < 10; $try++) {
            $this->assertFails(403, fn () => $this->rooms()->enter('Table', "guess $try", null, self::EVE, 'Eve'));
        }
        $this->assertFails(429, fn () => $this->rooms()->enter('Table', 'secret', null, self::EVE, 'Eve'));
        self::assertSame(1, $this->rooms()->enter('Table', 'secret', null, self::BOB, 'Bob')['you']);
    }

    /** Puts the game of the room "Table" into a state the test needs. */
    private function rewrite(callable $change): void
    {
        $path = $this->dir . '/' . hash('sha256', 'Table') . '.json';
        file_put_contents($path, json_encode($change(json_decode((string) file_get_contents($path), true))));
    }

    /**
     * Ana (who is to play) holds only the 4–6, which fits the 3–4 on the table; Bob holds $bobs.
     *
     * @param list<array{0: int, 1: int}> $bobs
     */
    private function lastMove(array $bobs): callable
    {
        return static function (array $room) use ($bobs): array {
            $room['round'] = [
                ...$room['round'],
                'hands' => [[[4, 6]], $bobs],
                'table' => [['tile' => [3, 4], 'x' => 10, 'y' => 5, 'dir' => 0]],
                'ends' => [['value' => 3, 'x' => 10, 'y' => 5, 'dx' => -1, 'dy' => 0, 'sx' => 0, 'sy' => 0, 'run' => 1], ['value' => 4, 'x' => 11, 'y' => 5, 'dx' => 1, 'dy' => 0, 'sx' => 0, 'sy' => 0, 'run' => 1]],
                'turn' => 0,
            ];

            return $room;
        };
    }

    public function testTheLoserOfARoundCountsTheirDominoesAndWhoReachesTheTargetLosesTheGame(): void
    {
        $this->rooms()->enter('Table', 'secret', 6, self::ANA, 'Ana', 50);
        $bob = $this->rooms()->enter('Table', 'secret', null, self::BOB, 'Bob');
        self::assertSame([50, [0, 0], null], [$bob['target'], $bob['points'], $bob['loser']]);

        // Bob is left with the double blank (20) and the 5–3 (8).
        $this->rewrite($this->lastMove([[0, 0], [3, 5]]));
        $ana = $this->rooms()->act('Table', self::ANA, 'play', [4, 6], [11, 6, 0]);
        self::assertSame([0, 28], $ana['points']);
        self::assertSame(28, $ana['round']['counted']);
        self::assertNull($ana['loser']);

        // The next round goes on with the points; 28 + 24 reaches 50.
        self::assertSame([0, 28], $this->rooms()->act('Table', self::BOB, 'next')['points']);
        $this->rewrite($this->lastMove([[6, 6], [5, 6], [0, 1]]));
        $ana = $this->rooms()->act('Table', self::ANA, 'play', [4, 6], [11, 6, 0]);
        self::assertSame([[0, 52], 1], [$ana['points'], $ana['loser']]);

        // After a lost game the next round starts a new one.
        $fresh = $this->rooms()->act('Table', self::ANA, 'next');
        self::assertSame([[0, 0], null], [$fresh['points'], $fresh['loser']]);
        self::assertCount(10, $fresh['round']['hand']);
    }

    public function testTheTargetIsTheCreatorsChoiceWithinLimits(): void
    {
        self::assertSame(101, $this->rooms()->enter('Table', 'secret', 6, self::ANA, 'Ana')['target']);
        $this->assertFails(422, fn () => $this->rooms()->enter('Low', 'secret', 6, self::ANA, 'Ana', 19));
        $this->assertFails(422, fn () => $this->rooms()->enter('High', 'secret', 6, self::ANA, 'Ana', 1001));
    }

    public function testARoomFileOfAnOlderFormatIsARoomThatIsOver(): void
    {
        $this->start();
        $this->rewrite(static fn (array $room): array => [...$room, 'format' => 1]);
        $this->assertFails(404, fn () => $this->rooms()->enter('Table', 'secret', null, self::BOB, 'Bob'));
        $this->assertFails(403, fn () => $this->rooms()->state('Table', self::ANA));
        self::assertNull($this->rooms()->enter('Table', 'new', 6, self::EVE, 'Eve')['round'], 'the name is free again');
    }

    public function testADeadRoomGivesItsNameBack(): void
    {
        $this->start();
        $this->now += 86_401;
        self::assertNull($this->rooms()->enter('Table', 'new', 4, self::EVE, 'Eve')['round']);
    }

    public function testAHallTableIsOneOfFourFixedRoomsNeverAFreeName(): void
    {
        self::assertSame('hall:0', DominoRooms::hallRoom(0));
        self::assertSame('hall:3', DominoRooms::hallRoom(3));
        $this->assertFails(422, fn () => DominoRooms::hallRoom(4));
        $this->assertFails(422, fn () => DominoRooms::hallRoom(-1));
        self::assertCount(DominoRooms::HALL_TABLES, $this->rooms()->tables());
    }

    public function testTheFirstAtAHallTableSetsThePasswordAndTheSetTheSecondNeedsThePasswordAThirdIsRefused(): void
    {
        $table = DominoRooms::hallRoom(1);
        self::assertNull($this->rooms()->tables()[1]);
        $ana = $this->rooms()->enter($table, 'secret', 9, self::ANA, 'Ana', 150);
        self::assertSame(9, $ana['size']);
        // A taken table is not created again over its players' heads.
        $this->assertFails(409, fn () => $this->rooms()->enter($table, 'mine', 6, self::BOB, 'Bob'));
        $this->assertFails(403, fn () => $this->rooms()->enter($table, 'wrong', null, self::BOB, 'Bob'));
        $this->rooms()->enter($table, 'secret', null, self::BOB, 'Bob');
        $this->assertFails(403, fn () => $this->rooms()->enter($table, 'secret', null, self::EVE, 'Eve'));
        $this->assertFails(422, fn () => $this->rooms()->enter(DominoRooms::hallRoom(2), 'secret', 17, self::EVE, 'Eve'));
        $this->assertFails(422, fn () => $this->rooms()->enter(DominoRooms::hallRoom(2), 'secret', 3, self::EVE, 'Eve'));
    }

    public function testEverybodyInTheHallSeesTheTablesGameButNoHand(): void
    {
        $table = DominoRooms::hallRoom(2);
        $this->rooms()->enter($table, 'secret', 6, self::ANA, 'Ana');
        $waiting = $this->rooms()->tables()[2];
        self::assertSame(['size' => 6, 'players' => ['Ana'], 'points' => [0, 0], 'target' => 101, 'round' => null], $waiting);
        $this->rooms()->enter($table, 'secret', null, self::BOB, 'Bob');

        $seen = $this->rooms()->tables()[2];
        self::assertNotNull($seen);
        self::assertSame(['Ana', 'Bob'], $seen['players']);
        self::assertSame([10, 10], $seen['round']['hands']);
        self::assertSame(8, $seen['round']['pile']);
        self::assertSame([], $seen['round']['table']);
        self::assertArrayNotHasKey('hand', $seen['round']);
        self::assertStringNotContainsString('password', json_encode($seen, JSON_THROW_ON_ERROR));
        self::assertNull($this->rooms()->tables()[0]);
    }

    public function testAHallTableWhoseGameNobodyLookedAtForAMinuteIsFreeForANewGame(): void
    {
        $table = DominoRooms::hallRoom(0);
        $this->rooms()->enter($table, 'secret', 6, self::ANA, 'Ana');
        $this->rooms()->enter($table, 'secret', null, self::BOB, 'Bob');
        $this->now += 30;
        $this->rooms()->state($table, self::ANA);
        $this->now += 31; // Ana looked 31 s ago: still at the table
        $this->assertFails(409, fn () => $this->rooms()->enter($table, 'new', 8, self::EVE, 'Eve'));
        self::assertNotNull($this->rooms()->tables()[0]);

        $this->now += 30; // both away for over a minute
        self::assertNull($this->rooms()->tables()[0]);
        $eve = $this->rooms()->enter($table, 'new', 8, self::EVE, 'Eve');
        self::assertSame(0, $eve['you']);
        self::assertSame(8, $eve['size']);
        $this->assertFails(403, fn () => $this->rooms()->state($table, self::ANA));
        // A room with a free name is not taken over that way.
        $this->rooms()->enter('Table', 'secret', 6, self::ANA, 'Ana');
        $this->now += 3600;
        $this->assertFails(409, fn () => $this->rooms()->enter('Table', 'new', 6, self::EVE, 'Eve'));
    }

    public function testOneAccountHoldsOneHallTableAtATimeSoNobodyTakesThemAll(): void
    {
        $this->rooms()->enter(DominoRooms::hallRoom(0), 'secret', 6, self::EVE, 'Eve');
        $this->assertFails(409, fn () => $this->rooms()->enter(DominoRooms::hallRoom(1), 'secret', 6, self::EVE, 'Eve'));
        self::assertNull($this->rooms()->tables()[1]);
        $this->rooms()->enter(DominoRooms::hallRoom(1), 'secret', 6, self::ANA, 'Ana');

        $this->now += 61; // Eve left her table: she may sit down at another
        $this->rooms()->enter(DominoRooms::hallRoom(2), 'secret', 6, self::EVE, 'Eve');
        self::assertNotNull($this->rooms()->tables()[2]);
    }
}
