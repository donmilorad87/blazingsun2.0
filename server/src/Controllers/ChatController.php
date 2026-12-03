<?php

declare(strict_types=1);

namespace BlazingSun\Api\Controllers;

use BlazingSun\Api\Auth\Session;
use BlazingSun\Api\Chat\ChatException;
use BlazingSun\Api\Chat\ChatRooms;
use BlazingSun\Api\Http\JsonResponse;
use BlazingSun\Api\Http\Request;

/**
 * Signaling API of the chat and video chat pages. The PHP session remembers this browser's rooms and its peer id
 * in each one, so a browser can only poll and signal as itself.
 */
final readonly class ChatController
{
    private const string SESSION_KEY = 'chat_rooms';

    private const int MAX_REMEMBERED_ROOMS = 20;

    private const int MAX_SIGNAL_LEN = 32_000;

    public function __construct(private ChatRooms $rooms, private Session $session)
    {
    }

    /** GET /api/chat/rooms — the rooms this browser session created or joined. */
    public function rooms(Request $request): JsonResponse
    {
        $rooms = [];
        foreach (array_keys($this->remembered()) as $key) {
            [$kind, $name] = explode("\n", $key, 2);
            $rooms[] = ['kind' => $kind, 'name' => $name];
        }

        return new JsonResponse(200, ['rooms' => $rooms]);
    }

    /** POST /api/chat/enter {kind, room, nick, verifier, create} — creates or joins a room. */
    public function enter(Request $request): JsonResponse
    {
        $input = $request->json();
        [$kind, $name] = self::room($input['kind'] ?? null, $input['room'] ?? null);
        $nick = self::text($input['nick'] ?? null, '/^[\p{L}\p{N} _.-]{1,24}$/u', 'nick');
        $verifier = self::text($input['verifier'] ?? null, '/^([0-9a-f]{64})?$/', 'verifier');
        if (!is_bool($input['create'] ?? null)) {
            throw new ChatException(422, 'Invalid create');
        }

        $remembered = $this->remembered();
        $key = "$kind\n$name";
        $peer = $this->rooms->enter($kind, $name, $nick, $verifier, $input['create'], $remembered[$key] ?? '');
        // Newest last; the oldest names fall off.
        unset($remembered[$key]);
        $remembered[$key] = $peer;
        $this->session->set(self::SESSION_KEY, array_slice($remembered, -self::MAX_REMEMBERED_ROOMS, null, true));

        return new JsonResponse(200, ['peer' => $peer]);
    }

    /** GET /api/chat/poll?kind=&room= — heartbeat; returns the other peers and the signals waiting for this browser. */
    public function poll(Request $request): JsonResponse
    {
        [$kind, $name] = self::room($request->query('kind'), $request->query('room'));

        return new JsonResponse(200, $this->rooms->poll($kind, $name, $this->peer($kind, $name)));
    }

    /** POST /api/chat/signal {kind, room, to, data} — passes a WebRTC offer/answer to another peer. */
    public function signal(Request $request): JsonResponse
    {
        $input = $request->json();
        [$kind, $name] = self::room($input['kind'] ?? null, $input['room'] ?? null);
        $to = self::text($input['to'] ?? null, '/^[0-9a-f]{16}$/', 'to');
        $data = $input['data'] ?? null;
        if (!is_string($data) || $data === '' || strlen($data) > self::MAX_SIGNAL_LEN) {
            throw new ChatException(422, 'Invalid data');
        }
        $this->rooms->signal($kind, $name, $this->peer($kind, $name), $to, $data);

        return new JsonResponse(200, ['ok' => true]);
    }

    /** POST /api/chat/leave {kind, room} — leaves the room; its name stays remembered in the session. */
    public function leave(Request $request): JsonResponse
    {
        $input = $request->json();
        [$kind, $name] = self::room($input['kind'] ?? null, $input['room'] ?? null);
        $remembered = $this->remembered();
        $key = "$kind\n$name";
        if (($remembered[$key] ?? '') !== '') {
            $this->rooms->leave($kind, $name, $remembered[$key]);
            $remembered[$key] = '';
            $this->session->set(self::SESSION_KEY, $remembered);
        }

        return new JsonResponse(200, ['ok' => true]);
    }

    /** @return array<string, string> "kind\nname" => this browser's peer id in that room ('' after leaving) */
    private function remembered(): array
    {
        $rooms = $this->session->get(self::SESSION_KEY);

        return is_array($rooms) ? array_filter($rooms, is_string(...)) : [];
    }

    private function peer(string $kind, string $name): string
    {
        $peer = $this->remembered()["$kind\n$name"] ?? '';
        if ($peer === '') {
            throw new ChatException(410, 'You are no longer in this room');
        }

        return $peer;
    }

    /** @return array{0: 'chat'|'video', 1: string} validated kind and room name */
    private static function room(mixed $kind, mixed $name): array
    {
        if ($kind !== 'chat' && $kind !== 'video') {
            throw new ChatException(422, 'Invalid kind');
        }

        return [$kind, self::text($name, '/^[\p{L}\p{N} _-]{1,40}$/u', 'room')];
    }

    private static function text(mixed $value, string $pattern, string $field): string
    {
        if (!is_string($value) || preg_match($pattern, $value) !== 1) {
            throw new ChatException(422, "Invalid $field");
        }

        return $value;
    }
}
