<?php

declare(strict_types=1);

namespace BlazingSun\Api\Controllers;

use BlazingSun\Api\Account\Accounts;
use BlazingSun\Api\Chess\ChessRooms;
use BlazingSun\Api\Http\HttpException;
use BlazingSun\Api\Http\JsonResponse;
use BlazingSun\Api\Http\Request;
use BlazingSun\Api\Live\Hub;

/**
 * API of the chess game (/games/chess/): two logged-in accounts play in a room with a name and a password. Every
 * answer is the game as the asking player sees it, with the moves that player may make. A change is also told to the
 * live hub, so the other player's page hears of it at once (`events`) instead of at its next question.
 */
final readonly class ChessController
{
    /** How long one answer of `events` stays open; the page then opens the next one by itself. */
    private const int STREAM_SEC = 240;
    private const int RECONNECT_MS = 1000;
    /** Without the live hub: how often `events` looks whether the room changed, and how often it checks the game anyway. */
    private const int WATCH_MS = 150;
    private const float CHECK_SEC = 2.0;

    public function __construct(private Accounts $accounts, private ChessRooms $rooms, private Hub $hub)
    {
    }

    /**
     * POST /api/chess/enter {room, password, create, minutes?, increment?} — creates a room (on a clock when minutes
     * are given) or joins (or comes back to) one.
     */
    public function enter(Request $request): JsonResponse
    {
        $user = $this->accounts->require();
        $input = $request->json();
        $password = $input['password'] ?? null;
        // 72 bytes: what bcrypt reads of a password.
        if (!is_string($password) || $password === '' || strlen($password) > 72) {
            throw new HttpException(422, 'The room password has 1 to 72 characters');
        }

        $minutes = $input['minutes'] ?? null;
        $increment = $input['increment'] ?? 0;
        if (($minutes !== null && !is_int($minutes)) || !is_int($increment)) {
            throw new HttpException(422, 'Invalid time control');
        }

        $room = self::room($input['room'] ?? null);
        $game = $this->rooms->enter($room, $password, ($input['create'] ?? false) === true, $user['id'], $user['username'], $minutes, $increment);
        $this->hub->publish(Hub::topic('chess', $room));

        return new JsonResponse(200, $game);
    }

    /** GET /api/chess/state?room= — the game now; the page asks every two seconds, which also shows it is there. */
    public function state(Request $request): JsonResponse
    {
        $user = $this->accounts->require();

        return new JsonResponse(200, $this->rooms->state(self::room($request->query('room')), $user['id']));
    }

    /** GET /api/chess/tables — the hall's chess tables as everybody may see them (position and clock); the hall asks while one is in its game room. */
    public function tables(): JsonResponse
    {
        $this->accounts->require();

        return new JsonResponse(200, ['tables' => $this->rooms->tables()]);
    }

    /** POST /api/chess/act {room, action: move|press|resign|offer|accept|decline|rematch, move: 'e2e4' | 'e7e8q'} */
    public function act(Request $request): JsonResponse
    {
        $user = $this->accounts->require();
        $input = $request->json();
        $action = $input['action'] ?? null;
        $move = $input['move'] ?? '';
        if (!is_string($action) || !is_string($move) || preg_match('/^(?:[a-h][1-8][a-h][1-8][qrbn]?)?$/', $move) !== 1) {
            throw new HttpException(422, 'Invalid move');
        }

        $room = self::room($input['room'] ?? null);
        $game = $this->rooms->act($room, $user['id'], $action, $move);
        $this->hub->publish(Hub::topic('chess', $room));

        return new JsonResponse(200, $game);
    }

    /**
     * GET /api/chess/events?room= — stays open and sends the game (as server-sent events) whenever it changes.
     * A change is heard from the live hub at once; while the hub is not there, the room's version is looked at
     * several times a second instead. Every two seconds (the hub's ping, or the clock) the game is checked anyway:
     * that shows this player is there, and notices one who left.
     */
    public function events(Request $request): never
    {
        $user = $this->accounts->require();
        $room = self::room($request->query('room'));
        // Refuses whoever is not at this table, before anything is sent.
        $sent = self::encoded($this->rooms->state($room, $user['id']));
        $hub = $this->hub->listen(Hub::topic('chess', $room));
        // The session is locked while a request runs: released, or this player's moves would wait for this answer.
        if (session_status() === PHP_SESSION_ACTIVE) {
            session_write_close();
        }
        header('Content-Type: text/event-stream');
        header('Cache-Control: no-store');
        header('X-Accel-Buffering: no'); // nginx: pass every line on at once
        while (ob_get_level() > 0) {
            ob_end_flush();
        }
        echo 'retry: ', self::RECONNECT_MS, "\ndata: $sent\n\n";
        flush();
        $this->stream($room, $user['id'], $sent, $hub);
        exit;
    }

    /**
     * Sends the game whenever it changed, until the time is up, the room is gone or (PHP stops the script) the page left.
     *
     * @param resource|null $hub
     */
    private function stream(string $room, int $userId, string $sent, $hub): void
    {
        $version = $this->rooms->version($room);
        $until = time() + self::STREAM_SEC;
        $checked = microtime(true);
        while (time() < $until) {
            if ($hub !== null) {
                $line = fgets($hub);
                if ($line === false) {
                    // The hub is gone: go on without it.
                    fclose($hub);
                    $hub = null;
                } elseif (trim($line) === '') {
                    continue;
                }
            } else {
                usleep(self::WATCH_MS * 1000);
                $now = $this->rooms->version($room);
                if ($now === $version && microtime(true) - $checked < self::CHECK_SEC) {
                    continue;
                }
                $version = $now;
            }
            $checked = microtime(true);
            try {
                $game = self::encoded($this->rooms->state($room, $userId));
            } catch (HttpException) {
                break;
            }
            // Something is written each time: that is how PHP notices a page that left.
            echo $game === $sent ? ": ping\n\n" : "data: $game\n\n";
            flush();
            $sent = $game;
        }
        if ($hub !== null) {
            fclose($hub);
        }
    }

    /** @param array<string, mixed> $game */
    private static function encoded(array $game): string
    {
        return json_encode($game, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR);
    }

    /** A free name, or one of the hall's tables 'hall:<index>' (ChessRooms::hallRoom refuses any other index). */
    private static function room(mixed $name): string
    {
        if (is_string($name) && preg_match('/^hall:(\d)$/', $name, $table) === 1) {
            return ChessRooms::hallRoom((int) $table[1]);
        }
        if (!is_string($name) || preg_match('/^[\p{L}\p{N} _-]{1,40}$/u', $name) !== 1) {
            throw new HttpException(422, 'The room name has 1 to 40 letters, digits, spaces, _ or -');
        }

        return $name;
    }
}
