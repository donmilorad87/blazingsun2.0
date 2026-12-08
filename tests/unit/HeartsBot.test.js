import assert from 'node:assert/strict';
import { test } from 'node:test';
import { HeartsGame, SPADES, HEARTS, DIAMONDS, CLUBS } from '../../src/hearts/HeartsGame.js';
import { HeartsBot } from '../../src/hearts/HeartsBot.js';

const RANK_CODES = { T: 10, J: 11, Q: 12, K: 13, A: 14 };
const SUIT_CODES = { S: SPADES, H: HEARTS, D: DIAMONDS, C: CLUBS };
const card = ( code ) => ( { suit: SUIT_CODES[ code[ 1 ] ], rank: RANK_CODES[ code[ 0 ] ] ?? Number( code[ 0 ] ) } );
const cards = ( codes ) => codes.split( ' ' ).map( card );
const holds = ( list, wanted ) => list.some( ( c ) => c.suit === wanted.suit && c.rank === wanted.rank );

/** Mulberry32: a small seeded random source so the simulated games repeat. */
function seeded( seed ) {
	let state = seed >>> 0;
	return () => {
		state = ( state + 0x6d2b79f5 ) >>> 0;
		let t = state;
		t = Math.imul( t ^ ( t >>> 15 ), t | 1 );
		t ^= t + Math.imul( t ^ ( t >>> 7 ), t | 61 );
		return ( ( t ^ ( t >>> 14 ) ) >>> 0 ) / 4294967296;
	};
}

/** A game in the play phase, late in the hand, with `before` already on the trick. */
function midTrick( hands, leader, before, tricksPlayed = 10 ) {
	const game = new HeartsGame();
	game.hands = hands;
	game.phase = 'play';
	game.leader = leader;
	game.turn = leader;
	game.tricksPlayed = tricksPlayed;
	game.heartsBroken = true;
	for ( const code of before ) {
		const played = card( code );
		if ( ! holds( game.hands[ game.turn ], played ) ) {
			game.hands[ game.turn ].push( played );
		}
		game.play( game.turn, played );
	}
	return game;
}

test( 'the bot passes three of its own cards, the dangerous ones first', () => {
	const hand = cards( '2C 3C 4C 5D 6D 7D 2S 3S QS KS 2H 3H AH' );
	const passed = HeartsBot.choosePass( hand );
	assert.equal( passed.length, 3 );
	assert.equal( new Set( passed.map( ( c ) => `${ c.suit }-${ c.rank }` ) ).size, 3 );
	for ( const wanted of cards( 'QS KS AH' ) ) {
		assert.ok( holds( passed, wanted ), `passes ${ JSON.stringify( wanted ) }` );
	}
	assert.throws( () => HeartsBot.choosePass( hand.slice( 0, 2 ) ), RangeError );
} );

test( 'without dangerous cards the bot passes its highest', () => {
	const passed = HeartsBot.choosePass( cards( '2C 3C 4C 5D 6D 7D 2S 3S 4S 5S 2H 3H KD' ) );
	assert.ok( holds( passed, card( 'KD' ) ) );
	assert.ok( holds( passed, card( '7D' ) ) );
} );

test( 'following suit, the bot ducks with its highest card under the winner', () => {
	const game = midTrick( [ cards( '9D 2C 3C' ), cards( '4D JD KD' ), cards( '2H 4S 5S' ), cards( 'TD AD 6S' ) ], 0, [ '9D' ] );
	assert.deepEqual( HeartsBot.chooseCard( game, 1 ), card( '4D' ) );
	const higher = midTrick( [ cards( 'QD 2C 3C' ), cards( '4D JD KD' ), cards( '2H 4S 5S' ), cards( 'TD AD 6S' ) ], 0, [ 'QD' ] );
	assert.deepEqual( HeartsBot.chooseCard( higher, 1 ), card( 'JD' ) );
} );

test( 'the bot dumps the queen of spades under a higher spade', () => {
	const game = midTrick( [ cards( 'KS 2C 3C' ), cards( 'QS 3S 4D' ), cards( '2H 4H 5D' ), cards( 'TD AD 6D' ) ], 0, [ 'KS' ] );
	assert.deepEqual( HeartsBot.chooseCard( game, 1 ), card( 'QS' ) );
} );

test( 'void in the led suit, the bot dumps the queen of spades, then its highest heart', () => {
	const queen = midTrick( [ cards( '9D 2C 3C' ), cards( 'QS AH 4C' ), cards( '2H 4S 5S' ), cards( 'TD AD 6S' ) ], 0, [ '9D' ] );
	assert.deepEqual( HeartsBot.chooseCard( queen, 1 ), card( 'QS' ) );
	const heart = midTrick( [ cards( '9D 2C 3C' ), cards( '5H AH KC' ), cards( '2H 4S 5S' ), cards( 'TD AD 6S' ) ], 0, [ '9D' ] );
	assert.deepEqual( HeartsBot.chooseCard( heart, 1 ), card( 'AH' ) );
} );

test( 'last to play on a pointless trick it must win, the bot sheds its highest card of the suit', () => {
	const game = midTrick( [ cards( '2D 2C 3C' ), cards( '3D 5C 6C' ), cards( '4D 4S 5S' ), cards( 'TD AD 6S' ) ], 0, [ '2D', '3D', '4D' ] );
	assert.deepEqual( HeartsBot.chooseCard( game, 3 ), card( 'AD' ) );
} );

test( 'forced to win a spade trick, the bot keeps the queen back', () => {
	const game = midTrick( [ cards( '2S 2C 3C' ), cards( '3S 5C 6C' ), cards( '4S 4D 5D' ), cards( 'QS AS 6D' ) ], 0, [ '2S', '3S', '4S' ] );
	assert.deepEqual( HeartsBot.chooseCard( game, 3 ), card( 'AS' ) );
} );

test( 'leading, the bot plays a low card and keeps away from hearts', () => {
	const game = midTrick( [ cards( '9D 2H 3H KC' ), cards( '4D JD KD 2C' ), cards( '5H 4S 5S 3C' ), cards( 'TD AD 6S 4C' ) ], 0, [], 9 );
	assert.deepEqual( HeartsBot.chooseCard( game, 0 ), card( '9D' ) );
} );

test( 'the bot refuses to move out of turn', () => {
	const game = new HeartsGame();
	game.pass( game.hands.map( ( hand ) => HeartsBot.choosePass( hand ) ) );
	assert.throws( () => HeartsBot.chooseCard( game, ( game.turn + 1 ) % 4 ), RangeError );
} );

test( 'four bots only ever play legal cards and finish whole games', () => {
	for ( let seed = 1; seed <= 40; seed++ ) {
		const game = new HeartsGame( seeded( seed ) );
		for ( let step = 0; step < 5000 && ! game.over; step++ ) {
			if ( game.phase === 'pass' ) {
				game.pass( game.hands.map( ( hand ) => HeartsBot.choosePass( hand ) ) );
			} else if ( game.phase === 'scored' ) {
				game.nextHand();
			} else {
				const chosen = HeartsBot.chooseCard( game, game.turn );
				assert.ok( holds( game.legalMoves( game.turn ), chosen ), `seed ${ seed }: an illegal card` );
				game.play( game.turn, chosen );
			}
		}
		assert.ok( game.over, `seed ${ seed } finished` );
		assert.ok( Math.max( ...game.scores ) >= 100 );
		for ( const { taken } of game.history ) {
			assert.equal( taken.reduce( ( a, b ) => a + b, 0 ), 26 );
		}
	}
} );
