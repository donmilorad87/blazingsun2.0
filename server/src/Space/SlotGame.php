<?php

declare(strict_types=1);

namespace BlazingSun\Api\Space;

use Closure;

/**
 * The slot machine of Blazing Sun in Space: five reels of 22 symbols, seven lines over a 3×5 grid, a joker and odds
 * per symbol group. Pure functions, no state. The field names of a spin request are the game's own (Serbian):
 * ulog = stake per line, brojLinija = which lines are played, nacin = reward mode (1: lines, 2: the middle row only),
 * dzoker = the joker's grid position (0: none), vrednostDzokera = what the joker costs, kvote = odds, igra = game mode.
 *
 * @phpstan-type SpinRequest array{brojKredita: int, ulog: int, brojLinija: list<int>, nacin: int, dzoker: int, vrednostDzokera: int, kvote: list<int>, igra: int}
 * @phpstan-type WinLine array{symbol: int, matchCount: int, multiplier: int, bet: int, payout: int, lineIndex: int}
 * @phpstan-type SpinResult array{reels: list<int>, grid: list<string>|null, winningLines: list<WinLine>, totalPayout: int, miniGameTriggered: bool, status: string}
 */
final class SlotGame
{
    public const int REELS = 5;

    public const int SYMBOLS = 22;

    public const int JOKER_COST_STAKES = 5;

    /** Keeps every payout far inside an integer; the game's own stakes are much smaller. */
    public const int MAX_STAKE = 1_000_000;

    public const array MODE_NAMES = [1 => 'numbers', 2 => 'roman', 3 => 'fruits', 4 => 'animals', 5 => 'emoji'];

    private const string JOKER = 'jok';

    /** Grid positions (row × 5 + reel; row 0 is the top) of the seven lines. */
    private const array LINES = [[5, 6, 7, 8, 9], [0, 1, 2, 3, 4], [10, 11, 12, 13, 14], [5, 11, 7, 3, 9], [5, 1, 7, 13, 9], [0, 6, 12, 8, 4], [10, 6, 2, 8, 14]];

    private const array MATCHES = [5, 4, 3, 2];

    private const float TARGET_RETURN = 0.86;

    /** One coefficient per pair of symbols, the most valuable pair (21, 22) first. */
    private const array GROUP_COEFFICIENTS = [1.85, 1.75, 1.65, 1.55, 1.45, 1.35, 1.25, 1.15, 1.05, 0.95, 0.85];

    private const array MODE_COEFFICIENTS = [1 => 1.0, 2 => 0.94, 3 => 1.08, 4 => 1.03, 5 => 0.98];

    /**
     * The odds of a game mode: for each pair of symbols (21–22 first) the multiplier for 5, 4, 3 and 2 in a row.
     *
     * @return list<int>
     */
    public static function odds(int $mode): array
    {
        assert(isset(self::MODE_COEFFICIENTS[$mode]), 'a known game mode');
        $scale = self::TARGET_RETURN / (count(self::MATCHES) * array_sum(self::GROUP_COEFFICIENTS));
        $odds = [];
        foreach (self::GROUP_COEFFICIENTS as $coefficient) {
            foreach (self::MATCHES as $matches) {
                $chance = $matches === self::REELS ? 1 / self::SYMBOLS ** 5 : (self::SYMBOLS - 1) / self::SYMBOLS ** ($matches + 1);
                $base = max(1, (int) round($scale * $coefficient / (2 * $chance)));
                $odds[] = $mode === 1 ? $base : max(1, (int) round($base * self::MODE_COEFFICIENTS[$mode]));
            }
        }
        assert(count($odds) === 44, 'four multipliers for each of the eleven pairs');

        return $odds;
    }

    /**
     * A spin request from whatever the browser sent. The odds are never taken from it.
     *
     * @return SpinRequest
     */
    public static function request(mixed $payload): array
    {
        $payload = is_array($payload) ? $payload : [];
        $lines = is_array($payload['brojLinija'] ?? null) ? array_values($payload['brojLinija']) : [1];
        $mode = self::int($payload['igra'] ?? 1);
        $mode = isset(self::MODE_COEFFICIENTS[$mode]) ? $mode : 1;
        $played = [];
        for ($line = 0; $line < count(self::LINES); $line++) {
            $played[] = is_scalar($lines[$line] ?? null) && (int) $lines[$line] === 1 ? 1 : 0;
        }

        return [
            'brojKredita' => self::int($payload['brojKredita'] ?? 0),
            'ulog' => min(self::MAX_STAKE, max(1, self::int($payload['ulog'] ?? 1))),
            'brojLinija' => $played,
            'nacin' => self::int($payload['nacin'] ?? 2) === 1 ? 1 : 2,
            'dzoker' => max(0, self::int($payload['dzoker'] ?? 0)),
            'vrednostDzokera' => max(0, self::int($payload['vrednostDzokera'] ?? 0)),
            'kvote' => self::odds($mode),
            'igra' => $mode,
        ];
    }

    /** @param SpinRequest $request */
    public static function jokerIsValid(array $request): bool
    {
        return $request['vrednostDzokera'] === ($request['dzoker'] > 0 ? $request['ulog'] * self::JOKER_COST_STAKES : 0);
    }

    /** @param SpinRequest $request */
    public static function totalBet(array $request): int
    {
        return $request['nacin'] === 2 ? $request['ulog'] : array_sum($request['brojLinija']) * $request['ulog'] + $request['vrednostDzokera'];
    }

    /**
     * @param Closure(int, int): int $randomInt
     * @return list<int> the symbol in the middle row of each reel
     */
    public static function reels(Closure $randomInt): array
    {
        $reels = [];
        for ($reel = 0; $reel < self::REELS; $reel++) {
            $reels[] = $randomInt(1, self::SYMBOLS);
        }

        return $reels;
    }

    /**
     * The 3×5 grid around the reels' middle symbols: the next symbol above, the previous one below.
     *
     * @param list<int> $reels
     * @return list<string>
     */
    public static function grid(array $reels, int $joker): array
    {
        assert(count($reels) === self::REELS, 'one symbol per reel');
        $grid = array_fill(0, 15, '1');
        foreach ($reels as $reel => $symbol) {
            $grid[$reel] = (string) ($symbol === self::SYMBOLS ? 1 : $symbol + 1);
            $grid[$reel + 5] = (string) $symbol;
            $grid[$reel + 10] = (string) ($symbol === 1 ? self::SYMBOLS : $symbol - 1);
        }
        if ($joker >= 1 && $joker <= 15) {
            $grid[$joker - 1] = self::JOKER;
        }

        return $grid;
    }

    /**
     * Settles a spin. After a win a coin is flipped for the mini game.
     *
     * @param SpinRequest $request
     * @param list<int> $reels
     * @param Closure(int, int): int $randomInt
     * @return SpinResult
     */
    public static function spin(array $request, array $reels, Closure $randomInt): array
    {
        assert(count($reels) === self::REELS, 'one symbol per reel');
        $single = $request['nacin'] === 2;
        $grid = $single ? null : self::grid($reels, $request['dzoker']);
        $lines = $single ? [array_map(strval(...), $reels)] : [];
        foreach ($grid === null ? [] : self::LINES as $index => $positions) {
            if ($request['brojLinija'][$index] === 1) {
                $lines[$index] = array_map(static fn (int $position): string => ($grid ?? [])[$position] ?? '1', $positions);
            }
        }
        $wins = [];
        foreach ($lines as $index => $symbols) {
            [$symbol, $matches] = self::run($symbols);
            $multiplier = $matches < 2 ? 0 : $request['kvote'][intdiv(self::SYMBOLS - $symbol, 2) * 4 + self::REELS - $matches];
            if ($multiplier > 0) {
                $wins[] = ['symbol' => $symbol, 'matchCount' => $matches, 'multiplier' => $multiplier, 'bet' => $request['ulog'], 'payout' => $request['ulog'] * $multiplier, 'lineIndex' => $index];
            }
        }
        $payout = array_sum(array_column($wins, 'payout'));

        return [
            'reels' => $reels,
            'grid' => $grid,
            'winningLines' => $wins,
            'totalPayout' => $payout,
            'miniGameTriggered' => $payout > 0 && $randomInt(0, 1) === 0,
            'status' => $single ? 'Sve ok3' : ($request['dzoker'] > 0 ? 'Sve ok1' : 'Sve ok2'),
        ];
    }

    /**
     * What the game in the browser expects back: the five reels, the request, the status, the win, the new balance,
     * whether the mini game opens and the winning lines.
     *
     * @param SpinResult $result
     * @param SpinRequest $request
     * @return list<mixed>
     */
    public static function answer(array $result, array $request, int $balance): array
    {
        $lines = array_map(array_values(...), $result['winningLines']);

        return [...$result['reels'], json_encode($request, JSON_THROW_ON_ERROR), $result['status'], $result['totalPayout'], $balance, $result['miniGameTriggered'] ? 1 : 0, $lines === [] ? ['nema dobitka'] : $lines];
    }

    /**
     * The first symbol of a line and how many times it repeats from the left. A joker counts as the symbol before
     * it (as the one after it when it is first).
     *
     * @param list<string> $symbols
     * @return array{int, int}
     */
    private static function run(array $symbols): array
    {
        assert(count($symbols) === self::REELS, 'a line crosses every reel');
        $first = $symbols[0] === self::JOKER ? max(1, (int) $symbols[1]) : (int) $symbols[0];
        $matches = 1;
        // A joker repeats the symbol before it, so inside a run it continues the run.
        for ($index = 1; $index < self::REELS; $index++) {
            if ($symbols[$index] !== self::JOKER && (int) $symbols[$index] !== $first) {
                break;
            }
            $matches++;
        }

        return [$first, $matches];
    }

    private static function int(mixed $value): int
    {
        return is_int($value) ? $value : (is_numeric($value) ? (int) $value : 0);
    }
}
