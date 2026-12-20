<?php

declare(strict_types=1);

namespace BlazingSun\Api\Tests\Unit;

use BlazingSun\Api\Http\HttpException;
use BlazingSun\Api\Space\RouletteGame;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;

final class RouletteGameTest extends TestCase
{
    /**
     * @param array<string, mixed> $more
     * @return array<string, mixed>
     */
    private static function bet(string $type, array $more = []): array
    {
        return ['type' => $type, 'key' => "$type-x", 'tokens' => 1, 'multiplier' => 10, ...$more];
    }

    public function testTheWheelIsAmericanAndEveryNumberHasItsColourAndParity(): void
    {
        self::assertCount(38, array_unique(RouletteGame::WHEEL));
        self::assertSame(['green', 'green', 'red', 'black', 'red'], array_map(RouletteGame::color(...), ['0', '00', '1', '2', '36']));
        self::assertSame(['zero', 'zero', 'odd', 'even'], array_map(RouletteGame::parity(...), ['0', '00', '1', '36']));
    }

    public function testBetsAreCleanedAndCostTheirChips(): void
    {
        $bets = RouletteGame::bets([
            ['type' => 'Straight', 'key' => 'Straight-7', 'tokens' => 2, 'multiplier' => 5, 'targets' => [7], 'label' => '<b>'],
            self::bet('color', ['value' => 'red']),
        ]);

        self::assertSame(['type' => 'straight', 'targets' => ['7'], 'value' => null, 'tokens' => 2, 'multiplier' => 5, 'stake' => 10, 'key' => 'straight-7', 'payout' => 35, 'partage' => false], $bets[0]);
        self::assertSame(20, RouletteGame::stake($bets));
    }

    /** @return iterable<string, array{array<string, mixed>, string, int}> bet of 10, result, what it pays back */
    public static function paid(): iterable
    {
        yield 'straight' => [self::bet('straight', ['targets' => ['00']]), '00', 360];
        yield 'straight lost' => [self::bet('straight', ['targets' => ['0']]), '00', 0];
        yield 'split' => [self::bet('split', ['targets' => ['1', '2']]), '2', 180];
        yield 'street' => [self::bet('street', ['targets' => ['1', '2', '3']]), '3', 120];
        yield 'corner' => [self::bet('corner', ['targets' => ['1', '2', '4', '5']]), '5', 90];
        yield 'line' => [self::bet('line', ['targets' => ['1', '2', '3', '4', '5', '6']]), '6', 60];
        yield 'basket' => [self::bet('basket', ['targets' => ['3', '2', '1', '00', '0']]), '0', 70];
        yield 'column' => [self::bet('column', ['value' => 'col3']), '36', 30];
        yield 'column lost' => [self::bet('column', ['value' => 'col3']), '35', 0];
        yield 'dozen' => [self::bet('dozen', ['value' => '2nd12']), '13', 30];
        yield 'dozen on zero' => [self::bet('dozen', ['value' => '1st12']), '0', 0];
        yield 'colour' => [self::bet('color', ['value' => 'black']), '2', 20];
        yield 'parity' => [self::bet('parity', ['value' => 'even']), '2', 20];
        yield 'parity on zero' => [self::bet('parity', ['value' => 'even']), '00', 0];
        yield 'range' => [self::bet('range', ['value' => 'high']), '19', 20];
        yield 'range lost' => [self::bet('range', ['value' => 'low']), '19', 0];
    }

    /** @param array<string, mixed> $bet */
    #[DataProvider('paid')]
    public function testAWinningBetIsPaidWithItsStake(array $bet, string $number, int $paid): void
    {
        $bets = RouletteGame::bets([$bet]);

        self::assertSame(10, RouletteGame::stake($bets));
        self::assertSame($paid, RouletteGame::winnings($bets, $number));
    }

    public function testASectorIsAStraightBetOnEachOfItsNumbers(): void
    {
        $bets = RouletteGame::bets([self::bet('sector', ['value' => 'zeroZone', 'targets' => ['0', '2', '14']])]);

        self::assertSame(30, RouletteGame::stake($bets));
        self::assertSame(360, RouletteGame::winnings($bets, '14'));
        self::assertSame(0, RouletteGame::winnings($bets, '15'));
        // Covering the whole wheel always loses the house edge: 38 chips staked, 36 back.
        $all = RouletteGame::bets([self::bet('sector', ['targets' => RouletteGame::WHEEL])]);
        self::assertSame([380, 360], [RouletteGame::stake($all), RouletteGame::winnings($all, '00')]);
    }

    public function testTheEuropeanWheelHasOneZeroAndIsChosenByName(): void
    {
        $numbers = RouletteGame::EUROPEAN_WHEEL;
        sort($numbers);
        self::assertSame(array_map(strval(...), range(0, 36)), array_values(array_unique($numbers)));
        self::assertCount(37, RouletteGame::EUROPEAN_WHEEL);
        self::assertSame(RouletteGame::EUROPEAN_WHEEL, RouletteGame::wheel('french'));
        self::assertSame([RouletteGame::WHEEL, RouletteGame::WHEEL, RouletteGame::WHEEL], [RouletteGame::wheel('american'), RouletteGame::wheel(null), RouletteGame::wheel('european')]);
        self::assertSame([RouletteGame::TRIPLE_WHEEL, RouletteGame::MINI_WHEEL], [RouletteGame::wheel('triple'), RouletteGame::wheel('mini')]);
    }

    /** @return iterable<string, array{string, int, string, int}> zone, its stake for one chip of 10, result, what it pays back */
    public static function zones(): iterable
    {
        yield 'voisins on its trio' => ['voisins', 90, '0', 240];
        yield 'voisins on its corner' => ['voisins', 90, '26', 180];
        yield 'voisins on a split' => ['voisins', 90, '4', 180];
        yield 'voisins lost' => ['voisins', 90, '1', 0];
        yield 'zero on its straight' => ['zero', 40, '26', 360];
        yield 'zero on a split' => ['zero', 40, '0', 180];
        yield 'tiers' => ['tiers', 60, '33', 180];
        yield 'orphelins on two splits' => ['orphelins', 50, '17', 360];
        yield 'orphelins on its straight' => ['orphelins', 50, '1', 360];
    }

    #[DataProvider('zones')]
    public function testAEuropeanZoneIsTheClassicCasinoBet(string $zone, int $stake, string $number, int $paid): void
    {
        $bets = RouletteGame::bets([self::bet('sector', ['value' => $zone, 'targets' => ['1']])], RouletteGame::EUROPEAN_WHEEL);

        self::assertSame([$stake, $paid], [RouletteGame::stake($bets), RouletteGame::winnings($bets, $number)]);
    }

    public function testTheEuropeanTableRefusesWhatIsNotOnIt(): void
    {
        foreach ([[self::bet('straight', ['targets' => ['00']]), 'Invalid target number selected.'], [self::bet('sector', ['value' => 'zerozone', 'targets' => ['0']]), 'Invalid sector selection.']] as [$bet, $message]) {
            try {
                RouletteGame::bets([$bet], RouletteGame::EUROPEAN_WHEEL);
                self::fail('accepted');
            } catch (HttpException $error) {
                self::assertSame($message, $error->getMessage());
            }
        }
    }

    public function testTheTripleZeroWheelHasThreeGreenZeros(): void
    {
        self::assertCount(39, array_unique(RouletteGame::TRIPLE_WHEEL));
        self::assertSame(['0', '000', '00', '32'], array_slice(RouletteGame::TRIPLE_WHEEL, 0, 4));
        self::assertSame(['green', 'zero'], [RouletteGame::color('000', RouletteGame::TRIPLE_WHEEL), RouletteGame::parity('000')]);
        $wheel = RouletteGame::TRIPLE_WHEEL;
        $trio = RouletteGame::bets([self::bet('street', ['targets' => ['0', '00', '000']])], $wheel);
        $straight = RouletteGame::bets([self::bet('straight', ['targets' => ['000']])], $wheel);
        $red = RouletteGame::bets([self::bet('color', ['value' => 'red'])], $wheel);
        self::assertSame([120, 360, 0, 20], [RouletteGame::winnings($trio, '000'), RouletteGame::winnings($straight, '000'), RouletteGame::winnings($red, '000'), RouletteGame::winnings($red, '1')]);
    }

    public function testTheMiniWheelHasThirteenPocketsOddRedAndEvenBlack(): void
    {
        self::assertSame(['0', '5', '12', '3', '10', '1', '8', '9', '2', '7', '6', '11', '4'], RouletteGame::MINI_WHEEL);
        self::assertSame(['red', 'black', 'black', 'red', 'green'], array_map(static fn (string $number): string => RouletteGame::color($number, RouletteGame::MINI_WHEEL), ['1', '2', '12', '11', '0']));
    }

    /** @return iterable<string, array{array<string, mixed>, string, int}> bet of 10 on the mini wheel, result, what it pays back */
    public static function miniPaid(): iterable
    {
        yield 'straight' => [self::bet('straight', ['targets' => ['7']]), '7', 120];
        yield 'zero' => [self::bet('straight', ['targets' => ['0']]), '0', 120];
        yield 'split' => [self::bet('split', ['targets' => ['1', '2']]), '2', 60];
        yield 'street' => [self::bet('street', ['targets' => ['1', '2', '3']]), '3', 40];
        yield 'corner' => [self::bet('corner', ['targets' => ['1', '2', '4', '5']]), '5', 30];
        yield 'six numbers' => [self::bet('line', ['targets' => ['1', '2', '3', '4', '5', '6']]), '6', 20];
        yield 'column of four' => [self::bet('column', ['value' => 'col1']), '10', 30];
        yield 'column lost' => [self::bet('column', ['value' => 'col1']), '11', 0];
        yield 'red is odd' => [self::bet('color', ['value' => 'red']), '11', 20];
        yield 'black is even' => [self::bet('color', ['value' => 'black']), '12', 20];
        yield 'low is 1 to 6' => [self::bet('range', ['value' => 'low']), '6', 20];
        yield 'high is 7 to 12' => [self::bet('range', ['value' => 'high']), '7', 20];
        yield 'la partage on zero' => [self::bet('color', ['value' => 'red']), '0', 5];
        yield 'la partage on parity' => [self::bet('parity', ['value' => 'even']), '0', 5];
        yield 'no partage on a column' => [self::bet('column', ['value' => 'col1']), '0', 0];
        yield 'a fun zone is a chip on each number' => [self::bet('sector', ['value' => 'sunrise', 'targets' => ['8', '9']]), '9', 120];
    }

    /** @param array<string, mixed> $bet */
    #[DataProvider('miniPaid')]
    public function testTheMiniTablePaysItsOwnOdds(array $bet, string $number, int $paid): void
    {
        $bets = RouletteGame::bets([$bet], RouletteGame::MINI_WHEEL);

        self::assertSame($paid, RouletteGame::winnings($bets, $number));
    }

    /** The room E2E's chips of 5 on red and on black when 0 comes: half of each back, rounded down, only on the mini wheel. */
    public function testRedAndBlackOnZeroGiveFourBackOnlyOnTheMiniWheel(): void
    {
        $chips = [self::bet('color', ['value' => 'red', 'key' => 'color-red', 'multiplier' => 5]), self::bet('color', ['value' => 'black', 'key' => 'color-black', 'multiplier' => 5])];

        self::assertSame(4, RouletteGame::winnings(RouletteGame::bets($chips, RouletteGame::MINI_WHEEL), '0'));
        self::assertSame(0, RouletteGame::winnings(RouletteGame::bets($chips, RouletteGame::EUROPEAN_WHEEL), '0'));
        self::assertSame(0, RouletteGame::winnings(RouletteGame::bets($chips, RouletteGame::WHEEL), '0'));
        self::assertSame(0, RouletteGame::winnings(RouletteGame::bets($chips, RouletteGame::TRIPLE_WHEEL), '0'));
    }

    public function testTheMiniTableRefusesWhatIsNotOnIt(): void
    {
        foreach ([[self::bet('dozen', ['value' => '1st12']), 'Unsupported bet type.'], [self::bet('straight', ['targets' => ['13']]), 'Invalid target number selected.']] as [$bet, $message]) {
            try {
                RouletteGame::bets([$bet], RouletteGame::MINI_WHEEL);
                self::fail('accepted');
            } catch (HttpException $error) {
                self::assertSame($message, $error->getMessage());
            }
        }
    }

    public function testTheBetMultiplierIsOneToFive(): void
    {
        self::assertSame([1, 5, 5, 1, 1, 1], array_map(RouletteGame::betMultiplier(...), [1, 5, '5', 6, 'x', null]));
    }

    /** @return iterable<string, array{mixed, string}> */
    public static function invalid(): iterable
    {
        yield 'not a list' => ['x', 'Invalid bets payload.'];
        yield 'empty' => [[], 'At least one bet is required.'];
        yield 'not a bet' => [['x'], 'Bet is missing required fields.'];
        yield 'no tokens' => [[self::bet('color', ['value' => 'red', 'tokens' => 0])], 'Bet is missing required fields.'];
        yield 'negative tokens' => [[self::bet('color', ['value' => 'red', 'tokens' => -1])], 'Tokens must be at least 1.'];
        yield 'no key' => [[self::bet('color', ['value' => 'red', 'key' => ''])], 'Invalid bet key received.'];
        yield 'type' => [[self::bet('jackpot')], 'Unsupported bet type.'];
        yield 'chip' => [[self::bet('color', ['value' => 'red', 'multiplier' => 3])], 'Invalid multiplier selected.'];
        yield 'too many chips' => [[self::bet('color', ['value' => 'red', 'tokens' => 17])], 'Maximum chips reached for one field.'];
        yield 'too many chips together' => [array_fill(0, 17, self::bet('color', ['value' => 'red'])), 'Maximum chips reached for one field.'];
        yield 'targets' => [[self::bet('straight', ['targets' => '7'])], 'Targets must be an array.'];
        yield 'target' => [[self::bet('straight', ['targets' => ['37']])], 'Invalid target number selected.'];
        yield 'straight' => [[self::bet('straight', ['targets' => ['1', '2']])], 'Straight bets require exactly 1 number(s).'];
        yield 'split' => [[self::bet('split', ['targets' => ['1']])], 'Split bets require exactly 2 number(s).'];
        yield 'basket' => [[self::bet('basket', ['targets' => ['0', '00', '1', '2', '4']])], 'Basket bet must include 0, 00, 1, 2, 3.'];
        yield 'empty sector' => [[self::bet('sector')], 'Sector bets require their numbers, each once.'];
        yield 'repeated sector' => [[self::bet('sector', ['targets' => ['1', '1']])], 'Sector bets require their numbers, each once.'];
        yield 'column' => [[self::bet('column', ['value' => 'col4'])], 'Invalid column selection.'];
        yield 'colour' => [[self::bet('color', ['value' => 'green'])], 'Invalid color selection.'];
        yield 'no value' => [[self::bet('range')], 'Invalid range selection.'];
    }

    #[DataProvider('invalid')]
    public function testWhatTheRulesDoNotAllowIsRefused(mixed $raw, string $message): void
    {
        try {
            RouletteGame::bets($raw);
            self::fail('accepted');
        } catch (HttpException $error) {
            self::assertSame([400, $message], [$error->getCode(), $error->getMessage()]);
        }
    }
}
