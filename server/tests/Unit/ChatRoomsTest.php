<?php

declare(strict_types=1);

namespace BlazingSun\Api\Tests\Unit;

use BlazingSun\Api\Chat\ChatException;
use BlazingSun\Api\Chat\ChatRooms;
use PHPUnit\Framework\TestCase;

final class ChatRoomsTest extends TestCase
{
    private const string VERIFIER = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';

    private string $dir;

    private int $now = 1_000_000;

    protected function setUp(): void
    {
        $this->dir = sys_get_temp_dir() . '/blazing-chat-test-' . bin2hex(random_bytes(6));
    }

    protected function tearDown(): void
    {
        array_map(unlink(...), glob($this->dir . '/*') ?: []);
        if (is_dir($this->dir)) {
            rmdir($this->dir);
        }
    }

    private function rooms(): ChatRooms
    {
        return new ChatRooms($this->dir, fn (): int => $this->now);
    }

    private function assertFails(int $status, callable $action): void
    {
        try {
            $action();
            self::fail("Expected a ChatException with status $status");
        } catch (ChatException $error) {
            self::assertSame($status, $error->getCode());
        }
    }

    public function testPeersInARoomSeeEachOtherAndExchangeSignals(): void
    {
        $ana = $this->rooms()->enter('chat', 'Lobby', 'Ana', '', true);
        $bob = $this->rooms()->enter('chat', 'Lobby', 'Bob', '', false);

        self::assertMatchesRegularExpression('/^[0-9a-f]{16}$/', $ana);
        self::assertSame([['id' => $bob, 'nick' => 'Bob']], $this->rooms()->poll('chat', 'Lobby', $ana)['peers']);

        $this->rooms()->signal('chat', 'Lobby', $ana, $bob, 'offer-1');
        $this->rooms()->signal('chat', 'Lobby', $ana, $bob, 'offer-2');

        self::assertSame([], $this->rooms()->poll('chat', 'Lobby', $ana)['signals']);
        self::assertSame(
            [['from' => $ana, 'data' => 'offer-1'], ['from' => $ana, 'data' => 'offer-2']],
            $this->rooms()->poll('chat', 'Lobby', $bob)['signals'],
        );
        self::assertSame([], $this->rooms()->poll('chat', 'Lobby', $bob)['signals'], 'signals are delivered once');
    }

    public function testCreateFailsWhenTheRoomExistsAndJoinFailsWhenItDoesNot(): void
    {
        $this->assertFails(404, fn () => $this->rooms()->enter('chat', 'Nowhere', 'Ana', '', false));
        self::assertSame([], glob($this->dir . '/*') ?: [], 'a failed join leaves no file behind');

        $this->rooms()->enter('chat', 'Lobby', 'Ana', '', true);
        $this->assertFails(409, fn () => $this->rooms()->enter('chat', 'Lobby', 'Bob', '', true));
    }

    public function testAPasswordRoomOnlyAdmitsTheRightVerifier(): void
    {
        $this->rooms()->enter('chat', 'Secret', 'Ana', self::VERIFIER, true);

        $this->assertFails(403, fn () => $this->rooms()->enter('chat', 'Secret', 'Eve', '', false));
        $this->assertFails(403, fn () => $this->rooms()->enter('chat', 'Secret', 'Eve', str_repeat('b', 64), false));
        self::assertNotSame('', $this->rooms()->enter('chat', 'Secret', 'Bob', self::VERIFIER, false));
        self::assertStringNotContainsString(self::VERIFIER, (string) file_get_contents((glob($this->dir . '/*') ?: [''])[0]));
    }

    public function testChatAndVideoRoomsWithTheSameNameAreSeparate(): void
    {
        $this->rooms()->enter('chat', 'Lobby', 'Ana', '', true);

        $this->assertFails(404, fn () => $this->rooms()->enter('video', 'Lobby', 'Bob', '', false));
    }

    public function testARoomIsFullAtItsPeerLimit(): void
    {
        $this->rooms()->enter('video', 'Call', 'P0', '', true);
        for ($i = 1; $i < ChatRooms::MAX_PEERS['video']; $i++) {
            $this->rooms()->enter('video', 'Call', "P$i", '', false);
        }

        $this->assertFails(409, fn () => $this->rooms()->enter('video', 'Call', 'Late', '', false));
    }

    public function testAPeerThatStopsPollingIsDroppedAndAnEmptyRoomCanBeCreatedAgain(): void
    {
        $ana = $this->rooms()->enter('chat', 'Lobby', 'Ana', self::VERIFIER, true);
        $bob = $this->rooms()->enter('chat', 'Lobby', 'Bob', self::VERIFIER, false);
        $this->rooms()->signal('chat', 'Lobby', $ana, $bob, 'offer');

        $this->now += 20;
        $this->rooms()->poll('chat', 'Lobby', $ana);
        $this->now += 20;

        self::assertSame([], $this->rooms()->poll('chat', 'Lobby', $ana)['peers']);
        $this->assertFails(410, fn () => $this->rooms()->poll('chat', 'Lobby', $bob));
        $this->assertFails(404, fn () => $this->rooms()->signal('chat', 'Lobby', $ana, $bob, 'late'));

        $this->now += 40;
        // Everyone timed out: the name is free again, with a new (here: no) password.
        self::assertNotSame('', $this->rooms()->enter('chat', 'Lobby', 'Cy', '', true));
    }

    public function testLeavingRemovesThePeerAndReenteringReplacesTheOldOne(): void
    {
        $ana = $this->rooms()->enter('chat', 'Lobby', 'Ana', '', true);
        $bob = $this->rooms()->enter('chat', 'Lobby', 'Bob', '', false);

        $bobAgain = $this->rooms()->enter('chat', 'Lobby', 'Bobby', '', false, $bob);
        self::assertSame([['id' => $bobAgain, 'nick' => 'Bobby']], $this->rooms()->poll('chat', 'Lobby', $ana)['peers']);

        $this->rooms()->leave('chat', 'Lobby', $bobAgain);
        self::assertSame([], $this->rooms()->poll('chat', 'Lobby', $ana)['peers']);
        $this->rooms()->leave('chat', 'Nowhere', $ana);
    }

    public function testSignalsFromOutsidersAndFloodsAreRejected(): void
    {
        $ana = $this->rooms()->enter('chat', 'Lobby', 'Ana', '', true);
        $bob = $this->rooms()->enter('chat', 'Lobby', 'Bob', '', false);

        $this->assertFails(410, fn () => $this->rooms()->signal('chat', 'Lobby', 'ffffffffffffffff', $bob, 'spoof'));
        for ($i = 0; $i < 100; $i++) {
            $this->rooms()->signal('chat', 'Lobby', $ana, $bob, 'x');
        }
        $this->assertFails(429, fn () => $this->rooms()->signal('chat', 'Lobby', $ana, $bob, 'x'));
    }

    public function testDeadRoomFilesAreRemovedWhenARoomIsCreated(): void
    {
        $this->rooms()->enter('chat', 'Old', 'Ana', '', true);
        $this->now += 600;
        $this->rooms()->enter('chat', 'New', 'Bob', '', true);

        self::assertCount(1, glob($this->dir . '/*') ?: []);
    }
}
