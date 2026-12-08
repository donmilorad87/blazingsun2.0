import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BALL_RADIUS, FRET, ORBIT_RADIUS, POCKET_INNER, POCKET_OUTER, REST_RADIUS, RIDGE, SLICE, SLOTS, plan, pocketAt, pocketCentre, simulate, wheelAngle } from '../../src/space/BallPhysics.js';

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
	// Steps until it first starts down the slope (a diamond may throw it back up later); the path holds 32-bit numbers.
	const circling = ( thrown ) => thrown.path.findIndex( ( value, index ) => index % 3 === 1 && value < ORBIT_RADIUS - 0.001 );
	for ( let seed = 1; seed <= 20; seed++ ) {
		const [ weak, hard ] = [ plan( 7, 0.3, seed, 0.7 ), plan( 7, 0.3, seed, 2 ) ];
		assert.ok( circling( hard.throw ) > circling( weak.throw ) );
		assert.deepEqual( [ weak.throw.pocket, hard.throw.pocket ], [ 7, 7 ] );
	}
} );

for ( const slots of [ 37, 39, 13 ] ) test( `a wheel of ${ slots } pockets (French, triple zero, mini): a planned throw ends on each of them`, () => {
	assert.equal( pocketAt( -Math.PI / 2 - 0.01, slots ), slots - 1 );
	assert.equal( pocketAt( pocketCentre( slots - 1, slots ), slots ), slots - 1 );
	for ( let winning = 0; winning < slots; winning++ ) {
		const { throw: thrown, wheelStart } = plan( winning, 2.5, 3000 + winning, 1, slots );
		assert.equal( thrown.pocket, winning );
		const pockets = ( wheelStart - 2.5 ) / ( Math.PI * 2 / slots );
		assert.ok( Math.abs( pockets - Math.round( pockets ) ) < 1e-9 && pockets < slots, 'turned by whole pockets, less than one turn' );
	}
} );

test( 'the frets are walls: the ball never passes through one, it strikes them and is thrown off them', () => {
	let strikes = 0;
	for ( let seed = 1; seed <= 40; seed++ ) {
		const thrown = simulate( seed, 0.4 );
		strikes += thrown.strikes;
		for ( let step = 0; step < thrown.path.length / 3; step++ ) {
			const [ angle, radius, height ] = thrown.path.subarray( step * 3, step * 3 + 3 );
			// Beside a fret, lower than its top: never closer to it than the ball's radius.
			if ( radius > POCKET_INNER + 0.01 && radius < POCKET_OUTER - 0.01 && height + BALL_RADIUS < FRET.height ) {
				const onWheel = angle - wheelAngle( 0.4, step * thrown.step );
				const fret = Math.round( ( onWheel + Math.PI / 2 ) / SLICE ) * SLICE - Math.PI / 2;
				assert.ok( Math.abs( onWheel - fret ) * radius > BALL_RADIUS + FRET.half - 0.002, `seed ${ seed }, step ${ step }: in a fret` );
			}
		}
	}
	assert.ok( strikes / 40 >= 2, `${ strikes / 40 } strikes a throw` );
} );

test( 'in the pockets the ball is unpredictable: it mostly hops on to others, now and then far across the wheel', () => {
	const hops = [];
	let far = 0;
	for ( let seed = 1; seed <= 60; seed++ ) {
		const thrown = simulate( seed, 0.3, 1.5 );
		let first = -1;
		let last = -1;
		let changes = 0;
		for ( let step = 0; step < thrown.path.length / 3; step++ ) {
			const [ angle, radius ] = thrown.path.subarray( step * 3, step * 3 + 2 );
			if ( radius < POCKET_OUTER ) {
				const pocket = pocketAt( angle - wheelAngle( 0.3, step * thrown.step ) );
				changes += last !== -1 && pocket !== last ? 1 : 0;
				first = first === -1 ? pocket : first;
				last = pocket;
			}
		}
		hops.push( changes );
		far += Math.abs( ( ( last - first ) % SLOTS + SLOTS + SLOTS / 2 ) % SLOTS - SLOTS / 2 ) >= 6 ? 1 : 0;
	}
	hops.sort( ( a, b ) => a - b );
	assert.ok( hops[ 30 ] >= 1, `median ${ hops[ 30 ] } pockets` );
	assert.ok( hops[ 0 ] === 0 || hops.filter( ( count ) => count === 0 ).length < 30, 'not always the same' );
	assert.ok( far >= 3, `${ far } of 60 throws ended far from where the ball first fell in` );
} );

test( 'a wheel turned much faster throws the ball about harder, and the throw still ends on the winning number', () => {
	let [ usual, fast ] = [ 0, 0 ];
	for ( let seed = 1; seed <= 30; seed++ ) {
		usual += simulate( seed, 0.3, 1.5, SLOTS, 1 ).strikes;
		fast += simulate( seed, 0.3, 1.5, SLOTS, 2.4 ).strikes;
		assert.equal( plan( 11, 0.3, seed, 1.5, SLOTS, 2.4 ).throw.pocket, 11 );
	}
	assert.ok( fast > usual * 1.2, `${ fast } strikes on a fast wheel, ${ usual } on the usual one` );
	assert.throws( () => simulate( 1, 0, 1, SLOTS, 3 ), RangeError );
} );

test( 'over the band of the numbers the ball hops on the gold ridges between them', () => {
	let hops = 0; // the ball leaves the band (without the ridges: about 13 times in these throws)
	for ( let seed = 1; seed <= 20; seed++ ) {
		const { path } = simulate( seed, 0.3, 1.5 );
		for ( let index = 3; index < path.length; index += 3 ) {
			hops += path[ index + 1 ] > RIDGE.from && path[ index + 1 ] < RIDGE.to && path[ index - 1 ] === 0 && path[ index + 2 ] > 0 ? 1 : 0;
		}
	}
	assert.ok( hops > 60, `${ hops } hops over the band` );
} );
