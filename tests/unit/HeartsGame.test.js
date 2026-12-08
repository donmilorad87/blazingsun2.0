import assert from 'node:assert/strict';
import { test } from 'node:test';
import { HeartsGame, SPADES, HEARTS, DIAMONDS, CLUBS, PASS_OFFSETS, cardPoints, scoreHand } from '../../src/hearts/HeartsGame.js';

const RANK_CODES = { T: 10, J: 11, Q: 12, K: 13, A: 14 };
const SUIT_CODES = { S: SPADES, H: HEARTS, D: DIAMONDS, C: CLUBS };

/** 'QS' → queen of spades, 'TH' → ten of hearts. */
const card = ( code ) => ( { suit: SUIT_CODES[ code[ 1 ] ], rank: RANK_CODES[ code[ 0 ] ] ?? Number( code[ 0 ] ) } );
const cards = ( codes ) => codes.split( ' ' ).map( card );
const suitCards = ( suit ) => Array.from( { length: 13 }, ( _, i ) => ( { suit, rank: i + 2 } ) );

/** A game in the play phase with the given hands, `leader` to lead. */
function playing( hands, leader = 0, tricksPlayed = 0 ) {
	const game = new HeartsGame();
	game.hands = hands;
	game.phase = 'play';
	game.leader = leader;
	game.turn = leader;
	game.tricksPlayed = tricksPlayed;
	game.trick = [];
	return game;
}

/** One-suit hands: South clubs, West diamonds, North spades, East hearts. */
const oneSuitHands = () => [ suitCards( CLUBS ), suitCards( DIAMONDS ), suitCards( SPADES ), suitCards( HEARTS ) ];

test( 'a new game deals 52 distinct cards, 13 each, sorted, and starts by passing left', () => {
	const game = new HeartsGame();
	assert.equal( game.hands.length, 4 );
	const seen = new Set();
	for ( const hand of game.hands ) {
		assert.equal( hand.length, 13 );
		for ( const { suit, rank } of hand ) {
			assert.ok( suit >= 0 && suit <= 3 && rank >= 2 && rank <= 14 );
			seen.add( `${ suit }-${ rank }` );
		}
	}
	assert.equal( seen.size, 52 );
	assert.equal( game.phase, 'pass' );
	assert.equal( game.passOffset, 1 );
	assert.deepEqual( game.scores, [ 0, 0, 0, 0 ] );
} );

test( 'the random source decides the deal', () => {
	const a = new HeartsGame( () => 0.3 );
	const b = new HeartsGame( () => 0.3 );
	assert.deepEqual( a.hands, b.hands );
	assert.notDeepEqual( a.hands, new HeartsGame( () => 0.7 ).hands );
} );

test( 'passing cycles left, right, across, then no pass', () => {
	assert.deepEqual( PASS_OFFSETS, [ 1, 3, 2, 0 ] );
	const game = new HeartsGame();
	game.handNumber = 3;
	game.deal();
	assert.equal( game.passOffset, 0 );
	assert.equal( game.phase, 'play' );
	assert.deepEqual( game.hands[ game.turn ][ 0 ], card( '2C' ) );
} );

test( 'passing moves each player\'s three cards to the target, then the 2♣ holder leads it', () => {
	const game = new HeartsGame();
	const before = game.hands.map( ( hand ) => [ ...hand ] );
	const choices = before.map( ( hand ) => hand.slice( -3 ) );
	game.pass( choices );
	for ( let player = 0; player < 4; player++ ) {
		const target = ( player + 1 ) % 4;
		for ( const given of choices[ player ] ) {
			assert.ok( game.hands[ target ].some( ( c ) => c.suit === given.suit && c.rank === given.rank ) );
			assert.ok( ! game.hands[ player ].some( ( c ) => c.suit === given.suit && c.rank === given.rank ) );
		}
		assert.equal( game.hands[ player ].length, 13 );
	}
	assert.equal( game.phase, 'play' );
	assert.deepEqual( game.legalMoves( game.turn ), [ card( '2C' ) ] );
	assert.equal( game.leader, game.turn );
} );

test( 'a bad pass is refused with a RangeError and changes nothing', () => {
	const game = new HeartsGame();
	const before = structuredClone( game.hands );
	const good = game.hands.map( ( hand ) => hand.slice( 0, 3 ) );
	assert.throws( () => game.pass( good.slice( 0, 3 ) ), RangeError );
	assert.throws( () => game.pass( [ good[ 0 ].slice( 0, 2 ), ...good.slice( 1 ) ] ), RangeError );
	assert.throws( () => game.pass( [ [ good[ 0 ][ 0 ], good[ 0 ][ 0 ], good[ 0 ][ 1 ] ], ...good.slice( 1 ) ] ), RangeError );
	assert.throws( () => game.pass( [ good[ 1 ], ...good.slice( 1 ) ] ), RangeError );
	assert.deepEqual( game.hands, before );
	game.pass( good );
	assert.throws( () => game.pass( good ), RangeError );
} );

test( 'the first trick: 2♣ leads, suit is followed, and no points unless the hand has nothing else', () => {
	const game = playing( [
		cards( '2C 3C 4C 5C 6C 7C 8C 9C TC JC QC KC AC' ),
		cards( 'AH 2D 3D 4D 5D 6D 7D 8D 9D TD JD QD KD' ),
		cards( 'AD 2S 3S 4S 5S 6S 7S 8S 9S TS JS KS AS' ),
		cards( 'QS 2H 3H 4H 5H 6H 7H 8H 9H TH JH QH KH' ),
	] );
	assert.deepEqual( game.legalMoves( 0 ), [ card( '2C' ) ] );
	assert.throws( () => game.play( 0, card( '3C' ) ), RangeError );
	game.play( 0, card( '2C' ) );
	// West is void in clubs: anything but the heart.
	assert.equal( game.legalMoves( 1 ).length, 12 );
	assert.ok( game.legalMoves( 1 ).every( ( c ) => c.suit === DIAMONDS ) );
	assert.throws( () => game.play( 1, card( 'AH' ) ), RangeError );
	game.play( 1, card( '2D' ) );
	game.play( 2, card( 'KS' ) );
	// East has only points: everything is allowed.
	assert.equal( game.legalMoves( 3 ).length, 13 );
	game.play( 3, card( 'QS' ) );
	assert.deepEqual( game.taken, [ 13, 0, 0, 0 ] );
	assert.equal( game.heartsBroken, false );
} );

test( 'players must follow the led suit when they can', () => {
	const game = playing( [ cards( '5D 9C' ), cards( '3D KC' ), cards( '2H 4S' ), cards( 'TD AD' ) ], 0, 11 );
	game.play( 0, card( '5D' ) );
	assert.deepEqual( game.legalMoves( 1 ), [ card( '3D' ) ] );
	assert.throws( () => game.play( 1, card( 'KC' ) ), RangeError );
	game.play( 1, card( '3D' ) );
	assert.equal( game.legalMoves( 2 ).length, 2 );
} );

test( 'hearts cannot be led until broken, unless the hand holds only hearts', () => {
	const game = playing( [ cards( '5H 9C' ), cards( '3D KC' ), cards( '2H 4S' ), cards( 'TD AD' ) ], 0, 11 );
	assert.deepEqual( game.legalMoves( 0 ), [ card( '9C' ) ] );
	assert.throws( () => game.play( 0, card( '5H' ) ), RangeError );
	game.heartsBroken = true;
	assert.equal( game.legalMoves( 0 ).length, 2 );

	const onlyHearts = playing( [ cards( '5H 9H' ), cards( '3D KC' ), cards( '2H 4S' ), cards( 'TD AD' ) ], 0, 11 );
	assert.equal( onlyHearts.legalMoves( 0 ).length, 2 );
} );

test( 'a heart played on a trick breaks hearts', () => {
	const game = playing( [ cards( '5D 9C' ), cards( '3H KC' ), cards( '2S 4S' ), cards( 'TD AD' ) ], 0, 11 );
	game.play( 0, card( '5D' ) );
	assert.equal( game.heartsBroken, false );
	game.play( 1, card( '3H' ) );
	assert.equal( game.heartsBroken, true );
} );

test( 'the highest card of the led suit takes the trick, its points, and the next lead', () => {
	const game = playing( [ cards( '5D 9C' ), cards( 'AS KC' ), cards( '2H 4S' ), cards( 'TD AD' ) ], 0, 11 );
	game.play( 0, card( '5D' ) );
	game.play( 1, card( 'AS' ) );
	game.play( 2, card( '2H' ) );
	const result = game.play( 3, card( 'TD' ) );
	assert.deepEqual( result, { winner: 3, points: 1, handOver: false } );
	assert.deepEqual( game.taken, [ 0, 0, 0, 1 ] );
	assert.equal( game.leader, 3 );
	assert.equal( game.turn, 3 );
	assert.deepEqual( game.trick, [] );
	assert.equal( game.lastTrick.winner, 3 );
	assert.equal( game.lastTrick.cards.length, 4 );
	assert.equal( game.tricksPlayed, 12 );
} );

test( 'plays out of turn, of cards not held, or outside the play phase are refused', () => {
	const game = playing( [ cards( '5D 9C' ), cards( 'AS KC' ), cards( '2H 4S' ), cards( 'TD AD' ) ], 0, 11 );
	assert.throws( () => game.play( 1, card( 'AS' ) ), RangeError );
	assert.throws( () => game.play( 0, card( 'AD' ) ), RangeError );
	assert.throws( () => game.play( 7, card( '5D' ) ), RangeError );
	game.phase = 'pass';
	assert.throws( () => game.play( 0, card( '5D' ) ), RangeError );
} );

test( 'card points: each heart 1, Q♠ 13, the rest 0', () => {
	assert.equal( cardPoints( card( '2H' ) ), 1 );
	assert.equal( cardPoints( card( 'AH' ) ), 1 );
	assert.equal( cardPoints( card( 'QS' ) ), 13 );
	assert.equal( cardPoints( card( 'KS' ) ), 0 );
	assert.equal( cardPoints( card( 'QD' ) ), 0 );
} );

test( 'a hand scores the points taken, or 26 to the others when one player shoots the moon', () => {
	assert.deepEqual( scoreHand( [ 13, 5, 8, 0 ] ), [ 13, 5, 8, 0 ] );
	assert.deepEqual( scoreHand( [ 0, 26, 0, 0 ] ), [ 26, 0, 26, 26 ] );
	assert.throws( () => scoreHand( [ 1, 2, 3 ] ), RangeError );
	assert.throws( () => scoreHand( [ 1, 2, 3, 4 ] ), RangeError );
} );

/** Plays the whole hand with each player's first legal card. */
function playOut( game ) {
	let result = null;
	for ( let step = 0; step < 52 && game.phase === 'play'; step++ ) {
		result = game.play( game.turn, game.legalMoves( game.turn )[ 0 ] );
	}
	return result;
}

test( 'after 13 tricks the hand is scored; taking all 26 shoots the moon', () => {
	const game = playing( oneSuitHands() );
	const result = playOut( game );
	assert.equal( result.handOver, true );
	assert.deepEqual( game.taken, [ 26, 0, 0, 0 ] );
	assert.deepEqual( game.scores, [ 0, 26, 26, 26 ] );
	assert.deepEqual( game.history, [ { taken: [ 26, 0, 0, 0 ], added: [ 0, 26, 26, 26 ], moon: 0 } ] );
	assert.equal( game.phase, 'scored' );
	assert.equal( game.over, false );

	game.nextHand();
	assert.equal( game.handNumber, 1 );
	assert.equal( game.passOffset, 3 );
	assert.equal( game.phase, 'pass' );
	assert.deepEqual( game.taken, [ 0, 0, 0, 0 ] );
	assert.equal( game.heartsBroken, false );
	assert.deepEqual( game.scores, [ 0, 26, 26, 26 ] );
} );

test( 'the game ends when someone reaches 100 at the end of a hand; lowest wins', () => {
	const game = playing( oneSuitHands() );
	game.scores = [ 10, 80, 20, 30 ];
	playOut( game );
	assert.deepEqual( game.scores, [ 10, 106, 46, 56 ] );
	assert.equal( game.phase, 'over' );
	assert.equal( game.over, true );
	assert.deepEqual( game.winners, [ 0 ] );
	assert.throws( () => game.nextHand(), RangeError );
} );

test( 'nextHand is refused while a hand is in progress', () => {
	assert.throws( () => new HeartsGame().nextHand(), RangeError );
} );

test( 'save and restore resume the same game', () => {
	const game = new HeartsGame();
	game.pass( game.hands.map( ( hand ) => hand.slice( 0, 3 ) ) );
	game.play( game.turn, game.legalMoves( game.turn )[ 0 ] );
	const data = JSON.parse( JSON.stringify( game.save() ) );
	const copy = HeartsGame.restore( data );
	assert.ok( copy );
	assert.deepEqual( copy.save(), game.save() );
	assert.deepEqual( copy.legalMoves( copy.turn ), game.legalMoves( game.turn ) );
} );

test( 'restore refuses data that is not a valid game', () => {
	const good = new HeartsGame().save();
	assert.equal( HeartsGame.restore( null ), null );
	assert.equal( HeartsGame.restore( 'x' ), null );
	assert.equal( HeartsGame.restore( { ...good, phase: 'nap' } ), null );
	assert.equal( HeartsGame.restore( { ...good, scores: [ 0, 0, 0 ] } ), null );
	const duplicated = structuredClone( good );
	duplicated.hands[ 1 ][ 0 ] = duplicated.hands[ 0 ][ 0 ];
	assert.equal( HeartsGame.restore( duplicated ), null );
	const short = structuredClone( good );
	short.hands[ 2 ].pop();
	assert.equal( HeartsGame.restore( short ), null );
	assert.equal( HeartsGame.restore( { ...good, turn: 9 } ), null );
} );
