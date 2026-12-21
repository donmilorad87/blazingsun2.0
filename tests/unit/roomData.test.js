import { test } from 'node:test';
import assert from 'node:assert/strict';
import { COLLIDERS, COUNTERS, DOOR, DOORS, HALL, ROOMS, SEATS, SEATS_PER_TABLE, STOOL, TABLE, TABLES, WALL, WALLS, intoRooms, isFree, roomIndexAt, roomsSeen, seatOf, workersOf } from '../../src/room/roomData.js';

test( 'the hall has the four tables of the contract, in its order, well apart and away from the walls', () => {
	assert.deepEqual( TABLES.map( ( table ) => [ table.key, table.wheel ] ), [ [ 'french', 'french' ], [ 'american', 'american' ], [ 'triple-zero', 'triple' ], [ 'mini', 'mini' ] ] );
	TABLES.forEach( ( table, index ) => {
		assert.equal( table.index, index );
		assert.ok( table.name.length > 0 );
		// Room to walk round a table with its stools, also between it and a wall.
		const around = STOOL.distance + STOOL.radius + 2;
		assert.ok( table.x - around > HALL.minX && table.x + around < HALL.maxX && table.z - around > HALL.minZ && table.z + around < HALL.maxZ, table.key );
		for ( const other of TABLES.slice( index + 1 ) ) {
			assert.ok( Math.hypot( other.x - table.x, other.z - table.z ) > 2 * around, `${ table.key } and ${ other.key }` );
		}
	} );
	assert.ok( HALL.maxX - HALL.minX >= 40 && HALL.maxZ - HALL.minZ >= 28 && HALL.height >= 6, 'a huge hall' );
} );

test( 'every table has eight seats round it, each facing the wheel', () => {
	assert.equal( SEATS_PER_TABLE, 8 );
	assert.equal( SEATS.length, TABLES.length * SEATS_PER_TABLE );
	for ( const table of TABLES ) {
		for ( let seat = 0; seat < SEATS_PER_TABLE; seat++ ) {
			const at = seatOf( table.key, seat );
			assert.equal( at, SEATS[ table.index * SEATS_PER_TABLE + seat ] );
			assert.deepEqual( [ at.table, at.seat ], [ table.key, seat ] );
			assert.ok( Math.abs( Math.hypot( at.x - table.x, at.z - table.z ) - STOOL.distance ) < 1e-9 );
			// One step along its facing brings it nearer the wheel by that step; the yaw says the same.
			const [ dx, dz ] = at.facing;
			assert.ok( Math.abs( Math.hypot( dx, dz ) - 1 ) < 1e-9 );
			assert.ok( Math.abs( Math.hypot( at.x + dx * STOOL.distance - table.x, at.z + dz * STOOL.distance - table.z ) ) < 1e-9 );
			assert.ok( Math.abs( Math.sin( at.yaw ) - dx ) < 1e-9 && Math.abs( -Math.cos( at.yaw ) - dz ) < 1e-9 );
			assert.ok( at.y > 0.5 && at.y < TABLE.rimY, 'a stool is lower than the table' );
		}
		// No two seats of a table in the same place.
		const places = new Set( SEATS.filter( ( seat ) => seat.table === table.key ).map( ( seat ) => `${ seat.x.toFixed( 3 ) },${ seat.z.toFixed( 3 ) }` ) );
		assert.equal( places.size, SEATS_PER_TABLE );
	}
	assert.equal( seatOf( 'french', 8 ), null );
	assert.equal( seatOf( 'french', -1 ), null );
	assert.equal( seatOf( 'french', 1.5 ), null );
	assert.equal( seatOf( 'poker', 0 ), null );
} );

test( 'the colliders are a circle for every table and stool; a walker is free between them and inside the walls only', () => {
	const circles = COLLIDERS.filter( ( collider ) => collider.radius !== undefined );
	assert.equal( circles.length, TABLES.length * ( 1 + SEATS_PER_TABLE ) );
	assert.equal( COLLIDERS.filter( ( collider ) => collider.kind === 'table' ).length, TABLES.length );
	for ( const collider of COLLIDERS ) {
		const sized = collider.radius !== undefined ? collider.radius > 0 : collider.hx > 0 && collider.hz > 0;
		assert.ok( sized && Number.isFinite( collider.x ) && Number.isFinite( collider.z ), collider.kind );
	}
	const french = TABLES[ 0 ];
	// The whole cabinet, to the corners of its top and its footrest, is inside the table's circle.
	assert.ok( COLLIDERS[ 0 ].radius >= TABLE.rimApothem / Math.cos( Math.PI / 8 ) );
	assert.equal( isFree( 0, 0, 0.3 ), true, 'the middle of the hall' );
	assert.equal( isFree( french.x, french.z, 0.3 ), false, 'inside a table' );
	// Between two stools, towards a corner of the table: stopped by the table itself, a step further back not.
	const [ cos, sin ] = [ Math.cos( Math.PI / 8 ), Math.sin( Math.PI / 8 ) ];
	const reach = COLLIDERS[ 0 ].radius + 0.3;
	assert.equal( isFree( french.x + cos * ( reach - 0.01 ), french.z + sin * ( reach - 0.01 ), 0.3 ), false, 'touching a table' );
	assert.equal( isFree( french.x + cos * ( reach + 0.01 ), french.z + sin * ( reach + 0.01 ), 0.3 ), true, 'beside a table, between two stools' );
	const seat = seatOf( 'mini', 3 );
	assert.equal( isFree( seat.x, seat.z, 0.3 ), false, 'on a stool' );
	// Just outside the ring of stools one walks freely.
	assert.equal( isFree( french.x + STOOL.distance + STOOL.radius + 0.31, french.z, 0.3 ), true );
	assert.equal( isFree( HALL.minX + WALL.half + 0.29, 0, 0.3 ), false, 'in the wall' );
	assert.equal( isFree( HALL.minX + WALL.half + 0.31, 0, 0.3 ), true );
	assert.equal( isFree( HALL.minX - 8, 0, 0.3 ), false, 'outside' );
	assert.equal( isFree( Number.NaN, 0, 0.3 ), false );
	assert.equal( isFree( 0, 0, -1 ), false );
} );

test( 'the rooms of the casino floor and their doors, as the contract lays them out', () => {
	assert.deepEqual( ROOMS.map( ( { key, minX, maxX, minZ, maxZ } ) => [ key, minX, maxX, minZ, maxZ ] ), [
		[ 'roulette', -22, 22, -16, 16 ], [ 'tombola', -22, 22, -56, -16 ], [ 'sports', 22, 46, 16, 46 ], [ 'cards', -22, 22, 16, 46 ], [ 'lobby', 22, 46, -56, -16 ],
		[ 'duct', -44, -22, 30.5, 31.5 ], [ 'secret', -54, -44, 25, 37 ], [ 'games', 22, 46, -16, 16 ],
	] );
	assert.equal( HALL, ROOMS[ 0 ], 'the hall is the roulette room' );
	// A ring: roulette, tombola, lobby, games, sports, cards and back to roulette, the game room open to the roulette
	// room too; no other doors.
	assert.deepEqual( DOORS.map( ( door ) => door.between ), [
		[ 'roulette', 'tombola' ], [ 'roulette', 'cards' ], [ 'tombola', 'lobby' ], [ 'lobby', 'games' ], [ 'games', 'sports' ], [ 'roulette', 'games' ], [ 'cards', 'sports' ], [ 'cards', 'duct' ], [ 'duct', 'secret' ],
	] );
	for ( const door of DOORS.filter( ( { kind } ) => kind === 'door' ) ) {
		const [ x, , z ] = door.middle;
		// A door's middle lies on the shared line of both its rooms.
		for ( const index of door.rooms ) {
			const room = ROOMS[ index ];
			assert.ok( x >= room.minX && x <= room.maxX && z >= room.minZ && z <= room.maxZ, `${ door.between } in ${ room.key }` );
		}
		assert.equal( isFree( x, z, 0.3 ), true, `the way through ${ door.between } is free` );
	}
	assert.deepEqual( [ DOOR.width, DOOR.height ], [ 3, 2.8 ] );
} );

test( 'a room is found by its floor; outside them a point is brought into the nearest', () => {
	assert.deepEqual( [ [ 0, 0 ], [ 0, -40 ], [ 30, 20 ], [ 0, 40 ], [ 30, -20 ], [ 30, 0 ], [ 22, -10 ], [ 50, 0 ], [ 0, 60 ] ].map( ( [ x, z ] ) => roomIndexAt( x, z ) ), [ 0, 1, 2, 3, 4, 7, 0, -1, -1 ] );
	assert.deepEqual( intoRooms( [ 0, 0 ], 50, 0 ), [ 46, 0 ] );
	assert.deepEqual( intoRooms( [ 0, 0 ], 30, 50, 1 ), [ 30, 45 ] );
	assert.deepEqual( intoRooms( [ 0, 0 ], 5, 5 ), [ 5, 5 ] );
} );

test( 'the walls close every room but at its doors; counters are walled off with their workers', () => {
	assert.equal( isFree( 2, -16, 0.3 ), false, 'the wall beside the tombola door' );
	assert.equal( isFree( 0, -16, 0.3 ), true );
	assert.equal( isFree( 22, -30, 0.3 ), false, 'tombola and lobby have no door there' );
	assert.equal( isFree( 22, -42, 0.3 ), true, 'the lobby door' );
	assert.equal( isFree( 22, -4, 0.3 ), true, 'the door from the roulette room to the game room' );
	assert.equal( isFree( 22, -10, 0.3 ), false, 'and the wall beside it' );
	assert.equal( isFree( 22, 10, 0.3 ), false, 'one door only' );
	assert.equal( isFree( 34, -16, 0.3 ), true, 'the door from the lobby to the game room' );
	assert.equal( isFree( 28, -16, 0.3 ), false, 'and the wall beside it' );
	assert.equal( isFree( 34, 16, 0.3 ), true, 'the door from the game room to the sports room' );
	assert.equal( isFree( 28, 16, 0.3 ), false, 'and the wall beside it' );
	assert.equal( isFree( 22, 31, 0.3 ), true, 'the door from the card room to the sports room' );
	assert.equal( isFree( 22, 40, 0.3 ), false, 'and the wall beside it' );
	assert.ok( WALLS.length > 12 && WALLS.every( ( wall ) => wall.kind === 'wall' || wall.kind === 'grille' ) );
	assert.deepEqual( COUNTERS.map( ( counter ) => counter.workers ), [ [ 'male' ], [ 'female', 'female', 'female' ], [ 'female', 'female' ], [ 'male' ] ] );
	for ( const counter of COUNTERS ) {
		assert.equal( isFree( counter.x, counter.z, 0 ), false, `the ${ counter.room } counter` );
		for ( const worker of workersOf( counter ) ) {
			assert.equal( isFree( worker.x, worker.z, 0 ), false, 'nobody walks to a worker' );
			assert.equal( ROOMS[ roomIndexAt( worker.x, worker.z ) ].key, counter.room );
		}
	}
	// Every stool can still be reached: a walker stands free just behind it.
	for ( const seat of SEATS ) {
		assert.ok( isFree( seat.x - seat.facing[ 0 ] * 0.6, seat.z - seat.facing[ 1 ] * 0.6, 0.3 ), `${ seat.table } ${ seat.seat }` );
	}
} );

test( 'a picture shows the room of the eye and the rooms behind the doors it sees, through the doors before them', () => {
	const out = ROOMS.map( () => false );
	const keys = () => ROOMS.filter( ( _, index ) => out[ index ] ).map( ( room ) => room.key );
	const all = () => true;
	const none = () => false;
	roomsSeen( out, [ 0, 2, 0 ], none );
	assert.deepEqual( keys(), [ 'roulette' ], 'no door in the picture: only its own room' );
	roomsSeen( out, [ 0, 2, 0 ], all );
	assert.deepEqual( keys(), [ 'roulette', 'tombola', 'cards', 'games' ], 'its three doors; the doors beyond them are not seen through them from there' );
	roomsSeen( out, [ -1.2, 2, -14 ], all );
	assert.deepEqual( keys(), [ 'roulette', 'tombola', 'cards', 'lobby', 'games' ], 'close to the tombola door, at a slant, the lobby door shows through it' );
	roomsSeen( out, [ 30, 2, -40 ], all );
	assert.deepEqual( keys(), [ 'tombola', 'lobby', 'games' ], 'from the lobby: the tombola and game rooms, not the rooms behind them' );
	roomsSeen( out, [ 30, 2, 20 ], all );
	assert.deepEqual( keys(), [ 'sports', 'cards', 'games' ], 'from the sports room: the game room and the card room' );
	roomsSeen( out, [ 0, 2, -30 ], ( door ) => door.between[ 1 ] === 'tombola' && door.between[ 0 ] === 'roulette' );
	assert.deepEqual( keys(), [ 'roulette', 'tombola' ], 'only the door to the roulette room is in the picture' );
	roomsSeen( out, [ 60, 2, 0 ], none );
	assert.deepEqual( keys(), ROOMS.map( ( { key } ) => key ), 'outside every room: all of them' );
} );
