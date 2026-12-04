<?php

declare(strict_types=1);

namespace BlazingSun\Api\Tests\Unit;

use BlazingSun\Api\Account\UserStore;

/** The accounts in memory, for tests without a database. Behaves like Models\Users. */
final class MemoryUsers implements UserStore
{
    /** @var array<int, array{id: int, username: string, email: string, password_hash: string, active: bool, credits: int, avatar: string|null, activation: string|null, reset: string|null, reset_expires: int}> */
    public array $rows = [];

    /** @var array<int, list<array{kind: string, amount: int, balance: int, note: string, at: int}>> user id => history, oldest first */
    public array $history = [];

    public function create(string $username, string $email, string $passwordHash, string $activationHash): string
    {
        foreach ($this->rows as $row) {
            if (strcasecmp($row['username'], $username) === 0) {
                return 'username';
            }
            if (strcasecmp($row['email'], $email) === 0) {
                return 'email';
            }
        }
        $id = count($this->rows) + 1;
        $this->rows[$id] = ['id' => $id, 'username' => $username, 'email' => $email, 'password_hash' => $passwordHash, 'active' => false, 'credits' => 0, 'avatar' => null, 'activation' => $activationHash, 'reset' => null, 'reset_expires' => 0];

        return '';
    }

    public function deletePending(string $activationHash): void
    {
        $this->rows = array_filter($this->rows, static fn (array $row): bool => $row['active'] || $row['activation'] !== $activationHash);
    }

    public function activate(string $activationHash, int $gift): bool
    {
        foreach ($this->rows as $id => $row) {
            if (!$row['active'] && $row['activation'] === $activationHash) {
                $this->rows[$id] = [...$row, 'active' => true, 'activation' => null];
                $this->changeCredits($id, 'gift', 0, $gift, 'Welcome credits', PHP_INT_MAX);

                return true;
            }
        }

        return false;
    }

    public function byUsername(string $username): ?array
    {
        return $this->first(static fn (array $row): bool => strcasecmp($row['username'], $username) === 0);
    }

    public function byEmail(string $email): ?array
    {
        return $this->first(static fn (array $row): bool => strcasecmp($row['email'], $email) === 0);
    }

    public function byId(int $id): ?array
    {
        return $this->first(static fn (array $row): bool => $row['id'] === $id);
    }

    public function rename(int $id, string $username): bool
    {
        $other = $this->byUsername($username);
        if ($other !== null && $other['id'] !== $id) {
            return false;
        }
        $this->rows[$id]['username'] = $username;

        return true;
    }

    public function setPassword(int $id, string $passwordHash): void
    {
        $this->rows[$id] = [...$this->rows[$id], 'password_hash' => $passwordHash, 'reset' => null, 'reset_expires' => 0];
    }

    public function setAvatar(int $id, ?string $file): void
    {
        $this->rows[$id]['avatar'] = $file;
    }

    public function startReset(int $id, string $resetHash, int $expires): void
    {
        $this->rows[$id] = [...$this->rows[$id], 'reset' => $resetHash, 'reset_expires' => $expires];
    }

    public function byReset(string $resetHash, int $now): ?array
    {
        return $this->first(static fn (array $row): bool => $row['active'] && $row['reset'] === $resetHash && $row['reset_expires'] > $now);
    }

    public function changeCredits(int $id, string $kind, int $stake, int $win, string $note, int $cap): ?int
    {
        $credits = $this->rows[$id]['credits'] ?? null;
        if ($credits === null || $credits < $stake) {
            return null;
        }
        $balance = min($credits - $stake + $win, $cap);
        $this->rows[$id]['credits'] = $balance;
        $this->history[$id][] = ['kind' => $kind, 'amount' => $balance - $credits, 'balance' => $balance, 'note' => $note, 'at' => 0];

        return $balance;
    }

    public function transactions(int $id, int $limit): array
    {
        return array_slice(array_reverse($this->history[$id] ?? []), 0, $limit);
    }

    /**
     * @param callable(array{id: int, username: string, email: string, password_hash: string, active: bool, credits: int, avatar: string|null, activation: string|null, reset: string|null, reset_expires: int}): bool $matches
     * @return array{id: int, username: string, email: string, password_hash: string, active: bool, credits: int, avatar: string|null}|null
     */
    private function first(callable $matches): ?array
    {
        foreach ($this->rows as $row) {
            if ($matches($row)) {
                return ['id' => $row['id'], 'username' => $row['username'], 'email' => $row['email'], 'password_hash' => $row['password_hash'], 'active' => $row['active'], 'credits' => $row['credits'], 'avatar' => $row['avatar']];
            }
        }

        return null;
    }
}
