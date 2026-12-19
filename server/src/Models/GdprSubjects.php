<?php

declare(strict_types=1);

namespace BlazingSun\Api\Models;

use BlazingSun\Api\Database\Connection;

/**
 * Everything the site's tables keep about one account, read for an export (Art. 15/20) and deleted for an erasure
 * (Art. 17). Gdpr\PersonalData turns the rows into the export's groups.
 */
final readonly class GdprSubjects
{
    public const int MAX_ROWS = 1000;

    /** group key => [label, SQL of its rows for one user id]. Fixed SQL, the user id is the only parameter. */
    private const array GROUPS = [
        'account' => ['Account', 'SELECT id, username, email, IF(activated_at IS NULL, \'no\', \'yes\') AS activated, created_at AS registered, credits, COALESCE(avatar, \'\') AS profile_picture FROM users WHERE id = ?'],
        'credits' => ['Play credits history', 'SELECT kind, amount, balance, note, created_at FROM credit_transactions WHERE user_id = ? ORDER BY id DESC'],
        'slot_machine' => ['Slot machine spins', 'SELECT game_type, total_bet, total_payout, net_result, created_at FROM space_spins WHERE user_id = ? ORDER BY id DESC'],
        'roulette' => ['Roulette history', 'SELECT event_type, result_number, total_stake, payout, created_at FROM space_roulette_history WHERE user_id = ? ORDER BY id DESC'],
        'roulette_room' => ['Roulette Room bets', 'SELECT r.table_key, r.round_no, b.seat, b.bet_type, COALESCE(b.bet_value, \'\') AS bet_value, b.targets_json AS numbers, b.tokens, b.chip, b.stake, COALESCE(r.result_number, \'\') AS result_number, b.created_at FROM room_roulette_bets b JOIN room_roulette_rounds r ON r.id = b.round_id WHERE b.user_id = ? ORDER BY b.id DESC'],
        'roulette_room_winnings' => ['Roulette Room winnings', 'SELECT r.table_key, r.round_no, r.result_number, w.amount, w.created_at FROM room_roulette_winnings w JOIN room_roulette_rounds r ON r.id = w.round_id WHERE w.user_id = ? ORDER BY w.id DESC'],
        'roulette_room_seat' => ['Roulette Room seat', 'SELECT table_key, seat, figure, FROM_UNIXTIME(expires_at) AS kept_until FROM room_roulette_seats WHERE user_id = ?'],
        'payments' => ['Credit purchases', 'SELECT session_id, credits, created_at FROM space_topups WHERE user_id = ? ORDER BY created_at DESC'],
        'stripe' => ['Payment customer', 'SELECT customer_id, COALESCE(default_payment_method, \'\') AS default_payment_method FROM space_stripe_customers WHERE user_id = ?'],
        'cv_content' => ['CV texts', 'SELECT v.scope, v.field, v.lang, v.value FROM content_values v WHERE v.scope IN (SELECT CONCAT(\'item:\', item_id) FROM item_owners WHERE user_id = ?) OR v.scope LIKE CONCAT(\'user:\', ?, \':%\') ORDER BY v.scope, v.field, v.lang'],
    ];

    public function __construct(private Connection $connection)
    {
    }

    /**
     * The rows of every group, as plain strings.
     *
     * @return array<string, array{label: string, rows: list<array<string, string>>}>
     */
    public function rows(int $userId): array
    {
        $groups = [];
        foreach (self::GROUPS as $key => [$label, $sql]) {
            $params = array_fill(0, substr_count($sql, '?'), $userId);
            $rows = $this->connection->select($sql . ' LIMIT ' . self::MAX_ROWS, $params);
            $groups[$key] = ['label' => $label, 'rows' => array_map(static fn (array $row): array => array_map(static fn (mixed $value): string => (string) $value, $row), $rows)];
        }

        return $groups;
    }

    /** The CV profile document (user_profiles), or null. */
    public function profileJson(int $userId): ?string
    {
        $json = $this->connection->scalar('SELECT data FROM user_profiles WHERE user_id = ?', [$userId]);

        return is_string($json) ? $json : null;
    }

    /**
     * Deletes the account and everything that hangs off it (credits, games, payments, profile, acceptances and
     * details go with it: ON DELETE CASCADE), its CV's items and texts first (item_owners has no cascade).
     * Returns the avatar's file name, which the caller deletes once this committed.
     */
    public function delete(int $userId): ?string
    {
        assert($userId > 0, 'an account id');

        return $this->connection->transaction(function () use ($userId): ?string {
            $avatar = $this->connection->scalar('SELECT avatar FROM users WHERE id = ? FOR UPDATE', [$userId]);
            $this->connection->execute("DELETE FROM content_values WHERE scope IN (SELECT CONCAT('item:', item_id) FROM item_owners WHERE user_id = ?) OR scope LIKE CONCAT('user:', ?, ':%')", [$userId, $userId]);
            // The item ids first: deleting an item cascades to the item_owners row a join would read.
            $items = array_map(static fn (array $row): int => (int) $row['item_id'], $this->connection->select('SELECT item_id FROM item_owners WHERE user_id = ?', [$userId]));
            foreach (array_chunk($items, 100) as $chunk) {
                $this->connection->execute('DELETE FROM items WHERE id IN (' . implode(', ', array_fill(0, count($chunk), '?')) . ')', $chunk);
            }
            $this->connection->execute('UPDATE gdpr_consents SET user_id = NULL, ip = NULL WHERE user_id = ?', [$userId]);
            $this->connection->execute('UPDATE gdpr_requests SET user_id = NULL WHERE user_id = ?', [$userId]);
            $this->connection->execute('DELETE FROM users WHERE id = ?', [$userId]);

            return is_string($avatar) ? $avatar : null;
        });
    }
}
