import { test } from 'node:test';
import assert from 'node:assert/strict';
import { COLLIDERS, HALL, SEATS, TABLES, WALL, WALLS, isFree, roomIndexAt } from '../../src/room/roomData.js';
import { FOLLOW, JUMP, POSES, WALKER, followZoom, jumpLift, nearestSeat, seatView, stepGait, stride, walk, walkerView, wrapAngle } from '../../src/room/roomWalk.js';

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
	const wall = HALL.minZ + WALL.half; // the face of the north wall, where nothing stands at x = 10
	walk( out, 10, wall + WALKER.radius + 0.01, 0.3, -0.3 );
	assert.ok( out[ 1 ] >= wall + WALKER.radius && near( out[ 0 ], 10.3 ), 'stopped by the wall, still walking along it' );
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

const walker = () => ( { crouch: 0, run: 0, air: -1, ground: JUMP.rest, lift: 0, speed: 1, queued: 0 } );
const WANTS = Object.freeze( { run: false, crouch: false, jump: false, moving: true } );

test( 'a jump is an arc of about half a metre over about 0.6 s, back on the floor at its end', () => {
	assert.ok( JUMP.height >= 0.4 && JUMP.height <= 0.6 && JUMP.seconds >= 0.5 && JUMP.seconds <= 0.7 );
	assert.equal( jumpLift( 0 ), 0 );
	assert.equal( jumpLift( JUMP.seconds ), 0 );
	assert.equal( jumpLift( -1 ), 0, 'on the ground' );
	assert.equal( jumpLift( NaN ), 0 );
	assert.ok( near( jumpLift( JUMP.seconds / 2 ), JUMP.height ), 'its top half way' );
	assert.ok( near( jumpLift( JUMP.seconds / 4 ), jumpLift( JUMP.seconds * 3 / 4 ) ), 'as long up as down' );
} );

test( 'Space jumps once: no second jump in the air, and a moment on the floor before the next one', () => {
	const me = walker();
	assert.equal( stepGait( me, { ...WANTS, jump: true }, 1 / 60 ), 'jump' );
	assert.ok( me.lift > 0 && me.air >= 0 );
	let top = 0;
	for ( let frame = 1; frame < 30; frame++ ) {
		stepGait( me, { ...WANTS, jump: frame === 10 }, 1 / 60 ); // pressed again in the air: nothing
		top = Math.max( top, me.lift );
	}
	assert.ok( near( top, JUMP.height, 0.01 ), `top ${ top }` );
	assert.equal( stepGait( me, WANTS, 1 / 60 ), 'jump', 'still in the air' );
	for ( let frame = 0; frame < 6; frame++ ) {
		stepGait( me, WANTS, 1 / 60 );
	}
	assert.equal( me.lift, 0, 'landed after 0.6 s' );
	assert.equal( stepGait( me, { ...WANTS, jump: true }, 1 / 60 ), 'stand', 'just landed: no jump yet' );
	for ( let frame = 0; frame < JUMP.rest * 60; frame++ ) {
		stepGait( me, WANTS, 1 / 60 );
	}
	assert.equal( stepGait( me, { ...WANTS, jump: true }, 1 / 60 ), 'jump', 'after the rest it jumps again' );
} );

test( 'bunny hops: held, the jumps follow one another with only a touch of the floor; a press just before landing is kept', () => {
	assert.ok( JUMP.rest <= 0.1 && JUMP.buffer >= 0.15, 'a short touch of the floor, a press kept a moment' );
	const me = walker();
	let jumps = 0;
	for ( let frame = 0; frame < 180; frame++ ) { // 3 s with the key held
		const before = me.air;
		stepGait( me, { ...WANTS, jump: true }, 1 / 60 );
		jumps += before < 0 && me.air >= 0 ? 1 : 0;
	}
	assert.ok( jumps >= 4, `${ jumps } jumps in 3 s` );
	// Pressed once, 0.1 s before landing: the next jump starts as soon as the rest allows, without another press.
	const hop = walker();
	stepGait( hop, { ...WANTS, jump: true }, 1 / 60 );
	for ( let frame = 1; frame < 60; frame++ ) {
		stepGait( hop, { ...WANTS, jump: frame === 30 }, 1 / 60 );
		if ( frame > 30 && hop.air >= 0 && hop.air < 0.1 ) {
			return;
		}
	}
	assert.fail( 'the press before landing was lost' );
} );

test( 'Shift runs at about twice the pace, Ctrl crouches at half of it; both come and go smoothly', () => {
	const me = walker();
	assert.ok( WALKER.run >= 1.8 && WALKER.run <= 2.2 && WALKER.crouched <= 0.6 );
	let last = me.speed;
	for ( let frame = 0; frame < 60; frame++ ) {
		assert.equal( stepGait( me, { ...WANTS, run: true }, 1 / 60 ), 'run' );
		assert.ok( me.speed >= last && me.speed - last < 0.2, `no jump in pace at frame ${ frame }` );
		last = me.speed;
	}
	assert.ok( near( me.speed, WALKER.run, 0.01 ), `${ me.speed }` );
	assert.equal( stepGait( me, { ...WANTS, run: true, moving: false }, 1 / 60 ), 'stand', 'standing with Shift held is standing' );
	for ( let frame = 0; frame < 90; frame++ ) {
		assert.equal( stepGait( me, { ...WANTS, run: true, crouch: true }, 1 / 60 ), 'crouch', 'a crouched one does not run' );
	}
	assert.ok( near( me.speed, WALKER.crouched, 0.01 ) && near( me.crouch, 1, 0.01 ), `${ me.speed }` );
	for ( let frame = 0; frame < 90; frame++ ) {
		stepGait( me, WANTS, 1 / 60 );
	}
	assert.ok( near( me.speed, 1, 0.01 ) && me.crouch < 0.01 );
	// The same after a while whatever the frame rate, and nothing moves without time.
	const at = ( frames ) => {
		const one = walker();
		for ( let frame = 0; frame < frames; frame++ ) {
			stepGait( one, { ...WANTS, run: true }, 0.3 / frames );
		}
		return one.speed;
	};
	assert.ok( near( at( 10 ), at( 144 ), 1e-9 ) );
	const still = walker();
	stepGait( still, { ...WANTS, run: true, jump: true }, NaN );
	assert.deepEqual( still, walker() );
} );

test( 'a walker is seen from behind and above, or (V) from its own eyes, lower when crouched', () => {
	const me = { ...walker(), x: 2, z: 5 };
	const out = [ 0, 0, 0 ];
	walkerView( out, me, 0, false, 1.7 );
	assert.ok( near( out[ 0 ], 2 ) && out[ 2 ] > 5 + 4 && out[ 1 ] > 2.5, `behind it (+z, looking along -z): ${ out }` );
	walkerView( out, me, Math.PI / 2, true, 1.7 );
	assert.ok( Math.hypot( out[ 0 ] - 2, out[ 2 ] - 5 ) < 0.2 && out[ 0 ] > 2, `at its eyes, a little forward of its middle: ${ out }` );
	assert.ok( near( out[ 1 ], 1.7 ) );
	walkerView( out, { ...me, crouch: 1 }, 0, true, 1.7 );
	assert.ok( out[ 1 ] < 1.4, 'crouched, the eyes are lower' );
	walkerView( out, { ...me, lift: 0.4 }, 0, true, 1.7 );
	assert.ok( near( out[ 1 ], 2.1 ), 'and they jump with it' );
} );

test( 'the wheel brings the camera closer to the walker, into its eyes at the end, and back out behind it', () => {
	let view = { behind: FOLLOW.behind, first: false, magnify: 1 };
	for ( let notch = 0; notch < 40 && ! view.first; notch++ ) {
		const closer = followZoom( view, -100 );
		assert.ok( closer.first || closer.behind < view.behind, 'each notch in comes closer' );
		view = closer;
	}
	assert.ok( view.first, 'zoomed all the way in: first person' );
	view = followZoom( view, 100 );
	assert.ok( ! view.first && near( view.behind, FOLLOW.near ), `one notch out: just behind (${ view.behind })` );
	for ( let notch = 0; notch < 60; notch++ ) {
		view = followZoom( view, 100 );
	}
	assert.ok( near( view.behind, FOLLOW.far ), 'and no further than far' );
	assert.deepEqual( followZoom( view, NaN ), view, 'a wheel without a number changes nothing' );
	const me = { ...walker(), x: 0, z: 0 };
	const [ close, far ] = [ [ 0, 0, 0 ], [ 0, 0, 0 ] ];
	walkerView( close, me, 0, false, 1.7, FOLLOW.near );
	walkerView( far, me, 0, false, 1.7, FOLLOW.far );
	assert.ok( near( close[ 2 ], FOLLOW.near ) && near( far[ 2 ], FOLLOW.far ) && far[ 1 ] > close[ 1 ], `further back and higher: ${ close } ${ far }` );
} );

test( 'past the eyes the wheel magnifies the view (to watch a board), and back out to the eyes, then behind', () => {
	let view = { behind: FOLLOW.near, first: true, magnify: 1 };
	for ( let notch = 0; notch < 40; notch++ ) {
		const closer = followZoom( view, -100 );
		assert.ok( closer.first && closer.magnify >= view.magnify, 'in: more magnified' );
		view = closer;
	}
	assert.ok( near( view.magnify, FOLLOW.magnify ), `no more than ${ FOLLOW.magnify }x (${ view.magnify })` );
	for ( let notch = 0; notch < 40 && view.magnify > 1; notch++ ) {
		view = followZoom( view, 100 );
		assert.ok( view.first, 'out: still at the eyes while magnified' );
	}
	assert.equal( view.magnify, 1 );
	view = followZoom( view, 100 );
	assert.ok( ! view.first && view.magnify === 1, 'then out of the eyes' );
	assert.equal( followZoom( { behind: FOLLOW.behind, first: false, magnify: 1 }, -100 ).magnify, 1, 'behind the walker nothing is magnified' );
} );

test( 'seated, the camera is at the eyes over the stool, or (V) behind and over the shoulder; both look at the table', () => {
	for ( const seat of [ SEATS[ 0 ], SEATS[ 13 ], SEATS[ 30 ] ] ) {
		const table = TABLES.find( ( { key } ) => key === seat.table );
		const apart = ( [ x, , z ] ) => Math.hypot( x - table.x, z - table.z );
		for ( const upright of [ false, true ] ) {
			const eyes = seatView( seat, false, upright );
			const over = seatView( seat, true, upright );
			assert.ok( Math.hypot( eyes.position[ 0 ] - seat.x, eyes.position[ 2 ] - seat.z ) < 0.3, 'over the stool' );
			assert.ok( apart( over.position ) > apart( [ seat.x, 0, seat.z ] ) + 0.5, 'behind the stool' );
			assert.ok( over.position[ 1 ] > 1.7 && over.position[ 1 ] < 3.2, 'over the seated head, under the ceiling' );
			assert.ok( eyes.yaw === seat.yaw && eyes.pitch < 0 && over.pitch < 0, 'towards the table, down' );
			// Over the shoulder, it looks at the seat's terminal, in front of the stool.
			const aim = Math.atan2( seat.x + seat.facing[ 0 ] * 0.9 - over.position[ 0 ], -( seat.z + seat.facing[ 1 ] * 0.9 - over.position[ 2 ] ) );
			assert.ok( Math.abs( wrapAngle( over.yaw - aim ) ) < 1e-9 && Math.abs( wrapAngle( over.yaw - seat.yaw ) ) < 0.6, 'at the terminal, about the way the seat faces' );
			assert.ok( isFree( over.position[ 0 ], over.position[ 2 ], 0.05 ), 'not inside a stool or a table' );
		}
	}
} );

test( 'from room to room a walker goes only through the doors, and never through a wall however fast', () => {
	const at = [ 0, 0 ];
	const go = ( x, z, dx, dz, steps ) => {
		at[ 0 ] = x;
		at[ 1 ] = z;
		for ( let step = 0; step < steps; step++ ) {
			walk( at, at[ 0 ], at[ 1 ], dx, dz );
			assert.ok( isFree( at[ 0 ], at[ 1 ], WALKER.radius ), `stands in something at ${ at }` );
		}
		return roomIndexAt( at[ 0 ], at[ 1 ] );
	};
	assert.equal( go( 0, 10, 0, -0.64, 80 ), 1, 'straight north through the door into the tombola room' );
	assert.equal( go( 0, 10, 0, 0.64, 80 ), 3, 'and south into the card room' );
	assert.equal( go( 12, 10, 0, -0.64, 80 ), 0, 'beside the door the wall stops it' );
	assert.ok( at[ 1 ] >= -16 + WALL.half + WALKER.radius - 1e-6 );
	assert.equal( go( 10, -42, 0.64, 0, 80 ), 4, 'east from the tombola room through its door into the lobby' );
	assert.equal( go( 34, -30, 0, 0.64, 80 ), 2, 'south from the lobby through the game room into sports' );
	assert.equal( go( 10, -4, 0.64, 0, 80 ), 7, 'east from the roulette room through its door into the game room' );
	assert.equal( go( 34, 10, -0.64, 0, 80 ), 7, 'west from the game room beside its door: the wall of the roulette room stops it' );
	assert.equal( go( 30, 31, -0.64, 0, 80 ), 3, 'west from sports through its door into the card room' );
	assert.equal( go( 10, 14, 0.64, 0, 80 ), 0, 'east from the roulette room far from the door: the wall stops it' );
	assert.equal( go( 10, -30, 0.64, 0, 80 ), 1, 'but not through the wall beside it' );
	// A camera kept out of the walls only flies over the tables.
	walk( at, 0, -2, 0, -0.4, 0.4, WALLS );
	assert.ok( Math.abs( at[ 1 ] + 2.4 ) < 1e-9, 'nothing but walls in its way' );
} );

test( 'a pose is one of the six the server takes', () => {
	assert.deepEqual( POSES, [ 'stand', 'run', 'crouch', 'jump', 'crawl', 'sit' ] );
} );
