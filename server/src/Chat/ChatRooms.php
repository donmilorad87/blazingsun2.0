<?php

declare(strict_types=1);

namespace BlazingSun\Api\Chat;

use Closure;
use RuntimeException;

/**
 * Signaling for the WebRTC chat rooms: who is in a room, and the connection offers/answers waiting for each peer.
 * Chat messages and video never pass through here. One small JSON file per room (no database), changed under an
 * exclusive lock; a room is gone once its last peer left or stopped polling.
 *
 * @phpstan-type Room array{verifier: string, peers: array<string, array{nick: string, seen: int}>, signals: list<array{to: string, from: string, data: string}>}
 */
final readonly class ChatRooms
{
    /** Every peer connects to every other one (mesh), so rooms stay small; video costs far more per peer. */
    public const array MAX_PEERS = ['chat' => 6, 'video' => 4];

    private const int PEER_TIMEOUT_SEC = 30;

    private const int MAX_SIGNALS = 100;

    // shortcut: a global cap instead of per-IP rate limiting, so a flood of creates blocks new rooms for a while; add a limiter if abused.
    private const int MAX_ROOMS = 200;

    /** A live room's file is rewritten on every poll, so an older file belongs to a dead room. */
    private const int DEAD_FILE_AGE_SEC = 120;

    private const array EMPTY_ROOM = ['verifier' => '', 'peers' => [], 'signals' => []];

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
            $this->removeDeadFiles();
        }
        $verifierHash = hash('sha256', $verifier);

        return $this->change($kind, $name, $create, function (array $room) use ($kind, $nick, $verifierHash, $create, $oldPeer): array {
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
            if (!hash_equals($room['verifier'], $verifierHash)) {
                throw new ChatException(403, 'Wrong room password');
            }
            if (count($room['peers']) >= self::MAX_PEERS[$kind]) {
                throw new ChatException(409, 'The room is full');
            }
            $peer = bin2hex(random_bytes(8));
            $room['peers'][$peer] = ['nick' => $nick, 'seen' => ($this->now)()];

            return [$room, $peer];
        });
    }

    /**
     * Heartbeat: returns the other peers and takes the signals waiting for $peer.
     *
     * @return array{peers: list<array{id: string, nick: string}>, signals: list<array{from: string, data: string}>}
     */
    public function poll(string $kind, string $name, string $peer): array
    {
        return $this->change($kind, $name, false, function (array $room) use ($peer): array {
            self::requirePeer($room, $peer);
            $room['peers'][$peer] = ['nick' => $room['peers'][$peer]['nick'], 'seen' => ($this->now)()];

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

            return [$room, ['peers' => $peers, 'signals' => $signals]];
        });
    }

    /** Queues a connection offer/answer from one peer for another. */
    public function signal(string $kind, string $name, string $from, string $to, string $data): void
    {
        $this->change($kind, $name, false, static function (array $room) use ($from, $to, $data): array {
            self::requirePeer($room, $from);
            if (!isset($room['peers'][$to])) {
                throw new ChatException(404, 'That user has left the room');
            }
            if (count($room['signals']) >= self::MAX_SIGNALS) {
                throw new ChatException(429, 'Too many pending connection requests, try again in a moment');
            }
            $room['signals'][] = ['to' => $to, 'from' => $from, 'data' => $data];

            return [$room, null];
        });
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
        $path = $this->dir . '/' . hash('sha256', "$kind\n$name") . '.json';
        if (!$create && !is_file($path)) {
            throw new ChatException(404, 'Room not found');
        }
        if (!is_dir($this->dir) && !mkdir($this->dir, 0700, true) && !is_dir($this->dir)) {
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

    /** @return Room */
    private static function decode(string $json): array
    {
        $room = $json === '' ? null : json_decode($json, true);
        if (!is_array($room) || !is_string($room['verifier'] ?? null) || !is_array($room['peers'] ?? null) || !is_array($room['signals'] ?? null)) {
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

    /** Deletes the files of dead rooms and refuses a new room when too many are alive. */
    private function removeDeadFiles(): void
    {
        $files = glob($this->dir . '/*.json') ?: [];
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
