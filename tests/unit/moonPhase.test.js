import test from 'node:test';
import assert from 'node:assert/strict';
import { moonPhase, moonLit, moonShadowPath } from '../../src/js/moonPhase.js';

const near = ( actual, expected, tolerance ) => assert.ok( Math.abs( actual - expected ) <= tolerance, `${ actual } is not within ${ tolerance } of ${ expected }` );

test( 'the phase runs from new moon (0) through full moon (0.5)', () => {
	near( moonPhase( new Date( '2000-01-06T18:14:00Z' ) ), 0, 0.001 );
	near( moonPhase( new Date( '2000-01-21T04:40:00Z' ) ), 0.5, 0.03 ); // a full moon of the almanac
	near( moonPhase( new Date( '2026-12-24T01:28:00Z' ) ), 0.5, 0.03 ); // and one 27 years later: no drift
	const before1970 = moonPhase( new Date( '1969-07-20T20:17:00Z' ) );
	assert.ok( before1970 >= 0 && before1970 < 1 );
} );

test( 'how much of the disc is lit', () => {
	near( moonLit( 0 ), 0, 1e-9 );
	near( moonLit( 0.25 ), 0.5, 1e-9 );
	near( moonLit( 0.5 ), 1, 1e-9 );
	near( moonLit( 0.75 ), 0.5, 1e-9 );
} );

test( 'the shadow is on the left while the moon grows and on the right while it shrinks', () => {
	// Waxing crescent: the left half (through x = -1) and past the middle, to an edge that bulges right.
	assert.equal( moonShadowPath( 0.125 ), 'M0 -1A1 1 0 0 0 0 1A0.707 1 0 0 0 0 -1Z' );
	// Waxing gibbous: only a sliver on the left.
	assert.equal( moonShadowPath( 0.375 ), 'M0 -1A1 1 0 0 0 0 1A0.707 1 0 0 1 0 -1Z' );
	// Waning: mirrored.
	assert.equal( moonShadowPath( 0.625 ), 'M0 -1A1 1 0 0 1 0 1A0.707 1 0 0 0 0 -1Z' );
	assert.equal( moonShadowPath( 0.875 ), 'M0 -1A1 1 0 0 1 0 1A0.707 1 0 0 1 0 -1Z' );
	// Full moon: the two arcs are the same, nothing is covered.
	assert.equal( moonShadowPath( 0.5 ), 'M0 -1A1 1 0 0 0 0 1A1.000 1 0 0 1 0 -1Z' );
} );
