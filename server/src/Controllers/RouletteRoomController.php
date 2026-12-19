<?php

declare(strict_types=1);

namespace BlazingSun\Api\Controllers;

use BlazingSun\Api\Account\Accounts;
use BlazingSun\Api\Auth\LoginThrottle;
use BlazingSun\Api\Http\HttpException;
use BlazingSun\Api\Http\JsonResponse;
use BlazingSun\Api\Http\Request;
use BlazingSun\Api\Live\Hub;
use BlazingSun\Api\Space\RoomRoulette;

/**
 * API of the Roulette Room's rounds and money (docs/roulette-room.md), for the logged-in account. The page only
 * asks: the server decides the phase, the result, what a bet costs and what it pays. A change is told to the live
 * hub (the hall's topic). Like the other games, the SameSite=Strict session cookie and Application's same-origin
 * check are the CSRF protection.
 */
final readonly class RouletteRoomController
{
    /** [method, path, action] of every route, registered by routes/api.php. */
    public const array ROUTES = [
        ['GET', '/roulette-room/state', 'state'],
        ['POST', '/roulette-room/bets', 'bets'],
        ['POST', '/roulette-room/bets/clear', 'clear'],
        ['GET', '/roulette-room/result', 'result'],
    ];

    /** Requests that place or clear bets, per account and minute. */
    public const int MAX_WRITES = 60;
    private const int WRITE_WINDOW_SEC = 60;

    public function __construct(private Accounts $accounts, private RoomRoulette $room, private LoginThrottle $throttle, private Hub $hub)
    {
    }

    /** The live hub's topic of the hall: everything that changes in it is told there. */
    public static function topic(): string
    {
        return Hub::topic('roulette-room', 'hall');
    }

    /** GET /api/roulette-room/state — the hall now, and the rounds that became due are settled. */
    public function state(Request $request): JsonResponse
    {
        return new JsonResponse(200, $this->room->state($this->accounts->require()));
    }

    /** POST /api/roulette-room/bets {table, bets: [{type, key, tokens, multiplier, targets?, value?}]} */
    public function bets(Request $request): JsonResponse
    {
        $user = $this->accounts->require();
        $this->limitWrites($user['id']);
        $input = $request->json();
        $placed = $this->room->placeBets($user, self::table($input['table'] ?? null), $input['bets'] ?? null);
        $this->hub->publish(self::topic());

        return new JsonResponse(200, $placed);
    }

    /** POST /api/roulette-room/bets/clear {table} — the caller's bets of the running round, refunded. */
    public function clear(Request $request): JsonResponse
    {
        $user = $this->accounts->require();
        $this->limitWrites($user['id']);
        $cleared = $this->room->clearBets($user, self::table($request->json()['table'] ?? null));
        $this->hub->publish(self::topic());

        return new JsonResponse(200, $cleared);
    }

    /** GET /api/roulette-room/result?table=&round= — what the round threw (drawn now, if the ball was thrown and nobody asked yet). */
    public function result(Request $request): JsonResponse
    {
        $user = $this->accounts->require();
        $round = $request->query('round');
        if (!ctype_digit($round) || strlen($round) > 9) {
            throw new HttpException(422, 'Invalid round.');
        }
        $result = $this->room->result($user, self::table($request->query('table')), (int) $round);
        if ($result['drawn']) {
            $this->hub->publish(self::topic());
        }
        unset($result['drawn']);

        return new JsonResponse(200, $result);
    }

    private static function table(mixed $table): string
    {
        return is_string($table) ? $table : throw new HttpException(404, 'No such table.');
    }

    /** Counts one request and refuses it with a 429 once MAX_WRITES were made within a minute. */
    private function limitWrites(int $userId): void
    {
        // The throttle's keys are at most 45 characters (an IP address).
        $key = substr(hash('sha256', "roulette-room-bets|$userId"), 0, 45);
        if ($this->throttle->failures($key, self::WRITE_WINDOW_SEC) >= self::MAX_WRITES) {
            throw new HttpException(429, 'Too many bets at once. Please wait a moment.');
        }
        $this->throttle->recordFailure($key);
    }
}
