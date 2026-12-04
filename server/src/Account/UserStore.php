<?php

declare(strict_types=1);

namespace BlazingSun\Api\Account;

/**
 * Where the accounts live (the database in production, memory in tests).
 *
 * @phpstan-type User array{id: int, username: string, email: string, password_hash: string, active: bool, credits: int, avatar: string|null}
 * @phpstan-type Transaction array{kind: string, amount: int, balance: int, note: string, at: int}
 */
interface UserStore
{
    /** Registers a not yet activated account. Returns '' when created, else what is taken: 'username' or 'email'. */
    public function create(string $username, string $email, string $passwordHash, string $activationHash): string;

    /** Removes the not yet activated account waiting for this token hash (its e-mail could not be sent). */
    public function deletePending(string $activationHash): void;

    /** Activates the account waiting for this token hash and gives it $gift credits; false when there is none. */
    public function activate(string $activationHash, int $gift): bool;

    /** @return User|null */
    public function byUsername(string $username): ?array;

    /** @return User|null */
    public function byEmail(string $email): ?array;

    /** @return User|null */
    public function byId(int $id): ?array;

    /** Changes the username; false when another account has it. */
    public function rename(int $id, string $username): bool;

    /** Stores a new password hash; any password-reset link of the account stops working. */
    public function setPassword(int $id, string $passwordHash): void;

    /** Sets the profile picture's file name (null: back to the placeholder). */
    public function setAvatar(int $id, ?string $file): void;

    /** Remembers the hash of a password-reset token until $expires (Unix time). */
    public function startReset(int $id, string $resetHash, int $expires): void;

    /** @return User|null the account a still valid reset token belongs to */
    public function byReset(string $resetHash, int $now): ?array;

    /**
     * Takes $stake and adds $win in one step (never above $cap) and records it in the account's history.
     * Returns the new balance, or null when the balance does not cover the stake.
     */
    public function changeCredits(int $id, string $kind, int $stake, int $win, string $note, int $cap): ?int;

    /** @return list<Transaction> the newest $limit changes of the balance, newest first */
    public function transactions(int $id, int $limit): array;
}
