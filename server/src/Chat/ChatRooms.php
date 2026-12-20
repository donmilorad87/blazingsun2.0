<?php

declare(strict_types=1);

namespace BlazingSun\Api\Chat;

use Closure;
use RuntimeException;

/**
 * The chat rooms: who is in a room, the room's latest messages (the text chat: every browser asks for the new ones
 * once a second) and, for the video rooms, the WebRTC connection offers/answers waiting for each peer (video itself
 * never passes through here). One JSON file per room (no database), changed under an exclusive lock; a room and its
 * messages are gone once its last peer left or stopped polling.
 *
 * @phpstan-type Message array{id: int, from: string, nick: string, text: string, at: int}
 * @phpstan-type Room array{verifier: string, peers: array<string, array{nick: string, seen: int, since?: int}>, signals: list<array{to: string, from: string, data: string}>, messages: list<Message>, next: int, fails?: int, failsAt?: int}
 */
final readonly class ChatRooms
{
    /** In a video room every peer connects to every other one (mesh), so those stay small. hall: the Roulette Room's mesh (RoomMeshController). */
    public const array MAX_PEERS = ['chat' => 20, 'video' => 4, 'hall' => 20];

    /** Peers of one nick, where the nick is an account id the server set (the hall: RoomHall::MAX_STREAMS). */
    private const array MAX_PEERS_PER_NICK = ['hall' => 2];

    private const int PEER_TIMEOUT_SEC = 30;

    /** Signals waiting in a room; of them, one peer may have MAX_PEERS[kind] (one for each other peer of a full room) waiting. */
    private const int MAX_SIGNALS = 100;

    /**
     * The messages a room keeps for the browsers that have not asked yet; older ones fall off.
     * shortcut: the whole file is rewritten on every poll (the heartbeat), fine for small rooms of short texts; give the messages their own append-only file if rooms grow.
     */
    public const int MAX_MESSAGES = 100;
    /** How many messages one peer may write within RATE_WINDOW_SEC: a flood is refused, a quick reply is not. */
    public const int MAX_MESSAGES_PER_WINDOW = 10;
    private const int RATE_WINDOW_SEC = 5;

    // shortcut: a global cap instead of per-IP rate limiting, so a flood of creates blocks new rooms for a while; add a limiter if abused.
    private const int MAX_ROOMS = 200;

    /** Kinds with a folder, and so a room budget, of their own: a flood of chat rooms must not stop the hall's mesh. */
    private const array OWN_FOLDER = ['hall'];

    /** A live room's file is rewritten on every poll, so an older file belongs to a dead room. */
    private const int DEAD_FILE_AGE_SEC = 120;

    /** Wrong passwords a room takes before it refuses everyone for the window (the dominoes/chess/jamb rule). */
    private const int MAX_WRONG_PASSWORDS = 10;

    private const int WRONG_PASSWORD_WINDOW_SEC = 600;

    private const array EMPTY_ROOM = ['verifier' => '', 'peers' => [], 'signals' => [], 'messages' => [], 'next' => 1];

    /** @param Closure(): int $now */
    public function __construct(private string $dir, private Closure $now)
    {
    }

    /**
     * Creates the room ($create) or joins it; returns the new peer id.
     * $verifier: derived from the room password in the browser ('' = no password); $oldPeer: this browser's previous id.
     */
    public function enter(string $kind, string $name, string $nick, string $verifier, bool $create, string $oldPeer = ''): string
    {
        if ($create) {
            $this->removeDeadFiles($kind);
        }
        $verifierHash = hash('sha256', $verifier);

        $peer = $this->change($kind, $name, $create, function (array $room) use ($kind, $nick, $verifierHash, $create, $oldPeer): array {
            unset($room['peers'][$oldPeer]);
            $exists = $room['peers'] !== [];
            if ($create && $exists) {
                throw new ChatException(409, 'A room with this name already exists');
            }
            if (!$exists) {
                $room = [...self::EMPTY_ROOM, 'verifier' => $verifierHash];
            }
            if (!$create && !$exists) {
                throw new ChatException(404, 'Room not found');
            }
            $now = ($this->now)();
            if ($now - ($room['failsAt'] ?? 0) > self::WRONG_PASSWORD_WINDOW_SEC) {
                $room['fails'] = 0;
            }
            if (($room['fails'] ?? 0) >= self::MAX_WRONG_PASSWORDS) {
                throw new ChatException(429, 'Too many wrong passwords for this room, try again in a few minutes');
            }
            if (!hash_equals($room['verifier'], $verifierHash)) {
                $room['fails'] = ($room['fails'] ?? 0) + 1;
                $room['failsAt'] = $now;

                // Returned, not thrown: the count of wrong passwords has to be written.
                return [$room, new ChatException(403, 'Wrong room password')];
            }
            if (count($room['peers']) >= self::MAX_PEERS[$kind]) {
                throw new ChatException(409, 'The room is full');
            }
            $same = count(array_filter($room['peers'], static fn (array $other): bool => $other['nick'] === $nick));
            if ($same >= (self::MAX_PEERS_PER_NICK[$kind] ?? PHP_INT_MAX)) {
                throw new ChatException(409, 'The room is full');
            }
            $peer = bin2hex(random_bytes(8));
            // since: a newcomer gets the messages written from now on.
            $room['peers'][$peer] = ['nick' => $nick, 'seen' => $now, 'since' => $room['next']];

            return [$room, $peer];
        });
        if ($peer instanceof ChatException) {
            throw $peer;
        }

        return $peer;
    }

    /**
     * Heartbeat: returns the other peers, takes the signals waiting for $peer and returns the others' messages
     * newer than $after (the highest message id this browser has).
     *
     * @return array{peers: list<array{id: string, nick: string}>, signals: list<array{from: string, data: string}>, messages: list<array{id: int, nick: string, text: string, at: int}>}
     */
    public function poll(string $kind, string $name, string $peer, int $after = 0): array
    {
        return $this->change($kind, $name, false, function (array $room) use ($peer, $after): array {
            self::requirePeer($room, $peer);
            $room['peers'][$peer] = [...$room['peers'][$peer], 'seen' => ($this->now)()];
            $from = max($after + 1, $room['peers'][$peer]['since'] ?? 1);
            $messages = [];
            foreach ($room['messages'] as $message) {
                if ($message['id'] >= $from && $message['from'] !== $peer) {
                    $messages[] = ['id' => $message['id'], 'nick' => $message['nick'], 'text' => $message['text'], 'at' => $message['at']];
                }
            }

            $peers = $signals = $waiting = [];
            foreach ($room['peers'] as $id => $other) {
                // PHP turns an all-digit id into an int array key.
                if ((string) $id !== $peer) {
                    $peers[] = ['id' => (string) $id, 'nick' => $other['nick']];
                }
            }
            foreach ($room['signals'] as $signal) {
                if ($signal['to'] === $peer) {
                    $signals[] = ['from' => $signal['from'], 'data' => $signal['data']];
                } else {
                    $waiting[] = $signal;
                }
            }
            $room['signals'] = $waiting;

            return [$room, ['peers' => $peers, 'signals' => $signals, 'messages' => $messages]];
        });
    }

    /** Queues a connection offer/answer from one peer for another. */
    public function signal(string $kind, string $name, string $from, string $to, string $data): void
    {
        $this->change($kind, $name, false, static function (array $room) use ($kind, $from, $to, $data): array {
            self::requirePeer($room, $from);
            if (!isset($room['peers'][$to])) {
                throw new ChatException(404, 'That user has left the room');
            }
            $mine = count(array_filter($room['signals'], static fn (array $signal): bool => $signal['from'] === $from));
            if (count($room['signals']) >= self::MAX_SIGNALS || $mine >= self::MAX_PEERS[$kind]) {
                throw new ChatException(429, 'Too many pending connection requests, try again in a moment');
            }
            $room['signals'][] = ['to' => $to, 'from' => $from, 'data' => $data];

            return [$room, null];
        });
    }

    /** Adds a message of $from for the others in the room; returns its id. */
    public function send(string $kind, string $name, string $from, string $text): int
    {
        return $this->change($kind, $name, false, function (array $room) use ($from, $text): array {
            self::requirePeer($room, $from);
            $since = ($this->now)() - self::RATE_WINDOW_SEC;
            $recent = array_filter($room['messages'], static fn (array $message): bool => $message['from'] === $from && $message['at'] > $since);
            if (count($recent) >= self::MAX_MESSAGES_PER_WINDOW) {
                throw new ChatException(429, 'Too many messages, wait a few seconds');
            }
            $id = $room['next']++;
            $room['messages'][] = ['id' => $id, 'from' => $from, 'nick' => $room['peers'][$from]['nick'], 'text' => $text, 'at' => ($this->now)()];
            $room['messages'] = array_slice($room['messages'], -self::MAX_MESSAGES);

            return [$room, $id];
        });
    }

    /** Whether $peer is in the room and still polling (RoomMeshController::ice: a page in the hall's mesh). */
    public function present(string $kind, string $name, string $peer): bool
    {
        $path = $this->path($kind, $name);
        $file = $peer !== '' && is_file($path) ? fopen($path, 'r') : false;
        if ($file === false) {
            return false;
        }
        try {
            $json = flock($file, LOCK_SH) ? stream_get_contents($file) : false;
            if ($json === false) {
                throw new RuntimeException('Could not read the chat room file');
            }

            return isset($this->alive(self::decode($json))['peers'][$peer]);
        } finally {
            flock($file, LOCK_UN);
            fclose($file);
        }
    }

    public function leave(string $kind, string $name, string $peer): void
    {
        try {
            $this->change($kind, $name, false, static function (array $room) use ($peer): array {
                unset($room['peers'][$peer]);

                return [$room, null];
            });
        } catch (ChatException) {
            // The room is already gone: nothing to leave.
        }
    }

    /**
     * Reads the room under an exclusive lock, drops peers that stopped polling, applies $change and writes it back.
     *
     * @template T
     * @param Closure(Room): array{0: Room, 1: T} $change
     * @return T
     */
    private function change(string $kind, string $name, bool $create, Closure $change): mixed
    {
        $path = $this->path($kind, $name);
        $dir = dirname($path);
        if (!$create && !is_file($path)) {
            throw new ChatException(404, 'Room not found');
        }
        if (!is_dir($dir) && !mkdir($dir, 0700, true) && !is_dir($dir)) {
            throw new RuntimeException('Could not create the chat storage directory');
        }
        // c+: create when missing, never truncate before the lock is held.
        $file = fopen($path, $create ? 'c+' : 'r+');
        if ($file === false || !flock($file, LOCK_EX)) {
            throw new RuntimeException('Could not open and lock the chat room file');
        }
        try {
            [$room, $result] = $change($this->alive(self::decode((string) stream_get_contents($file))));
            $json = json_encode($room, JSON_THROW_ON_ERROR);
            if (!rewind($file) || !ftruncate($file, 0) || fwrite($file, $json) !== strlen($json) || !fflush($file)) {
                throw new RuntimeException('Could not write the chat room file');
            }
            // The modification time follows the injected clock, so removeDeadFiles() and the tests agree on "now".
            touch($path, ($this->now)());

            return $result;
        } finally {
            flock($file, LOCK_UN);
            fclose($file);
        }
    }

    private function path(string $kind, string $name): string
    {
        $dir = in_array($kind, self::OWN_FOLDER, true) ? $this->dir . '/' . $kind : $this->dir;

        return $dir . '/' . hash('sha256', "$kind\n$name") . '.json';
    }

    /** @return Room */
    private static function decode(string $json): array
    {
        $room = $json === '' ? null : json_decode($json, true);
        if (!is_array($room) || !is_string($room['verifier'] ?? null) || !is_array($room['peers'] ?? null) || !is_array($room['signals'] ?? null) || !is_array($room['messages'] ?? null) || !is_int($room['next'] ?? null)) {
            return self::EMPTY_ROOM;
        }

        /** @var Room $room written by change() */
        return $room;
    }

    /**
     * The room without peers that stopped polling and without signals to or from them.
     *
     * @param Room $room
     * @return Room
     */
    private function alive(array $room): array
    {
        $oldest = ($this->now)() - self::PEER_TIMEOUT_SEC;
        $room['peers'] = array_filter($room['peers'], static fn (array $peer): bool => $peer['seen'] >= $oldest);
        $room['signals'] = array_values(array_filter(
            $room['signals'],
            static fn (array $signal): bool => isset($room['peers'][$signal['to']], $room['peers'][$signal['from']]),
        ));

        return $room;
    }

    /** @param Room $room */
    private static function requirePeer(array $room, string $peer): void
    {
        if (!isset($room['peers'][$peer])) {
            throw new ChatException(410, 'You are no longer in this room');
        }
    }

    /** Deletes the files of dead rooms of $kind's folder and refuses a new room when too many are alive there. */
    private function removeDeadFiles(string $kind): void
    {
        $files = glob(dirname($this->path($kind, '')) . '/*.json') ?: [];
        $alive = 0;
        foreach ($files as $file) {
            // A room being created right now has a fresh file, so only long-dead rooms are ever unlinked.
            if ((int) filemtime($file) >= ($this->now)() - self::DEAD_FILE_AGE_SEC) {
                $alive++;
            } elseif (!unlink($file)) {
                error_log("[chat] could not delete the dead room file $file");
            }
        }
        if ($alive >= self::MAX_ROOMS) {
            throw new ChatException(503, 'Too many rooms are open right now, try again in a few minutes');
        }
    }
}
