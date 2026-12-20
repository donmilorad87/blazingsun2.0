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

    /** The floor of the hall in metres, as src/room/roomData.js (HALL) draws it. */
    public const float MIN_X = -22.0;
    public const float MAX_X = 22.0;
    public const float MIN_Z = -16.0;
    public const float MAX_Z = 16.0;
    /** A direction is an angle in radians, -π to π (with room for rounding). */
    private const float MAX_DIR = 3.15;

    /** What a page needs to know of all this (state.hall). */
    public const array LIMITS = [
        'min_x' => self::MIN_X, 'max_x' => self::MAX_X, 'min_z' => self::MIN_Z, 'max_z' => self::MAX_Z,
        'seats' => self::SEATS, 'figures' => self::FIGURES, 'seat_ttl' => self::SEAT_TTL_SEC, 'heartbeat' => self::HEARTBEAT_SEC,
        'moves_per_sec' => self::MOVES_PER_SEC - 1, 'max_people' => self::MAX_PEOPLE,
    ];

    /** Session key: [at: when the counted second began (ms), n: moves in it, seat: when the seat was renewed (s), 0 without a seat]. */
    private const string MEMORY = 'room_hall';

    /** @param Closure(): int $nowMs the server time, Unix milliseconds */
    public function __construct(private RoomRouletteStore $store, private Session $session, private Closure $nowMs)
    {
    }

    /**
     * Takes a seat: the caller's only one, and nobody else's (the table's keys decide a race).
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
     * Where the caller is now: checked against the hall's walls and the session's moves of this second, never
     * stored. It is also the caller's presence and, every RENEW_SEC, the heartbeat of their seat.
     *
     * @param User $user
     * @param array<mixed> $input {x, z, dir, figure?}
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
        $event = [
            'e' => 'pos', 'id' => $user['id'], 'nick' => $user['username'], 'figure' => self::figure($input['figure'] ?? self::FIGURES[0]),
            'x' => self::within($input['x'] ?? null, self::MIN_X, self::MAX_X),
            'z' => self::within($input['z'] ?? null, self::MIN_Z, self::MAX_Z),
            'dir' => self::within($input['dir'] ?? null, -self::MAX_DIR, self::MAX_DIR),
        ];
        $now = intdiv($nowMs, 1000);
        // null: this session does not know yet whether its account sits (it may have sat down in an earlier one).
        if ($memory['seat'] === null || ($memory['seat'] > 0 && $now - $memory['seat'] >= self::RENEW_SEC)) {
            $memory['seat'] = $this->store->renewSeat($user['id'], $now, $now + self::SEAT_TTL_SEC) ? $now : 0;
            $this->session->set(self::MEMORY, $memory);
        }

        return ['seated' => $memory['seat'] > 0, 'event' => $event];
    }

    /** @return array{at: int, n: int, seat: int|null} what the session remembers of the hall */
    private function memory(): array
    {
        $memory = $this->session->get(self::MEMORY);
        $memory = is_array($memory) ? $memory : [];

        return [
            'at' => is_int($memory['at'] ?? null) ? $memory['at'] : 0,
            'n' => is_int($memory['n'] ?? null) ? $memory['n'] : 0,
            'seat' => is_int($memory['seat'] ?? null) ? $memory['seat'] : null,
        ];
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
