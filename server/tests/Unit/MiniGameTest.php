<?php

declare(strict_types=1);

namespace BlazingSun\Api\Tests\Unit;

use BlazingSun\Api\Http\HttpException;
use BlazingSun\Api\Space\MiniGame;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;

final class MiniGameTest extends TestCase
{
    public function testOddsFollowTheOriginalTable(): void
    {
        self::assertSame([2.5, 6.59, 18.45, 55.36, 179.94, 0.0, 0.0], [MiniGame::odds(1, 1), MiniGame::odds(2, 2), MiniGame::odds(3, 3), MiniGame::odds(4, 4), MiniGame::odds(5, 5), MiniGame::odds(5, 0), MiniGame::odds(6, 1)]);
    }

    public function testATicketCostsOneCoinPerNumber(): void
    {
        self::assertSame(60, MiniGame::totalBet([[1, 2, 3], [4, 5], [], [6], []], 10));
    }

    public function testTicketsArePaidByHowManyOfTheirNumbersWereDrawn(): void
    {
        $tickets = MiniGame::tickets(['tickets' => [[1, 2, 3], ['4', 30], [], [29]], 'coin_value' => 10], 1000);
        $result = MiniGame::settle($tickets, 10, range(1, 12));

        self::assertSame([
            ['numbers_played' => 3, 'matches' => 3, 'bet' => 30, 'payout' => 554], // 30 × 18.45 = 553.5
            ['numbers_played' => 2, 'matches' => 1, 'bet' => 20, 'payout' => 12],
            ['numbers_played' => 0, 'matches' => 0, 'bet' => 0, 'payout' => 0],
            ['numbers_played' => 1, 'matches' => 0, 'bet' => 10, 'payout' => 0],
        ], $result['ticketResults']);
        self::assertSame([60, 566, 506], [$result['totalBet'], $result['totalPayout'], $result['netResult']]);
    }

    /** @return iterable<string, array{mixed, int, string}> */
    public static function invalid(): iterable
    {
        yield 'coin value' => [['tickets' => [[1]], 'coin_value' => 15], 1000, 'Invalid coin value'];
        yield 'no tickets' => [['coin_value' => 10], 1000, 'tickets must be an array'];
        yield 'no numbers' => [['tickets' => [[], []], 'coin_value' => 10], 1000, 'at least one number'];
        yield 'too many tickets' => [['tickets' => [[1], [2], [3], [4], [5], [6]], 'coin_value' => 10], 1000, 'Maximum 5 tickets'];
        yield 'too many numbers' => [['tickets' => [[1, 2, 3, 4, 5, 6]], 'coin_value' => 10], 1000, 'exceeds maximum of 5'];
        yield 'out of range' => [['tickets' => [[31]], 'coin_value' => 10], 1000, 'Must be 1-30'];
        yield 'not a number' => [['tickets' => [['x']], 'coin_value' => 10], 1000, 'Must be 1-30'];
        yield 'repeated' => [['tickets' => [[1, 2], [2, 3]], 'coin_value' => 10], 1000, 'used multiple times'];
        yield 'too expensive' => [['tickets' => [[1, 2]], 'coin_value' => 1000], 1999, 'Insufficient balance. Need 2000 coins, have 1999'];
    }

    #[DataProvider('invalid')]
    public function testInvalidTicketsAreRefused(mixed $payload, int $credits, string $message): void
    {
        $this->expectException(HttpException::class);
        $this->expectExceptionMessage($message);
        MiniGame::tickets($payload, $credits);
    }
}
