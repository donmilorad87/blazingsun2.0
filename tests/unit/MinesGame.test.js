import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MinesGame, LEVELS } from '../../src/mines/MinesGame.js';

/** A seeded random source (mulberry32), so a placement can be repeated. */
function seeded( seed ) {
	let state = seed;
	return () => {
		state = ( state + 0x6D2B79F5 ) | 0;
		let mixed = Math.imul( state ^ ( state >>> 15 ), 1 | state );
		mixed = ( mixed + Math.imul( mixed ^ ( mixed >>> 7 ), 61 | mixed ) ) ^ mixed;
		return ( ( mixed ^ ( mixed >>> 14 ) ) >>> 0 ) / 4294967296;
	};
}

/** A beginner game (9 × 9) with mines on the given cells. */
function layout( ...mines ) {
	const game = new MinesGame( 'beginner' );
	game.setMines( mines );
	return game;
}

test( 'the three levels have the classic sizes', () => {
	assert.deepEqual( LEVELS.beginner, { rows: 9, columns: 9, mines: 10 } );
	assert.deepEqual( LEVELS.intermediate, { rows: 16, columns: 16, mines: 40 } );
	assert.deepEqual( LEVELS.expert, { rows: 16, columns: 30, mines: 99 } );
} );

test( 'a new game is ready, unmined and fully hidden', () => {
	const game = new MinesGame( 'expert' );
	assert.equal( game.cells, 480 );
	assert.equal( game.state, 'ready' );
	assert.equal( game.mine.filter( Boolean ).length, 0 );
	assert.equal( game.open.filter( Boolean ).length, 0 );
	assert.equal( game.flagsLeft, 99 );
} );

test( 'an unknown level is a RangeError', () => {
	assert.throws( () => new MinesGame( 'insane' ), RangeError );
} );

test( 'the first reveal places the mines away from the cell and its neighbours', () => {
	for ( const level of Object.keys( LEVELS ) ) {
		for ( let seed = 1; seed <= 40; seed++ ) {
			const game = new MinesGame( level, seeded( seed ) );
			const first = ( seed * 37 ) % game.cells;
			game.reveal( first );
			assert.equal( game.mine.filter( Boolean ).length, LEVELS[ level ].mines );
			for ( const cell of [ first, ...game.neighbours( first ) ] ) {
				assert.equal( game.mine[ cell ], false, `${ level } seed ${ seed } cell ${ cell }` );
			}
			assert.notEqual( game.state, 'lost' );
		}
	}
} );

test( 'the same random source places the same mines', () => {
	const one = new MinesGame( 'intermediate', seeded( 7 ) );
	const two = new MinesGame( 'intermediate', seeded( 7 ) );
	one.reveal( 100 );
	two.reveal( 100 );
	assert.deepEqual( one.mine, two.mine );
} );

test( 'counts are the mines around each cell, corners and edges included', () => {
	const game = layout( 0, 1, 9 );
	assert.equal( game.count( 10 ), 3 );
	assert.equal( game.count( 2 ), 1 );
	assert.equal( game.count( 80 ), 0 );
	assert.deepEqual( game.neighbours( 0 ).sort( ( a, b ) => a - b ), [ 1, 9, 10 ] );
	assert.equal( game.neighbours( 40 ).length, 8 );
	assert.equal( game.neighbours( 8 ).length, 3 ); // the top-right corner does not wrap to the next row
} );

test( 'revealing a numbered cell opens just that cell', () => {
	const game = layout( 0 );
	assert.deepEqual( game.reveal( 1 ), [ 1 ] );
	assert.equal( game.state, 'playing' );
} );

test( 'revealing a zero floods its area iteratively and stops at the numbers', () => {
	const game = layout( 0 );
	const opened = game.reveal( 80 );
	assert.equal( opened.length, 80 ); // everything but the mine
	assert.equal( game.open[ 0 ], false );
	assert.equal( game.state, 'won' );
} );

test( 'the flood fill handles the largest board without recursion', () => {
	const game = new MinesGame( 'expert' );
	game.setMines( [ 0 ] );
	assert.equal( game.reveal( 479 ).length, 479 );
	assert.equal( game.state, 'won' );
} );

test( 'the flood fill does not open flagged cells', () => {
	const game = layout( 0 );
	game.toggleFlag( 40 );
	const opened = game.reveal( 80 );
	assert.equal( opened.includes( 40 ), false );
	assert.equal( game.open[ 40 ], false );
	assert.equal( game.state, 'playing' );
} );

test( 'revealing a mine loses and remembers which one exploded', () => {
	const game = layout( 0, 80 );
	game.reveal( 1 ); // a 1: the game is under way
	game.reveal( 80 );
	assert.equal( game.state, 'lost' );
	assert.equal( game.exploded, 80 );
	assert.deepEqual( game.reveal( 40 ), [] ); // nothing more after the end
	assert.equal( game.toggleFlag( 40 ), false );
} );

test( 'a win flags every mine', () => {
	const game = layout( 0, 2 );
	game.reveal( 80 );
	game.reveal( 1 );
	assert.equal( game.state, 'won' );
	assert.equal( game.flag[ 0 ], true );
	assert.equal( game.flag[ 2 ], true );
	assert.equal( game.flagsLeft, 0 );
} );

test( 'flags toggle on hidden cells only and change the mine counter', () => {
	const game = layout( 0 );
	assert.equal( game.toggleFlag( 5 ), true );
	assert.equal( game.flag[ 5 ], true );
	assert.equal( game.flagsLeft, 0 );
	assert.equal( game.toggleFlag( 6 ), true );
	assert.equal( game.flagsLeft, -1 ); // more flags than mines shows below zero
	assert.equal( game.toggleFlag( 5 ), true );
	assert.equal( game.flag[ 5 ], false );
	game.reveal( 1 );
	assert.equal( game.toggleFlag( 1 ), false );
} );

test( 'a flagged cell cannot be revealed', () => {
	const game = layout( 0 );
	game.toggleFlag( 0 );
	assert.deepEqual( game.reveal( 0 ), [] );
	assert.equal( game.state, 'ready' );
} );

test( 'chording opens the other neighbours when the flags match the number', () => {
	const game = layout( 0 );
	game.reveal( 10 ); // a 1
	assert.deepEqual( game.chord( 10 ), [] ); // no flag yet
	game.toggleFlag( 0 );
	const opened = game.chord( 10 );
	assert.ok( opened.length > 0 );
	assert.equal( game.state, 'won' ); // 1, 9 and 11 are numbers; 2 and 18 … flood the rest
} );

test( 'chording with a wrong flag sets off the mine', () => {
	const game = layout( 0 );
	game.reveal( 10 );
	game.toggleFlag( 1 );
	game.chord( 10 );
	assert.equal( game.state, 'lost' );
	assert.equal( game.exploded, 0 );
} );

test( 'chording a hidden cell or a zero does nothing', () => {
	const game = layout( 0 );
	assert.deepEqual( game.chord( 40 ), [] );
	game.reveal( 1 );
	assert.deepEqual( game.chord( 1 ), [] );
} );

test( 'bad cells are a RangeError', () => {
	const game = new MinesGame();
	for ( const bad of [ -1, 81, 1.5, '3', null ] ) {
		assert.throws( () => game.reveal( bad ), RangeError );
		assert.throws( () => game.toggleFlag( bad ), RangeError );
		assert.throws( () => game.chord( bad ), RangeError );
	}
	assert.throws( () => game.setMines( [ 99 ] ), RangeError );
} );

const sorted = ( cells ) => [ ...cells ].sort( ( a, b ) => a - b );

test( 'chord targets of an open number are its hidden, unflagged neighbours', () => {
	const game = layout( 0 );
	game.reveal( 10 );
	game.toggleFlag( 0 );
	assert.deepEqual( sorted( game.chordTargets( 10 ) ), [ 1, 2, 9, 11, 18, 19, 20 ] );
	game.reveal( 1 );
	assert.deepEqual( sorted( game.chordTargets( 10 ) ), [ 2, 9, 11, 18, 19, 20 ] );
} );

test( 'chord targets of a hidden cell include the cell itself; a flagged one does not', () => {
	const game = layout( 0 );
	assert.deepEqual( sorted( game.chordTargets( 0 ) ), [ 0, 1, 9, 10 ] );
	game.toggleFlag( 0 );
	assert.deepEqual( sorted( game.chordTargets( 0 ) ), [ 1, 9, 10 ] );
	assert.deepEqual( sorted( game.chordTargets( 1 ) ), [ 1, 2, 9, 10, 11 ] ); // the flagged 0 is left out
} );

test( 'chord targets are empty once the game is over and bad cells are a RangeError', () => {
	const game = layout( 0 );
	game.reveal( 0 );
	assert.deepEqual( game.chordTargets( 40 ), [] );
	assert.throws( () => game.chordTargets( 81 ), RangeError );
} );

test( 'step moves by rows and columns and stops at the edges instead of wrapping', () => {
	const game = new MinesGame( 'expert' );
	assert.equal( game.step( 0, 0, 1 ), 1 );
	assert.equal( game.step( 0, 1, 0 ), 30 );
	assert.equal( game.step( 31, -1, -1 ), 0 );
	assert.equal( game.step( 29, 0, 1 ), -1 );
	assert.equal( game.step( 30, 0, -1 ), -1 );
	assert.equal( game.step( 0, -1, 0 ), -1 );
	assert.equal( game.step( 479, 1, 0 ), -1 );
	assert.throws( () => game.step( 480, 0, 0 ), RangeError );
} );
