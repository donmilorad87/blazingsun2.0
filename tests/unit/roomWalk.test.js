import { test } from 'node:test';
import assert from 'node:assert/strict';
import { COLLIDERS, HALL, SEATS, TABLES, isFree } from '../../src/room/roomData.js';
import { WALKER, nearestSeat, stride, walk, wrapAngle } from '../../src/room/roomWalk.js';

const near = ( a, b, epsilon = 1e-9 ) => Math.abs( a - b ) < epsilon;

test( 'a stride goes where the walker looks, and a diagonal is no longer than a straight one', () => {
	const out = [ 0, 0 ];
	assert.ok( near( stride( out, 1, 0, 0, 2 )[ 1 ], -2 ) && near( out[ 0 ], 0 ), 'yaw 0 walks along -z' );
	assert.ok( near( stride( out, 1, 0, Math.PI / 2, 2 )[ 0 ], 2 ) && near( out[ 1 ], 0 ), 'a quarter turn right walks along +x' );
	assert.ok( near( stride( out, 0, 1, 0, 2 )[ 0 ], 2 ), 'right of -z is +x' );
	stride( out, 1, 1, 0.7, 2 );
	assert.ok( near( Math.hypot( ...out ), 2 ), 'forward and sideways together: the same pace' );
	stride( out, 0.5, 0, 0, 2 );
	assert.ok( near( Math.hypot( ...out ), 1 ), 'a joystick pushed half way walks at half the pace' );
	assert.deepEqual( stride( out, 0, 0, 1, 2 ), [ 0, 0 ] );
	assert.deepEqual( stride( out, 1, 0, NaN, 2 ), [ 0, 0 ] );
	assert.deepEqual( stride( out, 1, 0, 0, Infinity ), [ 0, 0 ] );
} );

test( 'the same distance is walked in one second whatever the frame rate', () => {
	const ends = [ 10, 30, 144 ].map( ( frames ) => {
		const [ step, at ] = [ [ 0, 0 ], [ 0, 12 ] ];
		for ( let frame = 0; frame < frames; frame++ ) {
			stride( step, 1, 0, 0, WALKER.speed / frames );
			walk( at, at[ 0 ], at[ 1 ], step[ 0 ], step[ 1 ] );
		}
		return at[ 1 ];
	} );
	ends.forEach( ( z ) => assert.ok( near( z, 12 - WALKER.speed, 1e-6 ), `ended at ${ z }` ) );
} );

test( 'a free step is taken whole; a wall is slid along', () => {
	const out = [ 0, 0 ];
	walk( out, 0, 12, 0.2, -0.1 );
	assert.ok( near( out[ 0 ], 0.2 ) && near( out[ 1 ], 11.9 ) );
	walk( out, HALL.maxX - WALKER.radius - 0.01, 0, 0.3, -0.3 );
	assert.ok( out[ 0 ] <= HALL.maxX - WALKER.radius && near( out[ 1 ], -0.3 ), 'stopped by the wall, still walking along it' );
	assert.ok( isFree( out[ 0 ], out[ 1 ], WALKER.radius ) );
	assert.deepEqual( walk( out, 1, 2, 0, 0 ), [ 1, 2 ] );
	assert.deepEqual( walk( out, 1, 2, NaN, 0 ), [ 1, 2 ] );
} );

test( 'a table is slid round, and met head-on the walker steps aside instead of standing still', () => {
	const table = COLLIDERS.find( ( { kind, table: key } ) => kind === 'table' && key === 'french' );
	const touching = table.radius + WALKER.radius;
	// Off its middle, between seat 0 and seat 1, walking at the table.
	const out = [ 0, 0 ];
	const angle = Math.PI / 8;
	const from = [ table.x + Math.cos( angle ) * ( touching + 0.001 ), table.z + Math.sin( angle ) * ( touching + 0.001 ) ];
	walk( out, from[ 0 ], from[ 1 ], -0.05, 0 );
	assert.ok( isFree( out[ 0 ], out[ 1 ], WALKER.radius ) );
	assert.ok( Math.hypot( out[ 0 ] - table.x, out[ 1 ] - table.z ) >= touching, 'not inside the table' );
	assert.ok( Math.hypot( out[ 0 ] - from[ 0 ], out[ 1 ] - from[ 1 ] ) > 0.005, 'it moved: along the table' );
	// Head-on into a stool from outside: straight at its middle.
	const stool = COLLIDERS.find( ( { kind, table: key, seat } ) => kind === 'stool' && key === 'french' && seat === 2 );
	const start = [ stool.x, stool.z + stool.radius + WALKER.radius + 0.001 ];
	walk( out, start[ 0 ], start[ 1 ], 0, -0.05 );
	assert.ok( isFree( out[ 0 ], out[ 1 ], WALKER.radius ) );
	assert.ok( Math.abs( out[ 0 ] - start[ 0 ] ) > 0.01, 'it stepped aside' );
	// And it can always walk away again, by the whole step.
	const back = [ 0, 0 ];
	walk( back, out[ 0 ], out[ 1 ], 0, 0.2 );
	assert.ok( near( back[ 1 ] - out[ 1 ], 0.2 ) );
} );

test( 'wherever it is steered, a walker ends on free floor and never jumps', () => {
	let seed = 7;
	const random = () => ( seed = ( seed * 16807 ) % 2147483647 ) / 2147483647;
	const at = [ 0, 13 ];
	let moved = 0;
	for ( let leg = 0; leg < 20000; leg++ ) {
		const heading = random() * Math.PI * 2;
		const length = 0.02 + random() * 0.3; // up to a tenth of a second at full pace
		const before = [ ...at ];
		// A few steps the same way, so that it really runs into things.
		for ( let repeat = 0; repeat < 8; repeat++ ) {
			walk( at, at[ 0 ], at[ 1 ], Math.cos( heading ) * length, Math.sin( heading ) * length );
			assert.ok( isFree( at[ 0 ], at[ 1 ], WALKER.radius ), `leg ${ leg }: stands in something at ${ at }` );
		}
		// Pushed out of a table into a stool's edge, a step can come out a centimetre or two longer than it was.
		assert.ok( Math.hypot( at[ 0 ] - before[ 0 ], at[ 1 ] - before[ 1 ] ) <= 8 * length * 1.1, 'no further than it walked' );
		moved += Math.hypot( at[ 0 ] - before[ 0 ], at[ 1 ] - before[ 1 ] ) > 0 ? 1 : 0;
	}
	assert.ok( moved > 19000, `it kept moving (${ moved } of 20000 legs)` );
} );

test( 'the nearest stool within reach, or none', () => {
	const french = TABLES.find( ( { key } ) => key === 'french' );
	const index = nearestSeat( french.x, french.z + 2.95 );
	assert.deepEqual( [ SEATS[ index ].table, SEATS[ index ].seat ], [ 'french', 2 ], 'in front of the table: its seat towards the entrance' );
	assert.equal( nearestSeat( 0, 13 ), -1 );
	assert.equal( nearestSeat( NaN, 0 ), -1 );
	assert.ok( isFree( french.x, french.z + 2.95, WALKER.radius ), 'where the views put a walker is free floor' );
} );

test( 'an angle is wrapped into what the server takes', () => {
	assert.ok( near( wrapAngle( Math.PI * 2 + 0.5 ), 0.5 ) );
	assert.ok( near( wrapAngle( -Math.PI * 3 + 0.25 ), -Math.PI + 0.25 ) );
	assert.ok( Math.abs( wrapAngle( 1e6 ) ) <= Math.PI );
} );
