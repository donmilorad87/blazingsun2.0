import assert from 'node:assert/strict';
import { test } from 'node:test';
import { KlondikeGame, isRed } from '../../src/solitaire/KlondikeGame.js';

const card = ( suit, rank, up = true ) => ( { suit, rank, up } );

/** A game with empty piles, to set up exact positions. */
function emptyGame() {
	const game = new KlondikeGame();
	game.tableau = [ [], [], [], [], [], [], [] ];
	game.foundations = [ [], [], [], [] ];
	game.stock = [];
	game.waste = [];
	return game;
}

test( 'a new deal: 1 to 7 cards per column with only the top one face up, 24 in the stock', () => {
	const game = new KlondikeGame();
	assert.deepEqual( game.tableau.map( ( column ) => column.length ), [ 1, 2, 3, 4, 5, 6, 7 ] );
	for ( const column of game.tableau ) {
		assert.deepEqual( column.map( ( c ) => c.up ), column.map( ( _, i ) => i === column.length - 1 ) );
	}
	assert.equal( game.stock.length, 24 );
	assert.ok( game.stock.every( ( c ) => ! c.up ) );
	const all = [ ...game.tableau.flat(), ...game.stock ].map( ( c ) => `${ c.suit }-${ c.rank }` );
	assert.equal( new Set( all ).size, 52 );
	assert.equal( game.won, false );
} );

test( 'hearts and diamonds are red', () => {
	assert.deepEqual( [ 0, 1, 2, 3 ].map( isRed ), [ false, true, true, false ] );
} );

test( 'drawing turns one card to the waste; an empty stock takes the waste back', () => {
	const game = emptyGame();
	game.stock = [ card( 0, 1, false ), card( 0, 2, false ) ];
	assert.equal( game.draw(), true );
	assert.deepEqual( game.waste, [ card( 0, 2 ) ] );
	game.draw();
	assert.equal( game.stock.length, 0 );
	assert.equal( game.draw(), true );
	assert.deepEqual( game.stock, [ card( 0, 1, false ), card( 0, 2, false ) ] );
	assert.equal( game.waste.length, 0 );
	game.stock = [];
	assert.equal( game.draw(), false );
} );

test( 'a card goes on the next higher card of the other colour', () => {
	const game = emptyGame();
	game.tableau[ 0 ] = [ card( 0, 8 ) ];
	game.waste = [ card( 1, 7 ) ];
	assert.equal( game.move( { pile: 'waste' }, { pile: 'tableau', index: 0 } ), true );
	assert.equal( game.tableau[ 0 ].length, 2 );
	game.waste = [ card( 3, 6 ) ];
	assert.equal( game.move( { pile: 'waste' }, { pile: 'tableau', index: 0 } ), true );
	game.waste = [ card( 2, 5 ) ];
	game.tableau[ 1 ] = [ card( 0, 6 ) ];
	game.waste = [ card( 3, 5 ) ];
	assert.equal( game.move( { pile: 'waste' }, { pile: 'tableau', index: 1 } ), false, 'same colour' );
	game.waste = [ card( 1, 4 ) ];
	assert.equal( game.move( { pile: 'waste' }, { pile: 'tableau', index: 1 } ), false, 'not one lower' );
} );

test( 'only a king goes on an empty column', () => {
	const game = emptyGame();
	game.waste = [ card( 0, 12 ) ];
	assert.equal( game.move( { pile: 'waste' }, { pile: 'tableau', index: 3 } ), false );
	game.waste = [ card( 0, 13 ) ];
	assert.equal( game.move( { pile: 'waste' }, { pile: 'tableau', index: 3 } ), true );
} );

test( 'a run of face-up cards moves together and the card under it turns face up', () => {
	const game = emptyGame();
	game.tableau[ 0 ] = [ card( 2, 3, false ), card( 0, 9 ), card( 1, 8 ), card( 3, 7 ) ];
	game.tableau[ 1 ] = [ card( 1, 10 ) ];
	assert.equal( game.move( { pile: 'tableau', index: 0, card: 1 }, { pile: 'tableau', index: 1 } ), true );
	assert.deepEqual( game.tableau[ 1 ].map( ( c ) => c.rank ), [ 10, 9, 8, 7 ] );
	assert.deepEqual( game.tableau[ 0 ], [ card( 2, 3 ) ] );
	assert.equal( game.moves, 1 );
} );

test( 'face-down cards and broken runs cannot be moved', () => {
	const game = emptyGame();
	game.tableau[ 0 ] = [ card( 0, 13, false ), card( 1, 12 ) ];
	assert.equal( game.move( { pile: 'tableau', index: 0, card: 0 }, { pile: 'tableau', index: 1 } ), false );
	game.tableau[ 2 ] = [ card( 0, 13 ), card( 3, 12 ) ];
	assert.equal( game.move( { pile: 'tableau', index: 2, card: 0 }, { pile: 'tableau', index: 1 } ), false, 'black on black is not a run' );
} );

test( 'foundations build up by suit from the ace; one card at a time', () => {
	const game = emptyGame();
	game.waste = [ card( 1, 2 ) ];
	assert.equal( game.toFoundation( { pile: 'waste' } ), false );
	game.waste = [ card( 1, 2 ), card( 1, 1 ) ];
	assert.equal( game.toFoundation( { pile: 'waste' } ), true );
	assert.equal( game.toFoundation( { pile: 'waste' } ), true );
	assert.deepEqual( game.foundations[ 1 ].map( ( c ) => c.rank ), [ 1, 2 ] );
	game.tableau[ 0 ] = [ card( 1, 4 ), card( 0, 3 ) ];
	assert.equal( game.toFoundation( { pile: 'tableau', index: 0, card: 0 } ), false, 'not the top card' );
} );

test( 'the top card of a foundation can come back to the tableau', () => {
	const game = emptyGame();
	game.foundations[ 1 ] = [ card( 1, 1 ), card( 1, 2 ) ];
	game.tableau[ 0 ] = [ card( 0, 3 ) ];
	assert.equal( game.move( { pile: 'foundation', index: 1 }, { pile: 'tableau', index: 0 } ), true );
	assert.equal( game.foundations[ 1 ].length, 1 );
} );

test( 'the game is won when every card is on the foundations', () => {
	const game = emptyGame();
	for ( let suit = 0; suit < 4; suit++ ) {
		game.foundations[ suit ] = Array.from( { length: 13 }, ( _, i ) => card( suit, i + 1 ) );
	}
	game.foundations[ 3 ].pop();
	game.waste = [ card( 3, 13 ) ];
	assert.equal( game.won, false );
	game.toFoundation( { pile: 'waste' } );
	assert.equal( game.won, true );
} );

test( 'bad positions are refused, not thrown', () => {
	const game = emptyGame();
	assert.equal( game.move( { pile: 'waste' }, { pile: 'tableau', index: 0 } ), false );
	assert.equal( game.move( { pile: 'tableau', index: 9, card: 0 }, { pile: 'tableau', index: 0 } ), false );
	assert.equal( game.move( { pile: 'nope' }, { pile: 'tableau', index: 0 } ), false );
	assert.equal( game.move( { pile: 'waste' }, { pile: 'foundation', index: 0 } ), false );
} );

test( 'a game can be saved and restored; broken data is refused', () => {
	const game = new KlondikeGame();
	game.draw();
	const copy = KlondikeGame.restore( JSON.parse( JSON.stringify( game.save() ) ) );
	assert.deepEqual( copy.save(), game.save() );
	assert.equal( KlondikeGame.restore( null ), null );
	assert.equal( KlondikeGame.restore( { ...game.save(), stock: [] } ), null, 'cards missing' );
	assert.equal( KlondikeGame.restore( { ...game.save(), moves: -1 } ), null );
} );

test( 'undo takes back draws and moves, one at a time, and refuses when there is nothing to undo', () => {
	const game = emptyGame();
	assert.equal( game.undo(), false );
	game.stock = [ card( 1, 12, false ) ];
	game.tableau[ 0 ] = [ card( 2, 4, false ), card( 0, 13 ) ];
	game.draw();
	assert.equal( game.move( { pile: 'waste' }, { pile: 'tableau', index: 0 } ), true );
	assert.equal( game.undo(), true );
	assert.deepEqual( game.waste, [ card( 1, 12 ) ] );
	assert.deepEqual( game.tableau[ 0 ], [ card( 2, 4, false ), card( 0, 13 ) ] );
	assert.equal( game.moves, 1 );
	assert.equal( game.undo(), true );
	assert.deepEqual( game.stock, [ card( 1, 12, false ) ] );
	assert.equal( game.moves, 0 );
	assert.equal( game.undo(), false );
} );

test( 'undo turns a revealed card face down again; a refused move leaves nothing to undo', () => {
	const game = emptyGame();
	game.tableau[ 0 ] = [ card( 2, 4, false ), card( 0, 13 ) ];
	assert.equal( game.move( { pile: 'tableau', index: 0, card: 1 }, { pile: 'tableau', index: 1 } ), true );
	assert.equal( game.tableau[ 0 ][ 0 ].up, true );
	assert.equal( game.move( { pile: 'tableau', index: 0, card: 0 }, { pile: 'tableau', index: 2 } ), false );
	game.undo();
	assert.equal( game.tableau[ 0 ][ 0 ].up, false );
	assert.equal( game.undo(), false );
} );

test( 'the game can finish itself once no card is hidden', () => {
	const game = emptyGame();
	game.tableau[ 0 ] = [ card( 1, 2 ), card( 0, 1 ) ];
	game.tableau[ 1 ] = [ card( 1, 1 ) ];
	game.stock = [ card( 0, 2, false ) ];
	assert.equal( game.finishable, false, 'the stock still hides a card' );
	game.stock = [];
	game.tableau[ 0 ][ 0 ].up = false;
	assert.equal( game.finishable, false, 'a face-down card' );
	game.tableau[ 0 ][ 0 ].up = true;
	assert.equal( game.finishable, true );
	assert.deepEqual( game.autoMove(), { pile: 'tableau', index: 0, card: 1 } );
	assert.equal( game.toFoundation( game.autoMove() ), true );
	assert.equal( game.toFoundation( game.autoMove() ), true );
	assert.equal( game.toFoundation( game.autoMove() ), true );
	assert.equal( game.autoMove(), null );
	assert.equal( game.finishable, false, 'nothing left to finish' );
} );

test( 'the waste top counts for finishing too', () => {
	const game = emptyGame();
	game.waste = [ card( 3, 1 ) ];
	assert.equal( game.finishable, true );
	assert.deepEqual( game.autoMove(), { pile: 'waste' } );
} );

test( 'draw three turns up to three cards, the last one turned on top, and recycles like draw one', () => {
	const game = new KlondikeGame( Math.random, 3 );
	assert.equal( game.drawCount, 3 );
	game.tableau = [ [], [], [], [], [], [], [] ];
	game.stock = [ card( 0, 1, false ), card( 0, 2, false ), card( 0, 3, false ), card( 0, 4, false ) ];
	assert.equal( game.draw(), true );
	assert.deepEqual( game.waste, [ card( 0, 4 ), card( 0, 3 ), card( 0, 2 ) ] );
	assert.equal( game.moves, 1 );
	assert.deepEqual( game.lift( { pile: 'waste' } ), [ card( 0, 2 ) ], 'only the top waste card plays' );
	game.draw();
	assert.deepEqual( game.waste.map( ( c ) => c.rank ), [ 4, 3, 2, 1 ], 'fewer than three left: draws what is there' );
	game.draw();
	assert.deepEqual( game.stock, [ card( 0, 1, false ), card( 0, 2, false ), card( 0, 3, false ), card( 0, 4, false ) ] );
	assert.equal( game.undo(), true );
	game.undo();
	assert.equal( game.waste.length, 3 );
	game.undo();
	assert.equal( game.waste.length, 0 );
	assert.equal( game.stock.length, 4 );
} );

test( 'only draw one or draw three', () => {
	assert.equal( new KlondikeGame().drawCount, 1 );
	assert.throws( () => new KlondikeGame( Math.random, 2 ), RangeError );
	assert.throws( () => new KlondikeGame( Math.random, '3' ), RangeError );
} );

test( 'the draw mode is saved; older saves without it are draw one; a bad mode is refused', () => {
	const game = new KlondikeGame( Math.random, 3 );
	const copy = KlondikeGame.restore( JSON.parse( JSON.stringify( game.save() ) ) );
	assert.equal( copy.drawCount, 3 );
	const { drawCount, ...old } = game.save();
	assert.equal( drawCount, 3 );
	assert.equal( KlondikeGame.restore( old ).drawCount, 1 );
	assert.equal( KlondikeGame.restore( { ...game.save(), drawCount: 2 } ), null );
} );

/** An empty Vegas game: the score starts at the $52 stake. */
function emptyVegas( drawCount = 1 ) {
	const game = new KlondikeGame( Math.random, drawCount, true );
	game.tableau = [ [], [], [], [], [], [], [] ];
	game.foundations = [ [], [], [], [] ];
	game.stock = [];
	game.waste = [];
	return game;
}

test( 'standard games have no stake and no pass limit', () => {
	const game = new KlondikeGame();
	assert.equal( game.vegas, false );
	assert.equal( game.score, 0 );
	assert.equal( game.passLimit, Infinity );
	assert.throws( () => new KlondikeGame( Math.random, 1, 'yes' ), RangeError );
} );

test( 'vegas: a game costs $52, a card onto a foundation pays $5, a card taken back off one costs $5', () => {
	const game = emptyVegas();
	assert.equal( game.vegas, true );
	assert.equal( game.score, -52 );
	game.waste = [ card( 1, 1 ) ];
	assert.equal( game.toFoundation( { pile: 'waste' } ), true );
	assert.equal( game.score, -47 );
	game.foundations[ 0 ] = [ card( 0, 1 ), card( 0, 2 ) ];
	game.tableau[ 0 ] = [ card( 1, 3 ) ];
	assert.equal( game.move( { pile: 'foundation', index: 0 }, { pile: 'tableau', index: 0 } ), true );
	assert.equal( game.score, -52 );
	game.tableau[ 1 ] = [ card( 0, 13 ) ];
	assert.equal( game.move( { pile: 'tableau', index: 1, card: 0 }, { pile: 'tableau', index: 2 } ), true );
	assert.equal( game.score, -52, 'tableau moves pay nothing' );
	game.undo();
	game.undo();
	assert.equal( game.score, -47, 'undo gives the score back' );
	game.undo();
	assert.equal( game.score, -52 );
} );

test( 'vegas draw one: a single pass through the stock, no recycling', () => {
	const game = emptyVegas( 1 );
	assert.equal( game.passLimit, 1 );
	assert.equal( game.pass, 1 );
	game.stock = [ card( 0, 5, false ) ];
	game.draw();
	assert.equal( game.draw(), false, 'no second pass' );
	assert.equal( game.waste.length, 1 );
	assert.equal( game.canRecycle, false );
} );

test( 'vegas draw three: three passes; undo gives a pass back', () => {
	const game = emptyVegas( 3 );
	assert.equal( game.passLimit, 3 );
	game.stock = [ card( 0, 5, false ) ];
	game.draw();
	assert.equal( game.canRecycle, true );
	assert.equal( game.draw(), true );
	assert.equal( game.pass, 2 );
	game.draw();
	game.draw();
	assert.equal( game.pass, 3 );
	game.draw();
	assert.equal( game.canRecycle, false );
	assert.equal( game.draw(), false );
	game.undo();
	game.undo();
	assert.equal( game.pass, 2 );
} );

test( 'standard games recycle without limit', () => {
	const game = emptyGame();
	game.stock = [ card( 0, 5, false ) ];
	for ( let i = 0; i < 10; i++ ) {
		assert.equal( game.draw(), true );
	}
	assert.equal( game.canRecycle, false, 'the stock is not empty' );
	game.draw();
	assert.equal( game.canRecycle, true );
} );

test( 'vegas mode, pass and score survive save and restore; old saves are standard; bad values are refused', () => {
	const game = new KlondikeGame( Math.random, 3, true );
	game.stock.splice( 0 ).forEach( ( c ) => {
		c.up = true;
		game.waste.push( c );
	} );
	game.draw();
	game.score = -37;
	const copy = KlondikeGame.restore( JSON.parse( JSON.stringify( game.save() ) ) );
	assert.deepEqual( [ copy.vegas, copy.pass, copy.score, copy.drawCount ], [ true, 2, -37, 3 ] );
	const { vegas, score, pass, ...old } = game.save();
	assert.deepEqual( [ vegas, score, pass ], [ true, -37, 2 ] );
	const standard = KlondikeGame.restore( old );
	assert.deepEqual( [ standard.vegas, standard.score, standard.pass ], [ false, 0, 1 ] );
	assert.equal( KlondikeGame.restore( { ...game.save(), pass: 4 } ), null, 'more passes than allowed' );
	assert.equal( KlondikeGame.restore( { ...game.save(), pass: 0 } ), null );
	assert.equal( KlondikeGame.restore( { ...game.save(), score: 1.5 } ), null );
	assert.equal( KlondikeGame.restore( { ...game.save(), vegas: 'no' } ), null );
} );

test( 'restart deals the same layout again: same cards, full stock, no moves, no undo', () => {
	const game = new KlondikeGame( Math.random, 3 );
	const dealt = game.save();
	game.draw();
	game.draw();
	game.tableau[ 6 ].pop();
	assert.equal( game.restart(), true );
	const again = game.save();
	assert.deepEqual( again.tableau, dealt.tableau );
	assert.deepEqual( again.stock, dealt.stock );
	assert.deepEqual( again.waste, [] );
	assert.deepEqual( again.foundations, [ [], [], [], [] ] );
	assert.equal( game.moves, 0 );
	assert.equal( game.pass, 1 );
	assert.equal( game.drawCount, 3 );
	assert.equal( game.undo(), false );
} );

test( 'a vegas restart pays the stake again', () => {
	const game = new KlondikeGame( Math.random, 1, true );
	game.score = 13;
	game.restart();
	assert.equal( game.score, -52 );
	assert.equal( game.vegas, true );
} );

test( 'the starting layout survives save and restore; old saves without it cannot restart; a broken one is refused', () => {
	const game = new KlondikeGame();
	const dealt = game.save();
	game.draw();
	const copy = KlondikeGame.restore( JSON.parse( JSON.stringify( game.save() ) ) );
	assert.equal( copy.restart(), true );
	assert.deepEqual( copy.save().stock, dealt.stock );
	const { initial, ...old } = game.save();
	assert.ok( initial );
	const legacy = KlondikeGame.restore( old );
	assert.equal( legacy.canRestart, false );
	assert.equal( legacy.restart(), false );
	assert.equal( legacy.moves, 1, 'a refused restart changes nothing' );
	assert.equal( KlondikeGame.restore( { ...game.save(), initial: { tableau: initial.tableau, stock: [] } } ), null, 'cards missing' );
	assert.equal( KlondikeGame.restore( { ...game.save(), initial: 'x' } ), null );
} );
