<?php

declare(strict_types=1);

namespace BlazingSun\Api\Chess;

use BlazingSun\Api\Http\HttpException;
use Closure;
use RuntimeException;

/**
 * The rooms of the chess game: a name, a password, two accounts and their game. One JSON file per room, changed under
 * an exclusive lock (like the dominoes rooms). The first two accounts that know the password are the players; from
 * then on only those two get in, so a player who lost the connection can come back and nobody else can. While one of
 * them is away the game waits.
 *
 * Who plays white is drawn when the second player joins; every rematch swaps the colours.
 *
 * The creator may put the game on a clock (ChessClock: a time control chosen with the password). Then a player moves
 * and presses the clock ('press'), the next one moves only once it was pressed, a fallen flag loses, and the game does
 * not wait for a player who is away: their time runs.
 *
 * The chess tables of the Roulette Room's game room are rooms too: one fixed room each, 'hall:<index>' (a free name
 * never has a colon). Whoever sits down first sets its password (and clock); a game whose players were both silent for
 * HALL_FREE_SEC leaves the table free for a new one. Everybody in the hall sees each table's position and clock (tables).
 *
 * @phpstan-import-type Game from ChessGame
 * @phpstan-import-type Clock from ChessClock
 * @phpstan-type Room array{format: int, password: string, players: list<array{id: int, name: string, seen: int}>, white: int, game: ?Game, fails: int, failsAt: int, clock?: ?Clock}
 */
final readonly class ChessRooms
{
    /** The page asks for the state every two seconds; a player silent for longer than this is away. */
    private const int ONLINE_SEC = 10;

    /** A room nobody looked at for a day is over. */
    private const int DEAD_FILE_AGE_SEC = 86_400;

    // shortcut: a global cap instead of per-account limits, so a flood of creates blocks new rooms; add a limiter if abused.
    private const int MAX_ROOMS = 200;

    /** Wrong passwords from accounts that are not in the room, per window, before joining is refused. */
    private const int MAX_WRONG_PASSWORDS = 10;
    private const int WRONG_PASSWORD_WINDOW_SEC = 600;

    /** Raised whenever the shape of a room file changes: a file of an older format is a room that is over. */
    private const int FORMAT = 1;

    public const int HALL_TABLES = 6;
    private const int HALL_FREE_SEC = 60;

    /** @var Closure(): int */
    private Closure $nowMs;

    /**
     * @param Closure(): int $now seconds
     * @param Closure(int, int): int $randomInt
     * @param ?Closure(): int $nowMs milliseconds, for the clocks (the server's time)
     */
    public function __construct(private string $dir, private Closure $now, private Closure $randomInt, ?Closure $nowMs = null)
    {
        $this->nowMs = $nowMs ?? static fn (): int => (int) floor(microtime(true) * 1000);
    }

    /** The room of the hall's chess table $index (0 to HALL_TABLES - 1). */
    public static function hallRoom(int $index): string
    {
        if ($index < 0 || $index >= self::HALL_TABLES) {
            throw new HttpException(422, 'There is no such table');
        }

        return "hall:$index";
    }

    /**
     * Creates the room (on a clock of $minutes for each side and $increment seconds a press, or none: null) or joins
     * (comes back to) it; returns the player's view.
     *
     * @return array<string, mixed>
     */
    public function enter(string $name, string $password, bool $create, int $userId, string $username, ?int $minutes = null, int $increment = 0): array
    {
        $clock = $create && $minutes !== null ? ChessClock::create($minutes, $increment) : null;
        if ($create) {
            if (str_starts_with($name, 'hall:')) {
                $this->requireNoOtherHallTable($name, $userId);
            }
            $this->removeDeadFiles();
        }
        [$room, $error] = $this->change($name, $create, function (?array $room) use ($name, $password, $create, $userId, $username, $clock): array {
            $player = ['id' => $userId, 'name' => $username, 'seen' => ($this->now)()];
            if ($create) {
                if ($room !== null && !(str_starts_with($name, 'hall:') && $this->idle($room))) {
                    throw new HttpException(409, 'A room with this name already exists');
                }

                return [['format' => self::FORMAT, 'password' => password_hash($password, PASSWORD_DEFAULT), 'players' => [$player], 'white' => 0, 'game' => null, 'fails' => 0, 'failsAt' => 0, 'clock' => $clock], null];
            }

            return $this->join($room, $password, $player);
        });
        if ($error !== null) {
            throw $error;
        }
        $this->mark($name);

        return $this->view($room, $userId);
    }

    /**
     * The game as $userId sees it; asking is also the sign of life.
     *
     * @return array<string, mixed>
     */
    public function state(string $name, int $userId): array
    {
        [$room] = $this->change($name, false, function (?array $room) use ($userId): array {
            $seat = self::requireSeat($room, $userId);

            return [$this->flagFall($this->seen($room, $seat)), null];
        });

        return $this->view($room, $userId);
    }

    /**
     * One action of a player: 'move' ($move in UCI, e.g. 'e2e4' or 'e7e8q'), 'resign', 'offer' a draw, 'accept' or
     * 'decline' the other player's offer, or a 'rematch' once the game is over.
     *
     * @return array<string, mixed>
     */
    public function act(string $name, int $userId, string $action, string $move = ''): array
    {
        [$room] = $this->change($name, false, function (?array $room) use ($userId, $action, $move): array {
            $seat = self::requireSeat($room, $userId);
            $room = $this->flagFall($this->seen($room, $seat));
            $game = $room['game'];
            if ($game === null || $this->paused($room, $seat)) {
                throw new HttpException(409, 'The game waits for the other player');
            }
            $clock = $room['clock'] ?? null;
            if ($action === 'rematch') {
                if ($game['status'] === 'play') {
                    throw new HttpException(409, 'This game is not over yet');
                }

                return [[...$room, 'white' => 1 - $room['white'], 'game' => ChessGame::start(), 'clock' => $clock === null ? null : ChessClock::start($clock, ($this->nowMs)())], null];
            }
            $colour = self::colour($room, $seat);
            if ($action === 'press') {
                return [$this->press($room, $colour), null];
            }
            if ($action === 'move' && $clock !== null && $clock['running'] !== $colour) {
                throw new HttpException(409, $game['status'] === 'play' ? 'Wait until the other player has pressed their clock' : 'This game is over');
            }
            $room['game'] = match ($action) {
                'move' => ChessGame::play($game, $colour, $move),
                'resign' => ChessGame::resign($game, $colour),
                'offer' => ChessGame::offerDraw($game, $colour),
                'accept' => ChessGame::acceptDraw($game, $colour),
                'decline' => ChessGame::declineDraw($game, $colour),
                default => throw new HttpException(422, 'Invalid action'),
            };
            if ($clock !== null && $room['game']['status'] !== 'play') {
                $room['clock'] = ChessClock::stop($clock, ($this->nowMs)());
            }

            return [$room, null];
        });
        $this->mark($name);

        return $this->view($room, $userId);
    }

    /**
     * What everybody in the hall sees of each chess table: null while it is free, else its players and their colours,
     * the position, the last move, how the game stands and the clock.
     *
     * @return list<?array<string, mixed>>
     */
    public function tables(): array
    {
        $tables = [];
        $nowMs = ($this->nowMs)();
        for ($index = 0; $index < self::HALL_TABLES; $index++) {
            $room = $this->read(self::hallRoom($index));
            if ($room === null || $this->idle($room)) {
                $tables[] = null;
                continue;
            }
            $game = $room['game'];
            $clock = $room['clock'] ?? null;
            $tables[] = [
                'players' => array_map(fn (array $player, int $seat): array => ['name' => $player['name'], 'colour' => $game === null ? null : self::colour($room, $seat)], $room['players'], array_keys($room['players'])),
                'board' => $game['board'] ?? null,
                'turn' => $game['turn'] ?? null,
                'last' => ($game['last'] ?? null) === null ? null : array_map(ChessGame::name(...), $game['last']),
                'status' => $game['status'] ?? null,
                'winner' => $game['winner'] ?? null,
                'clock' => $clock === null ? null : ['left' => ChessClock::left($clock, $nowMs), 'running' => $clock['running']],
            ];
        }

        return $tables;
    }

    /**
     * The player of $colour presses the clock: only theirs, and only after their move.
     *
     * @param Room $room
     * @param 'w'|'b' $colour
     * @return Room
     */
    private function press(array $room, string $colour): array
    {
        $clock = $room['clock'] ?? null;
        $game = $room['game'];
        if ($clock === null) {
            throw new HttpException(422, 'This game has no clock');
        }
        if ($game === null || $game['status'] !== 'play' || $clock['running'] !== $colour || $game['turn'] === $colour) {
            throw new HttpException(409, 'Press the clock after your move');
        }
        $room['clock'] = ChessClock::press($clock, $colour, ($this->nowMs)());

        return $room;
    }

    /**
     * A game whose running clock ran out is lost on time (ChessGame::flagged), and its clock stops.
     *
     * @param Room $room
     * @return Room
     */
    private function flagFall(array $room): array
    {
        $clock = $room['clock'] ?? null;
        $nowMs = ($this->nowMs)();
        $fallen = $clock === null ? null : ChessClock::fallen($clock, $nowMs);
        if ($clock === null || $fallen === null || $room['game'] === null || $room['game']['status'] !== 'play') {
            return $room;
        }

        return [...$room, 'game' => ChessGame::flagged($room['game'], $fallen), 'clock' => ChessClock::stop($clock, $nowMs)];
    }

    /** Refuses a second hall table to an account that still sits at another one, so nobody holds them all. */
    private function requireNoOtherHallTable(string $name, int $userId): void
    {
        for ($index = 0; $index < self::HALL_TABLES; $index++) {
            $room = self::hallRoom($index) === $name ? null : $this->read(self::hallRoom($index));
            if ($room !== null && !$this->idle($room) && self::seat($room, $userId) !== null) {
                throw new HttpException(409, 'You already sit at another table');
            }
        }
    }

    /**
     * Whether none of a room's players was heard of for HALL_FREE_SEC (a hall table is free then).
     *
     * @param Room $room
     */
    private function idle(array $room): bool
    {
        $last = max(array_column($room['players'], 'seen') ?: [0]);

        return ($this->now)() - $last > self::HALL_FREE_SEC;
    }

    /**
     * The room as it is now, read under a shared lock and not written (null: none, or of an older format).
     *
     * @return ?Room
     */
    private function read(string $name): ?array
    {
        $path = $this->path($name);
        $file = is_file($path) ? fopen($path, 'r') : false;
        if ($file === false) {
            return null;
        }
        try {
            if (!flock($file, LOCK_SH)) {
                throw new RuntimeException('Could not lock the chess room file for reading');
            }
            $json = (string) stream_get_contents($file);
        } finally {
            flock($file, LOCK_UN);
            fclose($file);
        }
        $room = $json === '' ? null : json_decode($json, true, 16, JSON_THROW_ON_ERROR);

        /** @var ?Room written by change() */
        return is_array($room) && ($room['format'] ?? 0) === self::FORMAT ? $room : null;
    }

    /**
     * Changes whenever a player did something in the room (joined, moved, resigned …): whoever waits for the other
     * player compares it instead of reading the whole game. '' while nothing was done yet.
     */
    public function version(string $name): string
    {
        $file = $this->path($name) . '.version';

        return is_file($file) ? (string) file_get_contents($file) : '';
    }

    /**
     * A player joins the room with its password, or comes back to it.
     *
     * @param ?Room $room
     * @param array{id: int, name: string, seen: int} $player
     * @return array{0: Room, 1: ?HttpException}
     */
    private function join(?array $room, string $password, array $player): array
    {
        if ($room === null) {
            throw new HttpException(404, 'Room not found');
        }
        $now = $player['seen'];
        $seat = self::seat($room, $player['id']);
        if ($seat === null && $now - $room['failsAt'] > self::WRONG_PASSWORD_WINDOW_SEC) {
            $room['fails'] = 0;
        }
        if ($seat === null && $room['fails'] >= self::MAX_WRONG_PASSWORDS) {
            throw new HttpException(429, 'Too many wrong passwords for this room, try again in a few minutes');
        }
        if (!password_verify($password, $room['password'])) {
            if ($seat === null) {
                $room['fails']++;
                $room['failsAt'] = $now;
            }

            // Returned, not thrown: the count of wrong passwords has to be written.
            return [$room, new HttpException(403, 'Wrong room password')];
        }
        if ($seat === null && count($room['players']) >= 2) {
            throw new HttpException(403, 'This game is already played by two other accounts');
        }
        if ($seat === null) {
            $room['players'][] = $player;
            $room['white'] = ($this->randomInt)(0, 1) === 1 ? 1 : 0;
            $room['game'] = ChessGame::start();
            $clock = $room['clock'] ?? null;
            $room['clock'] = $clock === null ? null : ChessClock::start($clock, ($this->nowMs)());
        } else {
            $room['players'][$seat] = $player;
        }

        return [$room, null];
    }

    private function mark(string $name): void
    {
        if (file_put_contents($this->path($name) . '.version', bin2hex(random_bytes(8)), LOCK_EX) === false) {
            // The waiting page still finds out, at its next look every two seconds.
            error_log('[chess] could not mark a change of room ' . hash('sha256', $name));
        }
    }

    private function path(string $name): string
    {
        return $this->dir . '/' . hash('sha256', $name) . '.json';
    }

    /**
     * The game as one player sees it, with the moves that player may make now (so the page needs no rules of its own).
     *
     * @param Room $room
     * @return array<string, mixed>
     */
    private function view(array $room, int $userId): array
    {
        $seat = self::requireSeat($room, $userId);
        $now = ($this->now)();
        $paused = $this->paused($room, $seat);
        $game = $room['game'];
        $colour = $game === null ? null : self::colour($room, $seat);
        $clock = $room['clock'] ?? null;

        return [
            'you' => $seat,
            'colour' => $colour,
            'players' => array_map(fn (array $player, int $index): array => ['name' => $player['name'], 'online' => $now - $player['seen'] <= self::ONLINE_SEC, 'colour' => $game === null ? null : self::colour($room, $index)], $room['players'], array_keys($room['players'])),
            'paused' => $paused,
            'game' => $game === null ? null : [
                'board' => $game['board'],
                'turn' => $game['turn'],
                'san' => $game['san'],
                'last' => $game['last'] === null ? null : array_map(ChessGame::name(...), $game['last']),
                'check' => ChessGame::inCheck($game),
                'captured' => $game['captured'],
                'status' => $game['status'],
                'winner' => $game['winner'],
                'offer' => $game['offer'],
                'moves' => $paused || $game['turn'] !== $colour || ($clock !== null && $clock['running'] !== $colour) ? [] : ChessGame::moves($game),
            ],
            // The times as the server has them now; the page counts down from them until the next answer.
            'clock' => $clock === null ? null : [
                'base' => $clock['base'],
                'inc' => $clock['inc'],
                'left' => ChessClock::left($clock, ($this->nowMs)()),
                'running' => $clock['running'],
                'press' => $game !== null && $game['status'] === 'play' && $clock['running'] === $colour && $game['turn'] !== $colour,
            ],
        ];
    }

    /**
     * @param Room $room
     * @return 'w'|'b'
     */
    private static function colour(array $room, int $seat): string
    {
        return $seat === $room['white'] ? 'w' : 'b';
    }

    /**
     * A started game waits while the other player is away.
     *
     * @param Room $room
     */
    private function paused(array $room, int $seat): bool
    {
        $other = $room['players'][1 - $seat] ?? null;

        // On a clock nobody waits: the absent player's time runs.
        return ($room['clock'] ?? null) === null && $other !== null && ($this->now)() - $other['seen'] > self::ONLINE_SEC;
    }

    /**
     * The room with the sign of life of one player.
     *
     * @param Room $room
     * @return Room
     */
    private function seen(array $room, int $seat): array
    {
        $players = $room['players'];
        $players[$seat] = [...$players[$seat], 'seen' => ($this->now)()];
        $room['players'] = $players;

        return $room;
    }

    /** @param Room $room */
    private static function seat(array $room, int $userId): ?int
    {
        foreach ($room['players'] as $seat => $player) {
            if ($player['id'] === $userId) {
                return $seat;
            }
        }

        return null;
    }

    /**
     * @param ?Room $room
     * @phpstan-assert Room $room
     */
    private static function requireSeat(?array $room, int $userId): int
    {
        return ($room === null ? null : self::seat($room, $userId)) ?? throw new HttpException(403, 'You are not a player of this room');
    }

    /**
     * Reads the room under an exclusive lock, applies $change and writes it back.
     *
     * @template T
     * @param Closure(?Room): array{0: Room, 1: T} $change
     * @return array{0: Room, 1: T}
     */
    private function change(string $name, bool $create, Closure $change): array
    {
        $path = $this->path($name);
        if (!$create && !is_file($path)) {
            throw new HttpException(404, 'Room not found');
        }
        if (!is_dir($this->dir) && !mkdir($this->dir, 0700, true) && !is_dir($this->dir)) {
            throw new RuntimeException('Could not create the chess storage directory');
        }
        // c+: create when missing, never truncate before the lock is held.
        $file = fopen($path, $create ? 'c+' : 'r+');
        if ($file === false || !flock($file, LOCK_EX)) {
            throw new RuntimeException('Could not open and lock the chess room file');
        }
        try {
            $json = (string) stream_get_contents($file);
            $room = $json === '' ? null : json_decode($json, true, 16, JSON_THROW_ON_ERROR);
            if (!is_array($room) || ($room['format'] ?? 0) !== self::FORMAT) {
                $room = null;
            }
            /** @var ?Room $room written by this method */
            $result = $change($room);
            $json = json_encode($result[0], JSON_THROW_ON_ERROR);
            if (!rewind($file) || !ftruncate($file, 0) || fwrite($file, $json) !== strlen($json) || !fflush($file)) {
                throw new RuntimeException('Could not write the chess room file');
            }
            // The modification time follows the injected clock, so removeDeadFiles() and the tests agree on "now".
            touch($path, ($this->now)());

            return $result;
        } finally {
            flock($file, LOCK_UN);
            fclose($file);
        }
    }

    /** Deletes the files of rooms nobody looked at for a day and refuses a new room when too many are left. */
    private function removeDeadFiles(): void
    {
        $files = glob($this->dir . '/*.json') ?: [];
        $alive = 0;
        foreach ($files as $file) {
            if ((int) filemtime($file) >= ($this->now)() - self::DEAD_FILE_AGE_SEC) {
                $alive++;
            } elseif (!unlink($file) || (is_file("$file.version") && !unlink("$file.version"))) {
                error_log("[chess] could not delete the dead room file $file");
            }
        }
        if ($alive >= self::MAX_ROOMS) {
            throw new HttpException(503, 'Too many rooms are open right now, try again later');
        }
    }
}
