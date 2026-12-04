<?php

declare(strict_types=1);

namespace BlazingSun\Api\Space;

use BlazingSun\Api\Bingo\BingoGame;
use BlazingSun\Api\Http\HttpException;

/**
 * The mini game of the slot machine: up to five tickets of up to five numbers out of thirty, twelve numbers are
 * drawn (BingoGame::draw) and a ticket is paid by how many of its numbers came out. A number costs one coin.
 *
 * @phpstan-type TicketResult array{numbers_played: int, matches: int, bet: int, payout: int}
 */
final class MiniGame
{
    public const array COIN_VALUES = [10, 20, 50, 100, 200, 500, 1000];

    public const int MAX_TICKETS = 5;

    public const int MAX_NUMBERS = 5;

    /** "numbers on the ticket-numbers drawn" => what the ticket's stake is multiplied by. */
    private const array ODDS = [
        '1-1' => 2.5,
        '2-1' => 0.62, '2-2' => 6.59,
        '3-1' => 0.27, '3-2' => 2.89, '3-3' => 18.45,
        '4-1' => 0.15, '4-2' => 1.64, '4-3' => 10.64, '4-4' => 55.36,
        '5-1' => 0.1, '5-2' => 1.05, '5-3' => 7.33, '5-4' => 35.43, '5-5' => 179.94,
    ];

    public static function odds(int $played, int $matches): float
    {
        return self::ODDS["$played-$matches"] ?? 0.0;
    }

    /** @param list<list<int>> $tickets */
    public static function totalBet(array $tickets, int $coinValue): int
    {
        return array_sum(array_map(count(...), $tickets)) * $coinValue;
    }

    /**
     * The validated tickets of a request {tickets: [[numbers]], coin_value}; refuses what the rules or the
     * balance do not allow.
     *
     * @return list<list<int>>
     */
    public static function tickets(mixed $payload, int $credits): array
    {
        $payload = is_array($payload) ? $payload : [];
        $coinValue = self::coinValue($payload);
        $raw = $payload['tickets'] ?? null;
        if (!is_array($raw)) {
            throw new HttpException(400, 'tickets must be an array');
        }
        if (count($raw) > self::MAX_TICKETS) {
            throw new HttpException(400, sprintf('Maximum %d tickets allowed, got %d', self::MAX_TICKETS, count($raw)));
        }
        $tickets = [];
        $used = [];
        foreach (array_values($raw) as $index => $ticket) {
            $ticket = is_array($ticket) ? array_values($ticket) : [];
            if (count($ticket) > self::MAX_NUMBERS) {
                throw new HttpException(400, sprintf('Ticket %d exceeds maximum of %d numbers', $index + 1, self::MAX_NUMBERS));
            }
            foreach ($ticket as $position => $number) {
                $number = is_int($number) || (is_string($number) && ctype_digit($number)) ? (int) $number : 0;
                if ($number < 1 || $number > BingoGame::NUMBERS) {
                    throw new HttpException(400, sprintf('Invalid number in ticket %d. Must be 1-%d', $index + 1, BingoGame::NUMBERS));
                }
                if (isset($used[$number])) {
                    throw new HttpException(400, "Number $number is used multiple times - each number can only appear once across all tickets");
                }
                $used[$number] = true;
                $ticket[$position] = $number;
            }
            $tickets[] = $ticket;
        }
        if ($used === []) {
            throw new HttpException(400, 'Must have at least one number selected');
        }
        $bet = self::totalBet($tickets, $coinValue);
        if ($bet > $credits) {
            throw new HttpException(400, "Insufficient balance. Need $bet coins, have $credits");
        }

        return $tickets;
    }

    /** @param array<mixed> $payload */
    public static function coinValue(array $payload): int
    {
        $value = $payload['coin_value'] ?? null;
        if (!in_array($value, self::COIN_VALUES, true)) {
            throw new HttpException(400, 'Invalid coin value. Valid values: ' . implode(', ', self::COIN_VALUES));
        }

        return $value;
    }

    /**
     * @param list<list<int>> $tickets
     * @param list<int> $drawn
     * @return array{drawnNumbers: list<int>, ticketResults: list<TicketResult>, totalBet: int, totalPayout: int, netResult: int}
     */
    public static function settle(array $tickets, int $coinValue, array $drawn): array
    {
        assert(in_array($coinValue, self::COIN_VALUES, true), 'a validated coin value');
        assert(count($tickets) <= self::MAX_TICKETS, 'validated tickets');
        $results = [];
        foreach ($tickets as $ticket) {
            $matches = count(array_intersect($ticket, $drawn));
            $bet = count($ticket) * $coinValue;
            $results[] = ['numbers_played' => count($ticket), 'matches' => $matches, 'bet' => $bet, 'payout' => (int) round($bet * self::odds(count($ticket), $matches))];
        }
        $bet = array_sum(array_column($results, 'bet'));
        $payout = array_sum(array_column($results, 'payout'));

        return ['drawnNumbers' => $drawn, 'ticketResults' => $results, 'totalBet' => $bet, 'totalPayout' => $payout, 'netResult' => $payout - $bet];
    }
}
