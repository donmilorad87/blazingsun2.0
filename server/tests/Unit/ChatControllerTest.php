<?php

declare(strict_types=1);

namespace BlazingSun\Api\Tests\Unit;

use BlazingSun\Api\Application;
use BlazingSun\Api\Auth\ArraySession;
use BlazingSun\Api\Chat\ChatRooms;
use BlazingSun\Api\Controllers\ChatController;
use BlazingSun\Api\Http\JsonResponse;
use BlazingSun\Api\Http\Request;
use BlazingSun\Api\Http\Router;
use BlazingSun\Api\Live\Hub;
use PHPUnit\Framework\TestCase;

final class ChatControllerTest extends TestCase
{
    private string $dir;

    private Application $ana;

    private Application $bob;

    protected function setUp(): void
    {
        $this->dir = sys_get_temp_dir() . '/blazing-chat-test-' . bin2hex(random_bytes(6));
        $this->ana = $this->browser();
        $this->bob = $this->browser();
    }

    protected function tearDown(): void
    {
        array_map(unlink(...), glob($this->dir . '/*') ?: []);
        if (is_dir($this->dir)) {
            rmdir($this->dir);
        }
    }

    /** One browser: its own session, the shared room files. */
    private function browser(): Application
    {
        // No live hub runs here: messages are only polled, and `events` refuses.
        $hub = new Hub($this->dir . '/no-hub.sock', static function (string $message): void {
            self::fail("Unexpected hub log: $message");
        });
        $chat = new ChatController(new ChatRooms($this->dir, static fn (): int => 1_000_000), new ArraySession(), $hub);
        $router = new Router();
        $router->add('GET', '/chat/rooms', $chat->rooms(...));
        $router->add('POST', '/chat/enter', $chat->enter(...));
        $router->add('GET', '/chat/poll', $chat->poll(...));
        $router->add('GET', '/chat/events', $chat->events(...));
        $router->add('POST', '/chat/send', $chat->send(...));
        $router->add('POST', '/chat/signal', $chat->signal(...));
        $router->add('POST', '/chat/leave', $chat->leave(...));

        return new Application($router, static function (string $message): void {
            self::fail("Unexpected server error: $message");
        });
    }

    /** @param array<string, mixed> $body */
    private static function post(Application $browser, string $path, array $body): JsonResponse
    {
        return $browser->handle(new Request('POST', "/api/chat/$path", [], (string) json_encode($body)));
    }

    private static function get(Application $browser, string $pathAndQuery): JsonResponse
    {
        return $browser->handle(new Request('GET', "/api/chat/$pathAndQuery"));
    }

    public function testTwoBrowsersMeetInARoomAndExchangeASignal(): void
    {
        $created = self::post($this->ana, 'enter', ['kind' => 'chat', 'room' => 'Lobby', 'nick' => 'Ana', 'verifier' => '', 'create' => true]);
        $joined = self::post($this->bob, 'enter', ['kind' => 'chat', 'room' => 'Lobby', 'nick' => 'Bob', 'verifier' => '', 'create' => false]);
        self::assertSame(200, $created->status());
        self::assertSame(200, $joined->status());

        $sent = self::post($this->ana, 'signal', ['kind' => 'chat', 'room' => 'Lobby', 'to' => $joined->payload()['peer'], 'data' => 'offer']);
        self::assertSame(200, $sent->status());

        $poll = self::get($this->bob, 'poll?kind=chat&room=Lobby');
        self::assertSame(200, $poll->status());
        self::assertSame([['id' => $created->payload()['peer'], 'nick' => 'Ana']], $poll->payload()['peers']);
        self::assertSame([['from' => $created->payload()['peer'], 'data' => 'offer']], $poll->payload()['signals']);
    }

    public function testAMessageIsSentToTheRoomAndTheOthersGetItWhenTheyAsk(): void
    {
        $room = ['kind' => 'chat', 'room' => 'Lobby'];
        self::post($this->ana, 'enter', [...$room, 'nick' => 'Ana', 'verifier' => '', 'create' => true]);
        self::post($this->bob, 'enter', [...$room, 'nick' => 'Bob', 'verifier' => '', 'create' => false]);

        self::assertSame(['id' => 1], self::post($this->ana, 'send', [...$room, 'text' => 'Hello <b>Bob</b>'])->payload());
        self::assertSame([['id' => 1, 'nick' => 'Ana', 'text' => 'Hello <b>Bob</b>', 'at' => 1_000_000]], self::get($this->bob, 'poll?kind=chat&room=Lobby&after=0')->payload()['messages']);
        self::assertSame([], self::get($this->bob, 'poll?kind=chat&room=Lobby&after=1')->payload()['messages']);
        self::assertSame([], self::get($this->ana, 'poll?kind=chat&room=Lobby')->payload()['messages'], 'not the sender\'s own');

        foreach (['', '   ', str_repeat('x', 12_001), ['text']] as $text) {
            self::assertSame(422, self::post($this->ana, 'send', [...$room, 'text' => $text])->status());
        }
        self::assertSame(422, self::get($this->bob, 'poll?kind=chat&room=Lobby&after=-1')->status());
        self::assertSame(422, self::get($this->bob, 'poll?kind=chat&room=Lobby&after=abc')->status());
        // After leaving, and for a browser that never entered, the room is closed.
        self::post($this->bob, 'leave', $room);
        self::assertSame(410, self::post($this->bob, 'send', [...$room, 'text' => 'still here?'])->status());
    }

    public function testTheSessionRemembersRoomNamesAlsoAfterLeaving(): void
    {
        self::assertSame(['rooms' => []], self::get($this->ana, 'rooms')->payload());

        self::post($this->ana, 'enter', ['kind' => 'video', 'room' => 'Call', 'nick' => 'Ana', 'verifier' => '', 'create' => true]);
        self::assertSame(200, self::post($this->ana, 'leave', ['kind' => 'video', 'room' => 'Call'])->status());

        self::assertSame(['rooms' => [['kind' => 'video', 'name' => 'Call']]], self::get($this->ana, 'rooms')->payload());
        self::assertSame(410, self::get($this->ana, 'poll?kind=video&room=Call')->status());
    }

    public function testABrowserThatNeverEnteredCannotPollOrSignal(): void
    {
        $created = self::post($this->ana, 'enter', ['kind' => 'chat', 'room' => 'Lobby', 'nick' => 'Ana', 'verifier' => '', 'create' => true]);

        self::assertSame(410, self::get($this->bob, 'poll?kind=chat&room=Lobby')->status());
        self::assertSame(410, self::post($this->bob, 'signal', ['kind' => 'chat', 'room' => 'Lobby', 'to' => $created->payload()['peer'], 'data' => 'x'])->status());
    }

    public function testInvalidInputIsRejected(): void
    {
        $valid = ['kind' => 'chat', 'room' => 'Lobby', 'nick' => 'Ana', 'verifier' => '', 'create' => true];
        $invalid = [
            ['kind' => 'audio'],
            ['room' => ''],
            ['room' => '../etc/passwd'],
            ['room' => str_repeat('a', 41)],
            ['room' => ['Lobby']],
            ['nick' => '<b>Ana</b>'],
            ['nick' => ''],
            ['verifier' => 'not-hex'],
            ['create' => 'yes'],
        ];
        foreach ($invalid as $change) {
            self::assertSame(422, self::post($this->ana, 'enter', [...$valid, ...$change])->status(), (string) json_encode($change));
        }

        $peer = self::post($this->ana, 'enter', $valid)->payload()['peer'];
        self::assertSame(422, self::post($this->ana, 'signal', ['kind' => 'chat', 'room' => 'Lobby', 'to' => 'nobody', 'data' => 'x'])->status());
        self::assertSame(422, self::post($this->ana, 'signal', ['kind' => 'chat', 'room' => 'Lobby', 'to' => $peer, 'data' => ''])->status());
        self::assertSame(422, self::post($this->ana, 'signal', ['kind' => 'chat', 'room' => 'Lobby', 'to' => $peer, 'data' => str_repeat('x', 32_001)])->status());
    }

    public function testTheStreamIsForTextRoomsOfThisBrowserAndRefusedWithoutTheLiveHub(): void
    {
        self::post($this->ana, 'enter', ['kind' => 'chat', 'room' => 'Lobby', 'nick' => 'Ana', 'verifier' => '', 'create' => true]);
        self::post($this->ana, 'enter', ['kind' => 'video', 'room' => 'Call', 'nick' => 'Ana', 'verifier' => '', 'create' => true]);

        self::assertSame(422, self::get($this->ana, 'events?kind=video&room=Call')->status(), 'video rooms keep polling');
        self::assertSame(422, self::get($this->ana, 'events?kind=chat&room=Lobby&after=x')->status());
        self::assertSame(410, self::get($this->bob, 'events?kind=chat&room=Lobby')->status(), 'not in the room');
        $refused = self::get($this->ana, 'events?kind=chat&room=Lobby');
        self::assertSame(503, $refused->status(), 'no hub: the page polls instead');
        self::assertSame(200, self::get($this->ana, 'poll?kind=chat&room=Lobby')->status());
    }
}
