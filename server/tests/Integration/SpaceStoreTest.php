<?php

declare(strict_types=1);

namespace BlazingSun\Api\Tests\Integration;

use BlazingSun\Api\Models\SpaceStore;
use BlazingSun\Api\Models\Users;
use BlazingSun\Api\Space\SlotGame;

final class SpaceStoreTest extends DatabaseTestCase
{
    private SpaceStore $store;

    protected function setUp(): void
    {
        parent::setUp();
        $this->migrator()->run();
        $users = new Users($this->connection);
        $users->create('player_one', 'one@example.test', 'hash-1', str_repeat('a', 64));
        $users->activate(str_repeat('a', 64), 1000);
        $this->store = new SpaceStore($this->connection);
    }

    public function testSpinsAreKeptWithTheirTotalsAndTheirMiniGame(): void
    {
        $request = SlotGame::request(['ulog' => 2, 'nacin' => 2]);
        $won = SlotGame::spin($request, [5, 5, 5, 4, 3], static fn (int $min, int $max): int => $min);
        $lost = SlotGame::spin($request, [1, 2, 3, 4, 5], random_int(...));
        $this->store->saveSpin(1, $request, $won, 2);
        $this->store->saveSpin(1, $request, $lost, 2);
        $this->store->attachMiniGame(1, ['tickets' => [[1]]], [1, 2, 3], 10, 25);
        $this->store->attachMiniGame(1, ['tickets' => [[2]]], [4], 10, 0); // no spin is waiting any more: not stored

        $page = $this->store->spins(1, 1, 1);
        self::assertSame(2, $page['total']);
        self::assertSame(['id' => '1', 'reels' => [5, 5, 5, 4, 3], 'active_lines' => 1, 'bet_per_line' => 2, 'total_bet' => 2, 'total_payout' => 170, 'net_result' => 168, 'joker_enabled' => false, 'mini_game_triggered' => true, 'reward_mode' => 'single', 'game_mode' => 'numbers'], array_diff_key($page['items'][0], ['timestamp' => 0]));
        self::assertMatchesRegularExpression('/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.000Z$/', $page['items'][0]['timestamp']);
        self::assertSame('[1,2,3]', $this->connection->scalar('SELECT mini_game_drawn_json FROM space_spins WHERE id = 1'));

        self::assertSame(['user_id' => 1, 'total_spins' => 2, 'total_wagered' => 4, 'total_won' => 170, 'total_net' => 166, 'wins' => 1, 'losses' => 1, 'win_rate' => 50.0, 'biggest_win' => 170, 'biggest_loss' => -2, 'mini_games_triggered' => 1], $this->store->stats(1));
        self::assertSame(0, $this->store->stats(2)['total_spins']);
    }

    public function testTheRouletteHistoryKeepsSpinsAndAddedCreditsNewestFirst(): void
    {
        $this->store->saveRoulette(1, '00', 30, 0, ['bets' => [['type' => 'color', 'value' => 'red']], 'meta' => ['bet_multiplier' => 3]]);
        $this->store->saveRoulette(1, SpaceStore::ROULETTE_CREDIT, 0, 1000, ['bets' => [], 'meta' => ['amount' => 1000]]);

        $page = $this->store->rouletteHistory(1, 1, 0);
        self::assertSame(2, $page['total']);
        self::assertSame(['id' => 2, 'event_type' => 'credit', 'result_number' => 'credit', 'total_stake' => 0, 'payout' => 1000, 'bets_json' => '{"bets":[],"meta":{"amount":1000}}'], array_diff_key($page['items'][0], ['created_at' => 0]));
        self::assertMatchesRegularExpression('/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.000Z$/', $page['items'][0]['created_at']);
        self::assertSame(['game', '00', 30], array_values(array_intersect_key($this->store->rouletteHistory(1, 1, 1)['items'][0], ['event_type' => 0, 'result_number' => 0, 'total_stake' => 0])));
        self::assertSame(['total' => 0, 'items' => []], $this->store->rouletteHistory(2, 16, 0));
    }

    public function testTheCreditHistoryIsPagedAndATopupIsClaimedOnce(): void
    {
        (new Users($this->connection))->changeCredits(1, 'slot', 100, 0, 'Slot machine: staked 100, won 0', 10_000);

        $page = $this->store->transactions(1, 1, 0);
        self::assertSame(2, $page['total']);
        self::assertSame(['id' => 2, 'type' => 'slot', 'direction' => 'debit', 'amount_coins' => 100, 'signed_amount_coins' => -100, 'description' => 'Slot machine: staked 100, won 0', 'provider' => ''], array_diff_key($page['items'][0], ['created_at' => 0]));
        self::assertSame('gift', $this->store->transactions(1, 1, 1)['items'][0]['type']);

        self::assertTrue($this->store->claimTopup('cs_test_1', 1, 500));
        self::assertFalse($this->store->claimTopup('cs_test_1', 1, 500));
        self::assertTrue($this->store->topupClaimed('cs_test_1'));
        $this->store->releaseTopup('cs_test_1');
        self::assertFalse($this->store->topupClaimed('cs_test_1'));
    }

    public function testAnAccountHasOneStripeCustomerAndADefaultCard(): void
    {
        self::assertNull($this->store->stripeCustomer(1));
        $this->store->setStripeCustomer(1, 'cus_1');
        $this->store->setStripeCustomer(1, 'cus_2');
        $this->store->setDefaultCard(1, 'pm_1');

        self::assertSame(['customer' => 'cus_1', 'card' => 'pm_1'], $this->store->stripeCustomer(1));
    }
}
