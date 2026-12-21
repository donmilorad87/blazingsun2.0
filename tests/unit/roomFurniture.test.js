import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DOORS, ENTRIES, ROOMS, SEATS, isFree, roomIndexAt } from '../../src/room/roomData.js';
import { FLOOR, FURNITURE } from '../../src/room/roomFurniture.js';
import { FOOTPRINT, PROPS } from '../../src/room/roomProps.js';
import { WALKER, walk } from '../../src/room/roomWalk.js';

const count = ( room, kind ) => FURNITURE[ room ].filter( ( [ name ] ) => name === kind ).length;
const pieces = Object.entries( FURNITURE ).flatMap( ( [ room, list ] ) => list.map( ( piece ) => [ room, ...piece ] ) );

test( 'each room has the furniture of the contract', () => {
	assert.ok( count( 'roulette', 'slotMachine' ) >= 20 );
	assert.equal( count( 'tombola', 'computerDesk' ), 30 );
	assert.equal( count( 'tombola', 'tombolaDrum' ), 1 );
	assert.equal( count( 'tombola', 'numberBoard' ), 1 );
	assert.equal( count( 'sports', 'tv' ), 8 );
	assert.ok( count( 'sports', 'highTable' ) >= 2 );
	assert.deepEqual( [ 'blackjackTable', 'pokerTable', 'crapsTable' ].map( ( kind ) => count( 'cards', kind ) ), [ 3, 3, 1 ] );
	for ( const room of ROOMS ) {
		assert.ok( count( room.key, 'pottedPalm' ) >= 4, `${ room.key }: palms in the corners and by the doors` );
	}
	for ( const [ room, kind ] of pieces ) {
		assert.ok( PROPS[ kind ] && FOOTPRINT[ kind ], `${ room }: ${ kind } is a prop` );
	}
} );

test( 'every piece stands in its room, apart from the others, and leaves the doors, the seats and the ways free', () => {
	const boxes = FLOOR.filter( ( collider ) => collider.radius === undefined && collider.kind !== 'wall' );
	for ( const [ room, kind, x, z ] of pieces ) {
		assert.equal( ROOMS[ roomIndexAt( x, z ) ]?.key, room, `${ kind } at ${ x }, ${ z }` );
	}
	// No two boxes on the floor overlap (a counter's box reaches to its wall, so nothing stands behind it either).
	boxes.forEach( ( one, index ) => {
		for ( const other of boxes.slice( index + 1 ) ) {
			const apart = Math.abs( one.x - other.x ) >= one.hx + other.hx - 1e-9 || Math.abs( one.z - other.z ) >= one.hz + other.hz - 1e-9;
			assert.ok( apart, `${ one.kind } at ${ one.x }, ${ one.z } and ${ other.kind } at ${ other.x }, ${ other.z }` );
		}
	} );
	// Every stool can still be reached, every door passed, every entry stood on.
	for ( const seat of SEATS ) {
		assert.ok( isFree( seat.x - seat.facing[ 0 ] * 0.6, seat.z - seat.facing[ 1 ] * 0.6, WALKER.radius, FLOOR ), `${ seat.table } ${ seat.seat }` );
	}
	for ( const door of DOORS ) {
		assert.ok( isFree( door.middle[ 0 ], door.middle[ 2 ], WALKER.radius, FLOOR ), door.between.join( ' / ' ) );
	}
	for ( const [ key, { x, z } ] of Object.entries( ENTRIES ) ) {
		assert.ok( isFree( x, z, WALKER.radius, FLOOR ), key );
	}
} );

test( 'one walks from the roulette room through every room and back round the furniture', () => {
	// The way of a visitor: to the tombola's drum, on into sports, back, and into the card room's counter.
	const legs = [ [ 0, 13 ], [ 0, -14 ], [ 0, -18 ], [ 0, -40 ], [ 20, -42 ], [ 26, -42 ], [ 30, -36 ], [ 26, -42 ], [ 0, -40 ], [ 0, -18 ], [ 0, 14 ], [ 0, 18 ], [ 0, 42 ] ];
	const at = [ ...legs[ 0 ] ];
	for ( const [ x, z ] of legs.slice( 1 ) ) {
		for ( let step = 0; step < 400 && Math.hypot( x - at[ 0 ], z - at[ 1 ] ) > 0.05; step++ ) {
			const apart = Math.hypot( x - at[ 0 ], z - at[ 1 ] );
			const length = Math.min( 0.2, apart );
			walk( at, at[ 0 ], at[ 1 ], ( x - at[ 0 ] ) / apart * length, ( z - at[ 1 ] ) / apart * length );
			assert.ok( isFree( at[ 0 ], at[ 1 ], WALKER.radius, FLOOR ) );
		}
		assert.ok( Math.hypot( x - at[ 0 ], z - at[ 1 ] ) < 0.5, `reached ${ x }, ${ z } (at ${ at })` );
	}
} );
