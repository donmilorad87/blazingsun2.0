<?php

declare(strict_types=1);

namespace BlazingSun\Api\Controllers;

use BlazingSun\Api\Auth\LoginThrottle;
use BlazingSun\Api\Auth\Session;
use BlazingSun\Api\Chat\ChatException;
use BlazingSun\Api\Chat\ChatRooms;
use BlazingSun\Api\Http\HttpException;
use BlazingSun\Api\Http\JsonResponse;
use BlazingSun\Api\Http\Request;
use BlazingSun\Api\Live\IceServers;
use Closure;

/**
 * The Roulette Room's peer-to-peer mesh (docs/roulette-room.md, "Moves peer to peer"): the server introduces the
 * logged-in pages in the hall to each other (WebRTC signalling, the chat's ChatRooms and src/chat/Signaling.js), and
 * the pages then tell each other where they walk over data channels. Every peer is listed with the account id this
 * server put on it, so a page knows whose figure a channel may move. Money, seats and bets never pass here.
 */
final readonly class RoomMeshController
{
    /** [method, path, action] of every route, registered by routes/api.php. */
    public const array ROUTES = [
        ['POST', '/roulette-room/mesh/enter', 'enter'],
        ['GET', '/roulette-room/mesh/poll', 'poll'],
        ['POST', '/roulette-room/mesh/signal', 'signal'],
        ['POST', '/roulette-room/mesh/leave', 'leave'],
        ['GET', '/roulette-room/ice', 'ice'],
    ];

    private const string KIND = 'hall';
    private const string HALL = 'hall';
    private const string SESSION_KEY = 'room_mesh';
    /** An offer or answer of a data channel only, its addresses included: far below this. */
    private const int MAX_SIGNAL_LEN = 8000;
    private const int WINDOW_SEC = 60;
    /** Per account and minute. A page polls every 4 s (15 a minute) and an account may have the hall open twice. */
    public const array LIMITS = ['enter' => 10, 'poll' => 40, 'signal' => 120, 'ice' => 10];

    /**
     * @param Closure(): array{id: int} $user the logged-in account, or a 401 (Accounts::require)
     */
    public function __construct(private Closure $user, private Session $session, private ChatRooms $rooms, private LoginThrottle $throttle, private IceServers $ice)
    {
    }

    /** POST /api/roulette-room/mesh/enter — joins the hall's mesh; answers { peer } (this page's peer id). */
    public function enter(Request $request): JsonResponse
    {
        $id = $this->account('enter');
        $nick = (string) $id; // what the others' pages bind this peer's channel to
        $old = $this->remembered($id);
        try {
            $peer = $this->rooms->enter(self::KIND, self::HALL, $nick, '', false, $old);
        } catch (ChatException $error) {
            if ($error->getCode() !== 404) {
                throw $error;
            }
            $peer = $this->createOrJoin($nick, $old);
        }
        $this->session->set(self::SESSION_KEY, ['user' => $id, 'peer' => $peer]);

        return new JsonResponse(200, ['peer' => $peer]);
    }

    /** GET /api/roulette-room/mesh/poll — the other accounts' peers ({ id, nick: their account id }) and the signals for this page. */
    public function poll(Request $request): JsonResponse
    {
        $id = $this->account('poll');
        $polled = $this->rooms->poll(self::KIND, self::HALL, $this->peer($id));
        // One's own other tab is no other person: no channel to it.
        $peers = array_values(array_filter($polled['peers'], static fn (array $peer): bool => $peer['nick'] !== (string) $id));

        return new JsonResponse(200, ['peers' => $peers, 'signals' => $polled['signals'], 'messages' => []]);
    }

    /** POST /api/roulette-room/mesh/signal {to, data} — an offer or answer for another peer, sent as this page's own; { ok: false } when that peer has left. */
    public function signal(Request $request): JsonResponse
    {
        $id = $this->account('signal');
        $input = $request->json();
        $to = $input['to'] ?? null;
        $data = $input['data'] ?? null;
        if (!is_string($to) || preg_match('/^[0-9a-f]{16}$/', $to) !== 1) {
            throw new HttpException(422, 'Invalid to');
        }
        if (!is_string($data) || $data === '' || strlen($data) > self::MAX_SIGNAL_LEN) {
            throw new HttpException(422, 'Invalid data');
        }
        $from = $this->peer($id);
        try {
            $this->rooms->signal(self::KIND, self::HALL, $from, $to, $data);
        } catch (ChatException $error) {
            if ($error->getCode() !== 404) {
                throw $error;
            }

            // The addressee left a moment ago: a race of the mesh, not a fault (its connection simply never comes up).
            return new JsonResponse(200, ['ok' => false]);
        }

        return new JsonResponse(200, ['ok' => true]);
    }

    /** POST /api/roulette-room/mesh/leave — this page leaves the mesh (it is closed). */
    public function leave(Request $request): JsonResponse
    {
        $id = $this->account('signal');
        $peer = $this->remembered($id);
        if ($peer !== '') {
            $this->rooms->leave(self::KIND, self::HALL, $peer);
            $this->session->set(self::SESSION_KEY, null);
        }

        return new JsonResponse(200, ['ok' => true]);
    }

    /**
     * GET /api/roulette-room/ice — the ICE servers for this page's peer connections: TURN credentials (which cost
     * Cloudflare's traffic) only to a page of this session that is in the hall's mesh.
     */
    public function ice(Request $request): JsonResponse
    {
        $id = $this->account('ice');
        if (!$this->rooms->present(self::KIND, self::HALL, $this->remembered($id))) {
            throw new HttpException(403, 'Join the hall first.');
        }

        return (new JsonResponse(200, ['iceServers' => $this->ice->servers($id)]))->withHeader('Cache-Control', 'no-store');
    }

    /** The account asking, counted against its limit of $action. */
    private function account(string $action): int
    {
        $id = ($this->user)()['id'];
        assert($id > 0 && isset(self::LIMITS[$action]), 'an account and a known limit');
        $key = substr(hash('sha256', "roulette-room-mesh-$action|$id"), 0, 45); // the throttle's keys are at most 45 characters
        if ($this->throttle->failures($key, self::WINDOW_SEC) >= self::LIMITS[$action]) {
            throw new HttpException(429, 'Too many requests at once. Please wait a moment.');
        }
        $this->throttle->recordFailure($key);

        return $id;
    }

    /** Nobody is in the hall's mesh yet: it is made, unless another page made it a moment ago (then it is joined). */
    private function createOrJoin(string $nick, string $old): string
    {
        try {
            return $this->rooms->enter(self::KIND, self::HALL, $nick, '', true, $old);
        } catch (ChatException $error) {
            if ($error->getCode() !== 409) {
                throw $error;
            }
        }

        return $this->rooms->enter(self::KIND, self::HALL, $nick, '', false, $old);
    }

    /** This session's peer id in the mesh, if it belongs to the account asking (else ''). */
    private function remembered(int $id): string
    {
        $mine = $this->session->get(self::SESSION_KEY);

        return is_array($mine) && ($mine['user'] ?? null) === $id && is_string($mine['peer'] ?? null) ? $mine['peer'] : '';
    }

    private function peer(int $id): string
    {
        $peer = $this->remembered($id);

        return $peer !== '' ? $peer : throw new ChatException(410, 'You are no longer in this room');
    }
}
