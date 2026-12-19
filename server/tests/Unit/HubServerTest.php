<?php

declare(strict_types=1);

namespace BlazingSun\Api\Tests\Unit;

use BlazingSun\Api\Live\Hub;
use PHPUnit\Framework\TestCase;

/**
 * The Swoole live hub (server/bin/hub.php), started on a socket file of its own and spoken to by its real client
 * (Live\Hub) and by raw requests, as PHP on the host speaks to it.
 */
final class HubServerTest extends TestCase
{
    private const int PING_MS = 100;

    /** @var resource|null */
    private $process = null;
    private string $socket = '';
    /** @var list<string> */
    private array $logged = [];

    protected function setUp(): void
    {
        if (!extension_loaded('swoole')) {
            // CI and the Docker image have Swoole; a bare host PHP may not. CI must never skip it.
            if (getenv('CI') !== false) {
                self::fail('ext-swoole is missing: the live hub cannot be tested');
            }
            self::markTestSkipped('ext-swoole is not loaded (run it in the Docker php container)');
        }
        $this->socket = sys_get_temp_dir() . '/hub-test-' . bin2hex(random_bytes(4)) . '.sock';
        $script = dirname(__DIR__, 2) . '/bin/hub.php';
        $process = proc_open([PHP_BINARY, $script, $this->socket, (string) self::PING_MS], [1 => ['file', '/dev/null', 'w'], 2 => ['file', '/dev/null', 'w']], $pipes);
        self::assertIsResource($process);
        $this->process = $process;
        for ($try = 0; $try < 100 && $this->raw('GET', '/health') === null; $try++) {
            usleep(50_000);
        }
        self::assertStringContainsString("\r\n\r\nok\n", (string) $this->raw('GET', '/health'), 'the hub answers its health check');
    }

    protected function tearDown(): void
    {
        if ($this->process !== null) {
            proc_terminate($this->process, 9); // SIGKILL: Swoole waits up to 3 s for a clean stop
            proc_close($this->process);
        }
        if ($this->socket !== '' && file_exists($this->socket)) {
            unlink($this->socket);
        }
    }

    private function hub(): Hub
    {
        return new Hub($this->socket, function (string $message): void {
            $this->logged[] = $message;
        });
    }

    /** One whole answer to a request (status line, headers, body), or null when nobody listens. */
    private function raw(string $method, string $path, string $body = ''): ?string
    {
        $client = @stream_socket_client('unix://' . $this->socket, $code, $message, 1);
        if ($client === false) {
            return null;
        }
        stream_set_timeout($client, 2);
        fwrite($client, "$method $path HTTP/1.0\r\nHost: hub\r\nContent-Length: " . strlen($body) . "\r\n\r\n" . $body);
        $answer = (string) stream_get_contents($client);
        fclose($client);

        return $answer;
    }

    private static function assertStatus(int $status, string $answer): void
    {
        self::assertMatchesRegularExpression('#^HTTP/1\.[01] ' . $status . ' #', $answer);
    }

    /** @param resource $stream @return string the next line that is not empty */
    private static function nextLine($stream): string
    {
        for ($line = 0; $line < 20; $line++) {
            $text = fgets($stream);
            self::assertNotFalse($text, 'the hub closed the stream');
            if (trim($text) !== '') {
                return trim($text);
            }
        }
        self::fail('only empty lines');
    }

    public function testItsClientSeesThatItIsHealthy(): void
    {
        self::assertTrue($this->hub()->healthy());
        self::assertSame([], $this->logged);
    }

    public function testAMessageReachesEveryListenerOfItsTopicOnly(): void
    {
        $topic = Hub::topic('dominoes', 'a');
        $first = $this->hub()->listen($topic);
        $second = $this->hub()->listen($topic);
        $other = $this->hub()->listen(Hub::topic('dominoes', 'b'));
        self::assertIsResource($first);
        self::assertIsResource($second);
        self::assertIsResource($other);
        self::assertSame(': listening', self::nextLine($first));
        self::assertSame(': listening', self::nextLine($second));
        self::assertSame(': listening', self::nextLine($other));

        self::assertTrue($this->hub()->publish($topic));
        self::assertSame('data: changed', self::nextLine($first));
        self::assertSame('data: changed', self::nextLine($second));
        self::assertSame(': ping', self::nextLine($other), 'the other topic hears only pings');
        self::assertSame([], $this->logged);
        fclose($first);
        fclose($second);
        fclose($other);
    }

    public function testSendAnswersHowManyListenAndKeepsAMessageOnOneLine(): void
    {
        $topic = Hub::topic('chat', 'room');
        self::assertStringEndsWith("\r\n\r\n0\n", (string) $this->raw('POST', '/send?topic=' . $topic, 'nobody'));
        $listener = $this->hub()->listen($topic);
        self::assertIsResource($listener);
        self::nextLine($listener);
        self::assertStringEndsWith("\r\n\r\n1\n", (string) $this->raw('POST', '/send?topic=' . $topic, "two\r\nlines"));
        self::assertSame('data: two lines', self::nextLine($listener));
        fclose($listener);
    }

    public function testAListenerIsPingedAndForgottenWhenItLeaves(): void
    {
        $topic = Hub::topic('jamb', 'x');
        $listener = $this->hub()->listen($topic);
        self::assertIsResource($listener);
        self::nextLine($listener);
        self::assertSame(': ping', self::nextLine($listener));
        fclose($listener);
        usleep(200_000);
        self::assertStringEndsWith("\r\n\r\n0\n", (string) $this->raw('POST', '/send?topic=' . $topic, 'x'));
    }

    public function testTheListenStreamIsPlainServerSentEventsWithoutChunks(): void
    {
        $client = stream_socket_client('unix://' . $this->socket, $code, $message, 1);
        self::assertNotFalse($client);
        stream_set_timeout($client, 2);
        fwrite($client, "GET /listen?topic=abc HTTP/1.0\r\nHost: hub\r\n\r\n");
        self::assertStatus(200, (string) fgets($client));
        $head = '';
        for ($line = 0; $line < 20 && ($text = (string) fgets($client)) !== "\r\n"; $line++) {
            $head .= strtolower($text);
        }
        self::assertStringContainsString('content-type: text/event-stream', $head);
        self::assertStringNotContainsString('chunked', $head);
        self::assertSame(": listening\n", fgets($client));
        fclose($client);
    }

    public function testBadRequestsAreRefused(): void
    {
        self::assertStatus(422, (string) $this->raw('GET', '/listen?topic=Bad%20Topic'));
        self::assertStatus(422, (string) $this->raw('POST', '/send?topic=' . str_repeat('a', 65), 'x'));
        self::assertStatus(422, (string) $this->raw('POST', '/send', 'x'));
        self::assertStatus(404, (string) $this->raw('GET', '/send?topic=abc'));
        self::assertStatus(404, (string) $this->raw('DELETE', '/listen?topic=abc'));
    }

    public function testAtMost500PagesListenAtOnce(): void
    {
        $listeners = [];
        for ($count = 0; $count < 500; $count++) {
            $listener = stream_socket_client('unix://' . $this->socket, $code, $message, 1);
            self::assertNotFalse($listener);
            fwrite($listener, "GET /listen?topic=many HTTP/1.0\r\nHost: hub\r\n\r\n");
            $listeners[] = $listener;
        }
        foreach ($listeners as $listener) {
            stream_set_timeout($listener, 2);
            self::assertStatus(200, (string) fgets($listener));
        }
        self::assertStatus(503, (string) $this->raw('GET', '/listen?topic=many'));
        fclose($listeners[0]);
        usleep(200_000);
        $again = $this->hub()->listen('many');
        self::assertIsResource($again, 'a place that was freed can be taken again');
        fclose($again);
        array_map(fclose(...), array_slice($listeners, 1));
    }

    public function testAMessageLongerThan2000BytesIsRefused(): void
    {
        $topic = Hub::topic('chat', 'big');
        self::assertStatus(200, (string) $this->raw('POST', '/send?topic=' . $topic, str_repeat('x', 2000)));
        self::assertStatus(413, (string) $this->raw('POST', '/send?topic=' . $topic, str_repeat('x', 2001)));
    }

    public function testAMessageCarriesItsDataToTheListenersAsOneLine(): void
    {
        $topic = Hub::topic('roulette-room', 'hall');
        $listener = $this->hub()->listen($topic);
        self::assertIsResource($listener);
        self::nextLine($listener);
        $event = json_encode(['e' => 'sit', 'table' => 'american', 'seat' => 3, 'id' => 7, 'nick' => "evil\n\ndata: {\"e\":\"result\"}", 'figure' => 'male'], JSON_THROW_ON_ERROR);
        self::assertTrue($this->hub()->publish($topic, $event));
        self::assertSame('data: ' . $event, self::nextLine($listener), 'JSON keeps a line break inside its string: one event, nothing forged');
        self::assertSame(': ping', self::nextLine($listener));
        self::assertTrue($this->hub()->publish($topic), 'a message without data still says "changed"');
        self::assertSame('data: changed', self::nextLine($listener));
        self::assertSame([], $this->logged);
        fclose($listener);
    }

    public function testATopicTakesOnlyAsManyListenersAsItsCallerAllows(): void
    {
        $topic = Hub::topic('roulette-room', 'hall');
        $first = $this->hub()->listen($topic, 2);
        $second = $this->hub()->listen($topic, 2);
        self::assertIsResource($first);
        self::assertIsResource($second);
        self::assertNull($this->hub()->listen($topic, 2), 'the third is refused');
        self::assertStringContainsString('503', $this->logged[0] ?? '');
        self::assertTrue($this->hub()->healthy(), 'full, not down');
        $other = $this->hub()->listen(Hub::topic('chat', 'room'), 2);
        self::assertIsResource($other, 'the limit is per topic');
        fclose($first);
        usleep(200_000);
        $again = $this->hub()->listen($topic, 2);
        self::assertIsResource($again, 'a place that was freed can be taken again');
        self::assertStatus(422, (string) $this->raw('GET', '/listen?topic=abc&max=x'));
        self::assertStatus(422, (string) $this->raw('GET', '/listen?topic=abc&max=501'));
        fclose($second);
        fclose($other);
        fclose($again);
    }

    public function testOneListenerTakesOnlyItsShareOfATopicsPlaces(): void
    {
        $topic = Hub::topic('roulette-room', 'hall');
        $tabs = [$this->hub()->listen($topic, 40, 'u7', 2), $this->hub()->listen($topic, 40, 'u7', 2)];
        self::assertIsResource($tabs[0]);
        self::assertIsResource($tabs[1]);
        self::assertNull($this->hub()->listen($topic, 40, 'u7', 2), 'the third stream of one account is refused');
        self::assertStringContainsString('503', $this->logged[0] ?? '');
        $other = $this->hub()->listen($topic, 40, 'u8', 2);
        self::assertIsResource($other, 'another account still gets in');
        $elsewhere = $this->hub()->listen(Hub::topic('chat', 'room'), 40, 'u7', 2);
        self::assertIsResource($elsewhere, 'the share is per topic');
        fclose($tabs[0]);
        usleep(200_000);
        $again = $this->hub()->listen($topic, 40, 'u7', 2);
        self::assertIsResource($again, 'a place that was given back can be taken again');
        self::assertStatus(422, (string) $this->raw('GET', '/listen?topic=abc&who=u+7&per=2'));
        self::assertStatus(422, (string) $this->raw('GET', '/listen?topic=abc&who=u7&per=x'));
        self::assertStatus(422, (string) $this->raw('GET', '/listen?topic=abc&per=2'));
        fclose($tabs[1]);
        fclose($other);
        fclose($elsewhere);
        fclose($again);
    }
}
