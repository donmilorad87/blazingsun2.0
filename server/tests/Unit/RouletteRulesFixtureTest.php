<?php

declare(strict_types=1);

namespace BlazingSun\Api\Tests\Unit;

use BlazingSun\Api\Http\HttpException;
use BlazingSun\Api\Space\RouletteGame;
use PHPUnit\Framework\TestCase;

/**
 * The page tests read the roulette's rules from tests/unit/fixtures/rouletteRules.json: it must say what
 * RouletteGame says, so the pages are never tested against rules the server does not have.
 */
final class RouletteRulesFixtureTest extends TestCase
{
    private const string FIXTURE = __DIR__ . '/../../../tests/unit/fixtures/rouletteRules.json';

    /** The bets between the numbers, each placed somewhere every wheel has (the basket where it lies). */
    private const array INSIDE = [
        'split' => ['1', '2'],
        'street' => ['1', '2', '3'],
        'corner' => ['1', '2', '4', '5'],
        'line' => ['1', '2', '3', '4', '5', '6'],
        'basket' => ['0', '00', '1', '2', '3'],
    ];

    /** @return array<string, mixed> */
    private static function rules(): array
    {
        $json = file_get_contents(self::FIXTURE);
        self::assertIsString($json, 'the fixture is there');
        $rules = json_decode($json, true, 16, JSON_THROW_ON_ERROR);
        self::assertIsArray($rules);

        return $rules;
    }

    private static function constant(string $name): mixed
    {
        return (new \ReflectionClassConstant(RouletteGame::class, $name))->getValue();
    }

    /** @param list<string> $targets */
    private static function takes(string $wheel, string $type, array $targets, ?string $value = null): bool
    {
        try {
            RouletteGame::bets([['type' => $type, 'key' => "$type-x", 'tokens' => 1, 'multiplier' => 1, 'targets' => $targets, 'value' => $value]], RouletteGame::wheel($wheel));
        } catch (HttpException) {
            return false;
        }

        return true;
    }

    public function testTheFixtureHoldsOnlyWhatThisTestChecks(): void
    {
        self::assertSame(['about', 'wheels', 'targetCounts', 'basket', 'insideTypes', 'zones', 'zeroBets'], array_keys(self::rules()));
    }

    public function testTheWheelsAreTheServersInTheirOrder(): void
    {
        $wheels = self::rules()['wheels'];
        self::assertSame(['french', 'american', 'triple', 'mini'], array_keys($wheels));
        self::assertSame([RouletteGame::EUROPEAN_WHEEL, RouletteGame::WHEEL, RouletteGame::TRIPLE_WHEEL, RouletteGame::MINI_WHEEL], array_values($wheels));
        foreach ($wheels as $name => $wheel) {
            self::assertSame(RouletteGame::wheel($name), $wheel, $name);
        }
        self::assertSame([], array_diff(RouletteGame::TABLES, array_keys($wheels)), 'every table plays one of these wheels');
    }

    public function testTheTargetCountsAndTheBasketAreTheServers(): void
    {
        $rules = self::rules();
        self::assertSame(self::constant('TARGET_COUNTS'), $rules['targetCounts']);
        self::assertSame(self::constant('BASKET'), $rules['basket']);
    }

    public function testEachWheelTakesExactlyTheInsideBetsTheFixtureNames(): void
    {
        foreach (self::rules()['insideTypes'] as $wheel => $types) {
            $taken = array_keys(array_filter(self::INSIDE, static fn (array $targets, string $type): bool => self::takes($wheel, $type, $targets), ARRAY_FILTER_USE_BOTH));
            self::assertSame($types, $taken, $wheel);
        }
    }

    public function testTheZonesAreTheFrenchTablesRacetrackBets(): void
    {
        foreach (self::rules()['zones'] as $zone => ['chips' => $chips, 'numbers' => $numbers]) {
            $bet = RouletteGame::bets([['type' => 'sector', 'key' => "sector-$zone", 'tokens' => 1, 'multiplier' => 1, 'targets' => [], 'value' => $zone]], RouletteGame::wheel('french'))[0];
            self::assertSame(['zone', $numbers, $chips], [$bet['type'], $bet['targets'], $bet['stake']], $zone);
        }
        self::assertSame(array_keys(self::constant('ZONES')), array_keys(self::rules()['zones']), 'every zone, and no other');
    }

    public function testEveryBetRoundTheZerosIsOneItsWheelTakes(): void
    {
        foreach (self::rules()['zeroBets'] as $wheel => $bets) {
            foreach ($bets as $told) {
                [$type, $targets] = [strtok($told, ' '), array_slice(explode(' ', $told), 1)];
                self::assertNotSame([], array_intersect($targets, ['0', '00', '000']), "$wheel: $told lies by a zero");
                self::assertTrue(self::takes($wheel, (string) $type, $targets), "$wheel: $told");
            }
        }
    }
}
