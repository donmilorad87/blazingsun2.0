import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SEATS, STOOL, TABLE } from '../../src/room/roomData.js';
import { FIGURES, FIGURE_INDICES, FIGURE_MESHES, FIGURE_VERTICES, figureMesh, poseFigure } from '../../src/room/roomFigure.js';
import { KIND, STRIDE } from '../../src/room/roomGeometry.js';

const STANDING = { x: 0, z: 0, dir: 0, phase: 0, pace: 0, seat: null };

/** A posed figure's vertices as objects. */
function posed( name, person, slot = 0 ) {
	const out = new Float32Array( ( slot + 1 ) * FIGURE_VERTICES * STRIDE );
	poseFigure( out, slot, FIGURE_MESHES[ name ], person );
	const points = [];
	for ( let index = slot * FIGURE_VERTICES * STRIDE; index < out.length; index += STRIDE ) {
		points.push( { x: out[ index ], y: out[ index + 1 ], z: out[ index + 2 ], normal: Math.hypot( out[ index + 3 ], out[ index + 4 ], out[ index + 5 ] ), u: out[ index + 6 ], kind: out[ index + 11 ] } );
	}
	return points;
}
const bounds = ( points, axis ) => [ Math.min( ...points.map( ( point ) => point[ axis ] ) ), Math.max( ...points.map( ( point ) => point[ axis ] ) ) ];
/** How wide the figure is between two heights. */
const width = ( points, low, high ) => {
	const [ left, right ] = bounds( points.filter( ( { y } ) => y >= low && y <= high ), 'x' );
	return right - left;
};

test( 'both figures are whole and are the same pieces: as many vertices, the same indices, all within 16 bits for 40 people', () => {
	assert.deepEqual( FIGURES, [ 'male', 'female' ] );
	for ( const name of FIGURES ) {
		const figure = FIGURE_MESHES[ name ];
		assert.equal( figure.count, FIGURE_VERTICES, name );
		assert.equal( figure.rest.length, FIGURE_VERTICES * STRIDE );
		assert.deepEqual( figure.indices, FIGURE_MESHES.male.indices );
		assert.equal( figure.indices.length % 3, 0 );
		assert.ok( figure.indices.every( ( index ) => index < FIGURE_VERTICES ) );
		assert.ok( figure.rest.every( Number.isFinite ) );
		for ( const point of posed( name, STANDING ) ) {
			assert.ok( Math.abs( point.normal - 1 ) < 1e-5, `${ name }: a normal of length ${ point.normal }` );
			assert.equal( point.kind, KIND.paint );
			assert.ok( point.u < 0, 'no picture' );
		}
	}
	assert.equal( FIGURE_INDICES, FIGURE_MESHES.male.indices.length );
	assert.ok( FIGURE_VERTICES * 40 <= 65536, `${ FIGURE_VERTICES } vertices a figure` );
	assert.throws( () => figureMesh( 'robot' ), /no such figure/ );
} );

test( 'a standing figure is a person\'s size, with its feet on the floor', () => {
	for ( const [ name, tall ] of [ [ 'male', 1.8 ], [ 'female', 1.68 ] ] ) {
		const points = posed( name, STANDING );
		const [ low, high ] = bounds( points, 'y' );
		assert.ok( Math.abs( low ) < 1e-6, `${ name }: feet at ${ low }` );
		assert.ok( Math.abs( high - tall ) < 0.03, `${ name }: ${ high } tall` );
		assert.ok( bounds( points, 'x' ).every( ( x ) => Math.abs( x ) < 0.4 ) && bounds( points, 'z' ).every( ( z ) => Math.abs( z ) < 0.3 ), `${ name } fits its place on the floor` );
	}
} );

test( 'the two are told apart by their outline: his shoulders, her dress and her long hair', () => {
	const [ man, woman ] = [ posed( 'male', STANDING ), posed( 'female', STANDING ) ];
	// Without the arms: the pieces within the shoulders' own width.
	const torso = ( points ) => points.filter( ( { x } ) => Math.abs( x ) < 0.26 );
	assert.ok( width( torso( man ), 1.4, 1.5 ) > width( torso( woman ), 1.3, 1.38 ) + 0.1, 'he is broader in the shoulders' );
	assert.ok( width( woman, 0.4, 0.6 ) > width( man, 0.4, 0.6 ) + 0.2, 'her dress is wide at the knee, his legs are not' );
	assert.ok( width( woman, 0.4, 0.6 ) > width( torso( woman ), 0.9, 1.0 ) + 0.2, 'the dress flares out below her waist' );
	// The hair is what lies behind the back of the body: hers reaches down her back, his stays on his head.
	const hair = ( points ) => bounds( points.filter( ( { z } ) => z > 0.118 ), 'y' );
	assert.ok( hair( woman )[ 0 ] < 1.68 - 0.5, 'her hair hangs below her shoulders' );
	assert.ok( hair( man )[ 0 ] > 1.8 - 0.3, 'his does not' );
} );

test( 'it is placed and turned where the person is, in its own slot of the vertices', () => {
	const there = posed( 'male', { ...STANDING, x: 5, z: -3, dir: Math.PI / 2 }, 2 );
	const [ low, high ] = bounds( there, 'x' );
	assert.ok( low > 4.6 && high < 5.4 && bounds( there, 'z' ).every( ( z ) => Math.abs( z + 3 ) < 0.45 ) );
	// Looking along +x: the toes (the lowest, foremost points) are ahead of the heels.
	const feet = there.filter( ( { y } ) => y < 0.05 );
	assert.ok( bounds( feet, 'x' )[ 1 ] - 5 > 5 - bounds( feet, 'x' )[ 0 ], 'the toes point where it looks' );
} );

test( 'walking swings the legs and the arms against each other, and standing still does not', () => {
	const stride = posed( 'male', { ...STANDING, phase: Math.PI / 2, pace: 1 } );
	const feet = stride.filter( ( { y, z } ) => y < 0.35 && Math.abs( z ) > 0.2 );
	const [ left, right ] = [ feet.filter( ( { x } ) => x < 0 ), feet.filter( ( { x } ) => x > 0 ) ];
	assert.ok( bounds( left, 'z' )[ 0 ] < -0.25 && bounds( right, 'z' )[ 1 ] > 0.25, 'one foot ahead, the other behind' );
	const hands = stride.filter( ( { y, x } ) => y < 1.0 && y > 0.8 && Math.abs( x ) > 0.27 );
	assert.ok( bounds( hands.filter( ( { x } ) => x < 0 ), 'z' )[ 1 ] > 0.15 && bounds( hands.filter( ( { x } ) => x > 0 ), 'z' )[ 0 ] < -0.15, 'the arm swings against its leg' );
	assert.ok( bounds( stride, 'y' )[ 0 ] > -0.02, 'no foot under the floor' );
	assert.deepEqual( posed( 'male', { ...STANDING, phase: Math.PI / 2, pace: 0 } ).map( ( { z } ) => z ), posed( 'male', STANDING ).map( ( { z } ) => z ), 'at rest whatever the phase' );
} );

test( 'crouched, a figure is lower with its knees bent and its feet on the floor; jumping, it is off the floor', () => {
	for ( const name of FIGURES ) {
		const [ standLow, standHigh ] = bounds( posed( name, STANDING ), 'y' );
		const crouched = posed( name, { ...STANDING, crouch: 1 } );
		const [ low, high ] = bounds( crouched, 'y' );
		assert.ok( Math.abs( low ) < 0.03, `${ name }: crouched feet at ${ low }` );
		assert.ok( high < standHigh - 0.3 && high > standHigh - 0.7, `${ name }: crouched head at ${ high }` );
		assert.ok( bounds( crouched, 'z' )[ 0 ] < bounds( posed( name, STANDING ), 'z' )[ 0 ] - 0.15, `${ name }: the knees come forward` );
		const half = bounds( posed( name, { ...STANDING, crouch: 0.5 } ), 'y' )[ 1 ];
		assert.ok( half < standHigh && half > high, 'half way is between' );
		const [ airLow, airHigh ] = bounds( posed( name, { ...STANDING, lift: 0.5 } ), 'y' );
		assert.ok( airLow > standLow + 0.3 && airHigh > standHigh + 0.3, `${ name }: in the air from ${ airLow } to ${ airHigh }` );
		// Seated, neither counts.
		const seat = SEATS[ 0 ];
		assert.deepEqual( posed( name, { ...STANDING, seat, crouch: 1, lift: 0.5, run: 1 } ).map( ( { y } ) => y ), posed( name, { ...STANDING, seat } ).map( ( { y } ) => y ) );
	}
} );

test( 'seen from its own eyes a figure has no head: its body, arms and legs stay where they are', () => {
	for ( const name of FIGURES ) {
		const seat = SEATS[ 3 ];
		const whole = posed( name, { ...STANDING, seat } );
		const out = new Float32Array( FIGURE_VERTICES * STRIDE );
		poseFigure( out, 0, FIGURE_MESHES[ name ], { ...STANDING, seat }, true );
		const headless = [];
		for ( let index = 0; index < out.length; index += STRIDE ) {
			headless.push( { x: out[ index ], y: out[ index + 1 ], z: out[ index + 2 ] } );
		}
		const top = bounds( whole, 'y' )[ 1 ];
		assert.ok( bounds( headless, 'y' )[ 1 ] < top - 0.15, `${ name }: no head (${ bounds( headless, 'y' )[ 1 ] } under ${ top })` );
		const moved = headless.filter( ( point, index ) => point.x !== whole[ index ].x || point.y !== whole[ index ].y || point.z !== whole[ index ].z );
		assert.ok( moved.length > 0 && moved.length < FIGURE_VERTICES / 3, `${ name }: only the head and hair go (${ moved.length })` );
		// What goes is folded into one point at the neck: nothing of it is drawn.
		assert.equal( new Set( moved.map( ( { x, y, z } ) => `${ x },${ y },${ z }` ) ).size, 1 );
	}
} );

test( 'running, the legs and arms swing further than walking', () => {
	const reach = ( person ) => {
		const [ back, front ] = bounds( posed( 'male', person ), 'z' );
		return front - back;
	};
	const walking = { ...STANDING, phase: Math.PI / 2, pace: 1 };
	assert.ok( reach( { ...walking, run: 1 } ) > reach( walking ) + 0.1, `${ reach( { ...walking, run: 1 } ) } against ${ reach( walking ) }` );
	assert.ok( bounds( posed( 'male', { ...walking, run: 1 } ), 'y' )[ 0 ] > -0.03, 'no foot under the floor' );
} );

test( 'seated, a figure sits on its stool, facing the wheel, knees towards the table and under its top', () => {
	for ( const name of FIGURES ) {
		const seat = SEATS[ 0 ]; // on the +x side of its table, looking along -x
		const points = posed( name, { ...STANDING, x: 99, z: 99, seat } );
		const [ low, high ] = bounds( points, 'y' );
		assert.ok( high < FIGURE_MESHES[ name ].hip + 0.95 && high > STOOL.seatY + 0.6, `${ name }: head at ${ high }` );
		assert.ok( low > 0.2, `${ name }: the feet hang above the floor (${ low })` );
		const [ front, back ] = bounds( points, 'x' );
		assert.ok( front < seat.x - 0.35 && front > seat.x - 0.75, `${ name }: knees and hands towards the table (${ seat.x - front })` );
		assert.ok( back < seat.x + 0.3, name );
		assert.ok( bounds( points, 'z' ).every( ( z ) => Math.abs( z - seat.z ) < 0.4 ), `${ name } is over its stool, not where it walked` );
		// The thighs rest on the stool's seat and stay under the table's top.
		const thighs = points.filter( ( { x, y } ) => x < seat.x - 0.2 && y < 1.0 && y > 0.6 );
		assert.ok( thighs.length > 0 && bounds( thighs, 'y' )[ 0 ] >= STOOL.seatY - 0.13 && bounds( thighs, 'y' )[ 1 ] <= TABLE.rimY + 0.16, name );
	}
} );

test( 'the figures are smooth: every point of their skin has one normal, and round a limb the normals turn evenly', () => {
	for ( const name of FIGURES ) {
		const { rest, count } = FIGURE_MESHES[ name ];
		// Points that lie in the same place (a skin's seam, a ball's pole, one piece's twin) are lit alike: no hard edges.
		const normals = new Map();
		for ( let index = 0; index < count * STRIDE; index += STRIDE ) {
			const place = Array.from( rest.subarray( index, index + 3 ), ( value ) => value.toFixed( 4 ) ).join();
			const normal = Array.from( rest.subarray( index + 3, index + 6 ) );
			const before = normals.get( place ) ?? normal;
			assert.ok( Math.hypot( ...normal.map( ( value, axis ) => value - before[ axis ] ) ) < 1e-3, `${ name }: two normals at ${ place }` );
			normals.set( place, normal );
		}
		// More than the six directions of a box: the light runs round the body.
		const directions = new Set( Array.from( { length: count }, ( _, vertex ) => Array.from( rest.subarray( vertex * STRIDE + 3, vertex * STRIDE + 6 ), ( value ) => value.toFixed( 1 ) ).join() ) );
		assert.ok( directions.size > 60, `${ name }: ${ directions.size } directions of the skin` );
	}
	assert.ok( FIGURE_VERTICES <= 480, `${ FIGURE_VERTICES } vertices a figure: about what the boxes took` );
} );
