<?php

declare(strict_types=1);

namespace BlazingSun\Api\Controllers;

use BlazingSun\Api\Auth\Session;
use BlazingSun\Api\Chat\ChatException;
use BlazingSun\Api\Chat\ChatRooms;
use BlazingSun\Api\Http\JsonResponse;
use BlazingSun\Api\Http\Request;
use BlazingSun\Api\Live\Hub;

/**
 * API of the chat and video chat pages: the rooms, the text messages (sent here, passed on at once through the live
 * hub to the pages that listen to `events`, asked for once a second while the hub is down) and the video rooms'
 * WebRTC signaling. The PHP session remembers this browser's rooms and its peer id in each one, so
 * a browser can only poll, write and signal as itself.
 */
final readonly class ChatController
{
    private const string SESSION_KEY = 'chat_rooms';

    private const int MAX_REMEMBERED_ROOMS = 20;

    private const int MAX_SIGNAL_LEN = 32_000;

    /** A message is 2000 characters in the browser; encrypted with the room password (base64) it is longer. */
    private const int MAX_MESSAGE_LEN = 12_000;

    /** How long one answer of `events` stays open; the page then opens the next one by itself. */
    private const int STREAM_SEC = 240;
    private const int RECONNECT_MS = 1000;

    public function __construct(private ChatRooms $rooms, private Session $session, private Hub $hub)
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
        $this->changed($kind, $name);

        return new JsonResponse(200, ['peer' => $peer]);
    }

    /**
     * GET /api/chat/poll?kind=&room=&after= — heartbeat; returns the other peers, the signals waiting for this
     * browser and the others' messages after the message id `after`.
     */
    public function poll(Request $request): JsonResponse
    {
        [$kind, $name] = self::room($request->query('kind'), $request->query('room'));

        return new JsonResponse(200, $this->rooms->poll($kind, $name, $this->peer($kind, $name), self::after($request->query('after'))));
    }

    /**
     * GET /api/chat/events?kind=chat&room=&after= — a text room as server-sent events: who is in it and the others'
     * messages after `after`, sent at once when the live hub tells of a change. The hub's ping (every two seconds)
     * also keeps this browser in the room, as /poll does. Refused with 503 while the hub is down: the page then asks
     * /poll once a second. "event: closed" (data: the status) ends a stream whose room this browser is no longer in.
     */
    public function events(Request $request): never
    {
        [$kind, $name] = self::room($request->query('kind'), $request->query('room'));
        if ($kind !== 'chat') {
            throw new ChatException(422, 'Invalid kind');
        }
        $after = self::after($request->query('after'));
        $peer = $this->peer($kind, $name);
        // Refuses a browser that is not in the room before anything is sent.
        $news = $this->rooms->poll($kind, $name, $peer, $after);
        $hub = $this->hub->listen(Hub::topic('chat', $name)) ?? throw new ChatException(503, 'The live hub is not running');
        // The session is locked while a request runs: released, or this browser's messages would wait for this answer.
        if (session_status() === PHP_SESSION_ACTIVE) {
            session_write_close();
        }
        header('Content-Type: text/event-stream');
        header('Cache-Control: no-store');
        header('X-Accel-Buffering: no'); // nginx: pass every line on at once
        while (ob_get_level() > 0) {
            ob_end_flush();
        }
        echo 'retry: ', self::RECONNECT_MS, "\n";
        $this->stream($hub, [$kind, $name, $peer], $after, $news);
        fclose($hub);
        exit;
    }

    /**
     * Writes the room's news at each line of the hub (a change or its ping) until the time is up, the hub is gone
     * (the page reconnects, and polls if it is still gone) or this browser left the room.
     *
     * @param resource $hub
     * @param array{0: string, 1: string, 2: string} $where kind, room name and this browser's peer id
     * @param int $after the highest message id the browser has
     * @param array{peers: list<array{id: string, nick: string}>, signals: list<mixed>, messages: list<array{id: int, nick: string, text: string, at: int}>} $news
     */
    private function stream($hub, array $where, int $after, array $news): void
    {
        [$kind, $name, $peer] = $where;
        $peers = $this->write($news, null);
        $after = max([$after, ...array_column($news['messages'], 'id')]);
        $until = time() + self::STREAM_SEC;
        // The hub sends at least a ping every two seconds: the bound is far above what the time allows.
        for ($lines = 0; $lines < self::STREAM_SEC * 100 && time() < $until; $lines++) {
            $line = fgets($hub);
            if ($line === false) {
                return;
            }
            if (trim($line) === '') {
                continue;
            }
            try {
                $news = $this->rooms->poll($kind, $name, $peer, $after);
            } catch (ChatException $gone) {
                echo "event: closed\ndata: {$gone->getCode()}\n\n";
                flush();

                return;
            }
            $peers = $this->write($news, $peers);
            $after = max([$after, ...array_column($news['messages'], 'id')]);
        }
    }

    /**
     * Writes the news as one event when there is something new, a ping line otherwise: something is written each
     * time, which is how PHP notices a page that left.
     *
     * @param array{peers: list<array{id: string, nick: string}>, signals: list<mixed>, messages: list<array{id: int, nick: string, text: string, at: int}>} $news
     * @param list<array{id: string, nick: string}>|null $peers who was in the room at the last event
     * @return list<array{id: string, nick: string}> who is in the room now
     */
    private function write(array $news, ?array $peers): array
    {
        if ($news['messages'] === [] && $news['peers'] === $peers) {
            echo ": ping\n\n";
        } else {
            echo 'data: ', json_encode(['peers' => $news['peers'], 'messages' => $news['messages']], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR), "\n\n";
        }
        flush();

        return $news['peers'];
    }

    /** POST /api/chat/send {kind, room, text} — a message for the others in the room. */
    public function send(Request $request): JsonResponse
    {
        $input = $request->json();
        [$kind, $name] = self::room($input['kind'] ?? null, $input['room'] ?? null);
        $text = $input['text'] ?? null;
        if (!is_string($text) || trim($text) === '' || strlen($text) > self::MAX_MESSAGE_LEN) {
            throw new ChatException(422, 'Invalid text');
        }

        $id = $this->rooms->send($kind, $name, $this->peer($kind, $name), $text);
        $this->changed($kind, $name);

        return new JsonResponse(200, ['id' => $id]);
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
            $this->changed($kind, $name);
        }

        return new JsonResponse(200, ['ok' => true]);
    }

    /** Tells the pages listening to a text room that it changed (video rooms poll). A hub that is down is logged by Hub. */
    private function changed(string $kind, string $name): void
    {
        if ($kind === 'chat') {
            $this->hub->publish(Hub::topic('chat', $name));
        }
    }

    /** The highest message id the browser has. */
    private static function after(string $after): int
    {
        if (preg_match('/^\d{0,15}$/', $after) !== 1) {
            throw new ChatException(422, 'Invalid after');
        }

        return (int) $after;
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
