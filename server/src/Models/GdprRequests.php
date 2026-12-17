<?php

declare(strict_types=1);

namespace BlazingSun\Api\Models;

use BlazingSun\Api\Database\Connection;

/**
 * gdpr_requests and gdpr_request_events: data-subject requests and their audit trail.
 *
 * @phpstan-type RequestRow array{id: int, uuid: string, type: string, status: string, user_id: int|null, email: string, name: string, details: string, verified_at: int|null, received_at: int|null, due_at: int|null, extended_until: int|null, extension_reason: string, completed_at: int|null, response: string, handled_by: string, created_at: int, updated_at: int}
 * @phpstan-type EventRow array{actor: string, event: string, note: string, created_at: int}
 */
final readonly class GdprRequests
{
    public const int MAX_ROWS = 500;

    public const array OPEN = ['received', 'in_progress', 'extended'];

    public const array CLOSED = ['completed', 'rejected'];

    /** Columns an update may set. */
    private const array UPDATABLE = ['status', 'user_id', 'verify_token_hash', 'verified_at', 'received_at', 'due_at', 'extended_until', 'extension_reason', 'completed_at', 'response', 'handled_by'];

    private const string COLUMNS = 'id, uuid, type, status, user_id, email, name, details, verified_at, received_at, due_at, extended_until, extension_reason, completed_at, response, handled_by, created_at, updated_at';

    public function __construct(private Connection $connection)
    {
    }

    /** @return int the new request's id */
    public function create(string $uuid, string $type, string $status, ?int $userId, string $email, string $name, string $details, ?string $tokenHash, int $now): int
    {
        $this->connection->execute(
            'INSERT INTO gdpr_requests (uuid, type, status, user_id, email, name, details, verify_token_hash, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
            [$uuid, $type, $status, $userId, $email, $name, $details, $tokenHash, $now, $now],
        );

        return $this->connection->lastInsertId();
    }

    /**
     * @param array<string, string|int|null> $fields column => value, columns from UPDATABLE
     */
    public function update(int $id, array $fields, int $now): void
    {
        assert(array_diff(array_keys($fields), self::UPDATABLE) === [], 'only known columns');
        $sets = implode(', ', array_map(static fn (string $column): string => "$column = ?", array_keys($fields)));
        $this->connection->execute("UPDATE gdpr_requests SET $sets, updated_at = ? WHERE id = ?", [...array_values($fields), $now, $id]);
    }

    /**
     * Confirms an unverified request in one conditional UPDATE, so two clicks on the same link cannot both confirm it.
     *
     * @param array<string, string|int|null> $fields column => value, columns from UPDATABLE
     * @return bool true only when this call changed exactly the one row
     */
    public function claimVerification(int $id, string $tokenHash, array $fields, int $now): bool
    {
        assert(array_diff(array_keys($fields), self::UPDATABLE) === [], 'only known columns');
        $sets = implode(', ', array_map(static fn (string $column): string => "$column = ?", array_keys($fields)));

        return $this->connection->execute("UPDATE gdpr_requests SET $sets, updated_at = ? WHERE id = ? AND status = 'unverified' AND verify_token_hash = ?", [...array_values($fields), $now, $id, $tokenHash]) === 1;
    }

    /** @return RequestRow|null */
    public function byId(int $id): ?array
    {
        return $this->rows('id = ?', [$id])[0] ?? null;
    }

    /** @return RequestRow|null the unverified request this e-mailed token belongs to, if it was sent after $since */
    public function byToken(string $tokenHash, int $since): ?array
    {
        return $this->rows("verify_token_hash = ? AND status = 'unverified' AND created_at >= ?", [$tokenHash, $since])[0] ?? null;
    }

    /** @return list<RequestRow> an account's requests, newest first */
    public function forSubject(?int $userId, string $email): array
    {
        return $this->rows("status <> 'unverified' AND (user_id = ? OR email = ?)", [$userId ?? 0, $email]);
    }

    /**
     * The admin's list: by status and type ('' for any); overdue: open and past its deadline at $now.
     *
     * @return list<RequestRow> newest first
     */
    public function search(string $status, string $type, bool $overdue, int $now): array
    {
        $where = ["status <> 'unverified'"];
        $params = [];
        if ($status !== '') {
            $where[] = 'status = ?';
            $params[] = $status;
        }
        if ($type !== '') {
            $where[] = 'type = ?';
            $params[] = $type;
        }
        if ($overdue) {
            $where[] = "status IN ('received', 'in_progress', 'extended') AND COALESCE(extended_until, due_at) < ?";
            $params[] = $now;
        }

        return $this->rows(implode(' AND ', $where), $params);
    }

    /** @return list<RequestRow> open requests, oldest deadline first */
    public function open(): array
    {
        return array_reverse($this->rows("status IN ('received', 'in_progress', 'extended')", [], 'COALESCE(extended_until, due_at) DESC, id DESC'));
    }

    public function addEvent(int $requestId, string $actor, string $event, string $note, int $now): void
    {
        $this->connection->execute('INSERT INTO gdpr_request_events (request_id, actor, event, note, created_at) VALUES (?, ?, ?, ?, ?)', [$requestId, mb_substr($actor, 0, 64), $event, $note, $now]);
    }

    /** @return list<EventRow> oldest first */
    public function events(int $requestId): array
    {
        return array_map(static fn (array $row): array => [
            'actor' => (string) $row['actor'],
            'event' => (string) $row['event'],
            'note' => (string) $row['note'],
            'created_at' => (int) $row['created_at'],
        ], $this->connection->select('SELECT actor, event, note, created_at FROM gdpr_request_events WHERE request_id = ? ORDER BY id LIMIT 1000', [$requestId]));
    }

    /** Requests answered before $cutoff go, with their events; returns how many. */
    public function deleteClosedBefore(int $cutoff): int
    {
        return $this->connection->execute("DELETE FROM gdpr_requests WHERE status IN ('completed', 'rejected') AND completed_at < ?", [$cutoff]);
    }

    /** Guest requests never confirmed by e-mail, made before $cutoff; returns how many. */
    public function deleteUnverifiedBefore(int $cutoff): int
    {
        return $this->connection->execute("DELETE FROM gdpr_requests WHERE status = 'unverified' AND created_at < ?", [$cutoff]);
    }

    public function delete(int $id): void
    {
        $this->connection->execute('DELETE FROM gdpr_requests WHERE id = ?', [$id]);
    }

    /** An erased account's requests stay (they record how the request was handled) but lose the link to it. */
    public function unlinkUser(int $userId): void
    {
        $this->connection->execute('UPDATE gdpr_requests SET user_id = NULL WHERE user_id = ?', [$userId]);
    }

    /** @return array{open: int, overdue: int, due_soon: int} */
    public function counts(int $now, int $soon): array
    {
        $row = $this->connection->select(
            "SELECT COUNT(*) AS open, COALESCE(SUM(COALESCE(extended_until, due_at) < ?), 0) AS overdue, COALESCE(SUM(COALESCE(extended_until, due_at) BETWEEN ? AND ?), 0) AS due_soon FROM gdpr_requests WHERE status IN ('received', 'in_progress', 'extended')",
            [$now, $now, $soon],
        )[0] ?? [];

        return ['open' => (int) ($row['open'] ?? 0), 'overdue' => (int) ($row['overdue'] ?? 0), 'due_soon' => (int) ($row['due_soon'] ?? 0)];
    }

    /**
     * @param list<string|int|null> $params
     * @return list<RequestRow>
     */
    private function rows(string $where, array $params, string $order = 'id DESC'): array
    {
        $int = static fn (mixed $value): ?int => $value === null ? null : (int) $value;

        return array_map(static fn (array $row): array => [
            'id' => (int) $row['id'],
            'uuid' => (string) $row['uuid'],
            'type' => (string) $row['type'],
            'status' => (string) $row['status'],
            'user_id' => $int($row['user_id']),
            'email' => (string) $row['email'],
            'name' => (string) $row['name'],
            'details' => (string) $row['details'],
            'verified_at' => $int($row['verified_at']),
            'received_at' => $int($row['received_at']),
            'due_at' => $int($row['due_at']),
            'extended_until' => $int($row['extended_until']),
            'extension_reason' => (string) ($row['extension_reason'] ?? ''),
            'completed_at' => $int($row['completed_at']),
            'response' => (string) ($row['response'] ?? ''),
            'handled_by' => (string) ($row['handled_by'] ?? ''),
            'created_at' => (int) $row['created_at'],
            'updated_at' => (int) $row['updated_at'],
        ], $this->connection->select('SELECT ' . self::COLUMNS . " FROM gdpr_requests WHERE $where ORDER BY $order LIMIT " . self::MAX_ROWS, $params));
    }
}
