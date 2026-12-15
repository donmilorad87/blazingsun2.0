import test from 'node:test';
import assert from 'node:assert/strict';
import { moonPhase, moonLit, moonShadowPath, moonTilt, isDaytime } from '../../src/js/moonPhase.js';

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

test( 'the moon is turned as it stands in the sky of a place', () => {
	// A young moon after sunset, 15 December 2026. From Belgrade it is low in the south-west, lit from the lower right:
	// the north-up picture (lit on the right) turned clockwise, by less than a quarter turn.
	const north = moonTilt( new Date( '2026-12-15T17:00:00Z' ), 44.8, 20.5 );
	assert.ok( north > 0 && north < 80, `Belgrade: ${ north }` );
	// From Sydney the same evening moon is in the north-west, lit from the lower left: nearly upside down.
	const south = moonTilt( new Date( '2026-12-15T09:30:00Z' ), -33.9, 151.2 );
	assert.ok( Math.abs( south ) > 100, `Sydney: ${ south }` );
	// On the meridian of a northern place it stands as in the picture, give or take the tilt of its path.
	near( moonTilt( new Date( '2026-12-15T15:30:00Z' ), 44.8, 20.5 ), 0, 30 );
} );

test( 'the tilt of the moon is an angle, and no place or date breaks it', () => {
	for ( const [ date, lat, lon ] of [ [ '2026-12-15T00:00:00Z', 90, 0 ], [ '2026-06-01T12:00:00Z', -90, 180 ], [ '2000-01-06T18:14:00Z', 0, -180 ] ] ) {
		const tilt = moonTilt( new Date( date ), lat, lon );
		assert.ok( Number.isFinite( tilt ) && tilt > -180 && tilt <= 180, `${ date } ${ lat } ${ lon }: ${ tilt }` );
	}
	assert.equal( moonTilt( new Date( '2026-12-15T17:00:00Z' ), Number.NaN, 20 ), 0 );
	assert.equal( moonTilt( new Date( '2026-12-15T17:00:00Z' ), 95, 20 ), 0 );
} );

test( 'it is day where the sun is up', () => {
	// Belgrade, 15 December 2026: the sun rises about 7:08 and sets about 15:58 local time (UTC+1).
	const belgrade = ( utc ) => isDaytime( new Date( `2026-12-15T${ utc }:00Z` ), 44.8, 20.5 );
	assert.equal( belgrade( '05:50' ), false );
	assert.equal( belgrade( '06:25' ), true );
	assert.equal( belgrade( '11:00' ), true );
	assert.equal( belgrade( '14:40' ), true );
	assert.equal( belgrade( '15:15' ), false );
	// The same moment is night in Belgrade and day in Sydney.
	assert.equal( isDaytime( new Date( '2026-12-15T22:00:00Z' ), 44.8, 20.5 ), false );
	assert.equal( isDaytime( new Date( '2026-12-15T22:00:00Z' ), -33.9, 151.2 ), true );
	// Midsummer north of the polar circle: day at midnight; midwinter: night at noon.
	assert.equal( isDaytime( new Date( '2026-06-21T23:00:00Z' ), 69.6, 18.9 ), true );
	assert.equal( isDaytime( new Date( '2026-12-21T11:00:00Z' ), 69.6, 18.9 ), false );
} );

test( 'without a place it is day by the clock, from 6 to 18', () => {
	const at = ( hour ) => isDaytime( new Date( 2026, 11, 15, hour, 30 ) ); // the device's own time
	assert.deepEqual( [ 5, 6, 12, 17, 18, 23 ].map( at ), [ false, true, true, true, false, false ] );
	assert.equal( isDaytime( new Date( 2026, 11, 15, 12 ), 95, 0 ), true ); // not a place: the clock again
} );
