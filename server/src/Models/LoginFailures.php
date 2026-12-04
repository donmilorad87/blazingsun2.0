<?php

declare(strict_types=1);

namespace BlazingSun\Api\Models;

use BlazingSun\Api\Auth\LoginThrottle;
use BlazingSun\Api\Database\Connection;

/** Failed logins and other rate-limited attempts (login_failures table), counted per key. */
final readonly class LoginFailures implements LoginThrottle
{
    public function __construct(private Connection $connection)
    {
    }

    public function failures(string $ip, int $windowSeconds): int
    {
        return (int) $this->connection->scalar('SELECT COUNT(*) FROM login_failures WHERE ip = ? AND failed_at > NOW() - INTERVAL ? SECOND', [$ip, $windowSeconds]);
    }

    public function recordFailure(string $ip): void
    {
        $this->connection->execute('INSERT INTO login_failures (ip) VALUES (?)', [$ip]);
        // Old rows are of no use to any window; clearing them here keeps the table small without a cron job.
        $this->connection->execute('DELETE FROM login_failures WHERE failed_at < NOW() - INTERVAL 1 DAY');
    }

    public function clear(string $ip): void
    {
        $this->connection->execute('DELETE FROM login_failures WHERE ip = ?', [$ip]);
    }
}
