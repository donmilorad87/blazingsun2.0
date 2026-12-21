<?php

declare(strict_types=1);

namespace BlazingSun\Api\Chess;

use BlazingSun\Api\Http\HttpException;

/**
 * A chess clock as plain data, on the server's time in milliseconds (never the page's). `left`: each side's time when
 * its clock last stopped; `running`: the side whose time runs now (null: stopped), since `since`. A player moves,
 * then presses the clock: their time stops (plus the increment) and the other side's runs.
 *
 * @phpstan-type Clock array{base: int, inc: int, left: array{w: int, b: int}, running: 'w'|'b'|null, since: int}
 */
final class ChessClock
{
    /** The time controls one may choose: minutes for each side. */
    public const array MINUTES = [1, 3, 5, 10, 15, 30, 60];

    /** Seconds added to a side's time with each press of its clock, at most. */
    public const int MAX_INCREMENT = 30;

    /** @return Clock */
    public static function create(int $minutes, int $increment): array
    {
        if (!in_array($minutes, self::MINUTES, true) || $increment < 0 || $increment > self::MAX_INCREMENT) {
            throw new HttpException(422, 'Choose a time of 1, 3, 5, 10, 15, 30 or 60 minutes and an increment of 0 to 30 seconds');
        }
        $base = $minutes * 60_000;

        return ['base' => $base, 'inc' => $increment * 1000, 'left' => ['w' => $base, 'b' => $base], 'running' => null, 'since' => 0];
    }

    /**
     * The clock of a new game: both sides' full time, white's running.
     *
     * @param Clock $clock
     * @return Clock
     */
    public static function start(array $clock, int $nowMs): array
    {
        return [...$clock, 'left' => ['w' => $clock['base'], 'b' => $clock['base']], 'running' => 'w', 'since' => $nowMs];
    }

    /**
     * Each side's time now (never below zero).
     *
     * @param Clock $clock
     * @return array{w: int, b: int}
     */
    public static function left(array $clock, int $nowMs): array
    {
        $left = $clock['left'];
        $running = $clock['running'];
        if ($running !== null) {
            $left[$running] = max(0, $left[$running] - max(0, $nowMs - $clock['since']));
        }

        return $left;
    }

    /**
     * The side whose time is used up, if any.
     *
     * @param Clock $clock
     * @return 'w'|'b'|null
     */
    public static function fallen(array $clock, int $nowMs): ?string
    {
        $running = $clock['running'];

        return $running !== null && self::left($clock, $nowMs)[$running] <= 0 ? $running : null;
    }

    /**
     * $colour presses its clock: its time stops with the increment added, the other side's runs.
     *
     * @param Clock $clock
     * @param 'w'|'b' $colour
     * @return Clock
     */
    public static function press(array $clock, string $colour, int $nowMs): array
    {
        if ($clock['running'] !== $colour || self::fallen($clock, $nowMs) !== null) {
            throw new HttpException(409, 'It is not your clock that runs');
        }
        $left = self::left($clock, $nowMs);
        $left[$colour] += $clock['inc'];

        return [...$clock, 'left' => $left, 'running' => $colour === 'w' ? 'b' : 'w', 'since' => $nowMs];
    }

    /**
     * The clock stopped where it stands (the game is over).
     *
     * @param Clock $clock
     * @return Clock
     */
    public static function stop(array $clock, int $nowMs): array
    {
        return [...$clock, 'left' => self::left($clock, $nowMs), 'running' => null, 'since' => $nowMs];
    }
}
