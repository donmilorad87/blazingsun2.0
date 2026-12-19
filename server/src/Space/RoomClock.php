<?php

declare(strict_types=1);

namespace BlazingSun\Api\Space;

/**
 * The clock of the Roulette Room (docs/roulette-room.md): every table plays the same rounds for everybody, and
 * where a round is depends on the server time alone. A round is 145 s: 120 s of betting (the last 6 with the
 * warning "ball in 5 seconds", the very last one locked), the throw, 20 s of spinning and 5 s of showing the result.
 * Each table runs 30 s after the one before it. Times are Unix milliseconds.
 *
 * @phpstan-type Moment array{round_no: int, phase: string, t_ms: int, starts_ms: int, throw_ms: int, ends_ms: int}
 *   t_ms: how far into the round; throw_ms: when its ball is thrown; ends_ms: when the next round starts
 */
final class RoomClock
{
    public const int BET_SEC = 120;
    public const int WARNING_SEC = 114;
    public const int LOCK_SEC = 119;
    public const int SPIN_SEC = 20;
    public const int REST_SEC = 5;
    public const int CYCLE_SEC = self::BET_SEC + self::SPIN_SEC + self::REST_SEC;

    /** The tables are staggered: table i started this much after table i - 1. */
    public const int SHIFT_SEC = 30;

    /** Round 0 of the first table started here (2023-11-14 UTC): safely in the past of any server clock. */
    public const int EPOCH = 1_700_000_000;

    /**
     * Where the table with this index (its place in RouletteGame::TABLES) is at this moment.
     *
     * @return Moment
     */
    public static function at(int $index, int $nowMs): array
    {
        $elapsed = $nowMs - self::startMs($index, 0);
        assert($index >= 0 && $elapsed >= 0, 'a table, after its first round started');
        $cycle = self::CYCLE_SEC * 1000;
        $round = intdiv($elapsed, $cycle);
        $t = $elapsed % $cycle;
        $starts = $nowMs - $t;

        return [
            'round_no' => $round,
            'phase' => match (true) {
                $t < self::WARNING_SEC * 1000 => 'betting',
                $t < self::LOCK_SEC * 1000 => 'warning',
                $t < self::BET_SEC * 1000 => 'locked',
                $t < (self::BET_SEC + self::SPIN_SEC) * 1000 => 'spinning',
                default => 'result',
            },
            't_ms' => $t,
            'starts_ms' => $starts,
            'throw_ms' => $starts + self::BET_SEC * 1000,
            'ends_ms' => $starts + $cycle,
        ];
    }

    /** When the ball of a round is thrown: its result exists from then on, never before. */
    public static function throwMs(int $index, int $roundNo): int
    {
        assert($index >= 0 && $roundNo >= 0, 'a table and a round');

        return self::startMs($index, $roundNo) + self::BET_SEC * 1000;
    }

    /**
     * Whether the round still takes bets (and gives them back): until one second before the throw.
     *
     * @param Moment $moment
     */
    public static function open(array $moment): bool
    {
        return $moment['t_ms'] < self::LOCK_SEC * 1000;
    }

    private static function startMs(int $index, int $roundNo): int
    {
        return (self::EPOCH + $index * self::SHIFT_SEC + $roundNo * self::CYCLE_SEC) * 1000;
    }
}
