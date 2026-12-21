<?php

declare(strict_types=1);

namespace BlazingSun\Api\Dominoes;

use BlazingSun\Api\Http\HttpException;
use Closure;
use RuntimeException;

/**
 * The rooms of the dominoes game: a name, a password, two accounts and their game. One JSON file per room, changed
 * under an exclusive lock (like the chat rooms). The first two accounts that know the password are the players;
 * from then on only those two get in, so a player who lost the connection can come back and nobody else can.
 * While one of them is away the game waits.
 *
 * A game is a row of rounds: whoever loses a round counts the dominoes left in their hand, and the first player to
 * reach the room's target (101 unless the creator chose otherwise) loses the game.
 *
 * @phpstan-import-type Round from DominoGame
 * @phpstan-type Room array{format: int, password: string, size: int, players: list<array{id: int, name: string, seen: int}>, target: int, points: array{0: int, 1: int}, round: ?Round, fails: int, failsAt: int}
 */
final readonly class DominoRooms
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
    private const int FORMAT = 4;

    /**
     * The domino tables of the Roulette Room's game room: one fixed room each, 'hall:<index>' (a free name never has
     * a colon). Whoever sits down first sets its password and set; a game whose players were both silent for
     * HALL_FREE_SEC leaves the table free for a new one.
     */
    public const int HALL_TABLES = 4;
    private const int HALL_FREE_SEC = 60;

    public const int DEFAULT_TARGET = 101;
    private const int MIN_TARGET = 20;
    private const int MAX_TARGET = 1000;

    /**
     * @param Closure(): int $now
     * @param Closure(int, int): int $randomInt
     */
    public function __construct(private string $dir, private Closure $now, private Closure $randomInt)
    {
    }

    /**
     * Creates the room ($size: the highest double of its set; $target: the points that lose the game) or joins it
     * ($size null); returns the player's view.
     *
     * @return array<string, mixed>
     */
    public function enter(string $name, string $password, ?int $size, int $userId, string $username, int $target = self::DEFAULT_TARGET): array
    {
        if ($size !== null) {
            if ($size < DominoGame::MIN_SIZE || $size > DominoGame::MAX_SIZE) {
                throw new HttpException(422, 'Invalid set of dominoes');
            }
            if ($target < self::MIN_TARGET || $target > self::MAX_TARGET) {
                throw new HttpException(422, sprintf('A game is played to %d–%d points', self::MIN_TARGET, self::MAX_TARGET));
            }
            if ($this->isHall($name)) {
                $this->requireNoOtherHallTable($name, $userId);
            }
            $this->removeDeadFiles();
        }

        [$room, $error] = $this->change($name, $size !== null, function (?array $room) use ($name, $password, $size, $userId, $username, $target): array {
            $now = ($this->now)();
            $player = ['id' => $userId, 'name' => $username, 'seen' => $now];
            if ($size !== null) {
                if ($room !== null && !($this->isHall($name) && $this->idle($room))) {
                    throw new HttpException(409, 'A room with this name already exists');
                }

                return [['format' => self::FORMAT, 'password' => password_hash($password, PASSWORD_DEFAULT), 'size' => $size, 'players' => [$player], 'target' => $target, 'points' => [0, 0], 'round' => null, 'fails' => 0, 'failsAt' => 0], null];
            }
            if ($room === null) {
                throw new HttpException(404, 'Room not found');
            }
            $seat = self::seat($room, $userId);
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
                $room['round'] = DominoGame::deal($room['size'], null, $this->randomInt);
            } else {
                $room['players'][$seat] = $player;
            }

            return [$room, null];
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

            return [$this->seen($room, $seat), null];
        });

        return $this->view($room, $userId);
    }

    /**
     * One action of a player: 'play' a tile on the table (see DominoGame::play), 'draw' (buy) one, or deal
     * the 'next' round (after a lost game: the first round of a new one).
     *
     * @param array{0: int, 1: int} $tile
     * @param array{0: int, 1: int, 2: int} $place x, y and direction of the played tile
     * @return array<string, mixed>
     */
    public function act(string $name, int $userId, string $action, array $tile = [0, 0], array $place = [0, 0, 0]): array
    {
        [$room] = $this->change($name, false, function (?array $room) use ($userId, $action, $tile, $place): array {
            $seat = self::requireSeat($room, $userId);
            $room = $this->seen($room, $seat);
            $round = $room['round'];
            if ($round === null || $this->paused($room, $seat)) {
                throw new HttpException(409, 'The game waits for the other player');
            }
            $wasOver = $round['winner'] !== null;
            if ($action === 'next') {
                if (!$wasOver) {
                    throw new HttpException(409, 'This round is not over yet');
                }
                $loser = $round['winner'] === DominoGame::DRAW ? DominoGame::DRAW : 1 - (int) $round['winner'];
                if (self::gameLoser($room) !== null) {
                    $room['points'] = [0, 0];
                    $loser = null;
                }
                $round = DominoGame::deal($room['size'], $loser, $this->randomInt);
            } else {
                $round = match ($action) {
                    'play' => DominoGame::play($round, $seat, $tile, ...$place),
                    'draw' => DominoGame::draw($round, $seat),
                    default => throw new HttpException(422, 'Invalid action'),
                };
            }
            $winner = $round['winner'];
            if (!$wasOver && ($winner === 0 || $winner === 1)) {
                // The loser of the round counts what is left in their hand.
                $room['points'][1 - $winner] += DominoGame::points($round['hands'][1 - $winner]);
            }
            $room['round'] = $round;

            return [$room, null];
        });
        $this->mark($name);

        return $this->view($room, $userId);
    }

    /** The room of the hall's domino table $index (0 to HALL_TABLES - 1). */
    public static function hallRoom(int $index): string
    {
        if ($index < 0 || $index >= self::HALL_TABLES) {
            throw new HttpException(422, 'There is no such table');
        }

        return "hall:$index";
    }

    /**
     * What everybody in the hall sees of each domino table: null while it is free, else its players' names, the
     * score and the dominoes on the table, but of the hands and the pile only how many (nobody watching sees a hand).
     *
     * @return list<?array<string, mixed>>
     */
    public function tables(): array
    {
        $tables = [];
        for ($index = 0; $index < self::HALL_TABLES; $index++) {
            $room = $this->read(self::hallRoom($index));
            $round = $room['round'] ?? null;
            $tables[] = $room === null || $this->idle($room) ? null : [
                'size' => $room['size'],
                'players' => array_column($room['players'], 'name'),
                'points' => $room['points'],
                'target' => $room['target'],
                'round' => $round === null ? null : [
                    'table' => $round['table'],
                    'hands' => [count($round['hands'][0]), count($round['hands'][1])],
                    'pile' => count($round['pile']),
                    'turn' => $round['turn'],
                    'winner' => $round['winner'],
                ],
            ];
        }

        return $tables;
    }

    private function isHall(string $name): bool
    {
        return str_starts_with($name, 'hall:');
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
                throw new RuntimeException('Could not lock the dominoes room file for reading');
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
     * Changes whenever a player did something in the room (joined, played, bought, dealt): whoever waits for the
     * other player compares it instead of reading the whole game. '' while nothing was done yet.
     */
    public function version(string $name): string
    {
        $file = $this->path($name) . '.version';

        return is_file($file) ? (string) file_get_contents($file) : '';
    }

    private function mark(string $name): void
    {
        if (file_put_contents($this->path($name) . '.version', bin2hex(random_bytes(8)), LOCK_EX) === false) {
            // The waiting page still finds out, at its next look every two seconds.
            error_log('[dominoes] could not mark a change of room ' . hash('sha256', $name));
        }
    }

    private function path(string $name): string
    {
        return $this->dir . '/' . hash('sha256', $name) . '.json';
    }

    /**
     * What one player may know: their own tiles, and of the other player's only how many (until the round is over).
     *
     * @param Room $room
     * @return array<string, mixed>
     */
    private function view(array $room, int $userId): array
    {
        $seat = self::requireSeat($room, $userId);
        $now = ($this->now)();
        $paused = $this->paused($room, $seat);
        $round = $room['round'];
        $moves = $round === null || $paused ? [] : DominoGame::moves($round, $seat);
        $canDraw = $round !== null && !$paused && DominoGame::canDraw($round, $seat);

        return [
            'size' => $room['size'],
            'you' => $seat,
            'players' => array_map(static fn (array $player): array => ['name' => $player['name'], 'online' => $now - $player['seen'] <= self::ONLINE_SEC], $room['players']),
            'points' => $room['points'],
            'target' => $room['target'],
            'loser' => self::gameLoser($room),
            'paused' => $paused,
            'round' => $round === null ? null : [
                'hand' => $round['hands'][$seat],
                'opponent' => count($round['hands'][1 - $seat]),
                'opponentHand' => $round['winner'] === null ? null : $round['hands'][1 - $seat],
                'pile' => count($round['pile']),
                'table' => $round['table'],
                'ends' => $round['ends'],
                'cols' => $round['cols'],
                'rows' => $round['rows'],
                'turn' => $round['turn'],
                'winner' => $round['winner'],
                'counted' => $round['winner'] === 0 || $round['winner'] === 1 ? DominoGame::points($round['hands'][1 - $round['winner']]) : 0,
                'moves' => $moves,
                'canDraw' => $canDraw,
                'passed' => $round['passed'],
            ],
        ];
    }

    /**
     * A started game waits while the other player is away.
     *
     * @param Room $room
     */
    private function paused(array $room, int $seat): bool
    {
        $other = $room['players'][1 - $seat] ?? null;

        return $other !== null && ($this->now)() - $other['seen'] > self::ONLINE_SEC;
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

    /**
     * Who lost the game: the player whose points reached the target, if any.
     *
     * @param Room $room
     */
    private static function gameLoser(array $room): ?int
    {
        foreach ($room['points'] as $seat => $points) {
            if ($points >= $room['target']) {
                return $seat;
            }
        }

        return null;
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
            throw new RuntimeException('Could not create the dominoes storage directory');
        }
        // c+: create when missing, never truncate before the lock is held.
        $file = fopen($path, $create ? 'c+' : 'r+');
        if ($file === false || !flock($file, LOCK_EX)) {
            throw new RuntimeException('Could not open and lock the dominoes room file');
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
                throw new RuntimeException('Could not write the dominoes room file');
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
                error_log("[dominoes] could not delete the dead room file $file");
            }
        }
        if ($alive >= self::MAX_ROOMS) {
            throw new HttpException(503, 'Too many rooms are open right now, try again later');
        }
    }
}
