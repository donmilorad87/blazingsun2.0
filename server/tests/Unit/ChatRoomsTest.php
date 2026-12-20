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
        array_map(unlink(...), [...(glob($this->dir . '/*.json') ?: []), ...(glob($this->dir . '/hall/*.json') ?: [])]);
        foreach ([$this->dir . '/hall', $this->dir] as $dir) {
            if (is_dir($dir)) {
                rmdir($dir);
            }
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

    public function testMessagesReachTheOthersOnceFromTheMomentTheyEntered(): void
    {
        $ana = $this->rooms()->enter('chat', 'Lobby', 'Ana', '', true);
        self::assertSame(1, $this->rooms()->send('chat', 'Lobby', $ana, 'Anybody here?'));
        $bob = $this->rooms()->enter('chat', 'Lobby', 'Bob', '', false);
        $this->now += 5;
        self::assertSame(2, $this->rooms()->send('chat', 'Lobby', $ana, 'Hello Bob'));
        self::assertSame(3, $this->rooms()->send('chat', 'Lobby', $bob, 'Hello Ana'));

        // Bob came after the first message; nobody gets their own messages back.
        self::assertSame([['id' => 2, 'nick' => 'Ana', 'text' => 'Hello Bob', 'at' => $this->now]], $this->rooms()->poll('chat', 'Lobby', $bob)['messages']);
        self::assertSame([['id' => 3, 'nick' => 'Bob', 'text' => 'Hello Ana', 'at' => $this->now]], $this->rooms()->poll('chat', 'Lobby', $ana)['messages']);
        // Asked again with the last id they have: nothing new.
        self::assertSame([], $this->rooms()->poll('chat', 'Lobby', $bob, 2)['messages']);
        self::assertSame([], $this->rooms()->poll('chat', 'Lobby', $ana, 3)['messages']);

        $this->assertFails(410, fn () => $this->rooms()->send('chat', 'Lobby', 'ffffffffffffffff', 'from outside'));
        $this->assertFails(404, fn () => $this->rooms()->send('chat', 'Nowhere', $ana, 'no room'));
    }

    public function testARoomKeepsItsLatestMessagesAndForgetsThemWhenItIsEmpty(): void
    {
        $ana = $this->rooms()->enter('chat', 'Lobby', 'Ana', '', true);
        $bob = $this->rooms()->enter('chat', 'Lobby', 'Bob', '', false);
        for ($number = 1; $number <= ChatRooms::MAX_MESSAGES + 5; $number++) {
            // One a second, within the rate limit; both stay in the room by polling.
            $this->now++;
            $this->rooms()->poll('chat', 'Lobby', $ana);
            $this->rooms()->poll('chat', 'Lobby', $bob);
            $this->rooms()->send('chat', 'Lobby', $ana, "message $number");
        }
        $kept = $this->rooms()->poll('chat', 'Lobby', $bob)['messages'];
        self::assertCount(ChatRooms::MAX_MESSAGES, $kept);
        self::assertSame('message 6', $kept[0]['text']);
        self::assertSame(ChatRooms::MAX_MESSAGES + 5, $kept[ChatRooms::MAX_MESSAGES - 1]['id']);

        // Everybody left: the next room of this name starts empty.
        $this->rooms()->leave('chat', 'Lobby', $ana);
        $this->rooms()->leave('chat', 'Lobby', $bob);
        $ana = $this->rooms()->enter('chat', 'Lobby', 'Ana', '', true);
        $bob = $this->rooms()->enter('chat', 'Lobby', 'Bob', '', false);
        self::assertSame([], $this->rooms()->poll('chat', 'Lobby', $bob)['messages']);
        self::assertSame(1, $this->rooms()->send('chat', 'Lobby', $ana, 'a new room'));
    }

    public function testAPeerThatFloodsTheRoomIsSlowedDown(): void
    {
        $ana = $this->rooms()->enter('chat', 'Lobby', 'Ana', '', true);
        $bob = $this->rooms()->enter('chat', 'Lobby', 'Bob', '', false);
        for ($number = 1; $number <= ChatRooms::MAX_MESSAGES_PER_WINDOW; $number++) {
            $this->rooms()->send('chat', 'Lobby', $ana, "quick $number");
        }
        $this->assertFails(429, fn () => $this->rooms()->send('chat', 'Lobby', $ana, 'one too many'));
        self::assertSame(11, $this->rooms()->send('chat', 'Lobby', $bob, 'the others still write'));
        $this->now += 5;
        self::assertSame(12, $this->rooms()->send('chat', 'Lobby', $ana, 'after a pause'));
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

    public function testTenWrongPasswordsLockTheRoomForTenMinutes(): void
    {
        $ana = $this->rooms()->enter('chat', 'Secret', 'Ana', self::VERIFIER, true);
        for ($guess = 0; $guess < 10; $guess++) {
            $this->assertFails(403, fn () => $this->rooms()->enter('chat', 'Secret', 'Eve', str_repeat('b', 64), false));
        }

        $this->assertFails(429, fn () => $this->rooms()->enter('chat', 'Secret', 'Bob', self::VERIFIER, false));
        // Ana keeps polling while the lock runs out.
        for ($second = 0; $second <= 600; $second += 20) {
            $this->now += 20;
            $this->rooms()->poll('chat', 'Secret', $ana);
        }
        self::assertNotSame('', $this->rooms()->enter('chat', 'Secret', 'Bob', self::VERIFIER, false));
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
        for ($i = 0; $i < ChatRooms::MAX_PEERS['chat']; $i++) {
            $this->rooms()->signal('chat', 'Lobby', $ana, $bob, 'x');
        }
        $this->assertFails(429, fn () => $this->rooms()->signal('chat', 'Lobby', $ana, $bob, 'x'));
        // One peer's flood leaves the queue open to the others.
        $this->rooms()->signal('chat', 'Lobby', $bob, $ana, 'y');
        self::assertCount(1, $this->rooms()->poll('chat', 'Lobby', $ana)['signals']);
        // Taken, the sender's signals no longer count.
        self::assertCount(ChatRooms::MAX_PEERS['chat'], $this->rooms()->poll('chat', 'Lobby', $bob)['signals']);
        $this->rooms()->signal('chat', 'Lobby', $ana, $bob, 'x');
    }

    public function testTheRoomsQueueStillHasACapWhenManyPeersSignal(): void
    {
        $peers = [$this->rooms()->enter('chat', 'Lobby', 'P0', '', true)];
        for ($i = 1; $i < 6; $i++) {
            $peers[] = $this->rooms()->enter('chat', 'Lobby', "P$i", '', false);
        }
        // Five peers fill the room's queue of 100 (20 each) for the sixth.
        for ($i = 0; $i < 5; $i++) {
            for ($n = 0; $n < 20; $n++) {
                $this->rooms()->signal('chat', 'Lobby', $peers[$i], $peers[5], 'x');
            }
        }
        $this->assertFails(429, fn () => $this->rooms()->signal('chat', 'Lobby', $peers[5], $peers[0], 'x'));
    }

    public function testOneAccountCannotFillTheHallsQueue(): void
    {
        $ana = $this->rooms()->enter('hall', 'hall', '7', '', true);
        $ana2 = $this->rooms()->enter('hall', 'hall', '7', '', false);
        $bob = $this->rooms()->enter('hall', 'hall', '8', '', false);
        foreach ([$ana, $ana2] as $page) {
            for ($i = 0; $i < ChatRooms::MAX_PEERS['hall']; $i++) {
                $this->rooms()->signal('hall', 'hall', $page, $bob, 'x');
            }
            $this->assertFails(429, fn () => $this->rooms()->signal('hall', 'hall', $page, $bob, 'x'));
        }
        $this->rooms()->signal('hall', 'hall', $bob, $ana, 'y');
        self::assertCount(1, $this->rooms()->poll('hall', 'hall', $ana)['signals']);
    }

    public function testAFloodOfChatRoomsDoesNotStopTheHall(): void
    {
        for ($i = 0; $i < 200; $i++) {
            $this->rooms()->enter('chat', "Room $i", 'Ana', '', true);
        }
        $this->assertFails(503, fn () => $this->rooms()->enter('chat', 'One more', 'Ana', '', true));
        $this->assertFails(503, fn () => $this->rooms()->enter('video', 'One more', 'Ana', '', true));

        $peer = $this->rooms()->enter('hall', 'hall', '7', '', true);
        self::assertSame([], $this->rooms()->poll('hall', 'hall', $peer)['peers']);
    }

    public function testPresentTellsWhetherAPeerIsStillInTheRoom(): void
    {
        $ana = $this->rooms()->enter('hall', 'hall', '7', '', true);

        self::assertTrue($this->rooms()->present('hall', 'hall', $ana));
        self::assertFalse($this->rooms()->present('hall', 'hall', 'ffffffffffffffff'));
        self::assertFalse($this->rooms()->present('hall', 'hall', ''));
        self::assertFalse($this->rooms()->present('hall', 'Elsewhere', $ana), 'no such room');
        $this->now += 31;
        self::assertFalse($this->rooms()->present('hall', 'hall', $ana), 'it stopped polling');
    }

    public function testDeadRoomFilesAreRemovedWhenARoomIsCreated(): void
    {
        $this->rooms()->enter('chat', 'Old', 'Ana', '', true);
        $this->now += 600;
        $this->rooms()->enter('chat', 'New', 'Bob', '', true);

        self::assertCount(1, glob($this->dir . '/*') ?: []);
    }
}
