<?php

declare(strict_types=1);

namespace BlazingSun\Api\Models;

use BlazingSun\Api\Database\Connection;

/**
 * What the Roulette Room keeps (migration 011): the rounds and what they threw (room_roulette_rounds), every bet
 * (room_roulette_bets), what the winning bets paid (room_roulette_winnings) and who sits where (room_roulette_seats).
 *
 * @phpstan-type StoredBet array{id: int, user_id: int, type: string, value: string|null, targets: list<string>, tokens: int, chip: int, stake: int}
 * @phpstan-type HallBet array{table: string, seat: int, id: int, user_id: int, type: string, value: string|null, targets: list<string>, tokens: int, chip: int, stake: int}
 */
final readonly class RoomRouletteStore
{
    public function __construct(private Connection $connection)
    {
    }

    /**
     * Runs $work as one transaction (Connection::transaction): all of it or none.
     *
     * @template T
     * @param callable(): T $work
     * @return T
     */
    public function transaction(callable $work): mixed
    {
        return $this->connection->transaction($work);
    }

    /** The id of a table's round, which exists from now on. Not inside a transaction: see lockRound(). */
    public function round(string $table, int $roundNo): int
    {
        assert($roundNo >= 0 && !$this->connection->pdo->inTransaction(), 'a round, made before the transaction that locks it');
        $this->connection->execute('INSERT IGNORE INTO room_roulette_rounds (table_key, round_no) VALUES (?, ?)', [$table, $roundNo]);

        return $this->roundId($table, $roundNo) ?? throw new \RuntimeException("Round $roundNo of $table could not be stored");
    }

    public function roundId(string $table, int $roundNo): ?int
    {
        $id = $this->connection->scalar('SELECT id FROM room_roulette_rounds WHERE table_key = ? AND round_no = ?', [$table, $roundNo]);

        return $id === null ? null : (int) $id;
    }

    /**
     * Locks a round until the transaction ends, so its bets and its settlement happen one after the other.
     *
     * @return string|null the number it threw (it is settled then), or null while it has none
     */
    public function lockRound(int $roundId): ?string
    {
        assert($roundId > 0 && $this->connection->pdo->inTransaction(), 'a lock lives in a transaction');
        $rows = $this->connection->select('SELECT result_number FROM room_roulette_rounds WHERE id = ? FOR UPDATE', [$roundId]);
        if ($rows === []) {
            throw new \RuntimeException("Round $roundId is gone");
        }

        return $rows[0]['result_number'] === null ? null : (string) $rows[0]['result_number'];
    }

    /** Writes what a round threw; its bets were paid in the same transaction. */
    public function finish(int $roundId, string $number): void
    {
        $changed = $this->connection->execute('UPDATE room_roulette_rounds SET result_number = ?, thrown_at = NOW(), settled_at = NOW() WHERE id = ? AND settled_at IS NULL', [$number, $roundId]);
        if ($changed !== 1) {
            throw new \RuntimeException("Round $roundId was already settled");
        }
    }

    /** @return list<array{table: string, round_no: int}> rounds without a result, oldest first */
    public function openRounds(int $limit): array
    {
        assert($limit > 0, 'a bounded batch');

        return array_map(
            static fn (array $row): array => ['table' => (string) $row['table_key'], 'round_no' => (int) $row['round_no']],
            $this->connection->select('SELECT table_key, round_no FROM room_roulette_rounds WHERE settled_at IS NULL ORDER BY id LIMIT ?', [$limit]),
        );
    }

    /** @return list<array{round_no: int, number: string}> what a table threw last, newest first */
    public function results(string $table, int $limit): array
    {
        assert($limit > 0, 'a bounded list');

        return array_map(
            static fn (array $row): array => ['round_no' => (int) $row['round_no'], 'number' => (string) $row['result_number']],
            $this->connection->select('SELECT round_no, result_number FROM room_roulette_rounds WHERE table_key = ? AND settled_at IS NOT NULL ORDER BY round_no DESC LIMIT ?', [$table, $limit]),
        );
    }

    /** @return array{table: string, seat: int}|null where the account sits ($now: Unix time; an expired seat is no seat) */
    public function seat(int $userId, int $now): ?array
    {
        $row = $this->connection->select('SELECT table_key, seat FROM room_roulette_seats WHERE user_id = ? AND expires_at > ?', [$userId, $now])[0] ?? null;

        return $row === null ? null : ['table' => (string) $row['table_key'], 'seat' => (int) $row['seat']];
    }

    /**
     * Takes a seat for an account ($now, $expires: Unix time). Rows that expired are in nobody's way; after that
     * the table's keys decide: a seat has one owner, an account one seat. False: one of the two is taken.
     */
    public function takeSeat(string $table, int $seat, int $userId, string $figure, int $now, int $expires): bool
    {
        assert($expires > $now && $seat >= 0, 'a seat that lives for a while');
        $this->connection->execute('DELETE FROM room_roulette_seats WHERE expires_at <= ? AND ((table_key = ? AND seat = ?) OR user_id = ?)', [$now, $table, $seat, $userId]);

        // The INSERT is the whole decision. A transaction of its own for the retry: two inserts that waited for the
        // seat's row to go (its owner standing up at that moment) deadlock, and the database ends one of them.
        return $this->connection->transaction(fn (): bool => $this->connection->execute('INSERT IGNORE INTO room_roulette_seats (table_key, seat, user_id, figure, expires_at) VALUES (?, ?, ?, ?, ?)', [$table, $seat, $userId, $figure, $expires]) === 1);
    }

    /** Keeps an account's seat until $expires. False: it has none (any more). */
    public function renewSeat(int $userId, int $now, int $expires): bool
    {
        assert($expires > $now, 'a seat that lives for a while');
        $this->connection->execute('UPDATE room_roulette_seats SET expires_at = ? WHERE user_id = ? AND expires_at > ?', [$expires, $userId, $now]);

        // Asked again: a row that already had this value counts as unchanged.
        return $this->seat($userId, $now) !== null;
    }

    /** @return array{table: string, seat: int}|null the seat the account just left (null: it had none) */
    public function leaveSeat(int $userId, int $now): ?array
    {
        $seat = $this->seat($userId, $now);
        $left = $this->connection->execute('DELETE FROM room_roulette_seats WHERE user_id = ?', [$userId]);
        assert($left <= 1, 'an account sits once');

        return $seat;
    }

    /** @return list<array{table: string, seat: int, id: int, username: string, figure: string}> every taken seat of the hall */
    public function seats(int $now): array
    {
        return array_map(
            static fn (array $row): array => ['table' => (string) $row['table_key'], 'seat' => (int) $row['seat'], 'id' => (int) $row['user_id'], 'username' => (string) $row['username'], 'figure' => (string) $row['figure']],
            // At most 4 tables of 8 seats.
            $this->connection->select('SELECT s.table_key, s.seat, s.user_id, s.figure, u.username FROM room_roulette_seats s JOIN users u ON u.id = s.user_id WHERE s.expires_at > ? ORDER BY s.table_key, s.seat', [$now]),
        );
    }

    /**
     * @param array{type: string, value: string|null, targets: list<string>, tokens: int, multiplier: int, stake: int} $bet
     */
    public function addBet(int $roundId, int $userId, int $seat, array $bet): void
    {
        assert($bet['stake'] > 0 && $bet['tokens'] > 0, 'a placed bet');
        $this->connection->execute(
            'INSERT INTO room_roulette_bets (round_id, user_id, seat, bet_type, bet_value, targets_json, tokens, chip, stake) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
            [$roundId, $userId, $seat, $bet['type'], $bet['value'], json_encode($bet['targets'], JSON_THROW_ON_ERROR), $bet['tokens'], $bet['multiplier'], $bet['stake']],
        );
    }

    /**
     * The bets of a round: everybody's, or one account's.
     *
     * @return list<StoredBet>
     */
    public function bets(int $roundId, ?int $userId = null): array
    {
        $rows = $userId === null
            ? $this->connection->select('SELECT id, user_id, bet_type, bet_value, targets_json, tokens, chip, stake FROM room_roulette_bets WHERE round_id = ? ORDER BY id', [$roundId])
            : $this->connection->select('SELECT id, user_id, bet_type, bet_value, targets_json, tokens, chip, stake FROM room_roulette_bets WHERE round_id = ? AND user_id = ? ORDER BY id', [$roundId, $userId]);

        return array_map(self::stored(...), $rows);
    }

    /**
     * Every bet of the given rounds (the hall's running ones, one per table) in the order they were placed, with
     * the table and the seat it was placed from: one query, whatever the number of tables, seats and bets.
     *
     * @param list<array{string, int}> $rounds table and round number
     * @return list<HallBet>
     */
    public function hallBets(array $rounds, int $limit): array
    {
        assert($rounds !== [] && $limit > 0, 'a bounded list of the bets of some rounds');
        $where = implode(' OR ', array_fill(0, count($rounds), '(r.table_key = ? AND r.round_no = ?)'));
        $rows = $this->connection->select(
            "SELECT r.table_key, b.seat, b.id, b.user_id, b.bet_type, b.bet_value, b.targets_json, b.tokens, b.chip, b.stake FROM room_roulette_rounds r JOIN room_roulette_bets b ON b.round_id = r.id WHERE $where ORDER BY b.id LIMIT ?",
            [...array_merge(...$rounds), $limit],
        );

        return array_map(static fn (array $row): array => ['table' => (string) $row['table_key'], 'seat' => (int) $row['seat']] + self::stored($row), $rows);
    }

    /**
     * @param array<string, mixed> $row
     * @return StoredBet
     */
    private static function stored(array $row): array
    {
        return [
            'id' => (int) $row['id'],
            'user_id' => (int) $row['user_id'],
            'type' => (string) $row['bet_type'],
            'value' => $row['bet_value'] === null ? null : (string) $row['bet_value'],
            'targets' => array_map(strval(...), array_values((array) json_decode((string) $row['targets_json'], true, 4, JSON_THROW_ON_ERROR))),
            'tokens' => (int) $row['tokens'],
            'chip' => (int) $row['chip'],
            'stake' => (int) $row['stake'],
        ];
    }

    /** Takes an account's bets off a round. Returns what they had cost. */
    public function clearBets(int $roundId, int $userId): int
    {
        assert($this->connection->pdo->inTransaction(), 'the sum and the delete see the same bets');
        $stake = (int) $this->connection->scalar('SELECT COALESCE(SUM(stake), 0) FROM room_roulette_bets WHERE round_id = ? AND user_id = ?', [$roundId, $userId]);
        $this->connection->execute('DELETE FROM room_roulette_bets WHERE round_id = ? AND user_id = ?', [$roundId, $userId]);

        return $stake;
    }

    public function addWinning(int $roundId, int $betId, int $userId, int $amount): void
    {
        assert($amount > 0, 'a winning bet pays something');
        $this->connection->execute('INSERT INTO room_roulette_winnings (round_id, bet_id, user_id, amount) VALUES (?, ?, ?, ?)', [$roundId, $betId, $userId, $amount]);
    }

    /** What a round paid an account. */
    public function won(int $roundId, int $userId): int
    {
        return (int) $this->connection->scalar('SELECT COALESCE(SUM(amount), 0) FROM room_roulette_winnings WHERE round_id = ? AND user_id = ?', [$roundId, $userId]);
    }
}
