<?php

declare(strict_types=1);

namespace BlazingSun\Api\Chess;

use BlazingSun\Api\Http\HttpException;

/**
 * The rules of chess for two players. A game is plain data; every function returns the changed game.
 *
 * The board is a string of 64 characters, a1 first, then b1 … h1, a2 … h8: a white piece is a capital letter
 * (PNBRQK), a black one a small letter, an empty square a dot. A move is written as in UCI: from, to and the piece a
 * pawn promotes to ('e2e4', 'e7e8q'); castling is the king's move ('e1g1').
 *
 * `castling`: the rights left ('KQkq', '' for none). `ep`: the square a pawn may take en passant, after a double
 * step. `halfmove`: moves since the last capture or pawn move (the fifty-move rule). `history`: the positions since
 * then, to count repetitions. `san`: the moves in algebraic notation. `last`: the squares of the last move.
 * `captured`: the pieces taken, in order. `status`: 'play' while the game goes on, else how it ended (checkmate,
 * stalemate, resign, agreement, fifty, repetition, material); `winner`: 'w', 'b' or null (a draw, or not over).
 * `offer`: the colour that offers a draw.
 *
 * The fifty-move rule and threefold repetition end the game by themselves (nobody has to claim them).
 *
 * @phpstan-type Colour 'w'|'b'
 * @phpstan-type Game array{board: string, turn: Colour, castling: string, ep: ?int, halfmove: int, fullmove: int, history: list<string>, san: list<string>, last: ?array{0: int, 1: int}, captured: string, status: string, winner: ?Colour, offer: ?Colour}
 * @phpstan-type Move array{0: int, 1: int, 2: string}
 */
final class ChessGame
{
    public const string START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

    private const string EMPTY = '.';

    private const array KNIGHT = [[1, 2], [2, 1], [2, -1], [1, -2], [-1, -2], [-2, -1], [-2, 1], [-1, 2]];
    private const array KING = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]];
    private const array ROOK = [[1, 0], [0, 1], [-1, 0], [0, -1]];
    private const array BISHOP = [[1, 1], [-1, 1], [-1, -1], [1, -1]];
    private const array QUEEN = [[1, 0], [0, 1], [-1, 0], [0, -1], [1, 1], [-1, 1], [-1, -1], [1, -1]];

    /** The castling rights a move from or to a square ends. */
    private const array RIGHTS = [0 => 'Q', 4 => 'KQ', 7 => 'K', 56 => 'q', 60 => 'kq', 63 => 'k'];

    private const array PROMOTIONS = ['q', 'r', 'b', 'n'];

    /** 50 moves of each player. */
    private const int FIFTY_MOVES = 100;

    /** @return Game */
    public static function start(): array
    {
        return self::fromFen(self::START);
    }

    /**
     * A game from a position in Forsyth–Edwards notation.
     *
     * @return Game
     */
    public static function fromFen(string $fen): array
    {
        $fields = explode(' ', trim($fen));
        $rows = explode('/', $fields[0]);
        if (count($fields) !== 6 || count($rows) !== 8 || !in_array($fields[1], ['w', 'b'], true)) {
            throw new HttpException(422, 'Invalid position');
        }
        $board = '';
        foreach (array_reverse($rows) as $row) {
            $board .= preg_replace_callback('/[1-8]/', static fn (array $digits): string => str_repeat(self::EMPTY, (int) $digits[0]), $row);
        }
        if (strlen($board) !== 64 || preg_match('/^[.pnbrqkPNBRQK]+$/', $board) !== 1) {
            throw new HttpException(422, 'Invalid position');
        }
        $game = ['board' => $board, 'turn' => $fields[1], 'castling' => $fields[2] === '-' ? '' : $fields[2], 'ep' => $fields[3] === '-' ? null : self::square($fields[3]), 'halfmove' => (int) $fields[4], 'fullmove' => (int) $fields[5], 'history' => [], 'san' => [], 'last' => null, 'captured' => '', 'status' => 'play', 'winner' => null, 'offer' => null];
        $game['history'] = [self::key($game, self::legal($game))];

        return $game;
    }

    /**
     * The legal moves of the player on turn (none once the game is over).
     *
     * @param Game $game
     * @return list<string>
     */
    public static function moves(array $game): array
    {
        return $game['status'] === 'play' ? array_map(self::uci(...), self::legal($game)) : [];
    }

    /**
     * The position after a legal move, without the game's bookkeeping (notation, repetitions, the end).
     *
     * @param Game $game
     * @return Game
     */
    public static function after(array $game, string $uci): array
    {
        return self::apply($game, self::find($game, $uci));
    }

    /**
     * The player $colour makes a move.
     *
     * @param Game $game
     * @param 'w'|'b' $colour
     * @return Game
     */
    public static function play(array $game, string $colour, string $uci): array
    {
        self::requirePlay($game);
        if ($game['turn'] !== $colour) {
            throw new HttpException(409, 'It is not your turn');
        }
        $legal = self::legal($game);
        $move = self::find($game, $uci, $legal);
        $san = self::san($game, $move, $legal);
        $next = self::apply($game, $move);
        $replies = self::legal($next);
        $next['history'] = [...($next['halfmove'] === 0 ? [] : $game['history']), self::key($next, $replies)];
        if ($game['offer'] !== null && $game['offer'] !== $colour) {
            // Moving instead of answering declines the other player's offer.
            $next['offer'] = null;
        }
        $next = self::ended($next, $replies !== []);
        $next['san'] = [...$game['san'], $san . ($next['status'] === 'checkmate' ? '#' : (self::inCheck($next) ? '+' : ''))];

        return $next;
    }

    /**
     * @param Game $game
     * @param 'w'|'b' $colour
     * @return Game
     */
    public static function resign(array $game, string $colour): array
    {
        self::requirePlay($game);

        return [...$game, 'status' => 'resign', 'winner' => self::other($colour), 'offer' => null];
    }

    /**
     * $colour's time is used up (ChessClock): it loses, unless the other side has nothing left to mate with (a king
     * alone, or with one bishop or knight), which is a draw.
     *
     * @param Game $game
     * @param 'w'|'b' $colour
     * @return Game
     */
    public static function flagged(array $game, string $colour): array
    {
        self::requirePlay($game);
        $other = self::other($colour);
        $pieces = preg_replace($other === 'w' ? '/[^PNBRQ]/' : '/[^pnbrq]/', '', $game['board']) ?? '';
        $canMate = strlen($pieces) > 1 || preg_match('/[pPrRqQ]/', $pieces) === 1;

        return [...$game, 'status' => 'time', 'winner' => $canMate ? $other : null, 'offer' => null];
    }

    /**
     * Offers a draw; when the other player already offered one, accepts it.
     *
     * @param Game $game
     * @param 'w'|'b' $colour
     * @return Game
     */
    public static function offerDraw(array $game, string $colour): array
    {
        self::requirePlay($game);
        if ($game['offer'] === self::other($colour)) {
            return self::acceptDraw($game, $colour);
        }

        return [...$game, 'offer' => $colour];
    }

    /**
     * @param Game $game
     * @param 'w'|'b' $colour
     * @return Game
     */
    public static function acceptDraw(array $game, string $colour): array
    {
        self::requireOffer($game, $colour);

        return [...$game, 'status' => 'agreement', 'winner' => null, 'offer' => null];
    }

    /**
     * @param Game $game
     * @param 'w'|'b' $colour
     * @return Game
     */
    public static function declineDraw(array $game, string $colour): array
    {
        self::requireOffer($game, $colour);

        return [...$game, 'offer' => null];
    }

    /**
     * Whether the king of the player on turn is attacked.
     *
     * @param Game $game
     */
    public static function inCheck(array $game): bool
    {
        return self::kingAttacked($game['board'], $game['turn']);
    }

    /** 'a1' => 0 … 'h8' => 63. */
    public static function square(string $name): int
    {
        if (preg_match('/^[a-h][1-8]$/', $name) !== 1) {
            throw new HttpException(422, 'Invalid square');
        }

        return (ord($name[0]) - 97) + 8 * ((int) $name[1] - 1);
    }

    /** 0 => 'a1' … 63 => 'h8'. */
    public static function name(int $square): string
    {
        assert($square >= 0 && $square < 64);

        return chr(97 + $square % 8) . (intdiv($square, 8) + 1);
    }

    /** @param Game $game */
    private static function requirePlay(array $game): void
    {
        if ($game['status'] !== 'play') {
            throw new HttpException(409, 'The game is over');
        }
    }

    /** @param Game $game */
    private static function requireOffer(array $game, string $colour): void
    {
        self::requirePlay($game);
        if ($game['offer'] !== self::other($colour)) {
            throw new HttpException(409, 'No draw was offered to you');
        }
    }

    /** @return 'w'|'b' */
    private static function other(string $colour): string
    {
        return $colour === 'w' ? 'b' : 'w';
    }

    /**
     * The legal move written $uci.
     *
     * @param Game $game
     * @param ?list<Move> $legal
     * @return Move
     */
    private static function find(array $game, string $uci, ?array $legal = null): array
    {
        foreach ($legal ?? self::legal($game) as $move) {
            if (self::uci($move) === $uci) {
                return $move;
            }
        }

        throw new HttpException(422, 'That move is not allowed');
    }

    /** @param Move $move */
    private static function uci(array $move): string
    {
        return self::name($move[0]) . self::name($move[1]) . $move[2];
    }

    /**
     * How the game stands after a move: over (and how), or still played.
     *
     * @param Game $game
     * @return Game
     */
    private static function ended(array $game, bool $canMove): array
    {
        $key = $game['history'][count($game['history']) - 1];
        $status = match (true) {
            !$canMove => self::inCheck($game) ? 'checkmate' : 'stalemate',
            self::insufficient($game['board']) => 'material',
            count(array_keys($game['history'], $key, true)) >= 3 => 'repetition',
            $game['halfmove'] >= self::FIFTY_MOVES => 'fifty',
            default => 'play',
        };
        $winner = $status === 'checkmate' ? self::other($game['turn']) : null;

        return [...$game, 'status' => $status, 'winner' => $winner, 'offer' => $status === 'play' ? $game['offer'] : null];
    }

    /**
     * Neither side can mate: kings alone, or with one minor piece, or with bishops all on squares of one colour.
     */
    private static function insufficient(string $board): bool
    {
        if (preg_match('/[pPrRqQ]/', $board) === 1) {
            return false;
        }
        $minors = preg_match_all('/[nNbB]/', $board, $found, PREG_OFFSET_CAPTURE);
        if ($minors <= 1) {
            return true;
        }
        $shades = [];
        foreach ($found[0] as [$piece, $square]) {
            if (strtolower($piece) === 'n') {
                return false;
            }
            $shades[(intdiv($square, 8) + $square % 8) % 2] = true;
        }

        return count($shades) === 1;
    }

    /**
     * What makes a position the same one again: the pieces, who moves, the castling rights and an en passant capture
     * that can be made.
     *
     * @param Game $game
     * @param list<Move> $legal
     */
    private static function key(array $game, array $legal): string
    {
        $ep = '';
        foreach ($legal as $move) {
            if ($move[1] === $game['ep'] && strtolower($game['board'][$move[0]]) === 'p') {
                $ep = (string) $game['ep'];
            }
        }

        return $game['board'] . $game['turn'] . $game['castling'] . $ep;
    }

    /**
     * The move in standard algebraic notation, without the sign of check.
     *
     * @param Game $game
     * @param Move $move
     * @param list<Move> $legal
     */
    private static function san(array $game, array $move, array $legal): string
    {
        [$from, $to, $promotion] = $move;
        $piece = strtoupper($game['board'][$from]);
        $takes = $game['board'][$to] !== self::EMPTY || ($piece === 'P' && $to === $game['ep']);
        if ($piece === 'K' && abs($to - $from) === 2) {
            return $to > $from ? 'O-O' : 'O-O-O';
        }
        if ($piece === 'P') {
            return ($takes ? self::name($from)[0] . 'x' : '') . self::name($to) . ($promotion === '' ? '' : '=' . strtoupper($promotion));
        }

        return $piece . self::disambiguation($game['board'], $move, $legal) . ($takes ? 'x' : '') . self::name($to);
    }

    /**
     * The file, rank or square of the moving piece, when another piece of its kind could go to the same square.
     *
     * @param Move $move
     * @param list<Move> $legal
     */
    private static function disambiguation(string $board, array $move, array $legal): string
    {
        [$from, $to] = $move;
        $rivals = array_filter($legal, static fn (array $other): bool => $other[1] === $to && $other[0] !== $from && $board[$other[0]] === $board[$from]);
        if ($rivals === []) {
            return '';
        }
        $name = self::name($from);
        if (array_filter($rivals, static fn (array $other): bool => $other[0] % 8 === $from % 8) === []) {
            return $name[0];
        }
        if (array_filter($rivals, static fn (array $other): bool => intdiv($other[0], 8) === intdiv($from, 8)) === []) {
            return $name[1];
        }

        return $name;
    }

    /**
     * The moves that do not leave the mover's king attacked.
     *
     * @param Game $game
     * @return list<Move>
     */
    private static function legal(array $game): array
    {
        return array_values(array_filter(self::pseudo($game), static fn (array $move): bool => !self::kingAttacked(self::apply($game, $move)['board'], $game['turn'])));
    }

    /**
     * Every move the pieces of the player on turn can make, whether or not it leaves their king attacked.
     *
     * @param Game $game
     * @return list<Move>
     */
    private static function pseudo(array $game): array
    {
        $moves = [];
        for ($square = 0; $square < 64; $square++) {
            $piece = $game['board'][$square];
            if ($piece !== self::EMPTY && self::colour($piece) === $game['turn']) {
                array_push($moves, ...self::pieceMoves($game, $square, strtolower($piece)));
            }
        }

        return $moves;
    }

    /**
     * @param Game $game
     * @return list<Move>
     */
    private static function pieceMoves(array $game, int $square, string $kind): array
    {
        return match ($kind) {
            'p' => self::pawnMoves($game, $square),
            'n' => self::steps($game, $square, self::KNIGHT),
            'b' => self::slides($game, $square, self::BISHOP),
            'r' => self::slides($game, $square, self::ROOK),
            'q' => self::slides($game, $square, self::QUEEN),
            default => [...self::steps($game, $square, self::KING), ...self::castles($game, $square)],
        };
    }

    /** @return 'w'|'b' */
    private static function colour(string $piece): string
    {
        return ctype_upper($piece) ? 'w' : 'b';
    }

    /** The square one step ($file, $rank) from $square, or null off the board. */
    private static function step(int $square, int $file, int $rank): ?int
    {
        $toFile = $square % 8 + $file;
        $toRank = intdiv($square, 8) + $rank;

        return $toFile >= 0 && $toFile < 8 && $toRank >= 0 && $toRank < 8 ? $toRank * 8 + $toFile : null;
    }

    /** Whether the player $colour may end a move on $square: it is empty or holds a piece of the other player. */
    private static function open(string $board, int $square, string $colour): bool
    {
        return $board[$square] === self::EMPTY || self::colour($board[$square]) !== $colour;
    }

    /**
     * @param Game $game
     * @param list<array{0: int, 1: int}> $offsets
     * @return list<Move>
     */
    private static function steps(array $game, int $from, array $offsets): array
    {
        $moves = [];
        foreach ($offsets as [$file, $rank]) {
            $to = self::step($from, $file, $rank);
            if ($to !== null && self::open($game['board'], $to, $game['turn'])) {
                $moves[] = [$from, $to, ''];
            }
        }

        return $moves;
    }

    /**
     * @param Game $game
     * @param list<array{0: int, 1: int}> $directions
     * @return list<Move>
     */
    private static function slides(array $game, int $from, array $directions): array
    {
        $moves = [];
        foreach ($directions as [$file, $rank]) {
            $to = $from;
            for ($distance = 0; $distance < 7; $distance++) {
                $to = self::step($to, $file, $rank);
                if ($to === null || !self::open($game['board'], $to, $game['turn'])) {
                    break;
                }
                $moves[] = [$from, $to, ''];
                if ($game['board'][$to] !== self::EMPTY) {
                    break;
                }
            }
        }

        return $moves;
    }

    /**
     * @param Game $game
     * @return list<Move>
     */
    private static function pawnMoves(array $game, int $from): array
    {
        $board = $game['board'];
        $forward = $game['turn'] === 'w' ? 1 : -1;
        $targets = [];
        $one = self::step($from, 0, $forward);
        if ($one !== null && $board[$one] === self::EMPTY) {
            $targets[] = $one;
            $two = self::step($one, 0, $forward);
            $home = $game['turn'] === 'w' ? 1 : 6;
            if (intdiv($from, 8) === $home && $two !== null && $board[$two] === self::EMPTY) {
                $targets[] = $two;
            }
        }
        foreach ([-1, 1] as $side) {
            $to = self::step($from, $side, $forward);
            if ($to !== null && ($to === $game['ep'] || ($board[$to] !== self::EMPTY && self::colour($board[$to]) !== $game['turn']))) {
                $targets[] = $to;
            }
        }
        $moves = [];
        foreach ($targets as $to) {
            $last = intdiv($to, 8) === ($forward === 1 ? 7 : 0);
            foreach ($last ? self::PROMOTIONS : [''] as $promotion) {
                $moves[] = [$from, $to, $promotion];
            }
        }

        return $moves;
    }

    /**
     * Castling: the right is left, the squares between king and rook are empty, and the king is not attacked on its
     * square nor on those it crosses (where it lands is checked with every move).
     *
     * @param Game $game
     * @return list<Move>
     */
    private static function castles(array $game, int $from): array
    {
        $white = $game['turn'] === 'w';
        $home = $white ? 4 : 60;
        if ($from !== $home || self::kingAttacked($game['board'], $game['turn'])) {
            return [];
        }
        $moves = [];
        // right => [rook's square, squares that must be empty, the square the king crosses]
        $sides = [$white ? 'K' : 'k' => [$home + 3, [$home + 1, $home + 2], $home + 1], $white ? 'Q' : 'q' => [$home - 4, [$home - 1, $home - 2, $home - 3], $home - 1]];
        foreach ($sides as $right => [$rook, $between, $crossed]) {
            $free = array_filter($between, static fn (int $square): bool => $game['board'][$square] !== self::EMPTY) === [];
            if (str_contains($game['castling'], (string) $right) && $game['board'][$rook] === ($white ? 'R' : 'r') && $free && !self::attacked($game['board'], $crossed, self::other($game['turn']))) {
                $moves[] = [$from, $crossed + ($crossed - $from), ''];
            }
        }

        return $moves;
    }

    private static function kingAttacked(string $board, string $colour): bool
    {
        $king = strpos($board, $colour === 'w' ? 'K' : 'k');

        return $king !== false && self::attacked($board, $king, self::other($colour));
    }

    /** Whether a piece of the player $by attacks $square. */
    private static function attacked(string $board, int $square, string $by): bool
    {
        $own = static fn (string $kind): string => $by === 'w' ? strtoupper($kind) : $kind;
        $pawnRank = $by === 'w' ? -1 : 1;
        foreach ([[-1, $pawnRank, 'p'], [1, $pawnRank, 'p']] as [$file, $rank, $kind]) {
            $from = self::step($square, $file, $rank);
            if ($from !== null && $board[$from] === $own($kind)) {
                return true;
            }
        }

        return self::stepAttack($board, $square, self::KNIGHT, $own('n'))
            || self::stepAttack($board, $square, self::KING, $own('k'))
            || self::rayAttack($board, $square, self::ROOK, [$own('r'), $own('q')])
            || self::rayAttack($board, $square, self::BISHOP, [$own('b'), $own('q')]);
    }

    /** @param list<array{0: int, 1: int}> $offsets */
    private static function stepAttack(string $board, int $square, array $offsets, string $piece): bool
    {
        foreach ($offsets as [$file, $rank]) {
            $from = self::step($square, $file, $rank);
            if ($from !== null && $board[$from] === $piece) {
                return true;
            }
        }

        return false;
    }

    /**
     * @param list<array{0: int, 1: int}> $directions
     * @param list<string> $pieces
     */
    private static function rayAttack(string $board, int $square, array $directions, array $pieces): bool
    {
        foreach ($directions as [$file, $rank]) {
            $from = $square;
            for ($distance = 0; $distance < 7; $distance++) {
                $from = self::step($from, $file, $rank);
                if ($from === null) {
                    break;
                }
                if ($board[$from] !== self::EMPTY) {
                    if (in_array($board[$from], $pieces, true)) {
                        return true;
                    }
                    break;
                }
            }
        }

        return false;
    }

    /**
     * The position after a move: pieces, captures, castling rights, en passant square, counters and turn.
     *
     * @param Game $game
     * @param Move $move
     * @return Game
     */
    private static function apply(array $game, array $move): array
    {
        [$from, $to, $promotion] = $move;
        $board = $game['board'];
        $piece = $board[$from];
        $kind = strtolower($piece);
        $taken = $board[$to];
        if ($kind === 'p' && $to === $game['ep'] && $taken === self::EMPTY) {
            $behind = $to + ($game['turn'] === 'w' ? -8 : 8);
            $taken = $board[$behind];
            $board[$behind] = self::EMPTY;
        }
        $board[$to] = $promotion === '' ? $piece : ($game['turn'] === 'w' ? strtoupper($promotion) : $promotion);
        $board[$from] = self::EMPTY;
        if ($kind === 'k' && abs($to - $from) === 2) {
            [$rookFrom, $rookTo] = $to > $from ? [$from + 3, $from + 1] : [$from - 4, $from - 1];
            $board[$rookTo] = $board[$rookFrom];
            $board[$rookFrom] = self::EMPTY;
        }
        $lost = str_split((self::RIGHTS[$from] ?? '') . (self::RIGHTS[$to] ?? ''));

        return [
            ...$game,
            'board' => $board,
            'turn' => self::other($game['turn']),
            'castling' => str_replace($lost, '', $game['castling']),
            'ep' => $kind === 'p' && abs($to - $from) === 16 ? intdiv($from + $to, 2) : null,
            'halfmove' => $kind === 'p' || $taken !== self::EMPTY ? 0 : $game['halfmove'] + 1,
            'fullmove' => $game['fullmove'] + ($game['turn'] === 'b' ? 1 : 0),
            'last' => [$from, $to],
            'captured' => $game['captured'] . ($taken === self::EMPTY ? '' : $taken),
        ];
    }
}
