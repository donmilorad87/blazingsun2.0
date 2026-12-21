<?php

declare(strict_types=1);

namespace BlazingSun\Api\Tests\Unit;

use BlazingSun\Api\Chess\ChessGame;
use BlazingSun\Api\Http\HttpException;
use PHPUnit\Framework\TestCase;

/** @phpstan-import-type Game from ChessGame */
final class ChessGameTest extends TestCase
{
    private const string KIWIPETE = 'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1';

    /**
     * Counts the positions $depth moves ahead (bounded by $depth).
     *
     * @param Game $game
     */
    private static function perft(array $game, int $depth): int
    {
        $moves = ChessGame::moves($game);
        if ($depth === 1) {
            return count($moves);
        }
        $count = 0;
        foreach ($moves as $move) {
            $count += self::perft(ChessGame::after($game, $move), $depth - 1);
        }

        return $count;
    }

    /**
     * Plays the moves in turn and returns the game.
     *
     * @param Game $game
     * @param list<string> $moves
     * @return Game
     */
    private static function playAll(array $game, array $moves): array
    {
        foreach ($moves as $move) {
            $game = ChessGame::play($game, $game['turn'], $move);
        }

        return $game;
    }

    private function assertFails(int $status, callable $action): void
    {
        try {
            $action();
            self::fail("Expected an HttpException with status $status");
        } catch (HttpException $error) {
            self::assertSame($status, $error->getCode());
        }
    }

    public function testPerftFromTheStartPosition(): void
    {
        $start = ChessGame::start();
        self::assertSame(20, self::perft($start, 1));
        self::assertSame(400, self::perft($start, 2));
        self::assertSame(8902, self::perft($start, 3));
    }

    public function testPerftOnKiwipete(): void
    {
        $game = ChessGame::fromFen(self::KIWIPETE);
        self::assertSame(48, self::perft($game, 1));
        self::assertSame(2039, self::perft($game, 2));
    }

    public function testPerftOnAPositionWithEnPassantPinsAndPromotions(): void
    {
        // "Position 3" and "position 4" of the chessprogramming wiki.
        self::assertSame(191, self::perft(ChessGame::fromFen('8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1'), 2));
        self::assertSame(264, self::perft(ChessGame::fromFen('r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq - 0 1'), 2));
    }

    public function testTheStartPosition(): void
    {
        $game = ChessGame::start();
        self::assertSame('RNBQKBNRPPPPPPPP................................pppppppprnbqkbnr', $game['board']);
        self::assertSame('w', $game['turn']);
        self::assertSame('KQkq', $game['castling']);
        self::assertSame('play', $game['status']);
        self::assertFalse(ChessGame::inCheck($game));
    }

    public function testMovesAreWrittenInAlgebraicNotation(): void
    {
        $game = self::playAll(ChessGame::start(), ['e2e4', 'd7d5', 'e4d5', 'g8f6', 'g1f3', 'f6d5', 'f1c4', 'c8g4', 'e1g1']);
        self::assertSame(['e4', 'd5', 'exd5', 'Nf6', 'Nf3', 'Nxd5', 'Bc4', 'Bg4', 'O-O'], $game['san']);
        self::assertSame('pP', $game['captured']);
        self::assertSame([4, 6], $game['last']);
    }

    public function testAmbiguousMovesNameTheFileOrTheRank(): void
    {
        $game = ChessGame::fromFen('1k6/8/8/8/8/8/4K3/R6R w - - 0 1');
        self::assertSame(['Rad1'], ChessGame::play($game, 'w', 'a1d1')['san']);
        $game = ChessGame::fromFen('7k/8/8/R7/8/8/8/R3K3 w - - 0 1');
        self::assertSame(['R1a3'], ChessGame::play($game, 'w', 'a1a3')['san']);
        $game = ChessGame::fromFen('8/7k/8/8/8/Q7/8/Q1Q1K3 w - - 0 1');
        self::assertSame(['Qa1b2'], ChessGame::play($game, 'w', 'a1b2')['san']);
    }

    public function testOnlyThePlayerOnTurnMovesAndOnlyLegally(): void
    {
        $game = ChessGame::start();
        $this->assertFails(409, fn () => ChessGame::play($game, 'b', 'e7e5'));
        $this->assertFails(422, fn () => ChessGame::play($game, 'w', 'e2e5'));
        $this->assertFails(422, fn () => ChessGame::play($game, 'w', 'nonsense'));
    }

    public function testAPinnedPieceMayNotLeaveTheLineOfThePin(): void
    {
        $game = ChessGame::fromFen('4r1k1/8/8/8/8/8/4N3/4K3 w - - 0 1');
        self::assertSame([], array_values(array_filter(ChessGame::moves($game), static fn (string $move): bool => str_starts_with($move, 'e2'))));
    }

    public function testCheckMustBeAnswered(): void
    {
        $game = ChessGame::fromFen('4k3/8/8/8/8/8/3P1P2/q3KB2 w - - 0 1');
        self::assertTrue(ChessGame::inCheck($game));
        // Only the king may move: the rook on a1 cannot be blocked or taken.
        self::assertSame(['e1e2'], ChessGame::moves($game));
    }

    public function testFoolsMateIsCheckmate(): void
    {
        $game = self::playAll(ChessGame::start(), ['f2f3', 'e7e5', 'g2g4', 'd8h4']);
        self::assertSame('checkmate', $game['status']);
        self::assertSame('b', $game['winner']);
        self::assertSame('Qh4#', $game['san'][3]);
        self::assertSame([], ChessGame::moves($game));
        $this->assertFails(409, fn () => ChessGame::play($game, 'w', 'e2e4'));
    }

    public function testACheckIsMarked(): void
    {
        $game = self::playAll(ChessGame::start(), ['e2e4', 'f7f6', 'd1h5']);
        self::assertSame('Qh5+', $game['san'][2]);
        self::assertTrue(ChessGame::inCheck($game));
        self::assertSame('play', $game['status']);
    }

    public function testStalemateIsADraw(): void
    {
        $game = ChessGame::play(ChessGame::fromFen('7k/8/6QK/8/8/8/8/8 w - - 0 1'), 'w', 'g6f7');
        self::assertSame('stalemate', $game['status']);
        self::assertNull($game['winner']);
    }

    public function testCastlingOnBothSides(): void
    {
        $game = ChessGame::fromFen('r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1');
        self::assertContains('e1g1', ChessGame::moves($game));
        self::assertContains('e1c1', ChessGame::moves($game));
        $short = ChessGame::play($game, 'w', 'e1g1');
        self::assertSame('R....RK.', substr($short['board'], 0, 8));
        self::assertSame('kq', $short['castling']);
        $long = ChessGame::play($short, 'b', 'e8c8');
        self::assertSame('..kr...r', substr($long['board'], 56, 8));
        self::assertSame('O-O-O', $long['san'][1]);
        self::assertSame('', $long['castling']);
    }

    public function testNoCastlingOutOfThroughOrIntoCheckOrPastAPiece(): void
    {
        // Through check: f1 is attacked by the rook on f8; the long side is free.
        $game = ChessGame::fromFen('k4r2/8/8/8/8/8/8/R3K2R w KQ - 0 1');
        self::assertNotContains('e1g1', ChessGame::moves($game));
        self::assertContains('e1c1', ChessGame::moves($game));
        // Into check: g1 is attacked.
        self::assertNotContains('e1g1', ChessGame::moves(ChessGame::fromFen('k5r1/8/8/8/8/8/8/R3K2R w KQ - 0 1')));
        // Out of check.
        $checked = ChessGame::moves(ChessGame::fromFen('k3r3/8/8/8/8/8/8/R3K2R w KQ - 0 1'));
        self::assertNotContains('e1g1', $checked);
        self::assertNotContains('e1c1', $checked);
        // A piece in between, and b1 attacked does not matter for the long side.
        self::assertNotContains('e1c1', ChessGame::moves(ChessGame::fromFen('k7/8/8/8/8/8/8/RN2K2R w KQ - 0 1')));
        self::assertContains('e1c1', ChessGame::moves(ChessGame::fromFen('kr6/8/8/8/8/8/8/R3K2R w KQ - 0 1')));
    }

    public function testCastlingRightsAreLostByMovingOrLosingTheRookOrTheKing(): void
    {
        $game = ChessGame::fromFen('r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1');
        self::assertSame('Kkq', ChessGame::play($game, 'w', 'a1a2')['castling']);
        self::assertSame('kq', ChessGame::play($game, 'w', 'e1e2')['castling']);
        // The rook takes the rook: both lose that side.
        self::assertSame('Qq', ChessGame::play($game, 'w', 'h1h8')['castling']);
        $moved = self::playAll($game, ['h1h2', 'a8a7', 'h2h1', 'a7a8']);
        self::assertNotContains('e1g1', ChessGame::moves($moved));
    }

    public function testEnPassant(): void
    {
        $game = self::playAll(ChessGame::start(), ['e2e4', 'a7a6', 'e4e5', 'd7d5']);
        self::assertContains('e5d6', ChessGame::moves($game));
        $taken = ChessGame::play($game, 'w', 'e5d6');
        self::assertSame('exd6', $taken['san'][4]);
        self::assertSame('.', $taken['board'][35], 'the pawn on d5 is gone');
        self::assertSame('P', $taken['board'][43]);
        self::assertSame('p', $taken['captured']);
        // Only right after the double step.
        $late = self::playAll($game, ['b1c3', 'a6a5']);
        self::assertNotContains('e5d6', ChessGame::moves($late));
    }

    public function testEnPassantThatWouldExposeTheKingIsIllegal(): void
    {
        $game = ChessGame::fromFen('8/8/8/KPp4r/8/8/8/7k w - c6 0 1');
        self::assertNotContains('b5c6', ChessGame::moves($game));
    }

    public function testPromotionToTheChosenPiece(): void
    {
        $game = ChessGame::fromFen('k7/4P3/8/8/8/8/8/4K3 w - - 0 1');
        foreach (['e7e8q', 'e7e8r', 'e7e8b', 'e7e8n'] as $move) {
            self::assertContains($move, ChessGame::moves($game));
        }
        self::assertNotContains('e7e8', ChessGame::moves($game));
        $knight = ChessGame::play($game, 'w', 'e7e8n');
        self::assertSame('N', $knight['board'][60]);
        self::assertSame('e8=N', $knight['san'][0]);
        self::assertSame('e8=Q+', ChessGame::play($game, 'w', 'e7e8q')['san'][0]);
    }

    public function testTheFiftyMoveRule(): void
    {
        $game = ChessGame::fromFen('k7/8/8/8/8/8/8/K6R w - - 99 80');
        self::assertSame('fifty', ChessGame::play($game, 'w', 'h1h2')['status']);
        // A pawn move or a capture starts the count again.
        self::assertSame(0, ChessGame::play(ChessGame::fromFen('k7/8/8/8/8/8/P7/K7 w - - 99 80'), 'w', 'a2a3')['halfmove']);
    }

    public function testCheckmateOnTheHundredthHalfMoveIsCheckmate(): void
    {
        $game = ChessGame::play(ChessGame::fromFen('k7/8/1K6/8/8/8/8/7R w - - 99 80'), 'w', 'h1h8');
        self::assertSame('checkmate', $game['status']);
    }

    public function testThreefoldRepetition(): void
    {
        $knights = ['g1f3', 'g8f6', 'f3g1', 'f6g8'];
        $twice = self::playAll(ChessGame::start(), $knights);
        self::assertSame('play', $twice['status']);
        $thrice = self::playAll($twice, $knights);
        self::assertSame('repetition', $thrice['status']);
        self::assertNull($thrice['winner']);
    }

    public function testInsufficientMaterial(): void
    {
        self::assertSame('material', ChessGame::play(ChessGame::fromFen('k7/8/8/8/8/8/1q6/K7 w - - 0 1'), 'w', 'a1b2')['status']);
        self::assertSame('material', ChessGame::play(ChessGame::fromFen('k7/8/8/8/8/8/1q6/KN6 w - - 0 1'), 'w', 'a1b2')['status']);
        // Bishops on squares of one colour.
        self::assertSame('material', ChessGame::play(ChessGame::fromFen('k4b2/8/8/8/8/8/1q6/K1B5 w - - 0 1'), 'w', 'a1b2')['status']);
        self::assertSame('play', ChessGame::play(ChessGame::fromFen('k1b5/8/8/8/8/8/1q6/K1B5 w - - 0 1'), 'w', 'a1b2')['status']);
        self::assertSame('play', ChessGame::play(ChessGame::fromFen('k7/8/8/8/8/8/1q6/KNN5 w - - 0 1'), 'w', 'a1b2')['status']);
    }

    public function testResign(): void
    {
        $game = ChessGame::resign(ChessGame::start(), 'w');
        self::assertSame('resign', $game['status']);
        self::assertSame('b', $game['winner']);
        $this->assertFails(409, fn () => ChessGame::resign($game, 'b'));
    }

    public function testADrawIsOfferedAndAcceptedOrDeclined(): void
    {
        $game = ChessGame::start();
        $this->assertFails(409, fn () => ChessGame::acceptDraw($game, 'b'));
        $offered = ChessGame::offerDraw($game, 'w');
        self::assertSame('w', $offered['offer']);
        $this->assertFails(409, fn () => ChessGame::acceptDraw($offered, 'w'));

        $drawn = ChessGame::acceptDraw($offered, 'b');
        self::assertSame('agreement', $drawn['status']);
        self::assertNull($drawn['winner']);

        self::assertNull(ChessGame::declineDraw($offered, 'b')['offer']);
        // The offer stands while its maker moves, and lapses when the other player moves instead of answering.
        $moved = ChessGame::play($offered, 'w', 'e2e4');
        self::assertSame('w', $moved['offer']);
        self::assertNull(ChessGame::play($moved, 'b', 'e7e5')['offer']);
        // Offering when the other player already offered accepts.
        self::assertSame('agreement', ChessGame::offerDraw($offered, 'b')['status']);
    }

    public function testAFallenFlagLosesUnlessTheOtherSideCannotMate(): void
    {
        $lost = ChessGame::flagged(ChessGame::start(), 'w');
        self::assertSame(['time', 'b'], [$lost['status'], $lost['winner']]);
        // Black has only a king and a knight left: no mate is possible, the game is drawn.
        $drawn = ChessGame::flagged(ChessGame::fromFen('4k3/8/8/2n5/8/8/PPPP4/4K3 w - - 0 1'), 'w');
        self::assertSame(['time', null], [$drawn['status'], $drawn['winner']]);
        $this->assertFails(409, fn () => ChessGame::flagged($lost, 'b'));
    }
}
