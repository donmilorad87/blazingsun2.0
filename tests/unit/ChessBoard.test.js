import assert from 'node:assert/strict';
import { test } from 'node:test';
import { clockLeft, formatClock, kingSquare, moveRows, movesBetween, pieceName, squareName, takenBy, targetsFrom, viewOrder } from '../../src/chess/ChessBoard.js';

test( 'the chess clock counts down only the running side, from the server\'s answer, and never below zero', () => {
	const clock = { left: { w: 60_000, b: 45_000 }, running: 'b' };
	assert.equal( clockLeft( clock, 'w', 5000 ), 60_000 );
	assert.equal( clockLeft( clock, 'b', 5000 ), 40_000 );
	assert.equal( clockLeft( clock, 'b', 99_000 ), 0 );
	assert.equal( clockLeft( { ...clock, running: null }, 'b', 5000 ), 45_000, 'a stopped clock stands' );
	assert.deepEqual( [ 600_000, 65_000, 59_001, 10_000, 9_449, 0 ].map( formatClock ), [ '10:00', '1:05', '1:00', '0:10', '0:09.4', '0:00.0' ] );
} );

const START = 'RNBQKBNRPPPPPPPP................................pppppppprnbqkbnr';

test( 'squares are numbered from a1 to h8, rank by rank', () => {
	assert.deepEqual( [ 0, 7, 8, 28, 63 ].map( squareName ), [ 'a1', 'h1', 'a2', 'e4', 'h8' ] );
} );

test( 'the board is drawn from the side of the player: a8 or h1 in the top left corner', () => {
	const white = viewOrder( 'w' );
	const black = viewOrder( 'b' );
	assert.equal( white.length, 64 );
	assert.deepEqual( [ white[ 0 ], white[ 7 ], white[ 63 ] ].map( squareName ), [ 'a8', 'h8', 'h1' ] );
	assert.deepEqual( [ black[ 0 ], black[ 7 ], black[ 63 ] ].map( squareName ), [ 'h1', 'a1', 'a8' ] );
	assert.equal( new Set( black ).size, 64 );
} );

test( 'the targets of a piece come from the moves the server allows, a promotion once', () => {
	const moves = [ 'e2e3', 'e2e4', 'g1f3', 'b7a8q', 'b7a8r', 'b7a8b', 'b7a8n' ];
	assert.deepEqual( targetsFrom( moves, 'e2' ), [ 'e3', 'e4' ] );
	assert.deepEqual( targetsFrom( moves, 'b7' ), [ 'a8' ] );
	assert.deepEqual( targetsFrom( moves, 'h2' ), [] );
	assert.deepEqual( movesBetween( moves, 'b7', 'a8' ), [ 'b7a8q', 'b7a8r', 'b7a8b', 'b7a8n' ] );
	assert.deepEqual( movesBetween( moves, 'e2', 'e4' ), [ 'e2e4' ] );
} );

test( 'pieces are named for screen readers', () => {
	assert.equal( pieceName( 'N' ), 'white knight' );
	assert.equal( pieceName( 'q' ), 'black queen' );
	assert.equal( pieceName( '.' ), '' );
} );

test( 'the king of a colour is found on the board', () => {
	assert.equal( squareName( kingSquare( START, 'w' ) ), 'e1' );
	assert.equal( squareName( kingSquare( START, 'b' ) ), 'e8' );
} );

test( 'the pieces a colour took, the most valuable first', () => {
	assert.equal( takenBy( 'pPqnRp', 'w' ), 'qnpp' );
	assert.equal( takenBy( 'pPqnRp', 'b' ), 'RP' );
	assert.equal( takenBy( '', 'w' ), '' );
} );

test( 'the moves are listed in pairs, white then black', () => {
	assert.deepEqual( moveRows( [ 'e4', 'e5', 'Nf3' ] ), [ [ 1, 'e4', 'e5' ], [ 2, 'Nf3', '' ] ] );
	assert.deepEqual( moveRows( [] ), [] );
} );
