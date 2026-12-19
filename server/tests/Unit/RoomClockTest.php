<?php

declare(strict_types=1);

namespace BlazingSun\Api\Tests\Unit;

use BlazingSun\Api\Space\RoomClock;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;

final class RoomClockTest extends TestCase
{
    private const int ROUND = 7;

    /** Server time (ms) at $seconds into round ROUND of the table with this index. */
    private static function at(int $index, float $seconds): int
    {
        return (RoomClock::EPOCH + $index * RoomClock::SHIFT_SEC + self::ROUND * RoomClock::CYCLE_SEC) * 1000 + (int) round($seconds * 1000);
    }

    /** @return array<string, array{float, string, int}> seconds into the round => phase, round */
    public static function boundaries(): array
    {
        return [
            'start' => [0.0, 'betting', self::ROUND],
            '6.1 s before the throw' => [113.9, 'betting', self::ROUND],
            '6 s before the throw' => [114.0, 'warning', self::ROUND],
            '1.1 s before the throw' => [118.9, 'warning', self::ROUND],
            '1 s before the throw' => [119.0, 'locked', self::ROUND],
            'just before the throw' => [119.999, 'locked', self::ROUND],
            'the throw' => [120.0, 'spinning', self::ROUND],
            'just before landing' => [139.9, 'spinning', self::ROUND],
            'landing' => [140.0, 'result', self::ROUND],
            'the end of the result' => [144.9, 'result', self::ROUND],
            '5 s after landing' => [145.0, 'betting', self::ROUND + 1],
        ];
    }

    #[DataProvider('boundaries')]
    public function testThePhaseIsAFunctionOfTheServerTime(float $seconds, string $phase, int $round): void
    {
        $now = RoomClock::at(0, self::at(0, $seconds));

        self::assertSame($phase, $now['phase']);
        self::assertSame($round, $now['round_no']);
    }

    public function testARoundKnowsItsTimes(): void
    {
        $now = RoomClock::at(0, self::at(0, 118.9));

        self::assertSame(118_900, $now['t_ms']);
        self::assertSame(self::at(0, 0), $now['starts_ms']);
        self::assertSame(self::at(0, 120), $now['throw_ms']);
        self::assertSame(self::at(0, 145), $now['ends_ms']);
        self::assertSame(self::at(0, 120), RoomClock::throwMs(0, self::ROUND));
    }

    public function testBetsAreOpenUntilOneSecondBeforeTheThrow(): void
    {
        self::assertTrue(RoomClock::open(RoomClock::at(0, self::at(0, 118.999))));
        self::assertFalse(RoomClock::open(RoomClock::at(0, self::at(0, 119))));
        self::assertFalse(RoomClock::open(RoomClock::at(0, self::at(0, 144.9))));
        self::assertTrue(RoomClock::open(RoomClock::at(0, self::at(0, 145))));
    }

    public function testEachTableRunsThirtySecondsAfterTheOneBeforeIt(): void
    {
        $moment = self::at(0, 100);

        self::assertSame(100_000, RoomClock::at(0, $moment)['t_ms']);
        self::assertSame(70_000, RoomClock::at(1, $moment)['t_ms']);
        self::assertSame(40_000, RoomClock::at(2, $moment)['t_ms']);
        self::assertSame(10_000, RoomClock::at(3, $moment)['t_ms']);
        self::assertSame(self::ROUND, RoomClock::at(3, $moment)['round_no']);
        // 20 s into table 0's round, table 3 is still in its previous one (its throw is 10 s away).
        $early = RoomClock::at(3, self::at(0, 20));
        self::assertSame([self::ROUND - 1, 'betting', 75_000], [$early['round_no'], $early['phase'], $early['t_ms']]);
        self::assertSame(RoomClock::throwMs(0, self::ROUND) + 90_000, RoomClock::throwMs(3, self::ROUND));
    }
}
