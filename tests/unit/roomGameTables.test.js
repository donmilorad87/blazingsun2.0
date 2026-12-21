import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CHAIR, DOMINO_TABLES, GAME_CHAIRS, boardView, chairAt, dominoesMesh, nearestChair } from '../../src/room/roomGameTables.js';
import { STRIDE } from '../../src/room/roomGeometry.js';
import { WALKER } from '../../src/room/roomWalk.js';
import { FOOTPRINT, PROPS } from '../../src/room/roomProps.js';

test( 'the four domino tables have four chairs each: two players\' and two to watch from', () => {
	assert.equal( DOMINO_TABLES.length, 4, 'as many as the server has (DominoRooms::HALL_TABLES)' );
	assert.equal( GAME_CHAIRS.length, 16 );
	for ( const table of DOMINO_TABLES ) {
		const chairs = GAME_CHAIRS.filter( ( chair ) => chair.table === table.index );
		assert.deepEqual( chairs.map( ( { chair, player } ) => [ chair, player ] ), [ [ 0, true ], [ 1, true ], [ 2, false ], [ 3, false ] ] );
		for ( const chair of chairs ) {
			assert.ok( Math.abs( Math.hypot( chair.x - table.x, chair.z - table.z ) - CHAIR.out ) < 1e-9 );
			// Facing the middle: yaw 0 looks along -z, a quarter turn right along +x.
			const [ lookX, lookZ ] = [ Math.sin( chair.yaw ), -Math.cos( chair.yaw ) ];
			assert.ok( Math.abs( lookX - chair.facing[ 0 ] ) < 1e-9 && Math.abs( lookZ - chair.facing[ 1 ] ) < 1e-9, `chair ${ chair.chair } faces the table` );
		}
	}
	// The domino table's model has its four chairs too.
	const mesh = PROPS.dominoTable();
	const reach = Math.max( ...Array.from( { length: mesh.vertices.length / STRIDE }, ( _, index ) => Math.abs( mesh.vertices[ index * STRIDE + 2 ] ) ) );
	assert.ok( reach > CHAIR.out && reach <= FOOTPRINT.dominoTable.z );
} );

test( 'a walker at the table\'s edge reaches the chair beside it, and only that one', () => {
	const chair = GAME_CHAIRS[ 5 ]; // table 1, chair 1 (+z)
	const edge = FOOTPRINT.dominoTable.z + WALKER.radius;
	assert.equal( nearestChair( chair.middle[ 0 ], chair.middle[ 1 ] + edge ), chair );
	assert.equal( nearestChair( chair.middle[ 0 ] + edge, chair.middle[ 1 ] ), GAME_CHAIRS[ 6 ] );
	assert.equal( nearestChair( 0, 0 ), null, 'nowhere near' );
	assert.equal( chairAt( chair.x, chair.z ), chair );
	assert.equal( chairAt( chair.x + 0.3, chair.z ), null, 'a sitter is told sitting right on a chair' );
} );

test( 'a watcher\'s camera looks down at the board from the chair\'s side', () => {
	const chair = GAME_CHAIRS[ 2 ];
	const view = boardView( chair );
	assert.ok( view.pitch < -0.8, 'steeply down' );
	assert.equal( view.yaw, chair.yaw );
	assert.ok( Math.hypot( view.position[ 0 ] - chair.middle[ 0 ], view.position[ 2 ] - chair.middle[ 1 ] ) < Math.hypot( chair.x - chair.middle[ 0 ], chair.z - chair.middle[ 1 ] ) );
} );

const round = ( table, hands = [ 9, 8 ] ) => ( { round: { table, hands, pile: 5, turn: 0, winner: null } } );

test( 'the laid dominoes show their pips; the hands stand without any', () => {
	assert.equal( dominoesMesh( [ null, null, null, null ] ).indices.length, 0, 'free tables: nothing on them' );
	const hands = dominoesMesh( [ round( [], [ 3, 2 ] ) ] );
	assert.equal( hands.indices.length / 3, 5 * 12, 'five standing dominoes, a box each, no pips' );
	// A 6-6 lying: one box and 12 pips (two triangles each); 0-1 beside it: one pip.
	const played = dominoesMesh( [ round( [ { tile: [ 6, 6 ], x: 0, y: 0, dir: 0 }, { tile: [ 0, 1 ], x: 0, y: 1, dir: 0 } ], [ 0, 0 ] ) ] );
	assert.equal( played.indices.length / 3, 2 * 12 + ( 12 + 1 ) * 2 );
	const ys = Array.from( { length: played.vertices.length / STRIDE }, ( _, index ) => played.vertices[ index * STRIDE + 1 ] );
	assert.ok( Math.max( ...ys ) > 0.768 && Math.min( ...ys ) >= 0.76, 'on the table\'s top, the pips over the faces' );
	const xs = Array.from( { length: played.vertices.length / STRIDE }, ( _, index ) => played.vertices[ index * STRIDE ] );
	assert.ok( Math.min( ...xs ) > DOMINO_TABLES[ 0 ].x - 0.45 && Math.max( ...xs ) < DOMINO_TABLES[ 0 ].x + 0.45, 'within the top' );
} );

test( 'a long line is scaled down to the top, and a malformed table is left bare', () => {
	const line = Array.from( { length: 40 }, ( _, index ) => ( { tile: [ 1, 2 ], x: index * 2, y: index % 2, dir: 0 } ) );
	const mesh = dominoesMesh( [ null, null, round( line, [ 0, 0 ] ) ] );
	const xs = Array.from( { length: mesh.vertices.length / STRIDE }, ( _, index ) => mesh.vertices[ index * STRIDE ] );
	assert.ok( Math.max( ...xs ) - Math.min( ...xs ) <= 0.8 + 1e-9 );
	assert.equal( dominoesMesh( [ round( [ { tile: [ 99, 1 ], x: 0, y: 0, dir: 0 } ] ) ] ).indices.length, 0, 'no pips for 99: not drawn at all' );
	assert.equal( dominoesMesh( 'nonsense' ).indices.length, 0 );
} );
