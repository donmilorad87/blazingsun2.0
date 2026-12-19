import { test } from 'node:test';
import assert from 'node:assert/strict';
import { COLLIDERS, HALL, SEATS, SEATS_PER_TABLE, STOOL, TABLE, TABLES, isFree, seatOf } from '../../src/room/roomData.js';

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
	assert.equal( COLLIDERS.length, TABLES.length * ( 1 + SEATS_PER_TABLE ) );
	assert.equal( COLLIDERS.filter( ( collider ) => collider.kind === 'table' ).length, TABLES.length );
	for ( const collider of COLLIDERS ) {
		assert.ok( collider.radius > 0 && Number.isFinite( collider.x ) && Number.isFinite( collider.z ) );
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
	assert.equal( isFree( HALL.minX + 0.29, 0, 0.3 ), false, 'in the wall' );
	assert.equal( isFree( HALL.minX + 0.31, 0, 0.3 ), true );
	assert.equal( isFree( 0, HALL.maxZ + 1, 0.3 ), false, 'outside' );
	assert.equal( isFree( Number.NaN, 0, 0.3 ), false );
	assert.equal( isFree( 0, 0, -1 ), false );
} );
