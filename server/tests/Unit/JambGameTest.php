<?php

declare(strict_types=1);

namespace BlazingSun\Api\Tests\Unit;

use BlazingSun\Api\Http\HttpException;
use BlazingSun\Api\Jamb\JambGame;
use Closure;
use PHPUnit\Framework\TestCase;

/** @phpstan-import-type Game from JambGame */
final class JambGameTest extends TestCase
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

    /**
     * Dice that fall as listed, one value per die rolled.
     *
     * @param list<int> $values
     * @return Closure(int, int): int
     */
    private static function dice(array $values): Closure
    {
        return static function (int $min, int $max) use (&$values): int {
            self::assertSame([1, 6], [$min, $max]);
            $value = array_shift($values);
            self::assertNotNull($value, 'more dice were rolled than the test expected');

            return $value;
        };
    }

    /**
     * Player 0 on turn after one roll that showed $dice.
     *
     * @param list<int> $dice
     * @param array<string, mixed> $with
     * @return Game
     */
    private static function rolled(array $dice, array $with = []): array
    {
        $game = JambGame::roll(JambGame::start(true, 0), 0, self::dice($dice));

        /** @var Game */
        return [...$game, ...$with];
    }

    /**
     * A sheet with every cell of $columns written (as 0), except the listed cells.
     *
     * @param list<string> $columns
     * @param list<array{0: string, 1: string}> $except
     * @return array<string, array<string, int>>
     */
    private static function fullSheet(array $columns, array $except = []): array
    {
        $sheet = [];
        foreach ($columns as $column) {
            foreach (JambGame::ROWS as $row) {
                if (!in_array([$column, $row], $except, true)) {
                    $sheet[$column][$row] = 0;
                }
            }
        }

        return $sheet;
    }

    public function testTheUpperRowsCountThatFaceAmongTheBestFiveDice(): void
    {
        self::assertSame(3, JambGame::score('ones', [1, 2, 1, 4, 1, 6], 1));
        self::assertSame(15, JambGame::score('threes', [3, 3, 3, 3, 3, 3], 1), 'five of six dice count');
        self::assertSame(30, JambGame::score('sixes', [6, 6, 6, 6, 6, 6], 2));
        self::assertSame(0, JambGame::score('fives', [1, 2, 3, 4, 6, 6], 3), 'not made: a strike');
        self::assertSame(8, JambGame::score('fours', [4, 4, 1, 2, 3, 6], 1));
    }

    public function testMaxAndMinAddTheFiveHighestAndTheFiveLowestDice(): void
    {
        self::assertSame(20, JambGame::score('max', [6, 5, 4, 3, 2, 1], 1));
        self::assertSame(15, JambGame::score('min', [6, 5, 4, 3, 2, 1], 1));
        self::assertSame(30, JambGame::score('max', [6, 6, 6, 6, 6, 1], 3));
        self::assertSame(5, JambGame::score('min', [1, 1, 1, 1, 1, 6], 2));
    }

    public function testAKentaIsWorthLessWithEveryRoll(): void
    {
        self::assertSame(66, JambGame::score('kenta', [1, 2, 3, 4, 5, 5], 1));
        self::assertSame(56, JambGame::score('kenta', [6, 2, 3, 4, 5, 1], 2));
        self::assertSame(46, JambGame::score('kenta', [2, 3, 4, 5, 6, 6], 3));
        self::assertSame(0, JambGame::score('kenta', [1, 2, 3, 4, 6, 6], 1));
    }

    public function testTrilingPokerAndJambCountTheHighestFaceThatHasEnoughDice(): void
    {
        self::assertSame(35, JambGame::score('triling', [2, 2, 2, 5, 5, 5], 1));
        self::assertSame(0, JambGame::score('triling', [1, 1, 2, 3, 4, 5], 1));
        self::assertSame(60, JambGame::score('poker', [5, 5, 5, 5, 2, 6], 2));
        self::assertSame(64, JambGame::score('poker', [6, 6, 6, 6, 6, 6], 1));
        self::assertSame(0, JambGame::score('poker', [6, 6, 6, 1, 1, 1], 1));
        self::assertSame(70, JambGame::score('jamb', [4, 4, 4, 4, 4, 1], 3));
        self::assertSame(80, JambGame::score('jamb', [6, 6, 6, 6, 6, 6], 1));
        self::assertSame(0, JambGame::score('jamb', [1, 2, 3, 4, 5, 6], 1));
    }

    public function testAFulIsThreeOfOneFaceAndTwoOfAnother(): void
    {
        self::assertSame(58, JambGame::score('ful', [6, 6, 6, 5, 5, 1], 1));
        self::assertSame(52, JambGame::score('ful', [2, 2, 2, 6, 6, 6], 1), 'the best of the two ways');
        self::assertSame(41, JambGame::score('ful', [3, 3, 3, 3, 1, 1], 2));
        self::assertSame(0, JambGame::score('ful', [4, 4, 4, 4, 4, 1], 1), 'five of a kind is not a ful');
        self::assertSame(0, JambGame::score('ful', [1, 1, 2, 2, 3, 3], 1));
    }

    public function testInvalidRowsAndDiceAreRefused(): void
    {
        $this->assertFails(422, static fn () => JambGame::score('chance', [1, 2, 3, 4, 5, 6], 1));
        $this->assertFails(422, static fn () => JambGame::score('ones', [1, 2, 3, 4, 5, 7], 1));
        $this->assertFails(422, static fn () => JambGame::score('ones', [1, 2, 3], 1));
    }

    public function testSumsGiveTheBonusAndTheMiddleScore(): void
    {
        $free = ['ones' => 4, 'twos' => 8, 'threes' => 12, 'fours' => 12, 'fives' => 10, 'sixes' => 18, 'max' => 28, 'min' => 8, 'poker' => 60, 'jamb' => 0];
        $sums = JambGame::sums(['free' => $free, 'down' => ['ones' => 3, 'max' => 25]], ['down', 'up', 'free', 'announce']);
        self::assertSame(['upper' => 64, 'bonus' => 30, 'middle' => 80, 'lower' => 60, 'total' => 234], $sums['columns']['free']);
        // Without a min the middle counts nothing yet.
        self::assertSame(['upper' => 3, 'bonus' => 0, 'middle' => 0, 'lower' => 0, 'total' => 3], $sums['columns']['down']);
        self::assertSame(['upper' => 0, 'bonus' => 0, 'middle' => 0, 'lower' => 0, 'total' => 0], $sums['columns']['up']);
        self::assertSame(237, $sums['total']);
        self::assertSame(59, JambGame::sums(['free' => [...$free, 'sixes' => 13]], ['free'])['columns']['free']['upper'], 'no bonus under 60');
    }

    public function testThePlayerOnTurnRollsSixDiceAtMostThreeTimesAndHeldDiceStay(): void
    {
        $game = JambGame::start(false, 1);
        self::assertSame(['down', 'up', 'free', 'announce'], $game['columns']);
        $this->assertFails(409, static fn () => JambGame::roll($game, 0, self::dice([])));
        $this->assertFails(409, static fn () => JambGame::write($game, 1, 'free', 'ones'));
        $this->assertFails(409, static fn () => JambGame::hold($game, 1, [true, false, false, false, false, false]));

        $game = JambGame::roll($game, 1, self::dice([1, 2, 3, 4, 5, 6]));
        self::assertSame([[1, 2, 3, 4, 5, 6], 1], [$game['dice'], $game['rolls']]);
        $game = JambGame::hold($game, 1, [true, false, true, false, false, true]);
        $game = JambGame::roll($game, 1, self::dice([6, 6, 6]));
        self::assertSame([1, 6, 3, 6, 6, 6], $game['dice']);
        $game = JambGame::roll($game, 1, self::dice([2, 2, 2]));
        self::assertSame([[1, 2, 3, 2, 2, 6], 3, 3], [$game['dice'], $game['rolls'], $game['rolled']]);
        self::assertFalse(JambGame::canRoll($game, 1));
        $this->assertFails(409, static fn () => JambGame::roll($game, 1, self::dice([1, 1, 1, 1, 1, 1])));
        $this->assertFails(422, static fn () => JambGame::hold(JambGame::roll(JambGame::start(true, 0), 0, self::dice([1, 1, 1, 1, 1, 1])), 0, [true]));
    }

    public function testWritingEndsTheTurnAndTheOtherPlayerRolls(): void
    {
        $game = JambGame::write(self::rolled([5, 5, 5, 2, 1, 1]), 0, 'free', 'fives');
        self::assertSame(['free' => ['fives' => 15]], $game['sheets'][0]);
        self::assertSame(['player' => 0, 'column' => 'free', 'row' => 'fives', 'score' => 15], $game['last']);
        self::assertSame([1, 0, [], null], [$game['turn'], $game['rolls'], $game['dice'], $game['winner']]);
        self::assertSame(array_fill(0, 6, false), $game['held']);
        $this->assertFails(409, static fn () => JambGame::roll($game, 0, self::dice([])));

        // Every turn writes one cell, never one already written.
        $again = JambGame::roll($game, 1, self::dice([1, 1, 1, 1, 1, 1]));
        $again = JambGame::write($again, 1, 'free', 'fives');
        $again = JambGame::roll($again, 0, self::dice([1, 1, 1, 1, 1, 1]));
        $this->assertFails(409, static fn () => JambGame::write($again, 0, 'free', 'fives'));
        $this->assertFails(422, static fn () => JambGame::write($again, 0, 'free', 'chance'));
        $this->assertFails(422, static fn () => JambGame::write($again, 0, 'sideways', 'ones'));
    }

    public function testTheDownColumnIsFilledFromTheTopAndTheUpColumnFromTheBottom(): void
    {
        $game = self::rolled([1, 1, 2, 3, 4, 6]);
        $this->assertFails(409, static fn () => JambGame::write($game, 0, 'down', 'twos'));
        $this->assertFails(409, static fn () => JambGame::write($game, 0, 'up', 'ones'));
        self::assertSame(2, JambGame::write($game, 0, 'down', 'ones')['sheets'][0]['down']['ones']);
        self::assertSame(0, JambGame::write($game, 0, 'up', 'jamb')['sheets'][0]['up']['jamb']);

        $next = self::rolled([2, 2, 2, 2, 4, 6], ['sheets' => [['down' => ['ones' => 2], 'up' => ['jamb' => 0]], []]]);
        self::assertSame(8, JambGame::write($next, 0, 'down', 'twos')['sheets'][0]['down']['twos']);
        self::assertSame(48, JambGame::write($next, 0, 'up', 'poker')['sheets'][0]['up']['poker']);
    }

    public function testPreviewsShowWhatEveryWritableCellWouldScoreNow(): void
    {
        $game = self::rolled([6, 6, 6, 6, 5, 1], ['sheets' => [['down' => ['ones' => 1]], []]]);
        $previews = JambGame::previews($game, 0);
        self::assertSame(['twos' => 0], $previews['down']);
        self::assertSame(['jamb' => 0], $previews['up']);
        self::assertCount(13, $previews['free']);
        self::assertSame(64, $previews['free']['poker']);
        self::assertSame(0, $previews['hand']['ful'], 'four sixes and no other pair: a strike');
        self::assertSame(29, $previews['hand']['max']);
        self::assertArrayNotHasKey('announce', $previews, 'the announce column is written only after an announcement');
        self::assertSame([], JambGame::previews($game, 1), 'not on turn');
        self::assertSame([], JambGame::previews(JambGame::start(true, 0), 0), 'before the first roll');
    }

    public function testTheAnnounceColumnIsWrittenOnlyInTheRowAnnouncedAfterTheFirstRoll(): void
    {
        $this->assertFails(409, static fn () => JambGame::announce(JambGame::start(true, 0), 0, 'poker'));
        $game = self::rolled([5, 5, 5, 1, 2, 3]);
        self::assertSame(JambGame::ROWS, JambGame::announceable($game, 0));
        $this->assertFails(409, static fn () => JambGame::write($game, 0, 'announce', 'poker'));
        $this->assertFails(422, static fn () => JambGame::announce($game, 0, 'chance'));

        $game = JambGame::announce($game, 0, 'poker');
        self::assertSame('poker', $game['announced']);
        self::assertSame(['announce' => ['poker' => 0]], JambGame::previews($game, 0));
        $this->assertFails(409, static fn () => JambGame::write($game, 0, 'free', 'poker'));
        $this->assertFails(409, static fn () => JambGame::announce($game, 0, 'jamb'));
        $game = JambGame::hold($game, 0, [true, true, true, false, false, false]);
        $game = JambGame::roll($game, 0, self::dice([5, 6, 6]));
        $this->assertFails(409, static fn () => JambGame::announce($game, 0, 'jamb'));
        $game = JambGame::write($game, 0, 'announce', 'poker');
        self::assertSame(60, $game['sheets'][0]['announce']['poker']);
        self::assertNull($game['announced']);

        // An announced row is written once; a later turn cannot announce it again.
        $later = self::rolled([1, 1, 1, 1, 1, 1], ['sheets' => [['announce' => ['poker' => 60]], []]]);
        self::assertNotContains('poker', JambGame::announceable($later, 0));
        $this->assertFails(409, static fn () => JambGame::announce($later, 0, 'poker'));
    }

    public function testAPlayerWithOnlyAnnounceCellsLeftMustAnnounceBeforeRollingAgain(): void
    {
        $columns = ['down', 'up', 'free', 'announce'];
        $game = JambGame::roll(JambGame::start(false, 0), 0, self::dice([3, 3, 3, 3, 2, 1]));
        $game = [...$game, 'sheets' => [self::fullSheet($columns, [['announce', 'threes']]), []]];
        self::assertFalse(JambGame::canRoll($game, 0));
        $this->assertFails(409, static fn () => JambGame::roll($game, 0, self::dice([1, 1])));
        self::assertSame([], JambGame::previews($game, 0));
        $game = JambGame::announce($game, 0, 'threes');
        self::assertTrue(JambGame::canRoll($game, 0));
        self::assertSame(12, JambGame::write($game, 0, 'announce', 'threes')['sheets'][0]['announce']['threes']);
    }

    public function testTheHandColumnTakesOnlyTheFirstRoll(): void
    {
        $game = self::rolled([4, 4, 4, 4, 4, 2]);
        self::assertSame(70, JambGame::write($game, 0, 'hand', 'jamb')['sheets'][0]['hand']['jamb']);
        self::assertSame(66, JambGame::score('kenta', [1, 2, 3, 4, 5, 1], 1));

        $second = JambGame::roll($game, 0, self::dice([1, 1, 1, 1, 1, 1]));
        $this->assertFails(409, static fn () => JambGame::write($second, 0, 'hand', 'jamb'));
        self::assertArrayNotHasKey('hand', JambGame::previews($second, 0));

        $announced = JambGame::announce($game, 0, 'jamb');
        $this->assertFails(409, static fn () => JambGame::write($announced, 0, 'hand', 'jamb'));

        $without = JambGame::roll(JambGame::start(false, 0), 0, self::dice([4, 4, 4, 4, 4, 2]));
        $this->assertFails(422, static fn () => JambGame::write($without, 0, 'hand', 'jamb'));
    }

    public function testTheGameEndsWhenBothSheetsAreFullAndTheHigherTotalWins(): void
    {
        $columns = ['down', 'up', 'free', 'announce', 'hand'];
        $last = [['free', 'jamb']];
        $game = self::rolled([6, 6, 6, 6, 6, 1], ['turn' => 0, 'sheets' => [self::fullSheet($columns, $last), self::fullSheet($columns, $last)]]);
        $game = JambGame::write($game, 0, 'free', 'jamb');
        self::assertNull($game['winner'], 'the other player still has a cell');
        self::assertSame(1, $game['turn']);
        $over = JambGame::write(JambGame::roll($game, 1, self::dice([1, 2, 3, 4, 6, 6])), 1, 'free', 'jamb');
        self::assertSame(0, $over['winner']);
        self::assertSame([80, 0], [JambGame::sums($over['sheets'][0], $columns)['total'], JambGame::sums($over['sheets'][1], $columns)['total']]);
        self::assertFalse(JambGame::canRoll($over, 0));
        self::assertFalse(JambGame::canRoll($over, 1));
        $this->assertFails(409, static fn () => JambGame::roll($over, 0, self::dice([])));

        $tie = JambGame::write(JambGame::roll($game, 1, self::dice([6, 6, 6, 6, 6, 1])), 1, 'free', 'jamb');
        self::assertSame(JambGame::DRAW, $tie['winner']);
    }
}
