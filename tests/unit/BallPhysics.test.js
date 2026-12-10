import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BALL_RADIUS, DEFLECTORS, FRET, ORBIT_RADIUS, POCKET_INNER, POCKET_OUTER, REST_RADIUS, RIDGE, SLICE, SLOTS, plan, pocketAt, pocketCentre, simulate, temperOf, wheelAngle, PHYSICS, PHYSICS_DEFAULTS, pocketFloorDrop, pocketRoll, deflectorAxis, pocketRoom, POCKET_WALLS, wheelStop, deflectorAt } from '../../src/space/BallPhysics.js';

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
			if ( radius > POCKET_INNER + 0.01 && radius < POCKET_OUTER - 0.01 && height + BALL_RADIUS < PHYSICS.fretHeight ) {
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

test( 'a wheel that is let run out slows down evenly from its speed and stops, never turning back', () => {
	for ( const speed of [ 0.05, 0.6, 2, 4.1, 9 ] ) {
		const start = wheelStop( speed, 0 );
		assert.deepEqual( [ start.turned, start.speed ], [ 0, speed ] );
		assert.ok( start.seconds >= 1.5 && start.seconds <= 6, `${ speed } rad/s stops in ${ start.seconds }s` );
		let before = start;
		for ( let seconds = 0.1; seconds < start.seconds + 2; seconds += 0.1 ) {
			const now = wheelStop( speed, seconds );
			assert.ok( now.turned >= before.turned && now.speed <= before.speed && now.speed >= 0 );
			before = now;
		}
		const stopped = wheelStop( speed, start.seconds + 5 );
		assert.equal( stopped.speed, 0 );
		assert.ok( Math.abs( stopped.turned - speed * start.seconds / 2 ) < 1e-9 ); // even slowing: half the speed, all the time
	}
	// A faster wheel takes longer to stop.
	assert.ok( wheelStop( 4, 0 ).seconds > wheelStop( 2, 0 ).seconds );
	assert.deepEqual( wheelStop( 0, 1 ), { turned: 0, speed: 0, seconds: 1.5 } );
} );

test( 'a diamond is struck only where the ball touches its outline, not near its corners', () => {
	const { radius, long, short } = DEFLECTORS;
	// Deflector 0 lies along the track (long along it, short across); the ball low enough to meet it.
	const at = ( along, across ) => deflectorAt( along / radius, radius + across, 0 );
	assert.equal( at( 0, 0 ), 0, 'on its middle' );
	assert.equal( at( long + BALL_RADIUS * 0.95, 0 ), 0, 'touching its tip' );
	assert.equal( at( long + BALL_RADIUS * 1.05, 0 ), -1, 'just short of its tip' );
	// Off a corner of the box round it: the old test took this for a hit, the outline is far.
	assert.equal( at( long * 0.9, short + BALL_RADIUS * 0.7 ), -1, 'beside its slanted edge' );
	assert.equal( deflectorAt( 0, radius, PHYSICS.deflectorHeight + 0.001 ), -1, 'over it' );
} );

test( 'the rings round the band of the numbers and the ridges between the numbers are struck, as the frets are', () => {
	let [ rings, ridges ] = [ 0, 0 ];
	for ( let seed = 1; seed <= 40; seed++ ) {
		const thrown = simulate( seed, 0.3 );
		rings += thrown.ringStrikes;
		ridges += thrown.ridgeStrikes;
	}
	assert.ok( rings > 10, `${ rings } ring strikes` );
	assert.ok( ridges > 10, `${ ridges } ridge strikes` );
} );

test( 'a throw is tame 95% of the time, lively 3%, wild 2%', () => {
	assert.equal( temperOf( 0 ), 'wild' );
	assert.equal( temperOf( 0.0199 ), 'wild' );
	assert.equal( temperOf( 0.02 ), 'lively' );
	assert.equal( temperOf( 0.0499 ), 'lively' );
	assert.equal( temperOf( 0.05 ), 'tame' );
	assert.equal( temperOf( 0.999 ), 'tame' );
} );

test( 'a tame ball is in the air less than a lively one, a lively one less than a wild one', () => {
	const airborne = { tame: [], lively: [], wild: [] };
	for ( let seed = 1; seed <= 3000 && ( airborne.wild.length < 30 || airborne.lively.length < 30 ); seed++ ) {
		const thrown = simulate( seed, 0.3 );
		let high = 0;
		for ( let i = 2; i < thrown.path.length; i += 3 ) {
			high += thrown.path[ i ] > 0.06 ? 1 : 0;
		}
		if ( airborne[ thrown.temper ].length < 30 ) {
			airborne[ thrown.temper ].push( high / ( thrown.path.length / 3 ) );
		}
	}
	const mean = ( list ) => list.reduce( ( sum, value ) => sum + value, 0 ) / list.length;
	const [ tame, lively, wild ] = [ mean( airborne.tame ), mean( airborne.lively ), mean( airborne.wild ) ];
	assert.ok( airborne.wild.length === 30 && airborne.lively.length === 30 );
	assert.ok( tame < lively * 0.8 && lively < wild * 0.8, `tame ${ tame }, lively ${ lively }, wild ${ wild }` );
} );

test( 'once the ball lets go of the rim it falls down the slope onto the wheel briskly, as gravity would pull it', () => {
	const descents = [];
	for ( let seed = 1; seed <= 40; seed++ ) {
		const thrown = simulate( seed, 0.3 );
		let left = -1;
		for ( let step = 0; step < thrown.path.length / 3; step++ ) {
			const radius = thrown.path[ step * 3 + 1 ];
			left = left < 0 && radius < ORBIT_RADIUS - 0.01 ? step : left;
			if ( left >= 0 && radius <= 0.83 ) {
				descents.push( ( step - left ) * thrown.step );
				break;
			}
		}
	}
	descents.sort( ( a, b ) => a - b );
	assert.equal( descents.length, 40 );
	assert.ok( descents[ 20 ] < 1.1 && descents[ 39 ] < 2.2 && descents[ 0 ] > 0.3, `descents ${ descents[ 0 ] }s to ${ descents[ 39 ] }s, median ${ descents[ 20 ] }s` );
} );

test( 'a free throw (not planned) ends where the physics takes it: the same throw always ends in the same pocket', () => {
	const pockets = new Set();
	for ( let seed = 1; seed <= 30; seed++ ) {
		const thrown = simulate( seed, 0.3, 2.2, SLOTS, 1.4 );
		const [ angle ] = last( thrown );
		assert.equal( thrown.pocket, pocketAt( angle - wheelAngle( 0.3, thrown.seconds, 1.4 ) ) );
		assert.equal( simulate( seed, 0.3, 2.2, SLOTS, 1.4 ).pocket, thrown.pocket );
		pockets.add( thrown.pocket );
	}
	assert.ok( pockets.size >= 12, `only ${ pockets.size } different pockets in 30 throws` );
} );

/** How a throw goes with some of the physics changed (the page's Options), the defaults put back after. */
function tuned( change, measure ) {
	Object.assign( PHYSICS, change );
	try {
		return measure();
	} finally {
		Object.assign( PHYSICS, PHYSICS_DEFAULTS );
	}
}
const leavesRim = ( thrown ) => {
	for ( let step = 0; step < thrown.path.length / 3; step++ ) {
		if ( thrown.path[ step * 3 + 1 ] < ORBIT_RADIUS - 0.01 ) {
			return step * thrown.step;
		}
	}
	return Infinity;
};
const airborne = ( thrown ) => {
	let high = 0;
	for ( let i = 2; i < thrown.path.length; i += 3 ) {
		high += thrown.path[ i ] > 0.06 ? 1 : 0;
	}
	return high;
};
const total = ( measure ) => Array.from( { length: 20 }, ( _, index ) => measure( simulate( index + 1, 0.3 ) ) ).reduce( ( sum, value ) => sum + value, 0 );

test( 'the physics may be tuned: a stronger centrifugal force holds the ball on the rim longer', () => {
	const usual = total( leavesRim );
	assert.ok( tuned( { centrifugal: 1.5 }, () => total( leavesRim ) ) > usual * 1.1 );
	assert.ok( tuned( { centrifugal: 0.7 }, () => total( leavesRim ) ) < usual * 0.9 );
} );

test( 'the physics may be tuned: more bounce keeps the ball in the air longer, none keeps it low', () => {
	const usual = total( airborne );
	assert.ok( tuned( { bounce: 2 }, () => total( airborne ) ) > usual * 1.3 );
	assert.ok( tuned( { bounce: 0.3 }, () => total( airborne ) ) < usual );
} );

test( 'the physics may be tuned: stronger gravity and centripetal pull bring the ball in sooner', () => {
	const reachesPockets = ( thrown ) => {
		for ( let step = 0; step < thrown.path.length / 3; step++ ) {
			if ( thrown.path[ step * 3 + 1 ] < POCKET_OUTER ) {
				return step * thrown.step;
			}
		}
		return Infinity;
	};
	const usual = total( reachesPockets );
	assert.ok( tuned( { slopeGravity: 8, centripetal: 2 }, () => total( reachesPockets ) ) < usual );
	assert.deepEqual( { ...PHYSICS }, { ...PHYSICS_DEFAULTS }, 'put back' );
} );

test( 'the wild and lively shares may be tuned', () => {
	tuned( { wildShare: 0.5, livelyShare: 0.5 }, () => {
		assert.equal( temperOf( 0.49 ), 'wild' );
		assert.equal( temperOf( 0.99 ), 'lively' );
	} );
	assert.equal( temperOf( 0.99 ), 'tame' );
} );

test( 'the heights of the frets, ridges, rings and diamonds may be tuned, and the ball strikes them as they are', () => {
	const strikes = ( name ) => ( thrown ) => thrown[ name ];
	assert.ok( tuned( { seatRingHeight: 0.03, woodRingHeight: 0.03 }, () => total( strikes( 'ringStrikes' ) ) ) > tuned( { seatRingHeight: 0.002, woodRingHeight: 0.002 }, () => total( strikes( 'ringStrikes' ) ) ) );
	assert.ok( tuned( { ridgeHeight: 0.012 }, () => total( strikes( 'ridgeStrikes' ) ) ) > tuned( { ridgeHeight: 0.001 }, () => total( strikes( 'ridgeStrikes' ) ) ) );
	assert.ok( tuned( { deflectorHeight: 0.06 }, () => total( strikes( 'deflectorStrikes' ) ) ) >= tuned( { deflectorHeight: 0.005 }, () => total( strikes( 'deflectorStrikes' ) ) ) );
	assert.equal( tuned( { deflectorHeight: 0.02 }, () => deflectorAt( 0, DEFLECTORS.radius, 0.03 ) ), -1, 'over a low diamond' );
} );

test( 'the pockets are tilted towards the middle of the wheel: their floor lies lower at the inner end', () => {
	assert.equal( pocketFloorDrop( POCKET_OUTER ), 0 );
	assert.equal( pocketFloorDrop( 0.9 ), 0, 'not outside the pockets' );
	assert.ok( Math.abs( pocketFloorDrop( POCKET_INNER ) + PHYSICS.pocketDrop ) < 1e-12 );
	assert.ok( pocketFloorDrop( POCKET_INNER - 0.03 ) < pocketFloorDrop( POCKET_INNER ), 'on, under the inner ring' );
	assert.ok( tuned( { pocketDrop: 0 }, () => pocketFloorDrop( POCKET_INNER ) ) === 0 );
} );

test( 'in its pocket the centrifugal force presses the ball outwards; as the wheel slows it slides down to the inner end', () => {
	const roll = ( speed, seconds, from = { radius: REST_RADIUS, inward: 0 } ) => {
		let ball = from;
		for ( let step = 0; step < seconds * 60; step++ ) {
			ball = pocketRoll( ball, speed, 1 / 60 );
		}
		return ball;
	};
	const fast = roll( 4, 3 );
	assert.ok( Math.abs( fast.radius - ( POCKET_WALLS.outer - BALL_RADIUS ) ) < 0.003, `out at the wall: ${ fast.radius }` );
	const stopped = roll( 0, 4, fast );
	assert.ok( Math.abs( stopped.radius - ( POCKET_WALLS.inner + BALL_RADIUS ) ) < 0.003, `in at the wall: ${ stopped.radius }` );
	const slow = roll( 0, 0.3, fast );
	assert.ok( slow.radius < fast.radius && slow.radius > stopped.radius, 'slowly, not at once' );
	assert.ok( Math.abs( tuned( { centrifugal: 0 }, () => roll( 4, 4 ) ).radius - ( POCKET_WALLS.inner + BALL_RADIUS ) ) < 0.003, 'no centrifugal force: down at once' );
	// The inner ring lifted (open): the ball rolls on, in under it.
	const gone = roll( 0, 1, { ...stopped, open: true } );
	assert.ok( gone.radius < POCKET_INNER - BALL_RADIUS, `rolled in: ${ gone.radius }` );
	for ( const value of [ fast, stopped, slow ] ) {
		assert.ok( Number.isFinite( value.radius ) && Number.isFinite( value.inward ) );
	}
} );

test( 'a diamond stands towards the top of the turret: higher up it lies further in, and is no higher than it reaches up', () => {
	const [ inward, up ] = deflectorAxis();
	assert.ok( Math.abs( Math.hypot( inward, up ) - 1 ) < 1e-12 && inward > up && up > 0, 'mostly inwards, a little up' );
	const height = PHYSICS.deflectorHeight * up * 0.8;
	const shifted = DEFLECTORS.radius - height / up * inward;
	assert.equal( deflectorAt( 0, shifted, height ), 0, 'struck where it leans to' );
	assert.equal( deflectorAt( 0, DEFLECTORS.radius + DEFLECTORS.short + BALL_RADIUS - 0.005, height ), -1, "not where it stood up straight" );
	assert.equal( deflectorAt( 0, shifted, PHYSICS.deflectorHeight * up + 0.001 ), -1, 'over its top' );
	const taller = tuned( { turretHeight: 2 }, () => deflectorAxis() );
	assert.ok( taller[ 1 ] > up, 'a taller turret: the diamonds stand steeper' );
} );

test( 'inertia: as the wheel slows the ball runs on ahead in its pocket, against the fret before it; at a steady speed it stays', () => {
	const room = 0.05;
	const across = ( accel, seconds ) => {
		let ball = { radius: REST_RADIUS, inward: 0, across: 0, turning: 0, room };
		for ( let step = 0; step < seconds * 60; step++ ) {
			ball = pocketRoll( ball, 2, 1 / 60, accel );
		}
		return ball.across;
	};
	assert.ok( Math.abs( across( -1.5, 2 ) - room ) < 0.002, 'slowing: ahead, at the fret' );
	assert.ok( Math.abs( across( 1.5, 2 ) + room ) < 0.002, 'speeding up: behind' );
	assert.ok( Math.abs( across( 0, 2 ) ) < 1e-9, 'steady: where it lies' );
	assert.ok( Math.abs( tuned( { inertia: 0 }, () => across( -1.5, 2 ) ) ) < 1e-9, 'no inertia: it stays' );
	assert.ok( Math.abs( across( -0.3, 0.2 ) ) < room, 'slowly, not at once' );
} );

test( 'with the trapdoors the pocket is a flat seat: the ball comes to rest in its middle, pressed out a little only while the wheel is fast', () => {
	const roll = ( speed, seconds, from ) => {
		let ball = from;
		for ( let step = 0; step < seconds * 60; step++ ) {
			ball = pocketRoll( ball, speed, 1 / 60 );
		}
		return ball;
	};
	const fast = roll( 4, 3, { radius: POCKET_INNER + BALL_RADIUS, inward: 0, cupped: true } );
	assert.ok( fast.radius > REST_RADIUS && fast.radius < POCKET_OUTER - BALL_RADIUS, `a little out: ${ fast.radius }` );
	const stopped = roll( 0, 4, fast );
	assert.ok( Math.abs( stopped.radius - REST_RADIUS ) < 0.002, `in the middle: ${ stopped.radius }` );
	assert.ok( pocketFloorDrop( POCKET_INNER, 0 ) === 0, 'a flat floor' );
} );

test( 'the pocket dips a little in its middle: once the wheel stops, the ball inertia threw against a fret rolls back to the middle', () => {
	let ball = { radius: REST_RADIUS, inward: 0, across: 0, turning: 0, room: 0.05, cupped: true };
	for ( let step = 0; step < 120; step++ ) {
		ball = pocketRoll( ball, 1.5, 1 / 60, -1.5 );
	}
	assert.ok( ball.across > 0.04, `thrown ahead: ${ ball.across }` );
	for ( let step = 0; step < 240; step++ ) {
		ball = pocketRoll( ball, 0, 1 / 60, 0 );
	}
	assert.ok( Math.abs( ball.across ) < 0.003, `back in the middle: ${ ball.across }` );
} );

test( 'in its pocket the ball never cuts into a fret or a ring: it stops against them', () => {
	for ( const slots of [ 13, 37, 38, 39 ] ) {
		for ( let radius = POCKET_WALLS.inner + BALL_RADIUS; radius <= POCKET_WALLS.outer - BALL_RADIUS + 1e-9; radius += 0.005 ) {
			const room = pocketRoom( radius, slots );
			assert.ok( room >= 0 );
			// From the ball's middle to the fret's face (the fret lies along the radius, half a slice off the middle).
			assert.ok( radius * Math.sin( Math.PI / slots - room ) >= BALL_RADIUS + FRET.half - 1e-9, `${ slots } pockets, ${ radius }: into the fret` );
		}
	}
	// Thrown against a fret by inertia, at the pocket's inner end, it stays clear of it.
	let ball = { radius: POCKET_WALLS.inner + BALL_RADIUS, inward: 0, across: 0, turning: 0, slots: 38 };
	for ( let step = 0; step < 240; step++ ) {
		ball = pocketRoll( ball, 1.5, 1 / 60, -3 );
		assert.ok( ball.radius * Math.sin( Math.PI / 38 - Math.abs( ball.across ) ) >= BALL_RADIUS + FRET.half - 1e-9, `step ${ step }: into the fret` );
		assert.ok( ball.radius >= POCKET_WALLS.inner + BALL_RADIUS - 1e-9 && ball.radius <= POCKET_WALLS.outer - BALL_RADIUS + 1e-9, 'into a ring' );
	}
} );
