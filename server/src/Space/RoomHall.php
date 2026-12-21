<?php

declare(strict_types=1);

namespace BlazingSun\Api\Space;

use BlazingSun\Api\Auth\Session;
use BlazingSun\Api\Http\HttpException;
use BlazingSun\Api\Models\RoomRouletteStore;
use Closure;

/**
 * Who sits and who walks in the Roulette Room's hall (docs/roulette-room.md). A seat is a row that lives for 30 s
 * after its owner's last heartbeat; a position is checked and passed on, never stored. Every method returns the
 * event for the hall (RoomEvents) and leaves the telling to its caller.
 *
 * @phpstan-import-type User from \BlazingSun\Api\Account\UserStore
 */
final readonly class RoomHall
{
    public const int SEATS = 8;
    public const array FIGURES = ['male', 'female'];
    /** What a figure does, as src/room/roomWalk.js (POSES) has it; the first when none is sent. */
    public const array POSES = ['stand', 'run', 'crouch', 'jump', 'crawl', 'sit'];
    /** Metres a second no move is faster than (a run is 6.4), and the metres it may be off by (requests that bunch up). */
    public const float MAX_PACE = 7.0;
    public const float PACE_SLACK = 1.5;
    /** The time a move's way is measured for at most: a figure that stood still saves up no way for a leap. */
    public const int PACE_MS = 1000;

    /** A seat is free again this long after its owner's last heartbeat. */
    public const int SEAT_TTL_SEC = 30;
    /** A page that stands still sends its position this often: its presence, and its seat's heartbeat. */
    public const int HEARTBEAT_SEC = 5;
    /** A seat's row is written at most this often, however many moves come. */
    public const int RENEW_SEC = 10;

    /** Moves one session may send within a second (a page sends 5). */
    public const int MOVES_PER_SEC = 6;
    /**
     * Pages that listen to the hall at once. Each holds one PHP worker, and the hosting plan has 40 for every site
     * of the account (hPanel, card #19): half of them are the hall's.
     */
    public const int MAX_PEOPLE = 20;
    /** Of those, the streams one account may hold (a tab, and a reload whose old stream is not gone yet). */
    public const int MAX_STREAMS = 2;

    /**
     * The floor of the casino in metres, as src/room/roomData.js (ROOMS) draws it: the rooms as rectangles [min x,
     * max x, min z, max z] (roulette, tombola, sports, cards, lobby, secret, games). A position is on the floor of one of them;
     * the walls between them and their doors are the page's (it walks only through the doors).
     */
    public const array ROOMS = [[-22.0, 22.0, -16.0, 16.0], [-22.0, 22.0, -56.0, -16.0], [22.0, 46.0, 16.0, 46.0], [-22.0, 22.0, 16.0, 46.0], [22.0, 46.0, -56.0, -16.0], [-54.0, -44.0, 25.0, 37.0], [22.0, 46.0, -16.0, 16.0]];
    /**
     * The ventilation ducts (roomData.js ROOMS with `crawl`), as rectangles too: 0.8 m high, a position in one is taken
     * only from a figure that crawls, so that nobody walks in upright by a move of their own making.
     */
    public const array DUCTS = [[-44.0, -22.0, 30.5, 31.5]];
    /**
     * The openings in the rooms' walls (roomData.js DOORS): [the axis the wall runs along, its line (z for 'x', x for
     * 'z'), the opening's middle along it, half its width]. The doors, then the duct's two grilles. A move crosses a
     * wall only through one of them.
     */
    public const array DOORS = [
        ['x', -16.0, 0.0, 1.5], ['x', 16.0, 0.0, 1.5], ['z', 22.0, -42.0, 1.5], ['x', -16.0, 34.0, 1.5], ['x', 16.0, 34.0, 1.5],
        ['z', 22.0, -4.0, 1.5], ['z', 22.0, 31.0, 1.5], ['z', -22.0, 31.0, 0.4], ['z', -44.0, 31.0, 0.4],
    ];
    /**
     * Where a figure may be put without walking there: along the entrance (RoomPlayer.js ENTRANCE, x from -3 to 3 at
     * z = 13), where the view buttons put it: each room's entry (roomData.js ENTRIES) and the front of each table
     * (TABLES, FRONT = 2.95 m before its axis). A session's first move elsewhere is walked from the entrance.
     */
    private const array ENTRANCE = [-3.0, 3.0, 13.0];
    private const array SPOTS = [[0.0, -19.0], [25.0, 31.0], [0.0, 19.0], [34.0, -19.0], [25.0, -4.0], [-8.0, -3.05], [8.0, -3.05], [-8.0, 8.95], [8.0, 8.95]];
    /** The rectangle round all of them. */
    public const float MIN_X = -54.0;
    public const float MAX_X = 46.0;
    public const float MIN_Z = -56.0;
    public const float MAX_Z = 46.0;
    /** A direction is an angle in radians, -π to π (with room for rounding). */
    private const float MAX_DIR = 3.15;

    /** What a page needs to know of all this (state.hall). */
    public const array LIMITS = [
        'min_x' => self::MIN_X, 'max_x' => self::MAX_X, 'min_z' => self::MIN_Z, 'max_z' => self::MAX_Z, 'rooms' => self::ROOMS,
        'seats' => self::SEATS, 'figures' => self::FIGURES, 'seat_ttl' => self::SEAT_TTL_SEC, 'heartbeat' => self::HEARTBEAT_SEC,
        'moves_per_sec' => self::MOVES_PER_SEC - 1, 'max_people' => self::MAX_PEOPLE,
    ];

    /**
     * Session key: [at: when the counted second began (ms), n: moves in it, seat: when the seat was renewed (s), 0
     * without a seat; x, z, t: where the last move that was taken put the figure, and when (ms)].
     */
    private const string MEMORY = 'room_hall';

    /** @param Closure(): int $nowMs the server time, Unix milliseconds */
    public function __construct(private RoomRouletteStore $store, private Session $session, private Closure $nowMs)
    {
    }

    /**
     * Takes a seat: the caller's only one, and nobody else's (the table's keys decide a race). A seat that holds
     * another account's chips of a round that is not settled yet stays theirs: two players' chips never share a seat.
     * It is asked after the insert, so a bet that was being placed from the seat at that moment is seen (its
     * transaction locks the seat's row: RoomRoulette::lockSeat).
     *
     * @param User $user
     * @return array{table: string, seat: int, figure: string, event: array<string, mixed>|null} event: null when the caller sat there already
     */
    public function sit(array $user, mixed $table, mixed $seat, mixed $figure): array
    {
        if (!is_string($table) || !isset(RouletteGame::TABLES[$table])) {
            throw new HttpException(404, 'No such table.');
        }
        if (!is_int($seat) || $seat < 0 || $seat >= self::SEATS) {
            throw new HttpException(422, 'Invalid seat.');
        }
        $figure = self::figure($figure);
        $now = intdiv(($this->nowMs)(), 1000);
        $won = $this->store->takeSeat($table, $seat, $user['id'], $figure, $now, $now + self::SEAT_TTL_SEC);
        $mine = $won ? null : $this->store->seat($user['id'], $now);
        if (!$won && $mine === null) {
            throw new HttpException(409, 'This seat is taken.');
        }
        if (!$won && $mine !== ['table' => $table, 'seat' => $seat]) {
            throw new HttpException(409, 'Stand up from your seat first.');
        }
        if ($won && $this->store->holdsOthersChips($table, $seat, $user['id'])) {
            $this->store->giveBackSeat($table, $seat, $user['id']);
            throw new HttpException(409, "This seat holds another player's chips until their round is settled.");
        }
        $this->remember(['seat' => $now]);
        $event = ['e' => 'sit', 'table' => $table, 'seat' => $seat, 'id' => $user['id'], 'nick' => $user['username'], 'figure' => $figure];

        return ['table' => $table, 'seat' => $seat, 'figure' => $figure, 'event' => $won ? $event : null];
    }

    /**
     * Frees the caller's seat. Bets on the running round stay and are settled with it.
     *
     * @param User $user
     * @return array<string, mixed>|null the event, or null when the caller had no seat
     */
    public function stand(array $user): ?array
    {
        assert($user['id'] > 0, 'an account');
        $seat = $this->store->leaveSeat($user['id'], intdiv(($this->nowMs)(), 1000));
        $this->remember(['seat' => 0]);

        return $seat === null ? null : ['e' => 'stand', 'table' => $seat['table'], 'seat' => $seat['seat'], 'id' => $user['id']];
    }

    /**
     * Where the caller is now and what they do: checked against the hall's walls and the session's moves of this
     * second, and cut to what a run carries since the session's last move (the view buttons' leaps are so walked for
     * whoever hears them through the hub); never stored in the database. It is also the caller's presence and, every
     * RENEW_SEC, the heartbeat of their seat.
     *
     * @param User $user
     * @param array<mixed> $input {x, z, dir, figure?, pose?}
     * @return array{seated: bool, event: array<string, mixed>}
     */
    public function move(array $user, array $input): array
    {
        $nowMs = ($this->nowMs)();
        $memory = $this->memory();
        if ($nowMs - $memory['at'] >= 1000 || $nowMs < $memory['at']) {
            $memory = ['at' => $nowMs, 'n' => 0] + $memory;
        }
        $memory['n']++;
        $this->session->set(self::MEMORY, $memory);
        if ($memory['n'] > self::MOVES_PER_SEC) {
            throw new HttpException(429, 'Too many moves at once.');
        }
        $figure = self::figure($input['figure'] ?? self::FIGURES[0]);
        $pose = $input['pose'] ?? self::POSES[0];
        if (!in_array($pose, self::POSES, true)) {
            throw new HttpException(422, 'Invalid pose.');
        }
        [$x, $z] = [self::within($input['x'] ?? null, self::MIN_X, self::MAX_X), self::within($input['z'] ?? null, self::MIN_Z, self::MAX_Z)];
        if (!self::onTheFloor($x, $z, $pose)) {
            throw new HttpException(422, 'Invalid position.');
        }
        [$x, $z] = self::paced($memory, $x, $z, $nowMs, $pose);
        $event = [
            'e' => 'pos', 'id' => $user['id'], 'nick' => $user['username'], 'figure' => $figure, 'pose' => $pose,
            'x' => $x, 'z' => $z, 'dir' => self::within($input['dir'] ?? null, -self::MAX_DIR, self::MAX_DIR),
        ];
        $memory = ['x' => $x, 'z' => $z, 't' => $nowMs] + $memory;
        $this->session->set(self::MEMORY, $memory);
        $now = intdiv($nowMs, 1000);
        // null: this session does not know yet whether its account sits (it may have sat down in an earlier one).
        if ($memory['seat'] === null || ($memory['seat'] > 0 && $now - $memory['seat'] >= self::RENEW_SEC)) {
            $memory['seat'] = $this->store->renewSeat($user['id'], $now, $now + self::SEAT_TTL_SEC) ? $now : 0;
            $this->session->set(self::MEMORY, $memory);
        }

        return ['seated' => $memory['seat'] > 0, 'event' => $event];
    }

    /** @return array{at: int, n: int, seat: int|null, x: float|null, z: float|null, t: int} what the session remembers of the hall */
    private function memory(): array
    {
        $memory = $this->session->get(self::MEMORY);
        $memory = is_array($memory) ? $memory : [];
        $placed = is_float($memory['x'] ?? null) && is_float($memory['z'] ?? null) && is_int($memory['t'] ?? null);

        return [
            'at' => is_int($memory['at'] ?? null) ? $memory['at'] : 0,
            'n' => is_int($memory['n'] ?? null) ? $memory['n'] : 0,
            'seat' => is_int($memory['seat'] ?? null) ? $memory['seat'] : null,
            'x' => $placed ? $memory['x'] : null,
            'z' => $placed ? $memory['z'] : null,
            't' => $placed ? $memory['t'] : 0,
        ];
    }

    /**
     * Where a move to x, z ends. A view button's spot (and the entrance) is taken where it is. Anything else is walked
     * to from the session's last move (the first, from the entrance): along the shortest way that crosses walls only
     * through their openings, and as far along it as MAX_PACE carries in the time since (at most PACE_MS, with
     * PACE_SLACK). Without such a way, or cut short in a duct by a figure that came upright, it stays where it was.
     *
     * @param array{x: float|null, z: float|null, t: int} $memory
     * @return array{0: float, 1: float}
     */
    private static function paced(array $memory, float $x, float $z, int $nowMs, string $pose): array
    {
        if (self::isSpot($x, $z)) {
            return [$x, $z];
        }
        [$fromX, $fromZ, $since] = $memory['x'] === null || $memory['z'] === null
            ? [0.0, self::ENTRANCE[2], self::PACE_MS] : [$memory['x'], $memory['z'], $nowMs - $memory['t']];
        $left = self::MAX_PACE * min(max(0, $since), self::PACE_MS) / 1000 + self::PACE_SLACK;
        $way = self::way([$fromX, $fromZ], [$x, $z]) ?? [];
        $at = [$fromX, $fromZ];
        foreach ($way as $point) {
            $leg = hypot($point[0] - $at[0], $point[1] - $at[1]);
            if ($leg > $left) {
                $at = [round($at[0] + ($point[0] - $at[0]) / $leg * $left, 2), round($at[1] + ($point[1] - $at[1]) / $leg * $left, 2)];
                break;
            }
            [$at, $left] = [$point, $left - $leg];
        }

        // A crawler that stands up in the duct may leave it so; nobody walks in upright.
        return self::onTheFloor($at[0], $at[1], $pose) || !self::onTheFloor($fromX, $fromZ, 'stand') ? $at : [$fromX, $fromZ];
    }

    private static function isSpot(float $x, float $z): bool
    {
        if (abs($z - self::ENTRANCE[2]) < 0.005 && $x >= self::ENTRANCE[0] && $x <= self::ENTRANCE[1]) {
            return true;
        }
        foreach (self::SPOTS as [$spotX, $spotZ]) {
            if (abs($x - $spotX) < 0.005 && abs($z - $spotZ) < 0.005) {
                return true;
            }
        }

        return false;
    }

    /**
     * The shortest way from one point to another whose legs cross no wall: straight, or through the middles of
     * openings (Dijkstra over the two points and the DOORS' middles; the rooms are rectangles, so that is enough).
     *
     * @param array{0: float, 1: float} $from
     * @param array{0: float, 1: float} $to
     * @return list<array{0: float, 1: float}>|null the points after $from, ending at $to; null without a way
     */
    private static function way(array $from, array $to): ?array
    {
        $points = [$from, ...array_map(static fn (array $door): array => $door[0] === 'x' ? [$door[2], $door[1]] : [$door[1], $door[2]], self::DOORS), $to];
        $count = count($points);
        $last = $count - 1;
        $distance = array_fill(0, $count, INF);
        $previous = array_fill(0, $count, -1);
        $done = array_fill(0, $count, false);
        $distance[0] = 0.0;
        for ($round = 0; $round < $count; $round++) {
            $near = -1;
            foreach ($distance as $index => $far) {
                if (!$done[$index] && $far < INF && ($near < 0 || $far < $distance[$near])) {
                    $near = $index;
                }
            }
            if ($near < 0 || $near === $last) {
                break;
            }
            $done[$near] = true;
            foreach ($points as $index => $point) {
                $through = $distance[$near] + hypot($point[0] - $points[$near][0], $point[1] - $points[$near][1]);
                if (!$done[$index] && $through < $distance[$index] && self::clear($points[$near], $point)) {
                    [$distance[$index], $previous[$index]] = [$through, $near];
                }
            }
        }
        if ($distance[$last] === INF) {
            return null;
        }
        $way = [];
        for ($index = $last; $index > 0; $index = $previous[$index]) {
            array_unshift($way, $points[$index]);
        }
        assert(count($way) <= $count, 'a way visits each point once');

        return $way;
    }

    /**
     * Whether the straight line between two points touches no wall: no side of a room outside the openings in it
     * (crossing a side, or ending on one, both count).
     *
     * @param array{0: float, 1: float} $from
     * @param array{0: float, 1: float} $to
     */
    private static function clear(array $from, array $to): bool
    {
        foreach (self::ROOMS as [$minX, $maxX, $minZ, $maxZ]) {
            // Each side: its axis, its line, and its ends along the axis.
            foreach ([['x', $minZ, $minX, $maxX], ['x', $maxZ, $minX, $maxX], ['z', $minX, $minZ, $maxZ], ['z', $maxX, $minZ, $maxZ]] as [$axis, $line, $low, $high]) {
                // Across ('a', the coordinate the line fixes) and along ('b') it.
                [$a1, $b1, $a2, $b2] = $axis === 'x' ? [$from[1], $from[0], $to[1], $to[0]] : [$from[0], $from[1], $to[0], $to[1]];
                if (($a1 - $line) * ($a2 - $line) > 0) {
                    continue;
                }
                // Along the line itself: its ends and its middle (two openings of one line are never a wall apart around a third).
                $touches = $a1 === $a2 ? [$b1, $b2, ($b1 + $b2) / 2] : [$b1 + ($b2 - $b1) * ($line - $a1) / ($a2 - $a1)];
                foreach ($touches as $at) {
                    if ($at >= $low && $at <= $high && !self::inAnOpening($axis, $line, $at)) {
                        return false;
                    }
                }
            }
        }

        return true;
    }

    private static function inAnOpening(string $axis, float $line, float $at): bool
    {
        foreach (self::DOORS as [$doorAxis, $doorLine, $middle, $half]) {
            if ($doorAxis === $axis && $doorLine === $line && abs($at - $middle) < $half) {
                return true;
            }
        }

        return false;
    }

    /** Whether a point is on the floor of one of the rooms (their walls' lines included), or of a duct for a crawler. */
    private static function onTheFloor(float $x, float $z, string $pose): bool
    {
        assert(in_array($pose, self::POSES, true), 'a pose that was checked');
        foreach ($pose === 'crawl' ? [...self::ROOMS, ...self::DUCTS] : self::ROOMS as [$minX, $maxX, $minZ, $maxZ]) {
            if ($x >= $minX && $x <= $maxX && $z >= $minZ && $z <= $maxZ) {
                return true;
            }
        }

        return false;
    }

    /** @param array{seat: int} $change */
    private function remember(array $change): void
    {
        $this->session->set(self::MEMORY, $change + $this->memory());
    }

    private static function figure(mixed $figure): string
    {
        return is_string($figure) && in_array($figure, self::FIGURES, true) ? $figure : throw new HttpException(422, 'Invalid figure.');
    }

    /** A number of the request within its bounds, to the centimetre. */
    private static function within(mixed $value, float $min, float $max): float
    {
        assert($min < $max, 'bounds');
        if ((!is_int($value) && !is_float($value)) || !is_finite((float) $value) || $value < $min || $value > $max) {
            throw new HttpException(422, 'Invalid position.');
        }

        return round((float) $value, 2);
    }
}
