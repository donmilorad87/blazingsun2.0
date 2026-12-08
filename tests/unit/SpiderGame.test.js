import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SpiderGame, COLUMNS, RANKS, RUNS, START_SCORE, RUN_BONUS } from '../../src/spider/SpiderGame.js';

/** A random source that returns the given values in turn (then 0). */
const sequence = ( ...values ) => () => ( values.length ? values.shift() : 0 );

const card = ( rank, suit = 0, up = true ) => ( { suit, rank, up } );

/** Ranks `from` down to `to` of one suit, all face up. */
const run = ( from, to, suit = 0 ) => Array.from( { length: from - to + 1 }, ( _, i ) => card( from - i, suit ) );

/** A game on a hand-built table: `columns` fills the first columns, the rest are a face-up 5 of clubs each. */
function table( columns, stock = [] ) {
	const game = new SpiderGame( 4 );
	game.tableau = Array.from( { length: COLUMNS }, ( _, i ) => columns[ i ] ?? [ card( 5, 3 ) ] );
	game.stock = stock;
	return game;
}

const allCards = ( game ) => [ ...game.tableau.flat(), ...game.stock ];

test( 'a new game deals 54 cards, only the top of each column face up, and keeps 50 in the stock', () => {
	const game = new SpiderGame();
	assert.deepEqual( game.tableau.map( ( column ) => column.length ), [ 6, 6, 6, 6, 5, 5, 5, 5, 5, 5 ] );
	for ( const column of game.tableau ) {
		assert.deepEqual( column.map( ( c ) => c.up ), column.map( ( _, i ) => i === column.length - 1 ) );
	}
	assert.equal( game.stock.length, 50 );
	assert.ok( game.stock.every( ( c ) => ! c.up ) );
	assert.equal( game.score, START_SCORE );
	assert.equal( game.moves, 0 );
	assert.deepEqual( game.completed, [] );
	assert.equal( game.won, false );
	assert.equal( game.canUndo, false );
} );

for ( const suits of [ 1, 2, 4 ] ) {
	test( `with ${ suits } suit(s) the 104 cards are ${ 8 / suits } of every suit and rank`, () => {
		const game = new SpiderGame( suits );
		assert.equal( game.suits, suits );
		const cards = allCards( game );
		assert.equal( cards.length, RUNS * RANKS );
		const counts = new Map();
		for ( const c of cards ) {
			counts.set( `${ c.suit }/${ c.rank }`, ( counts.get( `${ c.suit }/${ c.rank }` ) ?? 0 ) + 1 );
		}
		assert.equal( counts.size, suits * RANKS );
		assert.ok( [ ...counts.values() ].every( ( n ) => n === 8 / suits ) );
	} );
}

test( 'a bad suit count is a RangeError', () => {
	for ( const suits of [ 0, 3, 8, '2', 2.5, null ] ) {
		assert.throws( () => new SpiderGame( suits ), RangeError );
	}
} );

test( 'the shuffle uses the injected random source', () => {
	const a = new SpiderGame( 4, sequence( 0.1, 0.9, 0.5, 0.3 ) );
	const b = new SpiderGame( 4, sequence( 0.1, 0.9, 0.5, 0.3 ) );
	const c = new SpiderGame( 4, sequence( 0.7, 0.2 ) );
	assert.deepEqual( a.save(), b.save() );
	assert.notDeepEqual( a.save(), c.save() );
} );

test( 'only a face-up same-suit sequence lifts together', () => {
	const game = table( [ [ card( 9, 0, false ), card( 8, 1 ), ...run( 7, 5, 2 ) ], [ card( 6, 0 ), card( 5, 1 ) ] ] );
	assert.equal( game.lift( 0, 2 ).length, 3 );
	assert.equal( game.lift( 0, 4 ).length, 1 );
	assert.equal( game.lift( 0, 1 ), null ); // 8 of hearts on top of a diamond run
	assert.equal( game.lift( 0, 0 ), null ); // face down
	assert.equal( game.lift( 1, 0 ), null ); // 6, 5 in sequence but not one suit
	assert.equal( game.lift( 0, 5 ), null );
	assert.equal( game.lift( 10, 0 ), null );
	assert.equal( game.lift( 0, -1 ), null );
	assert.equal( game.movableFrom( 0 ), 2 );
	assert.equal( game.movableFrom( 1 ), 1 );
} );

test( 'a run moves onto a card one rank higher of any suit, costs a point and turns the exposed card', () => {
	const game = table( [ [ card( 2, 1, false ), ...run( 7, 6, 2 ) ], [ card( 8, 0 ) ] ] );
	assert.equal( game.move( 0, 1, 1 ), true );
	assert.deepEqual( game.tableau[ 1 ], [ card( 8, 0 ), ...run( 7, 6, 2 ) ] );
	assert.deepEqual( game.tableau[ 0 ], [ card( 2, 1, true ) ] );
	assert.equal( game.score, START_SCORE - 1 );
	assert.equal( game.moves, 1 );
} );

test( 'illegal moves are refused and change nothing', () => {
	const game = table( [ [ card( 3, 0, false ), card( 7, 2 ) ], [ card( 9, 0 ) ], [ card( 8, 1, false ) ] ] );
	const before = game.save();
	assert.equal( game.move( 0, 1, 1 ), false ); // 7 onto 9
	assert.equal( game.move( 0, 1, 0 ), false ); // same column
	assert.equal( game.move( 0, 0, 1 ), false ); // face down
	assert.equal( game.move( 0, 1, 2 ), false ); // onto a face-down card
	assert.equal( game.move( 0, 5, 1 ), false );
	assert.equal( game.move( 0, 1, 10 ), false );
	assert.equal( game.move( -1, 0, 1 ), false );
	assert.equal( game.move( 0, 1.5, 1 ), false );
	assert.deepEqual( game.save(), before );
	assert.equal( game.canUndo, false );
} );

test( 'any card or same-suit run may go to an empty column', () => {
	const game = table( [ [ card( 1, 3, false ), ...run( 4, 2, 1 ) ], [] ] );
	assert.equal( game.move( 0, 1, 1 ), true );
	assert.deepEqual( game.tableau[ 1 ], run( 4, 2, 1 ) );
	assert.equal( game.tableau[ 0 ][ 0 ].up, true );
} );

test( 'a complete king-to-ace run of one suit leaves the table for 100 points', () => {
	const game = table( [ [ card( 4, 3, false ), ...run( 13, 6, 1 ) ], [ card( 9, 0 ), ...run( 5, 1, 1 ) ] ] );
	assert.equal( game.move( 1, 1, 0 ), true );
	assert.deepEqual( game.tableau[ 0 ], [ card( 4, 3, true ) ] );
	assert.deepEqual( game.completed, [ 1 ] );
	assert.equal( game.score, START_SCORE - 1 + RUN_BONUS );
} );

test( 'a king-to-ace sequence of mixed suits stays', () => {
	const game = table( [ [ ...run( 13, 2, 1 ) ], [ card( 1, 0 ) ] ] );
	assert.equal( game.move( 1, 0, 0 ), true );
	assert.equal( game.tableau[ 0 ].length, RANKS );
	assert.deepEqual( game.completed, [] );
} );

test( 'a deal puts one face-up card on every column, costs a point and can be undone', () => {
	const stock = Array.from( { length: 20 }, ( _, i ) => card( ( i % RANKS ) + 1, 2, false ) );
	const game = table( [], stock );
	const before = game.save();
	assert.equal( game.deal(), true );
	assert.equal( game.stock.length, 10 );
	assert.ok( game.tableau.every( ( column ) => column.length === 2 && column[ 1 ].up ) );
	assert.equal( game.score, START_SCORE - 1 );
	assert.equal( game.undo(), true );
	assert.deepEqual( game.save(), before );
} );

test( 'no deal with an empty column or an empty stock', () => {
	const stock = Array.from( { length: 10 }, () => card( 3, 0, false ) );
	const game = table( [ [] ], stock );
	assert.equal( game.deal(), false );
	assert.equal( game.stock.length, 10 );
	assert.equal( table( [] ).deal(), false );
} );

test( 'a deal that lands an ace on a queen-to-two run completes it', () => {
	const stock = [ ...Array.from( { length: 9 }, () => card( 9, 2, false ) ), card( 1, 0, false ) ]; // dealt from the end
	const game = table( [ [ ...run( 13, 2, 0 ) ] ], stock );
	assert.equal( game.deal(), true );
	assert.deepEqual( game.tableau[ 0 ], [] );
	assert.deepEqual( game.completed, [ 0 ] );
	assert.equal( game.score, START_SCORE - 1 + RUN_BONUS );
} );

test( 'undo walks back several moves, completed runs included', () => {
	const game = table( [ [ card( 4, 3, false ), ...run( 13, 6, 1 ) ], [ card( 9, 0 ), ...run( 5, 1, 1 ) ], [ card( 10, 2 ) ] ] );
	const start = game.save();
	assert.equal( game.move( 1, 0, 2 ), false ); // 9 + the hearts are not one run
	assert.equal( game.move( 1, 1, 0 ), true );
	assert.equal( game.move( 1, 0, 2 ), true );
	assert.equal( game.undo(), true );
	assert.equal( game.undo(), true );
	assert.deepEqual( game.save(), start );
	assert.equal( game.undo(), false );
} );

test( 'the game is won when all eight runs are complete', () => {
	const game = table( [ [ ...run( 13, 2, 0 ) ], [ card( 1, 0 ) ] ] );
	game.completed = [ 0, 0, 0, 0, 0, 0, 0 ];
	game.tableau = game.tableau.map( ( column, i ) => ( i < 2 ? column : [] ) );
	assert.equal( game.won, false );
	assert.equal( game.move( 1, 0, 0 ), true );
	assert.equal( game.completed.length, RUNS );
	assert.equal( game.won, true );
} );

test( 'save and restore round-trip a game', () => {
	const game = new SpiderGame( 2 );
	game.deal();
	const restored = SpiderGame.restore( JSON.parse( JSON.stringify( game.save() ) ) );
	assert.ok( restored );
	assert.deepEqual( restored.save(), game.save() );
	assert.equal( restored.suits, 2 );
	assert.equal( restored.canUndo, false );
} );

test( 'restore refuses anything but a complete, consistent game', () => {
	const good = new SpiderGame( 2 ).save();
	const broken = [
		null,
		{},
		{ ...good, suits: 3 },
		{ ...good, score: 'lots' },
		{ ...good, moves: -1 },
		{ ...good, stock: good.stock.slice( 1 ) },
		{ ...good, stock: [ ...good.stock.slice( 1 ), { ...good.stock[ 0 ], rank: good.stock[ 0 ].rank === 1 ? 2 : 1 } ] },
		{ ...good, stock: [ ...good.stock.slice( 1 ), { ...good.stock[ 0 ], suit: 3 } ] },
		{ ...good, tableau: good.tableau.slice( 1 ) },
		{ ...good, completed: [ 0 ] },
		{ ...good, stock: good.stock.slice( 5 ), tableau: [ good.stock.slice( 0, 5 ), ...good.tableau.slice( 1 ) ], completed: [] },
	];
	for ( const data of broken ) {
		assert.equal( SpiderGame.restore( data ), null );
	}
} );

test( 'a hint names a legal move, preferring a same-suit target', () => {
	const game = table( [ [ card( 1, 3, false ), card( 6, 2 ) ], [ card( 7, 0 ) ], [ card( 7, 2 ) ] ] );
	game.tableau = game.tableau.map( ( column, i ) => ( i < 3 ? column : [ card( 13, 3 ) ] ) );
	const hint = game.hint();
	assert.deepEqual( hint, { from: 0, index: 1, to: 2 } );
	assert.equal( game.move( hint.from, hint.index, hint.to ), true );
} );

test( 'no hint when nothing useful can move', () => {
	const game = table( [] );
	game.tableau = game.tableau.map( ( _, i ) => [ card( 3, 0, false ), card( 13, i % 4 ) ] );
	assert.equal( game.hint(), null );
} );
