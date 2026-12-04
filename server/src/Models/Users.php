<?php

declare(strict_types=1);

namespace BlazingSun\Api\Models;

use BlazingSun\Api\Account\UserStore;
use BlazingSun\Api\Database\Connection;

/**
 * Accounts (users table) and their credit history (credit_transactions).
 *
 * @phpstan-import-type User from UserStore
 */
final readonly class Users implements UserStore
{
    private const string COLUMNS = 'id, username, email, password_hash, activated_at IS NOT NULL AS active, credits, avatar';

    /** An account that was never activated is given up after this long, freeing its name and address. */
    private const int PENDING_SECONDS = 86400;

    public function __construct(private Connection $connection)
    {
    }

    public function create(string $username, string $email, string $passwordHash, string $activationHash): string
    {
        return $this->connection->transaction(function () use ($username, $email, $passwordHash, $activationHash): string {
            $this->connection->execute('DELETE FROM users WHERE activated_at IS NULL AND created_at < NOW() - INTERVAL ? SECOND', [self::PENDING_SECONDS]);
            // FOR UPDATE: two registrations of the same name at once wait for each other.
            $taken = $this->connection->select('SELECT username = ? AS same_username FROM users WHERE username = ? OR email = ? FOR UPDATE', [$username, $username, $email]);
            if ($taken !== []) {
                return in_array(1, array_column($taken, 'same_username'), true) ? 'username' : 'email';
            }
            $this->connection->execute('INSERT INTO users (username, email, password_hash, activation_hash) VALUES (?, ?, ?, ?)', [$username, $email, $passwordHash, $activationHash]);

            return '';
        });
    }

    public function deletePending(string $activationHash): void
    {
        $this->connection->execute('DELETE FROM users WHERE activation_hash = ? AND activated_at IS NULL', [$activationHash]);
    }

    public function activate(string $activationHash, int $gift): bool
    {
        return $this->connection->transaction(function () use ($activationHash, $gift): bool {
            $id = $this->connection->scalar('SELECT id FROM users WHERE activation_hash = ? AND activated_at IS NULL FOR UPDATE', [$activationHash]);
            if ($id === null) {
                return false;
            }
            $this->connection->execute('UPDATE users SET activated_at = NOW(), activation_hash = NULL, credits = ? WHERE id = ?', [$gift, (int) $id]);
            $this->connection->execute("INSERT INTO credit_transactions (user_id, kind, amount, balance, note) VALUES (?, 'gift', ?, ?, 'Welcome credits')", [(int) $id, $gift, $gift]);

            return true;
        });
    }

    public function byUsername(string $username): ?array
    {
        return $this->one('username = ?', [$username]);
    }

    public function byEmail(string $email): ?array
    {
        return $this->one('email = ?', [$email]);
    }

    public function byId(int $id): ?array
    {
        return $this->one('id = ?', [$id]);
    }

    public function rename(int $id, string $username): bool
    {
        return $this->connection->transaction(function () use ($id, $username): bool {
            if ($this->connection->scalar('SELECT 1 FROM users WHERE username = ? AND id <> ? FOR UPDATE', [$username, $id]) !== null) {
                return false;
            }
            $this->connection->execute('UPDATE users SET username = ? WHERE id = ?', [$username, $id]);

            return true;
        });
    }

    public function setPassword(int $id, string $passwordHash): void
    {
        $this->connection->execute('UPDATE users SET password_hash = ?, reset_hash = NULL, reset_expires = 0 WHERE id = ?', [$passwordHash, $id]);
    }

    public function setAvatar(int $id, ?string $file): void
    {
        $this->connection->execute('UPDATE users SET avatar = ? WHERE id = ?', [$file, $id]);
    }

    public function startReset(int $id, string $resetHash, int $expires): void
    {
        $this->connection->execute('UPDATE users SET reset_hash = ?, reset_expires = ? WHERE id = ?', [$resetHash, $expires, $id]);
    }

    public function byReset(string $resetHash, int $now): ?array
    {
        return $this->one('reset_hash = ? AND reset_expires > ? AND activated_at IS NOT NULL', [$resetHash, $now]);
    }

    public function changeCredits(int $id, string $kind, int $stake, int $win, string $note, int $cap): ?int
    {
        assert($stake >= 0 && $win >= 0, 'amounts are never negative');

        return $this->connection->transaction(function () use ($id, $kind, $stake, $win, $note, $cap): ?int {
            // The row stays locked until the balance is changed, so two draws at once cannot both spend it.
            $credits = $this->connection->scalar('SELECT credits FROM users WHERE id = ? FOR UPDATE', [$id]);
            if ($credits === null || (int) $credits < $stake) {
                return null;
            }
            $balance = min((int) $credits - $stake + $win, $cap);
            $this->connection->execute('UPDATE users SET credits = ? WHERE id = ?', [$balance, $id]);
            $this->connection->execute(
                'INSERT INTO credit_transactions (user_id, kind, amount, balance, note) VALUES (?, ?, ?, ?, ?)',
                [$id, $kind, $balance - (int) $credits, $balance, $note],
            );

            return $balance;
        });
    }

    public function transactions(int $id, int $limit): array
    {
        return array_map(static fn (array $row): array => [
            'kind' => (string) $row['kind'],
            'amount' => (int) $row['amount'],
            'balance' => (int) $row['balance'],
            'note' => (string) $row['note'],
            'at' => (int) $row['at'],
        ], $this->connection->select('SELECT kind, amount, balance, note, UNIX_TIMESTAMP(created_at) AS at FROM credit_transactions WHERE user_id = ? ORDER BY id DESC LIMIT ?', [$id, $limit]));
    }

    /**
     * @param list<string|int|null> $params
     * @return User|null
     */
    private function one(string $where, array $params): ?array
    {
        $row = $this->connection->select('SELECT ' . self::COLUMNS . " FROM users WHERE $where", $params)[0] ?? null;

        return $row === null ? null : [
            'id' => (int) $row['id'],
            'username' => (string) $row['username'],
            'email' => (string) $row['email'],
            'password_hash' => (string) $row['password_hash'],
            'active' => (bool) $row['active'],
            'credits' => (int) $row['credits'],
            'avatar' => $row['avatar'] === null ? null : (string) $row['avatar'],
        ];
    }
}
