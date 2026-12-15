<?php

declare(strict_types=1);

namespace BlazingSun\Api\Models;

use BlazingSun\Api\Account\Profile;
use BlazingSun\Api\Database\Connection;

/**
 * The profile document of every account (user_profiles), and the accounts as the admin portal lists them.
 *
 * @phpstan-import-type ProfileData from Profile
 */
final readonly class Profiles
{
    public const int MAX_LISTED = 500;

    public function __construct(private Connection $connection)
    {
    }

    /** @return ProfileData the stored profile, or the empty one */
    public function of(int $userId): array
    {
        assert($userId > 0, 'an account id');
        $json = $this->connection->scalar('SELECT data FROM user_profiles WHERE user_id = ?', [$userId]);
        if (!is_string($json)) {
            return Profile::empty();
        }
        $stored = json_decode($json, true, 8);
        if (!is_array($stored)) {
            error_log("[profile] the profile of account $userId is not JSON, shown as empty");

            return Profile::empty();
        }

        return Profile::fromStored($stored);
    }

    /** @param ProfileData $profile as Profile::validate() returned it */
    public function save(int $userId, array $profile): void
    {
        assert($userId > 0, 'an account id');
        $this->connection->execute(
            'INSERT INTO user_profiles (user_id, data) VALUES (?, ?) ON DUPLICATE KEY UPDATE data = VALUES(data)',
            [$userId, json_encode($profile, JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES)],
        );
    }

    /**
     * The accounts for the admin portal, newest first.
     *
     * @return list<array{id: int, username: string, email: string, active: bool, credits: int, registered: int, cv_published: bool}>
     */
    public function accounts(): array
    {
        $rows = $this->connection->select(
            'SELECT u.id, u.username, u.email, u.activated_at IS NOT NULL AS active, u.credits, UNIX_TIMESTAMP(u.created_at) AS registered, p.data FROM users u LEFT JOIN user_profiles p ON p.user_id = u.id ORDER BY u.id DESC LIMIT ' . self::MAX_LISTED,
        );

        return array_map(static function (array $row): array {
            $data = is_string($row['data']) ? json_decode($row['data'], true, 8) : null;

            return [
                'id' => (int) $row['id'],
                'username' => (string) $row['username'],
                'email' => (string) $row['email'],
                'active' => (bool) $row['active'],
                'credits' => (int) $row['credits'],
                'registered' => (int) $row['registered'],
                'cv_published' => is_array($data) && ($data['cv_published'] ?? false) === true,
            ];
        }, $rows);
    }
}
