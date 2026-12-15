import assert from 'node:assert/strict';
import { test } from 'node:test';
import { OrbsGame, SIZE, COLOURS, pointsFor, formatDuration } from '../../src/lines/OrbsGame.js';

/** A random source that returns the given values in turn (then 0). */
const sequence = ( ...values ) => () => ( values.length ? values.shift() : 0 );

/** An empty game whose next three orbs are known. */
function emptyGame( random = Math.random ) {
	const game = new OrbsGame( random );
	game.board.fill( 0 );
	game.nextCells = game.planCells();
	return game;
}

test( 'a new game has three orbs on the board and three waiting', () => {
	const game = new OrbsGame();
	assert.equal( game.board.length, SIZE * SIZE );
	assert.equal( game.board.filter( Boolean ).length, 3 );
	assert.equal( game.next.length, 3 );
	for ( const colour of [ ...game.board.filter( Boolean ), ...game.next ] ) {
		assert.ok( colour >= 1 && colour <= COLOURS );
	}
	assert.equal( game.score, 0 );
	assert.equal( game.over, false );
} );

test( 'an orb moves along a free path and the next three are dropped', () => {
	const game = emptyGame();
	game.board[ 0 ] = 1;
	game.nextCells = [ 10, 20, 30 ];
	const result = game.move( 0, 80 );
	assert.equal( result.moved, true );
	assert.equal( game.board[ 0 ], 0 );
	assert.equal( game.board[ 80 ], 1 );
	assert.equal( result.path[ 0 ], 0 );
	assert.equal( result.path.at( -1 ), 80 );
	assert.equal( result.path.length, 17 ); // 16 steps on an open board
	assert.equal( game.board.filter( Boolean ).length, 4 );
} );

test( 'a walled-in orb cannot reach the target and nothing changes', () => {
	const game = emptyGame();
	game.board[ 0 ] = 1;
	game.board[ 1 ] = 2;
	game.board[ SIZE ] = 3;
	const before = [ ...game.board ];
	assert.deepEqual( game.move( 0, 80 ), { moved: false } );
	assert.deepEqual( game.board, before );
} );

test( 'moving to an occupied cell, from an empty one or off the board is refused', () => {
	const game = emptyGame();
	game.board[ 0 ] = 1;
	game.board[ 5 ] = 2;
	assert.equal( game.move( 0, 5 ).moved, false );
	assert.equal( game.move( 3, 4 ).moved, false );
	assert.equal( game.move( 0, 81 ).moved, false );
	assert.equal( game.move( -1, 4 ).moved, false );
	assert.equal( game.move( 0, 1.5 ).moved, false );
} );

test( 'five in a row clear, score, and skip the drop', () => {
	const game = emptyGame();
	for ( const cell of [ 0, 1, 2, 3 ] ) {
		game.board[ cell ] = 4;
	}
	game.board[ 40 ] = 4;
	const result = game.move( 40, 4 );
	assert.deepEqual( result.cleared.sort( ( a, b ) => a - b ), [ 0, 1, 2, 3, 4 ] );
	assert.equal( game.score, 10 );
	assert.equal( game.board.filter( Boolean ).length, 0 );
} );

test( 'longer lines and crossing lines score more', () => {
	const game = emptyGame();
	// A row of six (cells 36..41) once 39 is filled; a column of five through 39 (cells 3, 12, 21, 30). 39 is reached from below.
	for ( const cell of [ 36, 37, 38, 40, 41, 3, 12, 21, 30 ] ) {
		game.board[ cell ] = 2;
	}
	game.board[ 80 ] = 2;
	const result = game.move( 80, 39 );
	assert.equal( result.cleared.length, 10 );
	assert.ok( game.score > 20, `${ game.score }` );
} );

test( 'diagonals count', () => {
	const game = emptyGame();
	for ( const cell of [ 0, 10, 20, 30 ] ) {
		game.board[ cell ] = 3;
	}
	game.board[ 8 ] = 3;
	assert.equal( game.move( 8, 40 ).cleared.length, 5 );
	for ( const cell of [ 8, 16, 24, 32 ] ) {
		game.board[ cell ] = 5;
	}
	game.board[ 80 ] = 5;
	assert.equal( game.move( 80, 40 ).cleared.length, 5 );
} );

test( 'four in a row do not clear', () => {
	const game = emptyGame();
	for ( const cell of [ 0, 1, 2 ] ) {
		game.board[ cell ] = 1;
	}
	game.board[ 80 ] = 1;
	game.next = [ 2, 2, 2 ]; // another colour: the orbs dropped after the move cannot make the row five
	const result = game.move( 80, 3 );
	assert.deepEqual( result.cleared, [] );
	assert.equal( game.score, 0 );
} );

test( 'dropped orbs that make a line clear as well', () => {
	// Every random draw is 0: the next orbs are colour 1 and land on the first free cells.
	const game = emptyGame( sequence() );
	game.next = [ 1, 1, 1 ];
	game.nextCells = [ 2, 3, 4 ];
	game.board[ 0 ] = 1;
	game.board[ 1 ] = 1;
	game.board[ 80 ] = 7;
	const result = game.move( 80, 79 );
	assert.deepEqual( result.cleared.sort( ( a, b ) => a - b ), [ 0, 1, 2, 3, 4 ] );
	assert.equal( game.score, 10 );
} );

test( 'the game ends when the board fills up', () => {
	const game = emptyGame();
	// (3 × row + column) mod 7: no two neighbours share a colour in any direction, so nothing lines up.
	for ( let cell = 0; cell < SIZE * SIZE; cell++ ) {
		game.board[ cell ] = ( ( 3 * Math.floor( cell / SIZE ) + ( cell % SIZE ) ) % COLOURS ) + 1;
	}
	game.board[ 79 ] = 0;
	game.board[ 80 ] = 0;
	game.next = [ 1, 2, 3 ];
	const result = game.move( 78, 79 );
	assert.equal( result.moved, true );
	assert.equal( game.over, true );
	assert.equal( game.board.filter( ( colour ) => colour === 0 ).length, 0 );
	assert.equal( game.move( 79, 78 ).moved, false );
} );

test( 'a game can be saved and restored', () => {
	const game = new OrbsGame();
	const copy = OrbsGame.restore( JSON.parse( JSON.stringify( game.save() ) ) );
	assert.deepEqual( copy.board, game.board );
	assert.deepEqual( copy.next, game.next );
	assert.equal( copy.score, game.score );
	assert.equal( OrbsGame.restore( { board: [ 1 ], next: [], score: 0 } ), null );
	assert.equal( OrbsGame.restore( null ), null );
	assert.equal( OrbsGame.restore( { board: new Array( 81 ).fill( 9 ), next: [ 1, 1, 1 ], score: 0 } ), null );
} );

test( 'points grow faster than the number of orbs', () => {
	assert.deepEqual( [ 0, 5, 6, 9 ].map( pointsFor ), [ 0, 10, 13, 34 ] );
	assert.throws( () => pointsFor( -1 ), RangeError );
	assert.throws( () => pointsFor( 2.5 ), RangeError );
} );

test( 'the next orbs have their cells chosen in advance, on free cells', () => {
	const game = new OrbsGame();
	assert.equal( game.nextCells.length, 3 );
	assert.equal( new Set( game.nextCells ).size, 3 );
	for ( const cell of game.nextCells ) {
		assert.equal( game.board[ cell ], 0 );
	}
} );

test( 'the waiting orbs land on their planned cells', () => {
	const game = emptyGame();
	game.board[ 80 ] = 1;
	game.next = [ 2, 3, 4 ];
	game.nextCells = [ 10, 20, 30 ];
	const result = game.move( 80, 79 );
	assert.deepEqual( result.dropped, [ 10, 20, 30 ] );
	assert.deepEqual( [ 10, 20, 30 ].map( ( cell ) => game.board[ cell ] ), [ 2, 3, 4 ] );
	assert.equal( game.nextCells.filter( ( cell ) => game.board[ cell ] === 0 ).length, 3, 'new plan on free cells' );
} );

test( 'an orb moved onto a planned cell stays; the covered orb lands where that orb came from', () => {
	const game = emptyGame();
	game.board[ 80 ] = 1;
	game.next = [ 2, 3, 4 ];
	game.nextCells = [ 79, 20, 30 ];
	const result = game.move( 80, 79 );
	assert.equal( game.board[ 79 ], 1 );
	assert.deepEqual( result.dropped, [ 80, 20, 30 ] );
	assert.deepEqual( [ 80, 20, 30 ].map( ( cell ) => game.board[ cell ] ), [ 2, 3, 4 ] );
} );

test( 'a covered orb whose way back is taken lands on another free cell', () => {
	const covered = emptyGame();
	covered.next = [ 2, 3, 4 ];
	covered.nextCells = [ 40, 41, 42 ];
	assert.deepEqual( covered.drop( 41 ), [ 40, 41, 42 ], 'the way back is only used for a covered orb' );
	const blocked = emptyGame();
	blocked.next = [ 2, 3, 4 ];
	blocked.nextCells = [ 40, 41, 42 ];
	blocked.board[ 40 ] = 5;
	blocked.board[ 50 ] = 6;
	const landed = blocked.drop( 50 );
	assert.equal( landed.length, 3 );
	assert.ok( ! [ 40, 50, 41, 42 ].includes( landed[ 0 ] ), 'neither taken cell nor a planned one' );
} );

test( 'planned cells survive a save; old saves without them get a new plan; bad plans are refused', () => {
	const game = new OrbsGame();
	const saved = JSON.parse( JSON.stringify( game.save() ) );
	assert.deepEqual( OrbsGame.restore( saved ).nextCells, game.nextCells );
	const { nextCells, ...old } = saved;
	assert.equal( nextCells.length, 3 );
	const planned = OrbsGame.restore( old ).nextCells;
	assert.ok( planned.every( ( cell ) => game.board[ cell ] === 0 ) );
	const taken = game.board.findIndex( Boolean );
	assert.equal( OrbsGame.restore( { ...saved, nextCells: [ taken, nextCells[ 1 ], nextCells[ 2 ] ] } ), null );
	assert.equal( OrbsGame.restore( { ...saved, nextCells: [ nextCells[ 0 ], nextCells[ 0 ], nextCells[ 2 ] ] } ), null );
} );

test( 'the playing time is part of the game and of its save', () => {
	const game = new OrbsGame();
	assert.equal( game.seconds, 0 );
	game.seconds = 125;
	const saved = JSON.parse( JSON.stringify( game.save() ) );
	assert.equal( saved.seconds, 125 );
	assert.equal( OrbsGame.restore( saved ).seconds, 125 );
	const { seconds, ...old } = saved;
	assert.equal( seconds, 125 );
	assert.equal( OrbsGame.restore( old ).seconds, 0, 'saves from before the clock start at zero' );
	assert.equal( OrbsGame.restore( { ...saved, seconds: -1 } ), null );
	assert.equal( OrbsGame.restore( { ...saved, seconds: 1.5 } ), null );
} );

test( 'durations read as m:ss, or h:mm:ss from an hour', () => {
	assert.deepEqual( [ 0, 9, 65, 600, 3600, 3661 ].map( formatDuration ), [ '0:00', '0:09', '1:05', '10:00', '1:00:00', '1:01:01' ] );
	assert.throws( () => formatDuration( -1 ), RangeError );
	assert.throws( () => formatDuration( 2.5 ), RangeError );
} );

/** A game where the orb on 80 is about to cover the planned cell 79. */
function coveringGame( rule ) {
	const game = emptyGame( () => 0 );
	game.setCoveredRule( rule );
	game.board[ 80 ] = 1;
	game.next = [ 2, 3, 4 ];
	game.nextCells = [ 79, 20, 30 ];
	return game;
}

test( 'covered rule "origin": the covered orb lands where the covering orb came from', () => {
	const game = coveringGame( 'origin' );
	assert.deepEqual( game.move( 80, 79 ).dropped, [ 80, 20, 30 ] );
	assert.equal( new OrbsGame().covered, 'origin', 'the default' );
} );

test( 'covered rule "random": the covered orb lands on a random free cell no other orb needs', () => {
	const game = coveringGame( 'random' );
	// The random source always answers 0: the first free cell that is not planned.
	assert.deepEqual( game.move( 80, 79 ).dropped, [ 0, 20, 30 ] );
	assert.equal( game.board[ 0 ], 2 );
} );

test( 'covered rule "skip": the covered orb does not appear at all', () => {
	const game = coveringGame( 'skip' );
	assert.deepEqual( game.move( 80, 79 ).dropped, [ 20, 30 ] );
	assert.equal( game.board.filter( Boolean ).length, 3 );
} );

test( 'unknown covered rules are refused', () => {
	assert.throws( () => new OrbsGame().setCoveredRule( 'teleport' ), RangeError );
} );

test( 'with "skip", an orb that had no free cell when planned still lands if room opened up', () => {
	const game = emptyGame();
	game.setCoveredRule( 'skip' );
	game.board[ 80 ] = 1;
	game.next = [ 2, 3, 4 ];
	game.nextCells = [ 20, -1, -1 ];
	assert.equal( game.move( 80, 79 ).dropped.length, 3 );
} );

test( 'undo takes a move back: board, waiting orbs, their cells and the score', () => {
	const game = emptyGame();
	for ( const cell of [ 0, 1, 2, 3 ] ) {
		game.board[ cell ] = 4;
	}
	game.board[ 40 ] = 4;
	const before = game.save();
	assert.equal( game.canUndo, false );
	game.move( 40, 4 );
	assert.equal( game.score, 10 );
	assert.equal( game.canUndo, true );
	assert.equal( game.undo(), true );
	assert.deepEqual( game.save(), before );
	assert.equal( game.canUndo, false );
	assert.equal( game.undo(), false, 'nothing left to undo' );
} );

test( 'undo goes back several moves, keeps the playing time and reopens a finished game', () => {
	const game = emptyGame();
	game.board[ 80 ] = 1;
	game.nextCells = [ 10, 20, 30 ];
	const start = game.save();
	game.move( 80, 79 );
	game.move( 79, 78 );
	game.seconds = 42;
	game.over = true;
	assert.equal( game.undo(), true );
	assert.equal( game.undo(), true );
	assert.deepEqual( game.board, start.board );
	assert.equal( game.seconds, 42 );
	assert.equal( game.over, false );
} );

test( 'refused moves leave nothing to undo, and the history is bounded', () => {
	const game = emptyGame();
	game.board[ 0 ] = 1;
	game.move( 0, 0 );
	assert.equal( game.canUndo, false );
	for ( let i = 0; i < 150; i++ ) {
		game.board.fill( 0 );
		game.board[ 0 ] = 1;
		game.nextCells = [ 10, 20, 30 ];
		game.move( 0, 1 );
	}
	assert.ok( game.history.length <= 100 );
} );

test( 'a clear reports the colour of every orb it removed, for the explosion', () => {
	const game = emptyGame();
	for ( const cell of [ 0, 1, 2, 3 ] ) {
		game.board[ cell ] = 4;
	}
	game.board[ 40 ] = 4;
	const result = game.move( 40, 4 );
	assert.deepEqual( result.burst, { 0: 4, 1: 4, 2: 4, 3: 4, 4: 4 } );
	const quiet = emptyGame();
	quiet.board[ 80 ] = 1;
	quiet.nextCells = [ 10, 20, 30 ];
	assert.deepEqual( quiet.move( 80, 79 ).burst, {} );
} );
