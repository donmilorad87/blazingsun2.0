import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ATLAS, KIND, STRIDE, ballShape, byMaterial, domeMesh, hallMesh, tableMesh, wheelMesh } from '../../src/room/roomGeometry.js';
import { COLLIDERS, HALL, SEATS_PER_TABLE, STOOL, TABLE } from '../../src/room/roomData.js';

/** The vertices of a mesh as objects. */
function vertices( mesh ) {
	const all = [];
	for ( let index = 0; index < mesh.vertices.length; index += STRIDE ) {
		const [ x, y, z, nx, ny, nz, u, v, , , , kind ] = mesh.vertices.slice( index, index + STRIDE );
		all.push( { x, y, z, normal: Math.hypot( nx, ny, nz ), u, v, kind, out: Math.hypot( x, z ) } );
	}
	return all;
}
const bounds = ( points, axis ) => [ Math.min( ...points.map( ( point ) => point[ axis ] ) ), Math.max( ...points.map( ( point ) => point[ axis ] ) ) ];
const within = ( { u, v }, [ x, y, width, height ], strip = 0 ) => u >= x / ATLAS.size && u <= ( x + width ) / ATLAS.size && v >= ( y + strip ) / ATLAS.size && v <= ( y + height + strip ) / ATLAS.size;

test( 'every mesh is whole: full vertices, unit normals, indices that fit 16 bits and point at a vertex', () => {
	for ( const [ name, mesh ] of Object.entries( { hall: hallMesh(), table: tableMesh(), wheel: wheelMesh(), dome: domeMesh() } ) ) {
		const points = vertices( mesh );
		assert.equal( mesh.vertices.length % STRIDE, 0, name );
		assert.ok( points.length > 0 && points.length <= 65536, `${ name }: ${ points.length } vertices` );
		assert.ok( mesh.vertices.every( Number.isFinite ), name );
		assert.equal( mesh.indices.length % 3, 0, name );
		assert.ok( mesh.indices.every( ( index ) => Number.isInteger( index ) && index >= 0 && index < points.length ), name );
		for ( const point of points ) {
			assert.ok( Math.abs( point.normal - 1 ) < 1e-6, `${ name }: a normal of length ${ point.normal }` );
			assert.ok( Object.values( KIND ).includes( point.kind ), `${ name }: kind ${ point.kind }` );
		}
	}
} );

test( 'the hall is exactly as large as its data says', () => {
	const points = vertices( hallMesh() );
	// To a rounding: the walls are turned into their places.
	const same = ( axis, expected ) => bounds( points, axis ).forEach( ( value, index ) => assert.ok( Math.abs( value - expected[ index ] ) < 1e-9, `${ axis }: ${ value }` ) );
	same( 'x', [ HALL.minX, HALL.maxX ] );
	same( 'z', [ HALL.minZ, HALL.maxZ ] );
	same( 'y', [ 0, HALL.height ] );
	assert.equal( points.filter( ( point ) => point.kind === KIND.carpet ).length, 4, 'one carpet' );
	assert.ok( points.filter( ( point ) => point.kind === KIND.light ).length >= 4 * 20, 'lights on the ceiling and the walls' );
} );

test( 'a roulette stands on the floor inside its collider, its eight stools inside theirs, its sign hangs from the ceiling', () => {
	const points = vertices( tableMesh() );
	assert.deepEqual( bounds( points, 'y' ), [ 0, HALL.height ] );
	const table = COLLIDERS[ 0 ].radius;
	const stools = Array.from( { length: SEATS_PER_TABLE }, ( _, seat ) => [ Math.cos( seat * Math.PI / 4 ) * STOOL.distance, Math.sin( seat * Math.PI / 4 ) * STOOL.distance ] );
	for ( const point of points.filter( ( { y } ) => y < 2 ) ) {
		const onStool = stools.some( ( [ x, z ] ) => Math.hypot( point.x - x, point.z - z ) <= STOOL.radius + 1e-9 );
		assert.ok( point.out <= table || onStool, `a point at ${ point.x }, ${ point.y }, ${ point.z } is outside the colliders` );
	}
	// The top is where the data has it; nothing of the cabinet is higher than the dome will be.
	assert.ok( points.some( ( point ) => Math.abs( point.y - TABLE.rimY ) < 0.02 && point.out > TABLE.rimApothem - 0.05 ) );
	assert.ok( points.filter( ( point ) => point.y < 2 ).every( ( point ) => point.y < TABLE.domeY ) );
	assert.ok( points.filter( ( point ) => point.y > 2 ).every( ( point ) => point.y >= TABLE.signY - 0.02 ) );
	// Eight of everything round it.
	assert.equal( points.filter( ( point ) => point.kind === KIND.leather ).length % SEATS_PER_TABLE, 0 );
	assert.ok( points.filter( ( point ) => point.kind === KIND.leather && Math.abs( point.y - STOOL.seatY ) < 0.01 ).length >= SEATS_PER_TABLE );
} );

test( 'the eight terminals show the layout and the four faces of the sign the name, each from its place in the atlas', () => {
	const pictured = vertices( tableMesh() ).filter( ( point ) => point.u >= 0 );
	const layouts = pictured.filter( ( point ) => point.kind === KIND.picture );
	const signs = pictured.filter( ( point ) => point.kind === KIND.light );
	assert.equal( layouts.length, SEATS_PER_TABLE * 4 );
	assert.equal( signs.length, 4 * 4 );
	assert.equal( pictured.length, layouts.length + signs.length );
	assert.ok( layouts.every( ( point ) => within( point, ATLAS.layout ) ) );
	assert.ok( signs.every( ( point ) => within( point, ATLAS.sign ) ) );
	// The terminals slope: higher towards the wheel.
	const [ low, high ] = bounds( layouts, 'y' );
	assert.ok( low > TABLE.rimY && high > low + 0.03 && high < TABLE.domeY );
	// The pictures do not overlap in the atlas, and four strips fit in it.
	const apart = ( [ ax, , aw ], [ bx ] ) => ax + aw <= bx;
	assert.ok( apart( ATLAS.wheel, ATLAS.layout ) && apart( ATLAS.layout, ATLAS.sign ) );
	assert.ok( ATLAS.sign[ 0 ] + ATLAS.sign[ 2 ] <= ATLAS.size && ATLAS.strip * 4 <= ATLAS.size );
	assert.ok( [ ATLAS.wheel, ATLAS.layout, ATLAS.sign ].every( ( [ , y, , height ] ) => y + height <= ATLAS.strip ) );
} );

test( 'the wheel turns inside its bowl with the picture of its pockets on it, under a dome that covers it', () => {
	const wheel = vertices( wheelMesh() );
	const pictured = wheel.filter( ( point ) => point.u >= 0 );
	assert.ok( pictured.length > 100 && pictured.every( ( point ) => point.kind === KIND.picture && within( point, ATLAS.wheel ) ) );
	assert.ok( wheel.some( ( point ) => point.kind === KIND.brass ), 'the turret' );
	const widest = Math.max( ...wheel.map( ( point ) => point.out ) );
	assert.ok( widest > 0.3 && widest < 0.84 * TABLE.wheelScale + 1e-9, 'inside the slope of the bowl' );
	// The middle of the picture is the wheel's axis.
	const hub = pictured.reduce( ( nearest, point ) => ( point.out < nearest.out ? point : nearest ) );
	assert.ok( Math.abs( hub.u - ( ATLAS.wheel[ 0 ] + ATLAS.wheel[ 2 ] / 2 ) / ATLAS.size ) < 1e-9 );
	const dome = vertices( domeMesh() );
	assert.ok( dome.every( ( point ) => point.kind === KIND.glass ) );
	assert.ok( Math.abs( Math.max( ...dome.map( ( point ) => point.y ) ) - TABLE.domeY ) < 1e-9 );
	assert.ok( Math.max( ...dome.map( ( point ) => point.out ) ) > 1.2 * TABLE.wheelScale, 'wider than the bowl' );
	assert.ok( Math.max( ...wheel.map( ( point ) => point.y ) ) < TABLE.domeY - 0.02, 'the turret stays under the glass' );
} );

test( 'sorted by material, a mesh is the same triangles, each material in one run of the indices', () => {
	for ( const [ name, mesh ] of Object.entries( { hall: hallMesh(), table: tableMesh(), wheel: wheelMesh(), dome: domeMesh(), ball: ballShape() } ) ) {
		const kindAt = ( index ) => mesh.vertices[ index * STRIDE + 11 ];
		const { indices, runs } = byMaterial( mesh );
		const triangles = ( list ) => Array.from( { length: list.length / 3 }, ( _, at ) => list.slice( at * 3, at * 3 + 3 ).join( ' ' ) ).sort();
		assert.deepEqual( triangles( indices ), triangles( mesh.indices ), `${ name }: the same triangles, wound the same way` );
		let covered = 0;
		for ( const [ kind, [ first, count ] ] of Object.entries( runs ) ) {
			assert.ok( count > 0 && count % 3 === 0 && first % 3 === 0, `${ name }: run of kind ${ kind }` );
			assert.ok( indices.slice( first, first + count ).every( ( index ) => kindAt( index ) === Number( kind ) ), `${ name }: every corner in the run of kind ${ kind } is of it` );
			covered += count;
		}
		assert.equal( covered, indices.length, `${ name }: the runs are the whole mesh` );
	}
	assert.deepEqual( Object.keys( byMaterial( domeMesh() ).runs ), [ String( KIND.glass ) ] );
	assert.deepEqual( Object.keys( byMaterial( hallMesh() ).runs ).map( Number ), [ KIND.paint, KIND.wood, KIND.brass, KIND.carpet, KIND.light ] );
	assert.deepEqual( byMaterial( { vertices: [], indices: [] } ), { indices: [], runs: {} } );
} );
