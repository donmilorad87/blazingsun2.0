<?php

declare(strict_types=1);

namespace BlazingSun\Api\Tests\Integration;

use BlazingSun\Api\Models\Users;

final class UsersTest extends DatabaseTestCase
{
    private const string HASH_A = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';

    private const string HASH_B = 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';

    private Users $users;

    protected function setUp(): void
    {
        parent::setUp();
        $this->migrator()->run();
        $this->users = new Users($this->connection);
    }

    private function activeUser(): void
    {
        $this->users->create('player_one', 'one@example.test', 'hash-1', self::HASH_A);
        $this->users->activate(self::HASH_A, 100_000);
    }

    public function testAnAccountIsCreatedInactiveAndActivatedOnceWithTheGift(): void
    {
        self::assertSame('', $this->users->create('player_one', 'one@example.test', 'hash-1', self::HASH_A));
        $expected = ['id' => 1, 'username' => 'player_one', 'email' => 'one@example.test', 'password_hash' => 'hash-1', 'active' => false, 'credits' => 0, 'avatar' => null];
        self::assertSame($expected, $this->users->byUsername('PLAYER_ONE'));

        self::assertFalse($this->users->activate(self::HASH_B, 100_000));
        self::assertTrue($this->users->activate(self::HASH_A, 100_000));
        self::assertFalse($this->users->activate(self::HASH_A, 100_000), 'a token works once');
        self::assertSame([...$expected, 'active' => true, 'credits' => 100_000], $this->users->byId(1));
        self::assertSame($this->users->byId(1), $this->users->byEmail('ONE@example.test'));
        self::assertNull($this->users->byUsername('nobody'));
        self::assertSame(['gift'], array_column($this->users->transactions(1, 10), 'kind'));
    }

    public function testTakenUsernamesAndEmailsAreReported(): void
    {
        $this->users->create('player_one', 'one@example.test', 'hash-1', self::HASH_A);

        self::assertSame('username', $this->users->create('Player_One', 'other@example.test', 'hash-2', self::HASH_B));
        self::assertSame('email', $this->users->create('player_two', 'ONE@example.test', 'hash-2', self::HASH_B));
    }

    public function testPendingAccountsCanBeDeletedAndExpireAfterADay(): void
    {
        $this->users->create('player_one', 'one@example.test', 'hash-1', self::HASH_A);
        $this->users->deletePending(self::HASH_A);
        self::assertSame('', $this->users->create('player_one', 'one@example.test', 'hash-1', self::HASH_A));

        $this->connection->pdo->exec('UPDATE users SET created_at = NOW() - INTERVAL 2 DAY');
        self::assertSame('', $this->users->create('player_one', 'one@example.test', 'hash-2', self::HASH_B), 'the stale pending account was removed');

        $this->users->activate(self::HASH_B, 100_000);
        $this->users->deletePending(self::HASH_B);
        self::assertNotNull($this->users->byUsername('player_one'), 'activated accounts are never deleted');
    }

    public function testCreditsChangeOnlyWhenCoveredNeverAboveTheCapAndEveryChangeIsRecorded(): void
    {
        $this->activeUser();

        self::assertSame(200_000, $this->users->changeCredits(1, 'add', 0, 100_000, 'Credits added', 1_000_000));
        self::assertSame(195_580, $this->users->changeCredits(1, 'bingo', 10_000, 5_580, 'Bingo', 1_000_000));
        self::assertNull($this->users->changeCredits(1, 'bingo', 195_581, 999_999, 'Bingo', 1_000_000), 'the stake must be covered');
        self::assertSame(195_580, $this->users->byId(1)['credits'] ?? null);
        self::assertSame(1_000_000, $this->users->changeCredits(1, 'add', 0, 5_000_000, 'Credits added', 1_000_000));
        self::assertSame(1_000_000, $this->users->changeCredits(1, 'bingo', 1, 900_000, 'Bingo', 1_000_000), 'a win at the cap is not an error');
        self::assertNull($this->users->changeCredits(99, 'add', 0, 1, 'Credits added', 1_000_000));

        $history = $this->users->transactions(1, 3);
        self::assertSame([[0, 1_000_000, 'bingo'], [804_420, 1_000_000, 'add'], [-4_420, 195_580, 'bingo']], array_map(static fn (array $row): array => [$row['amount'], $row['balance'], $row['kind']], $history));
        self::assertSame('Bingo', $history[0]['note']);
        self::assertEqualsWithDelta(time(), $history[0]['at'], 60);
        self::assertCount(5, $this->users->transactions(1, 50));
    }

    public function testUsernamePasswordPictureAndResetTokens(): void
    {
        $this->activeUser();
        $this->users->create('player_two', 'two@example.test', 'hash-2', self::HASH_B);

        self::assertFalse($this->users->rename(1, 'PLAYER_TWO'), 'taken by someone else');
        self::assertTrue($this->users->rename(1, 'Player_One'), 'the own name in another case');
        self::assertTrue($this->users->rename(1, 'first'));
        self::assertSame('first', $this->users->byId(1)['username'] ?? null);

        $this->users->setAvatar(1, 'abc.webp');
        self::assertSame('abc.webp', $this->users->byId(1)['avatar'] ?? null);
        $this->users->setAvatar(1, null);
        $user = $this->users->byId(1);
        self::assertNotNull($user);
        self::assertNull($user['avatar']);

        $this->users->startReset(1, self::HASH_B, 1000);
        self::assertSame(1, $this->users->byReset(self::HASH_B, 999)['id'] ?? null);
        self::assertNull($this->users->byReset(self::HASH_B, 1000), 'expired');
        self::assertNull($this->users->byReset(self::HASH_A, 999));
        $this->users->setPassword(1, 'hash-new');
        self::assertSame('hash-new', $this->users->byId(1)['password_hash'] ?? null);
        self::assertNull($this->users->byReset(self::HASH_B, 999), 'a reset link works once');
    }
}
