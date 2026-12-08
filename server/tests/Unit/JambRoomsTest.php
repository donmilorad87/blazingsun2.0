<?php

declare(strict_types=1);

namespace BlazingSun\Api\Tests\Unit;

use BlazingSun\Api\Http\HttpException;
use BlazingSun\Api\Jamb\JambGame;
use BlazingSun\Api\Jamb\JambRooms;
use PHPUnit\Framework\TestCase;

final class JambRoomsTest extends TestCase
{
    private const int ANA = 1;
    private const int BOB = 2;
    private const int EVE = 3;

    private string $dir;

    private int $now = 1_000_000;

    protected function setUp(): void
    {
        $this->dir = sys_get_temp_dir() . '/blazing-jamb-test-' . bin2hex(random_bytes(6));
    }

    protected function tearDown(): void
    {
        array_map(unlink(...), glob($this->dir . '/*') ?: []);
        if (is_dir($this->dir)) {
            rmdir($this->dir);
        }
    }

    /** Rooms whose games are started by Ana (the first random number is 0) and whose dice all show five. */
    private function rooms(): JambRooms
    {
        return new JambRooms($this->dir, fn (): int => $this->now, static fn (int $min, int $max): int => $max === 1 ? 0 : 5);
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
    private function start(bool $hand = true): array
    {
        $this->rooms()->enter('Table', 'secret', $hand, self::ANA, 'Ana');

        return $this->rooms()->enter('Table', 'secret', null, self::BOB, 'Bob');
    }

    /** Puts the game of the room "Table" into a state the test needs. */
    private function rewrite(callable $change): void
    {
        $path = $this->dir . '/' . hash('sha256', 'Table') . '.json';
        file_put_contents($path, json_encode($change(json_decode((string) file_get_contents($path), true))));
    }

    public function testTheGameStartsWhenTheSecondAccountJoinsWithThePassword(): void
    {
        $waiting = $this->rooms()->enter('Table', 'secret', true, self::ANA, 'Ana');
        self::assertNull($waiting['game']);
        self::assertSame([['name' => 'Ana', 'online' => true]], $waiting['players']);

        $this->assertFails(409, fn () => $this->rooms()->enter('Table', 'other', true, self::BOB, 'Bob'));
        $this->assertFails(404, fn () => $this->rooms()->enter('Nowhere', 'secret', null, self::BOB, 'Bob'));
        $this->assertFails(403, fn () => $this->rooms()->enter('Table', 'wrong', null, self::BOB, 'Bob'));
        $this->assertFails(403, fn () => $this->rooms()->state('Table', self::BOB));

        $bob = $this->rooms()->enter('Table', 'secret', null, self::BOB, 'Bob');
        self::assertSame(1, $bob['you']);
        self::assertSame(JambGame::COLUMNS, $bob['game']['columns']);
        self::assertSame(JambGame::ROWS, $bob['game']['rows']);
        self::assertSame([0, 0, [], false], [$bob['game']['turn'], $bob['game']['rolls'], $bob['game']['dice'], $bob['game']['canRoll']]);
        self::assertTrue($this->rooms()->state('Table', self::ANA)['game']['canRoll']);
    }

    public function testTheHandColumnIsARoomOption(): void
    {
        $this->rooms()->enter('Table', 'secret', false, self::ANA, 'Ana');
        $bob = $this->rooms()->enter('Table', 'secret', null, self::BOB, 'Bob');
        self::assertSame(['down', 'up', 'free', 'announce'], $bob['game']['columns']);
    }

    public function testOnlyTheTwoAccountsOfTheGameGetIn(): void
    {
        $this->start();
        $this->assertFails(403, fn () => $this->rooms()->enter('Table', 'secret', null, self::EVE, 'Eve'));
        $this->assertFails(403, fn () => $this->rooms()->state('Table', self::EVE));
        $this->assertFails(403, fn () => $this->rooms()->act('Table', self::EVE, 'roll'));
    }

    public function testPlayersTakeTurnsRollingAndWritingAndSeePreviewsOnlyOnTheirTurn(): void
    {
        $this->start();
        $this->assertFails(409, fn () => $this->rooms()->act('Table', self::BOB, 'roll'));
        $ana = $this->rooms()->act('Table', self::ANA, 'roll');
        self::assertSame([[5, 5, 5, 5, 5, 5], 1, 1], [$ana['game']['dice'], $ana['game']['rolls'], $ana['game']['rolled']]);
        self::assertSame(75, $ana['game']['previews']['free']['jamb']);
        self::assertSame(JambGame::ROWS, $ana['game']['announce']);
        self::assertSame([], $this->rooms()->state('Table', self::BOB)['game']['previews']);

        $ana = $this->rooms()->act('Table', self::ANA, 'hold', '', '', [true, true, false, false, false, false]);
        self::assertSame([true, true, false, false, false, false], $ana['game']['held']);
        $ana = $this->rooms()->act('Table', self::ANA, 'announce', '', 'jamb');
        self::assertSame(['announce' => ['jamb' => 75]], $ana['game']['previews']);
        $ana = $this->rooms()->act('Table', self::ANA, 'write', 'announce', 'jamb');
        self::assertSame(['announce' => ['jamb' => 75]], $ana['game']['sheets'][0]);
        self::assertSame(75, $ana['game']['sums'][0]['total']);
        self::assertSame(['player' => 0, 'column' => 'announce', 'row' => 'jamb', 'score' => 75], $ana['game']['last']);
        self::assertSame(1, $ana['game']['turn']);

        $this->assertFails(422, fn () => $this->rooms()->act('Table', self::BOB, 'cheat'));
        $this->assertFails(422, fn () => $this->rooms()->act('Table', self::BOB, 'hold', '', '', [true]));
        $this->assertFails(409, fn () => $this->rooms()->act('Table', self::BOB, 'rematch'));
    }

    public function testTheVersionChangesWhenAPlayerDoesSomethingNotWhenTheyLook(): void
    {
        self::assertSame('', $this->rooms()->version('Table'));
        $this->start();
        $joined = $this->rooms()->version('Table');
        self::assertNotSame('', $joined);
        $this->rooms()->state('Table', self::ANA);
        self::assertSame($joined, $this->rooms()->version('Table'), 'looking is not a change');
        $this->rooms()->act('Table', self::ANA, 'roll');
        self::assertNotSame($joined, $this->rooms()->version('Table'));
    }

    public function testTheGameWaitsWhileAPlayerIsAwayAndGoesOnWhenTheyComeBack(): void
    {
        $this->start();
        $this->now += 11; // Bob stopped asking
        $ana = $this->rooms()->state('Table', self::ANA);
        self::assertTrue($ana['paused']);
        self::assertFalse($ana['players'][1]['online']);
        self::assertFalse($ana['game']['canRoll']);
        $this->assertFails(409, fn () => $this->rooms()->act('Table', self::ANA, 'roll'));

        $bob = $this->rooms()->enter('Table', 'secret', null, self::BOB, 'Bob');
        self::assertFalse($bob['paused']);
        self::assertSame(1, $this->rooms()->act('Table', self::ANA, 'roll')['game']['rolls'], 'the same game goes on');
    }

    public function testTheWinnerIsCountedAndTheRematchIsStartedByTheOtherPlayer(): void
    {
        $this->start(false);
        $this->rewrite(static function (array $room): array {
            $full = [];
            foreach (['down', 'up', 'free', 'announce'] as $column) {
                $full[$column] = array_fill_keys(JambGame::ROWS, 0);
            }
            $almost = $full;
            unset($almost['free']['jamb']);
            $room['game'] = [...$room['game'], 'sheets' => [$full, $almost], 'turn' => 1];

            return $room;
        });
        $this->rooms()->act('Table', self::BOB, 'roll');
        $over = $this->rooms()->act('Table', self::BOB, 'write', 'free', 'jamb');
        self::assertSame([1, [0, 1]], [$over['game']['winner'], $over['wins']]);
        self::assertFalse($over['game']['canRoll']);

        $rematch = $this->rooms()->act('Table', self::ANA, 'rematch');
        self::assertSame([null, 1, [[], []], [0, 1]], [$rematch['game']['winner'], $rematch['game']['turn'], $rematch['game']['sheets'], $rematch['wins']]);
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

    public function testADeadRoomGivesItsNameBack(): void
    {
        $this->start();
        $this->now += 86_401;
        self::assertNull($this->rooms()->enter('Table', 'new', true, self::EVE, 'Eve')['game']);
    }
}
