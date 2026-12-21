import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PACE, RoomPace, SCALES } from '../../src/room/roomPace.js';

/** Feeds frames of one length for so many seconds; returns how often a window closed. */
function run( pace, frameMs, seconds ) {
	let windows = 0;
	for ( let spent = 0; spent < seconds * 1000; spent += frameMs ) {
		windows += pace.frame( frameMs ) ? 1 : 0;
	}
	return windows;
}

test( 'the scales go down from full size and never under a half', () => {
	assert.equal( SCALES[ 0 ], 1 );
	assert.equal( SCALES.at( -1 ), 0.5 );
	assert.ok( SCALES.every( ( scale, index ) => index === 0 || scale < SCALES[ index - 1 ] ) );
} );

test( 'a hall that keeps its pace stays at full size', () => {
	const pace = new RoomPace();
	assert.ok( run( pace, 16.7, 120 ) > 0 );
	assert.equal( pace.scale, 1 );
	assert.ok( Math.abs( pace.averageMs - 16.7 ) < 0.01 );
	assert.ok( Math.abs( pace.worstMs - 16.7 ) < 0.01 );
} );

test( 'slow frames lower the scale one step a window, only after a whole window', () => {
	const pace = new RoomPace();
	run( pace, 27, PACE.windowMs / 1000 - 0.1 );
	assert.equal( pace.scale, 1, 'not before a couple of seconds' );
	run( pace, 27, 0.2 );
	assert.equal( pace.scale, SCALES[ 1 ] );
	run( pace, 27, PACE.windowMs / 1000 + 0.1 );
	assert.equal( pace.scale, SCALES[ 2 ] );
} );

test( 'a single slow frame among fast ones changes nothing', () => {
	const pace = new RoomPace();
	for ( let frame = 0; frame < 600; frame++ ) {
		pace.frame( frame % 100 === 0 ? 130 : 16.7 );
	}
	assert.equal( pace.scale, 1 );
	assert.ok( pace.worstMs > 100, 'but the meter shows it' );
} );

test( 'it never goes under the lowest scale, and stays there while that helps', () => {
	const pace = new RoomPace();
	run( pace, 80, 6 ); // down to the lowest
	run( pace, 30, 60 ); // still slow, but much better than at full size
	assert.equal( pace.scale, 0.5 );
} );

test( 'when the lowest scale did not help, the pixels are not what is slow: full size again, for good', () => {
	const pace = new RoomPace();
	run( pace, 33.3, 600 ); // a browser that draws 30 pictures a second whatever their size
	assert.equal( pace.scale, 1 );
	assert.equal( pace.held, true );
} );

test( 'gaps (a hidden tab) and nonsense are not frames', () => {
	const pace = new RoomPace();
	for ( const ms of [ 5000, 60000, NaN, -3, 0, Infinity ] ) {
		assert.equal( pace.frame( ms ), false );
	}
	run( pace, 16.7, 1.9 );
	pace.frame( 30000 ); // the tab was away: the window starts anew
	assert.equal( run( pace, 16.7, 1.9 ), 0 );
	assert.equal( pace.scale, 1 );
} );

test( 'it goes back up only after a long fast stretch, one step at a time', () => {
	const pace = new RoomPace();
	run( pace, 27, 4.2 ); // two steps down
	assert.equal( pace.scale, SCALES[ 2 ] );
	run( pace, 16.7, PACE.firstWaitMs / 1000 - 3 );
	assert.equal( pace.scale, SCALES[ 2 ], 'not yet' );
	run( pace, 16.7, 6 );
	assert.equal( pace.scale, SCALES[ 1 ] );
} );

test( 'a frame between slow and fast neither lowers nor raises the scale', () => {
	const pace = new RoomPace();
	run( pace, 27, 2.1 );
	run( pace, 20, 600 );
	assert.equal( pace.scale, SCALES[ 1 ] );
} );

test( 'no flapping: a step up that was too much makes the next try wait much longer', () => {
	const pace = new RoomPace();
	let changes = 0;
	let last = pace.scale;
	// A machine that is fast at the second scale and slow at full size, for half an hour.
	for ( let spent = 0; spent < 30 * 60 * 1000; ) {
		const frameMs = pace.scale === 1 ? 27 : 16.7;
		pace.frame( frameMs );
		spent += frameMs;
		changes += pace.scale === last ? 0 : 1;
		last = pace.scale;
	}
	assert.equal( pace.scale, SCALES[ 1 ] );
	assert.ok( changes >= 3, 'it does try again' );
	assert.ok( changes <= 9, `${ changes } changes in half an hour` );
} );

test( 'a pinned scale stays however slow or fast the frames are; only one of the scales can be pinned', () => {
	const pace = new RoomPace();
	assert.equal( pace.pin( 0.65 ), false );
	assert.equal( pace.pin( 2 ), false );
	assert.equal( pace.scale, 1 );
	assert.equal( pace.pin( 1 ), true );
	assert.ok( run( pace, 100, 20 ) > 0, 'the meter still gets its windows' );
	assert.equal( pace.scale, 1, 'slow frames do not lower it' );
	assert.equal( pace.pin( SCALES[ 2 ] ), true );
	run( pace, 5, 60 );
	assert.equal( pace.scale, SCALES[ 2 ], 'fast frames do not raise it' );
} );
