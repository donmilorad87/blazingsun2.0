<?php

declare(strict_types=1);

namespace BlazingSun\Api\Controllers;

use BlazingSun\Api\Account\Accounts;
use BlazingSun\Api\Http\HttpException;
use BlazingSun\Api\Http\JsonResponse;
use BlazingSun\Api\Http\Request;
use BlazingSun\Api\Jamb\JambGame;
use BlazingSun\Api\Jamb\JambRooms;
use BlazingSun\Api\Live\Hub;

/**
 * API of the Jamb game (/games/jamb/): two logged-in accounts play in a room with a name and a password; the server
 * rolls the dice. Every answer is the game as the asking player sees it. A change is also told to the live hub, so
 * the other player's page hears of it at once (`events`) instead of at its next question.
 *
 * shortcut: `events` repeats DominoesController::events; move it into a shared helper when a third room game needs it.
 */
final readonly class JambController
{
    /** How long one answer of `events` stays open; the page then opens the next one by itself. */
    private const int STREAM_SEC = 240;
    private const int RECONNECT_MS = 1000;
    /** Without the live hub: how often `events` looks whether the room changed, and how often it checks the game anyway. */
    private const int WATCH_MS = 150;
    private const float CHECK_SEC = 2.0;
    private const array ACTIONS = ['roll', 'hold', 'announce', 'write', 'rematch'];

    public function __construct(private Accounts $accounts, private JambRooms $rooms, private Hub $hub)
    {
    }

    /** POST /api/jamb/enter {room, password, create, hand} — creates a room or joins (or comes back to) one. */
    public function enter(Request $request): JsonResponse
    {
        $user = $this->accounts->require();
        $input = $request->json();
        $password = $input['password'] ?? null;
        // 72 bytes: what bcrypt reads of a password.
        if (!is_string($password) || $password === '' || strlen($password) > 72) {
            throw new HttpException(422, 'The room password has 1 to 72 characters');
        }
        $hand = null;
        if (($input['create'] ?? false) === true) {
            $hand = $input['hand'] ?? true;
            if (!is_bool($hand)) {
                throw new HttpException(422, 'Invalid hand column choice');
            }
        }

        $room = self::room($input['room'] ?? null);
        $game = $this->rooms->enter($room, $password, $hand, $user['id'], $user['username']);
        $this->hub->publish(Hub::topic('jamb', $room));

        return new JsonResponse(200, $game);
    }

    /** GET /api/jamb/state?room= — the game now; the page asks every two seconds, which also shows it is there. */
    public function state(Request $request): JsonResponse
    {
        $user = $this->accounts->require();

        return new JsonResponse(200, $this->rooms->state(self::room($request->query('room')), $user['id']));
    }

    /** POST /api/jamb/act {room, action: roll|hold|announce|write|rematch, column, row, held: [six booleans]} */
    public function act(Request $request): JsonResponse
    {
        $user = $this->accounts->require();
        $input = $request->json();
        $action = $input['action'] ?? null;
        $column = $input['column'] ?? '';
        $row = $input['row'] ?? '';
        $held = $input['held'] ?? [];
        if (!in_array($action, self::ACTIONS, true) || !in_array($column, ['', ...JambGame::COLUMNS], true) || !in_array($row, ['', ...JambGame::ROWS], true)) {
            throw new HttpException(422, 'Invalid move');
        }
        if (!is_array($held) || !array_is_list($held) || array_filter($held, is_bool(...)) !== $held) {
            throw new HttpException(422, 'Invalid dice');
        }

        $room = self::room($input['room'] ?? null);
        $game = $this->rooms->act($room, $user['id'], $action, $column, $row, $held);
        $this->hub->publish(Hub::topic('jamb', $room));

        return new JsonResponse(200, $game);
    }

    /**
     * GET /api/jamb/events?room= — stays open and sends the game (as server-sent events) whenever it changes.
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
        $hub = $this->hub->listen(Hub::topic('jamb', $room));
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

    private static function room(mixed $name): string
    {
        if (!is_string($name) || preg_match('/^[\p{L}\p{N} _-]{1,40}$/u', $name) !== 1) {
            throw new HttpException(422, 'The room name has 1 to 40 letters, digits, spaces, _ or -');
        }

        return $name;
    }
}
