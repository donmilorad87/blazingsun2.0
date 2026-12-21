import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GpuTimer } from '../../src/room/roomGpuTimer.js';

const EXT = { TIME_ELAPSED_EXT: 0, GPU_DISJOINT_EXT: 9 };

test( 'the meter\'s line: the card\'s time a frame in all, then each part, the largest first', () => {
	const sums = new Map( [ [ 'wood', 60e6 ], [ 'light', 240e6 ], [ 'depth', 30e6 ] ] );
	assert.equal( GpuTimer.line( sums, 60 ), 'gpu 5.50 ms (light 4.00, wood 1.00, depth 0.50)' );
	assert.equal( GpuTimer.line( new Map(), 60 ), '' );
	assert.equal( GpuTimer.line( sums, 0 ), '' );
} );

/**
 * A WebGL 2 context's timer queries as far as the timer uses them: each takes 2 ms on the card and is answered
 * `delay` frames after it ended (the frames are counted by the test: gl.frame). It counts what would make the browser
 * wait: an answer read before it is there, a query asked about in the frame it ended.
 */
function fakeGl( { delay = 1, disjoint = false } = {} ) {
	return {
		QUERY_RESULT_AVAILABLE: 1,
		QUERY_RESULT: 2,
		frame: 0,
		created: 0,
		readEarly: 0,
		askedAtOnce: 0,
		createQuery() {
			this.created++;
			return { ended: -1 };
		},
		beginQuery() {},
		endQuery() {
			this.last.ended = this.frame;
		},
		getParameter: ( what ) => what === EXT.GPU_DISJOINT_EXT && disjoint,
		getQueryParameter( query, what ) {
			const ready = query.ended >= 0 && this.frame - query.ended >= delay;
			if ( what === 1 ) {
				this.askedAtOnce += this.frame === query.ended ? 1 : 0;
				return ready;
			}
			this.readEarly += ready ? 0 : 1;
			return 2e6;
		},
	};
}

/** One frame of drawing: these parts timed, then finish(). */
function frame( timer, gl, labels ) {
	for ( const label of labels ) {
		timer.begin( label );
		gl.last = timer.open?.[ 0 ] ?? gl.last;
		timer.end();
	}
	timer.finish();
	gl.frame++;
}

test( 'each part is timed, read back once answered, and a window of 60 frames makes a reading; queries are used again', () => {
	const gl = fakeGl();
	const timer = new GpuTimer( gl, EXT );
	timer.begin( 'light' );
	timer.begin( 'nested' ); // one at a time: passed over
	gl.last = timer.open[ 0 ];
	timer.end();
	timer.end(); // nothing open: nothing happens
	timer.finish();
	gl.frame++;
	for ( let count = 0; count < 130; count++ ) { // the second window: every frame with both parts
		frame( timer, gl, [ 'light', 'wood' ] );
	}
	assert.equal( timer.reading, 'gpu 4.00 ms (light 2.00, wood 2.00)' );
	assert.ok( gl.created <= 6, `${ gl.created } queries in all, used again` );
	assert.equal( gl.readEarly, 0, 'no answer read before it was there' );
	assert.equal( gl.askedAtOnce, 0, 'no query asked about in the frame it ended' );
} );

test( 'a card that answers late is waited for without stalling: only answered queries are read, and timing pauses', () => {
	const gl = fakeGl( { delay: 5 } );
	const timer = new GpuTimer( gl, EXT );
	for ( let count = 0; count < 200; count++ ) {
		frame( timer, gl, [ 'light', 'wood' ] );
	}
	assert.equal( gl.readEarly, 0 );
	assert.equal( gl.askedAtOnce, 0 );
	assert.ok( timer.pending.length <= 2 * 8, `${ timer.pending.length } queries waiting at most` );
	assert.match( timer.reading, /^gpu 4\.00 ms/ );
} );

test( 'a card that never answers is no longer timed; answers of a frame whose clock jumped are dropped', () => {
	const silent = fakeGl( { delay: Infinity } );
	const timer = new GpuTimer( silent, EXT );
	const warn = console.warn;
	let warned = 0;
	console.warn = () => warned++;
	try {
		for ( let count = 0; count < 300; count++ ) {
			frame( timer, silent, [ 'light' ] );
		}
	} finally {
		console.warn = warn;
	}
	assert.equal( timer.timing, false );
	assert.equal( warned, 1, 'said once' );
	assert.ok( silent.created <= 8 );

	const jumped = fakeGl( { disjoint: true } );
	const other = new GpuTimer( jumped, EXT );
	for ( let count = 0; count < 80; count++ ) {
		frame( other, jumped, [ 'light' ] );
	}
	assert.equal( other.reading, '' );
} );
