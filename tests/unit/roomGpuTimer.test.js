import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GpuTimer } from '../../src/room/roomGpuTimer.js';

test( 'the meter\'s line: the card\'s time a frame in all, then each part, the largest first', () => {
	const sums = new Map( [ [ 'wood', 60e6 ], [ 'light', 240e6 ], [ 'depth', 30e6 ] ] );
	assert.equal( GpuTimer.line( sums, 60 ), 'gpu 5.50 ms (light 4.00, wood 1.00, depth 0.50)' );
	assert.equal( GpuTimer.line( new Map(), 60 ), '' );
	assert.equal( GpuTimer.line( sums, 0 ), '' );
} );

/** A WebGL 2 context's timer queries, answered at once with 2 ms each (as far as the timer uses them). */
function fakeGl( disjoint = false ) {
	return {
		QUERY_RESULT_AVAILABLE: 1,
		QUERY_RESULT: 2,
		created: 0,
		createQuery() {
			this.created++;
			return {};
		},
		beginQuery() {},
		endQuery() {},
		getParameter: () => disjoint,
		getQueryParameter( query, what ) {
			return what === 1 ? true : 2e6;
		},
	};
}

test( 'each part is timed, read back when answered, and a window of 60 frames makes a reading; queries are used again', () => {
	const gl = fakeGl();
	const timer = new GpuTimer( gl, { TIME_ELAPSED_EXT: 0, GPU_DISJOINT_EXT: 0 } );
	for ( let frame = 0; frame < 60; frame++ ) {
		timer.begin( 'light' );
		timer.begin( 'nested' ); // one at a time: passed over
		timer.end();
		timer.begin( 'wood' );
		timer.end();
		timer.finish();
	}
	assert.equal( timer.reading, 'gpu 4.00 ms (light 2.00, wood 2.00)' );
	assert.equal( gl.created, 2, 'two queries in all, used again every frame' );
	timer.end(); // nothing open: nothing happens
} );

test( 'answers from a frame in which the card\'s clock jumped are dropped', () => {
	const timer = new GpuTimer( fakeGl( true ), { TIME_ELAPSED_EXT: 0, GPU_DISJOINT_EXT: 0 } );
	for ( let frame = 0; frame < 80; frame++ ) {
		timer.begin( 'light' );
		timer.end();
		timer.finish();
	}
	assert.equal( timer.reading, '' );
} );
