<?php

declare(strict_types=1);

namespace BlazingSun\Api\Dominoes;

use BlazingSun\Api\Http\HttpException;
use Closure;

/**
 * The rules of classic dominoes for two players. A round is plain data; every function returns the changed round.
 *
 * A tile is [low, high]. The table is a grid of cells; a domino on it covers two neighbouring cells: its low number
 * lies on (x, y) and its high number on the next cell in direction `dir` (0 right, 1 down, 2 left, 3 up).
 *
 * The dominoes lie in two rows (a "double tail"), never one after another: a new domino puts its matching number
 * beside the open end, in the other row, and lies half a domino further. The line of dominoes has two `ends`: the
 * number that is open there and the cell it lies on, where the line is heading (dx, dy), on which side the other
 * row is (sx, sy; 0, 0 while either side may become it) and how many dominoes in a row lie in that direction
 * (`run`). After STRAIGHT_BEFORE_TURN of them a domino may also turn the line: it stands just after the end, across
 * both rows (never out into a third one), and the line goes on towards the side the next domino would have gone to,
 * again in two rows: the turned domino's and the one beyond it.
 *
 * `open` is the rule for the first tile: one given double, any 'double', or 'any' tile. `passed`: the player whose
 * turn was passed last, because they could neither play nor buy (null after a domino was played). `winner`: null
 * while the round is played, then the player (0 or 1) or -1 for a draw.
 *
 * @phpstan-type Tile array{0: int, 1: int}
 * @phpstan-type Placed array{tile: Tile, x: int, y: int, dir: int}
 * @phpstan-type End array{value: int, x: int, y: int, dx: int, dy: int, sx: int, sy: int, run: int}
 * @phpstan-type Round array{hands: array{0: list<Tile>, 1: list<Tile>}, pile: list<Tile>, table: list<Placed>, ends: list<End>, cols: int, rows: int, turn: int, open: Tile|'double'|'any', passed: ?int, winner: ?int}
 * @phpstan-type Move array{tile: Tile, end: int}
 */
final class DominoGame
{
    /** The highest double of the smallest and of the largest set. */
    public const int MIN_SIZE = 4;
    public const int MAX_SIZE = 16;

    private const int HAND = 10;

    /** The last tiles of the pile are never bought. */
    public const int PILE_KEPT = 3;

    public const int DRAW = -1;

    private const int DOUBLE_BLANK_POINTS = 20;

    /** The line of dominoes may turn only after this many dominoes in a row lie straight. */
    public const int STRAIGHT_BEFORE_TURN = 3;

    /** dir => the step from a domino's low number to its high one. */
    private const array STEPS = [[1, 0], [0, 1], [-1, 0], [0, -1]];

    /**
     * Shuffles the double-$size set and deals a new round.
     *
     * @param ?int $loser who lost the round before (null: first round, DRAW: nobody)
     * @param Closure(int, int): int $randomInt
     * @return Round
     */
    public static function deal(int $size, ?int $loser, Closure $randomInt): array
    {
        if ($size < self::MIN_SIZE || $size > self::MAX_SIZE) {
            throw new HttpException(422, 'Invalid set of dominoes');
        }
        $tiles = [];
        for ($high = 0; $high <= $size; $high++) {
            for ($low = 0; $low <= $high; $low++) {
                $tiles[] = [$low, $high];
            }
        }
        // Fisher–Yates
        for ($i = count($tiles) - 1; $i > 0; $i--) {
            $j = $randomInt(0, $i);
            [$tiles[$i], $tiles[$j]] = [$tiles[$j], $tiles[$i]];
        }
        // The small sets do not have 2 × 10 tiles and three to keep.
        $hand = min(self::HAND, intdiv(count($tiles) - self::PILE_KEPT, 2));
        $hands = [array_slice($tiles, 0, $hand), array_slice($tiles, $hand, $hand)];
        [$turn, $open] = self::opener($hands, $loser);

        // A bigger set needs a bigger table.
        return ['hands' => $hands, 'pile' => array_slice($tiles, 2 * $hand), 'table' => [], 'ends' => [], 'cols' => 24 + 2 * $size, 'rows' => 12 + $size, 'turn' => $turn, 'open' => $open, 'passed' => null, 'winner' => null];
    }

    /**
     * Who puts down the first tile, and which one. First round (or after a draw): whoever holds the highest double,
     * with that double. Later: the loser with any double; without one the winner with a double; else the loser with
     * any tile.
     *
     * @param array{0: list<Tile>, 1: list<Tile>} $hands
     * @return array{0: int, 1: Tile|'double'|'any'}
     */
    public static function opener(array $hands, ?int $loser): array
    {
        $best = [self::highestDouble($hands[0]), self::highestDouble($hands[1])];
        if ($loser === 0 || $loser === 1) {
            return match (true) {
                $best[$loser] >= 0 => [$loser, 'double'],
                $best[1 - $loser] >= 0 => [1 - $loser, 'double'],
                default => [$loser, 'any'],
            };
        }
        if ($best[0] < 0 && $best[1] < 0) {
            return [0, 'any'];
        }
        $player = $best[1] > $best[0] ? 1 : 0;

        return [$player, [$best[$player], $best[$player]]];
    }

    /**
     * What $player may put down now.
     *
     * @param Round $round
     * @return list<Move>
     */
    public static function moves(array $round, int $player): array
    {
        if ($round['winner'] !== null || $round['turn'] !== $player) {
            return [];
        }
        $moves = [];
        $open = $round['open'];
        foreach ($round['hands'][$player] as $tile) {
            if ($round['table'] === []) {
                if ($open === 'any' || ($open === 'double' && $tile[0] === $tile[1]) || $open === $tile) {
                    $moves[] = ['tile' => $tile, 'end' => 0];
                }
                continue;
            }
            foreach ($round['ends'] as $index => $end) {
                if (in_array($end['value'], $tile, true)) {
                    $moves[] = ['tile' => $tile, 'end' => $index];
                }
            }
        }

        return $moves;
    }

    /**
     * Buying: only on your turn, when you cannot play or already bought this turn, while more than three tiles are left.
     *
     * @param Round $round
     */
    public static function canDraw(array $round, int $player): bool
    {
        return $round['winner'] === null && $round['turn'] === $player && count($round['pile']) > self::PILE_KEPT;
    }

    /**
     * Puts a domino of $player on the table: its low number on ($x, $y), its high number one cell further in $dir.
     *
     * @param Round $round
     * @param Tile $tile
     * @return Round
     */
    public static function play(array $round, int $player, array $tile, int $x, int $y, int $dir): array
    {
        if (!in_array($tile, array_column(self::moves($round, $player), 'tile'), true)) {
            throw new HttpException(409, 'That domino cannot be played now');
        }
        $step = self::STEPS[$dir] ?? throw new HttpException(422, 'Invalid direction');
        $cells = [[$x, $y], [$x + $step[0], $y + $step[1]]];
        $taken = self::taken($round);
        foreach ($cells as $cell) {
            if (!self::isFree($round, $taken, $cell[0], $cell[1])) {
                throw new HttpException(409, 'The domino must lie on free cells of the table');
            }
        }
        // The first domino opens two ends, each heading away from the other half, with the second row on either side.
        $round['ends'] = $round['ends'] === []
            ? [self::end($tile[0], $cells[0], [-$step[0], -$step[1]], [0, 0], 1), self::end($tile[1], $cells[1], $step, [0, 0], 1)]
            : self::join($round['ends'], $tile, $cells);
        $round['table'][] = ['tile' => $tile, 'x' => $x, 'y' => $y, 'dir' => $dir];
        $taken = self::taken($round);
        foreach ($round['ends'] as $end) {
            if (!self::hasRoom($round, $taken, $end)) {
                throw new HttpException(409, 'Leave room for the next domino at both ends');
            }
        }
        $hand = $round['hands'][$player];
        unset($hand[(int) array_search($tile, $hand, true)]);
        $round['hands'][$player] = array_values($hand);
        /** @var Round $round the hand of one player changed, the shape did not */
        $round['passed'] = null;
        if ($hand === []) {
            $round['winner'] = $player;

            return $round;
        }

        return self::passIfStuck(self::endTurn($round));
    }

    /**
     * Buys one tile from the pile; the turn stays.
     *
     * @param Round $round
     * @return Round
     */
    public static function draw(array $round, int $player): array
    {
        if (!self::canDraw($round, $player)) {
            throw new HttpException(409, 'You cannot buy a domino now');
        }
        $tile = array_pop($round['pile']);
        assert($tile !== null);
        $round['hands'][$player][] = $tile;
        /** @var Round $bought the hand of one player grew, the shape did not change */
        $bought = $round;

        return self::passIfStuck($bought);
    }

    /**
     * Passes the turn of a player who can neither play nor buy (the game does it by itself, see passIfStuck). When
     * the other player is stuck as well the round is blocked: the hand that counts fewer points wins.
     *
     * @param Round $round
     * @return Round
     */
    public static function pass(array $round, int $player): array
    {
        if ($round['winner'] !== null || $round['turn'] !== $player || self::moves($round, $player) !== [] || self::canDraw($round, $player)) {
            throw new HttpException(409, 'You cannot pass now');
        }
        $round = self::endTurn($round);
        $round['passed'] = $player;
        $other = 1 - $player;
        if (self::moves($round, $other) === [] && !self::canDraw($round, $other)) {
            $pips = [self::points($round['hands'][0]), self::points($round['hands'][1])];
            $round['winner'] = match ($pips[0] <=> $pips[1]) {
                -1 => 0,
                1 => 1,
                default => self::DRAW,
            };
        }

        return $round;
    }

    /**
     * Nobody has to say "pass": a player who is to play but can neither play nor buy is passed at once.
     *
     * @param Round $round
     * @return Round
     */
    private static function passIfStuck(array $round): array
    {
        $player = $round['turn'];
        $stuck = $round['winner'] === null && self::moves($round, $player) === [] && !self::canDraw($round, $player);

        return $stuck ? self::pass($round, $player) : $round;
    }

    /**
     * @param Round $round
     * @return Round
     */
    private static function endTurn(array $round): array
    {
        $round['turn'] = 1 - $round['turn'];

        return $round;
    }

    /**
     * How a domino may lie at an end: where its matching number goes (the step from the end's cell) and where its
     * other number goes from there. Always beside the end and on in the direction of the line; after enough
     * dominoes in a row, once the side of the second row is known, also just after the end and across into that
     * row, which turns the line towards that side.
     *
     * @param End $end
     * @return list<array{0: array{0: int, 1: int}, 1: array{0: int, 1: int}}>
     */
    private static function ways(array $end): array
    {
        $heading = [$end['dx'], $end['dy']];
        $sides = [$end['sx'], $end['sy']] === [0, 0] ? [[-$end['dy'], $end['dx']], [$end['dy'], -$end['dx']]] : [[$end['sx'], $end['sy']]];
        $ways = [];
        foreach ($sides as $side) {
            $ways[] = [$side, $heading];
        }
        if ($end['run'] >= self::STRAIGHT_BEFORE_TURN && [$end['sx'], $end['sy']] !== [0, 0]) {
            $ways[] = [$heading, [$end['sx'], $end['sy']]];
        }

        return $ways;
    }

    /**
     * The ends after $tile was laid on $cells (its low and high number): one of its numbers lies at an end that shows
     * the same number, in one of the ways a domino may lie there.
     *
     * @param list<End> $ends
     * @param Tile $tile
     * @param array{0: array{0: int, 1: int}, 1: array{0: int, 1: int}} $cells
     * @return list<End>
     */
    private static function join(array $ends, array $tile, array $cells): array
    {
        $turnsTooEarly = false;
        foreach ($ends as $index => $end) {
            foreach ([0, 1] as $half) {
                $beside = [$cells[$half][0] - $end['x'], $cells[$half][1] - $end['y']];
                $lies = [$cells[1 - $half][0] - $cells[$half][0], $cells[1 - $half][1] - $cells[$half][1]];
                if ($tile[$half] !== $end['value']) {
                    continue;
                }
                if (!in_array([$beside, $lies], self::ways($end), true)) {
                    $turnsTooEarly = $turnsTooEarly || in_array([$beside, $lies], self::ways([...$end, 'run' => self::STRAIGHT_BEFORE_TURN]), true);
                    continue;
                }
                $straight = $lies === [$end['dx'], $end['dy']];
                // Going on, the next domino lies back in the row of this end; after a turn, in the column beyond the
                // turned domino (the way the line was heading).
                $ends[$index] = self::end($tile[1 - $half], $cells[1 - $half], $lies, $straight ? [-$beside[0], -$beside[1]] : $beside, $straight ? $end['run'] + 1 : 1);
                // The second domino chooses the side of the second row for the other end of the first one too.
                $other = $ends[1 - $index];
                if ($straight && $end['run'] === 1 && $other['run'] === 1 && [$other['sx'], $other['sy'], $other['dx'], $other['dy']] === [0, 0, -$end['dx'], -$end['dy']]) {
                    $ends[1 - $index] = [...$other, 'sx' => $beside[0], 'sy' => $beside[1]];
                }

                return $ends;
            }
        }

        throw new HttpException(409, $turnsTooEarly
            ? sprintf('The line can turn only after %d dominoes in a row', self::STRAIGHT_BEFORE_TURN)
            : 'Dominoes lie in two rows: put the matching number beside an open end, half a domino further');
    }

    /**
     * @param array{0: int, 1: int} $cell
     * @param array{0: int, 1: int} $heading where the line goes on from here
     * @param array{0: int, 1: int} $side where the other row is ([0, 0]: on either side)
     * @return End
     */
    private static function end(int $value, array $cell, array $heading, array $side, int $run): array
    {
        return ['value' => $value, 'x' => $cell[0], 'y' => $cell[1], 'dx' => $heading[0], 'dy' => $heading[1], 'sx' => $side[0], 'sy' => $side[1], 'run' => $run];
    }

    /**
     * The cells under the dominoes on the table.
     *
     * @param Round $round
     * @return array<string, true> "x,y" => true
     */
    private static function taken(array $round): array
    {
        $taken = [];
        foreach ($round['table'] as $placed) {
            [$dx, $dy] = self::STEPS[$placed['dir']];
            $taken[$placed['x'] . ',' . $placed['y']] = true;
            $taken[($placed['x'] + $dx) . ',' . ($placed['y'] + $dy)] = true;
        }

        return $taken;
    }

    /**
     * @param Round $round
     * @param array<string, true> $taken
     */
    private static function isFree(array $round, array $taken, int $x, int $y): bool
    {
        return $x >= 0 && $y >= 0 && $x < $round['cols'] && $y < $round['rows'] && !isset($taken["$x,$y"]);
    }

    /**
     * Whether one more domino fits at this end: free cells for one of the ways a domino may lie there.
     * shortcut: nothing stops a table so crowded that no domino fits anywhere; grow the table if games get there.
     *
     * @param Round $round
     * @param array<string, true> $taken
     * @param End $end
     */
    private static function hasRoom(array $round, array $taken, array $end): bool
    {
        foreach (self::ways($end) as [$beside, $lies]) {
            $x = $end['x'] + $beside[0];
            $y = $end['y'] + $beside[1];
            if (self::isFree($round, $taken, $x, $y) && self::isFree($round, $taken, $x + $lies[0], $y + $lies[1])) {
                return true;
            }
        }

        return false;
    }

    /** @param list<Tile> $hand */
    private static function highestDouble(array $hand): int
    {
        $best = -1;
        foreach ($hand as [$low, $high]) {
            if ($low === $high) {
                $best = max($best, $high);
            }
        }

        return $best;
    }

    /**
     * What the dominoes left in a hand count: their pips, and 20 for the double blank.
     *
     * @param list<Tile> $hand
     */
    public static function points(array $hand): int
    {
        $points = 0;
        foreach ($hand as $tile) {
            $points += $tile === [0, 0] ? self::DOUBLE_BLANK_POINTS : $tile[0] + $tile[1];
        }

        return $points;
    }
}
