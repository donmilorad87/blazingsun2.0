<?php

declare(strict_types=1);

namespace BlazingSun\Api\Tests\Unit;

use BlazingSun\Api\Live\Hub;
use PHPUnit\Framework\TestCase;

final class HubTest extends TestCase
{
    /** @var list<string> */
    private array $logged = [];

    private function hub(string $socket): Hub
    {
        return new Hub($socket, function (string $message): void {
            $this->logged[] = $message;
        });
    }

    public function testATopicIsWhatTheHubAcceptsInAnAddress(): void
    {
        self::assertMatchesRegularExpression('/^[a-z0-9]{40}$/', Hub::topic('dominoes', 'Sto & "čudno" ime/../'));
        self::assertNotSame(Hub::topic('dominoes', 'a'), Hub::topic('dominoes', 'b'));
        self::assertNotSame(Hub::topic('dominoes', 'a'), Hub::topic('chat', 'a'));
    }

    public function testWithoutAHubNothingBreaks(): void
    {
        $hub = $this->hub(sys_get_temp_dir() . '/no-hub-here-' . bin2hex(random_bytes(4)) . '.sock');
        self::assertFalse($hub->publish(Hub::topic('dominoes', 'a')));
        self::assertNull($hub->listen(Hub::topic('dominoes', 'a')));
        self::assertFalse($hub->healthy());
        self::assertSame([], $this->logged, 'no hub was ever started: nothing to report');
    }

    public function testAHubThatWasStoppedIsLoggedOnceAndItsSocketFileRemoved(): void
    {
        $socket = sys_get_temp_dir() . '/hub-' . bin2hex(random_bytes(4)) . '.sock';
        $server = stream_socket_server('unix://' . $socket);
        self::assertNotFalse($server);
        fclose($server); // the file stays, nobody listens
        $hub = $this->hub($socket);
        self::assertFalse($hub->publish(Hub::topic('dominoes', 'a')));
        self::assertFalse($hub->publish(Hub::topic('dominoes', 'a')));
        self::assertCount(1, $this->logged);
        self::assertStringContainsString('[hub] no answer', $this->logged[0]);
        self::assertFileDoesNotExist($socket);
        self::assertFalse($hub->healthy(), 'a stopped hub is not healthy');
    }

    public function testAHubThatRefusesIsLoggedToo(): void
    {
        // Something listens on the socket file, but closes without an answer.
        $socket = sys_get_temp_dir() . '/hub-' . bin2hex(random_bytes(4)) . '.sock';
        $server = stream_socket_server('unix://' . $socket);
        self::assertNotFalse($server);
        $client = $this->hub($socket);
        // The connection waits in the server's queue; nobody answers within the hub's timeout.
        self::assertFalse($client->publish(Hub::topic('dominoes', 'a')));
        self::assertStringContainsString('refused: no answer', $this->logged[0]);
        fclose($server);
        unlink($socket);
    }

    public function testAMessageTheHubWouldRefuseIsNotSentAtAll(): void
    {
        $socket = sys_get_temp_dir() . '/hub-' . bin2hex(random_bytes(4)) . '.sock';
        $server = stream_socket_server('unix://' . $socket);
        self::assertNotFalse($server);
        $hub = $this->hub($socket);
        self::assertFalse($hub->publish(Hub::topic('roulette-room', 'hall'), str_repeat('x', Hub::MAX_MESSAGE_BYTES + 1)));
        self::assertFalse($hub->publish(Hub::topic('roulette-room', 'hall'), "two\nlines"));
        self::assertCount(2, $this->logged);
        self::assertStringContainsString('[hub] message not sent', $this->logged[0]);
        self::assertFalse(@stream_socket_accept($server, 0), 'nothing was sent to the hub');
        fclose($server);
        unlink($socket);
    }
}
