import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FreeCellGame, MAX_DEAL, dealCards, isSafeHome } from '../../src/freecell/FreeCellGame.js';

const card = ( suit, rank ) => ( { suit, rank } );
const NAMES = 'A23456789TJQK';
const SUIT_OF = { S: 0, H: 1, D: 2, C: 3 };
/** "QH" → {suit 1, rank 12}. */
const parse = ( text ) => card( SUIT_OF[ text[ 1 ] ], NAMES.indexOf( text[ 0 ] ) + 1 );

/** An empty board with all four foundations full, so a test can place only the cards it needs. */
function emptyGame() {
	const game = new FreeCellGame( 1 );
	game.columns = Array.from( { length: 8 }, () => [] );
	game.cells = [ null, null, null, null ];
	game.foundations = [ 13, 13, 13, 13 ];
	return game;
}

test( 'deal 1 matches the classic numbered deal', () => {
	const game = new FreeCellGame( 1 );
	const firstRow = game.columns.map( ( column ) => column[ 0 ] );
	assert.deepEqual( firstRow, [ 'JD', '2D', '9H', 'JC', '5D', '7H', '7C', '5H' ].map( parse ) );
	assert.deepEqual( game.columns.map( ( column ) => column.length ), [ 7, 7, 7, 7, 6, 6, 6, 6 ] );
	assert.deepEqual( game.columns[ 0 ].at( -1 ), parse( '6S' ) );
} );

test( 'every deal holds each card once and the same number gives the same layout', () => {
	for ( const deal of [ 1, 617, 11982, MAX_DEAL ] ) {
		const cards = dealCards( deal );
		assert.equal( new Set( cards.map( ( c ) => c.suit * 13 + c.rank ) ).size, 52 );
		assert.deepEqual( dealCards( deal ), cards );
	}
	assert.notDeepEqual( dealCards( 2 ), dealCards( 1 ) );
} );

test( 'bad deal numbers throw a RangeError', () => {
	for ( const bad of [ 0, -1, 1.5, MAX_DEAL + 1, '3', null ] ) {
		assert.throws( () => dealCards( bad ), RangeError );
		assert.throws( () => new FreeCellGame( bad ), RangeError );
	}
} );

test( 'a new game is empty above the tableau', () => {
	const game = new FreeCellGame( 5 );
	assert.equal( game.deal, 5 );
	assert.deepEqual( game.cells, [ null, null, null, null ] );
	assert.deepEqual( game.foundations, [ 0, 0, 0, 0 ] );
	assert.equal( game.moves, 0 );
	assert.equal( game.won, false );
	assert.equal( game.canUndo, false );
} );

test( 'a card moves onto one a rank higher of the other colour, not the same colour', () => {
	const game = emptyGame();
	game.columns[ 0 ] = [ parse( '9H' ) ];
	game.columns[ 1 ] = [ parse( '9S' ) ];
	game.columns[ 2 ] = [ parse( '8S' ) ];
	assert.equal( game.move( { pile: 'column', index: 2, card: 0 }, { pile: 'column', index: 1 } ), false );
	assert.equal( game.move( { pile: 'column', index: 2, card: 0 }, { pile: 'column', index: 0 } ), true );
	assert.deepEqual( game.columns[ 0 ], [ parse( '9H' ), parse( '8S' ) ] );
	assert.deepEqual( game.columns[ 2 ], [] );
	assert.equal( game.moves, 1 );
} );

test( 'free cells hold one card each; any card goes to an empty column', () => {
	const game = emptyGame();
	game.columns[ 0 ] = [ parse( 'KH' ), parse( 'QS' ) ];
	assert.equal( game.move( { pile: 'column', index: 0, card: 1 }, { pile: 'cell', index: 2 } ), true );
	assert.deepEqual( game.cells[ 2 ], parse( 'QS' ) );
	assert.equal( game.move( { pile: 'column', index: 0, card: 0 }, { pile: 'cell', index: 2 } ), false );
	assert.equal( game.move( { pile: 'cell', index: 2 }, { pile: 'column', index: 5 } ), true );
	assert.equal( game.cells[ 2 ], null );
	assert.deepEqual( game.columns[ 5 ], [ parse( 'QS' ) ] );
} );

test( 'foundations build up by suit from the ace', () => {
	const game = emptyGame();
	game.foundations = [ 0, 0, 13, 13 ];
	game.columns[ 0 ] = [ parse( '3S' ), parse( '2S' ) ];
	game.cells[ 0 ] = parse( 'AS' );
	game.columns[ 1 ] = [ parse( 'AH' ) ];
	assert.equal( game.move( { pile: 'column', index: 0, card: 1 }, { pile: 'foundation', index: 0 } ), false, '2S before AS' );
	assert.equal( game.move( { pile: 'column', index: 1, card: 0 }, { pile: 'foundation', index: 0 } ), false, 'AH on spades' );
	assert.equal( game.move( { pile: 'cell', index: 0 }, { pile: 'foundation', index: 0 } ), true );
	assert.equal( game.move( { pile: 'column', index: 0, card: 1 }, { pile: 'foundation', index: 0 } ), true );
	assert.equal( game.foundations[ 0 ], 2 );
	assert.equal( game.move( { pile: 'column', index: 1, card: 0 }, { pile: 'foundation', index: 1 } ), true );
} );

test( 'the run size is limited by free cells and empty columns, halved onto an empty column', () => {
	const game = emptyGame();
	assert.equal( game.maxRun( false ), 5 * 2 ** 8 );
	game.columns.forEach( ( column, index ) => column.push( card( 0, index + 1 ) ) );
	assert.equal( game.maxRun( false ), 5 );
	game.cells = [ card( 1, 1 ), card( 1, 2 ), null, null ];
	assert.equal( game.maxRun( false ), 3 );
	game.columns[ 7 ] = [];
	assert.equal( game.maxRun( false ), 6 );
	assert.equal( game.maxRun( true ), 3 );
} );

test( 'a run moves as one when there is room, and is refused when it is too long', () => {
	const game = emptyGame();
	game.columns[ 0 ] = [ 'KH', 'QS', 'JH', 'TS', '9H' ].map( parse );
	game.columns[ 1 ] = [ parse( 'QC' ) ];
	for ( let index = 2; index < 8; index++ ) {
		game.columns[ index ] = [ card( 3, index ) ];
	}
	game.cells = [ card( 2, 2 ), card( 2, 3 ), card( 2, 4 ), card( 2, 5 ) ];
	const jack = { pile: 'column', index: 0, card: 2 };
	assert.equal( game.move( jack, { pile: 'column', index: 1 } ), false, 'no free cell: one card at a time' );
	game.cells[ 0 ] = null;
	game.cells[ 1 ] = null;
	assert.equal( game.move( { pile: 'column', index: 0, card: 3 }, { pile: 'cell', index: 0 } ), false, 'only one card fits a cell' );
	assert.equal( game.move( jack, { pile: 'column', index: 1 } ), true, 'two free cells: three cards' );
	assert.deepEqual( game.columns[ 1 ], [ 'QC', 'JH', 'TS', '9H' ].map( parse ) );
	assert.deepEqual( game.columns[ 0 ], [ 'KH', 'QS' ].map( parse ) );
	assert.equal( game.moves, 1 );
} );

test( 'only an ordered run can be lifted', () => {
	const game = emptyGame();
	game.columns[ 0 ] = [ parse( '9H' ), parse( '8S' ), parse( '7S' ) ];
	assert.equal( game.lift( { pile: 'column', index: 0, card: 0 } ), null );
	assert.deepEqual( game.lift( { pile: 'column', index: 0, card: 2 } ), [ parse( '7S' ) ] );
	assert.equal( game.runStart( 0 ), 2 );
	game.columns[ 0 ][ 2 ] = parse( '7D' );
	assert.equal( game.runStart( 0 ), 0 );
	assert.equal( game.lift( { pile: 'column', index: 9, card: 0 } ), null );
	assert.equal( game.lift( { pile: 'cell', index: 0 } ), null );
	assert.equal( game.lift( { pile: 'foundation', index: 0 } ), null, 'cards never come back from a foundation' );
	assert.equal( game.lift( null ), null );
} );

test( 'a card is safe to send home once both lower cards of the other colour are up', () => {
	assert.equal( isSafeHome( parse( 'AS' ), [ 0, 0, 0, 0 ] ), true );
	assert.equal( isSafeHome( parse( '2S' ), [ 1, 0, 0, 0 ] ), true );
	assert.equal( isSafeHome( parse( '3S' ), [ 2, 1, 2, 2 ] ), false );
	assert.equal( isSafeHome( parse( '3S' ), [ 2, 2, 2, 0 ] ), true );
	assert.equal( isSafeHome( parse( '5H' ), [ 4, 4, 4, 3 ] ), false );
	assert.equal( isSafeHome( parse( '5H' ), [ 4, 4, 0, 4 ] ), true );
} );

test( 'auto-play sends safe cards home and stops at unsafe ones', () => {
	const game = emptyGame();
	game.foundations = [ 0, 0, 0, 0 ];
	game.columns[ 0 ] = [ parse( '2S' ), parse( 'AS' ) ];
	game.cells[ 0 ] = parse( 'AH' );
	game.columns[ 1 ] = [ parse( '3S' ) ];
	const rest = [];
	for ( let suit = 0; suit < 4; suit++ ) {
		for ( let rank = 1; rank <= 13; rank++ ) {
			if ( ! ( ( suit === 0 && rank <= 3 ) || ( suit === 1 && rank === 1 ) ) ) {
				rest.push( card( suit, rank ) );
			}
		}
	}
	game.columns[ 2 ] = rest.reverse();
	const moved = game.autoPlay();
	assert.deepEqual( game.foundations, [ 2, 1, 0, 0 ] );
	assert.equal( moved.length, 3 );
	assert.deepEqual( game.columns[ 1 ], [ parse( '3S' ) ], '3S waits for the red twos' );
	assert.equal( game.cells[ 0 ], null );
} );

test( 'sendHome tries the foundation, then a free cell', () => {
	const game = emptyGame();
	game.foundations = [ 0, 5, 13, 13 ];
	game.columns[ 0 ] = [ parse( 'AS' ) ];
	game.columns[ 1 ] = [ parse( 'KH' ) ];
	assert.equal( game.sendHome( { pile: 'column', index: 0, card: 0 } ), true );
	assert.equal( game.foundations[ 0 ], 1 );
	assert.equal( game.sendHome( { pile: 'column', index: 1, card: 0 } ), true );
	assert.deepEqual( game.cells[ 0 ], parse( 'KH' ) );
	assert.equal( game.sendHome( { pile: 'cell', index: 0 } ), false, 'a free-cell card does not hop to another cell' );
} );

test( 'undo steps back one move, including the auto-play that followed it', () => {
	const game = new FreeCellGame( 1 );
	const before = JSON.stringify( game.save() );
	assert.equal( game.move( { pile: 'column', index: 0, card: 6 }, { pile: 'cell', index: 0 } ), true );
	game.autoPlay();
	assert.equal( game.canUndo, true );
	assert.equal( game.undo(), true );
	assert.equal( JSON.stringify( game.save() ), before );
	assert.equal( game.undo(), false );
} );

test( 'refused moves change nothing and are not counted', () => {
	const game = new FreeCellGame( 1 );
	const before = JSON.stringify( game.save() );
	assert.equal( game.move( { pile: 'column', index: 0, card: 0 }, { pile: 'column', index: 1 } ), false );
	assert.equal( game.move( { pile: 'column', index: 0, card: 6 }, { pile: 'column', index: 0 } ), false );
	assert.equal( game.move( { pile: 'column', index: 0, card: 6 }, { pile: 'nowhere', index: 0 } ), false );
	assert.equal( game.move( { pile: 'cell', index: 0 }, { pile: 'column', index: 0 } ), false );
	assert.equal( JSON.stringify( game.save() ), before );
	assert.equal( game.canUndo, false );
} );

test( 'the game is won when every foundation reaches the king', () => {
	const game = emptyGame();
	assert.equal( game.won, true );
	game.foundations[ 3 ] = 12;
	game.cells[ 1 ] = card( 3, 13 );
	assert.equal( game.won, false );
	game.autoPlay();
	assert.equal( game.won, true );
} );

test( 'save and restore round-trip; broken saves are rejected', () => {
	const game = new FreeCellGame( 42 );
	game.move( { pile: 'column', index: 7, card: 5 }, { pile: 'cell', index: 3 } );
	const copy = FreeCellGame.restore( JSON.parse( JSON.stringify( game.save() ) ) );
	assert.deepEqual( copy.save(), game.save() );
	assert.equal( copy.deal, 42 );
	assert.equal( copy.canUndo, false );

	const saved = game.save();
	assert.equal( FreeCellGame.restore( null ), null );
	assert.equal( FreeCellGame.restore( { ...saved, moves: -1 } ), null );
	assert.equal( FreeCellGame.restore( { ...saved, deal: 0 } ), null );
	assert.equal( FreeCellGame.restore( { ...saved, cells: [ null, null, null ] } ), null );
	assert.equal( FreeCellGame.restore( { ...saved, foundations: [ 1, 0, 0, 0 ] } ), null, 'the ace is counted twice' );
	const duplicate = structuredClone( saved );
	duplicate.columns[ 0 ][ 0 ] = duplicate.columns[ 1 ][ 0 ];
	assert.equal( FreeCellGame.restore( duplicate ), null );
	const badCard = structuredClone( saved );
	badCard.columns[ 0 ][ 0 ] = { suit: 4, rank: 1 };
	assert.equal( FreeCellGame.restore( badCard ), null );
} );
