<?php

declare(strict_types=1);

namespace BlazingSun\Api\Controllers;

use BlazingSun\Api\Account\Accounts;
use BlazingSun\Api\Auth\LoginThrottle;
use BlazingSun\Api\Http\HttpException;
use BlazingSun\Api\Http\JsonResponse;
use BlazingSun\Api\Http\Request;
use BlazingSun\Api\Live\Hub;
use BlazingSun\Api\Space\RoomEvents;
use BlazingSun\Api\Space\RoomHall;
use BlazingSun\Api\Space\RoomRoulette;
use Closure;

/**
 * API of the Roulette Room (docs/roulette-room.md), for the logged-in account: the rounds and their money, the
 * seats, where everybody walks, and the hall's live stream. The page only asks: the server decides the phase, the
 * result, what a bet costs and what it pays, and who sits where. Every change is told to the live hub as an event
 * (RoomEvents) on the hall's topic, which `events` passes on. Like the other games, the SameSite=Strict session
 * cookie and Application's same-origin check are the CSRF protection.
 */
final readonly class RouletteRoomController
{
    /** [method, path, action] of every route, registered by routes/api.php. */
    public const array ROUTES = [
        ['GET', '/roulette-room/state', 'state'],
        ['POST', '/roulette-room/bets', 'bets'],
        ['POST', '/roulette-room/bets/clear', 'clear'],
        ['GET', '/roulette-room/result', 'result'],
        ['POST', '/roulette-room/sit', 'sit'],
        ['POST', '/roulette-room/stand', 'stand'],
        ['POST', '/roulette-room/move', 'move'],
        ['GET', '/roulette-room/events', 'events'],
        ['GET', '/roulette-room/public', 'feed'],
    ];

    /** Requests that place or clear bets, sit down or stand up, per account and minute. */
    public const int MAX_WRITES = 60;
    private const int WRITE_WINDOW_SEC = 60;

    /**
     * Requests for the state and the results, per account and minute. A page asks the state every five seconds while
     * the hub is down, and a round's result a few times after its throw: far below this.
     */
    public const int MAX_READS = 120;

    /** Requests for the public feed, per address and minute: a page asks once after each table's spin. */
    public const int MAX_PUBLIC_READS = 30;

    /** How long one answer of `events` stays open; the page then opens the next one by itself (as the chat's). */
    private const int STREAM_SEC = 240;
    private const int RECONNECT_MS = 1000;

    /** @param Closure(array<string, mixed>): void $tell hands an event to the pages in the hall: teller() */
    public function __construct(
        private Accounts $accounts,
        private RoomRoulette $room,
        private RoomHall $hall,
        private LoginThrottle $throttle,
        private Hub $hub,
        private Closure $tell,
    ) {
    }

    /**
     * What RoomRoulette and this controller tell the hall with: the event goes to the live hub as one line.
     *
     * @return Closure(array<string, mixed>): void
     */
    public static function teller(Hub $hub): Closure
    {
        // A hub that is down is logged by Hub; the pages then ask for the state.
        return static function (array $event) use ($hub): void {
            $hub->publish(self::topic(), RoomEvents::line($event));
        };
    }

    /** The live hub's topic of the hall: everything that changes in it is told there. */
    public static function topic(): string
    {
        return Hub::topic('roulette-room', 'hall');
    }

    /** GET /api/roulette-room/state — the hall now, and the rounds that became due are settled. */
    public function state(Request $request): JsonResponse
    {
        $user = $this->accounts->require();
        $this->limit("roulette-room-reads|{$user['id']}", self::MAX_READS);

        return new JsonResponse(200, $this->room->state($user) + ['hall' => RoomHall::LIMITS]);
    }

    /**
     * GET /api/roulette-room/public — the clocks and the last results, for anybody: no session is read, nothing is
     * settled, and nothing of any account is in it. Browsers and proxies may keep an answer for two seconds.
     */
    public function feed(Request $request): JsonResponse
    {
        $this->limit('roulette-room-public|' . $request->ip, self::MAX_PUBLIC_READS);

        return (new JsonResponse(200, $this->room->feed()))->withHeader('Cache-Control', 'public, max-age=2');
    }

    /** POST /api/roulette-room/bets {table, bets: [{type, key, tokens, multiplier, targets?, value?}]} */
    public function bets(Request $request): JsonResponse
    {
        $user = $this->accounts->require();
        $this->limitWrites($user['id']);
        $input = $request->json();

        return new JsonResponse(200, $this->room->placeBets($user, self::table($input['table'] ?? null), $input['bets'] ?? null));
    }

    /** POST /api/roulette-room/bets/clear {table} — the caller's bets of the running round, refunded. */
    public function clear(Request $request): JsonResponse
    {
        $user = $this->accounts->require();
        $this->limitWrites($user['id']);

        return new JsonResponse(200, $this->room->clearBets($user, self::table($request->json()['table'] ?? null)));
    }

    /** GET /api/roulette-room/result?table=&round= — what the round threw (drawn now, if the ball was thrown and nobody asked yet). */
    public function result(Request $request): JsonResponse
    {
        $user = $this->accounts->require();
        $this->limit("roulette-room-reads|{$user['id']}", self::MAX_READS);
        $round = $request->query('round');
        if (!ctype_digit($round) || strlen($round) > 9) {
            throw new HttpException(422, 'Invalid round.');
        }
        $result = $this->room->result($user, self::table($request->query('table')), (int) $round);
        unset($result['drawn']);

        return new JsonResponse(200, $result);
    }

    /** POST /api/roulette-room/sit {table, seat, figure} — takes a free seat; the caller's only one. */
    public function sit(Request $request): JsonResponse
    {
        $user = $this->accounts->require();
        $this->limitWrites($user['id']);
        $input = $request->json();
        $this->room->settleDue(); // a seat is held by another's chips until their round is settled
        $seat = $this->hall->sit($user, $input['table'] ?? null, $input['seat'] ?? null, $input['figure'] ?? null);
        if ($seat['event'] !== null) {
            ($this->tell)($seat['event']);
        }

        return new JsonResponse(200, ['table' => $seat['table'], 'seat' => $seat['seat'], 'figure' => $seat['figure'], 'expires_in' => RoomHall::SEAT_TTL_SEC]);
    }

    /** POST /api/roulette-room/stand — frees the caller's seat; bets on the running round stay and are settled. */
    public function stand(Request $request): JsonResponse
    {
        $user = $this->accounts->require();
        $this->limitWrites($user['id']);
        $event = $this->hall->stand($user);
        if ($event !== null) {
            ($this->tell)($event);
        }

        return new JsonResponse(200, ['ok' => true]);
    }

    /**
     * POST /api/roulette-room/move {x, z, dir, figure?, pose?} — where the caller is and what they do, passed on to the hall and never
     * stored; also their presence and their seat's heartbeat. The hot path: no write to the database, and the
     * session is let go before the hub is spoken to.
     */
    public function move(Request $request): JsonResponse
    {
        $moved = $this->hall->move($this->accounts->require(), $request->json());
        self::releaseSession();
        ($this->tell)($moved['event']);

        return new JsonResponse(200, ['ok' => true, 'seated' => $moved['seated']]);
    }

    /**
     * GET /api/roulette-room/events — the hall as server-sent events: every event of RoomEvents as it happens, one
     * JSON line each, and a ping every two seconds. Nothing is read from the database while it runs; it ends when the
     * account logs out. Refused with 503 while the hub is down (the page then asks `state` now and then) and with 409
     * while the hall is full or the account holds RoomHall::MAX_STREAMS streams already.
     */
    public function events(Request $request): never
    {
        $user = $this->accounts->require();
        $hub = $this->hub->listen(self::topic(), RoomHall::MAX_PEOPLE, 'u' . $user['id'], RoomHall::MAX_STREAMS);
        if ($hub === null) {
            throw $this->hub->healthy() ? new HttpException(409, 'The hall is full.') : new HttpException(503, 'The live hub is not running.');
        }
        self::releaseSession();
        header('Content-Type: text/event-stream');
        header('Cache-Control: no-store');
        header('X-Accel-Buffering: no'); // nginx: pass every line on at once
        while (ob_get_level() > 0) {
            ob_end_flush();
        }
        echo 'retry: ', self::RECONNECT_MS, "\n\n";
        $until = time() + self::STREAM_SEC;
        // The hub sends at least a ping every two seconds: the bound is far above what the time allows.
        for ($lines = 0; $lines < self::STREAM_SEC * 100 && time() < $until; $lines++) {
            $line = fgets($hub);
            if ($line === false || RoomEvents::endsStreamOf($line, $user['id'])) {
                break; // the hub is gone (the page reconnects), or the account logged out
            }
            echo RoomEvents::relay($line);
            flush();
        }
        fclose($hub);
        exit;
    }

    /** The session is locked while a request runs: let go, or this browser's other requests would wait. */
    private static function releaseSession(): void
    {
        if (session_status() === PHP_SESSION_ACTIVE && !session_write_close()) {
            error_log('[roulette-room] the session could not be written');
        }
    }

    private static function table(mixed $table): string
    {
        return is_string($table) ? $table : throw new HttpException(404, 'No such table.');
    }

    /** Counts one request and refuses it with a 429 once MAX_WRITES were made within a minute. */
    private function limitWrites(int $userId): void
    {
        $this->limit("roulette-room-bets|$userId", self::MAX_WRITES);
    }

    /** Counts one request of $who and refuses it with a 429 once $most were made within a minute. */
    private function limit(string $who, int $most): void
    {
        assert($who !== '' && $most > 0, 'somebody, and a limit');
        // The throttle's keys are at most 45 characters (an IP address).
        $key = substr(hash('sha256', $who), 0, 45);
        if ($this->throttle->failures($key, self::WRITE_WINDOW_SEC) >= $most) {
            throw new HttpException(429, 'Too many requests at once. Please wait a moment.');
        }
        $this->throttle->recordFailure($key);
    }
}
