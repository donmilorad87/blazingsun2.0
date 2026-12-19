<?php

/**
 * The live hub: tells waiting pages at once that something changed, so they need not ask every two seconds.
 * A Swoole server on a socket file (Hostinger's shared hosting opens no ports); the PHP API on the same host is its
 * only client (server/src/Live/Hub.php):
 *
 *   GET  /listen?topic=NAME  stays open; every message of the topic arrives as a server-sent event, and a comment
 *                            line (": ping") every two seconds shows that the hub is alive; with &max=N it is
 *                            refused (503) while N already listen to the topic, and with &who=NAME&per=N while N
 *                            of them gave the same who
 *   POST /send?topic=NAME    hands the body (one line, at most 2000 bytes) to everybody who listens to the topic;
 *                            answers how many listen
 *   GET  /health             "ok"
 *
 * It keeps nothing: a page that was away asks the API for the state. One process, no files besides its socket.
 * Run: php server/bin/hub.php <socket file> [ping ms]   (scripts/start-hub.sh starts it on the host)
 */

declare(strict_types=1);

use Swoole\Server;
use Swoole\Timer;

final class HubServer
{
    public const int MAX_LISTENERS = 500;
    public const int MAX_MESSAGE_BYTES = 2000;
    /** The longest request taken at all (headers and body); Swoole closes a longer one. */
    private const int MAX_REQUEST_BYTES = 8192;
    /** What may wait unsent for one connection: a page that stopped reading is let go before this grows further. */
    private const int MAX_BUFFER_BYTES = 262144;
    private const string TOPIC = '/^[a-z0-9_-]{1,64}$/';
    private const array REASONS = [200 => 'OK', 404 => 'Not Found', 413 => 'Payload Too Large', 422 => 'Unprocessable Content', 503 => 'Service Unavailable'];

    private Server $server;
    /** @var array<string, array<int, true>> topic => the connections that listen to it */
    private array $topics = [];
    /** @var array<int, string> connection => its topic */
    private array $listeners = [];
    /** @var array<int, string> connection => its topic and who it said it is (only those that said so) */
    private array $who = [];
    /** @var array<string, int> topic and who => their open connections */
    private array $shares = [];

    public function __construct(private string $socket, private int $pingMs)
    {
        $this->server = new Server($socket, 0, SWOOLE_BASE, SWOOLE_SOCK_UNIX_STREAM);
        $this->server->set([
            'worker_num' => 1,
            'reactor_num' => 1,
            'enable_coroutine' => false,
            'max_connection' => self::MAX_LISTENERS + 100,
            // Swoole hands over a whole request: its headers and as many bytes as its Content-Length says.
            'open_http_protocol' => true,
            'package_max_length' => self::MAX_REQUEST_BYTES,
            'socket_buffer_size' => self::MAX_BUFFER_BYTES,
            'buffer_output_size' => self::MAX_BUFFER_BYTES,
            'log_level' => SWOOLE_LOG_WARNING,
            // A stop (start-hub.sh) does not wait for the open streams: their pages reconnect to the next hub.
            'max_wait_time' => 1,
        ]);
        $this->server->on('start', $this->started(...));
        $this->server->on('workerStart', fn (): int|bool => Timer::tick($this->pingMs, $this->ping(...)));
        $this->server->on('receive', $this->received(...));
        $this->server->on('close', $this->closed(...));
    }

    public function run(): bool
    {
        return $this->server->start();
    }

    private function started(): void
    {
        // Only processes of this account (the site's PHP) may connect.
        if (!chmod($this->socket, 0600)) {
            self::log("cannot make $this->socket private");
        }
        self::log("listening on $this->socket");
    }

    private function received(Server $server, int $connection, int $reactor, string $request): void
    {
        if (isset($this->listeners[$connection])) {
            // A listener only listens: anything it sends after its request is not taken.
            $server->close($connection);

            return;
        }
        [$head, $body] = explode("\r\n\r\n", $request, 2) + ['', ''];
        [$method, $target] = explode(' ', strtok($head, "\r\n") ?: '', 3) + ['', ''];
        $path = (string) parse_url($target, PHP_URL_PATH);
        parse_str((string) parse_url($target, PHP_URL_QUERY), $query);
        $topic = is_string($query['topic'] ?? null) ? $query['topic'] : '';
        $max = $query['max'] ?? '0';
        $who = $query['who'] ?? '';
        $per = $query['per'] ?? '0';

        match (true) {
            $method === 'GET' && $path === '/health' => $this->answer($connection, 200, "ok\n"),
            preg_match(self::TOPIC, $topic) !== 1 => $this->answer($connection, 422, "bad topic\n"),
            $method === 'GET' && $path === '/listen' && (!is_string($max) || !ctype_digit($max) || (int) $max > self::MAX_LISTENERS) => $this->answer($connection, 422, "bad max\n"),
            $method === 'GET' && $path === '/listen' && (!is_string($per) || !ctype_digit($per) || (int) $per > self::MAX_LISTENERS || !is_string($who) || ((int) $per > 0 && preg_match(self::TOPIC, $who) !== 1)) => $this->answer($connection, 422, "bad who or per\n"),
            $method === 'GET' && $path === '/listen' => $this->listen($connection, $topic, (int) $max, (int) $per > 0 ? "$topic|$who" : '', (int) $per),
            $method === 'POST' && $path === '/send' => $this->send($connection, $topic, $body),
            default => $this->answer($connection, 404, "not found\n"),
        };
    }

    /**
     * $max: how many may listen to this topic at once (0: as many as the hub takes). $share: the topic and who
     * listens ('' when it did not say), of whom $per may listen at once.
     */
    private function listen(int $connection, string $topic, int $max, string $share, int $per): void
    {
        if (count($this->listeners) >= self::MAX_LISTENERS || ($max > 0 && count($this->topics[$topic] ?? []) >= $max) || ($share !== '' && ($this->shares[$share] ?? 0) >= $per)) {
            $this->answer($connection, 503, "full\n");

            return;
        }
        if ($share !== '') {
            $this->who[$connection] = $share;
            $this->shares[$share] = ($this->shares[$share] ?? 0) + 1;
        }
        $this->topics[$topic][$connection] = true;
        $this->listeners[$connection] = $topic;
        // HTTP/1.0 without a length: the stream ends when the connection does (no chunks for the client to undo).
        $this->write($connection, "HTTP/1.0 200 OK\r\nContent-Type: text/event-stream\r\nCache-Control: no-store\r\n\r\n: listening\n\n");
    }

    private function send(int $connection, string $topic, string $body): void
    {
        if (strlen($body) > self::MAX_MESSAGE_BYTES) {
            $this->answer($connection, 413, "too long\n");

            return;
        }
        // One line per message: a line break would end the event early.
        $text = (string) preg_replace('/[\r\n]+/', ' ', $body);
        $listeners = array_keys($this->topics[$topic] ?? []);
        foreach ($listeners as $listener) {
            $this->write($listener, "data: $text\n\n");
        }
        $this->answer($connection, 200, count($listeners) . "\n");
    }

    private function ping(): void
    {
        foreach (array_keys($this->listeners) as $listener) {
            $this->write($listener, ": ping\n\n");
        }
    }

    /** Writes to a listener; one that takes nothing more (gone, or its buffer full) is let go. */
    private function write(int $connection, string $text): void
    {
        if (!$this->server->send($connection, $text)) {
            self::log("connection $connection takes nothing more: closed");
            $this->server->close($connection);
        }
    }

    private function answer(int $connection, int $status, string $body): void
    {
        $reason = self::REASONS[$status] ?? 'Error';
        $this->server->send($connection, "HTTP/1.0 $status $reason\r\nContent-Type: text/plain\r\nContent-Length: " . strlen($body) . "\r\nConnection: close\r\n\r\n$body");
        $this->server->close($connection);
    }

    private function closed(Server $server, int $connection): void
    {
        $topic = $this->listeners[$connection] ?? null;
        if ($topic === null) {
            return;
        }
        unset($this->listeners[$connection], $this->topics[$topic][$connection]);
        $share = $this->who[$connection] ?? null;
        if ($share !== null && --$this->shares[$share] <= 0) {
            unset($this->shares[$share]);
        }
        unset($this->who[$connection]);
        if (($this->topics[$topic] ?? []) === []) {
            unset($this->topics[$topic]);
        }
    }

    public static function log(string $message): void
    {
        fwrite(STDERR, sprintf("[hub] %s %s\n", date('c'), $message));
    }
}

$socket = $argv[1] ?? '';
$pingMs = (int) ($argv[2] ?? 2000);
// 107 bytes: the longest path a socket file may have on Linux.
if ($socket === '' || strlen($socket) > 107 || $pingMs < 10 || $pingMs > 60000) {
    HubServer::log('usage: php server/bin/hub.php <socket file> [ping ms, 10 to 60000]');
    exit(2);
}
if (!extension_loaded('swoole')) {
    HubServer::log('the PHP extension swoole is missing');
    exit(2);
}
// A socket file left by a hub that died would keep this one from listening.
if (file_exists($socket) && !unlink($socket)) {
    HubServer::log("cannot remove the old $socket");
    exit(1);
}
exit((new HubServer($socket, $pingMs))->run() ? 0 : 1);
