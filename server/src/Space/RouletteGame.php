<?php

declare(strict_types=1);

namespace BlazingSun\Api\Space;

use BlazingSun\Api\Http\HttpException;

/**
 * The rules of the roulette (an American wheel, 0 and 00), as the game's own page plays them
 * (templates/space/roulette-script.html): which bets are allowed, what they cost and what they pay.
 * Numbers are strings, because "0" and "00" are two pockets.
 *
 * @phpstan-type Bet array{type: string, targets: list<string>, value: string|null, tokens: int, multiplier: int, stake: int, key: string, payout: int, partage: bool}
 *   targets: the numbers it wins on (an outside bet's from its wheel); payout: what a win pays on top of the stake;
 *   partage: half of the stake comes back when 0 wins (the even-money bets of the mini wheel)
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

    /** Roulette 4's tables: their address (/games/roulette-4/mini/) => the wheel they play (see wheel()). */
    public const array TABLES = ['american' => 'american', 'french' => 'french', 'triple-zero' => 'triple', 'mini' => 'mini'];

    /** The French (European) wheel of Roulette 4: one zero, 37 pockets. */
    public const array EUROPEAN_WHEEL = [
        '0', '32', '15', '19', '4', '21', '2', '25', '17', '34', '6', '27', '13', '36', '11', '30', '8', '23', '10',
        '5', '24', '16', '33', '1', '20', '14', '31', '9', '22', '18', '29', '7', '28', '12', '35', '3', '26',
    ];

    /** Roulette 4's triple-zero wheel (Sands): the French order with 000 and 00 after the 0, 39 pockets. */
    public const array TRIPLE_WHEEL = [
        '0', '000', '00', '32', '15', '19', '4', '21', '2', '25', '17', '34', '6', '27', '13', '36', '11', '30', '8', '23',
        '10', '5', '24', '16', '33', '1', '20', '14', '31', '9', '22', '18', '29', '7', '28', '12', '35', '3', '26',
    ];

    /** Roulette 4's mini wheel (Playtech): 0 to 12, odd numbers red and even ones black. */
    public const array MINI_WHEEL = ['0', '5', '12', '3', '10', '1', '8', '9', '2', '7', '6', '11', '4'];

    /** Bet type => what a win pays on the mini wheel: 1, 2, 3, 4 or 6 numbers, a column of four, the even chances. */
    private const array MINI_PAYOUTS = ['straight' => 11, 'split' => 5, 'street' => 3, 'corner' => 2, 'line' => 1, 'column' => 2, 'color' => 1, 'parity' => 1, 'range' => 1, 'sector' => 11];

    private const array ZEROS = ['0', '00', '000'];

    /**
     * The zones of the European racetrack, played as in a casino: zone => [numbers, chips on them], one chip of the
     * bet's value on each. Voisins du zéro 9 chips, Tiers du cylindre 6, Orphelins 5, Jeu zéro 4.
     */
    private const array ZONES = [
        'voisins' => [[['0', '2', '3'], 2], [['4', '7'], 1], [['12', '15'], 1], [['18', '21'], 1], [['19', '22'], 1], [['32', '35'], 1], [['25', '26', '28', '29'], 2]],
        'tiers' => [[['5', '8'], 1], [['10', '11'], 1], [['13', '16'], 1], [['23', '24'], 1], [['27', '30'], 1], [['33', '36'], 1]],
        'orphelins' => [[['1'], 1], [['6', '9'], 1], [['14', '17'], 1], [['17', '20'], 1], [['31', '34'], 1]],
        'zero' => [[['0', '3'], 1], [['12', '15'], 1], [['26'], 1], [['32', '35'], 1]],
    ];

    /** Numbers a bet covers => what a win pays on top of the stake (the bets inside a European zone). */
    private const array PAYOUT_BY_COUNT = [1 => 35, 2 => 17, 3 => 11, 4 => 8];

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
     * @param list<string> $wheel the wheel played (see wheel()): only its numbers can be bet on, at its odds
     * @return list<Bet>
     */
    public static function bets(mixed $raw, array $wheel = self::WHEEL): array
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
            $bet = self::bet($item, $wheel);
            $chips[$bet['key']] = ($chips[$bet['key']] ?? 0) + $bet['tokens'];
            if ($chips[$bet['key']] > self::MAX_TOKENS) {
                throw new HttpException(400, 'Maximum chips reached for one field.');
            }
            $bets[] = $bet;
        }

        return $bets;
    }

    /**
     * The wheel a request plays: the form field wheel, Roulette 4's french, triple or mini table; otherwise American.
     *
     * @return list<string>
     */
    public static function wheel(mixed $name): array
    {
        return match ($name) {
            'french' => self::EUROPEAN_WHEEL,
            'triple' => self::TRIPLE_WHEEL,
            'mini' => self::MINI_WHEEL,
            default => self::WHEEL,
        };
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

    /** @param list<string> $wheel */
    public static function color(string $number, array $wheel = self::WHEEL): string
    {
        assert(in_array($number, $wheel, true), 'a pocket of the wheel');

        return match (true) {
            in_array($number, self::ZEROS, true) => 'green',
            $wheel === self::MINI_WHEEL => (int) $number % 2 === 1 ? 'red' : 'black',
            in_array($number, self::RED, true) => 'red',
            default => 'black',
        };
    }

    public static function parity(string $number): string
    {
        assert(in_array($number, self::TRIPLE_WHEEL, true), 'a pocket of a wheel');

        return match (true) {
            in_array($number, self::ZEROS, true) => 'zero',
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
        assert(in_array($number, self::TRIPLE_WHEEL, true), 'a pocket of a wheel');
        $winnings = 0;
        foreach ($bets as $bet) {
            if ($bet['type'] === 'zone') {
                $winnings += self::zoneWinnings($bet, $number);
            } elseif (in_array($number, $bet['targets'], true)) {
                // A sector is a straight bet on each of its numbers: one of them won.
                $stake = $bet['type'] === 'sector' ? intdiv($bet['stake'], count($bet['targets'])) : $bet['stake'];
                $winnings += $stake * ($bet['payout'] + 1);
            } elseif ($bet['partage'] && $number === '0') {
                // La partage (mini wheel): 0 gives half of an even-money bet back, rounded down to whole credits.
                $winnings += intdiv($bet['stake'], 2);
            }
        }

        return $winnings;
    }

    /**
     * A European zone pays each of its splits, trios, corners and straights that has the number.
     *
     * @param Bet $bet
     */
    private static function zoneWinnings(array $bet, string $number): int
    {
        $zone = self::ZONES[$bet['value'] ?? ''] ?? null;
        assert($zone !== null, 'a zone of the racetrack');
        $chip = $bet['tokens'] * $bet['multiplier'];
        assert($chip > 0, 'a placed bet');
        $winnings = 0;
        foreach ($zone as [$numbers, $chips]) {
            if (in_array($number, $numbers, true)) {
                $winnings += $chip * $chips * (self::PAYOUT_BY_COUNT[count($numbers)] + 1);
            }
        }

        return $winnings;
    }

    /**
     * The numbers an outside bet wins on, on its wheel: none of the zeros; on the mini wheel the low half is 1 to 6.
     *
     * @param list<string> $wheel
     * @return list<string>
     */
    private static function outsideNumbers(string $type, ?string $value, array $wheel): array
    {
        $numbers = array_values(array_filter($wheel, static fn (string $number): bool => !in_array($number, self::ZEROS, true)));
        $half = intdiv(count($numbers), 2);
        assert($half > 0 && $value !== null, 'a wheel with numbers, a checked value');
        $wins = static fn (int $n): bool => match ($type) {
            'column' => $value === 'col' . (($n - 1) % 3 + 1),
            'dozen' => $value === self::VALUES['dozen'][intdiv($n - 1, 12)],
            'color' => $value === self::color((string) $n, $wheel),
            'parity' => $value === ($n % 2 === 0 ? 'even' : 'odd'),
            'range' => $value === ($n <= $half ? 'low' : 'high'),
            default => false,
        };

        return array_values(array_filter($numbers, static fn (string $number): bool => $wins((int) $number)));
    }

    /**
     * @param list<string> $wheel
     * @return Bet one bet as the page sends it {type, key, tokens, multiplier, targets?, value?}
     */
    private static function bet(mixed $item, array $wheel): array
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
        $payouts = $wheel === self::MINI_WHEEL ? self::MINI_PAYOUTS : self::PAYOUTS;
        if (!isset($payouts[$type])) {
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
        $targets = self::targets($item['targets'] ?? [], $wheel);
        // On the French table a racetrack zone is its classic casino bet: the page's sector of numbers becomes it.
        if ($type === 'sector' && $wheel === self::EUROPEAN_WHEEL) {
            return self::zone($value, $tokens, $multiplier, $key);
        }
        self::checkPlacement($type, $targets, $value);
        $outside = isset(self::VALUES[$type]);
        // The page shows a sector's chip on each of its numbers, and that is what it costs.
        $stake = $tokens * $multiplier * ($type === 'sector' ? count($targets) : 1);

        return [
            'type' => $type,
            'targets' => $outside ? self::outsideNumbers($type, $value, $wheel) : $targets,
            // Only an outside bet is read by its value: on any other one it is whatever the sender wrote.
            'value' => $outside ? $value : null,
            'tokens' => $tokens,
            'multiplier' => $multiplier,
            'stake' => $stake,
            'key' => $key,
            'payout' => $payouts[$type],
            'partage' => $wheel === self::MINI_WHEEL && in_array($type, ['color', 'parity', 'range'], true),
        ];
    }

    /** @return Bet */
    private static function zone(?string $value, int $tokens, int $multiplier, string $key): array
    {
        if ($value === null || !isset(self::ZONES[$value])) {
            throw new HttpException(400, 'Invalid sector selection.');
        }
        $numbers = array_merge(...array_column(self::ZONES[$value], 0));
        $chips = array_sum(array_column(self::ZONES[$value], 1));

        return ['type' => 'zone', 'targets' => array_values(array_unique($numbers)), 'value' => $value, 'tokens' => $tokens, 'multiplier' => $multiplier, 'stake' => $tokens * $multiplier * $chips, 'key' => $key, 'payout' => 0, 'partage' => false];
    }

    /**
     * @param list<string> $wheel
     * @return list<string>
     */
    private static function targets(mixed $raw, array $wheel): array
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
            if (!in_array($target, $wheel, true)) {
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
