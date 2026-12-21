import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ATLAS, KIND, PANEL, STRIDE, TERMINAL_BOARD, byMaterial, domeMesh, tableMesh } from '../../src/room/roomGeometry.js';
import { CEILINGS, ROOM_TONES, roomMesh } from '../../src/room/roomRooms.js';
import { CEILING_DROP, COLLIDERS, COUNTERS, DOOR, HALL, ROOMS, SEATS_PER_TABLE, STOOL, TABLE, WALL } from '../../src/room/roomData.js';
const hallMesh = () => roomMesh( HALL );
// The game's table canvas (src/space/tableBoard.js's TABLE, which needs a browser to load): 2000 wide, its board from 148 to 1372.
const CANVAS = { width: 2000, board: [ 148, 1372 ] };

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
	for ( const [ name, mesh ] of Object.entries( { hall: hallMesh(), table: tableMesh(), dome: domeMesh() } ) ) {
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

test( 'every room is as large as its data says: carpet, walls of mahogany with gold, a ceiling in tiers, its counter', () => {
	for ( const room of ROOMS.filter( ( { crawl } ) => ! crawl ) ) { // the duct is a tunnel of steel (roomCrawl.test.js)
		const mesh = roomMesh( room );
		const points = vertices( mesh );
		// The carpet is the room's floor; only a door's frame reaches through the wall into the next room.
		const carpet = points.filter( ( point ) => point.kind === KIND.carpet );
		assert.deepEqual( [ bounds( carpet, 'x' ), bounds( carpet, 'z' ), bounds( carpet, 'y' ) ], [ [ room.minX, room.maxX ], [ room.minZ, room.maxZ ], [ 0, 0 ] ], room.key );
		const reach = 2 * WALL.half + 0.1;
		const [ [ lowX, highX ], [ lowZ, highZ ] ] = [ bounds( points, 'x' ), bounds( points, 'z' ) ];
		assert.ok( lowX >= room.minX - reach && highX <= room.maxX + reach && lowZ >= room.minZ - reach && highZ <= room.maxZ + reach, room.key );
		assert.deepEqual( bounds( points, 'y' ), [ 0, room.height ], `${ room.key }: from the floor to the recesses of the ceiling` );
		// Mahogany walls (wood) with gold (brass), the light of the steps and the stars.
		const kinds = new Set( points.map( ( point ) => point.kind ) );
		assert.ok( [ KIND.wood, KIND.brass, KIND.light, KIND.carpet, KIND.paint ].every( ( kind ) => kinds.has( kind ) ), `${ room.key }: ${ [ ...kinds ] }` );
		// Every coffer rises in its steps: a face (gold lip, mahogany, light: its picture) at each of their heights.
		for ( const coffer of CEILINGS[ room.index ] ) {
			for ( let step = 0; step < coffer.steps; step++ ) {
				const y = room.height - CEILING_DROP + step * CEILING_DROP / coffer.steps;
				assert.ok( points.some( ( point ) => point.kind === KIND.light && within( point, ATLAS.steps ) && Math.abs( point.y - y ) < 1e-9 && Math.abs( point.x - coffer.centre[ 0 ] ) <= coffer.radii[ 0 ] ), `${ room.key }: step ${ step }` );
			}
		}
		// The stars of the recesses come from their picture in the atlas.
		assert.ok( points.some( ( point ) => point.kind === KIND.light && point.u >= 0 && within( point, ATLAS.stars ) ), `${ room.key }: stars` );
		// A door's opening is left in the wall: nothing of the wall stands in its middle under the lintel.
		assert.ok( points.filter( ( point ) => point.y > 0.1 && point.y < DOOR.height - 0.1 && ( Math.abs( point.x ) < 1 && ( Math.abs( point.z + 16 ) < 0.2 || Math.abs( point.z - 16 ) < 0.2 ) ) ).length === 0, room.key );
		// The people at the counter are in the room's own mesh (one paint: their clothes and hair); the lobby, the secret
		// room and the game room have none.
		const workers = COUNTERS.filter( ( counter ) => counter.room === room.key ).reduce( ( sum, counter ) => sum + counter.workers.length, 0 );
		assert.ok( ( workers > 0 ) === ! [ 'lobby', 'secret', 'games' ].includes( room.key ) && points.filter( ( point ) => point.kind === KIND.paint ).length > 0, room.key );
	}
} );

test( 'every room has its own tone of dark wood on its walls and its own ceiling paint', () => {
	assert.equal( ROOM_TONES.length, ROOMS.length );
	const key = ( colour ) => colour.slice( 0, 3 ).map( ( value ) => value.toFixed( 3 ) ).join();
	for ( const part of [ 'wall', 'ceiling' ] ) {
		assert.equal( new Set( ROOM_TONES.map( ( tone ) => key( tone[ part ] ) ) ).size, ROOMS.length, `${ part }: one colour a room` );
	}
	for ( const room of ROOMS.filter( ( { crawl } ) => ! crawl ) ) {
		const tone = ROOM_TONES[ room.index ];
		const [ r, g, b ] = tone.wall;
		assert.ok( r > b && r < 0.35 && 0.3 * r + 0.6 * g + 0.1 * b < 0.15, `${ room.key }: the walls are dark wood` );
		// The room's mesh is painted in them (as bright as its lights make each corner: the same hue): the dado under
		// the rail and the lowest tier of the ceiling.
		const hue = ( colour ) => colour.slice( 0, 3 ).map( ( value ) => value / ( colour[ 0 ] + colour[ 1 ] + colour[ 2 ] ) );
		const same = ( one, other ) => hue( one ).every( ( value, channel ) => Math.abs( value - hue( other )[ channel ] ) < 1e-3 );
		const { vertices: all } = roomMesh( room );
		const colours = [];
		for ( let index = 0; index < all.length; index += STRIDE ) {
			colours.push( all.slice( index, index + STRIDE ) );
		}
		const has = ( colour, keep ) => colours.some( ( vertex ) => keep( vertex[ 1 ] ) && same( vertex.slice( 8, 11 ), colour ) && vertex[ 11 ] === colour[ 3 ] );
		assert.ok( has( tone.wall, ( y ) => y < 1.1 ), `${ room.key }: walls` );
		assert.ok( has( tone.ceiling, ( y ) => Math.abs( y - ( room.height - CEILING_DROP ) ) < 1e-9 ), `${ room.key }: ceiling` );
	}
} );

test( 'the dark beam along the top of every wall stands 15 cm out from it, a box with a front and a bottom; the crown steps out over it', () => {
	for ( const room of ROOMS.filter( ( { crawl } ) => ! crawl ) ) {
		const high = room.height - CEILING_DROP;
		const face = room.minZ + WALL.half; // the north wall's face, towards the room
		const crown = vertices( roomMesh( room ) ).filter( ( point ) => point.kind === KIND.wood && point.y >= high - 0.4 - 1e-9 && point.y <= high + 1e-9 && Math.abs( point.z - face ) < 0.5 ); // a box has its corners at the wall's ends only
		const out = ( points ) => Math.max( ...points.map( ( point ) => point.z - face ) );
		const bottom = crown.filter( ( point ) => Math.abs( point.y - ( high - 0.4 ) ) < 1e-9 );
		assert.ok( Math.abs( out( bottom ) - 0.15 ) < 1e-6, `${ room.key }: ${ out( bottom ) } m out` );
		const top = crown.filter( ( point ) => point.y > high - 0.13 && point.z - face > 0.15 + 1e-6 );
		assert.ok( top.length > 0 && Math.abs( out( top ) - 0.23 ) < 1e-6, `${ room.key }: a tier of the crown steps out over the beam` );
	}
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
	assert.ok( apart( ATLAS.layout, ATLAS.sign ) );
	assert.ok( ATLAS.sign[ 0 ] + ATLAS.sign[ 2 ] <= ATLAS.size && ATLAS.strip * 4 <= ATLAS.size );
	assert.ok( [ ATLAS.layout, ATLAS.sign ].every( ( [ , y, , height ] ) => y + height <= ATLAS.strip ) );
} );

test( 'each terminal\'s picture lies where the roulette\'s own betting table lies at one\'s seat: as wide, as deep, at the same edge', () => {
	assert.ok( Math.abs( TERMINAL_BOARD.depth / TERMINAL_BOARD.width - ( CANVAS.board[ 1 ] - CANVAS.board[ 0 ] ) / CANVAS.width ) < 1e-9, 'shaped as the game\'s table' );
	const [ , , width, height ] = ATLAS.layout;
	assert.ok( Math.abs( width / height - TERMINAL_BOARD.width / TERMINAL_BOARD.depth ) < 0.01, 'its place in the atlas too' );
	// Terminal 0 lies along +x: its picture from the board's inner edge to its outer edge, as wide as the board.
	const first = vertices( tableMesh() ).filter( ( point ) => point.kind === KIND.picture && point.x > 0 && Math.abs( Math.atan2( point.z, point.x ) ) < 0.4 );
	assert.equal( first.length, 4 );
	const lean = Math.atan2( PANEL.inner[ 1 ] - PANEL.outer[ 1 ], PANEL.outer[ 0 ] - PANEL.inner[ 0 ] );
	const [ near, far ] = bounds( first, 'x' );
	assert.ok( Math.abs( far - TERMINAL_BOARD.edge ) < 1e-9 && Math.abs( ( far - near ) / Math.cos( lean ) - TERMINAL_BOARD.depth ) < 1e-9 );
	const [ left, right ] = bounds( first, 'z' );
	assert.ok( Math.abs( right - left - TERMINAL_BOARD.width ) < 1e-9 );
} );

test( 'the glass dome covers the roulette\'s wheel and its bowl, and stands on the wooden ring round them', () => {
	const dome = vertices( domeMesh() );
	assert.ok( dome.every( ( point ) => point.kind === KIND.glass ) );
	assert.ok( Math.abs( Math.max( ...dome.map( ( point ) => point.y ) ) - TABLE.domeY ) < 1e-9 );
	// Wheel3D's bowl is 1.3 of the wheel's radius wide and its turret 0.6 high.
	const widest = Math.max( ...dome.map( ( point ) => point.out ) );
	assert.ok( widest > 1.3 * TABLE.wheelScale && widest < 0.74, 'wider than the bowl, inside the ring' );
	assert.ok( TABLE.wheelY + 0.6 * TABLE.wheelScale < TABLE.domeY, 'the turret stays under the glass' );
} );

test( 'sorted by material, a mesh is the same triangles, each material in one run of the indices', () => {
	for ( const [ name, mesh ] of Object.entries( { hall: hallMesh(), table: tableMesh(), dome: domeMesh() } ) ) {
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
	const hallRuns = byMaterial( hallMesh() ).runs;
	assert.ok( [ KIND.paint, KIND.wood, KIND.brass, KIND.carpet, KIND.light ].every( ( kind ) => hallRuns[ kind ] ), 'the hall: walls, gold, carpet, lights' );
	assert.deepEqual( byMaterial( { vertices: [], indices: [] } ), { indices: [], runs: {} } );
} );
