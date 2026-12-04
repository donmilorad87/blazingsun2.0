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

        self::assertSame(['type' => 'straight', 'targets' => ['7'], 'value' => null, 'tokens' => 2, 'multiplier' => 5, 'stake' => 10, 'key' => 'straight-7'], $bets[0]);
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
