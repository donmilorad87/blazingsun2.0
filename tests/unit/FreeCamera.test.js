import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FreeCamera } from '../../src/room/FreeCamera.js';
import { CEILING_DROP, HALL } from '../../src/room/roomData.js';
import { lookAt, multiply, perspective } from '../../src/space/shapes3d.js';

const near = ( a, b, epsilon = 1e-6 ) => Math.abs( a - b ) < epsilon;

test( 'the camera walks where it looks, level with the floor, and turns', () => {
	const camera = new FreeCamera();
	camera.place( { position: [ 0, 2, 0 ], yaw: 0, pitch: -0.5 } );
	camera.move( { forward: 1, right: 0, up: 0, turn: 0 }, 1 );
	assert.ok( camera.position[ 2 ] < -1 && near( camera.position[ 0 ], 0 ) && near( camera.position[ 1 ], 2 ), 'forward is along -z, not down the slope of its look' );
	camera.place( { position: [ 0, 2, 0 ], yaw: Math.PI / 2, pitch: 0 } );
	camera.move( { forward: 1, right: 0, up: 0, turn: 0 }, 1 );
	assert.ok( camera.position[ 0 ] > 1 && near( camera.position[ 2 ], 0 ), 'a quarter turn right looks along +x' );
	camera.move( { forward: 0, right: 1, up: 1, turn: 1 }, 0.5 );
	assert.ok( camera.position[ 2 ] > 0.5 && camera.position[ 1 ] > 2 && camera.yaw > Math.PI / 2 );
} );

test( 'it stays inside the hall, above the floor and under the ceiling, and cannot look over its own head', () => {
	const camera = new FreeCamera();
	camera.place( { position: [ 0, 2, 0 ], yaw: Math.PI / 2, pitch: 0 } );
	for ( let step = 0; step < 100; step++ ) {
		camera.move( { forward: 1, right: 1, up: 1, turn: 0 }, 1 );
	}
	assert.ok( camera.position[ 0 ] < HALL.maxX && camera.position[ 0 ] > HALL.maxX - 1 );
	assert.ok( camera.position[ 2 ] < HALL.maxZ && camera.position[ 2 ] > HALL.maxZ - 1 );
	assert.ok( camera.position[ 1 ] < HALL.height - CEILING_DROP && camera.position[ 1 ] > HALL.height - CEILING_DROP - 1 );
	camera.move( { forward: 0, right: 0, up: -1, turn: 0 }, 100 );
	assert.ok( camera.position[ 1 ] > 0 && camera.position[ 1 ] < 1 );
	camera.lookBy( 0, 10 );
	assert.ok( camera.pitch < Math.PI / 2 );
	camera.lookBy( 0, -20 );
	assert.ok( camera.pitch > -Math.PI / 2 );
	camera.move( { forward: Number.NaN, right: 0, up: 0, turn: 0 }, 1 );
	assert.ok( camera.position.every( Number.isFinite ), 'a broken input moves nothing' );
} );

test( 'it flies to a view in steps and arrives; a step of one\'s own ends the flight', () => {
	const camera = new FreeCamera();
	camera.place( { position: [ 0, 2, 0 ], yaw: 3, pitch: 0 } );
	const view = { position: [ 8, 3, -2 ], yaw: -3, pitch: -0.4 };
	camera.flyTo( view );
	camera.step( 0.1 );
	assert.ok( camera.position[ 0 ] > 0 && camera.position[ 0 ] < 8 );
	assert.ok( camera.yaw > 3, 'the short way round: on past half a turn, not back through zero' );
	for ( let step = 0; step < 200; step++ ) {
		camera.step( 0.05 );
	}
	assert.ok( near( camera.position[ 0 ], 8, 1e-3 ) && near( camera.position[ 1 ], 3, 1e-3 ) && near( camera.position[ 2 ], -2, 1e-3 ) );
	assert.ok( near( Math.sin( camera.yaw ), Math.sin( -3 ), 1e-3 ) && near( camera.pitch, -0.4, 1e-3 ) );
	camera.flyTo( { position: [ 0, 2, 0 ], yaw: 0, pitch: 0 } );
	camera.lookBy( 0.1, 0 );
	const [ x ] = camera.position;
	camera.step( 1 );
	assert.equal( camera.position[ 0 ], x );
} );

test( 'its matrix is the perspective of what it looks at, written into the same array every time', () => {
	const camera = new FreeCamera();
	camera.place( { position: [ 3, 2.5, 7 ], yaw: 0.7, pitch: -0.3 } );
	const matrix = camera.viewProjection( 1.6 );
	const ahead = [ 3 + Math.sin( 0.7 ) * Math.cos( -0.3 ), 2.5 + Math.sin( -0.3 ), 7 - Math.cos( 0.7 ) * Math.cos( -0.3 ) ];
	const expected = multiply( perspective( FreeCamera.FOV, 1.6, FreeCamera.NEAR, FreeCamera.FAR ), lookAt( [ 3, 2.5, 7 ], ahead ) );
	expected.forEach( ( value, index ) => assert.ok( near( matrix[ index ], value, 1e-4 ), `${ index }: ${ matrix[ index ] } / ${ value }` ) );
	assert.equal( camera.viewProjection( 1 ), matrix );
} );

test( 'the way through a point of the picture leads to what the camera shows at that point', () => {
	const camera = new FreeCamera();
	camera.place( { position: [ 3, 1.6, -4 ], yaw: 0.8, pitch: -0.6 } );
	const aspect = 1.7;
	const matrix = camera.viewProjection( aspect );
	for ( const [ x, y ] of [ [ 0, 0 ], [ 0.6, -0.3 ], [ -0.9, 0.8 ] ] ) {
		const ray = camera.ray( x, y, aspect );
		const point = camera.position.map( ( value, axis ) => value + ray[ axis ] * 5 );
		const shown = [ 0, 1, 3 ].map( ( row ) => matrix[ row ] * point[ 0 ] + matrix[ 4 + row ] * point[ 1 ] + matrix[ 8 + row ] * point[ 2 ] + matrix[ 12 + row ] );
		assert.ok( near( shown[ 0 ] / shown[ 2 ], x ) && near( shown[ 1 ] / shown[ 2 ], y ), `${ x }, ${ y }` );
	}
} );

test( 'it tells what may be in its picture: a ball in front of it, not one behind it or far to the side', () => {
	const camera = new FreeCamera();
	camera.place( { position: [ 0, 1.6, 0 ], yaw: 0, pitch: 0 } ); // looks along -z
	camera.viewProjection( 1.6 );
	assert.equal( camera.sees( [ 0, 1.6, -5 ], 0.6 ), true );
	assert.equal( camera.sees( [ 0, 1.6, 5 ], 0.6 ), false, 'behind' );
	assert.equal( camera.sees( [ 30, 1.6, -5 ], 0.6 ), false, 'far to the right' );
	assert.equal( camera.sees( [ 0, 20, -5 ], 0.6 ), false, 'far above' );
	// At the picture's edge, half in it: seen. Right behind the camera's back but reaching round it: seen too.
	const edge = camera.ray( 1, 0, 1.6 ).map( ( value, axis ) => camera.position[ axis ] + value * 5 );
	assert.equal( camera.sees( [ edge[ 0 ] + 0.4, edge[ 1 ], edge[ 2 ] ], 0.6 ), true );
	assert.equal( camera.sees( [ 0, 1.6, 0.3 ], 0.6 ), true );
} );

test( 'it tells whether a flat opening (a door) may be in its picture, also one wider than the picture, never one behind it', () => {
	const camera = new FreeCamera();
	camera.place( { position: [ 0, 1.6, 0 ], yaw: 0, pitch: 0 } ); // looks along -z
	camera.viewProjection( 1.6 );
	const door = ( x, z, half ) => [ [ x - half, 0, z ], [ x + half, 0, z ], [ x + half, 2.8, z ], [ x - half, 2.8, z ] ];
	assert.equal( camera.seesQuad( door( 0, -10, 1.5 ) ), true, 'in front' );
	assert.equal( camera.seesQuad( door( 0, 0.8, 1.5 ) ), false, 'just behind the back: the ball of sees() would say yes' );
	assert.equal( camera.seesQuad( door( 30, -5, 1.5 ) ), false, 'far to the right' );
	assert.equal( camera.seesQuad( door( 0, -1, 50 ) ), true, 'wider than the picture: its corners all outside it' );
	assert.equal( camera.seesQuad( [ [ -1, 0, 1 ], [ 1, 0, 1 ], [ 1, 2.8, -3 ], [ -1, 2.8, -3 ] ] ), true, 'reaching from behind into the picture' );
} );

test( 'a view square down on a leaning table: its far and near edges where they are asked for, or all of its breadth in the picture', () => {
	// A table that rises towards -x, looked at from its +x end; 0.4 m broad (along z).
	const [ far, close ] = [ [ 2.35, 1.13, 0 ], [ 3, 1, 0 ] ];
	const long = Math.hypot( 0.65, 0.13 );
	const table = { far, near: close, width: 0.4, up: [ 0.13 / long, 0.65 / long, 0 ] };
	const camera = new FreeCamera();
	const shown = ( aspect, [ x, y, z ] ) => {
		const matrix = camera.viewProjection( aspect );
		const at = ( row ) => matrix[ row ] * x + matrix[ 4 + row ] * y + matrix[ 8 + row ] * z + matrix[ 12 + row ];
		return [ at( 0 ) / at( 3 ), at( 1 ) / at( 3 ) ];
	};
	camera.place( FreeCamera.over( table, 0.6, 0.7, -0.3 ) );
	assert.ok( near( camera.pitch, Math.atan2( 0.13, 0.65 ) - Math.PI / 2 ) && near( camera.yaw, -Math.PI / 2 ), 'along the table\'s own up, its far edge up the picture' );
	assert.ok( near( shown( 0.6, far )[ 0 ], 0 ) && near( shown( 0.6, far )[ 1 ], 0.7 ), 'the far edge' );
	assert.ok( near( shown( 0.6, close )[ 0 ], 0 ) && near( shown( 0.6, close )[ 1 ], -0.3 ), 'the near edge' );
	assert.ok( Math.abs( shown( 0.6, [ 3, 1, 0.2 ] )[ 0 ] ) < 0.96, 'its breadth has room' );
	// A picture too narrow for that: from further off, the breadth just in the picture and the table in the middle of its room.
	camera.place( FreeCamera.over( table, 0.15, 0.7, -0.3 ) );
	assert.ok( near( Math.abs( shown( 0.15, [ 3, 1, 0.2 ] )[ 0 ] ), 0.96 ) );
	assert.ok( near( ( shown( 0.15, far )[ 1 ] + shown( 0.15, close )[ 1 ] ) / 2, 0.2 ) && shown( 0.15, far )[ 1 ] < 0.7 );
} );

test( 'a zoomed picture: a point is drawn where the zoom shows it, the ray through that place finds it, and it is still seen', () => {
	const camera = new FreeCamera();
	camera.place( { position: [ 1, 2, 3 ], yaw: 0.4, pitch: -0.6 } );
	const aspect = 0.5;
	const point = [ 1.6, 1.1, 1.2 ];
	const shown = () => {
		const matrix = camera.viewProjection( aspect );
		const at = ( row ) => matrix[ row ] * point[ 0 ] + matrix[ 4 + row ] * point[ 1 ] + matrix[ 8 + row ] * point[ 2 ] + matrix[ 12 + row ];
		return [ at( 0 ) / at( 3 ), at( 1 ) / at( 3 ) ];
	};
	const fit = shown();
	Object.assign( camera.zoom, { width: 200, height: 400 } );
	camera.zoom.zoomAt( 50, 300, 2.5 );
	const [ x, y ] = shown();
	assert.ok( near( x, 2.5 * fit[ 0 ] + camera.zoom.x ) && near( y, 2.5 * fit[ 1 ] + camera.zoom.y ), 'drawn through the zoom' );
	// The ray through where it is shown passes through it: a click there is a click on it.
	const ray = camera.ray( x, y, aspect );
	const to = point.map( ( value, axis ) => value - camera.position[ axis ] );
	const along = ( to[ 0 ] * ray[ 0 ] + to[ 1 ] * ray[ 1 ] + to[ 2 ] * ray[ 2 ] ) / ( ray[ 0 ] ** 2 + ray[ 1 ] ** 2 + ray[ 2 ] ** 2 );
	assert.ok( to.every( ( value, axis ) => near( value, ray[ axis ] * along, 1e-5 ) ), 'the ray finds it' );
	if ( Math.abs( x ) <= 1 && Math.abs( y ) <= 1 ) {
		assert.equal( camera.sees( point, 0.01 ), true );
	}
	camera.zoom.reset();
	assert.ok( near( shown()[ 0 ], fit[ 0 ] ) );
} );
