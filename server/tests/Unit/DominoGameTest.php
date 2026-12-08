<?php

declare(strict_types=1);

namespace BlazingSun\Api\Tests\Unit;

use BlazingSun\Api\Dominoes\DominoGame;
use BlazingSun\Api\Http\HttpException;
use PHPUnit\Framework\TestCase;

/** @phpstan-import-type Round from DominoGame */
final class DominoGameTest extends TestCase
{
    /**
     * @param array<string, mixed> $with
     * @return Round
     */
    private static function round(array $with): array
    {
        /** @var Round */
        return [...['hands' => [[], []], 'pile' => [], 'table' => [], 'ends' => [], 'cols' => 36, 'rows' => 18, 'turn' => 0, 'open' => 'any', 'passed' => null, 'winner' => null], ...$with];
    }

    /**
     * A table with the domino 3–4 lying in its middle: the 3 on (10, 5), the 4 to the right of it on (11, 5). The
     * line goes on to the left of the 3 and to the right of the 4.
     *
     * @param array<string, mixed> $with
     * @return Round
     */
    private static function started(array $with): array
    {
        return self::round([
            'table' => [['tile' => [3, 4], 'x' => 10, 'y' => 5, 'dir' => 0]],
            'ends' => [['value' => 3, 'x' => 10, 'y' => 5, 'dx' => -1, 'dy' => 0, 'sx' => 0, 'sy' => 0, 'run' => 1], ['value' => 4, 'x' => 11, 'y' => 5, 'dx' => 1, 'dy' => 0, 'sx' => 0, 'sy' => 0, 'run' => 1]],
            ...$with,
        ]);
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

    public function testDealsTenTilesEachFromTheWholeSet(): void
    {
        // The double-five set has 21 tiles: nine each, so three stay in the pile.
        foreach ([5 => [21, 9], 6 => [28, 10], 12 => [91, 10], 16 => [153, 10]] as $size => [$tiles, $hand]) {
            $round = DominoGame::deal($size, null, random_int(...));
            self::assertCount($hand, $round['hands'][0]);
            self::assertCount($hand, $round['hands'][1]);
            $all = [...$round['hands'][0], ...$round['hands'][1], ...$round['pile']];
            self::assertCount($tiles, array_unique(array_map(json_encode(...), $all)), "double-$size");
        }
        // The double-four set has 15 tiles: six each, so the three that are never bought stay.
        $small = DominoGame::deal(4, null, random_int(...));
        self::assertCount(6, $small['hands'][0]);
        self::assertCount(3, $small['pile']);
        $this->assertFails(422, static fn () => DominoGame::deal(3, null, random_int(...)));
        $this->assertFails(422, static fn () => DominoGame::deal(17, null, random_int(...)));
    }

    public function testTheHighestDoubleOpensTheFirstRound(): void
    {
        $hands = [[[1, 1], [2, 6]], [[0, 3], [5, 5], [2, 2]]];
        self::assertSame([1, [5, 5]], DominoGame::opener($hands, null));
        self::assertSame([0, 'any'], DominoGame::opener([[[1, 2]], [[3, 4]]], null), 'nobody has a double');
        $round = self::round(['hands' => $hands, 'turn' => 1, 'open' => [5, 5]]);
        self::assertSame([['tile' => [5, 5], 'end' => 0]], DominoGame::moves($round, 1));
        self::assertSame([], DominoGame::moves($round, 0), 'not their turn');
    }

    public function testTheLoserOpensTheNextRoundWithAnyDouble(): void
    {
        $doubles = [[1, 1], [0, 4]];
        $plain = [[1, 2], [0, 4]];
        self::assertSame([1, 'double'], DominoGame::opener([[[6, 6]], $doubles], 1), 'even with a smaller double');
        self::assertSame([0, 'double'], DominoGame::opener([$doubles, $plain], 1), 'the winner, when the loser has none');
        self::assertSame([1, 'any'], DominoGame::opener([$plain, $plain], 1), 'no doubles at all');
        self::assertSame([0, [1, 1]], DominoGame::opener([$doubles, $plain], -1), 'after a draw: like the first round');
        self::assertSame([['tile' => [1, 1], 'end' => 0]], DominoGame::moves(self::round(['hands' => [$doubles, $plain], 'open' => 'double']), 0));
    }

    public function testTheFirstDominoGoesAnywhereOnTheTableAndOpensTwoEnds(): void
    {
        $round = self::round(['hands' => [[[2, 5], [1, 1]], [[5, 6]]]]);
        $this->assertFails(409, static fn () => DominoGame::play($round, 0, [2, 5], 35, 0, 0)); // half of it off the table
        $this->assertFails(422, static fn () => DominoGame::play($round, 0, [2, 5], 10, 5, 4));
        $this->assertFails(409, static fn () => DominoGame::play($round, 1, [5, 6], 10, 5, 0)); // not their turn

        $round = DominoGame::play($round, 0, [2, 5], 10, 5, 1);
        self::assertSame([['tile' => [2, 5], 'x' => 10, 'y' => 5, 'dir' => 1]], $round['table']);
        // Each end heads away from the other half, and the first domino is the first of its row.
        self::assertSame([
            ['value' => 2, 'x' => 10, 'y' => 5, 'dx' => 0, 'dy' => -1, 'sx' => 0, 'sy' => 0, 'run' => 1],
            ['value' => 5, 'x' => 10, 'y' => 6, 'dx' => 0, 'dy' => 1, 'sx' => 0, 'sy' => 0, 'run' => 1],
        ], $round['ends']);
        self::assertSame(1, $round['turn']);
        self::assertSame([[1, 1]], $round['hands'][0]);
    }

    public function testDominoesLieInTwoRowsNeverOneAfterAnother(): void
    {
        $round = self::started(['hands' => [[[3, 5], [1, 4], [6, 6]], [[0, 0]]]]);
        self::assertSame([['tile' => [3, 5], 'end' => 0], ['tile' => [1, 4], 'end' => 1]], DominoGame::moves($round, 0));
        $this->assertFails(409, static fn () => DominoGame::play($round, 0, [6, 6], 12, 5, 0)); // matches no end
        $this->assertFails(409, static fn () => DominoGame::play($round, 0, [3, 5], 10, 5, 3)); // on a taken cell
        $this->assertFails(409, static fn () => DominoGame::play($round, 0, [3, 5], 20, 5, 0)); // away from the line
        $this->assertFails(409, static fn () => DominoGame::play($round, 0, [3, 5], 9, 6, 0)); // its 5, not its 3, beside the 3
        $this->assertFails(409, static fn () => DominoGame::play($round, 0, [3, 5], 9, 5, 2)); // in line, after the 3

        // The 3 under the open 3, the domino half a domino further: the second row is below, the first one above it.
        $below = DominoGame::play($round, 0, [3, 5], 10, 6, 2);
        self::assertSame(['value' => 5, 'x' => 9, 'y' => 6, 'dx' => -1, 'dy' => 0, 'sx' => 0, 'sy' => -1, 'run' => 2], $below['ends'][0]);
        // And so it is at the other end of the first domino: two rows, not three.
        self::assertSame(['value' => 4, 'x' => 11, 'y' => 5, 'dx' => 1, 'dy' => 0, 'sx' => 0, 'sy' => 1, 'run' => 1], $below['ends'][1]);
        $this->assertFails(409, static fn () => DominoGame::play([...$below, 'turn' => 0], 0, [1, 4], 12, 4, 2));
        // Above the open 3 is as good: the first domino has no second row yet.
        self::assertSame(['value' => 5, 'x' => 9, 'y' => 4, 'dx' => -1, 'dy' => 0, 'sx' => 0, 'sy' => 1, 'run' => 2], DominoGame::play($round, 0, [3, 5], 10, 4, 2)['ends'][0]);
    }

    public function testTheNextDominoGoesBackToTheOtherRow(): void
    {
        // The 3–5 lies under the 3–4, half a domino to the left: its open 5 on (9, 6), the first row above it.
        $round = self::started([
            'hands' => [[[5, 6], [0, 0]], [[0, 0]]],
            'table' => [['tile' => [3, 4], 'x' => 10, 'y' => 5, 'dir' => 0], ['tile' => [3, 5], 'x' => 10, 'y' => 6, 'dir' => 2]],
            'ends' => [['value' => 5, 'x' => 9, 'y' => 6, 'dx' => -1, 'dy' => 0, 'sx' => 0, 'sy' => -1, 'run' => 2], ['value' => 4, 'x' => 11, 'y' => 5, 'dx' => 1, 'dy' => 0, 'sx' => 0, 'sy' => 0, 'run' => 1]],
        ]);
        $this->assertFails(409, static fn () => DominoGame::play($round, 0, [5, 6], 9, 7, 2)); // a third row
        $this->assertFails(409, static fn () => DominoGame::play($round, 0, [5, 6], 8, 6, 2)); // in line
        $back = DominoGame::play($round, 0, [5, 6], 9, 5, 2);
        self::assertSame(['value' => 6, 'x' => 8, 'y' => 5, 'dx' => -1, 'dy' => 0, 'sx' => 0, 'sy' => 1, 'run' => 3], $back['ends'][0]);
    }

    /**
     * The ends of started() after $run dominoes in a row at the 4, whose second row is on side $sy (1 below, -1 above).
     *
     * @return list<array<string, int>>
     */
    private static function longLine(int $run, int $sy): array
    {
        return [['value' => 3, 'x' => 10, 'y' => 5, 'dx' => -1, 'dy' => 0, 'sx' => 0, 'sy' => 0, 'run' => 1], ['value' => 4, 'x' => 11, 'y' => 5, 'dx' => 1, 'dy' => 0, 'sx' => 0, 'sy' => $sy, 'run' => $run]];
    }

    public function testTheLineTurnsOnlyAfterThreeDominoesInARow(): void
    {
        $hands = ['hands' => [[[1, 4], [6, 6]], [[1, 1]]]];
        // Standing across both rows just after the open 4: its 4 on (12, 5), its 1 below on (12, 6).
        $turn = static fn (int $run): array => DominoGame::play(self::started([...$hands, 'ends' => self::longLine($run, 1)]), 0, [1, 4], 12, 6, 3);
        $this->assertFails(409, static fn () => $turn(1));
        $this->assertFails(409, static fn () => $turn(2));
        self::assertSame(['tile' => [1, 4], 'x' => 12, 'y' => 6, 'dir' => 3], $turn(3)['table'][1]);
    }

    public function testATurnStaysInTheTwoRowsAndGoesWhereTheNextDominoWouldHaveGone(): void
    {
        $hands = ['hands' => [[[1, 4], [6, 6]], [[1, 1]]]];
        // The next domino would go to the row below: the turn stands across both rows and the line goes on down, in
        // two columns again (the turned domino's and the one beyond it).
        $down = DominoGame::play(self::started([...$hands, 'ends' => self::longLine(3, 1)]), 0, [1, 4], 12, 6, 3);
        self::assertSame(['value' => 1, 'x' => 12, 'y' => 6, 'dx' => 0, 'dy' => 1, 'sx' => 1, 'sy' => 0, 'run' => 1], $down['ends'][1]);
        // The row above: the turn goes up.
        $up = DominoGame::play(self::started([...$hands, 'ends' => self::longLine(3, -1)]), 0, [1, 4], 12, 4, 1);
        self::assertSame(['value' => 1, 'x' => 12, 'y' => 4, 'dx' => 0, 'dy' => -1, 'sx' => 1, 'sy' => 0, 'run' => 1], $up['ends'][1]);
        // Never out into a third row, never against the open side, never back along the line.
        $long = self::started([...$hands, 'ends' => self::longLine(3, 1)]);
        $this->assertFails(409, static fn () => DominoGame::play($long, 0, [1, 4], 11, 7, 3));
        $this->assertFails(409, static fn () => DominoGame::play($long, 0, [1, 4], 12, 4, 1));
        $this->assertFails(409, static fn () => DominoGame::play($long, 0, [1, 4], 10, 6, 0));
        // After the turn the next domino lies in the column beyond, half a domino further down.
        $next = DominoGame::play([...$down, 'turn' => 0, 'hands' => [[[1, 6], [0, 0]], [[1, 1]]]], 0, [1, 6], 13, 6, 1);
        self::assertSame(['value' => 6, 'x' => 13, 'y' => 7, 'dx' => 0, 'dy' => 1, 'sx' => -1, 'sy' => 0, 'run' => 2], $next['ends'][1]);
    }

    public function testAPlayerWhoCanNeitherPlayNorBuyIsPassedWithoutAsking(): void
    {
        // After a domino was played: the other player is stuck, so the turn comes back.
        $round = DominoGame::play(self::started(['hands' => [[[4, 6], [6, 6]], [[0, 0]]]]), 0, [4, 6], 11, 6, 0);
        self::assertSame([0, 1, null], [$round['turn'], $round['passed'], $round['winner']]);
        self::assertNull(DominoGame::play($round, 0, [6, 6], 12, 5, 0)['passed']);

        // Both are stuck: the round is blocked, and the hand that counts less wins.
        $blocked = DominoGame::play(self::started(['hands' => [[[4, 6], [1, 1]], [[0, 1]]]]), 0, [4, 6], 11, 6, 0);
        self::assertSame(1, $blocked['winner']);

        // After buying the last domino that may be bought, still without one to play.
        $bought = DominoGame::draw(self::started(['hands' => [[[0, 0]], [[4, 5]]], 'pile' => [[2, 2], [5, 5], [6, 6], [1, 1]]]), 0);
        self::assertSame([1, 0], [$bought['turn'], $bought['passed']]);
        self::assertCount(2, $bought['hands'][0]);
    }

    public function testADominoMustLeaveRoomAtBothEnds(): void
    {
        // The line lies along the top edge. The 4–5 under its 4 leaves the 5 on (5, 1), and the next domino would go
        // back to the top row, on (5, 0) and (6, 0): unless something lies there.
        $corner = static fn (array $more): array => self::round([
            'hands' => [[[4, 5], [0, 0]], [[0, 0]]],
            'table' => [['tile' => [3, 4], 'x' => 3, 'y' => 0, 'dir' => 0], ...$more],
            'ends' => [['value' => 3, 'x' => 3, 'y' => 0, 'dx' => -1, 'dy' => 0, 'sx' => 0, 'sy' => 0, 'run' => 1], ['value' => 4, 'x' => 4, 'y' => 0, 'dx' => 1, 'dy' => 0, 'sx' => 0, 'sy' => 0, 'run' => 2]],
        ]);
        self::assertCount(2, DominoGame::play($corner([]), 0, [4, 5], 4, 1, 0)['table']);
        $this->assertFails(409, static fn () => DominoGame::play($corner([['tile' => [1, 2], 'x' => 6, 'y' => 0, 'dir' => 0]]), 0, [4, 5], 4, 1, 0));
    }

    public function testPlayingTheLastTileWinsTheRound(): void
    {
        $round = DominoGame::play(self::started(['hands' => [[[4, 6]], [[0, 0]]]]), 0, [4, 6], 11, 6, 0);
        self::assertSame(0, $round['winner']);
        self::assertSame([], DominoGame::moves($round, 1));
        $this->assertFails(409, static fn () => DominoGame::draw($round, 1));
    }

    public function testBuyingOneByOneWhileStuckButNeverTheLastThree(): void
    {
        $round = self::started(['hands' => [[[0, 0]], [[1, 1]]], 'pile' => [[2, 2], [5, 5], [6, 6], [1, 3], [0, 4]]]);
        $this->assertFails(409, static fn () => DominoGame::pass($round, 0)); // buying is still possible
        $round = DominoGame::draw($round, 0);
        self::assertSame([[0, 0], [0, 4]], $round['hands'][0]);
        self::assertSame(0, $round['turn']);
        // A playable tile came, but whoever started buying may keep buying.
        self::assertTrue(DominoGame::canDraw($round, 0));
        $round = DominoGame::draw($round, 0);
        self::assertCount(3, $round['pile']);
        self::assertFalse(DominoGame::canDraw($round, 0));
        $this->assertFails(409, static fn () => DominoGame::draw($round, 0));

        $free = self::started(['hands' => [[[4, 4]], [[1, 1]]], 'pile' => [[2, 2], [5, 5], [6, 6], [1, 3]]]);
        self::assertTrue(DominoGame::canDraw($free, 0), 'a player who can play may buy as well');
        self::assertFalse(DominoGame::canDraw($round, 1), 'not their turn');
    }

    public function testADominoCountsItsPipsAndTheDoubleBlankTwenty(): void
    {
        self::assertSame(16, DominoGame::points([[8, 8]]));
        self::assertSame(8, DominoGame::points([[3, 5]]));
        self::assertSame(20, DominoGame::points([[0, 0]]));
        self::assertSame(45, DominoGame::points([[8, 8], [3, 5], [0, 0], [0, 1]]));
        self::assertSame(0, DominoGame::points([]));
    }

    public function testPassingAndABlockedRound(): void
    {
        $round = self::started(['hands' => [[[0, 0]], [[4, 5], [1, 1]]], 'pile' => [[2, 2], [5, 5], [6, 6]]]);
        $round = DominoGame::pass($round, 0);
        self::assertNull($round['winner']);
        self::assertSame(1, $round['turn']);
        $this->assertFails(409, static fn () => DominoGame::pass($round, 1)); // can play

        // Nobody can play or buy: the hand that counts less wins, and the double blank counts 20.
        self::assertSame(1, DominoGame::pass(self::started(['hands' => [[[0, 0]], [[6, 6]]]]), 0)['winner']);
        $blocked = self::started(['hands' => [[[0, 1], [1, 1]], [[6, 6]]]]);
        self::assertSame(0, DominoGame::pass($blocked, 0)['winner']);
        $tied = self::started(['hands' => [[[0, 2]], [[1, 1]]]]);
        self::assertSame(-1, DominoGame::pass($tied, 0)['winner']);
    }
}
