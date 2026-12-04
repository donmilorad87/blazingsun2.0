import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ORBIT_RADIUS, POCKET_INNER, POCKET_OUTER, REST_RADIUS, SLICE, SLOTS, plan, pocketAt, pocketCentre, simulate, wheelAngle } from '../../src/space/BallPhysics.js';

const last = ( thrown ) => [ ...thrown.path.subarray( thrown.path.length - 3 ) ];

test( 'a pocket is where the game draws it: pocket 0 starts at the top of the wheel', () => {
	assert.equal( pocketAt( -Math.PI / 2 + 0.01 ), 0 );
	assert.equal( pocketAt( -Math.PI / 2 - 0.01 ), SLOTS - 1 );
	assert.equal( pocketAt( pocketCentre( 17 ) ), 17 );
	assert.equal( pocketAt( pocketCentre( 17 ) + Math.PI * 6 ), 17 );
} );

test( 'a throw starts on the circle under the rim and comes to rest on the floor of a pocket', () => {
	for ( let seed = 1; seed <= 40; seed++ ) {
		const thrown = simulate( seed, 0.3 );
		assert.ok( Math.abs( thrown.path[ 1 ] - ORBIT_RADIUS ) < 1e-6 );
		const [ angle, radius, height ] = last( thrown );
		assert.ok( thrown.seconds > 4 && thrown.seconds < 39, `seed ${ seed } came to rest by itself, after ${ thrown.seconds }s` );
		assert.ok( Math.abs( radius - REST_RADIUS ) < 0.02 && radius > POCKET_INNER && radius < POCKET_OUTER, `seed ${ seed } rests at ${ radius }` );
		assert.equal( height, 0 );
		assert.equal( thrown.pocket, pocketAt( angle - wheelAngle( 0.3, thrown.seconds ) ) );
	}
} );

test( 'the ball never leaves the bowl, never sinks into it, and the deflectors make it jump', () => {
	let highest = 0;
	for ( let seed = 1; seed <= 40; seed++ ) {
		const { path } = simulate( seed, 0 );
		for ( let index = 0; index < path.length; index += 3 ) {
			assert.ok( path[ index + 1 ] <= ORBIT_RADIUS + 1e-6 && path[ index + 1 ] > POCKET_INNER, `seed ${ seed } radius ${ path[ index + 1 ] }` );
			assert.ok( path[ index + 2 ] >= 0 );
			highest = Math.max( highest, path[ index + 2 ] );
		}
	}
	assert.ok( highest > 0.05 && highest < 0.5, `highest jump ${ highest }` );
} );

test( 'the same seed is the same throw, another seed another one', () => {
	assert.deepEqual( simulate( 7, 1 ), simulate( 7, 1 ) );
	assert.notDeepEqual( last( simulate( 7, 1 ) ), last( simulate( 8, 1 ) ) );
} );

test( 'the throws end in every part of the wheel, not in a favourite pocket', () => {
	const pockets = new Set();
	for ( let seed = 1; seed <= 300; seed++ ) {
		pockets.add( simulate( seed, 0 ).pocket );
	}
	assert.ok( pockets.size >= 34, `${ pockets.size } of ${ SLOTS } pockets in 300 throws` );
} );

test( 'a planned throw ends on the winning number, with the wheel started within one turn', () => {
	for ( let winning = 0; winning < SLOTS; winning++ ) {
		const { throw: thrown, wheelStart } = plan( winning, 2.5, 1000 + winning );
		assert.equal( thrown.pocket, winning );
		assert.ok( wheelStart >= 2.5 && wheelStart < 2.5 + Math.PI * 2 );
		assert.ok( Math.abs( ( wheelStart - 2.5 ) / SLICE - Math.round( ( wheelStart - 2.5 ) / SLICE ) ) < 1e-9, 'turned by whole pockets' );
	}
} );

test( 'a harder throw circles the bowl longer than a weaker one, and both end on the winning number', () => {
	const circling = ( thrown ) => thrown.path.filter( ( value, index ) => index % 3 === 1 && value >= ORBIT_RADIUS - 0.001 ).length; // the path holds 32-bit numbers
	for ( let seed = 1; seed <= 20; seed++ ) {
		const [ weak, hard ] = [ plan( 7, 0.3, seed, 0.7 ), plan( 7, 0.3, seed, 1.4 ) ];
		assert.ok( circling( hard.throw ) > circling( weak.throw ) );
		assert.deepEqual( [ weak.throw.pocket, hard.throw.pocket ], [ 7, 7 ] );
	}
} );
