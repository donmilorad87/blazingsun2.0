<?php

declare(strict_types=1);

namespace BlazingSun\Api\Models;

use BlazingSun\Api\Database\Connection;

/**
 * gdpr_consents: one row per cookie decision, the proof of consent (Art. 7(1)).
 *
 * @phpstan-type ConsentRow array{id: int, consent_id: string, user_id: int|null, email: string, action: string, services: list<string>, categories: list<string>, consent_version: int, policy_version: int|null, banner_hash: string, locale: string, page: string, ip: string|null, user_agent: string, created_at: int}
 */
final readonly class GdprConsents
{
    public const int MAX_ROWS = 500;

    private const string COLUMNS = 'c.id, c.consent_id, c.user_id, COALESCE(u.email, \'\') AS email, c.action, c.services, c.categories, c.consent_version, c.policy_version, c.banner_hash, c.locale, c.page, c.ip, c.user_agent, c.created_at';

    public function __construct(private Connection $connection)
    {
    }

    /**
     * @param list<string> $services
     * @param list<string> $categories
     */
    public function record(string $consentId, ?int $userId, string $action, array $services, array $categories, int $version, ?int $policyVersion, string $bannerHash, string $locale, string $page, ?string $ip, string $userAgent, int $now): void
    {
        $this->connection->execute(
            'INSERT INTO gdpr_consents (consent_id, user_id, action, services, categories, consent_version, policy_version, banner_hash, locale, page, ip, user_agent, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
            [$consentId, $userId, $action, json_encode($services, JSON_THROW_ON_ERROR), json_encode($categories, JSON_THROW_ON_ERROR), $version, $policyVersion, $bannerHash, $locale, $page, $ip, $userAgent, $now],
        );
    }

    /** @return list<ConsentRow> newest first */
    public function forUser(int $userId): array
    {
        return $this->rows('c.user_id = ?', [$userId]);
    }

    /**
     * The admin's search: a consent id, an account (id, username or e-mail) and a date range (Unix times).
     *
     * @return list<ConsentRow> newest first, at most MAX_ROWS
     */
    public function search(string $query, int $from, int $to): array
    {
        $where = ['c.created_at >= ?', 'c.created_at <= ?'];
        $params = [$from, $to];
        $query = trim($query);
        if ($query !== '') {
            $where[] = '(c.consent_id = ? OR u.email = ? OR u.username = ? OR c.user_id = ?)';
            array_push($params, $query, $query, $query, ctype_digit($query) ? (int) $query : 0);
        }

        return $this->rows(implode(' AND ', $where), $params);
    }

    /** Deletes the decisions made before $cutoff; returns how many. */
    public function deleteBefore(int $cutoff): int
    {
        return $this->connection->execute('DELETE FROM gdpr_consents WHERE created_at < ?', [$cutoff]);
    }

    /** An erased account's proof stays, but no longer says whose it was. */
    public function anonymiseUser(int $userId): int
    {
        return $this->connection->execute('UPDATE gdpr_consents SET user_id = NULL, ip = NULL WHERE user_id = ?', [$userId]);
    }

    /**
     * @param list<string|int|null> $params
     * @return list<ConsentRow>
     */
    private function rows(string $where, array $params): array
    {
        return array_map(static fn (array $row): array => [
            'id' => (int) $row['id'],
            'consent_id' => (string) $row['consent_id'],
            'user_id' => $row['user_id'] === null ? null : (int) $row['user_id'],
            'email' => (string) $row['email'],
            'action' => (string) $row['action'],
            'services' => self::list($row['services']),
            'categories' => self::list($row['categories']),
            'consent_version' => (int) $row['consent_version'],
            'policy_version' => $row['policy_version'] === null ? null : (int) $row['policy_version'],
            'banner_hash' => (string) $row['banner_hash'],
            'locale' => (string) $row['locale'],
            'page' => (string) $row['page'],
            'ip' => $row['ip'] === null ? null : (string) $row['ip'],
            'user_agent' => (string) $row['user_agent'],
            'created_at' => (int) $row['created_at'],
        ], $this->connection->select('SELECT ' . self::COLUMNS . " FROM gdpr_consents c LEFT JOIN users u ON u.id = c.user_id WHERE $where ORDER BY c.id DESC LIMIT " . self::MAX_ROWS, $params));
    }

    /** @return list<string> */
    private static function list(mixed $json): array
    {
        $list = is_string($json) ? json_decode($json, true, 4) : null;

        return is_array($list) ? array_values(array_filter($list, is_string(...))) : [];
    }
}
