<?php

declare(strict_types=1);

namespace BlazingSun\Api\Bingo;

use BlazingSun\Api\Http\HttpException;
use Closure;

/**
 * The rules of the 2019 Blazing Sun Bingo: up to 5 tickets of 1 to 5 numbers out of 30, the server draws 12.
 * A ticket wins when all of its numbers are drawn and pays stake × odds, where
 * odds = 1 / probability × reduction (0.92 … 1 for 1 … 5 numbers) × 0.9, as in the original odds table.
 */
final class BingoGame
{
    public const int NUMBERS = 30;

    public const int DRAWN = 12;

    public const int MAX_TICKETS = 5;

    public const int MAX_PICKS = 5;

    public const int MAX_STAKE = 1_000_000_000;

    /** numbers on the ticket => reduction coefficient */
    private const array REDUCTION = [1 => 0.92, 2 => 0.94, 3 => 0.96, 4 => 0.98, 5 => 1.0];

    private const float HOUSE_COEFFICIENT = 0.9;

    /** Odds of a ticket with $picks numbers, in hundredths (207 = 2.07), so payouts are exact integer maths. */
    public static function oddsHundredths(int $picks): int
    {
        assert($picks >= 1 && $picks <= self::MAX_PICKS, 'a ticket has 1 to 5 numbers');
        $probability = 1.0;
        for ($i = 0; $i < $picks; $i++) {
            $probability *= (self::DRAWN - $i) / (self::NUMBERS - $i);
        }

        return (int) round(100 / $probability * self::REDUCTION[$picks] * self::HOUSE_COEFFICIENT);
    }

    /**
     * Validates the tickets of one draw as sent by the browser.
     *
     * @return non-empty-list<array{numbers: non-empty-list<int>, stake: int}>
     */
    public static function tickets(mixed $input): array
    {
        if (!is_array($input) || !array_is_list($input) || $input === [] || count($input) > self::MAX_TICKETS) {
            throw new HttpException(422, 'Play 1 to ' . self::MAX_TICKETS . ' tickets');
        }
        $tickets = [];
        foreach ($input as $ticket) {
            $numbers = is_array($ticket) ? ($ticket['numbers'] ?? null) : null;
            $stake = is_array($ticket) ? ($ticket['stake'] ?? null) : null;
            if (!is_array($numbers) || !array_is_list($numbers) || $numbers === [] || count($numbers) > self::MAX_PICKS) {
                throw new HttpException(422, 'A ticket has 1 to ' . self::MAX_PICKS . ' numbers');
            }
            $valid = array_filter($numbers, static fn (mixed $number): bool => is_int($number) && $number >= 1 && $number <= self::NUMBERS);
            if (count($valid) !== count($numbers) || count(array_unique($valid)) !== count($numbers)) {
                throw new HttpException(422, 'Ticket numbers are different whole numbers from 1 to ' . self::NUMBERS);
            }
            if (!is_int($stake) || $stake < 1 || $stake > self::MAX_STAKE) {
                throw new HttpException(422, 'The stake is a whole number of credits, at least 1');
            }
            $tickets[] = ['numbers' => array_values($valid), 'stake' => $stake];
        }

        return $tickets;
    }

    /**
     * Draws 12 different numbers (partial Fisher–Yates shuffle).
     *
     * @param Closure(int, int): int $randomInt random_int in production
     * @return list<int>
     */
    public static function draw(Closure $randomInt): array
    {
        $pool = range(1, self::NUMBERS);
        for ($i = 0; $i < self::DRAWN; $i++) {
            $j = $randomInt($i, self::NUMBERS - 1);
            [$pool[$i], $pool[$j]] = [$pool[$j], $pool[$i]];
        }

        return array_slice($pool, 0, self::DRAWN);
    }

    /**
     * @param list<array{numbers: list<int>, stake: int}> $tickets
     * @param list<int> $drawn
     * @return list<array{hits: int, win: int}> per ticket: how many numbers were drawn and what it pays
     */
    public static function settle(array $tickets, array $drawn): array
    {
        $results = [];
        foreach ($tickets as $ticket) {
            $hits = count(array_intersect($ticket['numbers'], $drawn));
            $won = $hits === count($ticket['numbers']);
            $results[] = ['hits' => $hits, 'win' => $won ? intdiv($ticket['stake'] * self::oddsHundredths($hits), 100) : 0];
        }

        return $results;
    }
}
