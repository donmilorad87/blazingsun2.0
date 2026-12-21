<?php

declare(strict_types=1);

namespace BlazingSun\Api\Tests\Unit;

use BlazingSun\Api\Chess\ChessClock;
use BlazingSun\Api\Http\HttpException;
use PHPUnit\Framework\TestCase;

final class ChessClockTest extends TestCase
{
    private function assertFails(int $status, callable $action): void
    {
        try {
            $action();
            self::fail("Expected an HttpException with status $status");
        } catch (HttpException $error) {
            self::assertSame($status, $error->getCode());
        }
    }

    public function testATimeControlIsOneOfTheUsualOnes(): void
    {
        $clock = ChessClock::create(5, 3);
        self::assertSame(['base' => 300_000, 'inc' => 3000, 'left' => ['w' => 300_000, 'b' => 300_000], 'running' => null, 'since' => 0], $clock);
        $this->assertFails(422, fn () => ChessClock::create(7, 0));
        $this->assertFails(422, fn () => ChessClock::create(0, 0));
        $this->assertFails(422, fn () => ChessClock::create(5, -1));
        $this->assertFails(422, fn () => ChessClock::create(5, ChessClock::MAX_INCREMENT + 1));
    }

    public function testWhitesClockRunsFromTheStartAndAPressHandsItOverWithTheIncrement(): void
    {
        $clock = ChessClock::start(ChessClock::create(1, 2), 10_000);
        self::assertSame('w', $clock['running']);
        self::assertSame(['w' => 55_000, 'b' => 60_000], ChessClock::left($clock, 15_000));
        self::assertNull(ChessClock::fallen($clock, 15_000));

        $clock = ChessClock::press($clock, 'w', 15_000);
        self::assertSame('b', $clock['running']);
        self::assertSame(['w' => 57_000, 'b' => 60_000], ChessClock::left($clock, 15_000));
        self::assertSame(['w' => 57_000, 'b' => 50_000], ChessClock::left($clock, 25_000));
        // Only the side whose clock runs presses it.
        $this->assertFails(409, fn () => ChessClock::press($clock, 'w', 25_000));
    }

    public function testAFlagFallsWhenTheTimeIsUsedUpAndAStoppedClockStandsStill(): void
    {
        $clock = ChessClock::start(ChessClock::create(1, 0), 0);
        self::assertNull(ChessClock::fallen($clock, 59_999));
        self::assertSame('w', ChessClock::fallen($clock, 60_000));
        self::assertSame(['w' => 0, 'b' => 60_000], ChessClock::left($clock, 90_000), 'never below zero');
        $this->assertFails(409, fn () => ChessClock::press($clock, 'w', 60_000));

        $stopped = ChessClock::stop($clock, 20_000);
        self::assertNull($stopped['running']);
        self::assertSame(['w' => 40_000, 'b' => 60_000], ChessClock::left($stopped, 999_000));
        self::assertNull(ChessClock::fallen($stopped, 999_000));
    }
}
