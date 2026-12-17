<?php

declare(strict_types=1);

namespace BlazingSun\Api\Models;

use BlazingSun\Api\Database\Connection;

/**
 * The GDPR records an admin keeps (the Art. 30 register, breaches, versioned policies) and what is kept per account
 * (policy acceptances, the extra profile fields, the last login).
 *
 * @phpstan-type Activity array<string, string|int|bool>
 * @phpstan-type Breach array<string, string|int|null>
 * @phpstan-type Policy array{id: int, document: string, version: int, title: string, summary_of_changes: string, url: string, body: string, published_at: int, requires_reconsent: bool}
 * @phpstan-type Acceptance array{document: string, version: int, accepted_at: int, ip: string|null, user_agent: string}
 * @phpstan-type Details array{address: string, info: string, marketing_opt_in: bool, marketing_opt_in_at: int|null, last_seen_at: int|null}
 */
final readonly class GdprRecords
{
    public const int MAX_ROWS = 500;

    public const array ACTIVITY_FIELDS = ['name', 'purpose', 'legal_basis', 'legitimate_interest', 'data_subjects', 'data_categories', 'special_categories', 'special_categories_note', 'recipients', 'third_country_transfers', 'transfer_safeguards', 'retention', 'security_measures', 'role'];

    public const array BREACH_FIELDS = ['title', 'detected_at', 'occurred_at', 'description', 'data_categories', 'subjects_count', 'records_count', 'consequences', 'measures', 'risk', 'authority_deadline', 'authority_notified_at', 'authority_reference', 'delay_reason', 'subjects_notified_at', 'status'];

    public function __construct(private Connection $connection)
    {
    }

    /** @return list<Activity> */
    public function activities(): array
    {
        return array_map(static function (array $row): array {
            $row = array_map(static fn (mixed $value): string|int => is_int($value) ? $value : (string) $value, $row);
            $row['id'] = (int) $row['id'];
            $row['special_categories'] = (bool) $row['special_categories'];

            return $row;
        }, $this->connection->select('SELECT id, ' . implode(', ', self::ACTIVITY_FIELDS) . ', created_at, updated_at FROM gdpr_processing_activities ORDER BY id LIMIT ' . self::MAX_ROWS));
    }

    /**
     * @param array<string, string|int> $fields ACTIVITY_FIELDS, validated
     * @return int the activity's id
     */
    public function saveActivity(?int $id, array $fields, int $now): int
    {
        assert(array_keys($fields) === self::ACTIVITY_FIELDS, 'every field, in order');
        if ($id === null) {
            $this->connection->execute('INSERT INTO gdpr_processing_activities (' . implode(', ', self::ACTIVITY_FIELDS) . ', created_at, updated_at) VALUES (' . str_repeat('?, ', count($fields)) . '?, ?)', [...array_values($fields), $now, $now]);

            return $this->connection->lastInsertId();
        }
        $this->connection->execute('UPDATE gdpr_processing_activities SET ' . implode(' = ?, ', self::ACTIVITY_FIELDS) . ' = ?, updated_at = ? WHERE id = ?', [...array_values($fields), $now, $id]);

        return $id;
    }

    public function deleteActivity(int $id): bool
    {
        return $this->connection->execute('DELETE FROM gdpr_processing_activities WHERE id = ?', [$id]) === 1;
    }

    /** @return list<Breach> newest first */
    public function breaches(): array
    {
        return $this->connection->select('SELECT id, uuid, ' . implode(', ', self::BREACH_FIELDS) . ', created_by, created_at, updated_at FROM gdpr_breaches ORDER BY detected_at DESC, id DESC LIMIT ' . self::MAX_ROWS);
    }

    /** @return Breach|null */
    public function breach(int $id): ?array
    {
        return $this->connection->select('SELECT id, uuid, ' . implode(', ', self::BREACH_FIELDS) . ', created_by, created_at, updated_at FROM gdpr_breaches WHERE id = ?', [$id])[0] ?? null;
    }

    /**
     * @param array<string, string|int|null> $fields BREACH_FIELDS, validated
     * @return int the breach's id
     */
    public function saveBreach(?int $id, array $fields, string $actor, int $now): int
    {
        assert(array_keys($fields) === self::BREACH_FIELDS, 'every field, in order');
        if ($id === null) {
            $this->connection->execute(
                'INSERT INTO gdpr_breaches (uuid, ' . implode(', ', self::BREACH_FIELDS) . ', created_by, created_at, updated_at) VALUES (?, ' . str_repeat('?, ', count($fields)) . '?, ?, ?)',
                [self::uuid(), ...array_values($fields), $actor, $now, $now],
            );

            return $this->connection->lastInsertId();
        }
        $this->connection->execute('UPDATE gdpr_breaches SET ' . implode(' = ?, ', self::BREACH_FIELDS) . ' = ?, updated_at = ? WHERE id = ?', [...array_values($fields), $now, $id]);

        return $id;
    }

    public function markSubjectsNotified(int $id, int $now): void
    {
        $this->connection->execute('UPDATE gdpr_breaches SET subjects_notified_at = COALESCE(subjects_notified_at, ?), updated_at = ? WHERE id = ?', [$now, $now, $id]);
    }

    public function deleteBreach(int $id): bool
    {
        return $this->connection->execute('DELETE FROM gdpr_breaches WHERE id = ?', [$id]) === 1;
    }

    /** @return list<Breach> not reported to the authority yet and not closed: their 72 hours are running */
    public function unreportedBreaches(): array
    {
        return $this->connection->select("SELECT id, uuid, title, detected_at, authority_deadline, risk, status FROM gdpr_breaches WHERE authority_notified_at IS NULL AND status <> 'closed' AND risk <> 'none' ORDER BY authority_deadline LIMIT " . self::MAX_ROWS);
    }

    /** @return list<Policy> every version, newest first */
    public function policies(): array
    {
        return array_map(self::policy(...), $this->connection->select('SELECT id, document, version, title, summary_of_changes, url, body, published_at, requires_reconsent FROM gdpr_policies ORDER BY document, version DESC LIMIT ' . self::MAX_ROWS));
    }

    /** @return array<string, Policy> document => its newest version */
    public function currentPolicies(): array
    {
        $current = [];
        foreach ($this->policies() as $policy) {
            $current[$policy['document']] ??= $policy;
        }

        return $current;
    }

    /**
     * The version of each document an account must have accepted: the newest that asked everybody again, else 1.
     *
     * @return array<string, int>
     */
    public function requiredVersions(): array
    {
        $required = [];
        foreach ($this->policies() as $policy) {
            if ($policy['requires_reconsent'] || $policy['version'] === 1) {
                $required[$policy['document']] = max($required[$policy['document']] ?? 0, $policy['version']);
            }
        }

        return $required;
    }

    /** @return int the new version number */
    public function publishPolicy(string $document, string $title, string $summary, string $url, string $body, bool $requiresReconsent, int $now): int
    {
        return $this->connection->transaction(function () use ($document, $title, $summary, $url, $body, $requiresReconsent, $now): int {
            $version = 1 + (int) $this->connection->scalar('SELECT COALESCE(MAX(version), 0) FROM gdpr_policies WHERE document = ? FOR UPDATE', [$document]);
            $this->connection->execute(
                'INSERT INTO gdpr_policies (document, version, title, summary_of_changes, url, body, published_at, requires_reconsent) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
                [$document, $version, $title, $summary, $url, $body, $now, $requiresReconsent ? 1 : 0],
            );

            return $version;
        });
    }

    public function accept(int $userId, string $document, int $version, ?string $ip, string $userAgent, int $now): void
    {
        $this->connection->execute('INSERT INTO gdpr_acceptances (user_id, document, version, accepted_at, ip, user_agent) VALUES (?, ?, ?, ?, ?, ?)', [$userId, $document, $version, $now, $ip, $userAgent]);
    }

    /** @return list<Acceptance> newest first */
    public function acceptances(int $userId): array
    {
        return array_map(static fn (array $row): array => [
            'document' => (string) $row['document'],
            'version' => (int) $row['version'],
            'accepted_at' => (int) $row['accepted_at'],
            'ip' => $row['ip'] === null ? null : (string) $row['ip'],
            'user_agent' => (string) $row['user_agent'],
        ], $this->connection->select('SELECT document, version, accepted_at, ip, user_agent FROM gdpr_acceptances WHERE user_id = ? ORDER BY id DESC LIMIT ' . self::MAX_ROWS, [$userId]));
    }

    /** @return Details */
    public function details(int $userId): array
    {
        $row = $this->connection->select('SELECT address, info, marketing_opt_in, marketing_opt_in_at, last_seen_at FROM gdpr_user_details WHERE user_id = ?', [$userId])[0] ?? null;

        return [
            'address' => (string) ($row['address'] ?? ''),
            'info' => (string) ($row['info'] ?? ''),
            'marketing_opt_in' => (bool) ($row['marketing_opt_in'] ?? false),
            'marketing_opt_in_at' => isset($row['marketing_opt_in_at']) ? (int) $row['marketing_opt_in_at'] : null,
            'last_seen_at' => isset($row['last_seen_at']) ? (int) $row['last_seen_at'] : null,
        ];
    }

    /** Saves the address, the free text and the opt-in; the opt-in's time changes only when the choice does. */
    public function saveDetails(int $userId, string $address, string $info, bool $marketing, int $now): void
    {
        $this->connection->execute(
            'INSERT INTO gdpr_user_details (user_id, address, info, marketing_opt_in, marketing_opt_in_at) VALUES (?, ?, ?, ?, ?)
             ON DUPLICATE KEY UPDATE marketing_opt_in_at = IF(marketing_opt_in = VALUES(marketing_opt_in), marketing_opt_in_at, VALUES(marketing_opt_in_at)), address = VALUES(address), info = VALUES(info), marketing_opt_in = VALUES(marketing_opt_in)',
            [$userId, $address, $info, $marketing ? 1 : 0, $now],
        );
    }

    /** Remembers a login (inactive accounts are counted from it). */
    public function touch(int $userId, int $now): void
    {
        $this->connection->execute("INSERT INTO gdpr_user_details (user_id, info, last_seen_at) VALUES (?, '', ?) ON DUPLICATE KEY UPDATE last_seen_at = VALUES(last_seen_at), inactive_warned_at = NULL", [$userId, $now]);
    }

    /**
     * Activated accounts last seen (or, never logged in since, registered) before $cutoff.
     *
     * @return list<array{id: int, username: string, email: string, last_active: int, warned_at: int|null}>
     */
    public function inactiveSince(int $cutoff): array
    {
        return array_map(static fn (array $row): array => [
            'id' => (int) $row['id'],
            'username' => (string) $row['username'],
            'email' => (string) $row['email'],
            'last_active' => (int) $row['last_active'],
            'warned_at' => $row['warned_at'] === null ? null : (int) $row['warned_at'],
        ], $this->connection->select(
            'SELECT u.id, u.username, u.email, COALESCE(d.last_seen_at, UNIX_TIMESTAMP(u.created_at)) AS last_active, d.inactive_warned_at AS warned_at FROM users u LEFT JOIN gdpr_user_details d ON d.user_id = u.id WHERE u.activated_at IS NOT NULL AND COALESCE(d.last_seen_at, UNIX_TIMESTAMP(u.created_at)) < ? ORDER BY u.id LIMIT ' . self::MAX_ROWS,
            [$cutoff],
        ));
    }

    public function markWarned(int $userId, int $now): void
    {
        $this->connection->execute("INSERT INTO gdpr_user_details (user_id, info, inactive_warned_at) VALUES (?, '', ?) ON DUPLICATE KEY UPDATE inactive_warned_at = VALUES(inactive_warned_at)", [$userId, $now]);
    }

    public static function uuid(): string
    {
        $bytes = random_bytes(16);
        $bytes[6] = chr((ord($bytes[6]) & 0x0f) | 0x40);
        $bytes[8] = chr((ord($bytes[8]) & 0x3f) | 0x80);

        return vsprintf('%s%s-%s-%s-%s-%s%s%s', str_split(bin2hex($bytes), 4));
    }

    /**
     * @param array<string, mixed> $row
     * @return Policy
     */
    private static function policy(array $row): array
    {
        return [
            'id' => (int) $row['id'],
            'document' => (string) $row['document'],
            'version' => (int) $row['version'],
            'title' => (string) $row['title'],
            'summary_of_changes' => (string) $row['summary_of_changes'],
            'url' => (string) $row['url'],
            'body' => (string) $row['body'],
            'published_at' => (int) $row['published_at'],
            'requires_reconsent' => (bool) $row['requires_reconsent'],
        ];
    }
}
