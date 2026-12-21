// The ventilation duct and the secret room behind it (#78): only a crawling figure gets in.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { COLLIDERS, CRAWL_COLLIDERS, DOORS, ROOMS, WALLS, intoRooms, isFree, roomIndexAt, roomsSeen } from '../../src/room/roomData.js';
import { CRAWL_FLOOR, FLOOR, FURNITURE } from '../../src/room/roomFurniture.js';
import { FIGURES, FIGURE_MESHES, FIGURE_VERTICES, poseFigure } from '../../src/room/roomFigure.js';
import { STRIDE } from '../../src/room/roomGeometry.js';
import { decodeMove } from '../../src/room/RoomMesh.js';
import { JUMP, POSES, WALKER, stepGait, walk, walkerView } from '../../src/room/roomWalk.js';

const room = ( key ) => ROOMS.find( ( each ) => each.key === key );

test( 'a low duct leads from a grille in the card room\'s west wall to a secret room', () => {
	const duct = room( 'duct' );
	const secret = room( 'secret' );
	assert.ok( duct.crawl && duct.height <= 0.9 && duct.maxX - duct.minX >= 20, 'a few tens of metres, low' );
	assert.ok( ! secret.crawl && ! room( 'cards' ).crawl );
	const vents = DOORS.filter( ( { kind } ) => kind === 'vent' );
	assert.deepEqual( vents.map( ( door ) => door.between ), [ [ 'cards', 'duct' ], [ 'duct', 'secret' ] ] );
	for ( const vent of vents ) {
		assert.ok( vent.height <= 0.75 && vent.width < 1, 'a grille low in the wall' );
		assert.ok( vent.corners.every( ( [ , y ] ) => y <= vent.height ) );
	}
	assert.ok( DOORS.filter( ( { kind } ) => kind !== 'vent' ).every( ( door ) => door.width === 3 && door.height === 2.8 ) );
	// No other way into the secret room or the duct.
	assert.equal( DOORS.filter( ( { between } ) => between.includes( 'secret' ) || between.includes( 'duct' ) ).length, 2 );
} );

test( 'only a crawling walker passes a grille; the duct and the secret room are floor', () => {
	const [ grille ] = DOORS.filter( ( { kind } ) => kind === 'vent' );
	const [ x, , z ] = grille.middle;
	assert.equal( isFree( x, z, WALKER.radius ), false, 'a standing walker is stopped by the grille' );
	assert.equal( isFree( x, z, WALKER.radius, CRAWL_COLLIDERS ), true, 'a crawling one passes it' );
	assert.equal( isFree( x, z, WALKER.radius, CRAWL_FLOOR ), true );
	assert.equal( FLOOR.length - CRAWL_FLOOR.length, COLLIDERS.length - CRAWL_COLLIDERS.length );
	assert.ok( COLLIDERS.length > CRAWL_COLLIDERS.length && WALLS.some( ( wall ) => wall.kind === 'grille' ), 'the free camera is kept out too' );
	assert.equal( roomIndexAt( -30, 31 ), ROOMS.indexOf( room( 'duct' ) ) );
	assert.equal( roomIndexAt( -50, 31 ), ROOMS.indexOf( room( 'secret' ) ) );
	// Walking west along the duct's line: a walker stops at the grille, a crawler reaches the secret room.
	const go = ( colliders ) => {
		const at = [ -18, 31 ];
		for ( let step = 0; step < 400; step++ ) {
			walk( at, at[ 0 ], at[ 1 ], -0.1, 0, WALKER.radius, colliders );
		}
		return ROOMS[ roomIndexAt( at[ 0 ], at[ 1 ] ) ].key;
	};
	assert.equal( go( FLOOR ), 'cards' );
	assert.equal( go( CRAWL_FLOOR ), 'secret' );
} );

test( 'one who does not crawl is never put in the duct: a peer\'s move, the nearest floor', () => {
	assert.deepEqual( intoRooms( [ 0, 0 ], -30, 31, 0, false ), [ -22, 31 ] );
	assert.deepEqual( intoRooms( [ 0, 0 ], -30, 31 ), [ -30, 31 ] );
	assert.deepEqual( decodeMove( `["m",1,-30,31,0,0,${ POSES.indexOf( 'stand' ) }]` ), { seq: 1, x: -22, z: 31, dir: 0, figure: 'male', pose: 'stand' } );
	assert.deepEqual( decodeMove( `["m",1,-30,31,0,0,${ POSES.indexOf( 'crawl' ) }]` ), { seq: 1, x: -30, z: 31, dir: 0, figure: 'male', pose: 'crawl' } );
} );

test( 'the secret room is furnished: a private table, a safe, seats; the duct is empty', () => {
	const kinds = FURNITURE.secret.map( ( [ kind ] ) => kind );
	assert.ok( kinds.includes( 'privatePokerTable' ) && kinds.includes( 'safe' ) && kinds.includes( 'sofa' ) );
	assert.deepEqual( FURNITURE.duct, [] );
} );

test( 'a picture from the card room shows the duct through its grille, and the secret room through both', () => {
	const out = ROOMS.map( () => false );
	roomsSeen( out, [ -18, 0.5, 31 ], ( door ) => door.kind === 'vent' );
	assert.deepEqual( ROOMS.filter( ( _, index ) => out[ index ] ).map( ( { key } ) => key ), [ 'cards', 'duct', 'secret' ] );
} );

test( 'Ctrl+Alt crawls: slowly, low, no jumping; it comes and goes smoothly', () => {
	assert.deepEqual( POSES, [ 'stand', 'run', 'crouch', 'jump', 'crawl', 'sit' ] );
	const me = { crouch: 0, run: 0, air: -1, ground: JUMP.rest, lift: 0, speed: 1, queued: 0 };
	const wants = { run: true, crouch: false, crawl: true, jump: true, moving: true };
	for ( let frame = 0; frame < 90; frame++ ) {
		assert.equal( stepGait( me, wants, 1 / 60 ), 'crawl' );
	}
	assert.ok( Math.abs( me.crawl - 1 ) < 0.01 && me.air < 0 && me.run < 0.01, 'crawling: no running, no jump' );
	assert.ok( Math.abs( me.speed - WALKER.crawled ) < 0.01 && WALKER.crawled <= 0.4 );
	const eyes = [ 0, 0, 0 ];
	walkerView( eyes, { x: 0, z: 0, crouch: 0, crawl: 1, lift: 0 }, 0, true, 1.7 );
	assert.ok( eyes[ 1 ] < 0.75, `crawling, the eyes are in the duct: ${ eyes[ 1 ] }` );
	walkerView( eyes, { x: 0, z: 0, crouch: 0, crawl: 1, lift: 0 }, 0, false, 1.7 );
	assert.ok( eyes[ 1 ] < 0.75 && eyes[ 2 ] < 2, `crawling, the camera behind is low and close: ${ eyes }` );
	for ( let frame = 0; frame < 90; frame++ ) {
		stepGait( me, { ...wants, crawl: false, jump: false, run: false }, 1 / 60 );
	}
	assert.ok( me.crawl < 0.01 && Math.abs( me.speed - 1 ) < 0.01 );
} );

test( 'a crawling figure is on all fours: low enough for the duct, on the floor, longer than wide', () => {
	for ( const name of FIGURES ) {
		const out = new Float32Array( FIGURE_VERTICES * STRIDE );
		poseFigure( out, 0, FIGURE_MESHES[ name ], { x: 0, z: 0, dir: 0, phase: 0, pace: 0, seat: null, crawl: 1 } );
		const ys = [];
		const zs = [];
		for ( let index = 0; index < out.length; index += STRIDE ) {
			ys.push( out[ index + 1 ] );
			zs.push( out[ index + 2 ] );
		}
		const [ low, high ] = [ Math.min( ...ys ), Math.max( ...ys ) ];
		assert.ok( low > -0.04 && low < 0.06, `${ name }: on the floor (${ low })` );
		assert.ok( high < room( 'duct' ).height - 0.05, `${ name }: as high as ${ high }` );
		assert.ok( Math.max( ...zs ) - Math.min( ...zs ) > 1, `${ name }: stretched out along its way` );
	}
} );
