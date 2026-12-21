import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ATLAS, KIND, STRIDE } from '../../src/room/roomGeometry.js';
import { CHAIRS, DOOR, FOOTPRINT, PROP_PICTURES, PROPS, counter } from '../../src/room/roomProps.js';

/** The vertices of a mesh as objects. */
function vertices( mesh ) {
	const all = [];
	for ( let index = 0; index < mesh.vertices.length; index += STRIDE ) {
		const [ x, y, z, nx, ny, nz, u, v, , , , kind ] = mesh.vertices.slice( index, index + STRIDE );
		all.push( { x, y, z, normal: Math.hypot( nx, ny, nz ), u, v, kind } );
	}
	return all;
}
const mean = ( points, axis ) => points.reduce( ( sum, point ) => sum + point[ axis ], 0 ) / points.length;
const overlap = ( a, b ) => a[ 0 ] < b[ 0 ] + b[ 2 ] && b[ 0 ] < a[ 0 ] + a[ 2 ] && a[ 1 ] < b[ 1 ] + b[ 3 ] && b[ 1 ] < a[ 1 ] + a[ 3 ];
// Every builder with its footprint; the counter at the lengths the rooms use.
const BUILT = [
	...Object.entries( PROPS ).map( ( [ name, build ] ) => [ name, build(), FOOTPRINT[ name ] ] ),
	...[ 1, 5, 7, 9 ].map( ( metres ) => [ `counter(${ metres })`, counter( metres ), FOOTPRINT.counter( metres ) ] ),
];

test( 'every prop is whole: full vertices, unit normals, known materials, indices in range and in 16 bits', () => {
	for ( const [ name, mesh ] of BUILT ) {
		const points = vertices( mesh );
		assert.equal( mesh.vertices.length % STRIDE, 0, name );
		assert.ok( points.length > 0 && points.length <= 65536, `${ name }: ${ points.length } vertices` );
		assert.ok( mesh.vertices.every( Number.isFinite ), `${ name }: a value that is not a number` );
		assert.equal( mesh.indices.length % 3, 0, name );
		assert.ok( mesh.indices.every( ( index ) => Number.isInteger( index ) && index >= 0 && index < points.length ), name );
		for ( const point of points ) {
			assert.ok( Math.abs( point.normal - 1 ) < 1e-6, `${ name }: a normal of length ${ point.normal }` );
			assert.ok( Object.values( KIND ).includes( point.kind ), `${ name }: kind ${ point.kind }` );
		}
	}
} );

test( 'every prop stands on the floor inside its footprint, which fits it closely', () => {
	for ( const [ name, mesh, footprint ] of BUILT ) {
		const points = vertices( mesh );
		assert.ok( footprint.x > 0 && footprint.z > 0, name );
		for ( const point of points ) {
			assert.ok( Math.abs( point.x ) <= footprint.x + 1e-9 && Math.abs( point.z ) <= footprint.z + 1e-9, `${ name }: ${ point.x }, ${ point.z } outside ${ JSON.stringify( footprint ) }` );
			assert.ok( point.y >= -1e-9 && point.y < 6.5, `${ name }: height ${ point.y }` );
		}
		const reach = ( axis ) => Math.max( ...points.map( ( point ) => Math.abs( point[ axis ] ) ) );
		assert.ok( footprint.x - reach( 'x' ) < 0.12 && footprint.z - reach( 'z' ) < 0.12, `${ name }: the footprint is loose` );
	}
} );

test( 'every prop keeps to its triangle budget', () => {
	for ( const [ name, mesh ] of BUILT ) {
		const triangles = mesh.indices.length / 3;
		assert.ok( triangles >= 60 && triangles <= 2000, `${ name }: ${ triangles } triangles` );
	}
} );

test( 'the props face -z: their screens and pictures look that way, the seats are on that side', () => {
	const front = ( name, kinds ) => {
		const mesh = PROPS[ name ]();
		return vertices( mesh ).filter( ( point ) => kinds.includes( point.kind ) && point.u >= 0 );
	};
	for ( const name of [ 'slotMachine', 'tv', 'numberBoard' ] ) {
		const picture = front( name, [ KIND.light, KIND.picture ] );
		const all = vertices( PROPS[ name ]() );
		assert.ok( picture.length >= 4, `${ name } has a picture` );
		assert.ok( mean( picture, 'z' ) < mean( all, 'z' ), `${ name }: its picture is on the -z side` );
		const middle = ( Math.min( ...all.map( ( each ) => each.z ) ) + Math.max( ...all.map( ( each ) => each.z ) ) ) / 2;
		assert.ok( picture.every( ( point ) => point.z < middle ), `${ name }: its picture is in the front half` );
	}
	// The desk's chair is in front of its screen; the blackjack players sit on the round, -z side.
	const desk = vertices( PROPS.computerDesk() );
	const seat = desk.filter( ( point ) => point.kind === KIND.leather );
	const screen = desk.filter( ( point ) => point.kind === KIND.light );
	assert.ok( seat.length && screen.length && mean( seat, 'z' ) < mean( screen, 'z' ), 'the chair faces the screen from -z' );
	const blackjack = vertices( PROPS.blackjackTable() ).filter( ( point ) => point.kind === KIND.leather && point.y < 0.6 );
	assert.ok( mean( blackjack, 'z' ) < 0, 'the blackjack chairs are on the -z side' );
} );

test( 'the props are rich: wood with brass on every one, glass on the tombola drum, lit screens', () => {
	for ( const [ name, mesh ] of BUILT ) {
		const kinds = new Set( vertices( mesh ).map( ( point ) => point.kind ) );
		assert.ok( kinds.has( KIND.brass ), `${ name } has brass` );
		assert.ok( kinds.has( KIND.wood ) || name === 'tv', `${ name } has wood` );
	}
	assert.ok( vertices( PROPS.tombolaDrum() ).some( ( point ) => point.kind === KIND.glass ), 'the drum is glass' );
	for ( const name of [ 'slotMachine', 'tv', 'numberBoard', 'computerDesk' ] ) {
		assert.ok( vertices( PROPS[ name ]() ).some( ( point ) => point.kind === KIND.light ), `${ name } glows` );
	}
} );

test( 'the tables have their rooms\' chairs: blackjack 7, poker 9, the lounge table 4; a sofa seats three', () => {
	const seats = ( mesh ) => vertices( mesh ).filter( ( point ) => point.kind === KIND.leather && point.y > 0.3 && point.y < 0.6 ).length;
	// How many of a room's chairs a prop has: its seat leather over one chair's (the felt and rails are higher).
	const count = ( name, room ) => seats( PROPS[ name ]() ) / seats( CHAIRS[ room ]() );
	assert.equal( count( 'computerDesk', 'tombola' ), 1 );
	assert.equal( count( 'blackjackTable', 'cards' ), 7 );
	assert.equal( count( 'pokerTable', 'cards' ), 9 );
	assert.equal( count( 'privatePokerTable', 'secret' ), 9 );
	const tray = vertices( PROPS.pokerTable() ).filter( ( point ) => point.kind === KIND.brass && point.y > 0.86 && Math.abs( point.x ) < 0.5 && Math.abs( point.z ) < 0.58 ); // inside the rail
	assert.ok( tray.length > 0 && tray.every( ( point ) => point.z > 0.3 ), 'the dealer\'s chip tray lies on the felt at +z, the dealer\'s side' );
	assert.equal( count( 'loungeTable', 'sports' ), 4 );
	assert.ok( Math.max( ...vertices( PROPS.loungeTable() ).filter( ( point ) => point.kind === KIND.wood && Math.hypot( point.x, point.z ) < 0.47 ).map( ( point ) => point.y ) ) < 0.8, 'a low table, not a high one' );
	const cushions = vertices( PROPS.sofa() ).filter( ( point ) => point.kind === KIND.leather && point.y > 0.3 && point.y < 0.5 && point.z < 0 );
	assert.equal( new Set( cushions.map( ( point ) => Math.round( point.x * 2 ) ) ).size >= 3, true, 'three seat cushions in front' );
	assert.ok( Math.max( ...vertices( PROPS.coffeeTable() ).map( ( point ) => point.y ) ) < 0.5, 'a coffee table is low' );
	// The game tables: four chairs at each (at chess and dominoes two players' and two to watch from).
	assert.equal( count( 'chessTable', 'games' ), 4 );
	assert.equal( count( 'dominoTable', 'games' ), 4 );
	assert.equal( count( 'jambTable', 'games' ), 4 );
} );

test( 'five chairs, one to a room, each its own shape and upholstery, a sitter\'s size, cheap enough for nine round a table', () => {
	const built = Object.entries( CHAIRS ).map( ( [ room, build ] ) => [ room, build() ] );
	assert.deepEqual( built.map( ( [ room ] ) => room ).sort(), [ 'cards', 'games', 'secret', 'sports', 'tombola' ] );
	const covers = new Set();
	const shapes = new Set();
	for ( const [ room, mesh ] of built ) {
		const points = vertices( mesh );
		const cover = points.find( ( point ) => point.kind === KIND.leather && point.y > 0.4 && point.y < 0.55 );
		assert.ok( cover, `${ room }: an upholstered seat` );
		covers.add( mesh.vertices.slice( points.indexOf( cover ) * STRIDE + 8, points.indexOf( cover ) * STRIDE + 11 ).join() );
		shapes.add( `${ mesh.indices.length }:${ Math.max( ...points.map( ( point ) => point.y ) ).toFixed( 2 ) }` );
		assert.ok( Math.max( ...points.map( ( point ) => point.y ) ) > 1, `${ room }: a back higher than the seat` );
		assert.ok( points.every( ( point ) => Math.abs( point.x ) < 0.3 && Math.abs( point.z ) < 0.3 && point.y >= -1e-9 ), `${ room }: a chair's size, on the floor` );
		assert.ok( mesh.indices.length / 3 <= 320, `${ room }: ${ mesh.indices.length / 3 } triangles` );
		const back = points.filter( ( point ) => point.y > 0.7 );
		assert.ok( mean( back, 'z' ) > 0.1, `${ room }: the back is behind the sitter (+z)` );
	}
	assert.equal( covers.size, 5, 'each room its own colour' );
	assert.equal( shapes.size, 5, 'each room its own chair' );
	// A bar stool is high (its seat over 0.7 m), an armchair wide and tufted.
	assert.ok( Math.max( ...vertices( PROPS.barStool() ).filter( ( point ) => point.kind === KIND.leather && Math.hypot( point.x, point.z ) < 0.05 ).map( ( point ) => point.y ) ) > 0.7 );
	assert.ok( FOOTPRINT.wingChair.x > 0.35 && vertices( PROPS.wingChair() ).filter( ( point ) => point.kind === KIND.leather && point.z > 0.24 && point.z < 0.25 ).length >= 4 * 20 );
} );

test( 'the pictures of the props have their own place in the atlas, apart from the tables\' pictures', () => {
	const rects = Object.values( PROP_PICTURES );
	const tables = [ 0, 1, 2, 3 ].flatMap( ( strip ) => [ ATLAS.layout, ATLAS.sign, [ ATLAS.chips[ 0 ], ATLAS.chips[ 1 ], ATLAS.chips[ 2 ] * ATLAS.chips[ 3 ], ATLAS.chips[ 2 ] * 2 ] ]
		.map( ( [ x, y, width, height ] ) => [ x, y + strip * ATLAS.strip, width, height ] ) );
	rects.forEach( ( rect, index ) => {
		assert.ok( rect[ 0 ] >= 0 && rect[ 1 ] >= 0 && rect[ 0 ] + rect[ 2 ] <= ATLAS.size && rect[ 1 ] + rect[ 3 ] <= ATLAS.size, `${ rect } in the atlas` );
		rects.slice( index + 1 ).forEach( ( other ) => assert.ok( ! overlap( rect, other ), `${ rect } and ${ other }` ) );
		tables.forEach( ( other ) => assert.ok( ! overlap( rect, other ), `${ rect } over a table's ${ other }` ) );
	} );
	// Every uv of a prop lies in one of the props' pictures.
	const inside = ( { u, v } ) => rects.some( ( [ x, y, width, height ] ) => u >= x / ATLAS.size && u <= ( x + width ) / ATLAS.size && v >= y / ATLAS.size && v <= ( y + height ) / ATLAS.size );
	for ( const [ name, mesh ] of BUILT ) {
		vertices( mesh ).filter( ( point ) => point.u >= 0 ).forEach( ( point ) => assert.ok( inside( point ), `${ name }: uv ${ point.u }, ${ point.v }` ) );
	}
} );

test( 'a counter is as long as asked, and refuses a length it cannot be', () => {
	for ( const metres of [ 2, 9 ] ) {
		const xs = vertices( counter( metres ) ).map( ( point ) => point.x );
		assert.ok( Math.abs( Math.max( ...xs ) - Math.min( ...xs ) - metres ) < 0.1, `${ metres } m` );
	}
	for ( const bad of [ 0, -1, 0.5, 31, NaN, Infinity, '5' ] ) {
		assert.throws( () => counter( bad ), RangeError, String( bad ) );
	}
} );

test( 'the door frame frames the opening the rooms leave and stands clear of it', () => {
	assert.deepEqual( [ DOOR.width, DOOR.height ], [ 3, 2.8 ] );
	const points = vertices( PROPS.doorFrame() );
	for ( const point of points.filter( ( { y } ) => y < DOOR.height - 1e-9 ) ) {
		assert.ok( Math.abs( point.x ) >= DOOR.width / 2 - 1e-9, `${ point.x }, ${ point.y } in the opening` );
	}
	assert.ok( points.some( ( point ) => point.y > DOOR.height ), 'a lintel over it' );
} );
