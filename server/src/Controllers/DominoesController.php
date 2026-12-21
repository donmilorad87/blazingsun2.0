<?php

declare(strict_types=1);

namespace BlazingSun\Api\Controllers;

use BlazingSun\Api\Account\Accounts;
use BlazingSun\Api\Dominoes\DominoRooms;
use BlazingSun\Api\Http\HttpException;
use BlazingSun\Api\Http\JsonResponse;
use BlazingSun\Api\Http\Request;
use BlazingSun\Api\Live\Hub;

/**
 * API of the dominoes game (/games/dominoes/): two logged-in accounts play in a room with a name and a password.
 * Every answer is the game as the asking player sees it. A change is also told to the live hub, so the other
 * player's page hears of it at once (`events`) instead of at its next question.
 */
final readonly class DominoesController
{
    /** How long one answer of `events` stays open; the page then opens the next one by itself. */
    private const int STREAM_SEC = 240;
    private const int RECONNECT_MS = 1000;
    /** Without the live hub: how often `events` looks whether the room changed, and how often it checks the game anyway. */
    private const int WATCH_MS = 150;
    private const float CHECK_SEC = 2.0;

    public function __construct(private Accounts $accounts, private DominoRooms $rooms, private Hub $hub)
    {
    }

    /** POST /api/dominoes/enter {room, password, create, size, target} — creates a room or joins (or comes back to) one. */
    public function enter(Request $request): JsonResponse
    {
        $user = $this->accounts->require();
        $input = $request->json();
        $password = $input['password'] ?? null;
        // 72 bytes: what bcrypt reads of a password.
        if (!is_string($password) || $password === '' || strlen($password) > 72) {
            throw new HttpException(422, 'The room password has 1 to 72 characters');
        }
        $size = null;
        $target = $input['target'] ?? DominoRooms::DEFAULT_TARGET;
        if (($input['create'] ?? false) === true) {
            $size = is_int($input['size'] ?? null) ? $input['size'] : throw new HttpException(422, 'Invalid set of dominoes');
        }
        if (!is_int($target)) {
            throw new HttpException(422, 'Invalid number of points');
        }

        $room = self::room($input['room'] ?? null);
        $game = $this->rooms->enter($room, $password, $size, $user['id'], $user['username'], $target);
        $this->hub->publish(Hub::topic('dominoes', $room));

        return new JsonResponse(200, $game);
    }

    /** GET /api/dominoes/state?room= — the game now; the page asks every two seconds, which also shows it is there. */
    public function state(Request $request): JsonResponse
    {
        $user = $this->accounts->require();

        return new JsonResponse(200, $this->rooms->state(self::room($request->query('room')), $user['id']));
    }

    /** GET /api/dominoes/tables — the hall's domino tables as everybody may see them (no hands); the hall asks while one is in its game room. */
    public function tables(): JsonResponse
    {
        $this->accounts->require();

        return new JsonResponse(200, ['tables' => $this->rooms->tables()]);
    }

    /** POST /api/dominoes/act {room, action: play|draw|next, tile: [low, high], place: [x, y, direction]} */
    public function act(Request $request): JsonResponse
    {
        $user = $this->accounts->require();
        $input = $request->json();
        $action = $input['action'] ?? null;
        $tile = self::ints($input['tile'] ?? [0, 0], 2);
        $place = self::ints($input['place'] ?? [0, 0, 0], 3);
        if (!is_string($action)) {
            throw new HttpException(422, 'Invalid move');
        }

        $room = self::room($input['room'] ?? null);
        $game = $this->rooms->act($room, $user['id'], $action, [$tile[0], $tile[1]], [$place[0], $place[1], $place[2]]);
        $this->hub->publish(Hub::topic('dominoes', $room));

        return new JsonResponse(200, $game);
    }

    /**
     * GET /api/dominoes/events?room= — stays open and sends the game (as server-sent events) whenever it changes.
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
        $version = $this->rooms->version($room);
        $hub = $this->hub->listen(Hub::topic('dominoes', $room));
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
        $until = time() + self::STREAM_SEC;
        $checked = microtime(true);
        // Ends with the time, a room that is gone, or (PHP stops the script) a page that left.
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
                $game = self::encoded($this->rooms->state($room, $user['id']));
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
        exit;
    }

    /** @param array<string, mixed> $game */
    private static function encoded(array $game): string
    {
        return json_encode($game, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR);
    }

    /** @return list<int> exactly $count whole numbers */
    private static function ints(mixed $value, int $count): array
    {
        if (!is_array($value) || !array_is_list($value) || count($value) !== $count || array_filter($value, is_int(...)) !== $value) {
            throw new HttpException(422, 'Invalid move');
        }

        return $value;
    }

    /** A free name, or one of the hall's tables 'hall:<index>' (DominoRooms::hallRoom refuses any other index). */
    private static function room(mixed $name): string
    {
        if (is_string($name) && preg_match('/^hall:(\d)$/', $name, $table) === 1) {
            return DominoRooms::hallRoom((int) $table[1]);
        }
        if (!is_string($name) || preg_match('/^[\p{L}\p{N} _-]{1,40}$/u', $name) !== 1) {
            throw new HttpException(422, 'The room name has 1 to 40 letters, digits, spaces, _ or -');
        }

        return $name;
    }
}
