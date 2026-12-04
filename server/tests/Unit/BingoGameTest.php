<?php

declare(strict_types=1);

namespace BlazingSun\Api\Tests\Unit;

use BlazingSun\Api\Bingo\BingoGame;
use BlazingSun\Api\Http\HttpException;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;

final class BingoGameTest extends TestCase
{
    public function testOddsFollowTheOriginalTable(): void
    {
        // 1 / probability × reduction (0.92, 0.94, 0.96, 0.98, 1) × 0.9, e.g. one number: 30/12 × 0.92 × 0.9 = 2.07
        self::assertSame([207, 558, 1594, 4883, 16194], array_map(BingoGame::oddsHundredths(...), [1, 2, 3, 4, 5]));
    }

    public function testDrawsTwelveDifferentNumbersFromOneToThirty(): void
    {
        for ($round = 0; $round < 50; $round++) {
            $drawn = BingoGame::draw(random_int(...));
            self::assertCount(12, array_unique($drawn));
            self::assertSame([], array_diff($drawn, range(1, 30)));
        }
        // Always picking the first remaining number draws 1…12.
        self::assertSame(range(1, 12), BingoGame::draw(static fn (int $min, int $max): int => $min));
    }

    public function testATicketWinsOnlyWhenAllItsNumbersAreDrawn(): void
    {
        $results = BingoGame::settle([
            ['numbers' => [1], 'stake' => 100],
            ['numbers' => [1, 2, 3], 'stake' => 10],
            ['numbers' => [1, 2, 30], 'stake' => 1000],
            ['numbers' => [29, 30], 'stake' => 5],
            ['numbers' => [5], 'stake' => 1],
        ], range(1, 12));

        self::assertSame([
            ['hits' => 1, 'win' => 207],
            ['hits' => 3, 'win' => 159],
            ['hits' => 2, 'win' => 0],
            ['hits' => 0, 'win' => 0],
            ['hits' => 1, 'win' => 2],
        ], $results);
    }

    public function testValidTicketsAreAccepted(): void
    {
        $tickets = [['numbers' => [30, 1, 15], 'stake' => 1], ['numbers' => [7], 'stake' => BingoGame::MAX_STAKE, 'extra' => 'ignored']];

        self::assertSame([['numbers' => [30, 1, 15], 'stake' => 1], ['numbers' => [7], 'stake' => BingoGame::MAX_STAKE]], BingoGame::tickets($tickets));
    }

    /** @return array<string, array{mixed}> */
    public static function invalidTickets(): array
    {
        $ticket = ['numbers' => [1, 2], 'stake' => 10];

        return [
            'not a list' => ['tickets'],
            'no tickets' => [[]],
            'six tickets' => [array_fill(0, 6, $ticket)],
            'keyed list' => [['a' => $ticket]],
            'ticket is not an object' => [[5]],
            'no numbers' => [[['numbers' => [], 'stake' => 10]]],
            'six numbers' => [[['numbers' => [1, 2, 3, 4, 5, 6], 'stake' => 10]]],
            'number zero' => [[['numbers' => [0], 'stake' => 10]]],
            'number 31' => [[['numbers' => [31], 'stake' => 10]]],
            'number as text' => [[['numbers' => ['7'], 'stake' => 10]]],
            'repeated number' => [[['numbers' => [7, 7], 'stake' => 10]]],
            'stake zero' => [[['numbers' => [7], 'stake' => 0]]],
            'negative stake' => [[['numbers' => [7], 'stake' => -5]]],
            'fractional stake' => [[['numbers' => [7], 'stake' => 1.5]]],
            'stake too large' => [[['numbers' => [7], 'stake' => BingoGame::MAX_STAKE + 1]]],
            'missing stake' => [[['numbers' => [7]]]],
        ];
    }

    #[DataProvider('invalidTickets')]
    public function testInvalidTicketsAreRejected(mixed $input): void
    {
        $this->expectException(HttpException::class);
        $this->expectExceptionCode(422);

        BingoGame::tickets($input);
    }
}
