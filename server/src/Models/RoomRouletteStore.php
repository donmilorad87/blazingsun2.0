<?php

declare(strict_types=1);

namespace BlazingSun\Api\Models;

use BlazingSun\Api\Database\Connection;

/**
 * What the Roulette Room keeps (migrations 011 and 012): the rounds and what they threw (room_roulette_rounds), every
 * bet (room_roulette_bets: a seat's chips of one worth on one field are one row), what the winning bets paid
 * (room_roulette_winnings, which outlive their round) and who sits where (room_roulette_seats).
 *
 * @phpstan-type StoredBet array{id: int, user_id: int, seat: int, type: string, value: string|null, targets: list<string>, tokens: int, chip: int, stake: int}
 * @phpstan-type HallBet array{table: string, id: int, user_id: int, seat: int, type: string, value: string|null, targets: list<string>, tokens: int, chip: int, stake: int}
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

    /** @return list<array{id: int, table: string, round_no: int}> rounds without a result that came after round $afterId, oldest first */
    public function openRounds(int $afterId, int $limit): array
    {
        assert($afterId >= 0 && $limit > 0, 'a bounded batch');

        return array_map(
            static fn (array $row): array => ['id' => (int) $row['id'], 'table' => (string) $row['table_key'], 'round_no' => (int) $row['round_no']],
            $this->connection->select('SELECT id, table_key, round_no FROM room_roulette_rounds WHERE settled_at IS NULL AND id > ? ORDER BY id LIMIT ?', [$afterId, $limit]),
        );
    }

    /**
     * What each of the tables threw last, newest first, $limit a table: one statement for all of them (a visitor's
     * request costs no more), each part read from the end of the table's rounds.
     *
     * @param list<string> $tables
     * @return array<string, list<array{round_no: int, number: string}>> by table; every table is there
     */
    public function results(array $tables, int $limit): array
    {
        assert($tables !== [] && $limit > 0, 'a bounded list for some tables');
        $part = '(SELECT table_key, round_no, result_number FROM room_roulette_rounds WHERE table_key = ? AND settled_at IS NOT NULL ORDER BY round_no DESC LIMIT ?)';
        $params = [];
        foreach ($tables as $table) {
            array_push($params, $table, $limit);
        }
        $results = array_fill_keys($tables, []);
        foreach ($this->connection->select(implode(' UNION ALL ', array_fill(0, count($tables), $part)) . ' ORDER BY round_no DESC', $params) as $row) {
            $results[(string) $row['table_key']][] = ['round_no' => (int) $row['round_no'], 'number' => (string) $row['result_number']];
        }

        return $results;
    }

    /**
     * @param bool $lock keep the seat's row locked until the transaction ends (standing up waits for it)
     * @return array{table: string, seat: int}|null where the account sits ($now: Unix time; an expired seat is no seat)
     */
    public function seat(int $userId, int $now, bool $lock = false): ?array
    {
        $row = $this->connection->select('SELECT table_key, seat FROM room_roulette_seats WHERE user_id = ? AND expires_at > ?' . ($lock ? ' FOR UPDATE' : ''), [$userId, $now])[0] ?? null;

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

    /** Whether a seat holds chips of another account than $userId on a round that is not settled yet. */
    public function holdsOthersChips(string $table, int $seat, int $userId): bool
    {
        return $this->connection->scalar(
            'SELECT 1 FROM room_roulette_rounds r JOIN room_roulette_bets b ON b.round_id = r.id WHERE r.settled_at IS NULL AND r.table_key = ? AND b.seat = ? AND b.user_id <> ? LIMIT 1',
            [$table, $seat, $userId],
        ) !== null;
    }

    /** On how many seats of the hall an account has chips of rounds that are not settled yet. */
    public function heldSeats(int $userId): int
    {
        return (int) $this->connection->scalar(
            'SELECT COUNT(DISTINCT r.table_key, b.seat) FROM room_roulette_rounds r JOIN room_roulette_bets b ON b.round_id = r.id WHERE r.settled_at IS NULL AND b.user_id = ?',
            [$userId],
        );
    }

    /** Gives up a seat the account has just taken (it was not to be had after all). */
    public function giveBackSeat(string $table, int $seat, int $userId): void
    {
        $this->connection->execute('DELETE FROM room_roulette_seats WHERE table_key = ? AND seat = ? AND user_id = ?', [$table, $seat, $userId]);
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
     * The name of the field a bet lies on: room_roulette_bets.field_key. An inside bet is named by its numbers,
     * whatever order they came in; a bet with a value (an outside bet, a zone) has its numbers from the rules, always
     * in the same order, which is also how migration 012 named the bets placed before it.
     *
     * @param list<string> $targets
     */
    public static function field(string $type, ?string $value, array $targets): string
    {
        if ($value === null) {
            // As strings: "0" and "00" are two pockets.
            sort($targets, SORT_STRING);
        }
        $field = $type . '|' . ($value ?? '') . '|' . implode(',', $targets);
        assert($type !== '' && strlen($field) <= 160, 'a field of a wheel: at most its 39 numbers');

        return $field;
    }

    /**
     * Puts chips on a field: a new row, or more tokens and stake on the row of the same seat, field and chip worth
     * (the table's unique key decides; the caller holds the round's lock).
     *
     * @param array{type: string, value: string|null, targets: list<string>, tokens: int, multiplier: int, stake: int} $bet
     */
    public function addBet(int $roundId, int $userId, int $seat, array $bet): void
    {
        assert($bet['stake'] > 0 && $bet['tokens'] > 0, 'a placed bet');
        $this->connection->execute(
            'INSERT INTO room_roulette_bets (round_id, user_id, seat, bet_type, bet_value, targets_json, tokens, chip, stake, field_key) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE tokens = tokens + ?, stake = stake + ?',
            [$roundId, $userId, $seat, $bet['type'], $bet['value'], json_encode($bet['targets'], JSON_THROW_ON_ERROR), $bet['tokens'], $bet['multiplier'], $bet['stake'], self::field($bet['type'], $bet['value'], $bet['targets']), $bet['tokens'], $bet['stake']],
        );
    }

    /**
     * The bets of a round: everybody's, or those one account placed from one seat.
     *
     * @param array{int, int}|null $from account id and seat
     * @return list<StoredBet>
     */
    public function bets(int $roundId, ?array $from = null): array
    {
        $rows = $from === null
            ? $this->connection->select('SELECT id, user_id, seat, bet_type, bet_value, targets_json, tokens, chip, stake FROM room_roulette_bets WHERE round_id = ? ORDER BY id', [$roundId])
            : $this->connection->select('SELECT id, user_id, seat, bet_type, bet_value, targets_json, tokens, chip, stake FROM room_roulette_bets WHERE round_id = ? AND user_id = ? AND seat = ? ORDER BY id', [$roundId, ...$from]);

        return array_map(self::stored(...), $rows);
    }

    /**
     * Every bet of the given rounds (the hall's running ones, one per table) in the order they were placed, with
     * the table and the seat it was placed from: one query, whatever the number of tables, seats and bets.
     *
     * @param list<array{string, int}> $rounds table and round number
     * @param int|null $userId only this account's
     * @return list<HallBet>
     */
    public function hallBets(array $rounds, int $limit, ?int $userId = null): array
    {
        assert($rounds !== [] && $limit > 0, 'a bounded list of the bets of some rounds');
        $where = '(' . implode(' OR ', array_fill(0, count($rounds), '(r.table_key = ? AND r.round_no = ?)')) . ')' . ($userId === null ? '' : ' AND b.user_id = ?');
        $rows = $this->connection->select(
            "SELECT r.table_key, b.seat, b.id, b.user_id, b.bet_type, b.bet_value, b.targets_json, b.tokens, b.chip, b.stake FROM room_roulette_rounds r JOIN room_roulette_bets b ON b.round_id = r.id WHERE $where ORDER BY b.id LIMIT ?",
            [...array_merge(...$rounds), ...($userId === null ? [] : [$userId]), $limit],
        );

        return array_map(static fn (array $row): array => ['table' => (string) $row['table_key']] + self::stored($row), $rows);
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
            'seat' => (int) $row['seat'],
            'type' => (string) $row['bet_type'],
            'value' => $row['bet_value'] === null ? null : (string) $row['bet_value'],
            'targets' => array_map(strval(...), array_values((array) json_decode((string) $row['targets_json'], true, 4, JSON_THROW_ON_ERROR))),
            'tokens' => (int) $row['tokens'],
            'chip' => (int) $row['chip'],
            'stake' => (int) $row['stake'],
        ];
    }

    /** Takes the bets an account placed from one seat off a round. Returns what they had cost. */
    public function clearBets(int $roundId, int $userId, int $seat): int
    {
        assert($this->connection->pdo->inTransaction(), 'the sum and the delete see the same bets');
        $stake = (int) $this->connection->scalar('SELECT COALESCE(SUM(stake), 0) FROM room_roulette_bets WHERE round_id = ? AND user_id = ? AND seat = ?', [$roundId, $userId, $seat]);
        $this->connection->execute('DELETE FROM room_roulette_bets WHERE round_id = ? AND user_id = ? AND seat = ?', [$roundId, $userId, $seat]);

        return $stake;
    }

    /**
     * What a winning bet was paid, with its round written out: the row stays when the round and the bet are forgotten.
     *
     * @param array{id: int, table: string, round_no: int, number: string} $round
     */
    public function addWinning(array $round, int $betId, int $userId, int $amount): void
    {
        assert($amount > 0 && $round['id'] > 0, 'a winning bet of a round pays something');
        $this->connection->execute(
            'INSERT INTO room_roulette_winnings (round_id, bet_id, user_id, amount, table_key, round_no, result_number) VALUES (?, ?, ?, ?, ?, ?, ?)',
            [$round['id'], $betId, $userId, $amount, $round['table'], $round['round_no'], $round['number']],
        );
    }

    /**
     * Whether what a round paid stays when the round and its bets go: both of the winnings' foreign keys set their
     * id to NULL (migration 012, all of it). False on the tables of the release before and on a migration that
     * stopped halfway, where deleting a round would take its winnings along or leave them pointing at nothing.
     */
    public function keepsWinnings(): bool
    {
        $rules = array_column($this->connection->select(
            "SELECT REFERENCED_TABLE_NAME AS kept, DELETE_RULE AS rule FROM information_schema.REFERENTIAL_CONSTRAINTS WHERE CONSTRAINT_SCHEMA = DATABASE() AND TABLE_NAME = 'room_roulette_winnings' AND REFERENCED_TABLE_NAME IN ('room_roulette_rounds', 'room_roulette_bets')",
        ), 'rule', 'kept');
        ksort($rules);

        return $rules === ['room_roulette_bets' => 'SET NULL', 'room_roulette_rounds' => 'SET NULL'];
    }

    /**
     * Deletes at most $limit rounds that were settled more than $days days ago, oldest first, and their bets with
     * them (ON DELETE CASCADE); their winnings rows stay (ON DELETE SET NULL). Returns how many rounds went.
     */
    public function forgetRounds(int $days, int $limit): int
    {
        assert($days > 0 && $limit > 0, 'a bounded batch of old rounds');

        // Only rounds whose winnings carry their round themselves; the caller asked keepsWinnings() first.
        return $this->connection->execute(
            'DELETE FROM room_roulette_rounds WHERE settled_at < NOW() - INTERVAL ? DAY AND NOT EXISTS (SELECT 1 FROM room_roulette_winnings w WHERE w.round_id = room_roulette_rounds.id AND w.table_key IS NULL) ORDER BY settled_at, id LIMIT ?',
            [$days, $limit],
        );
    }

    /** @return list<array{seat: int, won: int}> what a round paid an account, per seat its winning chips lay at */
    public function won(int $roundId, int $userId): array
    {
        return array_map(
            static fn (array $row): array => ['seat' => (int) $row['seat'], 'won' => (int) $row['won']],
            $this->connection->select('SELECT b.seat, SUM(w.amount) AS won FROM room_roulette_winnings w JOIN room_roulette_bets b ON b.id = w.bet_id WHERE w.round_id = ? AND w.user_id = ? GROUP BY b.seat ORDER BY b.seat', [$roundId, $userId]),
        );
    }
}
