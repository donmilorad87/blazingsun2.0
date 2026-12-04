<?php

declare(strict_types=1);

namespace BlazingSun\Api\Tests\Unit;

use BlazingSun\Api\Space\SlotGame;
use PHPUnit\Framework\TestCase;

/**
 * The expected numbers are the ones the Node (and before it the Rust) implementation was pinned to.
 *
 * @phpstan-import-type SpinRequest from SlotGame
 */
final class SlotGameTest extends TestCase
{
    /**
     * @param array<string, mixed> $overrides
     * @return SpinRequest
     */
    private static function request(array $overrides = []): array
    {
        return SlotGame::request(['ulog' => 2, 'brojLinija' => [1, 1, 1, 0, 0, 0, 0], 'nacin' => 1, 'igra' => 1, ...$overrides]);
    }

    public function testTheGridShowsTheSymbolAboveAndBelowEachReelAndTheJoker(): void
    {
        $grid = SlotGame::grid([1, 2, 3, 4, 5], 0);
        self::assertSame(['2', '3', '4', '5', '6', '1', '2', '3', '4', '5', '22', '1', '2', '3', '4'], $grid);
        self::assertSame('jok', SlotGame::grid([1, 2, 3, 4, 5], 7)[6]);
    }

    public function testReelsStayInTheSymbolRange(): void
    {
        self::assertSame([1, 1, 1, 1, 1], SlotGame::reels(static fn (int $min, int $max): int => $min));
        self::assertSame([22, 22, 22, 22, 22], SlotGame::reels(static fn (int $min, int $max): int => $max));
    }

    public function testOddsAreBuiltForEveryGameMode(): void
    {
        $numbers = SlotGame::odds(1);
        self::assertCount(44, $numbers);
        self::assertSame(39173, $numbers[32], 'five of symbol 5 or 6');
        self::assertNotSame($numbers, SlotGame::odds(3));
        self::assertSame([], array_filter([...SlotGame::odds(2), ...SlotGame::odds(4), ...SlotGame::odds(5)], static fn (int $multiplier): bool => $multiplier < 1));
    }

    public function testAMultiLineSpinPaysEveryActiveWinningLine(): void
    {
        $result = SlotGame::spin(self::request(), [5, 5, 5, 5, 5], static fn (int $min, int $max): int => $max);

        self::assertSame('Sve ok2', $result['status']);
        self::assertSame(227576, $result['totalPayout']);
        self::assertFalse($result['miniGameTriggered']);
        self::assertSame(
            [[0, 5, 5, 39173, 78346], [1, 6, 5, 39173, 78346], [2, 4, 5, 35442, 70884]],
            array_map(static fn (array $line): array => [$line['lineIndex'], $line['symbol'], $line['matchCount'], $line['multiplier'], $line['payout']], $result['winningLines']),
        );
    }

    public function testASingleLineSpinPaysTheMiddleRowOnly(): void
    {
        $request = self::request(['nacin' => 2, 'brojLinija' => [1, 0, 0, 0, 0, 0, 0]]);

        $result = SlotGame::spin($request, [5, 5, 5, 4, 3], static fn (int $min, int $max): int => $min);
        self::assertSame('Sve ok3', $result['status']);
        self::assertNull($result['grid']);
        self::assertSame(170, $result['totalPayout']);
        self::assertSame(85, $result['winningLines'][0]['multiplier']);
        self::assertTrue($result['miniGameTriggered'], 'a win flips a coin for the mini game');

        self::assertSame(202, SlotGame::spin($request, [10, 10, 10, 2, 1], random_int(...))['totalPayout']);
        $lost = SlotGame::spin($request, [1, 2, 3, 4, 5], static fn (int $min, int $max): int => $min);
        self::assertSame([0, false], [$lost['totalPayout'], $lost['miniGameTriggered']]);
    }

    public function testTheJokerCostsFiveStakesAndCountsAsTheSymbolBeforeIt(): void
    {
        $request = self::request(['dzoker' => 7, 'vrednostDzokera' => 10]);
        self::assertTrue(SlotGame::jokerIsValid($request));
        self::assertFalse(SlotGame::jokerIsValid(self::request(['dzoker' => 7, 'vrednostDzokera' => 0])));
        self::assertFalse(SlotGame::jokerIsValid(self::request(['vrednostDzokera' => 10])));
        self::assertSame(3 * 2 + 10, SlotGame::totalBet($request));
        self::assertSame(2, SlotGame::totalBet(self::request(['nacin' => 2])));

        $result = SlotGame::spin($request, [1, 2, 3, 4, 5], random_int(...));
        self::assertSame('Sve ok1', $result['status']);
        self::assertSame('jok', $result['grid'][6] ?? null);
        self::assertSame([0, 1, 2], [$result['winningLines'][0]['lineIndex'], $result['winningLines'][0]['symbol'], $result['winningLines'][0]['matchCount']]);
    }

    public function testUntrustedInputIsNormalised(): void
    {
        $request = SlotGame::request(['ulog' => '-5', 'brojLinija' => 'x', 'nacin' => 9, 'igra' => 77, 'dzoker' => -3, 'kvote' => [999999]]);

        self::assertSame([1, [1, 0, 0, 0, 0, 0, 0], 2, 1, 0], [$request['ulog'], $request['brojLinija'], $request['nacin'], $request['igra'], $request['dzoker']]);
        self::assertSame(SlotGame::odds(1), $request['kvote'], 'the odds are the server\'s, never the browser\'s');
        self::assertSame(SlotGame::MAX_STAKE, SlotGame::request(['ulog' => PHP_INT_MAX])['ulog']);
    }

    public function testTheAnswerHasTheShapeTheGameExpects(): void
    {
        $request = self::request(['nacin' => 2]);
        $won = SlotGame::answer(SlotGame::spin($request, [5, 5, 5, 4, 3], static fn (int $min, int $max): int => $min), $request, 900);
        self::assertSame([5, 5, 5, 4, 3], array_slice($won, 0, 5));
        self::assertSame(['Sve ok3', 170, 900, 1, [[5, 3, 85, 2, 170, 0]]], array_slice($won, 6));
        self::assertSame($request, json_decode((string) $won[5], true));

        $lost = SlotGame::answer(SlotGame::spin($request, [1, 2, 3, 4, 5], random_int(...)), $request, 0);
        self::assertSame([0, 0, 0, ['nema dobitka']], array_slice($lost, 7));
    }
}
