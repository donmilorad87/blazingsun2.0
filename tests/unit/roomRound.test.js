import { test } from 'node:test';
import assert from 'node:assert/strict';
import { betsOpen, readClock, roundAt, roundText, throwMsOf } from '../../src/room/roomRound.js';

// The clock as GET state gives it (docs/roulette-room.md), and a table whose round 7 started at second 1000.
const CLOCK = { bet: 120, warning: 114, lock: 119, spin: 20, rest: 5, cycle: 145, shift: 30 };
const TABLE = { round_no: 7, starts_ms: 1_000_000 };
const at = ( seconds ) => roundAt( TABLE, readClock( CLOCK ), TABLE.starts_ms + seconds * 1000 );

test( 'the clock of the state is taken as it is, and refused when it is not one', () => {
	assert.deepEqual( readClock( CLOCK ), { bet: 120, warning: 114, lock: 119, spin: 20, rest: 5, cycle: 145 } );
	for ( const broken of [ null, 'clock', {}, { ...CLOCK, cycle: 100 }, { ...CLOCK, lock: 121 }, { ...CLOCK, spin: '20' }, { ...CLOCK, warning: 0 } ] ) {
		assert.equal( readClock( broken ), null );
	}
} );

test( 'the phase follows the clock: betting, the warning six seconds before the throw, locked one second before it, the spin, the result', () => {
	assert.deepEqual( [ 0, 113.9, 114, 118.9, 119, 119.9, 120, 139.9, 140, 144.9 ].map( ( seconds ) => at( seconds ).phase ), [ 'betting', 'betting', 'warning', 'warning', 'locked', 'locked', 'spinning', 'spinning', 'result', 'result' ] );
	assert.deepEqual( [ 'betting', 'warning', 'locked', 'spinning', 'result' ].map( betsOpen ), [ true, true, false, false, false ] );
	const round = at( 10 );
	assert.deepEqual( [ round.roundNo, round.startsMs, round.lockMs, round.throwMs, round.landsMs, round.endsMs ], [ 7, 1_000_000, 1_119_000, 1_120_000, 1_140_000, 1_145_000 ] );
} );

test( 'the next rounds are told without asking again: the board opens when the next round starts', () => {
	assert.deepEqual( [ at( 145 ).roundNo, at( 145 ).phase, at( 145 ).startsMs ], [ 8, 'betting', 1_145_000 ] );
	assert.deepEqual( [ at( 145 * 3 + 121 ).roundNo, at( 145 * 3 + 121 ).phase ], [ 10, 'spinning' ] );
	// A page whose clock runs a little behind the server's is still in the round before.
	assert.deepEqual( [ at( -1 ).roundNo, at( -1 ).phase ], [ 6, 'result' ] );
} );

test( 'a page with a wrong clock sees the server\'s phase once its offset is added', () => {
	const serverNow = TABLE.starts_ms + 119_500;
	const pageNow = serverNow - 4000; // the page's clock is four seconds late
	const offset = serverNow - pageNow; // state.now_ms - Date.now()
	assert.equal( roundAt( TABLE, readClock( CLOCK ), pageNow ).phase, 'warning', 'by its own clock the bets would still be open' );
	assert.equal( roundAt( TABLE, readClock( CLOCK ), pageNow + offset ).phase, 'locked' );
} );

test( 'what cannot be told is null, not a guess', () => {
	assert.equal( roundAt( null, readClock( CLOCK ), 5 ), null );
	assert.equal( roundAt( TABLE, null, 5 ), null );
	assert.equal( roundAt( { round_no: 1.5, starts_ms: 0 }, readClock( CLOCK ), 5 ), null );
	assert.equal( roundAt( TABLE, readClock( CLOCK ), NaN ), null );
	assert.equal( roundText( null, 0 ), '' );
} );

test( 'the throw of any round of a table', () => {
	const clock = readClock( CLOCK );
	assert.equal( throwMsOf( TABLE, clock, 7 ), 1_120_000 );
	assert.equal( throwMsOf( TABLE, clock, 6 ), 975_000 );
	assert.equal( throwMsOf( TABLE, clock, 9 ), 1_410_000 );
	assert.ok( Number.isNaN( throwMsOf( TABLE, clock, '7' ) ) );
	assert.ok( Number.isNaN( throwMsOf( TABLE, null, 7 ) ) );
} );

test( 'the line of the round: the time left to bet, the warning counting down from 5, no more bets, the roll, the next round', () => {
	const said = ( seconds ) => roundText( at( seconds ), TABLE.starts_ms + seconds * 1000 );
	assert.equal( said( 0 ), 'Place your bets: 1:59' );
	assert.equal( said( 58.2 ), 'Place your bets: 1:01' );
	assert.equal( said( 113.5 ), 'Place your bets: 0:06' );
	assert.equal( said( 114 ), 'The ball is thrown in 5 seconds' );
	assert.equal( said( 116.01 ), 'The ball is thrown in 3 seconds' );
	assert.equal( said( 118.5 ), 'The ball is thrown in 1 second' );
	assert.equal( said( 119.2 ), 'No more bets' );
	assert.equal( said( 125 ), 'The ball is rolling' );
	assert.equal( said( 140 ), 'Next round in 5 seconds' );
	assert.equal( said( 144.5 ), 'Next round in 1 second' );
} );
