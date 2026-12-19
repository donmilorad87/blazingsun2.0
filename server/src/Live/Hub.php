<?php

declare(strict_types=1);

namespace BlazingSun\Api\Live;

use Closure;

/**
 * The live hub (server/bin/hub.php): a small Swoole process on this host that tells waiting pages at once that something
 * changed. It is reached through its socket file. Nothing depends on it: when it does not answer, the cause is
 * logged and whoever waits looks for changes by itself (DominoesController::events).
 */
final readonly class Hub
{
    private const int TIMEOUT_SEC = 2;
    /** The hub pings every two seconds: longer silence means it is gone. */
    private const int SILENCE_SEC = 20;
    private const int MAX_HEADER_LINES = 50;
    /** The longest message the hub passes on (HubServer::MAX_MESSAGE_BYTES). */
    public const int MAX_MESSAGE_BYTES = 2000;
    /** errno ECONNREFUSED on Linux. */
    private const int CONNECTION_REFUSED = 111;

    /** @param Closure(string): void $log */
    public function __construct(private string $socket, private Closure $log)
    {
    }

    /** The topic of a thing with a name of its own (a room): only what the hub accepts in an address. */
    public static function topic(string $kind, string $name): string
    {
        return sha1($kind . ':' . $name);
    }

    /**
     * Tells everybody who listens to the topic that it changed, or hands them $message: one line (JSON) of at most
     * MAX_MESSAGE_BYTES. False: the hub did not take it (logged).
     */
    public function publish(string $topic, string $message = 'changed'): bool
    {
        if (strlen($message) > self::MAX_MESSAGE_BYTES || strpbrk($message, "\r\n") !== false) {
            ($this->log)(sprintf('[hub] message not sent: %d bytes, not one line of at most %d', strlen($message), self::MAX_MESSAGE_BYTES));

            return false;
        }
        $answer = $this->ask('POST', '/send?topic=' . $topic, $message);
        if ($answer === null) {
            return false;
        }
        fclose($answer);

        return true;
    }

    /**
     * Starts listening to a topic. With $max, only while fewer than $max listen to it already (a full topic is
     * refused like a hub that is down, and logged; healthy() tells the two apart). With $who and $share, only while
     * fewer than $share of the topic's listeners gave the same $who (what the hub accepts in an address): one
     * account cannot take every place.
     *
     * @return resource|null the hub's lines as they come (a message or a ping; fgets() is false once the hub is
     *   gone); the caller closes it. Null: the hub does not answer (logged).
     */
    public function listen(string $topic, int $max = 0, string $who = '', int $share = 0)
    {
        $answer = $this->ask('GET', '/listen?topic=' . $topic . ($max > 0 ? '&max=' . $max : '') . ($share > 0 ? '&who=' . $who . '&per=' . $share : ''), '');
        if ($answer !== null) {
            stream_set_timeout($answer, self::SILENCE_SEC);
        }

        return $answer;
    }

    /** Whether the hub answers its health check (GET /health → "ok"). False: it does not run here (logged). */
    public function healthy(): bool
    {
        $answer = $this->ask('GET', '/health', '');
        if ($answer === null) {
            return false;
        }
        $body = stream_get_contents($answer, 16);
        fclose($answer);

        return is_string($body) && trim($body) === 'ok';
    }

    /** @return resource|null the hub's answer to a request it accepted, after its headers */
    private function ask(string $method, string $path, string $body)
    {
        if (!file_exists($this->socket)) {
            // No hub was ever started here (local development): nothing to report.
            return null;
        }
        $hub = @stream_socket_client('unix://' . $this->socket, $code, $message, self::TIMEOUT_SEC);
        if ($hub === false) {
            ($this->log)(sprintf('[hub] no answer on %s: %s', $this->socket, $message));
            if ($code === self::CONNECTION_REFUSED) {
                // Nobody listens: a hub that was stopped left its socket file. Removed, so that this is logged
                // once and not at every move; a hub that starts makes a new one.
                @unlink($this->socket);
            }

            return null;
        }
        stream_set_timeout($hub, self::TIMEOUT_SEC);
        // HTTP/1.0: the hub answers without chunks and closes the connection when it is done.
        fwrite($hub, "$method $path HTTP/1.0\r\nHost: hub\r\nContent-Length: " . strlen($body) . "\r\n\r\n" . $body);
        $status = (string) fgets($hub);
        if (!str_contains($status, ' 200 ')) {
            fclose($hub);
            ($this->log)(sprintf('[hub] %s %s refused: %s', $method, $path, trim($status) ?: 'no answer'));

            return null;
        }
        for ($line = 0; $line < self::MAX_HEADER_LINES && trim((string) fgets($hub)) !== ''; $line++) {
            // the hub's headers are not needed
        }

        return $hub;
    }
}
