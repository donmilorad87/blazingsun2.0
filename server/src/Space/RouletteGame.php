<?php

declare(strict_types=1);

namespace BlazingSun\Api\Space;

use BlazingSun\Api\Http\HttpException;

/**
 * The rules of the roulette (an American wheel, 0 and 00), as the game's own page plays them
 * (templates/space/roulette-script.html): which bets are allowed, what they cost and what they pay.
 * Numbers are strings, because "0" and "00" are two pockets.
 *
 * @phpstan-type Bet array{type: string, targets: list<string>, value: string|null, tokens: int, multiplier: int, stake: int, key: string}
 */
final class RouletteGame
{
    /** What one chip can be worth, in credits. */
    public const array CHIPS = [1, 2, 5, 10, 20, 30, 50, 100, 200, 500];

    /** Chips on one field of the table. */
    public const int MAX_TOKENS = 16;

    /** The pockets in the order of the wheel. */
    public const array WHEEL = [
        '0', '28', '9', '26', '30', '11', '7', '20', '32', '17', '5', '22', '34', '15', '3', '24', '36', '13', '1',
        '00', '27', '10', '25', '29', '12', '8', '19', '31', '18', '6', '21', '33', '16', '4', '23', '35', '14', '2',
    ];

    /** Bet type => what a win pays on top of the stake. */
    private const array PAYOUTS = ['straight' => 35, 'split' => 17, 'street' => 11, 'corner' => 8, 'line' => 5, 'basket' => 6, 'column' => 2, 'dozen' => 2, 'color' => 1, 'parity' => 1, 'range' => 1, 'sector' => 35];

    /** Bet type => how many numbers it is placed on. */
    private const array TARGET_COUNTS = ['straight' => 1, 'split' => 2, 'street' => 3, 'corner' => 4, 'line' => 6];

    /** Bet type => what it can be placed on. */
    private const array VALUES = ['column' => ['col1', 'col2', 'col3'], 'dozen' => ['1st12', '2nd12', '3rd12'], 'color' => ['red', 'black'], 'parity' => ['odd', 'even'], 'range' => ['low', 'high']];

    private const array BASKET = ['0', '00', '1', '2', '3'];

    private const array RED = ['1', '3', '5', '7', '9', '12', '14', '16', '18', '19', '21', '23', '25', '27', '30', '32', '34', '36'];

    /** The page sends one bet per click, so a full table is a few hundred of them. */
    private const int MAX_BETS = 2000;

    /**
     * The validated bets of a request (the decoded "bets" field); refuses what the rules do not allow.
     *
     * @return list<Bet>
     */
    public static function bets(mixed $raw): array
    {
        if (!is_array($raw)) {
            throw new HttpException(400, 'Invalid bets payload.');
        }
        if ($raw === []) {
            throw new HttpException(400, 'At least one bet is required.');
        }
        if (count($raw) > self::MAX_BETS) {
            throw new HttpException(400, 'Too many bets.');
        }
        $bets = [];
        $chips = [];
        foreach ($raw as $item) {
            $bet = self::bet($item);
            $chips[$bet['key']] = ($chips[$bet['key']] ?? 0) + $bet['tokens'];
            if ($chips[$bet['key']] > self::MAX_TOKENS) {
                throw new HttpException(400, 'Maximum chips reached for one field.');
            }
            $bets[] = $bet;
        }

        return $bets;
    }

    /** The x1 to x5 button of the page: multiplies every stake and every win; anything else is x1. */
    public static function betMultiplier(mixed $value): int
    {
        $value = is_numeric($value) ? (int) $value : 1;

        return $value >= 1 && $value <= 5 ? $value : 1;
    }

    /** @param list<Bet> $bets */
    public static function stake(array $bets): int
    {
        return array_sum(array_column($bets, 'stake'));
    }

    public static function color(string $number): string
    {
        assert(in_array($number, self::WHEEL, true), 'a pocket of the wheel');

        return match (true) {
            $number === '0' || $number === '00' => 'green',
            in_array($number, self::RED, true) => 'red',
            default => 'black',
        };
    }

    public static function parity(string $number): string
    {
        assert(in_array($number, self::WHEEL, true), 'a pocket of the wheel');

        return match (true) {
            $number === '0' || $number === '00' => 'zero',
            (int) $number % 2 === 0 => 'even',
            default => 'odd',
        };
    }

    /**
     * What the bets pay back for this result: the stake of each winning bet with its payout.
     *
     * @param list<Bet> $bets
     */
    public static function winnings(array $bets, string $number): int
    {
        assert(in_array($number, self::WHEEL, true), 'a pocket of the wheel');
        $winnings = 0;
        foreach ($bets as $bet) {
            if (self::wins($bet, $number)) {
                // A sector is a straight bet on each of its numbers: one of them won.
                $stake = $bet['type'] === 'sector' ? intdiv($bet['stake'], count($bet['targets'])) : $bet['stake'];
                $winnings += $stake * (self::PAYOUTS[$bet['type']] + 1);
            }
        }

        return $winnings;
    }

    /** @param Bet $bet */
    private static function wins(array $bet, string $number): bool
    {
        // 0 and 00 lose every outside bet.
        $n = $number === '0' || $number === '00' ? null : (int) $number;

        return match ($bet['type']) {
            'column' => $n !== null && $bet['value'] === 'col' . (($n - 1) % 3 + 1),
            'dozen' => $n !== null && $bet['value'] === self::VALUES['dozen'][intdiv($n - 1, 12)],
            'color' => $bet['value'] === self::color($number),
            'parity' => $bet['value'] === self::parity($number),
            'range' => $n !== null && $bet['value'] === ($n <= 18 ? 'low' : 'high'),
            default => in_array($number, $bet['targets'], true),
        };
    }

    /** @return Bet one bet as the page sends it {type, key, tokens, multiplier, targets?, value?} */
    private static function bet(mixed $item): array
    {
        $item = is_array($item) ? $item : [];
        $type = self::word($item['type'] ?? null);
        $key = self::word($item['key'] ?? null);
        $value = isset($item['value']) ? self::word($item['value']) : null;
        $tokens = is_int($item['tokens'] ?? null) ? $item['tokens'] : 0;
        $multiplier = is_int($item['multiplier'] ?? null) ? $item['multiplier'] : 0;
        if ($type === '' || $tokens === 0 || $multiplier === 0) {
            throw new HttpException(400, 'Bet is missing required fields.');
        }
        if ($key === '') {
            throw new HttpException(400, 'Invalid bet key received.');
        }
        if (!isset(self::PAYOUTS[$type])) {
            throw new HttpException(400, 'Unsupported bet type.');
        }
        if (!in_array($multiplier, self::CHIPS, true)) {
            throw new HttpException(400, 'Invalid multiplier selected.');
        }
        if ($tokens < 0) {
            throw new HttpException(400, 'Tokens must be at least 1.');
        }
        if ($tokens > self::MAX_TOKENS) {
            throw new HttpException(400, 'Maximum chips reached for one field.');
        }
        $targets = self::targets($item['targets'] ?? []);
        self::checkPlacement($type, $targets, $value);
        // The page shows a sector's chip on each of its numbers, and that is what it costs.
        $stake = $tokens * $multiplier * ($type === 'sector' ? count($targets) : 1);

        return ['type' => $type, 'targets' => $targets, 'value' => $value, 'tokens' => $tokens, 'multiplier' => $multiplier, 'stake' => $stake, 'key' => $key];
    }

    /** @return list<string> */
    private static function targets(mixed $raw): array
    {
        if (!is_array($raw)) {
            throw new HttpException(400, 'Targets must be an array.');
        }
        if (count($raw) > count(self::WHEEL)) {
            throw new HttpException(400, 'Invalid target number selected.');
        }
        $targets = [];
        foreach ($raw as $target) {
            $target = is_int($target) || is_string($target) ? (string) $target : '';
            if (!in_array($target, self::WHEEL, true)) {
                throw new HttpException(400, 'Invalid target number selected.');
            }
            $targets[] = $target;
        }

        return $targets;
    }

    /** @param list<string> $targets */
    private static function checkPlacement(string $type, array $targets, ?string $value): void
    {
        assert(isset(self::PAYOUTS[$type]), 'a known bet type');
        $count = self::TARGET_COUNTS[$type] ?? null;
        if ($count !== null && count($targets) !== $count) {
            throw new HttpException(400, sprintf('%s bets require exactly %d number(s).', ucfirst($type), $count));
        }
        if ($type === 'basket' && (count($targets) !== count(self::BASKET) || array_diff(self::BASKET, $targets) !== [])) {
            throw new HttpException(400, 'Basket bet must include 0, 00, 1, 2, 3.');
        }
        if ($type === 'sector' && ($targets === [] || count(array_unique($targets)) !== count($targets))) {
            throw new HttpException(400, 'Sector bets require their numbers, each once.');
        }
        if (isset(self::VALUES[$type]) && !in_array($value, self::VALUES[$type], true)) {
            throw new HttpException(400, "Invalid $type selection.");
        }
    }

    /** Lower-case letters, digits, "_" and "-" of a value (WordPress's sanitize_key, which the page was written for). */
    private static function word(mixed $value): string
    {
        return is_string($value) ? (string) preg_replace('/[^a-z0-9_\-]/', '', strtolower($value)) : '';
    }
}
