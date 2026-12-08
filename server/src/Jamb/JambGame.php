<?php

declare(strict_types=1);

namespace BlazingSun\Api\Jamb;

use BlazingSun\Api\Http\HttpException;
use Closure;

/**
 * The rules of Jamb (Yamb), the Yugoslav dice game, for two players. A game is plain data; every function returns
 * the changed game.
 *
 * Six dice are rolled, the best five count. A turn is up to three rolls; between rolls the player holds dice (held
 * dice are not rolled again). Every turn ends by writing exactly one cell of the player's own sheet; a row that is
 * not made is written as 0 (a strike).
 *
 * Columns: `down` is filled strictly from the top row down, `up` strictly from the bottom row up, `free` in any
 * order. `announce` (najava): right after the first roll the player announces a free row of that column, rolls on
 * and must write exactly there; it cannot be written any other way. `hand` (ručna, a room option): any free row,
 * but only with the first roll. A player whose only free cells are in `announce` must announce before rolling again.
 *
 * Rows: ones–sixes count that face (at most five dice). Max and min are the sum of the five highest and of the five
 * lowest dice. Kenta (1–5 or 2–6) scores 66, 56 or 46 on the first, second or third roll; triling 3 × face + 20,
 * poker 4 × face + 40 and jamb 5 × face + 50, each of the highest face that has enough dice. Ful is three of one face
 * and two of another (five of a kind is not a ful): their sum + 30, the best such pair of faces.
 *
 * Sums of a column: the upper sum (ones–sixes) + 30 when it reaches 60; the middle (max − min) × ones, 0 while one
 * of the three is empty (it may be negative: the formula as printed on the sheet); the lower sum (kenta–jamb).
 *
 * Who starts is chosen by the caller; after a game the other player starts the rematch. The game is over when both
 * sheets are full: the higher total wins, equal totals are a draw (DRAW).
 *
 * @phpstan-type Sheet array<string, array<string, int>>
 * @phpstan-type Written array{player: int, column: string, row: string, score: int}
 * @phpstan-type Game array{columns: list<string>, sheets: array{0: Sheet, 1: Sheet}, first: int, turn: int, dice: list<int>, held: list<bool>, rolls: int, rolled: int, announced: ?string, last: ?Written, winner: ?int}
 * @phpstan-type ColumnSums array{upper: int, bonus: int, middle: int, lower: int, total: int}
 */
final class JambGame
{
    /** Top to bottom; the first six are the upper rows, ones to sixes. */
    public const array ROWS = ['ones', 'twos', 'threes', 'fours', 'fives', 'sixes', 'max', 'min', 'kenta', 'triling', 'ful', 'poker', 'jamb'];
    public const array COLUMNS = ['down', 'up', 'free', 'announce', 'hand'];

    public const int DICE = 6;
    public const int MAX_ROLLS = 3;
    public const int DRAW = -1;

    private const int COUNTED = 5;
    private const int FACES = 6;
    private const int BONUS_AT = 60;
    private const int BONUS = 30;
    private const array LOWER = ['kenta', 'triling', 'ful', 'poker', 'jamb'];
    /** roll => what a kenta scores on it. */
    private const array KENTA = [1 => 66, 2 => 56, 3 => 46];

    /** @return Game */
    public static function start(bool $hand, int $first): array
    {
        assert($first === 0 || $first === 1);

        return [
            'columns' => $hand ? self::COLUMNS : array_slice(self::COLUMNS, 0, 4),
            'sheets' => [[], []],
            'first' => $first,
            'turn' => $first,
            'dice' => [],
            'held' => array_fill(0, self::DICE, false),
            'rolls' => 0,
            'rolled' => 0,
            'announced' => null,
            'last' => null,
            'winner' => null,
        ];
    }

    /**
     * What $row scores with these six dice on this roll of the turn (1–3).
     *
     * @param list<int> $dice
     */
    public static function score(string $row, array $dice, int $roll): int
    {
        if (count($dice) !== self::DICE || array_filter($dice, static fn (int $die): bool => $die < 1 || $die > self::FACES) !== []) {
            throw new HttpException(422, 'Invalid dice');
        }
        $counts = array_fill(1, self::FACES, 0);
        foreach ($dice as $die) {
            $counts[$die]++;
        }
        $sorted = $dice;
        rsort($sorted);
        $upper = array_search($row, array_slice(self::ROWS, 0, self::FACES), true);

        return match (true) {
            $upper !== false => ($upper + 1) * min(self::COUNTED, $counts[$upper + 1]),
            $row === 'max' => array_sum(array_slice($sorted, 0, self::COUNTED)),
            $row === 'min' => array_sum(array_slice($sorted, self::DICE - self::COUNTED)),
            $row === 'kenta' => self::isKenta($counts) ? self::KENTA[$roll] ?? throw new HttpException(422, 'Invalid roll') : 0,
            $row === 'triling' => self::ofAKind($counts, 3, 20),
            $row === 'ful' => self::ful($counts),
            $row === 'poker' => self::ofAKind($counts, 4, 40),
            $row === 'jamb' => self::ofAKind($counts, 5, 50),
            default => throw new HttpException(422, 'Invalid row'),
        };
    }

    /** @param array<int, int> $counts face => dice showing it */
    private static function isKenta(array $counts): bool
    {
        $missing = array_keys($counts, 0, true);

        return $missing === [] || $missing === [1] || $missing === [self::FACES];
    }

    /** @param array<int, int> $counts */
    private static function ofAKind(array $counts, int $kind, int $bonus): int
    {
        for ($face = self::FACES; $face >= 1; $face--) {
            if ($counts[$face] >= $kind) {
                return $kind * $face + $bonus;
            }
        }

        return 0;
    }

    /** @param array<int, int> $counts */
    private static function ful(array $counts): int
    {
        $best = 0;
        foreach ($counts as $three => $threes) {
            foreach ($counts as $two => $twos) {
                if ($three !== $two && $threes >= 3 && $twos >= 2) {
                    $best = max($best, 3 * $three + 2 * $two + 30);
                }
            }
        }

        return $best;
    }

    /**
     * The cells $player may write now, as [column, row].
     *
     * @param Game $game
     * @return list<array{0: string, 1: string}>
     */
    public static function writable(array $game, int $player): array
    {
        if ($game['winner'] !== null || $game['turn'] !== $player || $game['rolls'] === 0) {
            return [];
        }
        if ($game['announced'] !== null) {
            return [['announce', $game['announced']]];
        }
        $cells = [];
        foreach ($game['columns'] as $column) {
            $free = self::free($game, $player, $column);
            $rows = match ($column) {
                'down' => array_slice($free, 0, 1),
                'up' => array_slice($free, -1),
                'hand' => $game['rolls'] === 1 ? $free : [],
                'announce' => [],
                default => $free,
            };
            foreach ($rows as $row) {
                $cells[] = [$column, $row];
            }
        }

        return $cells;
    }

    /**
     * What every cell $player may write now would score: column => row => score.
     *
     * @param Game $game
     * @return array<string, array<string, int>>
     */
    public static function previews(array $game, int $player): array
    {
        $previews = [];
        foreach (self::writable($game, $player) as [$column, $row]) {
            $previews[$column][$row] = self::score($row, $game['dice'], $game['rolls']);
        }

        return $previews;
    }

    /**
     * The rows $player may announce now: right after the first roll, while nothing is announced.
     *
     * @param Game $game
     * @return list<string>
     */
    public static function announceable(array $game, int $player): array
    {
        $open = $game['winner'] === null && $game['turn'] === $player && $game['rolls'] === 1 && $game['announced'] === null;

        return $open && in_array('announce', $game['columns'], true) ? self::free($game, $player, 'announce') : [];
    }

    /** @param Game $game */
    public static function canRoll(array $game, int $player): bool
    {
        if ($game['winner'] !== null || $game['turn'] !== $player || $game['rolls'] >= self::MAX_ROLLS) {
            return false;
        }
        if ($game['rolls'] === 0 || $game['announced'] !== null) {
            return true;
        }
        // Rolling on must leave a cell to write: hand cells are gone after this roll, announce cells need an announcement.
        foreach (self::writable($game, $player) as [$column]) {
            if ($column !== 'hand') {
                return true;
            }
        }

        return false;
    }

    /**
     * Rolls every die that is not held (all six on the first roll of a turn).
     *
     * @param Game $game
     * @param Closure(int, int): int $randomInt
     * @return Game
     */
    public static function roll(array $game, int $player, Closure $randomInt): array
    {
        if (!self::canRoll($game, $player)) {
            $mustAnnounce = $game['turn'] === $player && $game['rolls'] > 0 && $game['rolls'] < self::MAX_ROLLS && $game['winner'] === null;
            throw new HttpException(409, $mustAnnounce ? 'Only announce cells are left: announce a row before you roll again' : 'You cannot roll now');
        }
        $dice = [];
        for ($die = 0; $die < self::DICE; $die++) {
            $dice[] = $game['rolls'] > 0 && $game['held'][$die] ? $game['dice'][$die] : $randomInt(1, self::FACES);
        }
        $game['dice'] = $dice;
        $game['rolls']++;
        $game['rolled']++;

        return $game;
    }

    /**
     * Which dice stay for the next roll.
     *
     * @param Game $game
     * @param list<bool> $held one flag per die
     * @return Game
     */
    public static function hold(array $game, int $player, array $held): array
    {
        if (count($held) !== self::DICE) {
            throw new HttpException(422, 'Invalid dice');
        }
        if ($game['winner'] !== null || $game['turn'] !== $player || $game['rolls'] === 0 || $game['rolls'] >= self::MAX_ROLLS) {
            throw new HttpException(409, 'You cannot hold dice now');
        }
        $game['held'] = $held;

        return $game;
    }

    /**
     * @param Game $game
     * @return Game
     */
    public static function announce(array $game, int $player, string $row): array
    {
        if (!in_array($row, self::ROWS, true)) {
            throw new HttpException(422, 'Invalid row');
        }
        if (!in_array($row, self::announceable($game, $player), true)) {
            throw new HttpException(409, 'A free row of the announce column is announced right after the first roll');
        }
        $game['announced'] = $row;

        return $game;
    }

    /**
     * Writes what the dice score in one cell of $player's sheet, which ends the turn (or the game).
     *
     * @param Game $game
     * @return Game
     */
    public static function write(array $game, int $player, string $column, string $row): array
    {
        if (!in_array($column, $game['columns'], true) || !in_array($row, self::ROWS, true)) {
            throw new HttpException(422, 'Invalid cell');
        }
        if (!in_array([$column, $row], self::writable($game, $player), true)) {
            throw new HttpException(409, self::whyNot($game, $player, $column, $row));
        }
        $score = self::score($row, $game['dice'], $game['rolls']);
        $sheet = $game['sheets'][$player];
        $sheet[$column][$row] = $score;
        $game['sheets'] = $player === 0 ? [$sheet, $game['sheets'][1]] : [$game['sheets'][0], $sheet];
        $game['last'] = ['player' => $player, 'column' => $column, 'row' => $row, 'score' => $score];
        [$game['dice'], $game['held'], $game['rolls'], $game['announced']] = [[], array_fill(0, self::DICE, false), 0, null];
        if (self::isFull($game['sheets'][0], $game['columns']) && self::isFull($game['sheets'][1], $game['columns'])) {
            $totals = [self::sums($game['sheets'][0], $game['columns'])['total'], self::sums($game['sheets'][1], $game['columns'])['total']];
            $game['winner'] = match ($totals[0] <=> $totals[1]) {
                1 => 0,
                -1 => 1,
                default => self::DRAW,
            };
        } else {
            $game['turn'] = 1 - $player;
        }

        return $game;
    }

    /** @param Game $game */
    private static function whyNot(array $game, int $player, string $column, string $row): string
    {
        return match (true) {
            $game['winner'] !== null || $game['turn'] !== $player => 'It is not your turn',
            $game['rolls'] === 0 => 'Roll the dice first',
            isset($game['sheets'][$player][$column][$row]) => 'That cell is already written',
            $game['announced'] !== null => 'You announced a row: write it in the announce column',
            $column === 'announce' => 'The announce column is written only in a row announced after the first roll',
            $column === 'hand' => 'The hand column takes only the first roll',
            $column === 'down' => 'The ↓ column is filled from the top down',
            default => 'The ↑ column is filled from the bottom up',
        };
    }

    /**
     * The rows of a column of $player's sheet that are not written yet, top to bottom.
     *
     * @param Game $game
     * @return list<string>
     */
    private static function free(array $game, int $player, string $column): array
    {
        $written = $game['sheets'][$player][$column] ?? [];

        return array_values(array_filter(self::ROWS, static fn (string $row): bool => !isset($written[$row])));
    }

    /**
     * @param Sheet $sheet
     * @param list<string> $columns
     */
    public static function isFull(array $sheet, array $columns): bool
    {
        $cells = 0;
        foreach ($columns as $column) {
            $cells += count($sheet[$column] ?? []);
        }

        return $cells === count($columns) * count(self::ROWS);
    }

    /**
     * The sums of every column of a sheet, and its total.
     *
     * @param Sheet $sheet
     * @param list<string> $columns
     * @return array{columns: array<string, ColumnSums>, total: int}
     */
    public static function sums(array $sheet, array $columns): array
    {
        $sums = [];
        $total = 0;
        foreach ($columns as $column) {
            $cells = $sheet[$column] ?? [];
            $upper = array_sum(array_intersect_key($cells, array_flip(array_slice(self::ROWS, 0, self::FACES))));
            $bonus = $upper >= self::BONUS_AT ? self::BONUS : 0;
            $middle = isset($cells['ones'], $cells['max'], $cells['min']) ? ($cells['max'] - $cells['min']) * $cells['ones'] : 0;
            $lower = array_sum(array_intersect_key($cells, array_flip(self::LOWER)));
            $sums[$column] = ['upper' => $upper, 'bonus' => $bonus, 'middle' => $middle, 'lower' => $lower, 'total' => $upper + $bonus + $middle + $lower];
            $total += $sums[$column]['total'];
        }

        return ['columns' => $sums, 'total' => $total];
    }
}
