import { test } from 'node:test';
import assert from 'node:assert/strict';
import { COUNTERS, DOORS, ENTRIES, ROOMS, SEATS, isFree, roomIndexAt } from '../../src/room/roomData.js';
import { CRAWL_FLOOR, FLOOR, FURNITURE } from '../../src/room/roomFurniture.js';
import { FOOTPRINT, PROPS } from '../../src/room/roomProps.js';
import { WALKER, walk } from '../../src/room/roomWalk.js';

const count = ( room, kind ) => FURNITURE[ room ].filter( ( [ name ] ) => name === kind ).length;
const pieces = Object.entries( FURNITURE ).flatMap( ( [ room, list ] ) => list.map( ( piece ) => [ room, ...piece ] ) );

test( 'each room has the furniture of the contract', () => {
	assert.ok( count( 'roulette', 'slotMachine' ) >= 20 );
	assert.equal( count( 'tombola', 'computerDesk' ), 45, 'three blocks of 3 × 5' );
	assert.equal( count( 'tombola', 'tombolaDrum' ), 1 );
	assert.equal( count( 'tombola', 'numberBoard' ), 1 );
	assert.equal( count( 'sports', 'tv' ), 8 );
	assert.ok( count( 'sports', 'loungeTable' ) >= 6, 'low tables with chairs' );
	assert.equal( count( 'sports', 'highTable' ), 0, 'no high tables and bar stools' );
	assert.ok( count( 'lobby', 'coffeeTable' ) >= 3 );
	assert.equal( count( 'lobby', 'wingChair' ), 4 * count( 'lobby', 'coffeeTable' ), 'four armchairs round every coffee table' );
	assert.equal( count( 'lobby', 'sofa' ), 0, 'the armchairs took the sofas\' place' );
	assert.equal( count( 'roulette', 'barStool' ), count( 'roulette', 'slotMachine' ), 'a bar stool before every slot machine' );
	assert.ok( [ 'chessTable', 'dominoTable', 'jambTable' ].every( ( kind ) => count( 'games', kind ) >= 3 ), 'the game room: chess, dominoes and jamb' );
	assert.deepEqual( [ 'blackjackTable', 'pokerTable', 'crapsTable' ].map( ( kind ) => count( 'cards', kind ) ), [ 3, 3, 1 ] );
	for ( const room of ROOMS.filter( ( { crawl } ) => ! crawl ) ) {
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
		assert.ok( isFree( door.middle[ 0 ], door.middle[ 2 ], WALKER.radius, door.kind === 'vent' ? CRAWL_FLOOR : FLOOR ), door.between.join( ' / ' ) );
	}
	for ( const [ key, { x, z } ] of Object.entries( ENTRIES ) ) {
		assert.ok( isFree( x, z, WALKER.radius, FLOOR ), key );
	}
} );

test( 'a bar stool stands before its slot machine, its sitter facing it; an armchair faces its coffee table', () => {
	const near = ( room, kind, x, z, reach ) => FURNITURE[ room ].filter( ( [ name, px, pz ] ) => name === kind && Math.hypot( px - x, pz - z ) < reach );
	for ( const [ , x, z, yaw ] of FURNITURE.roulette.filter( ( [ kind ] ) => kind === 'slotMachine' ) ) {
		const [ stool ] = near( 'roulette', 'barStool', x, z, 1 );
		assert.ok( stool, `a stool before the slot machine at ${ x }, ${ z }` );
		// The machine's front looks along (sin yaw, -cos yaw): the stool is on that side and looks back at it.
		assert.ok( ( stool[ 1 ] - x ) * Math.sin( yaw ) - ( stool[ 2 ] - z ) * Math.cos( yaw ) > 0.5, 'in front of it' );
		assert.ok( Math.abs( Math.cos( stool[ 3 ] - yaw ) + 1 ) < 1e-9, 'facing it' );
	}
	for ( const [ , x, z ] of FURNITURE.lobby.filter( ( [ kind ] ) => kind === 'coffeeTable' ) ) {
		const chairs = near( 'lobby', 'wingChair', x, z, 1.5 );
		assert.equal( chairs.length, 4 );
		for ( const [ , cx, cz, yaw ] of chairs ) {
			const [ lookX, lookZ ] = [ Math.sin( yaw ), -Math.cos( yaw ) ];
			assert.ok( ( x - cx ) * lookX + ( z - cz ) * lookZ > 0.9, `the armchair at ${ cx }, ${ cz } looks at its table` );
		}
	}
} );

test( 'the tombola room: three blocks of computers with aisles from the door to the drum between them', () => {
	const desks = FURNITURE.tombola.filter( ( [ kind ] ) => kind === 'computerDesk' );
	assert.deepEqual( [ ...new Set( desks.map( ( [ , x ] ) => x ) ) ].sort( ( a, b ) => a - b ), [ -13, -10.5, -8, -2.5, 0, 2.5, 8, 10.5, 13 ] );
	// Each aisle is free all the way from the door's row to the drum.
	for ( const x of [ -5.25, 5.25 ] ) {
		for ( let z = -18; z >= -42; z -= 0.5 ) {
			assert.ok( isFree( x, z, WALKER.radius, FLOOR ), `the aisle at ${ x }, ${ z }` );
		}
	}
} );

test( 'the sports room: its counter faces the door from the card room, its door to the game room is in its north wall', () => {
	const fromCards = DOORS.find( ( { between } ) => between.join() === 'cards,sports' );
	const toGames = DOORS.find( ( { between } ) => between.join() === 'games,sports' );
	assert.deepEqual( [ fromCards.along, fromCards.at ], [ 'z', 22 ] );
	assert.deepEqual( [ toGames.along, toGames.at ], [ 'x', 16 ] );
	const counter = COUNTERS.find( ( { room } ) => room === 'sports' );
	assert.ok( counter.x > 43 && Math.abs( counter.yaw + Math.PI / 2 ) < 1e-9, 'against the east wall, opposite the card room door, looking west' );
	assert.ok( Math.abs( counter.z - fromCards.centre ) < 1e-9 );
} );

test( 'one walks round the ring of rooms and back round the furniture', () => {
	// The way of a visitor: past the tombola's computers into the lobby, down it into sports, on into the card room
	// and back into the roulette room.
	const legs = [ [ 0, 13 ], [ 0, -14 ], [ 0, -18 ], [ -5.25, -20 ], [ -5.25, -36 ], [ 0, -40 ], [ 20, -42 ], [ 26, -42 ], [ 34, -36 ], [ 34, -18 ], [ 34, -14 ], [ 34, 14 ], [ 34, 18 ], [ 34, 26 ], [ 24, 31 ], [ 14, 31 ], [ 0, 31 ], [ 0, 18 ], [ 0, 14 ], [ 0, 0 ], [ 16, -4 ], [ 26, -4 ], [ 16, -4 ], [ 0, 0 ] ];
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
