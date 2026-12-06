<?php

declare(strict_types=1);

namespace BlazingSun\Api\Models;

use BlazingSun\Api\Database\Connection;
use BlazingSun\Api\Space\SlotGame;

/**
 * What Blazing Sun in Space keeps: the spins of the slot machine (space_spins), what was played on the roulette
 * (space_roulette_history), the Stripe customers and the paid top-ups of the wallet, and the pages of an account's
 * credit history (credit_transactions).
 *
 * @phpstan-import-type SpinRequest from SlotGame
 * @phpstan-import-type SpinResult from SlotGame
 */
final readonly class SpaceStore
{
    /** The "result" of a roulette history row that is not a spin: credits added from the game. */
    public const string ROULETTE_CREDIT = 'credit';

    public function __construct(private Connection $connection)
    {
    }

    /**
     * @param SpinRequest $request
     * @param SpinResult $result
     */
    public function saveSpin(int $userId, array $request, array $result, int $bet): void
    {
        assert($bet >= 0 && $result['totalPayout'] >= 0, 'amounts are never negative');
        $this->connection->execute(
            'INSERT INTO space_spins (user_id, reels_json, grid_json, active_lines_json, winning_lines_json, reward_mode, game_type, bet_per_line, total_bet, total_payout, net_result, joker_position, joker_cost, mini_game_triggered) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
            [
                $userId,
                json_encode($result['reels'], JSON_THROW_ON_ERROR),
                $result['grid'] === null ? null : json_encode($result['grid'], JSON_THROW_ON_ERROR),
                json_encode($request['brojLinija'], JSON_THROW_ON_ERROR),
                json_encode($result['winningLines'], JSON_THROW_ON_ERROR),
                $request['nacin'] === 1 ? 'multi' : 'single',
                SlotGame::MODE_NAMES[$request['igra']],
                $request['ulog'],
                $bet,
                $result['totalPayout'],
                $result['totalPayout'] - $bet,
                $request['dzoker'] > 0 ? min($request['dzoker'], 255) : null,
                $request['vrednostDzokera'],
                $result['miniGameTriggered'] ? 1 : 0,
            ],
        );
    }

    /**
     * Stores a played mini game with the newest spin that opened one and is still waiting for it (none: not stored).
     *
     * @param array<string, mixed> $played
     * @param list<int> $drawn
     */
    public function attachMiniGame(int $userId, array $played, array $drawn, int $bet, int $payout): void
    {
        assert($bet >= 0 && $payout >= 0, 'amounts are never negative');
        $this->connection->execute(
            "UPDATE space_spins SET mini_game_mode = 'ticket', mini_game_played_json = ?, mini_game_drawn_json = ?, mini_game_total_bet = ?, mini_game_total_payout = ? WHERE user_id = ? AND mini_game_triggered = 1 AND mini_game_mode IS NULL ORDER BY id DESC LIMIT 1",
            [json_encode($played, JSON_THROW_ON_ERROR), json_encode($drawn, JSON_THROW_ON_ERROR), $bet, $payout, $userId],
        );
    }

    /** @return array{total: int, items: list<array<string, mixed>>} one page of an account's spins, newest first */
    public function spins(int $userId, int $limit, int $offset): array
    {
        assert($limit > 0 && $offset >= 0, 'a page of the history');
        $rows = $this->connection->select('SELECT id, reels_json, active_lines_json, bet_per_line, total_bet, total_payout, net_result, joker_position, mini_game_triggered, reward_mode, game_type, UNIX_TIMESTAMP(created_at) AS at FROM space_spins WHERE user_id = ? ORDER BY id DESC LIMIT ? OFFSET ?', [$userId, $limit, $offset]);

        return ['total' => (int) $this->connection->scalar('SELECT COUNT(*) FROM space_spins WHERE user_id = ?', [$userId]), 'items' => array_map(static fn (array $row): array => [
            'id' => (string) $row['id'],
            'reels' => json_decode((string) $row['reels_json'], true),
            'active_lines' => array_sum((array) json_decode((string) $row['active_lines_json'], true)),
            'bet_per_line' => (int) $row['bet_per_line'],
            'total_bet' => (int) $row['total_bet'],
            'total_payout' => (int) $row['total_payout'],
            'net_result' => (int) $row['net_result'],
            'joker_enabled' => $row['joker_position'] !== null,
            'mini_game_triggered' => (bool) $row['mini_game_triggered'],
            'reward_mode' => (string) $row['reward_mode'],
            'game_mode' => (string) $row['game_type'],
            'timestamp' => gmdate('Y-m-d\TH:i:s.000\Z', (int) $row['at']),
        ], $rows)];
    }

    /**
     * One row of the roulette's history: a spin with its result, or credits added from the game (ROULETTE_CREDIT).
     *
     * @param array{bets: list<array<string, mixed>>, meta: array<string, int|string>} $record
     */
    public function saveRoulette(int $userId, string $number, int $stake, int $payout, array $record): void
    {
        assert($stake >= 0 && $payout >= 0, 'amounts are never negative');
        $this->connection->execute(
            'INSERT INTO space_roulette_history (user_id, event_type, result_number, total_stake, payout, bets_json) VALUES (?, ?, ?, ?, ?, ?)',
            [$userId, $number === self::ROULETTE_CREDIT ? 'credit' : 'game', $number, $stake, $payout, json_encode($record, JSON_THROW_ON_ERROR)],
        );
    }

    /** @return array{total: int, items: list<array<string, mixed>>} one page of an account's roulette history, newest first, as the game's page reads it */
    public function rouletteHistory(int $userId, int $limit, int $offset): array
    {
        assert($limit > 0 && $offset >= 0, 'a page of the history');
        $rows = $this->connection->select('SELECT id, event_type, result_number, total_stake, payout, bets_json, UNIX_TIMESTAMP(created_at) AS at FROM space_roulette_history WHERE user_id = ? ORDER BY id DESC LIMIT ? OFFSET ?', [$userId, $limit, $offset]);

        return ['total' => (int) $this->connection->scalar('SELECT COUNT(*) FROM space_roulette_history WHERE user_id = ?', [$userId]), 'items' => array_map(static fn (array $row): array => [
            'id' => (int) $row['id'],
            'event_type' => (string) $row['event_type'],
            'result_number' => (string) $row['result_number'],
            'total_stake' => (int) $row['total_stake'],
            'payout' => (int) $row['payout'],
            'bets_json' => (string) $row['bets_json'],
            'created_at' => gmdate('Y-m-d\TH:i:s.000\Z', (int) $row['at']),
        ], $rows)];
    }

    /** @return array<string, int|float> the totals of an account's spins */
    public function stats(int $userId): array
    {
        $row = $this->connection->select('SELECT COUNT(*) AS spins, COALESCE(SUM(total_bet), 0) AS wagered, COALESCE(SUM(total_payout), 0) AS won, COALESCE(SUM(net_result), 0) AS net, COALESCE(SUM(total_payout > 0), 0) AS wins, COALESCE(MAX(total_payout), 0) AS biggest_win, COALESCE(MIN(net_result), 0) AS biggest_loss, COALESCE(SUM(mini_game_triggered), 0) AS mini_games FROM space_spins WHERE user_id = ?', [$userId])[0];
        $spins = (int) $row['spins'];
        $wins = (int) $row['wins'];

        return [
            'user_id' => $userId,
            'total_spins' => $spins,
            'total_wagered' => (int) $row['wagered'],
            'total_won' => (int) $row['won'],
            'total_net' => (int) $row['net'],
            'wins' => $wins,
            'losses' => $spins - $wins,
            'win_rate' => $spins > 0 ? $wins / $spins * 100 : 0.0,
            'biggest_win' => (int) $row['biggest_win'],
            'biggest_loss' => (int) $row['biggest_loss'],
            'mini_games_triggered' => (int) $row['mini_games'],
        ];
    }

    /** @return array{total: int, items: list<array<string, mixed>>} one page of an account's credit history, newest first */
    public function transactions(int $userId, int $limit, int $offset): array
    {
        assert($limit > 0 && $offset >= 0, 'a page of the history');
        $rows = $this->connection->select('SELECT id, kind, amount, note, UNIX_TIMESTAMP(created_at) AS at FROM credit_transactions WHERE user_id = ? ORDER BY id DESC LIMIT ? OFFSET ?', [$userId, $limit, $offset]);

        return ['total' => (int) $this->connection->scalar('SELECT COUNT(*) FROM credit_transactions WHERE user_id = ?', [$userId]), 'items' => array_map(static fn (array $row): array => [
            'id' => (int) $row['id'],
            'type' => (string) $row['kind'],
            'direction' => (int) $row['amount'] < 0 ? 'debit' : 'credit',
            'amount_coins' => abs((int) $row['amount']),
            'signed_amount_coins' => (int) $row['amount'],
            'description' => (string) $row['note'],
            'provider' => $row['kind'] === 'stripe' ? 'stripe' : '',
            'created_at' => gmdate('Y-m-d\TH:i:s.000\Z', (int) $row['at']),
        ], $rows)];
    }

    /** @return array{customer: string, card: string|null}|null the account's Stripe customer and default card */
    public function stripeCustomer(int $userId): ?array
    {
        $row = $this->connection->select('SELECT customer_id, default_payment_method FROM space_stripe_customers WHERE user_id = ?', [$userId])[0] ?? null;

        return $row === null ? null : ['customer' => (string) $row['customer_id'], 'card' => $row['default_payment_method'] === null ? null : (string) $row['default_payment_method']];
    }

    /** Remembers the account's Stripe customer; one that is already known stays. */
    public function setStripeCustomer(int $userId, string $customer): void
    {
        $this->connection->execute('INSERT IGNORE INTO space_stripe_customers (user_id, customer_id) VALUES (?, ?)', [$userId, $customer]);
    }

    public function setDefaultCard(int $userId, ?string $paymentMethod): void
    {
        $this->connection->execute('UPDATE space_stripe_customers SET default_payment_method = ? WHERE user_id = ?', [$paymentMethod, $userId]);
    }

    /** Claims a paid Checkout session; false when it was already claimed (the top-up is credited once). */
    public function claimTopup(string $sessionId, int $userId, int $credits): bool
    {
        assert($credits > 0, 'a top-up adds credits');

        return $this->connection->execute('INSERT IGNORE INTO space_topups (session_id, user_id, credits) VALUES (?, ?, ?)', [$sessionId, $userId, $credits]) === 1;
    }

    /** Gives a claim back (the credits could not be added). */
    public function releaseTopup(string $sessionId): void
    {
        $this->connection->execute('DELETE FROM space_topups WHERE session_id = ?', [$sessionId]);
    }

    public function topupClaimed(string $sessionId): bool
    {
        return $this->connection->scalar('SELECT 1 FROM space_topups WHERE session_id = ?', [$sessionId]) !== null;
    }
}
