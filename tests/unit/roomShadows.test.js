import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FLOOR_CELL, bakeFloor, bakeVertices, castingLights, lightMatrix, transmitted } from '../../src/room/roomShadows.js';
import { KIND, STRIDE } from '../../src/room/roomGeometry.js';

const box = ( min, max, opacity = 1 ) => ( { min, max, opacity } );
const cylinder = ( x, z, radius, low, high, opacity = 1 ) => ( { x, z, radius, low, high, opacity } );
const light = ( x, y, z, power = 1, casts = true ) => ( { x, y, z, power, casts } );
const ROOM = { minX: -5, maxX: 5, minZ: -5, maxZ: 5 };

/** The baked brightness (0 to 1) of the floor at x, z. */
function floorAt( { columns, data }, x, z ) {
	const column = Math.floor( ( x - ROOM.minX ) / FLOOR_CELL );
	const row = Math.floor( ( z - ROOM.minZ ) / FLOOR_CELL );
	return data[ row * columns + column ] / 255;
}

/** x, y, z with an up normal, a paint and a kind, as a room's vertex. */
const vertex = ( [ x, y, z ], kind = KIND.paint, normal = [ 0, 1, 0 ] ) => [ x, y, z, ...normal, -1, -1, 0.5, 0.5, 0.5, kind ];

test( 'a ray is stopped by a box or a cylinder on its way, partly by a see-through one, and not by one it starts in', () => {
	const solidBox = box( [ -0.5, 0, -0.5 ], [ 0.5, 1, 0.5 ] );
	assert.equal( transmitted( [ solidBox ], [ -2, 0.5, 0 ], [ 2, 0.5, 0 ] ), 0 );
	assert.equal( transmitted( [ solidBox ], [ -2, 1.5, 0 ], [ 2, 1.5, 0 ] ), 1, 'over it' );
	assert.equal( transmitted( [ solidBox ], [ -2, 0.5, 0 ], [ -1, 0.5, 0 ] ), 1, 'ends before it' );
	assert.equal( transmitted( [ box( [ -0.5, 0, -0.5 ], [ 0.5, 1, 0.5 ], 0.4 ) ], [ -2, 0.5, 0 ], [ 2, 0.5, 0 ] ), 0.6 );
	assert.equal( transmitted( [ solidBox ], [ 0, 0.5, 0 ], [ 3, 3, 0 ] ), 1, 'a surface inside its own box' );
	assert.equal( transmitted( [ solidBox, box( [ 1, 0, -1 ], [ 1.2, 3, 1 ], 0.5 ) ], [ -2, 0.5, 0 ], [ 2, 0.5, 0 ] ), 0 );
	const stool = cylinder( 0, 0, 0.3, 0, 0.8 );
	assert.equal( transmitted( [ stool ], [ -1, 0.4, 0 ], [ 1, 0.4, 0.1 ] ), 0 );
	assert.equal( transmitted( [ stool ], [ -1, 0.4, 0.5 ], [ 1, 0.4, 0.5 ] ), 1, 'beside it' );
	assert.equal( transmitted( [ stool ], [ -1, 0.9, 0 ], [ 1, 1.5, 0 ] ), 1, 'over it' );
	assert.equal( transmitted( [ stool ], [ -1, 1.2, 0 ], [ 1, 0.2, 0 ] ), 0, 'down through its top' );
	assert.equal( transmitted( [ stool ], [ 0, 0.5, 0 ], [ 1, 3, 0 ] ), 1, 'from inside it' );
} );

test( 'the floor is darker behind a box than before it, on the side away from the light, and turns with the light', () => {
	const occluders = [ box( [ 1, 0, -0.5 ], [ 1.5, 1.2, 0.5 ] ) ];
	const fromLeft = bakeFloor( ROOM, [ light( -1, 3, 0 ) ], occluders );
	assert.equal( fromLeft.columns, 100 );
	assert.equal( fromLeft.rows, 100 );
	const [ behind, before, open ] = [ floorAt( fromLeft, 2.9, 0 ), floorAt( fromLeft, 0.2, 0 ), floorAt( fromLeft, 2.6, 3.5 ) ];
	assert.ok( behind < open * 0.7, `behind ${ behind } against open ${ open }` );
	assert.ok( before > behind + 0.2, `before ${ before }` );
	// The light on the other side throws the shadow the other way.
	const fromRight = bakeFloor( ROOM, [ light( 4, 3, 0 ) ], occluders );
	assert.ok( floorAt( fromRight, 0.2, 0 ) < floorAt( fromRight, 2.6, 0 ) - 0.2 );
	// A higher light throws a shorter shadow.
	const high = bakeFloor( ROOM, [ light( -1, 6, 0 ) ], occluders );
	assert.ok( floorAt( high, 2.9, 0 ) > behind + 0.2 );
} );

test( 'two lights give two softer shadows, and the floor is darker close round what stands on it', () => {
	const occluders = [ cylinder( 0, 0, 0.4, 0, 1.5 ) ];
	const both = bakeFloor( ROOM, [ light( -3, 3, 0 ), light( 3, 3, 0 ) ], occluders );
	const one = bakeFloor( ROOM, [ light( -3, 3, 0 ) ], occluders );
	const [ left, right, open ] = [ floorAt( both, -1.4, 0 ), floorAt( both, 1.4, 0 ), floorAt( both, 0, 4 ) ];
	assert.ok( Math.abs( left - right ) < 0.05, 'the same on both sides' );
	assert.ok( left < open - 0.1 && left > floorAt( one, 1.4, 0 ) + 0.1, 'half lit: softer than one light\'s' );
	// Ambient occlusion: right beside it, out of every shadow, against further out.
	assert.ok( floorAt( both, 0, 0.55 ) < floorAt( both, 0, 2 ) - 0.05 );
	// No light at all: nothing to shade by, the floor keeps its own brightness.
	assert.ok( floorAt( bakeFloor( ROOM, [], [] ), 0, 0 ) > 0.95 );
} );

test( 'a static vertex in the shadow of a prop has its paint darkened; one in the open and the lights keep theirs', () => {
	const vertices = [ ...vertex( [ 2, 0.5, 0 ], KIND.paint, [ -1, 0, 0 ] ), ...vertex( [ 2, 0.5, 3 ], KIND.paint, [ -1, 0, 0 ] ), ...vertex( [ 2, 0.5, 0 ], KIND.light ), ...vertex( [ 2, 4, 0 ] ) ];
	const shaded = bakeVertices( vertices, [ light( -2, 1, 0 ) ], [ box( [ 0, 0, -0.5 ], [ 0.5, 1, 0.5 ] ) ] );
	assert.equal( shaded, 1 );
	assert.ok( vertices[ 8 ] < 0.5 * 0.7, `in its shadow: ${ vertices[ 8 ] }` );
	assert.equal( vertices[ STRIDE + 8 ], 0.5, 'in the open' );
	assert.equal( vertices[ 2 * STRIDE + 8 ], 0.5, 'a light is not shaded' );
	assert.equal( vertices[ 3 * STRIDE + 8 ], 0.5, 'above everything that casts' );
	// Normals may face away from the light (the shader lights both sides): the far side counts as lit too.
	const flipped = vertex( [ 2, 0.5, 3 ], KIND.paint, [ 1, 0, 0 ] );
	bakeVertices( flipped, [ light( -2, 1, 0 ) ], [ box( [ 0, 0, -0.5 ], [ 0.5, 1, 0.5 ] ) ] );
	assert.equal( flipped[ 8 ], 0.5 );
} );

test( 'the figures\' shadows follow the strongest casting lights near the eye; the second fades out as the third catches up', () => {
	const lights = [ light( 0, 3, 0 ), light( 10, 3, 0 ), light( 20, 3, 0 ), light( 1, 3, 0, 5, false ) ];
	const out = [ 0, 0, 0, 0 ];
	castingLights( out, lights, 2, 0 );
	assert.deepEqual( [ out[ 0 ], out[ 2 ] ], [ 0, 1 ], 'the sconce does not cast' );
	assert.equal( out[ 1 ], 1 );
	assert.ok( out[ 3 ] > 0.9, 'far ahead of the third' );
	castingLights( out, lights, 10, 0 ); // the second as near as the third: it does not show
	assert.equal( out[ 0 ], 1 );
	assert.ok( out[ 3 ] < 0.05, `${ out[ 3 ] }` );
	castingLights( out, [ light( 0, 3, 0 ) ], 0, 0 );
	assert.deepEqual( out, [ 0, 1, -1, 0 ] );
	castingLights( out, [], 0, 0 );
	assert.deepEqual( out, [ -1, 0, -1, 0 ] );
} );

test( 'a light\'s matrix looks straight down: a point and its shadow on the floor land on one spot of the map', () => {
	const matrix = new Float32Array( 16 );
	const lamp = light( 2, 3.3, -1 );
	lightMatrix( matrix, lamp, 10 );
	const project = ( [ x, y, z ] ) => {
		const clip = [ 0, 1, 2, 3 ].map( ( row ) => matrix[ row ] * x + matrix[ 4 + row ] * y + matrix[ 8 + row ] * z + matrix[ 12 + row ] );
		return clip;
	};
	const ndc = ( point ) => {
		const clip = project( point );
		return clip.slice( 0, 3 ).map( ( value ) => value / clip[ 3 ] );
	};
	const close = ( a, b ) => a.forEach( ( value, index ) => assert.ok( Math.abs( value - b[ index ] ) < 1e-5, `${ a } against ${ b }` ) );
	close( ndc( [ 2, 0, -1 ] ).slice( 0, 2 ), [ 0, 0 ] );
	close( ndc( [ 12, 0, -1 ] ).slice( 0, 2 ), [ 1, 0 ] );
	close( ndc( [ 2, 0, 9 ] ).slice( 0, 2 ), [ 0, 1 ] );
	// A head on the way from the lamp to a spot of the floor lands where that spot does.
	close( ndc( [ 2 + 6 * ( 1.8 / 3.3 ), 3.3 - 1.8, -1 ] ).slice( 0, 2 ), ndc( [ 8, 0, -1 ] ).slice( 0, 2 ) );
	for ( const y of [ 0, 1.8, 3.2 ] ) {
		const depth = ndc( [ 3, y, 0 ] )[ 2 ];
		assert.ok( depth > -1 && depth < 1, `depth ${ depth } at ${ y }` );
	}
	assert.ok( project( [ 2, 4, -1 ] )[ 3 ] < 0, 'above the lamp: behind it' );
} );

test( 'every room has real lights where its lamps are drawn, and the ones that throw the people\'s shadows', async () => {
	const { ROOM_LIGHTS } = await import( '../../src/room/roomRooms.js' );
	const { CARD_TABLES, CEILING_DROP, ROOMS, TABLE, TABLES } = await import( '../../src/room/roomData.js' );
	assert.equal( ROOM_LIGHTS.length, ROOMS.length );
	ROOMS.forEach( ( room, index ) => {
		const lights = ROOM_LIGHTS[ index ];
		if ( room.crawl ) { // a duct: dim lamps along its ceiling, none casting
			assert.ok( lights.length >= 5 && lights.every( ( { y, power, casts } ) => y < room.height && power < 0.5 && ! casts ), room.key );
			return;
		}
		for ( const { x, y, z, power } of lights ) {
			assert.ok( x > room.minX && x < room.maxX && z > room.minZ && z < room.maxZ && y > 2 && y < room.height && power > 0, `${ room.key }: ${ x }, ${ y }, ${ z }` );
		}
		assert.ok( lights.filter( ( { casts } ) => casts ).length >= ( room.key === 'secret' ? 1 : 3 ), `${ room.key }: lights that cast` ); // the secret room: its one chandelier
		// The sconces on the walls: weak, close to a wall, and none throws a figure's shadow.
		const sconces = lights.filter( ( { casts, power } ) => ! casts && power < 0.5 );
		assert.ok( sconces.length >= ( room.key === 'secret' ? 3 : 6 ), `${ room.key }: sconces` ); // the secret room is small
		for ( const { x, z } of sconces ) {
			assert.ok( Math.min( x - room.minX, room.maxX - x, z - room.minZ, room.maxZ - z ) < 0.5 );
		}
	} );
	const casting = ( key ) => ROOM_LIGHTS[ ROOMS.findIndex( ( room ) => room.key === key ) ].filter( ( { casts } ) => casts );
	assert.deepEqual( casting( 'roulette' ).map( ( { x, y, z } ) => [ x, y, z ] ), TABLES.map( ( { x, z } ) => [ x, TABLE.signY, z ] ), 'the signs over the tables' );
	assert.deepEqual( casting( 'cards' ).map( ( { x, z } ) => [ x, z ] ), CARD_TABLES.map( ( { x, z } ) => [ x, z ] ), 'the chandeliers' );
	assert.ok( casting( 'lobby' ).length >= 4 && casting( 'lobby' ).every( ( { y } ) => y < ROOMS[ 4 ].height - CEILING_DROP ), 'the lobby\'s chandeliers' );
	assert.ok( casting( 'tombola' ).every( ( { y } ) => y === ROOMS[ 1 ].height - CEILING_DROP ), 'the coves of the ceiling' );
} );

test( 'what stands in a room casts: the roulettes and their stools, the counters and their workers, the furniture', async () => {
	const { roomOccluders, roomFloor } = await import( '../../src/room/roomRooms.js' );
	const { ROOMS, SEATS, TABLES } = await import( '../../src/room/roomData.js' );
	const { FURNITURE } = await import( '../../src/room/roomFurniture.js' );
	for ( const room of ROOMS ) {
		const occluders = roomOccluders( room );
		assert.ok( occluders.length >= FURNITURE[ room.key ].length - 8, `${ room.key }: ${ occluders.length }` );
		for ( const occluder of occluders ) {
			const [ x, z ] = occluder.radius === undefined ? [ ( occluder.min[ 0 ] + occluder.max[ 0 ] ) / 2, ( occluder.min[ 2 ] + occluder.max[ 2 ] ) / 2 ] : [ occluder.x, occluder.z ];
			assert.ok( x > room.minX && x < room.maxX && z > room.minZ && z < room.maxZ, `${ room.key }: an occluder at ${ x }, ${ z }` );
			assert.ok( occluder.opacity > 0 && occluder.opacity <= 1 );
		}
	}
	const hall = roomOccluders( ROOMS[ 0 ] );
	for ( const { x, z } of [ ...TABLES, ...SEATS ] ) {
		assert.ok( hall.some( ( occluder ) => occluder.x === x && occluder.z === z ), `a cylinder at ${ x }, ${ z }` );
	}
	// The floor right beside a roulette is in its shadow, the aisle between the four tables is not.
	const floor = roomFloor( ROOMS[ 0 ] );
	const at = ( x, z ) => floor.data[ Math.floor( ( z - ROOMS[ 0 ].minZ ) / FLOOR_CELL ) * floor.columns + Math.floor( ( x - ROOMS[ 0 ].minX ) / FLOOR_CELL ) ] / 255;
	assert.ok( at( TABLES[ 0 ].x + 1.65, TABLES[ 0 ].z + 0.6 ) < at( 0, 0 ) - 0.2 );
} );
